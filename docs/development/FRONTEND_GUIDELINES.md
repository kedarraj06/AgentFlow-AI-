# Frontend Engineering Guidelines — AgentFlow AI

## 1. Stack & Project Structure

- **Framework:** Next.js (App Router), React, TypeScript (`strict: true`)
- **Styling:** Tailwind CSS + CSS variables defined in `frontend/src/styles/tokens.css` (from `docs/design/DESIGN_SYSTEM.md`)
- **UI Primitives:** shadcn/ui + Lucide React
- **Server State:** TanStack Query (`@tanstack/react-query`)
- **Forms & Validation:** React Hook Form + Zod (`@hookform/resolvers/zod`)
- **Workflow Graph:** `@xyflow/react`
- **Charts:** Recharts

Planned `frontend/src/` layout:
- `app/` — Route segments (`(public)/`, `(auth)/`, `(app)/`), `layout.tsx`, `error.tsx`, `not-found.tsx`
- `components/` — Reusable `ui/`, `layout/`, `agents/`, `workflows/`, `dashboard/`
- `features/` — Feature-specific hooks/presenters composed from `components/`
- `services/` — Typed API client functions calling FastAPI `/api/v1` + SSE stream helper
- `hooks/` — Shared React hooks (`useExecutionStream`, `useDebounce`, etc.)
- `lib/` — Supabase browser/server helpers, formatters, Zod schemas
- `types/` — Shared TypeScript interfaces matching backend Pydantic schemas
- `styles/` — Global styles and design token CSS variables

---

## 2. Architectural & Security Rules

1. **No Business Logic or Secrets in Frontend:** Never call Gemini directly from Next.js, never embed private keys, and never use `NEXT_PUBLIC_` for sensitive values.
2. **Typed API Client:** Centralize all HTTP calls in `frontend/src/services/apiClient.ts`, attaching the Supabase `access_token`, setting `X-Request-ID`, and parsing the standard backend `{ error: { code, message, request_id, details } }` envelope.
3. **Server vs. Client Components:** Keep layouts and static shells as Server Components where helpful; mark interactive hooks, TanStack Query providers, forms, `@xyflow/react`, and Recharts components with `'use client'`.
4. **No Arbitrary Colors:** Reference semantic Tailwind classes mapped to CSS tokens (`bg-surface`, `text-foreground`, `border-border`).
5. **Component Reuse First:** Always inspect `components/ui/` and `components/layout/` before writing new UI elements.

---

## 3. State Management & Data Fetching

- **TanStack Query:**
  - Define structured query key factories (e.g., `executionKeys.detail(id)`, `agentKeys.list(params)`).
  - Invalidate affected queries on mutations (e.g., approving an action invalidates `approvals` and `executions.detail(id)`).
  - Explicitly handle `isPending`, `isError`, and empty data arrays in every view.
- **SSE Live Updates:**
  - Connect to `GET /api/v1/executions/{id}/events` using authenticated `fetch` streaming (`ReadableStream`) when execution status is `pending`, `queued`, `running`, `retrying`, or `waiting_for_approval`.
  - Close stream cleanly on unmount or terminal status (`completed`, `failed`, `cancelled`).
  - Fall back to TanStack Query `refetchInterval` if streaming drops.

---

## 4. Forms, Routing & Testing

- Validate all forms client-side with Zod schemas mirroring backend Pydantic constraints and map API `422` field errors back to React Hook Form `setError`.
- Protect `(app)/*` routes via Next.js middleware / server session checks redirecting unauthenticated users to `/login`.
- Test reusable components, form validation, loading/empty/error states, and workflow builder validation rules with Vitest + React Testing Library using mocked service responses.
