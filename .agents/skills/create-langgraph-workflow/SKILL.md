---
name: create-langgraph-workflow
description: >-
  Use this skill when building or extending a LangGraph workflow graph,
  deterministic DAG validator, parallel branch reducer, or HITL checkpoint flow.
---

# Create a LangGraph Workflow

## Steps

1. **Read Orchestration Architecture:**
   - Read `docs/architecture/AGENT_ORCHESTRATION.md` and `docs/architecture/SYSTEM_ARCHITECTURE.md`.
2. **Design Typed State & Reducers:**
   - Ensure `WorkflowState` uses deterministic, conflict-free reducers (e.g., per-`node_key` dictionary merging) for parallel branches.
3. **Validate Deterministically Before Compilation:**
   - Validate schema, active `agent_id` ownership, tool allowlists, DAG acyclicity (topological sort), and `MAX_WORKFLOW_STEPS` before queuing/compiling.
4. **Wire Checkpointing & HITL Interrupts:**
   - Use `langgraph-checkpoint-postgres` keyed by `execution_id`.
   - Use LangGraph `interrupt(...)` for approval-gated steps and support `Command(resume=...)` on owner approval.
   - Respect `cancel_requested`, `MAX_TOOL_CALLS`, and token budgets at every node boundary.
5. **Test Deterministically:**
   - Add Pytest tests for sequential, parallel fan-out/fan-in, cycle rejection, budget cutoff, cancellation, and HITL pause/resume using mocked LLM providers.
