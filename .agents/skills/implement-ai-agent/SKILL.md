---
name: implement-ai-agent
description: >-
  Use this skill when implementing or updating an AI agent runtime, structured
  output contract, or LLM provider adapter in AgentFlow AI.
---

# Implement an AI Agent

## Steps

1. **Read Specs:**
   - Read `docs/architecture/AGENT_ORCHESTRATION.md` and `docs/security/SECURITY_GUIDELINES.md`.
2. **Use Provider Abstraction:**
   - Depend on `BaseLLMProvider` in `backend/app/providers/`—never couple agent logic directly to Gemini SDK response objects.
   - Keep `GeminiProvider` on the official `google-genai` SDK.
3. **Enforce Structured I/O & Isolation:**
   - Define typed Pydantic schemas for the agent's input context and expected output.
   - Frame user objectives and external tool results as untrusted data separate from system instructions.
   - Never capture or emit private model chain-of-thought.
4. **Apply Guardrails & Metering:**
   - Enforce `timeout_seconds`, `max_retries` (exponential backoff on transient errors), and workflow token budgets.
   - Record `input_tokens`, `output_tokens`, `latency_ms`, and `estimated_cost_usd` in `token_usage_records`.
5. **Test With Mocked Provider:**
   - Write Pytest unit tests with a deterministic mocked `BaseLLMProvider` covering valid output, malformed output handling, timeout, and retry bounds.
