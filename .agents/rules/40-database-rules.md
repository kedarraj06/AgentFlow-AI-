---
trigger: model_decision
description: "Apply when designing Supabase tables, writing SQL migrations, or configuring Row Level Security (RLS)."
---

# Database Rules (Supabase-Only)

Reference: `docs/architecture/DATABASE_SCHEMA.md`, `supabase/migrations/`.

1. Use the official `supabase-py` client (`app/core/supabase_client.py` and `app/repositories/supabase_repo.py`) for all database operations; do not introduce `DATABASE_URL`, SQLAlchemy, `asyncpg`, or a local PostgreSQL server.
2. Author schema changes as idempotent SQL migrations in `supabase/migrations/`.
3. Store all timestamps as UTC `TIMESTAMPTZ`.
4. Keep reusable workflow/agent definitions separate from immutable execution snapshots (`workflow_versions`, `executions`).
5. Enforce ownership via `user_id` filtering in repositories and PostgreSQL Row Level Security (RLS) policies on all user-owned tables.
6. Never delete existing tables or production user data without explicit user approval.
