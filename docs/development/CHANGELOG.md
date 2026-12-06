# Changelog — AgentFlow AI

All notable milestones, architectural decisions, and phase completions are recorded here using [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) principles.

---

## [Unreleased]

### Complete Professional UI/UX Redesign & Canvas-First Workflow Studio (2026-12-06)
- **Changed (`frontend/src/styles/tokens.css`, `frontend/tailwind.config.ts`, `frontend/src/components/ui/primitives.tsx`, `frontend/src/styles/globals.css`):** Standardized Light and Dark theme palettes with flat `--accent-primary` (`#7C3AED`) / `--accent-primary-hover` (`#6D28D9`) primary CTAs, clean React Flow minimap/mask styling, and accessible contrast.
- **Changed (`frontend/src/components/layout/AppShell.tsx`):** Redesigned global app chrome with grouped navigation (`Workspace`, `Resources`, `Operations`, `Insights`, `Administration`), `228px` expanded / `60px` collapsed rail (`localStorage`-persisted, auto-collapsed on workflow builder routes), compact `56px` header with breadcrumbs, approval badge, theme toggle, avatar menu, and Focus Mode support.
- **Changed (`frontend/src/components/builder/`, `frontend/src/app/(app)/workflows/[id]/builder/page.tsx`):** Rebuilt the Visual Workflow Studio around a canvas-first layout (`>=76%` canvas area on desktop viewports) featuring compact `224px` `StudioNodeCard` nodes, floating top/bottom toolbars, contextual `NodeLibrarySidebar` (Favorites, Recents, Recommended, category pills), contextual click-to-open `NodeInspectorPanel` (`Parameters`, `Input`, `Output`, `Settings`), toggleable `AiWorkflowAssistantDrawer`, collapsed `36px` `StudioExecutionDrawer`, `144x92px` hideable minimap, and mobile-safe header wrapping (`390x844`).
- **Changed (`frontend/src/app/(app)/{workflows,leads,settings}/page.tsx`, `frontend/tests/builderAndPages.test.tsx`):** Added Grid/Table view switcher and mode filtering to Workflows, slide-over Lead Details drawer to Leads, 4-tab layout to Settings, and updated unit tests.

### Universal Business Automation, Visual Studio & Multi-Mode Platform Upgrade (2026-12-06)
- **Added (`supabase/migrations/202612060001_universal_automation.sql`):** Additive RLS-protected tables `integration_connections`, `workflow_triggers`, `webhook_receipts`, `business_leads`, `workflow_artifacts`, `audit_logs`, plus `workflows`/`workflow_steps` mode and `node_type`/`config_json`/`edge_metadata`/`error_policy` columns.
- **Added (`backend/app/nodes/registry.py`, `backend/app/orchestration/expressions.py`, `backend/app/services/logic_executor.py`, `backend/app/services/code_sandbox.py`):** 3-mode orchestration engine supporting zero-LLM business automations, eval-free `{{node.output.field | default}}` expressions, conditional multi-branch routing + skips, `error_policy` (`fail`/`continue`), and isolated Python/JavaScript/JSON transform sandboxes.
- **Added (`backend/app/core/crypto.py`, `backend/app/services/integrations.py`, `backend/app/providers/openai_provider.py`, `backend/app/providers/anthropic_provider.py`, `backend/app/providers/factory.py`):** Fernet encryption & masked previews, Google Workspace OAuth 2.0 (Sheets, Forms, Gmail, Drive, Calendar), Slack, Telegram, Notion, GitHub, HTTP Request, and BYOK multi-LLM provider resolution.
- **Added (`backend/app/services/lead_scoring.py`, `templates.py`, `node_tester.py`, `cron_utils.py`, `worker.py`):** Deterministic Hot/Warm/Cold lead qualification, 12 verified workflow templates (including the Google Forms Lead Automation reference pipeline), single-node dry-run tester, cron trigger polling, `.xlsx`/`.csv` exports (`openpyxl`), and HITL Edit-and-Approve payload overrides.
- **Added (`frontend/src/components/builder/`, `frontend/src/app/(app)/{integrations,templates,assistant,leads,artifacts}/`):** Complete 3-panel Visual Workflow Studio with Monaco Editor, draggable node library, variable chips, live execution & AI Co-Pilot drawers, Integrations Hub, Templates Gallery, AI Workflow Assistant, Real Lead CRM Dashboard, Artifacts Library, and HITL payload editing in Approvals.

### Global Rich AI Response Rendering, Execution Monitor Redesign & PDF/Word Export (2026-12-06)
- **Added (`backend/app/schemas/rich_response.py`, `backend/app/services/report_formatter.py`):** Versioned `RichResponse` v1.0 schema supporting typed content blocks, adaptive `response_type`, safe URL sanitization, bounded repair & Markdown fallback for historical runs, and citation verification against real retrieval tool calls.
- **Changed (`backend/app/orchestration/engine.py`, `backend/app/agents/runner.py`, `backend/app/services/seed.py`):** Separated primary Writer deliverables from Reviewer quality review feedback (`review` metadata), added a bounded 1-pass revision loop when Reviewer flags critical gaps, and improved agent formatting guidance.
- **Added (`backend/app/services/exporter.py`, `backend/app/api/v1/routers/executions.py`):** Added authenticated `GET /api/v1/executions/{execution_id}/export?format=pdf|docx|md|json` powered by `reportlab`, `python-docx`, `matplotlib` (`Agg`), and `pillow` with SSRF-guarded external image embedding.
- **Added (`frontend/src/components/responses/`):** Implemented the centralized XSS-safe AI response rendering suite (`RichResponseRenderer`, `MarkdownRenderer` with `remark-gfm`/`remark-math`/`rehype-katex`/`rehype-sanitize`, `ReportViewer` with TOC & fullscreen reader, `ReportChart`, `WorkflowDiagram` / `ExecutionDagGraph`, `CodeBlock`, `ReportExportMenu`, and `ResponseErrorBoundary`).
- **Changed (`frontend/src/app/(app)/`):** Redesigned `/executions/[id]` into a results-first 5-tab Execution Monitor (`Final Result`, `Workflow Visualization`, `Agent Activity`, `Sources`, `Technical Logs`), and upgraded `Approvals`, `Executions`, `Dashboard`, `Workflows`, `Tools`, `Agents`, and `Analytics` to use rich formatted previews and semantic theme tokens.

### Planner Agent Resolution & Single-Service Worker Option (2026-12-06)
- **Fixed (`backend/app/services/planner.py`):** Added normalized name, slug, and role alias resolution in `resolve_planned_agent()` so LLM-planned `agent_role` values like `"Research Agent"` or `"Analysis Agent"` map cleanly to the matching active agents instead of falling back to the newest agent.
- **Added (`backend/app/core/config.py`, `backend/app/worker.py`, `backend/app/main.py`):** Added optional `ENABLE_EMBEDDED_WORKER` (`false` by default) to run the background queue worker inside the FastAPI lifespan for single-service Render Web deployments.

### Supabase-Only Backend Migration (2026-12-05)
- **Changed:** Replaced SQLAlchemy, `asyncpg`, `psycopg`, Alembic, and `DATABASE_URL` requirement with the official `supabase-py` SDK (`app/core/supabase_client.py` and `app/repositories/supabase_repo.py`).
- **Added:** Idempotent Supabase SQL migration [202612050001_initial_schema.sql](../../supabase/migrations/202612050001_initial_schema.sql) defining all application tables, indexes, triggers, and RLS policies.
- **Changed:** Updated `Settings` validation to require `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (or legacy `SUPABASE_SERVICE_ROLE_KEY`), updated `.env.example` templates and documentation.

### Full-Stack Local Implementation (2026-12-05)
- **Added (`backend/`):** Modular FastAPI `/api/v1` service, Supabase ES256/JWKS JWT verification, SSRF validator, structured JSON log redactor, `GeminiProvider` (`google-genai`), controlled tool registry, LangGraph orchestration engine, background worker, idempotent seed script, and Pytest suite.
- **Added (`frontend/`):** Next.js 15 App Router application with semantic dark/light design tokens, Supabase Auth pages, shared `AppShell`, Dashboard, Workflows & `@xyflow/react` Visual Builder, Agents, Tools, Executions & live SSE monitor, Approvals, Recharts Analytics, and Settings.
- **Added (Root & CI):** Windows 11-compatible `npm run dev` launcher and `.github/workflows/ci.yml`.
