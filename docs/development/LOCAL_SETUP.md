# Local Development Setup (Windows 11) — AgentFlow AI

---

## 1. Prerequisites

- **OS:** Windows 10/11 (PowerShell 5.1+)
- **Python:** 3.12+ (`python --version`)
- **Node.js:** 22+ LTS or 24+ (`node --version`, `npm --version`)
- **Git:** 2.40+ (`git --version`)
- **Supabase Project:** `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (or legacy `SUPABASE_SERVICE_ROLE_KEY`), and frontend `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- **Gemini API:** `GEMINI_API_KEY` for live agent responses

---

## 2. Environment Files Setup

Copy the tracked `.env.example` templates if local `.env` files do not already exist:

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env.local
```

Populate `backend/.env` and `frontend/.env.local` (or `frontend/.env`). Never commit actual `.env` files. See [ENVIRONMENT_VARIABLES.md](../deployment/ENVIRONMENT_VARIABLES.md).

---

## 3. Apply Supabase SQL Schema (One-Time Setup)

Open your **Supabase Dashboard → SQL Editor** and run in order:
1. [supabase/migrations/202612050001_initial_schema.sql](../../supabase/migrations/202612050001_initial_schema.sql)
2. [supabase/migrations/202612060001_universal_automation.sql](../../supabase/migrations/202612060001_universal_automation.sql)

This creates all core tables (`profiles`, `tools`, `agents`, `agent_tool_permissions`, `workflows`, `workflow_versions`, `workflow_steps`, `executions`, `agent_outputs`, `execution_logs`, `approval_requests`, `model_pricing_configs`, `model_usage`) and universal automation tables (`integration_connections`, `workflow_triggers`, `webhook_receipts`, `business_leads`, `workflow_artifacts`, `audit_logs`), indexes, triggers, and Row Level Security (RLS) policies idempotently.

---

## 4. Install Dependencies & Seed Data

```powershell
# Backend Python virtual environment
python -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install --upgrade pip
backend\.venv\Scripts\pip.exe install -e "backend[dev]"

# Optional CLI seed (also runs automatically on first user sign-in)
Push-Location backend
.\.venv\Scripts\python.exe -m app.services.seed
Pop-Location

# Frontend dependencies
npm --prefix frontend install
```

---

## 5. Run Full Stack With One Command

From the repository root (`e:\Personal_Projects\AgentFlow AI`):

```powershell
npm run dev
```

This starts all three local processes together in one terminal on Windows 11:
- **Backend API (FastAPI):** `http://localhost:8000` (`/api/v1/health`, `/api/v1/ready`, `/api/v1/docs`)
- **Background Worker:** LangGraph Supabase queue worker (`python -m app.worker`)
- **Frontend (Next.js):** `http://localhost:3000`

---

## 6. Verification Commands

```powershell
# Backend
Push-Location backend
.\.venv\Scripts\ruff.exe check .
.\.venv\Scripts\ruff.exe format --check .
.\.venv\Scripts\pytest.exe -v
Pop-Location

# Frontend
npm --prefix frontend run lint
npm --prefix frontend run typecheck
npm --prefix frontend test
npm --prefix frontend run build
```
