---
trigger: model_decision
description: "Apply when designing tables, editing SQLAlchemy models, writing Alembic migrations, or configuring Supabase RLS."
---

# Database Rules

Reference: `docs/architecture/DATABASE_SCHEMA.md`.

1. Use Alembic in `backend/migrations/` as the single authoritative migration path; never apply manual DDL changes to production databases.
2. Store all timestamps as UTC `TIMESTAMPTZ`.
3. Keep reusable workflow/agent definitions separate from immutable execution snapshots (`workflow_versions`, `workflow_executions`).
4. Enforce ownership via `user_id` foreign keys and PostgreSQL Row Level Security (RLS) policies on all user-owned tables.
5. Never run destructive database resets or drop production data without explicit user approval.
