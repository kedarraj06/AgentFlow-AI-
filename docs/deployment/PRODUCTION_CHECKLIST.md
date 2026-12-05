# Production Readiness Checklist — AgentFlow AI

Complete and verify every item below before marking Phase 8 (`Deployment Verified`) complete.

## 1. Security & Access Control
- [ ] `DEBUG=false` and `APP_ENV=production` on backend web and worker services
- [ ] No `.env` files, API keys, or `SUPABASE_SERVICE_ROLE_KEY` committed in Git or present in Next.js client bundles
- [ ] `CORS_ORIGINS` restricted strictly to production frontend domain(s)
- [ ] Supabase JWT validation active on all protected `/api/v1` routes
- [ ] PostgreSQL Row Level Security (RLS) enabled and verified on all user-owned tables
- [ ] SSRF protection verified on outbound fetch tools
- [ ] Human-in-the-Loop approval gate verified for all sensitive tools
- [ ] Structured logs verified to redact tokens, keys, and passwords

## 2. Testing & Code Quality
- [ ] Backend `ruff check .` and `ruff format --check .` pass
- [ ] Backend `pytest` suite passes (auth, ownership, DAG validation, HITL, retries, idempotency)
- [ ] Frontend `npm run lint` and `npx tsc --noEmit` pass
- [ ] Frontend tests and `npm run build` pass
- [ ] GitHub Actions CI green on release commit

## 3. Database & Migrations
- [ ] Separate production Supabase project provisioned with automated backups enabled
- [ ] `supabase/migrations/202612050001_initial_schema.sql` applied cleanly to production Supabase project
- [ ] `/api/v1/ready` confirms `supabase: connected` and `schema: ready`
- [ ] Idempotent catalog & baseline seed verified

## 4. Infrastructure & Observability
- [ ] Render Web Service deployed with `/api/v1/health` and `/api/v1/ready` passing
- [ ] Render Background Worker running `python -m app.worker` and claiming jobs
- [ ] Vercel frontend deployed with production `NEXT_PUBLIC_*` environment variables and Supabase Auth redirect URLs configured
- [ ] Zero hardcoded `localhost` references in production frontend/backend config
- [ ] End-to-end smoke test completed (Login → Agent → Run Workflow → SSE Monitor → Approval → Analytics)
