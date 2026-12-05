# Local Development Setup (Windows PowerShell) — AgentFlow AI

> **Note:** Phase 0 has established documentation and environment templates only. Runtime `backend/` and `frontend/` packages will be scaffolded in **Phase 1**. The commands below define the standard Windows PowerShell 5.1 setup workflow for Phase 1 onward.

---

## 1. Prerequisites

- **OS:** Windows 10/11 (PowerShell 5.1+)
- **Python:** 3.12+ (`python --version`)
- **Node.js:** 22+ LTS or 24+ (`node --version`, `npm --version`)
- **Git:** 2.40+ (`git --version`)
- **Database & Auth:** A development **Supabase** project (PostgreSQL connection string, Project URL, Publishable/Anon Key, and Service Role Key)
- **LLM API:** A Google AI Studio / Gemini API key (`GEMINI_API_KEY`) for manual live agent smoke runs (not required for mocked unit tests)
- **Optional:** Docker Desktop for testing production backend containers locally

---

## 2. Environment Files Setup

Copy the tracked `.env.example` templates into local untracked environment files:

```powershell
# Backend private configuration
Copy-Item backend\.env.example backend\.env

# Frontend public configuration
Copy-Item frontend\.env.example frontend\.env.local
```

Populate `backend\.env` and `frontend\.env.local` with your development Supabase and Gemini credentials. Never commit `.env` or `.env.local`. See [docs/deployment/ENVIRONMENT_VARIABLES.md](../deployment/ENVIRONMENT_VARIABLES.md).

---

## 3. Backend Setup (Available Starting Phase 1)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -e ".[dev]"

# Apply database migrations
alembic upgrade head

# Start FastAPI API server (Terminal 1)
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

# Start Background Orchestration Worker (Terminal 2, starting Phase 3)
python -m app.worker
```

Backend checks:
```powershell
ruff check .
ruff format --check .
pytest
```

---

## 4. Frontend Setup (Available Starting Phase 1)

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

Frontend checks:
```powershell
npm run lint
npx tsc --noEmit
npm test
npm run build
```

---

## 5. PowerShell Tips for Contributors

- Use `;` instead of `&&` when chaining commands in Windows PowerShell 5.1.
- If PowerShell blocks `.venv\Scripts\Activate.ps1` due to execution policy, run:
  `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`
