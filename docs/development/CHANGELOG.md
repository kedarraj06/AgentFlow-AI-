# Changelog — AgentFlow AI

All notable milestones, architectural decisions, and phase completions are recorded here using [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) principles.

---

## [Unreleased]

### Supabase-Only Backend Migration (2026-12-05)
- **Changed:** Replaced SQLAlchemy, `asyncpg`, `psycopg`, Alembic, and `DATABASE_URL` requirement with the official `supabase-py` SDK (`app/core/supabase_client.py` and `app/repositories/supabase_repo.py`).
- **Added:** Idempotent Supabase SQL migration [202612050001_initial_schema.sql](../../supabase/migrations/202612050001_initial_schema.sql) defining all application tables, indexes, triggers, and RLS policies.
- **Changed:** Updated `Settings` validation to require `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (or legacy `SUPABASE_SERVICE_ROLE_KEY`), updated `.env.example` templates and documentation.

### Full-Stack Local Implementation (2026-12-05)
- **Added (`backend/`):** Modular FastAPI `/api/v1` service, Supabase ES256/JWKS JWT verification, SSRF validator, structured JSON log redactor, `GeminiProvider` (`google-genai`), controlled tool registry, LangGraph orchestration engine, background worker, idempotent seed script, and Pytest suite.
- **Added (`frontend/`):** Next.js 15 App Router application with semantic dark/light design tokens, Supabase Auth pages, shared `AppShell`, Dashboard, Workflows & `@xyflow/react` Visual Builder, Agents, Tools, Executions & live SSE monitor, Approvals, Recharts Analytics, and Settings.
- **Added (Root & CI):** Windows 11-compatible `npm run dev` launcher and `.github/workflows/ci.yml`.
