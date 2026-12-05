# Security Guidelines — AgentFlow AI

## 1. Authentication & Authorization

- **JWT Verification:** Every protected `/api/v1` endpoint must verify the Supabase JWT signature, expiration (`exp`), and audience (`SUPABASE_JWT_AUDIENCE`).
- **Resource Ownership:** Every repository query for agents, workflows, versions, executions, approvals, logs, and token usage **must** filter by `user_id == current_user.id`.
- **PostgreSQL RLS:** Enable Row Level Security on all user-owned tables as defense-in-depth (`auth.uid() = user_id`).
- **Session Hygiene:** Never store `SUPABASE_SERVICE_ROLE_KEY` in Next.js server components exposed to clients or in `NEXT_PUBLIC_*` variables; keep service-role access strictly on the backend.

---

## 2. Secret Management & Logging

- **No Hardcoded Credentials:** Never commit API keys, database URLs with passwords, or tokens. Keep `.env` files ignored by Git.
- **Log Redaction:** Redact `Authorization`, `Cookie`, `api_key`, `token`, `password`, and `service_role` fields before emitting structured logs.
- **Error Sanitization:** Never return raw Python tracebacks, SQL statements, or environment details in API error responses.

---

## 3. Input Validation & Web Security

- **Schema Validation:** Validate all request payloads via Pydantic v2 (backend) and Zod (frontend).
- **SQL Injection Prevention:** Use parameterized `supabase-py` PostgREST query builders exclusively; never interpolate user input into raw SQL strings.
- **XSS Prevention:** Sanitize/escape rendered markdown/HTML outputs on the frontend (never use `dangerouslySetInnerHTML` on unescaped LLM/tool outputs).
- **CORS Allowlist:** Configure `CORS_ORIGINS` strictly to explicit approved frontend origins (never `*` with credentials).
- **Rate Limiting:** Apply per-user/IP rate limits on auth-adjacent, planning, and execution-creation endpoints.

---

## 4. AI & Tool Execution Security

- **Prompt Injection Defense:**
  - Isolate trusted system instructions from untrusted user objectives and external tool outputs using clear structural boundaries.
  - Treat every external web page, API response, and tool output as untrusted data—never execute arbitrary instructions extracted from retrieved content.
- **Controlled Tool Registry:**
  - Agents may call only tools explicitly assigned in `agent_tool_permissions`.
  - Validate every tool argument against a strict Pydantic schema before execution.
- **SSRF Protection:**
  - Outbound HTTP/URL fetch tools must reject `file://`, `ftp://`, localhost/loopback (`127.0.0.1`, `::1`), link-local (`169.254.0.0/16`), and private RFC1918/ULA IP ranges (resolving DNS safely and blocking redirects to internal IPs).
- **Human-in-the-Loop (HITL):**
  - Sensitive/side-effecting tools must pause execution (`waiting_for_approval`), present proposed arguments and consequences, and verify authenticated owner identity before resuming.
  - Never allow API parameters or LLM outputs to bypass approval flags.
