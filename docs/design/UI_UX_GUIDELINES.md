# UI/UX Guidelines — AgentFlow AI

This document defines layout architecture, navigation, interaction patterns, and mandatory UI states across AgentFlow AI.

---

## 1. Shared Application Shell (Authenticated Routes)

All authenticated routes under `(app)/` **must** render inside a single shared `AppShell` component (`frontend/src/components/layout/AppShell.tsx`). Never recreate sidebars or top bars inside individual pages.

### 1.1 Shell Regions
1. **Collapsible Left Sidebar (`240px` expanded / `64px` collapsed on desktop; slide-over drawer on mobile):**
   - Brand mark + Workspace label (`AgentFlow AI`)
   - Primary Navigation:
     - Overview (`/dashboard`)
     - Workflows (`/workflows`)
     - Agents (`/agents`)
     - Executions (`/executions`)
     - Approvals (`/approvals`) — includes live pending count badge
     - Tools (`/tools`)
     - Analytics (`/analytics`)
     - Settings (`/settings`)
   - Collapse/expand toggle button
2. **Consistent Top Navigation Bar (`56px` height):**
   - Mobile sidebar trigger (`< md`)
   - Breadcrumbs / current context title
   - Quick "+ New Workflow" / "Run Objective" primary action
   - Pending Approvals notification indicator
   - Theme toggle (Dark / Light)
   - User Profile menu (Profile, Security, Sign out)
3. **Main Content Area:**
   - Standard `PageHeader` (title, short description, primary/secondary action slots)
   - Max-width container (`max-w-7xl` for standard pages; full-bleed fluid canvas for the Visual Workflow Builder and Live Execution Monitor)

---

## 2. Mandatory Data & UI States

Every data-driven page or panel **must** explicitly implement all applicable states—never render a blank screen or raw uncaught error:

| State | Expected Behavior |
| :--- | :--- |
| **Loading** | Structural `Skeleton` matching card/table/chart geometry (never a lone centered spinner for full pages). |
| **Empty** | `EmptyState` with Lucide icon, concise explanation, and clear primary CTA (e.g., "Create your first agent"). |
| **Success** | Clean data rendering with `tabular-nums`, timestamps in user locale/UTC tooltip, and clear hierarchy. |
| **Error** | `ErrorState` showing safe user message, `request_id` (for support), and a "Retry" action button. |
| **Unauthorized** | Redirect to `/login` with return URL, or inline permission banner for `403` responses. |
| **Disabled / Pending** | Disabled controls with loading indicator during mutations to prevent double-submission. |
| **Partial Data** | Render available sections independently (e.g., show execution summary even if logs panel is still streaming). |

> **Zero Fake Metrics Rule:** Never render hardcoded/mock numbers in production UI components as if they were real data. Development fixtures must be explicitly isolated and disabled in production builds.

---

## 3. Forms, Confirmations & Destructive Actions

- Use **React Hook Form + Zod** for all multi-field forms (agents, workflow metadata, settings, auth).
- Display inline field-level errors beneath inputs (`aria-describedby` + `aria-invalid`).
- Disable submit buttons while mutation requests are pending and preserve user input on server validation failure.
- Require `ConfirmationDialog` before destructive actions (deleting agents/workflows, cancelling active runs, rejecting sensitive approvals).

---

## 4. Workflow Graph & Log Interaction Patterns

- **Visual Builder (`@xyflow/react`):**
  - Provide zoom/fit controls, mini-map (collapsible on smaller viewports), node inspector side drawer, and live DAG validation status banner.
  - On mobile/narrow viewports (`< 768px`), fall back to an ordered step-list view with dependency badges so users can inspect or run workflows without unusable pan/zoom controls.
- **Execution Monitoring & Logs:**
  - Monospace `LogViewer` with severity/event-type filter, search, copy button, and auto-scroll toggle (pauses auto-scroll when user scrolls up).
  - Clearly separate **Task Summary / Output** from **Tool Calls** and **Estimated Token Cost**.
  - Never display fabricated or hidden reasoning text.

---

## 5. Responsive & Accessibility Checklist

Before finalizing any page:
1. Verify `375px` (mobile), `768px` (tablet), `1280px` (laptop), and `1440px+` (desktop) viewports for zero horizontal overflow or clipped controls.
2. Verify full keyboard navigation (`Tab`, `Shift+Tab`, `Enter`, `Escape` closing dialogs/drawers).
3. Verify status badges combine icon + label + semantic color.
4. Verify all costs include an "(Estimated)" indicator or tooltip clarifying separation from provider billing.
