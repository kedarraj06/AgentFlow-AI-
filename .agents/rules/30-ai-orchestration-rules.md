---
trigger: model_decision
description: "Apply when building or modifying LangGraph workflows, AI agents, LLM providers, or tool integrations."
---

# AI Agent & Orchestration Rules

Reference: `docs/architecture/AGENT_ORCHESTRATION.md`.

1. Keep orchestration logic provider-independent behind `BaseLLMProvider`; implement Gemini using the official `google-genai` SDK (never deprecated `google-generativeai`).
2. Validate AI-generated plans (Pydantic schema, active agent/tool ownership, DAG acyclicity) and tool arguments deterministically before execution.
3. Enforce `MAX_WORKFLOW_STEPS`, `MAX_TOOL_CALLS`, `DEFAULT_AGENT_TIMEOUT`, `MAX_AGENT_RETRIES`, and token budgets on every execution.
4. Use PostgreSQL-backed LangGraph checkpointing and reducer-safe `WorkflowState` so parallel tasks never corrupt shared state.
5. Pause sensitive tool calls via LangGraph interrupts (`waiting_for_approval`) and require authenticated owner approval before resuming.
6. Never expose private model reasoning or hidden chain-of-thought to clients.
