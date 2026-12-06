# Database Schema — AgentFlow AI

**Engine:** PostgreSQL (Supabase)  
**Access & Migrations:** Official `supabase-py` SDK (`backend/app/repositories/supabase_repo.py`) + Supabase SQL migrations (`supabase/migrations/`)  
**Timestamps:** All timestamps use `TIMESTAMPTZ` in UTC (`DEFAULT now()`).

---

## 1. Entity-Relationship Overview

```mermaid
erDiagram
    user_profiles ||--o{ agents : owns
    user_profiles ||--o{ workflows : owns
    user_profiles ||--o{ workflow_executions : owns
    agents ||--o{ agent_tool_permissions : granted
    tools ||--o{ agent_tool_permissions : referenced
    workflows ||--o{ workflow_versions : versions
    workflows ||--o{ workflow_executions : runs
    workflow_versions ||--o{ workflow_executions : snapshots
    workflow_executions ||--o{ task_executions : contains
    workflow_executions ||--o{ tool_executions : logs
    workflow_executions ||--o{ approval_requests : pauses_for
    workflow_executions ||--o{ execution_events : emits
    workflow_executions ||--o{ token_usage_records : meters
```

---

## 2. Candidate Evaluation & Normalization Decisions

- **`workflow_nodes` and `workflow_edges` vs. `workflow_versions` JSONB:** Storing validated nodes, edges, and agent config snapshots as structured `JSONB` columns inside immutable `workflow_versions` avoids multi-table graph join overhead and guarantees historical execution reproducibility when an agent or workflow is later edited.
- **`cost_records` vs. `token_usage_records`:** Combined into `token_usage_records` (storing tokens, latency, `estimated_cost_usd`, and `pricing_version`) alongside `model_pricing_configs` to avoid redundant 1:1 tables while preserving per-call cost traceability.
- **LangGraph Checkpoints:** Managed via `MemorySaver` inside LangGraph execution runs backed by persisted `executions`, `agent_outputs`, `execution_logs`, and `approval_requests` state in Supabase for pause/resume recovery.

---

## 3. Core Tables

### 3.1 `user_profiles`
Extends Supabase `auth.users` with application-level preferences and budget defaults.

| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK, FK → `auth.users(id)` `ON DELETE CASCADE` | Matches Supabase `sub` claim |
| `email` | `TEXT` | NOT NULL | Synced display reference |
| `display_name` | `TEXT` | NULLABLE | User profile name |
| `default_token_budget` | `INTEGER` | NOT NULL DEFAULT 100000 | Per-run default budget |
| `monthly_cost_limit_usd` | `NUMERIC(10,4)` | NULLABLE | Optional soft/hard monthly budget |
| `preferences` | `JSONB` | NOT NULL DEFAULT `'{}'` | Theme, UI settings |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT `now()` | UTC |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT `now()` | UTC |

### 3.2 `agents`
Reusable AI agent configurations owned by a user.

| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK, DEFAULT `gen_random_uuid()` | |
| `user_id` | `UUID` | NOT NULL, FK → `user_profiles(id)` `ON DELETE CASCADE` | Owner |
| `name` | `TEXT` | NOT NULL | Display name |
| `role` | `TEXT` | NOT NULL | e.g., `planner`, `researcher`, `analyst` |
| `description` | `TEXT` | NOT NULL DEFAULT `''` | Capability summary |
| `system_instructions` | `TEXT` | NOT NULL | Agent system prompt |
| `provider` | `TEXT` | NOT NULL DEFAULT `'gemini'` | Provider key (`gemini`, etc.) |
| `model_name` | `TEXT` | NOT NULL | e.g., `gemini-2.5-flash` |
| `model_params` | `JSONB` | NOT NULL DEFAULT `'{}'` | `temperature`, `max_output_tokens`, etc. |
| `timeout_seconds` | `INTEGER` | NOT NULL DEFAULT 60 | Bounded per-call timeout |
| `max_retries` | `INTEGER` | NOT NULL DEFAULT 2 | Bounded retry count |
| `is_active` | `BOOLEAN` | NOT NULL DEFAULT `true` | Available for planning/execution |
| `is_template` | `BOOLEAN` | NOT NULL DEFAULT `false` | Starter template flag |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT `now()` | UTC |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT `now()` | UTC |

Indexes: `(user_id, is_active)`, unique `(user_id, name)` where `is_active = true` (optional or soft uniqueness).

### 3.3 `tools` & `agent_tool_permissions`
System-controlled tool registry and per-agent allowlist.

- **`tools`:** `id (UUID PK)`, `key (TEXT UNIQUE NOT NULL)`, `name (TEXT NOT NULL)`, `description (TEXT NOT NULL)`, `category (TEXT NOT NULL)`, `input_schema (JSONB NOT NULL)`, `output_schema (JSONB NOT NULL)`, `risk_level (TEXT NOT NULL CHECK IN ('read_only','standard','sensitive'))`, `requires_approval (BOOLEAN NOT NULL DEFAULT false)`, `is_active (BOOLEAN NOT NULL DEFAULT true)`, `created_at`, `updated_at`.
- **`agent_tool_permissions`:** `id (UUID PK)`, `agent_id (UUID FK → agents ON DELETE CASCADE)`, `tool_id (UUID FK → tools ON DELETE CASCADE)`, `requires_approval_override (BOOLEAN NULLABLE)`, `config (JSONB NOT NULL DEFAULT '{}')`, `created_at`. Unique constraint `(agent_id, tool_id)`.

### 3.4 `workflows` & `workflow_versions`
Separates mutable workflow metadata from immutable execution snapshots.

- **`workflows`:** `id (UUID PK)`, `user_id (UUID FK → user_profiles ON DELETE CASCADE)`, `name (TEXT NOT NULL)`, `description (TEXT NOT NULL DEFAULT '')`, `mode (TEXT NOT NULL CHECK IN ('visual','ai_planned','hybrid'))`, `current_version_id (UUID NULLABLE FK → workflow_versions ON DELETE SET NULL)`, `is_archived (BOOLEAN NOT NULL DEFAULT false)`, `created_at`, `updated_at`.
- **`workflow_versions`:** `id (UUID PK)`, `workflow_id (UUID FK → workflows ON DELETE CASCADE)`, `user_id (UUID FK → user_profiles ON DELETE CASCADE)`, `version_number (INTEGER NOT NULL)`, `nodes_json (JSONB NOT NULL)`, `edges_json (JSONB NOT NULL)`, `agent_snapshots_json (JSONB NOT NULL)`, `validation_hash (TEXT NOT NULL)`, `is_published (BOOLEAN NOT NULL DEFAULT true)`, `created_at`. Unique `(workflow_id, version_number)`.

### 3.5 `workflow_executions`
Represents each concrete run and acts as the durable PostgreSQL job queue.

| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | Also used as LangGraph `thread_id` |
| `user_id` | `UUID` | NOT NULL, FK → `user_profiles(id)` `ON DELETE CASCADE` | Owner |
| `workflow_id` | `UUID` | NULLABLE, FK → `workflows(id)` `ON DELETE SET NULL` | Null for ad-hoc objective runs |
| `workflow_version_id` | `UUID` | NULLABLE, FK → `workflow_versions(id)` `ON DELETE SET NULL` | Immutable definition snapshot |
| `objective` | `TEXT` | NOT NULL | User objective / input prompt |
| `status` | `TEXT` | NOT NULL | See state machine in `AGENT_ORCHESTRATION.md` |
| `idempotency_key` | `TEXT` | NULLABLE | Client deduplication key |
| `token_budget` | `INTEGER` | NOT NULL | Snapshot of run budget |
| `total_input_tokens` | `INTEGER` | NOT NULL DEFAULT 0 | Aggregated counter |
| `total_output_tokens` | `INTEGER` | NOT NULL DEFAULT 0 | Aggregated counter |
| `total_estimated_cost_usd` | `NUMERIC(12,6)` | NOT NULL DEFAULT 0 | Estimated USD |
| `step_count` | `INTEGER` | NOT NULL DEFAULT 0 | Executed graph steps |
| `tool_call_count` | `INTEGER` | NOT NULL DEFAULT 0 | Executed tool calls |
| `final_output` | `JSONB` | NULLABLE | Validated structured result |
| `error_code` | `TEXT` | NULLABLE | Normalized error code |
| `error_message` | `TEXT` | NULLABLE | Safe user-facing summary |
| `cancel_requested` | `BOOLEAN` | NOT NULL DEFAULT `false` | Checked by worker |
| `locked_by` | `TEXT` | NULLABLE | Worker instance ID |
| `locked_until` | `TIMESTAMPTZ` | NULLABLE | Lease expiration |
| `started_at` | `TIMESTAMPTZ` | NULLABLE | |
| `completed_at` | `TIMESTAMPTZ` | NULLABLE | |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT `now()` | |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT `now()` | |

Indexes:
- `(user_id, created_at DESC)` for execution history pagination
- `(status, locked_until, created_at)` partial index `WHERE status IN ('queued', 'retrying')` for fast worker claiming
- Unique `(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL`

### 3.6 `task_executions`, `tool_executions`, `approval_requests`, `execution_events`
- **`task_executions`:** `id (UUID PK)`, `execution_id (UUID FK ON DELETE CASCADE)`, `user_id (UUID FK)`, `node_key (TEXT)`, `agent_id (UUID NULLABLE FK ON DELETE SET NULL)`, `agent_name_snapshot (TEXT)`, `title (TEXT)`, `status (TEXT)`, `attempt_count (INT DEFAULT 0)`, `depends_on (JSONB DEFAULT '[]')`, `input_payload (JSONB)`, `output_payload (JSONB)`, `error_message (TEXT)`, `started_at`, `completed_at`, `duration_ms (INT)`, `created_at`.
- **`tool_executions`:** `id (UUID PK)`, `execution_id (UUID FK ON DELETE CASCADE)`, `task_execution_id (UUID NULLABLE FK ON DELETE SET NULL)`, `user_id (UUID FK)`, `tool_id (UUID NULLABLE FK ON DELETE SET NULL)`, `tool_key (TEXT)`, `idempotency_key (TEXT UNIQUE)`, `status (TEXT)`, `sanitized_input (JSONB)`, `output_summary (JSONB)`, `error_message (TEXT)`, `requires_approval (BOOLEAN)`, `duration_ms (INT)`, `created_at`, `completed_at`.
- **`approval_requests`:** `id (UUID PK)`, `execution_id (UUID FK ON DELETE CASCADE)`, `task_execution_id (UUID NULLABLE)`, `tool_execution_id (UUID NULLABLE)`, `user_id (UUID FK)`, `checkpoint_id (TEXT NOT NULL)`, `action_type (TEXT)`, `action_summary (TEXT)`, `proposed_payload (JSONB NOT NULL)`, `consequences_summary (TEXT NOT NULL)`, `status (TEXT CHECK IN ('pending','approved','rejected','expired','cancelled'))`, `decision_note (TEXT)`, `decided_by (UUID NULLABLE)`, `decided_at (TIMESTAMPTZ)`, `expires_at (TIMESTAMPTZ)`, `created_at`. Index `(user_id, status, created_at DESC)`.
- **`execution_events`:** `id (BIGSERIAL PK)`, `execution_id (UUID FK ON DELETE CASCADE)`, `user_id (UUID FK)`, `sequence_no (INTEGER NOT NULL)`, `event_type (TEXT NOT NULL)`, `actor_type (TEXT NOT NULL)`, `actor_id (TEXT)`, `message (TEXT NOT NULL)`, `payload (JSONB NOT NULL DEFAULT '{}')`, `created_at (TIMESTAMPTZ NOT NULL DEFAULT now())`. Unique `(execution_id, sequence_no)`.

### 3.7 `model_pricing_configs`, `token_usage_records`, `audit_events`
- **`model_pricing_configs`:** `id (UUID PK)`, `provider (TEXT)`, `model_name (TEXT)`, `input_cost_per_1m (NUMERIC(10,4))`, `output_cost_per_1m (NUMERIC(10,4))`, `effective_from (TIMESTAMPTZ)`, `is_active (BOOLEAN DEFAULT true)`.
- **`token_usage_records`:** `id (UUID PK)`, `execution_id (UUID FK ON DELETE CASCADE)`, `task_execution_id (UUID NULLABLE)`, `user_id (UUID FK)`, `provider (TEXT)`, `model_name (TEXT)`, `input_tokens (INT)`, `output_tokens (INT)`, `latency_ms (INT)`, `estimated_cost_usd (NUMERIC(12,6))`, `pricing_version (TEXT)`, `created_at`. Index `(user_id, created_at DESC)`.
- **`audit_events`:** `id (UUID PK)`, `user_id (UUID FK)`, `event_type (TEXT)`, `resource_type (TEXT)`, `resource_id (UUID NULLABLE)`, `metadata (JSONB DEFAULT '{}')`, `created_at`.

### 3.8 Universal Automation Extensions (`202612060001_universal_automation.sql`)
- **`workflows` (extended):** added `is_active`, `category`, `tags`, `graph_json`, and expanded `mode` constraint to allow `automation`, `ai_agents`, `hybrid`, `visual`, `ai_planned`.
- **`workflow_steps` (extended):** added `node_type` (`trigger.*`, `ai.*`, `logic.*`, `code.*`, `integration.*`, `hitl.*`, `output.*`), `config_json`, `edge_metadata` (branch handles), `error_policy` (`fail|continue|retry`), and `timeout_seconds`.
- **`integration_connections`:** Stores Fernet-encrypted OAuth 2.0 tokens, API keys, webhook URLs, and BYOK provider credentials (`user_id`, `provider`, `account_label`, `auth_type`, `status`, `scopes`, `encrypted_credentials`, `metadata_json`, `expires_at`, `last_tested_at`).
- **`workflow_triggers`:** Webhook tokens/secret hashes, cron expressions (`next_run_at`, `last_triggered_at`), Google Form triggers.
- **`webhook_receipts`:** Unique `(trigger_id, dedup_key)` replay protection table for incoming webhooks & form submissions.
- **`business_leads`:** Normalized & deterministically scored CRM lead pipeline (`customer_name`, `company_name`, `email`, `phone`, `product_requirement`, `quantity`, `budget`, `lead_score`, `lead_category`, `score_breakdown`, `lead_status`, `email_draft`, `email_sent`, `dedup_hash`).
- **`workflow_artifacts`:** Metadata index for exported PDF, `.docx`, `.xlsx`, CSV, Markdown, and JSON reports.
- **`audit_logs`:** Security & operational audit trail (all tables above enforce RLS `auth.uid() = user_id`).

---

## 4. Ownership, Row Level Security (RLS) & Auth Mapping

1. **Identity Mapping:** Supabase Auth issues JWTs with `sub = auth.users.id`. On user signup (or first authenticated API call), `user_profiles.id` is populated with `auth.users.id`.
2. **RLS Policies:** Every user-owned table enables `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` with policies restricting `SELECT`, `INSERT`, `UPDATE`, `DELETE` to `auth.uid() = user_id` (and `auth.uid() = id` on `user_profiles`).
3. **Read-Only Catalog Tables (`tools`, `model_pricing_configs`):** Authenticated users receive read-only `SELECT` access; mutations occur only via migrations or admin service role.
4. **Backend Service Defense-in-Depth:** Even though the backend connects as a privileged server role for worker orchestration, **every API repository query explicitly filters by `user_id = current_user.id`**. See [ADR-003](../adr/ADR-003-supabase-auth-and-postgresql-rls.md).

---

## 5. Migration & Retention Strategy

- **Single Authoritative Tool:** Idempotent SQL migrations in `supabase/migrations/` applied via Supabase Dashboard SQL Editor or `supabase db push`. Never apply untracked ad-hoc DDL to production Supabase.
- **Deletion Behavior:** Deleting a workflow or agent uses soft-archiving (`is_archived` / `is_active`) when linked to historical runs, or `ON DELETE SET NULL` on execution foreign keys so audit history remains intact while preserving snapshot fields.
- **Data Retention:** `execution_events` and `token_usage_records` retain full records for analytics; future retention/archival policies (e.g., pruning raw event payloads older than 90 days) will be implemented via scheduled DB maintenance without breaking summary metrics.
