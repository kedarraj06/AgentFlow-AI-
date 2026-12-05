# Page Specifications — AgentFlow AI

This document defines every planned public and authenticated route, its purpose, components, data needs, interactions, and acceptance criteria.

---

## 1. Route Map Overview

### Public Routes (`(public)` / `(auth)`)
- `/` — Landing Page
- `/login` — Login Page
- `/register` — Registration Page
- `/forgot-password` — Password Recovery Page
- `/reset-password` — Password Reset Confirmation (Supabase recovery callback)
- Global error boundaries: `not-found.tsx` (404), `error.tsx` (500)

### Authenticated Routes (`(app)` wrapped in `AppShell`)
- `/dashboard` — Overview Dashboard
- `/workflows` — Workflows Listing
- `/workflows/new` — Create Workflow (Manual or AI-Assisted Objective Planner)
- `/workflows/[id]` — Workflow Details & Version History
- `/workflows/[id]/builder` — Visual Workflow Builder (`@xyflow/react`)
- `/agents` — Agent Management Listing
- `/agents/new` — Create Agent
- `/agents/[id]` — Agent Configuration & Tool Permissions
- `/tools` — Tool Integrations & Registry Catalog
- `/executions` — Workflow Execution History
- `/executions/[id]` — Live Execution Monitoring, Graph Progress & Logs
- `/approvals` — Human Approval Center
- `/analytics` — Usage & Estimated Cost Analytics
- `/settings` — User Preferences & Usage Budgets
- `/settings/security` — Profile & Security Settings

---

## 2. Public Page Specifications

### 2.1 Landing Page (`/`)
- **Purpose:** Communicate AgentFlow AI's multi-agent orchestration value proposition and route users to `/login`, `/register`, or `/dashboard` (if already authenticated).
- **Components:** Minimal header nav, hero section with objective-to-DAG visual preview, core capability grid (orchestration, HITL, cost visibility, tool permissions), architecture highlights, footer.
- **Constraints:** Clean dark-first aesthetic, no fake testimonial/customer logos or fabricated live telemetry.

### 2.2 Authentication Pages (`/login`, `/register`, `/forgot-password`, `/reset-password`)
- **Purpose:** Authenticate via Supabase Auth with Zod-validated forms.
- **States:** Submitting, invalid credentials/email error banner, password reset email sent confirmation, redirect to `/dashboard` on success.

### 2.3 Error Pages (`404` / `500`)
- **Purpose:** Graceful recovery with clear explanation, "Back to Dashboard / Home" action, and zero internal error stack exposure.

---

## 3. Authenticated Page Specifications

### 3.1 Overview Dashboard (`/dashboard`)
- **Purpose:** Immediate operational summary plus quick-launch objective input.
- **Data Requirements:** `GET /analytics/overview`, `GET /executions?limit=5`, `GET /approvals?status=pending`.
- **Components:** 4 `MetricCard`s (Total Runs, Active Runs, Success Rate, Estimated Cost), Quick Objective Launch bar, Pending Approvals alert strip, Recent Executions table.
- **Acceptance Criteria:** Displays real counts (zero-state guidance when user has 0 runs).

### 3.2 Workflows Listing (`/workflows`)
- **Purpose:** Browse, search, filter, create, duplicate, run, or archive workflows.
- **Data Requirements:** `GET /workflows` (paginated).
- **Components:** `PageHeader` (+ Create Workflow), `SearchField`, mode filter, `WorkflowCard` grid / table toggle, `Pagination`.

### 3.3 Create Workflow (`/workflows/new`)
- **Purpose:** Start either a blank visual workflow or an AI-planned workflow from a natural-language objective (`POST /workflows/plan-preview`).
- **Interactions:** Enter name, description, mode; optionally generate candidate DAG preview, inspect validated nodes/edges, save and open Builder or Run immediately.

### 3.4 Visual Workflow Builder (`/workflows/[id]/builder`)
- **Purpose:** Visually compose workflow nodes, assign agents, configure edge dependencies/conditions, validate DAG, and save a new `workflow_version`.
- **Components:** Left Agent/Node palette, `@xyflow/react` canvas, Right Node Inspector drawer, Validation status pill, Save Version & Run buttons.
- **Responsive:** Mobile displays ordered node list + dependency editor instead of cramped canvas.

### 3.5 Workflow Details (`/workflows/[id]`)
- **Purpose:** Inspect workflow summary, current graph preview, version history (`GET /workflows/{id}/versions`), and recent runs of that workflow; launch run with custom objective/inputs.

### 3.6 Execution History (`/executions`)
- **Purpose:** Searchable, paginated audit log of all past and active workflow executions.
- **Data Requirements:** `GET /executions` with status filter (`queued`, `running`, `waiting_for_approval`, `completed`, `failed`, `cancelled`) and date range.
- **Components:** Filter bar, `Table` with `StatusBadge`, duration, token count, estimated cost, and quick actions (Inspect, Cancel, Retry).

### 3.7 Execution Monitoring & Logs (`/executions/[id]`)
- **Purpose:** Live and post-run inspection of a single execution.
- **Data Requirements:** `GET /executions/{id}` + SSE stream `GET /executions/{id}/events`.
- **Components:** Status header + Cancel/Retry actions, visual task DAG / `ExecutionTimeline`, Task Output Inspector (inputs, structured outputs, agent snapshot), Tool Call list, `LogViewer` (monospace, filterable), Token/Cost breakdown, Final Result panel (Markdown/JSON viewer).
- **HITL Behavior:** When `status = waiting_for_approval`, renders prominent `ApprovalCard` inline linking/resolving the pending approval.

### 3.8 Agent Management (`/agents`, `/agents/new`, `/agents/[id]`)
- **Purpose:** Manage reusable AI agent personas.
- **Fields:** Name, role, description, system instructions, provider (`gemini`), model name, temperature/max tokens, timeout, max retries, active toggle, and tool permission checkboxes (`GET /tools`).
- **Interactions:** Clone from starter templates (`GET /agents/templates`), test form validation, toggle active status.

### 3.9 Tool Integrations (`/tools`)
- **Purpose:** Read-only (v1) catalog of platform-approved tools showing category, risk classification (`read_only`, `standard`, `sensitive`), approval requirement, and JSON input/output schemas.

### 3.10 Human Approval Center (`/approvals`)
- **Purpose:** Dedicated inbox for pending and historical HITL approval requests (`GET /approvals`).
- **Components:** `ApprovalCard`s displaying execution link, agent, tool key, formatted `proposed_payload`, `consequences_summary`, expiration time, decision note input, Approve and Reject (`ConfirmationDialog`) buttons.
- **Security:** Prevent duplicate submission; immediately reflect updated status and resume state.

### 3.11 Usage & Cost Analytics (`/analytics`)
- **Purpose:** Visualize real token consumption, estimated costs, workflow success rates, and duration trends (`GET /analytics/overview`, `GET /analytics/usage`).
- **Components:** Date-range selector (`7d`, `30d`, `90d`), KPI cards, Recharts area/bar charts (tokens & estimated cost over time, cost by agent/model, status distribution), clear disclaimer banner ("Estimated API costs based on configured pricing tables; verify actual billing in provider console").

### 3.12 User Settings (`/settings`) & Profile/Security (`/settings/security`)
- **Purpose:** Manage display name, theme preference, default workflow token budget, monthly estimated cost alert threshold, password update / session sign-out across devices via Supabase Auth.
