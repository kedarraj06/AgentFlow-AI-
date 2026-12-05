---
name: add-external-tool
description: >-
  Use this skill when adding or modifying an external tool integration in the
  backend controlled tool registry to ensure Pydantic I/O validation, SSRF
  protection, risk classification, HITL gating, and idempotency.
---

# Add an External Tool Integration

## Steps

1. **Read Tool & Security Specs:**
   - Read `docs/architecture/AGENT_ORCHESTRATION.md` (Section 6) and `docs/security/SECURITY_GUIDELINES.md`.
2. **Define Typed Schemas & Risk Metadata:**
   - Create Pydantic input and output schemas with strict field length/format constraints.
   - Classify `risk_level` (`read_only`, `standard`, `sensitive`) and set `requires_approval=True` for any side-effecting or sensitive tool.
3. **Implement Async Safe Execution (`backend/app/tools/`):**
   - Use `httpx.AsyncClient` with explicit timeouts (`DEFAULT_AGENT_TIMEOUT`).
   - For URL/HTTP tools, enforce SSRF validation (allow only `http`/`https`, reject localhost, link-local `169.254.0.0/16`, and private RFC1918/ULA IPs, including redirect targets).
   - Compute deterministic `idempotency_key` and record sanitized inputs/outputs in `tool_executions`.
   - Treat external responses as untrusted data; sanitize/truncate oversized payloads.
4. **Register & Test:**
   - Register in the controlled tool registry and add/seed catalog entry.
   - Write Pytest unit tests for permission denial, schema rejection, SSRF IP blocking, timeout handling, and HITL gating.
