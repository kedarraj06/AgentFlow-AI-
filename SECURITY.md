# Security Policy — AgentFlow AI

Security is a core architectural requirement of **AgentFlow AI**, not an afterthought. Because the platform orchestrates autonomous LLM agents, executes external tools, and manages user workflows, all contributors and AI coding sessions must adhere to these rules.

---

## 1. Core Security Principles

1. **Zero Secrets in Code or Version Control:** Never commit `.env`, API keys, JWT secrets, database passwords, or `SUPABASE_SERVICE_ROLE_KEY`. Use `.env.example` templates with safe placeholders.
2. **Strict Frontend/Backend Boundary:** Keep all private credentials (`GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`) strictly on the backend. Never prefix private keys with `NEXT_PUBLIC_`.
3. **Authentication & Ownership Enforcement:** Validate Supabase JWTs on every protected `/api/v1` endpoint, enforce resource ownership checks in backend services, and backstop data isolation with PostgreSQL Row Level Security (RLS).
4. **Untrusted Data & Prompt Injection Defense:** Treat user objectives, web-retrieved content, and external tool outputs as untrusted data. Never grant raw shell/SQL access or allow unvalidated LLM output to bypass tool allowlists.
5. **Human-in-the-Loop (HITL) for Sensitive Actions:** Tools classified as sensitive or side-effecting must pause workflow execution (`waiting_for_approval`) and require explicit authenticated owner approval before execution.
6. **Least Privilege & Execution Guardrails:** Enforce per-agent tool allowlists, schema validation on tool inputs/outputs, SSRF protections on outbound HTTP calls, timeouts, retry caps, step limits, and token budgets.
7. **Safe Logging & Error Handling:** Redact credentials, Authorization headers, and sensitive payloads from structured logs. Never expose internal stack traces to production clients.
8. **No Unapproved Destructive Actions:** Never drop production tables, reset live databases, expose secrets, or deploy to production without explicit user authorization.

---

## 2. Reporting a Vulnerability

If you discover a security vulnerability in AgentFlow AI:

1. **Do not** open a public issue or post exploit details in public channels.
2. Report the finding privately to the repository maintainer with:
   - Description of the affected component or endpoint
   - Steps to reproduce or minimal proof of concept
   - Potential impact and suggested remediation (if known)
3. Rotate any exposed credentials immediately if secret leakage is suspected.

---

## 3. Authoritative Security Documentation

- Engineering rules & controls: [docs/security/SECURITY_GUIDELINES.md](docs/security/SECURITY_GUIDELINES.md)
- Assets, trust boundaries & threats: [docs/security/THREAT_MODEL.md](docs/security/THREAT_MODEL.md)
- Environment variable visibility rules: [docs/deployment/ENVIRONMENT_VARIABLES.md](docs/deployment/ENVIRONMENT_VARIABLES.md)
