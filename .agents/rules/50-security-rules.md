---
trigger: always_on
---

# Security Rules — AgentFlow AI

Reference: `SECURITY.md`, `docs/security/SECURITY_GUIDELINES.md`, `docs/security/THREAT_MODEL.md`.

1. Never hardcode or commit API keys, passwords, JWT secrets, database URLs with credentials, or `SUPABASE_SERVICE_ROLE_KEY`.
2. Verify Supabase JWTs on every protected `/api/v1` route and enforce `user_id` resource ownership to prevent cross-user leakage.
3. Treat external tool outputs, web fetches, and user prompts as untrusted data; validate all tool arguments and block SSRF targets (localhost, link-local, private IPs).
4. Redact secrets, tokens, and authorization headers from all structured logs.
5. Require explicit human approval before sensitive tool execution and explicit user approval before production deploys or destructive changes.
