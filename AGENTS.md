---
description: Master engineering instructions, architecture constraints, and session workflow rules for AgentFlow AI.
---

# AgentFlow AI — Master AI Assistant Instructions

You are working on **AgentFlow AI**, a production-oriented, full-stack multi-agent AI workflow orchestration platform. Follow these rules on every session without exception.

---

## 1. Required Reading Before Implementing Any Feature

Before editing or creating feature code, read:

1. This file (`AGENTS.md`)
2. `docs/PROJECT_CONTEXT.md`
3. `docs/development/PROJECT_STATUS.md`
4. Relevant architecture docs (`docs/architecture/SYSTEM_ARCHITECTURE.md`, `AGENT_ORCHESTRATION.md`, `DATABASE_SCHEMA.md`, `API_SPECIFICATION.md`)
5. Relevant engineering/design docs (`docs/design/DESIGN_SYSTEM.md`, `UI_UX_GUIDELINES.md`, `FRONTEND_GUIDELINES.md`, `BACKEND_GUIDELINES.md`, `SECURITY_GUIDELINES.md`)
6. Existing code, reusable UI components, backend services, and `.agents/skills/` procedures related to the task

Prepare a concise implementation plan before modifying files, and ask for user approval before destructive changes, database schema resets, production deployments, or major architectural deviations.

---

## 2. Approved Technology Stack (Do Not Silently Replace)

- **Frontend:** Next.js (App Router), React, TypeScript (`strict: true`), Tailwind CSS, shadcn/ui, Lucide React, `@xyflow/react`, TanStack Query, React Hook Form, Zod, Recharts.
- **Backend:** Python 3.12+, FastAPI, Pydantic v2, `asyncio`, `supabase-py`, Pytest, Ruff.
- **AI & Orchestration:** LangGraph (primary state-graph engine), LangChain (only when providing concrete value), Google Gemini API via the official `google-genai` SDK (never deprecated `google-generativeai`), behind a provider abstraction interface.
- **Database & Auth:** PostgreSQL on Supabase (accessed via `supabase-py` + Supabase SQL migrations), Supabase Auth (JWT), Row Level Security (RLS).
- **Hosting & CI:** Vercel (frontend), Render (backend API + background worker), Docker, GitHub Actions.

Do not introduce optional technologies (e.g., Redis, Celery, pgvector, LangSmith, Sentry) unless documented in an ADR with explicit adoption criteria and user approval.

---

## 3. Architecture & Separation of Concerns

- **Modular Monolith Backend:** Separate `api/` (routers), `services/` (business logic), `repositories/` (data access), `models/` (ORM), `schemas/` (Pydantic), `orchestration/` (LangGraph), `agents/`, `providers/`, `tools/`, and `core/` (config, security, logging).
- **Thin API Routes:** FastAPI route handlers must only parse/validate requests, enforce auth dependencies, delegate to services, and return typed schemas.
- **Provider Independence:** Workflow and agent orchestration logic must consume the internal LLM provider interface—never couple graph nodes directly to Gemini SDK types.
- **Definition vs. Execution:** Keep reusable workflow/agent definitions separate from immutable execution snapshots (`workflow_versions`, `workflow_executions`).
- **Durable Execution:** Long-running workflows must not depend on an open HTTP request or in-memory process state; execute via queued jobs with PostgreSQL checkpointing and idempotency keys.
- **Frontend Boundaries:** Never place business logic, database access, or private credentials (`SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`) in Next.js client code or `NEXT_PUBLIC_*` variables.

---

## 4. UI/UX & Design Consistency Rules

- **Dark-First Palette:** Follow the exact semantic tokens in `docs/design/DESIGN_SYSTEM.md` (`#09090B` main background, `#8B5CF6` primary purple, `#6366F1` secondary indigo, plus light mode tokens). Never hardcode arbitrary hex colors in pages or components.
- **Typography & Spacing:** `Inter` UI font, `JetBrains Mono` for code/logs/IDs, 4px spacing scale, standard radii (`6px`, `8px`, `12px`, `16px`).
- **Shared App Shell:** All authenticated routes must render inside the single shared application shell (collapsible sidebar, top bar, profile menu, theme toggle, approval indicator).
- **Component Reuse & States:** Inspect `frontend/src/components/` before creating new components. Every data-driven view must handle loading, empty, success, error, unauthorized, and partial states. Never display fabricated metrics as real application data.
- **Accessibility:** Target WCAG 2.2 AA (keyboard navigation, visible focus rings, ARIA labels, color-independent status badges).

---

## 5. Backend, AI & Security Non-Negotiables

- **API Versioning & Contracts:** Prefix routes with `/api/v1`. Use the standard error envelope and correlation/request IDs. Never leak stack traces to production clients.
- **Deterministic Validation:** Validate AI-generated plans (schema, allowed agent/tool IDs, DAG acyclicity) and tool arguments deterministically before execution.
- **Execution Guardrails:** Enforce `MAX_WORKFLOW_STEPS`, `MAX_TOOL_CALLS`, `DEFAULT_AGENT_TIMEOUT`, `MAX_AGENT_RETRIES`, and token budgets on every run.
- **Human-in-the-Loop (HITL):** Sensitive tool calls must trigger a LangGraph interrupt (`waiting_for_approval`) and require authenticated owner approval before resuming.
- **Security Hygiene:** Never commit `.env` files or secrets; redact tokens/keys from logs; validate JWTs and enforce user ownership + RLS on all user resources; treat external tool outputs as untrusted data.

---

## 6. During & After Every Session

- **During Implementation:** Reuse existing helpers, avoid duplication, preserve unrelated comments/docs, do not create placeholder features disguised as working behavior, and do not modify unrelated user changes.
- **After Implementation:**
  1. Review modified files.
  2. Run linters/formatters (`ruff check`, `ruff format --check`, `eslint`), type checks (`tsc --noEmit`), and tests (`pytest`, frontend unit tests) with mocked LLM providers by default.
  3. Verify affected UI responsiveness and states when applicable.
  4. Update relevant `docs/` files, `docs/development/PROJECT_STATUS.md`, and `docs/development/CHANGELOG.md`.
  5. Report only observed results. Use accurate statuses: `Planned`, `In Progress`, `Implemented`, `Tested`, `Deployment Verified`.
