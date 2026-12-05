---
name: manage-db-migration
description: >-
  Use this skill when creating or modifying PostgreSQL tables, indexes,
  constraints, or Supabase Row Level Security (RLS) policies via Alembic.
---

# Create or Modify Database Migrations

## Steps

1. **Review Schema & Rules:**
   - Read `docs/architecture/DATABASE_SCHEMA.md` and `.agents/rules/40-database-rules.md`.
2. **Update SQLAlchemy Models (`backend/app/models/`):**
   - Use UTC `TIMESTAMPTZ` columns, explicit foreign-key `ON DELETE` behavior, indexes for list/worker queries, and `user_id` ownership columns.
3. **Generate & Inspect Alembic Revision (`backend/migrations/`):**
   - Run `alembic revision --autogenerate -m "<concise_description>"` (or manual revision for RLS policies).
   - Inspect both `upgrade()` and `downgrade()` functions carefully.
   - Include `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` and `auth.uid() = user_id` policies for any new user-owned table.
4. **Verify Safely (Dev Only):**
   - Test `alembic upgrade head` and `alembic downgrade -1` against a local/development database—never run destructive resets against production.
   - Update `docs/architecture/DATABASE_SCHEMA.md` if entities or indexes changed.
