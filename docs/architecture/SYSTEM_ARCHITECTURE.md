# System Architecture — AgentFlow AI

## 1. Architectural Style

AgentFlow AI is designed as a **modular monolith** backend paired with a **Next.js App Router** frontend and **Supabase PostgreSQL**. This avoids premature microservice overhead while enforcing strict internal module boundaries so components remain independently testable and replaceable.

---

## 2. Ten Logical Layers

1. **Presentation & UI Layer (`frontend/`):** Next.js App Router pages, shared application shell, React Flow canvas, Recharts analytics, TanStack Query server-state cache, React Hook Form + Zod validation. Contains zero private keys or business orchestration logic.
2. **API & Authentication Layer (`backend/app/api/`, `middleware/`):** FastAPI `/api/v1` routers, Supabase JWT verification, request correlation IDs, rate limiting, Pydantic I/O validation, standardized error handling.
3. **Application Services Layer (`backend/app/services/`):** Use-case coordination, ownership authorization checks, workflow version publishing, execution queueing, approval decision handling, analytics aggregation.
4. **Workflow Orchestration Layer (`backend/app/orchestration/`):** LangGraph graph compilation, state reducers, DAG validation, conditional routing, budget enforcement, checkpointing, HITL interrupts.
5. **Agent Execution Layer (`backend/app/agents/`):** Agent runner, prompt assembly (separating trusted instructions from untrusted context), structured output parsing, bounded retry/timeout policy.
6. **LLM Provider Abstraction Layer (`backend/app/providers/`):** Provider-agnostic interface (`BaseLLMProvider`) with `GeminiProvider` (`google-genai`) as the baseline implementation, normalizing token usage and error categories.
7. **Tool Integration & Permission Layer (`backend/app/tools/`):** Controlled tool registry, per-agent allowlist enforcement, Pydantic argument/output validation, SSRF guards, sensitive-tool approval tagging, idempotency.
8. **Database & Persistence Layer (`backend/app/core/supabase_client.py`, `repositories/`, `supabase/migrations/`):** Official `supabase-py` client repositories, Supabase SQL migrations, Supabase PostgreSQL with Row Level Security (RLS).
9. **Observability & Monitoring Layer (`backend/app/core/logging.py`, `execution_events`, `token_usage_records`):** Structured JSON logging with secret redaction, correlation IDs, persisted execution event stream, token/cost telemetry.
10. **Security & Configuration Layer (`backend/app/core/config.py`, `security.py`):** Typed Pydantic settings with startup validation, CORS allowlisting, JWT verification, redaction utilities.

---

## 3. High-Level Topology

```mermaid
flowchart LR
    User["User Browser"] -->|"HTTPS"| FE["Next.js App (Vercel)"]
    FE -->|"Supabase Auth (JWT)"| SupaAuth["Supabase Auth"]
    FE -->|"REST /api/v1 + SSE (Bearer JWT)"| API["FastAPI Web Service (Render)"]
    API -->|"supabase-py HTTPS"| DB[("Supabase PostgreSQL + RLS")]
    Worker["Background Worker (Render)"] -->|"Claims Queued Runs (Optimistic Lock)"| DB
    Worker -->|"Checkpoints & Events"| DB
    Worker -->|"Structured LLM Calls"| Gemini["Google Gemini API"]
    Worker -->|"Allowlisted Tools (SSRF Guarded)"| Tools["External APIs / Web Search"]
```

---

## 4. Key Architectural Decisions

### 4.1 Durable Asynchronous Execution (Separate Worker Process)
- **Constraint:** Multi-agent workflows can run for 30 seconds to several minutes and pause indefinitely for human approval. Running them inside HTTP request handlers or in-memory FastAPI `BackgroundTasks` risks timeouts, lost state on Render deploys/restarts, and blocked web workers.
- **Approach:** `POST /api/v1/executions` persists a `queued` execution row in PostgreSQL and returns `202 Accepted` immediately. A dedicated **Render Background Worker** (`python -m app.worker`) claims queued or resumed runs using PostgreSQL `SELECT ... FOR UPDATE SKIP LOCKED` with lease timestamps (`locked_by`, `locked_until`) and heartbeat renewal.
- **Recovery:** If a worker crashes and its lease expires, a sweep re-queues stale runs or marks them recoverable from their latest LangGraph PostgreSQL checkpoint. See [ADR-001](../adr/ADR-001-modular-monolith-and-background-worker.md).

### 4.2 Real-Time Frontend Updates via Server-Sent Events (SSE)
- **Evaluation:**
  - *Polling:* Simple, resilient, works everywhere, but adds latency or excess DB queries during active runs.
  - *WebSockets:* Bidirectional, stateful connections complicate load balancing, Render sleep/idle behavior, and auth refresh.
  - *SSE:* Unidirectional server-to-client push over standard HTTP/2, lightweight, naturally aligns with execution monitoring, and supports cursor-based replay (`sequence_no`).
- **Selected Approach:** **SSE** (`GET /api/v1/executions/{id}/events`) backed by the persisted `execution_events` table, consumed via authenticated `fetch` streaming on the frontend (so `Authorization: Bearer <jwt>` is sent cleanly), with automatic **TanStack Query polling fallback** if a stream disconnects or on overview lists. See [ADR-002](../adr/ADR-002-sse-for-realtime-execution-updates.md).

### 4.3 Provider-Independent LLM Interface
- Orchestration nodes and agent runners depend on an abstract `LLMProvider` protocol returning normalized `LLMResponse(content, parsed_output, input_tokens, output_tokens, latency_ms, model_name)`.
- `GeminiProvider` wraps the official `google-genai` SDK. Adding OpenAI or Anthropic later requires only a new adapter and pricing rows—zero changes to workflow graphs.

### 4.4 Immutable Workflow Snapshots
- Workflows and agents are mutable user configurations, whereas executions must remain auditable and reproducible.
- Starting an execution binds it to an immutable `workflow_versions` record containing the validated graph definition and agent configuration snapshots at launch time.

---

## 5. Request & Execution Data Flow

```mermaid
sequenceDiagram
    autonumber
    participant UI as Next.js UI
    participant API as FastAPI Web
    participant DB as Supabase Postgres
    participant W as Worker (LangGraph)
    participant LLM as Gemini API

    UI->>API: POST /api/v1/executions (objective / workflow_id, JWT)
    API->>API: Validate JWT, ownership, & DAG/input schema
    API->>DB: Insert workflow_executions (status=queued) + execution_event
    API-->>UI: 202 Accepted (execution_id)
    UI->>API: GET /api/v1/executions/{id}/events (SSE)
    W->>DB: Claim queued execution (FOR UPDATE SKIP LOCKED)
    W->>DB: Update status=running + emit event
    W->>LLM: Invoke Planner / Agent (structured output)
    LLM-->>W: Response + token counts
    W->>DB: Save checkpoint, task_execution, token_usage_record, event
    API-->>UI: Stream execution_event via SSE
    opt Sensitive Tool Call
        W->>DB: Insert approval_request, checkpoint, status=waiting_for_approval
        API-->>UI: SSE event: approval_required
        UI->>API: POST /api/v1/approvals/{id}/decision (approve)
        API->>DB: Update approval_request & re-queue execution
        W->>DB: Resume from LangGraph checkpoint
    end
    W->>DB: Persist final_output, status=completed
    API-->>UI: SSE event: execution_completed
```

---

## 6. Deployment & Scaling Evolution

- **Phase 1–7 Baseline:** Single Render Web Service (FastAPI) + Single Render Background Worker + Supabase PostgreSQL + Vercel Next.js.
- **Future Scaling Trigger:** If `execution_events` polling/streaming or job claim throughput bottlenecks under high concurrency, introduce Redis Streams / pub-sub (documented in a future ADR) without altering frontend contracts.
