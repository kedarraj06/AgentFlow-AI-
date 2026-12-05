# Threat Model — AgentFlow AI

## 1. Key Assets

1. **Credentials & Secrets:** `GEMINI_API_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, user JWTs.
2. **User Data:** Agent system instructions, workflow definitions, objectives, tool payloads, execution outputs, usage telemetry.
3. **Compute & API Quotas:** Gemini API credits and Render worker execution capacity.
4. **External Side Effects:** Actions triggered by sensitive tools (outbound API calls, webhooks).

---

## 2. Trust Boundaries

1. **Browser ↔ Vercel / FastAPI:** Untrusted internet boundary; all inputs untrusted until JWT-verified and schema-validated.
2. **FastAPI ↔ Background Worker / PostgreSQL:** Internal trusted backend boundary; worker still enforces `user_id` ownership and RLS.
3. **Worker ↔ LLM Provider (Gemini):** LLM outputs are **semi-trusted/untrusted**—must pass deterministic Pydantic and DAG validation before acting.
4. **Worker ↔ External Tools / Web:** **Untrusted** external network data; vulnerable to prompt injection, SSRF, and oversized payloads.

---

## 3. Threats, Mitigations & Residual Risks

| Threat | Vector | Mitigation | Residual Risk |
| :--- | :--- | :--- | :--- |
| **Prompt Injection via Web/Tool Output** | Malicious webpage instructs agent to call sensitive tool or exfiltrate prompt | Strict tool allowlists, Pydantic argument validation, HITL approval on sensitive tools, untrusted-data framing | Model may still summarize misleading text into final report (mitigated by Reviewer agent & source citations) |
| **Cross-User Data Access (IDOR)** | Tampering with `execution_id`, `agent_id`, or `approval_id` | Mandatory `user_id == current_user.id` checks in repositories + PostgreSQL RLS | Misconfigured admin/service-role endpoint bypass (mitigated by code review & ownership tests) |
| **SSRF via URL Fetch Tool** | Agent or user supplies `http://169.254.169.254` or `127.0.0.1` | Scheme allowlist (`https://` / `http://`), DNS resolution check blocking private/loopback/link-local IPs, redirect re-validation | DNS rebinding window (mitigate by validating resolved IP at connection time) |
| **Runaway Loops / Cost Exhaustion** | Cyclic workflow or infinite retry draining Gemini quota | Deterministic DAG cycle rejection, `MAX_WORKFLOW_STEPS`, `MAX_TOOL_CALLS`, `DEFAULT_WORKFLOW_TOKEN_BUDGET`, rate limits | Multiple concurrent runs up to user quota (mitigate with user monthly soft/hard limits) |
| **Approval Bypass / Replay** | Replaying approval request or approving another user's run | Owner check on `approval_requests.user_id`, single-use state transition (`pending` → `approved`/`rejected`), `Idempotency-Key` | Compromised user session (mitigated by Supabase Auth session expiry & MFA options) |
| **Secret Leakage in Logs/Client** | Accidental logging of headers or exposing keys via `NEXT_PUBLIC_` | Central log redactor, strict env split, CI/PR diff checks | Developer misconfiguration of Vercel/Render env UI (mitigated by `PRODUCTION_CHECKLIST.md`) |
