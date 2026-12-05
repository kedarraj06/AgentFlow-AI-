---
name: manage-db-migration
description: >-
  Use this skill when creating or modifying Supabase PostgreSQL tables,
  indexes, constraints, or Row Level Security (RLS) policies via Supabase SQL
  migrations.
---

# Create or Modify Supabase SQL Migrations

## Steps

1. **Review Schema & Rules:**
   - Read `docs/architecture/DATABASE_SCHEMA.md` and `.agents/rules/40-database-rules.md`.
2. **Author Idempotent SQL Migration (`supabase/migrations/`):**
   - Create a timestamped `.sql` migration using `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, UTC `TIMESTAMPTZ` columns, explicit `ON DELETE` foreign keys, and `user_id` ownership columns.
   - Include `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` and `auth.uid() = user_id` policies for any new user-owned table.
3. **Update Supabase Repository (`backend/app/repositories/supabase_repo.py`):**
   - Implement typed `supabase-py` queries enforcing `user_id` ownership.
4. **Apply & Verify Safely:**
   - Apply the SQL migration via Supabase Dashboard → SQL Editor or `supabase db push` (never run destructive drops/resets against live data).
   - Verify `/api/v1/ready` reports `supabase: connected` and `schema: ready`.
   - Update `docs/architecture/DATABASE_SCHEMA.md` if entities or indexes changed.
