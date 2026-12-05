# Deployment Guide — AgentFlow AI

Target deployment topology:
- **Frontend:** Vercel (Next.js App Router)
- **Backend API & Worker:** Render (Dockerized FastAPI Web Service + Dockerized Background Worker)
- **Database & Auth:** Supabase (Managed PostgreSQL + Supabase Auth)
- **CI:** GitHub Actions

---

## 1. Supabase Setup (Database & Auth)

1. Create separate **development** and **production** Supabase projects.
2. Enable **Email/Password** auth (and configure Site URL + Redirect URLs to match your Vercel domain, e.g., `https://agentflow.example.com/auth/callback` and `/reset-password`).
3. Use Supabase's **Connection Pooler** (Transaction/Session mode as appropriate—note `asyncpg` + SQLAlchemy and `langgraph-checkpoint-postgres` compatibility: use direct/session pooler string for Alembic migrations and verify `statement_cache_size=0` if using PgBouncer transaction pooling).
4. Apply Alembic migrations via CI or controlled release step:
   ```powershell
   alembic upgrade head
   ```
5. Verify PostgreSQL Row Level Security (RLS) is enabled on all user-owned tables.

---

## 2. Backend Deployment on Render

Deploy **two Render services** from the same `backend/Dockerfile` (or `backend/` root directory):

### 2.1 Render Web Service (FastAPI API)
- **Root Directory:** `backend`
- **Build:** Docker (`backend/Dockerfile`)
- **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- **Health Check Path:** `/api/v1/health`
- **Readiness Endpoint:** `/api/v1/ready`
- **Requirements:**
  - Set `CORS_ORIGINS` to the exact production Vercel URL(s) (never `*`).
  - Handle `SIGTERM` gracefully so active SSE streams close cleanly during deploys.
  - Note on Render Free/Starter Web tiers: idle sleep pauses the web process after inactivity; production workloads should use an always-on instance tier.

### 2.2 Render Background Worker (Orchestration Engine)
- **Service Type:** Render Background Worker (no public port)
- **Start Command:** `python -m app.worker`
- **Why Separate Worker:** Guarantees long-running LangGraph executions and checkpoint resumes are never interrupted by HTTP request timeouts or web service scaling/sleep.
- **Persistence:** Never store workflow state, logs, or artifacts on local Render ephemeral disks; persist everything in Supabase PostgreSQL.

---

## 3. Frontend Deployment on Vercel

1. Connect GitHub repository and set **Root Directory** to `frontend`.
2. Framework preset: **Next.js**.
3. Configure only `NEXT_PUBLIC_*` environment variables in Vercel Project Settings (`NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`).
4. Verify no `localhost` URLs exist in production builds and `SUPABASE_SERVICE_ROLE_KEY` is **never** configured on the frontend.

---

## 4. Continuous Integration (GitHub Actions)

Planned `.github/workflows/ci.yml` runs on every PR and push to `main`:
- **Backend Job:** Python 3.12 → `ruff check .` → `ruff format --check .` → `pytest` (mocked providers).
- **Frontend Job:** Node.js → `npm ci` → `npm run lint` → `npx tsc --noEmit` → `npm test` → `npm run build`.

---

## 5. Post-Deploy Smoke Verification

After deploying to staging/production:
1. `GET https://<api-domain>/api/v1/health` → `200 OK`
2. `GET https://<api-domain>/api/v1/ready` → `200 OK` (confirms DB connectivity)
3. Sign up / log in on Vercel URL → verify redirect to `/dashboard`
4. Create an agent → run a minimal workflow → confirm worker picks up job and SSE streams completion.
