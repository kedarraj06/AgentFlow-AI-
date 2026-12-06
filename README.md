# AgentFlow AI

> **Project Status:** Local Full-Stack Implemented & Verified (`staging` / `main` synced). Production deployment (Vercel, Render) in progress.

AgentFlow AI is a production-oriented, full-stack **multi-agent AI workflow orchestration platform**. It enables users to design, configure, execute, monitor, and govern multi-agent workflows where specialized AI agents collaborate through structured shared state, invoke permissioned tools, pause for human-in-the-loop approvals, and produce auditable results with cost and token visibility.

---

## Problem Statement

Single-prompt LLM interactions struggle with complex, multi-step objectives that require planning, external retrieval, structured analysis, verification, and human oversight. Conversely, ad-hoc agent scripts lack persistent state, execution observability, permission boundaries, retry/recovery guarantees, and cost controls.

## Objectives

- **Reusable Orchestration:** Provide a general-purpose multi-agent platform (not a single hardcoded assistant) supporting sequential, parallel, and conditional execution graphs.
- **Execution Transparency:** Surface real-time workflow status, intermediate task outputs, tool calls, execution timelines, and estimated token/API costs.
- **Safety & Governance:** Enforce tool permissions, deterministic plan/output validation, execution budgets, idempotency guards, and human-in-the-loop (HITL) approval gates before sensitive operations.
- **Production Durability:** Separate workflow definitions from durable execution instances with PostgreSQL-backed checkpointing and recovery.

---

## Core Capabilities

- **3-Mode Unified Workflow Engine:** Build zero-LLM deterministic **Business Automations**, autonomous **Multi-Agent AI Workflows**, or **Hybrid Orchestration** workflows uniting triggers, conditional logic, isolated code, AI agents, app actions, and human approvals.
- **3-Panel Visual Workflow Studio:** Interactive `@xyflow/react` Studio featuring a searchable node library, drag-and-drop canvas with copy/paste/undo/redo/auto-layout, multi-port conditional branch routing (`if_else`, `switch`, `lead_score`), Monaco Editor for isolated Python/JS/JSON transforms, expression mapping (`{{trigger.output.field | 'default'}}`), single-node testing, and bottom AI Co-Pilot & Live Execution drawers.
- **Integrations Hub & Google Workspace OAuth 2.0:** Fernet-encrypted credential vault supporting Google Workspace OAuth (Sheets, Forms, Gmail, Drive, Calendar), Slack, Telegram, Notion, GitHub, HTTP Bearer/REST requests, and BYOK OpenAI / Anthropic / Gemini keys.
- **Webhook, Cron & Google Forms Lead Automation:** Token-authenticated webhook receivers with idempotent replay protection (`webhook_receipts`), 5-field UTC cron scheduling in the worker, deterministic Hot/Warm/Cold lead scoring (`business_leads`), and real CRM pipeline analytics (`/leads`).
- **AI Agent Management & Multi-LLM Providers:** Configurable agent profiles (`gemini`, `openai`, `anthropic`) with tool permissions, timeouts, retry policies, and BYOK resolution.
- **Human-in-the-Loop Approvals:** Interruptible execution checkpoints supporting **Edit & Approve** payload overrides before sensitive actions (e.g., outbound Gmail emails) resume.
- **Observability, Templates, Artifacts & Reports:** Live SSE execution streams, 12 verified workflow templates (`/templates`), natural-language AI workflow generator (`/assistant`), export history (`/artifacts`), canonical `RichResponse` v1.0 rendering, and backend PDF, Word (`.docx`), Excel (`.xlsx`), CSV, Markdown, and JSON exports.
- **Authentication & Isolation:** Supabase Auth JWT validation and user-level resource ownership enforced by backend authorization and PostgreSQL Row Level Security (RLS).

---

## Approved Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Next.js (App Router), React, TypeScript (strict), Tailwind CSS, shadcn/ui, Lucide React, `@xyflow/react`, `@monaco-editor/react`, TanStack Query, React Hook Form, Zod, Recharts, `react-markdown`, `mermaid` |
| **Backend** | Python 3.12+, FastAPI, Pydantic v2, `asyncio`, `supabase-py`, `cryptography`, `reportlab`, `python-docx`, `openpyxl`, `matplotlib`, `pillow`, Pytest, Ruff |
| **AI & Orchestration** | LangGraph, LangChain (selective), Google Gemini API (`google-genai`), provider abstraction layer, PostgreSQL checkpointing |
| **Database & Auth** | PostgreSQL (Supabase), Supabase Auth, Row Level Security (RLS) |
| **Deployment & CI** | Vercel (Frontend), Render (Backend + Worker), Docker, GitHub Actions |

---

## High-Level Architecture

AgentFlow AI uses a **modular monolith** backend coupled with a **Next.js App Router** frontend and **Supabase PostgreSQL**:

```text
[Next.js Frontend (Vercel)]
        │  HTTPS + Supabase JWT (REST /api/v1 & SSE stream)
        ▼
[FastAPI API & Auth Layer (Render Web Service)]
        │  Enqueues durable runs / reads checkpoints & history
        ▼
[Supabase PostgreSQL + RLS + LangGraph Checkpointer]
        ▲  Claims queued runs, checkpoints state, invokes Gemini & tools
        │
[Background Orchestration Worker (Render Worker)]
```

For full architectural details, diagrams, and trade-offs, see [docs/architecture/SYSTEM_ARCHITECTURE.md](docs/architecture/SYSTEM_ARCHITECTURE.md).

---

## Project Structure

```text
AgentFlow-AI/
├── .agents/                    # Antigravity project rules and repeatable dev skills
│   ├── rules/
│   └── skills/
├── .github/workflows/          # CI pipelines (to be populated in Phase 1)
├── backend/                    # FastAPI service, LangGraph engine, supabase-py repositories
│   ├── app/                    # Modular backend packages (api, core, orchestration, providers, tools, services)
│   ├── tests/                  # Pytest test suites
│   └── .env.example
├── supabase/
│   └── migrations/             # Idempotent Supabase PostgreSQL SQL migrations & RLS policies
├── frontend/                   # Next.js App Router application
│   ├── src/                    # Planned UI, features, hooks, services, types
│   ├── tests/                  # Planned frontend tests
│   └── .env.example
├── docs/                       # Authoritative architecture, design, security & dev docs
│   ├── adr/                    # Architecture Decision Records
│   ├── architecture/
│   ├── deployment/
│   ├── design/
│   ├── development/
│   └── security/
├── scripts/                    # Helper scripts (to be added as needed)
├── AGENTS.md                   # Master instructions for AI coding assistants
├── CONTRIBUTING.md             # Contribution workflow and commit conventions
├── SECURITY.md                 # Security policy and disclosure guidance
├── README.md
├── .env.example
├── .gitignore
├── .gitattributes
├── .editorconfig
└── .dockerignore
```

---

## Current Implementation Status

| Phase | Scope | Status |
| :--- | :--- | :--- |
| **Phase 0** | Project Foundation (docs, architecture, design system, rules/skills, env templates) | **Completed** (pending verification sign-off) |
| **Phase 1** | Application Foundation (FastAPI, Next.js, DB, Supabase Auth, shell, CI) | Planned |
| **Phase 2–8** | Agent Engine, Orchestration, Tools, HITL, Analytics, Full UI, Production | Planned |

Track live progress in [docs/development/PROJECT_STATUS.md](docs/development/PROJECT_STATUS.md).

---

## Local Development & Environment Configuration

Local environment setup instructions for Windows PowerShell are documented in [docs/development/LOCAL_SETUP.md](docs/development/LOCAL_SETUP.md).

Environment templates are tracked at:
- [`.env.example`](.env.example)
- [`backend/.env.example`](backend/.env.example)
- [`frontend/.env.example`](frontend/.env.example)

Copy templates to local `.env` / `.env.local` files before Phase 1 runtime work. Never commit actual `.env` files or credentials. See [docs/deployment/ENVIRONMENT_VARIABLES.md](docs/deployment/ENVIRONMENT_VARIABLES.md).

---

## Testing & Deployment Overview

- **Testing Strategy:** Deterministic unit/API tests with mocked LLM providers (`pytest` on backend, Vitest/Testing Library on frontend, Playwright optional in Phase 8). See [docs/development/TESTING_STRATEGY.md](docs/development/TESTING_STRATEGY.md).
- **Deployment:** Frontend on Vercel, backend API and worker on Render, PostgreSQL and Auth on Supabase. See [docs/deployment/DEPLOYMENT_GUIDE.md](docs/deployment/DEPLOYMENT_GUIDE.md).

---

## Documentation Index

| Category | Document | Purpose |
| :--- | :--- | :--- |
| **Context & Scope** | [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) | Vision, objectives, use cases, and scope boundaries |
| **Requirements** | [docs/PRODUCT_REQUIREMENTS.md](docs/PRODUCT_REQUIREMENTS.md) | Functional/non-functional requirements, MVP vs. post-MVP |
| **Architecture** | [docs/architecture/SYSTEM_ARCHITECTURE.md](docs/architecture/SYSTEM_ARCHITECTURE.md) | Layered design, worker topology, real-time SSE architecture |
| | [docs/architecture/AGENT_ORCHESTRATION.md](docs/architecture/AGENT_ORCHESTRATION.md) | LangGraph state, DAG validation, HITL interrupts, budgets |
| | [docs/architecture/DATABASE_SCHEMA.md](docs/architecture/DATABASE_SCHEMA.md) | PostgreSQL schema, RLS policies, versioning, retention |
| | [docs/architecture/API_SPECIFICATION.md](docs/architecture/API_SPECIFICATION.md) | `/api/v1` contracts, error envelope, SSE event formats |
| | [docs/adr/](docs/adr/ADR-000-template.md) | Architecture Decision Records |
| **Design & UI/UX** | [docs/design/DESIGN_SYSTEM.md](docs/design/DESIGN_SYSTEM.md) | Color tokens, typography, spacing, components, WCAG 2.2 AA |
| | [docs/design/UI_UX_GUIDELINES.md](docs/design/UI_UX_GUIDELINES.md) | Shared app shell, navigation, UI state handling |
| | [docs/design/PAGE_SPECIFICATIONS.md](docs/design/PAGE_SPECIFICATIONS.md) | Routes, layouts, data needs, and acceptance criteria |
| **Development** | [docs/development/DEVELOPMENT_ROADMAP.md](docs/development/DEVELOPMENT_ROADMAP.md) | Phases 0–8 milestones, dependencies, and exit criteria |
| | [docs/development/FRONTEND_GUIDELINES.md](docs/development/FRONTEND_GUIDELINES.md) | Next.js, TanStack Query, RHF/Zod, React Flow standards |
| | [docs/development/BACKEND_GUIDELINES.md](docs/development/BACKEND_GUIDELINES.md) | FastAPI layering, async patterns, logging, error handling |
| | [docs/development/CODING_STANDARDS.md](docs/development/CODING_STANDARDS.md) | Naming, formatting, typing, and review standards |
| | [docs/development/TESTING_STRATEGY.md](docs/development/TESTING_STRATEGY.md) | Test pyramid, AI mocking, CI gates |
| | [docs/development/LOCAL_SETUP.md](docs/development/LOCAL_SETUP.md) | Windows PowerShell setup guide |
| | [docs/development/PROJECT_STATUS.md](docs/development/PROJECT_STATUS.md) | Authoritative progress tracker and next steps |
| | [docs/development/CHANGELOG.md](docs/development/CHANGELOG.md) | Milestone and change log |
| **Security** | [docs/security/SECURITY_GUIDELINES.md](docs/security/SECURITY_GUIDELINES.md) | AuthN/AuthZ, AI & tool security, secret hygiene |
| | [docs/security/THREAT_MODEL.md](docs/security/THREAT_MODEL.md) | Assets, trust boundaries, threats, and mitigations |
| **Deployment** | [docs/deployment/DEPLOYMENT_GUIDE.md](docs/deployment/DEPLOYMENT_GUIDE.md) | Vercel, Render, and Supabase deployment workflows |
| | [docs/deployment/ENVIRONMENT_VARIABLES.md](docs/deployment/ENVIRONMENT_VARIABLES.md) | Complete variable reference and visibility rules |
| | [docs/deployment/PRODUCTION_CHECKLIST.md](docs/deployment/PRODUCTION_CHECKLIST.md) | Go-live verification checklist |
