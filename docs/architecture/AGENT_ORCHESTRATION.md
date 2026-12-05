# Agent Orchestration Architecture — AgentFlow AI

This document defines how **LangGraph**, agents, deterministic validators, tools, checkpoints, human approvals, retries, and execution budgets interact inside AgentFlow AI.

---

## 1. Core Orchestration Principles

1. **Typed Shared State:** All graph transitions operate on a strongly typed Pydantic/TypedDict `WorkflowState` with explicit reducer semantics so parallel branches never overwrite each other's outputs.
2. **Deterministic Validation Before Execution:** AI-generated plans and tool arguments are untrusted until validated by deterministic Python validators (schema, DAG cycle check, agent/tool allowlists, budget bounds).
3. **Persistent Checkpointing:** Every node boundary persists state via `langgraph-checkpoint-postgres` keyed by `thread_id = str(execution.id)`.
4. **Controlled Budgets:** Every run enforces hard ceilings on steps, tool calls, tokens, timeouts, and retries.
5. **No Hidden Chain-of-Thought:** Private model reasoning is never stored for end-user display or streamed to clients; the platform surfaces structured task summaries, observable tool calls, events, and final outputs.

---

## 2. Workflow State Schema (Conceptual)

```python
class WorkflowState(TypedDict):
    execution_id: str
    user_id: str
    objective: str
    plan: list[PlannedTask]                # Validated DAG tasks
    task_results: Annotated[dict[str, TaskResult], merge_task_results]
    completed_nodes: Annotated[list[str], operator.add]
    failed_nodes: Annotated[list[str], operator.add]
    pending_approval_id: str | None
    step_count: int
    tool_call_count: int
    total_input_tokens: int
    total_output_tokens: int
    token_budget: int
    max_steps: int
    max_tool_calls: int
    status: ExecutionStatus
    final_output: dict[str, Any] | None
    error: ExecutionError | None
```

> **Parallel Safety:** Parallel branches write only to their own unique `node_key` inside `task_results` via a deterministic dictionary-merge reducer (`merge_task_results`), preventing race conditions or lost updates.

---

## 3. Execution Lifecycle & State Machine

### 3.1 Workflow Execution Statuses

| Status | Meaning |
| :--- | :--- |
| `draft` | Workflow definition saved; not yet submitted for execution (definition-level or pre-submit preview). |
| `pending` | Execution record initialized while plan/snapshot validation completes. |
| `queued` | Validated and waiting in PostgreSQL for an available worker to claim. |
| `running` | Actively claimed by a worker; LangGraph nodes executing. |
| `waiting_for_approval` | Paused at a LangGraph interrupt pending human decision on `approval_requests`. |
| `retrying` | Recovering from a transient failure with backoff or re-queued after approval/resume. |
| `completed` | Terminal success; final output validated and persisted. |
| `failed` | Terminal failure; retries exhausted, budget exceeded, invalid plan, or rejected fatal gate. |
| `cancelled` | Terminal stop initiated by the owning user. |

### 3.2 Permitted State Transitions

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> queued: Snapshot & plan valid
    pending --> failed: Validation failed
    queued --> running: Worker claims lease
    queued --> cancelled: User cancels
    running --> waiting_for_approval: Sensitive tool interrupt
    running --> retrying: Transient error (retries left)
    running --> completed: Graph finishes & output valid
    running --> failed: Fatal error / budget exceeded
    running --> cancelled: User cancels
    waiting_for_approval --> queued: Owner approves (re-enqueue resume)
    waiting_for_approval --> failed: Owner rejects or approval expires
    waiting_for_approval --> cancelled: User cancels
    retrying --> queued: Backoff elapsed
    retrying --> failed: Max retries or deadline exceeded
    retrying --> cancelled: User cancels
```

### 3.3 Task-Level Statuses

Each `task_executions` row tracks:
`pending` → `running` → (`waiting_for_approval` | `retrying`) → (`completed` | `failed` | `skipped` | `cancelled`).

---

## 4. Dynamic Planning & Deterministic Plan Validation

When a user executes an objective without a fixed manual graph (or uses AI-assisted planning):

1. **Planner Agent** receives the objective and a catalog of the user's *active* agents and their capabilities, returning a structured `ExecutionPlan` JSON output.
2. **Deterministic Plan Validator** checks:
   - Valid Pydantic schema (`nodes`, `edges`, `entry_nodes`).
   - Node count ≤ `MAX_WORKFLOW_STEPS`.
   - Every referenced `agent_id` exists, belongs to `user_id`, and `is_active = True`.
   - Every requested tool is in that agent's `agent_tool_permissions`.
   - Graph is a valid **Directed Acyclic Graph (DAG)** (Kahn's topological sort / cycle detection).
   - No orphan/unreachable nodes.
3. If validation fails, the planner may be given at most one structured correction attempt with the deterministic error message; otherwise the execution transitions to `failed` with `PLAN_VALIDATION_ERROR`.

---

## 5. Sequential, Parallel & Conditional Execution

- **Sequential:** Edge `A -> B` runs `B` only after `A` completes with valid output.
- **Parallel Fan-Out / Fan-In:** Nodes whose upstream dependencies are all in `completed_nodes` are dispatched concurrently via LangGraph `Send` / parallel supersteps, bounded by `MAX_PARALLEL_TASKS` (default 4) to respect API rate limits.
- **Conditional Routing:** Edges may include deterministic condition expressions evaluated against structured task outputs (e.g., `reviewer.approved == false -> route_back_to_writer`), strictly bounded by `max_iterations_per_node` (default 2) and global `MAX_WORKFLOW_STEPS` to prevent infinite loops.

---

## 6. Tool Execution & Human-in-the-Loop (HITL)

1. Agent proposes a tool call `(tool_key, arguments)`.
2. **Permission Check:** Verify `tool_key` is active and assigned to the agent.
3. **Input Validation:** Validate `arguments` against the tool's Pydantic `input_schema` and SSRF/path/length rules.
4. **Approval Gate:** If `tool.requires_approval` (or `agent_tool_permissions.requires_approval_override`) is true:
   - Create an `approval_requests` row with `proposed_payload`, `consequences_summary`, and `checkpoint_id`.
   - Trigger LangGraph `interrupt(...)`, transition execution to `waiting_for_approval`, release worker lease, and emit `approval_required` SSE event.
   - Upon owner `approve`, API updates `approval_requests` and sets execution to `queued` so a worker resumes the exact checkpoint via `Command(resume=...)`.
   - Upon owner `reject`, execution resumes with rejection context (if a fallback edge handles rejection) or transitions cleanly to `failed`/`cancelled` without executing the sensitive tool.
5. **Idempotency:** Each tool execution receives an `idempotency_key = sha256(execution_id + node_key + step_count + tool_key + canonical_args)` so checkpoint recovery does not re-run completed side effects.

---

## 7. Execution Guardrails, Retries & Cancellation

| Guardrail | Default Env Var | Enforcement Point |
| :--- | :--- | :--- |
| Max workflow steps | `MAX_WORKFLOW_STEPS` (25) | Checked before every node dispatch |
| Max tool calls | `MAX_TOOL_CALLS` (40) | Checked before every tool invocation |
| Agent call timeout | `DEFAULT_AGENT_TIMEOUT` (60s) | `asyncio.wait_for` around LLM/tool calls |
| Max agent retries | `MAX_AGENT_RETRIES` (2) | Exponential backoff (`2^attempt` + jitter) on transient 429/5xx/timeouts |
| Token budget | `DEFAULT_WORKFLOW_TOKEN_BUDGET` (100,000) | Checked before LLM call and updated immediately after response |

**Cancellation:** Setting `cancel_requested = True` on `workflow_executions` causes the worker to abort at the next checkpoint/await boundary, mark active tasks `cancelled`, and emit `execution_cancelled`.
