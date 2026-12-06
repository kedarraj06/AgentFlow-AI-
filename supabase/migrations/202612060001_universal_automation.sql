-- =============================================================================
-- AgentFlow AI — Universal Business Automation, OAuth Integrations, Triggers & Leads
-- =============================================================================
-- Safe, idempotent additive migration preserving all existing tables & rows.

-- 1. Extend workflows & workflow_steps for 3 workflow modes + universal node configs
ALTER TABLE public.workflows
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS category VARCHAR(64) NOT NULL DEFAULT 'general',
    ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS graph_json JSONB;

ALTER TABLE public.workflows DROP CONSTRAINT IF EXISTS ck_workflows_mode;
ALTER TABLE public.workflows
    ADD CONSTRAINT ck_workflows_mode CHECK (
        mode IN ('visual', 'ai_planned', 'hybrid', 'automation', 'ai_agents')
    );

ALTER TABLE public.workflow_steps
    ADD COLUMN IF NOT EXISTS node_type VARCHAR(80) NOT NULL DEFAULT 'ai.agent',
    ADD COLUMN IF NOT EXISTS config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS edge_metadata JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS error_policy VARCHAR(32) NOT NULL DEFAULT 'fail',
    ADD COLUMN IF NOT EXISTS timeout_seconds INTEGER NOT NULL DEFAULT 60;

-- 2. Encrypted Integration Connections (OAuth 2.0, API Keys, BYOK)
CREATE TABLE IF NOT EXISTS public.integration_connections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    provider VARCHAR(60) NOT NULL,
    account_label VARCHAR(160) NOT NULL DEFAULT 'Primary Account',
    auth_type VARCHAR(32) NOT NULL DEFAULT 'api_key'
        CONSTRAINT ck_conn_auth_type CHECK (auth_type IN ('oauth2', 'api_key', 'bearer', 'webhook_secret', 'basic')),
    status VARCHAR(32) NOT NULL DEFAULT 'connected'
        CONSTRAINT ck_conn_status CHECK (status IN ('connected', 'expired', 'disconnected', 'error')),
    scopes JSONB NOT NULL DEFAULT '[]'::jsonb,
    encrypted_credentials TEXT NOT NULL DEFAULT '',
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    expires_at TIMESTAMPTZ,
    last_tested_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_integration_connections_user ON public.integration_connections (user_id, provider);

-- 3. Workflow Triggers (Webhook, Cron, Schedule, Google Form/Sheets/Gmail)
CREATE TABLE IF NOT EXISTS public.workflow_triggers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    workflow_id UUID NOT NULL REFERENCES public.workflows(id) ON DELETE CASCADE,
    trigger_type VARCHAR(60) NOT NULL,
    name VARCHAR(160) NOT NULL DEFAULT 'Workflow Trigger',
    is_active BOOLEAN NOT NULL DEFAULT true,
    webhook_token VARCHAR(128) NOT NULL DEFAULT encode(gen_random_bytes(24), 'hex'),
    webhook_secret_hash VARCHAR(128),
    cron_expression VARCHAR(120),
    timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
    connection_id UUID REFERENCES public.integration_connections(id) ON DELETE SET NULL,
    config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_triggered_at TIMESTAMPTZ,
    next_run_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_workflow_triggers_user ON public.workflow_triggers (user_id, workflow_id);
CREATE INDEX IF NOT EXISTS ix_workflow_triggers_active_next ON public.workflow_triggers (is_active, next_run_at);

-- 4. Webhook Deduplication Receipts (Idempotency)
CREATE TABLE IF NOT EXISTS public.webhook_receipts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    trigger_id UUID NOT NULL REFERENCES public.workflow_triggers(id) ON DELETE CASCADE,
    dedup_key VARCHAR(160) NOT NULL,
    execution_id UUID REFERENCES public.executions(id) ON DELETE SET NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_webhook_trigger_dedup UNIQUE (trigger_id, dedup_key)
);

-- 5. Business Leads (Google Forms Reference Workflow & Lead Analytics)
CREATE TABLE IF NOT EXISTS public.business_leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    workflow_id UUID REFERENCES public.workflows(id) ON DELETE SET NULL,
    execution_id UUID REFERENCES public.executions(id) ON DELETE SET NULL,
    source VARCHAR(80) NOT NULL DEFAULT 'google_forms',
    customer_name VARCHAR(160) NOT NULL DEFAULT '',
    company_name VARCHAR(160) NOT NULL DEFAULT '',
    email VARCHAR(320) NOT NULL DEFAULT '',
    phone VARCHAR(60) NOT NULL DEFAULT '',
    product_requirement TEXT NOT NULL DEFAULT '',
    quantity NUMERIC(14, 2),
    budget NUMERIC(14, 2),
    delivery_date VARCHAR(80),
    additional_notes TEXT NOT NULL DEFAULT '',
    lead_score INTEGER NOT NULL DEFAULT 0,
    lead_category VARCHAR(20) NOT NULL DEFAULT 'Cold'
        CONSTRAINT ck_lead_category CHECK (lead_category IN ('Hot', 'Warm', 'Cold')),
    score_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
    explanation TEXT NOT NULL DEFAULT '',
    lead_status VARCHAR(32) NOT NULL DEFAULT 'new'
        CONSTRAINT ck_lead_status CHECK (lead_status IN ('new', 'pending_approval', 'contacted', 'qualified', 'converted', 'archived')),
    email_draft TEXT,
    email_sent BOOLEAN NOT NULL DEFAULT false,
    sheet_row_ref VARCHAR(120),
    dedup_hash VARCHAR(64),
    raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_business_leads_user_cat ON public.business_leads (user_id, lead_category, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_business_leads_dedup
    ON public.business_leads (user_id, dedup_hash)
    WHERE dedup_hash IS NOT NULL;

-- 6. Generated Report & Document Artifacts Metadata
CREATE TABLE IF NOT EXISTS public.workflow_artifacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    execution_id UUID NOT NULL REFERENCES public.executions(id) ON DELETE CASCADE,
    title VARCHAR(240) NOT NULL,
    format VARCHAR(16) NOT NULL,
    filename VARCHAR(240) NOT NULL,
    byte_size INTEGER NOT NULL DEFAULT 0,
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_workflow_artifacts_user ON public.workflow_artifacts (user_id, created_at DESC);

-- 7. Security & Operational Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    action VARCHAR(80) NOT NULL,
    resource_type VARCHAR(60) NOT NULL,
    resource_id VARCHAR(120),
    details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_audit_logs_user ON public.audit_logs (user_id, created_at DESC);

-- 8. Row Level Security (RLS) on all new user-owned tables
ALTER TABLE public.integration_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_triggers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'integration_connections',
        'workflow_triggers',
        'webhook_receipts',
        'business_leads',
        'workflow_artifacts',
        'audit_logs'
    ]
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = tbl AND policyname = 'owner_all_' || tbl
        ) THEN
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);',
                'owner_all_' || tbl,
                tbl
            );
        END IF;
    END LOOP;
END $$;
