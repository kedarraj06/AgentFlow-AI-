-- =============================================================================
-- AgentFlow AI — Initial Supabase PostgreSQL Schema & Row Level Security
-- =============================================================================
-- Safe, idempotent migration: preserves existing tables and records.
-- Run in Supabase Dashboard -> SQL Editor or via `supabase db push`.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Profiles
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY,
    email VARCHAR(320) NOT NULL,
    display_name VARCHAR(120),
    default_model VARCHAR(100) NOT NULL DEFAULT 'gemini-3.5-flash-lite',
    default_token_budget INTEGER NOT NULL DEFAULT 100000,
    monthly_cost_limit_usd NUMERIC(10, 4),
    preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 2. Controlled Tool Registry
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tools (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key VARCHAR(80) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL,
    description TEXT NOT NULL,
    category VARCHAR(60) NOT NULL,
    input_schema JSONB NOT NULL DEFAULT '{}'::jsonb,
    output_schema JSONB NOT NULL DEFAULT '{}'::jsonb,
    risk_level VARCHAR(20) NOT NULL DEFAULT 'read_only'
        CONSTRAINT ck_tools_risk_level CHECK (risk_level IN ('read_only', 'standard', 'sensitive')),
    requires_approval BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 3. Agents & Tool Permissions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    role VARCHAR(80) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    system_instructions TEXT NOT NULL,
    provider VARCHAR(40) NOT NULL DEFAULT 'gemini',
    model_name VARCHAR(100) NOT NULL DEFAULT 'gemini-3.5-flash-lite',
    model_params JSONB NOT NULL DEFAULT '{}'::jsonb,
    timeout_seconds INTEGER NOT NULL DEFAULT 60,
    max_retries INTEGER NOT NULL DEFAULT 2,
    is_active BOOLEAN NOT NULL DEFAULT true,
    is_template BOOLEAN NOT NULL DEFAULT false,
    is_demo BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_agents_user_active ON public.agents (user_id, is_active);

CREATE TABLE IF NOT EXISTS public.agent_tool_permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES public.agents(id) ON DELETE CASCADE,
    tool_id UUID NOT NULL REFERENCES public.tools(id) ON DELETE CASCADE,
    requires_approval_override BOOLEAN,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_agent_tool UNIQUE (agent_id, tool_id)
);

-- -----------------------------------------------------------------------------
-- 4. Workflows, Versions & Steps
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workflows (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    name VARCHAR(160) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    mode VARCHAR(30) NOT NULL DEFAULT 'hybrid'
        CONSTRAINT ck_workflows_mode CHECK (mode IN ('visual', 'ai_planned', 'hybrid')),
    current_version_id UUID,
    is_archived BOOLEAN NOT NULL DEFAULT false,
    is_demo BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_workflows_user_archived ON public.workflows (user_id, is_archived);

CREATE TABLE IF NOT EXISTS public.workflow_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workflow_id UUID NOT NULL REFERENCES public.workflows(id) ON DELETE CASCADE,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    version_number INTEGER NOT NULL,
    nodes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    edges_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    agent_snapshots_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    validation_hash VARCHAR(64) NOT NULL,
    is_published BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_workflow_version_num UNIQUE (workflow_id, version_number)
);

CREATE TABLE IF NOT EXISTS public.workflow_steps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workflow_id UUID NOT NULL REFERENCES public.workflows(id) ON DELETE CASCADE,
    workflow_version_id UUID REFERENCES public.workflow_versions(id) ON DELETE SET NULL,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    step_key VARCHAR(80) NOT NULL,
    title VARCHAR(160) NOT NULL,
    agent_id UUID REFERENCES public.agents(id) ON DELETE SET NULL,
    step_order INTEGER NOT NULL DEFAULT 0,
    depends_on JSONB NOT NULL DEFAULT '[]'::jsonb,
    instructions_override TEXT,
    requires_approval BOOLEAN NOT NULL DEFAULT false,
    position_x DOUBLE PRECISION NOT NULL DEFAULT 120.0,
    position_y DOUBLE PRECISION NOT NULL DEFAULT 120.0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_workflow_step_key UNIQUE (workflow_id, step_key)
);
CREATE INDEX IF NOT EXISTS ix_workflow_steps_workflow ON public.workflow_steps (workflow_id, step_order);

-- -----------------------------------------------------------------------------
-- 5. Executions, Agent Outputs & Execution Logs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.executions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    workflow_id UUID REFERENCES public.workflows(id) ON DELETE SET NULL,
    workflow_version_id UUID REFERENCES public.workflow_versions(id) ON DELETE SET NULL,
    objective TEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'queued'
        CONSTRAINT ck_executions_status CHECK (
            status IN ('draft','pending','queued','running','waiting_for_approval','retrying','completed','failed','cancelled')
        ),
    idempotency_key VARCHAR(128),
    token_budget INTEGER NOT NULL DEFAULT 100000,
    total_input_tokens INTEGER NOT NULL DEFAULT 0,
    total_output_tokens INTEGER NOT NULL DEFAULT 0,
    total_estimated_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0,
    step_count INTEGER NOT NULL DEFAULT 0,
    tool_call_count INTEGER NOT NULL DEFAULT 0,
    final_output JSONB,
    error_code VARCHAR(64),
    error_message TEXT,
    cancel_requested BOOLEAN NOT NULL DEFAULT false,
    locked_by VARCHAR(120),
    locked_until TIMESTAMPTZ,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    is_demo BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_executions_user_created ON public.executions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_executions_queue_claim
    ON public.executions (status, locked_until, created_at)
    WHERE status IN ('queued', 'retrying');
CREATE UNIQUE INDEX IF NOT EXISTS uq_executions_user_idempotency
    ON public.executions (user_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.agent_outputs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    execution_id UUID NOT NULL REFERENCES public.executions(id) ON DELETE CASCADE,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    step_key VARCHAR(80) NOT NULL,
    agent_id UUID REFERENCES public.agents(id) ON DELETE SET NULL,
    agent_name_snapshot VARCHAR(120) NOT NULL,
    agent_role_snapshot VARCHAR(80) NOT NULL,
    title VARCHAR(160) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'pending',
    attempt_count INTEGER NOT NULL DEFAULT 0,
    depends_on JSONB NOT NULL DEFAULT '[]'::jsonb,
    input_payload JSONB,
    output_payload JSONB,
    tool_calls_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    error_message TEXT,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    duration_ms INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_agent_outputs_execution ON public.agent_outputs (execution_id, created_at);

CREATE TABLE IF NOT EXISTS public.execution_logs (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    execution_id UUID NOT NULL REFERENCES public.executions(id) ON DELETE CASCADE,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    sequence_no INTEGER NOT NULL,
    level VARCHAR(16) NOT NULL DEFAULT 'info',
    event_type VARCHAR(64) NOT NULL,
    actor_type VARCHAR(32) NOT NULL DEFAULT 'system',
    actor_id VARCHAR(120),
    message TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_execution_logs_seq UNIQUE (execution_id, sequence_no)
);
CREATE INDEX IF NOT EXISTS ix_execution_logs_exec_seq ON public.execution_logs (execution_id, sequence_no);

-- -----------------------------------------------------------------------------
-- 6. Approval Requests & Model Usage / Pricing
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.approval_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    execution_id UUID NOT NULL REFERENCES public.executions(id) ON DELETE CASCADE,
    agent_output_id UUID REFERENCES public.agent_outputs(id) ON DELETE SET NULL,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    checkpoint_id VARCHAR(160) NOT NULL,
    action_type VARCHAR(80) NOT NULL,
    action_summary TEXT NOT NULL,
    proposed_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    consequences_summary TEXT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'pending'
        CONSTRAINT ck_approval_status CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'cancelled')),
    decision_note TEXT,
    decided_by UUID,
    decided_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_approval_user_status ON public.approval_requests (user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.model_pricing_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider VARCHAR(40) NOT NULL,
    model_name VARCHAR(100) NOT NULL,
    input_cost_per_1m NUMERIC(10, 4) NOT NULL,
    output_cost_per_1m NUMERIC(10, 4) NOT NULL,
    effective_from TIMESTAMPTZ NOT NULL DEFAULT now(),
    is_active BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT uq_pricing_provider_model UNIQUE (provider, model_name)
);

CREATE TABLE IF NOT EXISTS public.model_usage (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    execution_id UUID NOT NULL REFERENCES public.executions(id) ON DELETE CASCADE,
    agent_output_id UUID REFERENCES public.agent_outputs(id) ON DELETE SET NULL,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    provider VARCHAR(40) NOT NULL,
    model_name VARCHAR(100) NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    estimated_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0,
    pricing_version VARCHAR(40) NOT NULL DEFAULT 'v1',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_model_usage_user_created ON public.model_usage (user_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 7. Automatic updated_at Trigger
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['profiles', 'tools', 'agents', 'workflows', 'executions']
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', t, t);
        EXECUTE format(
            'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I '
            'FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
            t, t
        );
    END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 8. Row Level Security (RLS) — Block Public/Anon Access to User Data
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS profiles_owner_policy ON public.profiles;
CREATE POLICY profiles_owner_policy ON public.profiles
    FOR ALL TO authenticated
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);

ALTER TABLE public.tools ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tools_auth_read ON public.tools;
CREATE POLICY tools_auth_read ON public.tools
    FOR SELECT TO authenticated
    USING (true);

ALTER TABLE public.model_pricing_configs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS model_pricing_configs_auth_read ON public.model_pricing_configs;
CREATE POLICY model_pricing_configs_auth_read ON public.model_pricing_configs
    FOR SELECT TO authenticated
    USING (true);

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'agents',
        'workflows',
        'workflow_versions',
        'workflow_steps',
        'executions',
        'agent_outputs',
        'execution_logs',
        'approval_requests',
        'model_usage'
    ]
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('DROP POLICY IF EXISTS %I_owner_policy ON public.%I;', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY %I_owner_policy ON public.%I FOR ALL TO authenticated '
            'USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);',
            tbl, tbl
        );
    END LOOP;
END $$;

ALTER TABLE public.agent_tool_permissions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS agent_tool_perm_owner ON public.agent_tool_permissions;
CREATE POLICY agent_tool_perm_owner ON public.agent_tool_permissions
    FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.agents a
            WHERE a.id = agent_tool_permissions.agent_id AND a.user_id = auth.uid()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.agents a
            WHERE a.id = agent_tool_permissions.agent_id AND a.user_id = auth.uid()
        )
    );
