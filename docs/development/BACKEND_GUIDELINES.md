# Backend Engineering Guidelines — AgentFlow AI

## 1. Architecture & Module Responsibilities

Backend code lives under `backend/app/` following a strict **modular monolith** layering:

- `api/v1/routers/` — FastAPI endpoints (`health`, `me`, `agents`, `tools`, `workflows`, `executions`, `approvals`, `analytics`). Thin handlers only: parse input, inject authenticated user & service, return Pydantic schema.
- `api/dependencies.py` — Database session dependency, `get_current_user` (Supabase JWT verification), correlation ID extraction, rate limiters.
- `core/` — `config.py` (Pydantic `BaseSettings`), `security.py` (JWT validation, redaction, SSRF validator), `logging.py` (structured JSON logging), `exceptions.py` (domain error hierarchy + centralized handlers).
- `models/` — SQLAlchemy 2.x async ORM models (`TIMESTAMPTZ` UTC timestamps, explicit indexes & constraints).
- `schemas/` — Pydantic v2 request/response DTOs and internal orchestration contracts.
- `repositories/` — Supabase data access via `supabase-py`. **Every user-resource query must accept and filter by `user_id`.**
- `services/` — Business rules, ownership checks, workflow version publishing, execution queueing, approval state transitions, cost calculation.
- `orchestration/` — LangGraph state definitions, graph builder, deterministic DAG validator, checkpoint adapter, worker loop (`worker.py`).
- `agents/` — Agent execution runtime, prompt constructor, structured output parsing, retry policy.
- `providers/` — `BaseLLMProvider` protocol + `GeminiProvider` (`google-genai`).
- `tools/` — Controlled tool registry, input/output Pydantic validation, execution wrapper, built-in safe tools.
- `middleware/` — Request ID middleware, structured access logging, global error normalization, CORS.

---

## 2. Asynchronous & Database Standards

1. **Non-Blocking I/O:** Never run synchronous HTTP requests (`requests`), `time.sleep`, or blocking file/CPU work inside `async def` routes or worker coroutines. Use `httpx.AsyncClient` and `asyncio.sleep` / `asyncio.wait_for`.
2. **Supabase Client Lifecycle:** Reuse the singleton `supabase-py` client (`get_supabase()`) and run synchronous SDK calls in worker threads via `sb_exec(...)` so event loops remain non-blocking.
3. **Pagination:** Every collection list endpoint must enforce `limit` (default `20`, max `100`) and `offset` (or cursor), returning `{ items, total, limit, offset }`.
4. **Migrations:** All schema changes must go through idempotent SQL migrations in `supabase/migrations/`.

---

## 3. Error Handling & Logging

- Raise typed domain exceptions (`NotFoundError`, `ForbiddenError`, `ConflictError`, `ValidationError`, `ExternalProviderError`, `BudgetExceededError`) caught by centralized FastAPI exception handlers and serialized into the standard error envelope (`docs/architecture/API_SPECIFICATION.md`).
- Never swallow exceptions silently (`except Exception: pass` is forbidden).
- Log structured JSON with `timestamp`, `level`, `request_id`, `execution_id` (when applicable), `user_id` (UUID), and `event`. Redact `Authorization`, `api_key`, `service_role`, and secret-bearing payloads before logging.
- Never return raw Python tracebacks or SQL error strings to API clients.
