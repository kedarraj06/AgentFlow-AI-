---
name: prepare-deployment
description: >-
  Use this skill when preparing AgentFlow AI for staging or production
  deployment across Vercel, Render, and Supabase to verify builds, migrations,
  environment variables, and smoke checks.
---

# Prepare Deployment

## Steps

1. **Read Deployment Standards:**
   - Read `docs/deployment/DEPLOYMENT_GUIDE.md`, `docs/deployment/ENVIRONMENT_VARIABLES.md`, and `docs/deployment/PRODUCTION_CHECKLIST.md`.
2. **Verify Quality Gates & Builds:**
   - Backend: `ruff check .`, `ruff format --check .`, `pytest`, and verify `backend/Dockerfile` builds cleanly.
   - Frontend: `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`.
3. **Verify Environment & Configuration Separation:**
   - Confirm no hardcoded `localhost` URLs in production code paths.
   - Confirm `DEBUG=false`, strict `CORS_ORIGINS`, Render Web + Render Background Worker start commands, and Vercel `NEXT_PUBLIC_*` variables only.
4. **Require Explicit User Approval:**
   - Never run production database migrations or trigger production deployments without explicit user confirmation.
   - After approved deployment, execute post-deploy `/api/v1/health`, `/api/v1/ready`, and end-to-end smoke checks.
