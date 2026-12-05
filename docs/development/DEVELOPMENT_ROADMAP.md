# Development Roadmap — AgentFlow AI

AgentFlow AI is built incrementally across **9 phases (Phase 0–8)**. An **achievable MVP** is defined as completing **Phases 1–5** plus core **Phase 6–7** views for executing, monitoring, approving, and inspecting costs on multi-agent workflows before expanding polish and full production verification in Phase 8.

---

## Phase Overview & MVP Boundary

| Phase | Name | Scope Summary | Target |
| :--- | :--- | :--- | :--- |
| **0** | Project Foundation | Docs, architecture, design tokens, rules/skills, env templates, Git hygiene | Foundation |
| **1** | Application Foundation | FastAPI skeleton, Next.js skeleton, DB connection, Supabase Auth, AppShell, CI | Foundation |
| **2** | Core Agent Engine | Agent CRUD, Gemini (`google-genai`) provider, structured outputs, sequential LangGraph | Core Engine |
| **3** | Intelligent Orchestration | AI task planning, DAG validator, parallel execution, workflow versions, durable worker | **MVP Core** |
| **4** | Tools & Integrations | Controlled tool registry, web search/fetch (SSRF guarded), permissions, tool logs | **MVP Core** |
| **5** | Reliability & HITL | Postgres checkpoints, approval pause/resume, retries, timeouts, cancel, idempotency | **MVP Core** |
| **6** | Monitoring & Analytics | SSE live events, execution history, token/cost estimation, budgets, analytics APIs | **MVP Observability** |
| **7** | Complete Frontend Experience | Visual builder (`@xyflow/react`), live monitor, Approval Center, Analytics charts, Settings | **MVP UI** |
| **8** | Production Readiness | E2E/integration tests, security review, Vercel/Render/Supabase prod deploy, smoke tests | Production |

---

## Detailed Phase Breakdown

### Phase 0 — Project Foundation
- **Deliverables:** Root docs (`README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md`), `docs/` suite, `.agents/` rules & skills, `.gitignore`, `.editorconfig`, `.gitattributes`, `.dockerignore`, `.env.example` templates.
- **Verification:** Documentation consistency check, zero secrets, `.gitignore` protects `.env*`.

### Phase 1 — Application Foundation
- **Dependencies:** Phase 0 complete; Supabase dev project credentials configured locally.
- **Deliverables:**
  - `backend/`: FastAPI app, Pydantic settings validation, structured logging, `/api/v1/health` & `/api/v1/ready`, async SQLAlchemy + Alembic initial schema (`user_profiles`), Supabase JWT verification dependency, Dockerfile.
  - `frontend/`: Next.js App Router + strict TypeScript + Tailwind + semantic design tokens + `Inter`/`JetBrains Mono` + Supabase Auth pages (`/login`, `/register`, `/forgot-password`) + shared `AppShell` + `/dashboard` placeholder shell.
  - `.github/workflows/ci.yml`: Ruff lint/format, Pytest, ESLint, `tsc --noEmit`, Next.js build.
- **Acceptance Criteria:** Authenticated user can log in via Supabase, call `GET /api/v1/me`, and view `AppShell`; CI passes.

### Phase 2 — Core Agent Engine
- **Dependencies:** Phase 1 complete; `GEMINI_API_KEY` configured in `backend/.env`.
- **Deliverables:** `agents` table & CRUD API, starter templates, `BaseLLMProvider` + `GeminiProvider` (`google-genai`), structured Pydantic output parsing, basic sequential LangGraph execution runner, Agent Management UI.
- **Verification:** Pytest unit/API tests with mocked LLM provider; manual smoke run of a 2-agent sequential chain.

### Phase 3 — Intelligent Workflow Orchestration
- **Dependencies:** Phase 2 complete.
- **Deliverables:** `workflows`, `workflow_versions`, `workflow_executions`, `task_executions` migrations; AI Planner producing candidate DAGs; deterministic DAG validator (cycle detection, active-agent/tool checks, step caps); parallel LangGraph fan-out/fan-in; dedicated worker (`python -m app.worker`) claiming runs via `FOR UPDATE SKIP LOCKED`.
- **Verification:** Cycle-rejection unit tests, parallel state-reducer tests, worker claim/lease tests.

### Phase 4 — Tools and External Integrations
- **Dependencies:** Phase 3 complete.
- **Deliverables:** `tools`, `agent_tool_permissions`, `tool_executions` tables; tool registry; web search tool, SSRF-guarded URL fetch tool, JSON transform tool, simulated approval-gated external webhook tool; argument/output schema validation; Tools catalog UI.
- **Verification:** SSRF block tests (localhost/private IP rejection), unauthorized tool rejection tests, tool timeout tests.

### Phase 5 — Reliability and Human Approval
- **Dependencies:** Phase 3 & Phase 4 complete.
- **Deliverables:** `langgraph-checkpoint-postgres` persistence; `approval_requests` table & APIs; LangGraph `interrupt` / `Command(resume=...)` flow; bounded exponential-backoff retries; execution timeouts; cancellation; idempotency keys on run creation, approvals, and tools; lease-expiry recovery sweep.
- **Verification:** Mocked HITL pause → owner approve/reject → resume tests; cross-user approval rejection (403/404) tests; idempotency duplicate-prevention tests.

### Phase 6 — Monitoring and Analytics
- **Dependencies:** Phase 3–5 complete.
- **Deliverables:** `execution_events`, `model_pricing_configs`, `token_usage_records` tables; SSE `/api/v1/executions/{id}/events` with `Last-Event-ID` / `since_sequence` replay; workflow token budget enforcement; `/analytics/overview` and `/analytics/usage` endpoints.
- **Verification:** SSE replay tests, budget-exhaustion termination tests, real-data aggregation tests.

### Phase 7 — Complete Frontend Experience
- **Dependencies:** Phase 6 APIs available.
- **Deliverables:** Complete Overview Dashboard, Workflows list & Details, `@xyflow/react` Visual Builder, Live Execution Monitor (graph + timeline + `LogViewer`), Human Approval Center, Usage & Cost Analytics (Recharts), Settings & Security pages.
- **Verification:** Frontend component/form/state tests, responsive checks (`375px`, `768px`, `1280px+`), WCAG 2.2 AA audit, Next.js production build.

### Phase 8 — Production Readiness
- **Dependencies:** Phases 1–7 complete.
- **Deliverables:** End-to-end integration tests (Playwright if adopted), security review against `THREAT_MODEL.md`, Vercel frontend deployment, Render web + worker Docker deployments, Supabase production migrations + RLS verification, production smoke tests, final documentation pass.
- **Acceptance Criteria:** Production checklist (`docs/deployment/PRODUCTION_CHECKLIST.md`) 100% signed off.
