# Product Requirements Document — AgentFlow AI

This document defines functional and non-functional requirements, user flows, MVP scope, and post-MVP expansions for **AgentFlow AI**.

---

## 1. Functional Requirements

### FR-1: Authentication & User Isolation
- **FR-1.1:** Users can register, log in, log out, and recover passwords via Supabase Auth.
- **FR-1.2:** Authenticated routes require a valid session; unauthenticated requests redirect to `/login`.
- **FR-1.3:** Every user-owned resource (agents, workflows, executions, approvals, logs, usage) is scoped to `user_id` and enforced by both FastAPI authorization and PostgreSQL RLS.

### FR-2: AI Agent Management
- **FR-2.1:** Users can create, edit, duplicate, enable/disable, and delete custom agents.
- **FR-2.2:** Each agent defines: name, role/description, system instructions, LLM provider, model name, temperature/model parameters, timeout, max retries, and assigned tool permissions.
- **FR-2.3:** Platform provides curated starter agent templates (e.g., Planner, Researcher, Analyst, Writer, Reviewer) that users can clone and customize.

### FR-3: Task Planning & Delegation
- **FR-3.1:** Users can submit a natural-language objective to generate a structured multi-agent plan or execute an existing workflow template.
- **FR-3.2:** Deterministic plan validator verifies JSON schema, existing active agent IDs, permitted tools, acyclic graph structure (no circular dependencies), and step/budget caps before execution begins.
- **FR-3.3:** Independent tasks with satisfied dependencies can execute in parallel.

### FR-4: Workflow Builder & Versioning
- **FR-4.1:** Users can create, edit, archive, and run workflows via a visual node-and-edge canvas (`@xyflow/react`) or structured form/AI planner.
- **FR-4.2:** Saving structural changes creates or updates a draft and publishes immutable `workflow_versions` snapshots used by executions.
- **FR-4.3:** Workflows must pass structural validation (at least one entry node, valid edges, valid agent assignments, no cycles) before execution.

### FR-5: Controlled Tool Registry
- **FR-5.1:** Backend maintains a registry of approved tools (e.g., web search, URL fetch with SSRF guards, structured HTTP API connector, JSON transform/calculator).
- **FR-5.2:** Each tool declares a Pydantic input schema, output schema, timeout, and risk classification (`read_only`, `standard`, `sensitive`).
- **FR-5.3:** Agents can invoke only tools explicitly granted in `agent_tool_permissions`.

### FR-6: Human-in-the-Loop (HITL) Approval
- **FR-6.1:** Execution pauses cleanly at a persistent LangGraph checkpoint whenever a node/tool requires approval (`status = waiting_for_approval`).
- **FR-6.2:** Approval Center displays the proposed action, target tool/arguments, potential consequences, and execution context.
- **FR-6.3:** Only the owning user can approve or reject; decisions are recorded with timestamps, notes, and idempotency protection.

### FR-7: Execution Monitoring, History & Recovery
- **FR-7.1:** Users can monitor active runs in real time via Server-Sent Events (SSE) with task-level statuses, intermediate outputs, and structured logs.
- **FR-7.2:** Users can inspect historical runs (`completed`, `failed`, `cancelled`, `waiting_for_approval`) including inputs, outputs, durations, and errors.
- **FR-7.3:** Users can cancel active/waiting runs and retry failed/interrupted runs from valid checkpoints where supported.

### FR-8: Token Tracking, Cost Estimation & Analytics
- **FR-8.1:** Every LLM call records `input_tokens`, `output_tokens`, `latency_ms`, `provider`, `model_name`, and `estimated_cost_usd`.
- **FR-8.2:** Workflows enforce configurable token budgets (`DEFAULT_WORKFLOW_TOKEN_BUDGET`) and user-level monthly/run soft/hard caps.
- **FR-8.3:** Analytics dashboard displays real aggregated metrics (workflow counts, success/failure rates, average duration, token usage, estimated costs by agent/model) with date-range filters.
- **FR-8.4:** UI explicitly labels all monetary amounts as **Estimated API Cost** (distinct from actual provider billing).

---

## 2. Non-Functional Requirements

| Category | Requirement |
| :--- | :--- |
| **Security** | Zero client-side secrets; JWT validation on every protected endpoint; RLS on all user tables; SSRF & prompt-injection defenses; redacted structured logs. |
| **Reliability** | Durable PostgreSQL queue + LangGraph checkpointing; bounded retries with exponential backoff; idempotency keys on execution creation, approvals, and side-effecting tools. |
| **Performance** | API p95 latency < 300ms for CRUD/list queries; indexed pagination on all list endpoints; SSE updates delivered within 1–2s of event persistence. |
| **Accessibility** | WCAG 2.2 AA compliance across authenticated pages; keyboard navigation; visible focus indicators; non-color-only status badges. |
| **Maintainability** | Modular monolith backend; strict TypeScript (`strict: true`); Ruff + Pytest + ESLint + `tsc` CI gates; single authoritative docs per topic. |

---

## 3. Core User Flows

1. **Onboarding & Setup:** Register/Login → Land on Overview Dashboard → Inspect or clone starter agents → Configure workflow or enter objective.
2. **Objective-to-Execution Flow:** Enter objective → AI Planner proposes task graph → Deterministic validator verifies DAG → User clicks Run → Worker executes tasks → Live SSE stream updates node states → Final report rendered with sources, logs, and estimated cost.
3. **Human Approval Flow:** Workflow reaches sensitive tool → Worker checkpoints & transitions to `waiting_for_approval` → Notification/badge appears in App Shell → User reviews in Approval Center → Approves/Rejects → Worker resumes or gracefully halts/branches.
4. **Failure & Recovery Flow:** Transient LLM 429/timeout occurs → Bounded retry with exponential backoff → If retries exhausted, execution transitions to `failed` with clear error code/message → User inspects failing task and triggers retry/re-run.

---

## 4. MVP Scope vs. Post-MVP Expansion

### MVP (Phases 1–7 Core)
- Supabase Auth (email/password + session management) and user profiles.
- Agent CRUD + Google Gemini provider (`google-genai`) + starter templates.
- Sequential, parallel, and conditional LangGraph workflows with AI planner + visual node editor (`@xyflow/react`).
- Core controlled tools (web search, safe web fetch, JSON/data utilities, simulated/approval-gated external webhook tool).
- Durable Postgres worker execution, persistent checkpoints, HITL approval pause/resume, cancellation, and retries.
- Execution history, SSE live timeline/logs, token & estimated cost tracking, and real-data analytics dashboard.

### Post-MVP (Future Phases, Documented Before Adoption)
- Additional LLM providers (OpenAI, Anthropic) behind the provider abstraction.
- Multi-user workspaces / team RBAC and shared org agent libraries.
- Scheduled/cron workflow triggers and signed inbound webhooks.
- Vector knowledge base retrieval (`pgvector`) if semantic document RAG is required.
- OpenTelemetry / LangSmith tracing export and Redis queue scaling if Postgres worker throughput becomes a bottleneck.

---

## 5. High-Level Acceptance Criteria

- An authenticated user can create custom agents, build or AI-plan a multi-agent workflow, execute it asynchronously, watch live progress, approve a gated action, and inspect final outputs and estimated costs—without data leaking to any other user.
- All automated test suites pass deterministically with mocked LLM providers, and production builds succeed for both Next.js (Vercel) and FastAPI (Render).
