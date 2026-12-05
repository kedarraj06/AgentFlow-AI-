---
name: create-backend-endpoint
description: >-
  Use this skill when adding or modifying a FastAPI endpoint under /api/v1
  to enforce thin routers, service/repository layering, JWT auth, ownership
  checks, Pydantic validation, and standard error envelopes.
---

# Create a Backend API Endpoint

## Steps

1. **Review Contracts & Standards:**
   - Read `docs/architecture/API_SPECIFICATION.md` and `docs/development/BACKEND_GUIDELINES.md`.
2. **Define Schemas (`backend/app/schemas/`):**
   - Create strict Pydantic v2 request and response models; use `{ items, total, limit, offset }` for paginated list responses.
3. **Implement Repository & Service (`repositories/`, `services/`):**
   - Put database queries in `repositories/` and filter every user-owned query by `user_id == current_user.id`.
   - Put business validation, state transitions, and audit/event emission in `services/`. Raise domain exceptions from `core/exceptions.py`.
4. **Wire Thin Router (`api/v1/routers/`):**
   - Inject `current_user` via `get_current_user` and async DB session via dependencies.
   - Keep router logic strictly to request parsing, service delegation, and status code return (`200`, `201`, `202`, `204`).
   - Do not use blocking I/O in `async def` handlers.
5. **Test & Verify:**
   - Write Pytest integration tests covering happy path, validation `422`, unauthenticated `401`, cross-user isolation `403`/`404`, and pagination.
   - Run `ruff check .`, `ruff format --check .`, and `pytest`.
