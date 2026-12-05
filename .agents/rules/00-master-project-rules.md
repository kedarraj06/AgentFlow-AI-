---
trigger: always_on
---

# Master Project Rules — AgentFlow AI

1. Before implementing any feature, read `AGENTS.md`, `docs/PROJECT_CONTEXT.md`, `docs/development/PROJECT_STATUS.md`, and the relevant architecture/design docs.
2. Follow the approved technology stack strictly (Next.js App Router + TypeScript strict + Tailwind + shadcn/ui + `@xyflow/react` + TanStack Query + RHF/Zod + Recharts; Python FastAPI + Pydantic + async SQLAlchemy + Alembic + LangGraph + `google-genai` + Supabase PostgreSQL).
3. Do not create placeholder implementations disguised as working features, fake dashboard metrics, or unapproved optional dependencies.
4. Keep documentation, `docs/development/PROJECT_STATUS.md`, and `docs/development/CHANGELOG.md` accurate after every completed change.
5. Never mark features as tested or deployment-verified unless the corresponding checks actually ran and passed.
