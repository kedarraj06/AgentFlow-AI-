---
trigger: glob
globs: "backend/**/*"
description: "Backend FastAPI modular monolith, async Python, Pydantic, and API contract rules."
---

# Backend Engineering Rules

Reference: `docs/development/BACKEND_GUIDELINES.md`, `docs/architecture/API_SPECIFICATION.md`.

1. Maintain strict modular monolith separation: `api/` (thin routers), `services/` (business logic & ownership), `repositories/` (data access), `models/`, `schemas/`, `orchestration/`, `agents/`, `providers/`, `tools/`, `core/`.
2. Version all API routes under `/api/v1` and return the standard `{ error: { code, message, request_id, details } }` envelope on failures.
3. Never use blocking I/O inside `async def` handlers or worker coroutines.
4. Require pagination (`limit`, `offset`) on list endpoints and filter every user-owned query by `user_id == current_user.id`.
5. Never expose raw Python stack traces or SQL errors to clients, and never silently suppress exceptions.
