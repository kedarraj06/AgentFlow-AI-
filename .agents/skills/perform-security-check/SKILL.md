---
name: perform-security-check
description: >-
  Use this skill when auditing AgentFlow AI code, dependencies, environment
  configs, or API routes for security vulnerabilities, secret leaks, or
  AI/tool safety regressions.
---

# Perform Security Check

## Steps

1. **Secret & Git Hygiene Audit:**
   - Check `git status` and diffs to confirm no `.env` (other than `.env.example`), `.pem`, `.key`, or service-account JSON files are staged/tracked.
   - Scan codebase for accidental hardcoded API keys, `SUPABASE_SERVICE_ROLE_KEY`, or private credentials in `frontend/` or `NEXT_PUBLIC_*` variables.
2. **AuthN, AuthZ & RLS Check:**
   - Verify all protected `/api/v1` endpoints require `get_current_user` and filter repositories by `user_id`.
   - Verify new user-owned tables include PostgreSQL RLS policies.
3. **AI & Tool Safety Check:**
   - Verify deterministic plan/DAG validation before execution.
   - Verify per-agent tool allowlists, Pydantic tool input validation, SSRF blocks on outbound HTTP tools, and HITL interrupts on sensitive tools.
   - Verify CORS allowlist, error envelope sanitization (no stack traces), and log redaction.
4. **Report Findings:**
   - Summarize verified checks, severity of any findings, and concrete remediation steps before proceeding.
