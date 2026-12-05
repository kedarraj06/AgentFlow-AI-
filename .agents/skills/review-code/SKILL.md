---
name: review-code
description: >-
  Use this skill when performing a thorough pre-commit or pull-request code
  review across AgentFlow AI backend, frontend, AI orchestration, or database
  changes.
---

# Review Code

## Steps

1. **Check Architectural Alignment:**
   - Verify changes follow `AGENTS.md` and `docs/development/CODING_STANDARDS.md` (no business logic in Next.js or thin FastAPI routers; provider abstraction preserved).
2. **Audit Security & Isolation:**
   - Confirm JWT authentication and `user_id` ownership filtering on every user-resource endpoint/repository.
   - Confirm zero hardcoded secrets, zero `NEXT_PUBLIC_` private credentials, redacted logging, and Pydantic/Zod input validation.
3. **Audit UI & UX (If Frontend Changed):**
   - Confirm `AppShell` usage, semantic tokens (no hardcoded hex), loading/empty/error states, WCAG 2.2 AA basics, and mobile responsiveness.
4. **Audit Tests & Docs:**
   - Confirm tests use mocked LLM providers, no assertions were weakened, and `PROJECT_STATUS.md` / `CHANGELOG.md` reflect real verified status.
5. **Run Verification Commands:**
   - Backend: `ruff check .`, `ruff format --check .`, `pytest`
   - Frontend: `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`
