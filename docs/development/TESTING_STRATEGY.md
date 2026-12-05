# Testing Strategy — AgentFlow AI

## 1. Testing Principles

1. **Deterministic AI Tests by Default:** All automated unit, integration, and CI tests **must** use mocked `BaseLLMProvider` implementations. Never hit live Gemini APIs in CI or spend API credits unless running a manually triggered live smoke test.
2. **Never Weaken Failing Tests:** Fix the underlying code or test setup—never delete assertions or loosen validation just to make CI green.
3. **Honest Reporting:** Never mark a feature as `Tested` until the actual test commands have run after the final edit and all cases passed.

---

## 2. Backend Testing (`backend/tests/` via Pytest)

| Test Category | Required Coverage |
| :--- | :--- |
| **Unit Tests** | DAG cycle detection, step/budget guardrails, cost calculator, secret log redactor, SSRF URL validator, Pydantic schema validation. |
| **Auth & Ownership Tests** | Missing/expired/malformed JWT → `401`; User A accessing/cancelling/approving User B's agents, workflows, executions, or approvals → `403`/`404`. |
| **Orchestration State Tests** | Valid vs. invalid state machine transitions; parallel branch state-reducer safety; invalid AI plan rejection and recovery. |
| **Tool Permission & Safety** | Agent calling unpermitted tool → blocked; invalid tool arguments → validation error; tool timeout handling; prompt-injection payload wrapped as untrusted data. |
| **Reliability & HITL** | Pause at `waiting_for_approval`, checkpoint persistence, owner approve/reject resume, bounded exponential retry on simulated 429/timeout, idempotency key deduplication. |
| **API Integration Tests** | FastAPI `AsyncClient` tests against isolated test PostgreSQL DB (or transaction-rolled-back test DB) for `/api/v1/*` and SSE replay. |

---

## 3. Frontend Testing (`frontend/tests/` via Vitest + React Testing Library)

- **Component Tests:** `StatusBadge`, `MetricCard`, `ApprovalCard`, `LogViewer`, `EmptyState`, `ErrorState`.
- **Form Validation Tests:** Zod schemas and React Hook Form error rendering for Agent creation, Workflow creation, and Login/Register.
- **State Rendering Tests:** Loading skeletons, empty lists, API error banners with `request_id`, unauthorized redirects.
- **Workflow Builder Tests:** Client-side node/edge validation feedback and responsive fallback list view.
- **End-to-End Tests (Phase 8):** Playwright suite against local staging stack covering login → agent creation → mocked workflow execution → approval → analytics view.

---

## 4. CI Quality Gates (GitHub Actions)

Every pull request must pass:
1. `ruff check .` and `ruff format --check .` (backend)
2. `pytest` (backend unit + mocked integration tests)
3. `npm run lint` (frontend ESLint)
4. `npx tsc --noEmit` (strict TypeScript typecheck)
5. `npm test` (frontend Vitest suite)
6. `npm run build` (Next.js production build check)
