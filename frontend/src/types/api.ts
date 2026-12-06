export interface ApiErrorDetail {
  field?: string;
  reason?: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface Profile {
  id: string;
  email: string;
  display_name: string | null;
  default_model: string;
  default_token_budget: number;
  monthly_cost_limit_usd: string | null;
  preferences: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface ToolDefinition {
  id: string;
  key: string;
  name: string;
  description: string;
  category: string;
  input_schema: Record<string, unknown>;
  output_schema: Record<string, unknown>;
  risk_level: "read_only" | "standard" | "sensitive";
  requires_approval: boolean;
  is_active: boolean;
}

export interface AgentToolRef {
  tool_id: string;
  key: string;
  name: string;
  risk_level: string;
  requires_approval: boolean;
  requires_approval_override?: boolean | null;
}

export interface Agent {
  id: string;
  user_id: string | null;
  name: string;
  role: string;
  description: string;
  system_instructions: string;
  provider: string;
  model_name: string;
  model_params: Record<string, unknown>;
  timeout_seconds: number;
  max_retries: number;
  is_active: boolean;
  is_template: boolean;
  is_demo: boolean;
  tools: AgentToolRef[];
  created_at: string;
  updated_at: string;
}

export interface WorkflowStepInput {
  step_key: string;
  title: string;
  node_type?: string;
  agent_id: string | null;
  step_order: number;
  depends_on: string[];
  edge_metadata?: Array<Record<string, unknown>>;
  config_json?: Record<string, unknown>;
  error_policy?: "fail" | "continue" | "retry";
  timeout_seconds?: number;
  instructions_override?: string | null;
  requires_approval: boolean;
  position_x: number;
  position_y: number;
}

export interface WorkflowStep extends WorkflowStepInput {
  id: string;
  workflow_id: string;
  agent_name?: string | null;
  agent_role?: string | null;
  created_at: string;
}

export type WorkflowMode = "automation" | "ai_agents" | "hybrid" | "visual" | "ai_planned";

export interface Workflow {
  id: string;
  user_id: string | null;
  name: string;
  description: string;
  mode: WorkflowMode;
  is_active?: boolean;
  category?: string;
  tags?: string[];
  current_version_id: string | null;
  is_archived: boolean;
  is_demo: boolean;
  steps: WorkflowStep[];
  created_at: string;
  updated_at: string;
}

export interface PlanPreview {
  objective: string;
  suggested_name: string;
  steps: WorkflowStepInput[];
  validation_passed: boolean;
  warnings: string[];
}

export interface AgentOutput {
  id: string;
  execution_id: string;
  step_key: string;
  agent_id: string | null;
  agent_name_snapshot: string;
  agent_role_snapshot: string;
  title: string;
  status: string;
  attempt_count: number;
  depends_on: string[];
  input_payload: Record<string, unknown> | null;
  output_payload: Record<string, unknown> | null;
  tool_calls_json: Array<Record<string, unknown>>;
  error_message: string | null;
  started_at: string | null;
  completed_at: string | null;
  duration_ms: number | null;
  created_at: string;
}

export interface ExecutionLog {
  id: number;
  execution_id: string;
  sequence_no: number;
  level: string;
  event_type: string;
  actor_type: string;
  actor_id: string | null;
  message: string;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface Execution {
  id: string;
  user_id: string | null;
  workflow_id: string | null;
  workflow_version_id: string | null;
  objective: string;
  status:
    | "draft"
    | "pending"
    | "queued"
    | "running"
    | "waiting_for_approval"
    | "retrying"
    | "completed"
    | "failed"
    | "cancelled";
  token_budget: number;
  total_input_tokens: number;
  total_output_tokens: number;
  total_estimated_cost_usd: string;
  step_count: number;
  tool_call_count: number;
  final_output: Record<string, unknown> | null;
  error_code: string | null;
  error_message: string | null;
  cancel_requested: boolean;
  started_at: string | null;
  completed_at: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export type ResponseType =
  | "research"
  | "data_analysis"
  | "technical"
  | "business_analysis"
  | "planning"
  | "simple"
  | "general";

export interface ChecklistItem {
  label: string;
  checked: boolean;
  note?: string | null;
}

export interface MetricItem {
  label: string;
  value: string;
  unit?: string | null;
  delta?: string | null;
  trend?: "up" | "down" | "neutral" | "none";
  is_estimated?: boolean;
}

export interface ChartSeries {
  key: string;
  label: string;
  unit?: string | null;
}

export interface DiagramNode {
  id: string;
  label: string;
  role?: string | null;
  status?: string | null;
}

export interface DiagramEdge {
  source: string;
  target: string;
  label?: string | null;
}

export interface TimelineEntry {
  phase: string;
  title: string;
  description: string;
  timeframe?: string | null;
  status?: "completed" | "in_progress" | "planned" | "blocked";
}

export interface ComparisonRow {
  aspect: string;
  values: string[];
}

export type ContentBlock =
  | { type: "paragraph"; text: string }
  | { type: "heading"; level: 1 | 2 | 3 | 4; text: string; emoji?: string | null }
  | { type: "markdown"; content: string }
  | { type: "bullet_list"; items: string[] }
  | { type: "numbered_list"; items: string[] }
  | { type: "checklist"; items: ChecklistItem[] }
  | { type: "table"; caption?: string | null; headers: string[]; rows: string[][] }
  | { type: "metric_grid"; metrics: MetricItem[] }
  | {
      type: "insight";
      title: string;
      body: string;
      category?: "insight" | "opportunity" | "risk" | "takeaway";
      emoji?: string | null;
    }
  | { type: "callout"; variant?: "info" | "success" | "warning" | "error"; title?: string | null; body: string }
  | { type: "image"; url: string; alt: string; caption?: string | null; attribution?: string | null }
  | ChartBlock
  | DiagramBlock
  | { type: "timeline"; title?: string | null; items: TimelineEntry[] }
  | { type: "code"; language?: string; code: string; caption?: string | null }
  | { type: "comparison"; title?: string | null; columns: string[]; rows: ComparisonRow[] }
  | { type: "citation"; title: string; url: string; publisher?: string | null; quote?: string | null; verified?: boolean }
  | { type: "divider"; label?: string | null };

export interface ChartBlock {
  type: "chart";
  title: string;
  chart_type: "bar" | "horizontal_bar" | "line" | "area" | "pie" | "donut";
  x_key: string;
  unit?: string | null;
  series: ChartSeries[];
  data: Array<Record<string, unknown>>;
  is_estimated?: boolean;
  caption?: string | null;
}

export interface DiagramBlock {
  type: "diagram";
  title: string;
  diagram_type:
    | "flowchart"
    | "architecture"
    | "process"
    | "decision_tree"
    | "timeline"
    | "roadmap"
    | "execution_graph";
  mermaid_code?: string | null;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  caption?: string | null;
}

export interface ReportSection {
  id: string;
  title: string;
  emoji?: string | null;
  summary?: string | null;
  blocks: ContentBlock[];
}

export interface SourceCitation {
  id: string;
  title: string;
  url: string;
  publisher: string;
  retrieved_at?: string | null;
  verified: boolean;
  section_refs?: string[];
  snippet?: string | null;
}

export interface QualityReviewSummary {
  reviewer_name: string;
  step_key?: string | null;
  quality_score?: number | null;
  approved: boolean;
  needs_revision?: boolean;
  feedback_summary: string;
  strengths: string[];
  gaps_identified: string[];
  verified_claims_note?: string | null;
  unverified_citations?: string[];
  revision_attempted?: boolean;
}

export interface RichResponseMetadata {
  objective: string;
  workflow_name?: string | null;
  execution_id?: string | null;
  generated_at?: string | null;
  schema_repaired: boolean;
  fallback_mode: boolean;
  step_count: number;
  estimated_data_present: boolean;
}

export interface RichResponse {
  schema_version: "1.0";
  response_type: ResponseType;
  title: string;
  subtitle?: string | null;
  executive_summary?: string | null;
  sections: ReportSection[];
  content_blocks: ContentBlock[];
  key_findings: string[];
  recommendations: string[];
  sources: SourceCitation[];
  visualizations: Array<ChartBlock | DiagramBlock>;
  review?: QualityReviewSummary | null;
  metadata: RichResponseMetadata;
}

export interface ExecutionDetail extends Execution {
  workflow_name?: string | null;
  rich_report?: RichResponse | null;
  agent_outputs: AgentOutput[];
  logs: ExecutionLog[];
}

export interface ApprovalRequest {
  id: string;
  execution_id: string;
  agent_output_id: string | null;
  checkpoint_id: string;
  action_type: string;
  action_summary: string;
  proposed_payload: Record<string, unknown>;
  consequences_summary: string;
  status: "pending" | "approved" | "rejected" | "expired" | "cancelled";
  decision_note: string | null;
  decided_by: string | null;
  decided_at: string | null;
  expires_at: string | null;
  created_at: string;
}

export interface AnalyticsOverview {
  total_workflows: number;
  total_agents: number;
  active_agents: number;
  total_executions: number;
  active_executions: number;
  completed_executions: number;
  failed_executions: number;
  waiting_approvals: number;
  success_rate: number;
  avg_duration_ms: number;
  total_input_tokens: number;
  total_output_tokens: number;
  total_estimated_cost_usd: string;
}

export interface AnalyticsUsage {
  days: number;
  daily: Array<{
    date: string;
    executions: number;
    input_tokens: number;
    output_tokens: number;
    estimated_cost_usd: string;
  }>;
  by_model: Array<{
    provider: string;
    model_name: string;
    calls: number;
    input_tokens: number;
    output_tokens: number;
    estimated_cost_usd: string;
  }>;
}

export interface UniversalNodeSpec {
  node_type: string;
  category: "trigger" | "ai_agent" | "logic" | "code" | "integration" | "approval" | "output";
  name: string;
  description: string;
  icon: string;
  uses_ai: boolean;
  side_effect_level: string;
  requires_approval_default: boolean;
  required_credential_provider?: string | null;
  output_ports: string[];
  default_timeout_seconds: number;
  default_max_retries: number;
  config_schema: Record<string, unknown>;
  output_schema: Record<string, unknown>;
}

export interface IntegrationFieldSpec {
  key: string;
  label: string;
  secret: boolean;
  placeholder?: string;
}

export interface IntegrationCatalogItem {
  provider: string;
  name: string;
  category: string;
  auth_type: string;
  description: string;
  scopes: string[];
  setup_fields: IntegrationFieldSpec[];
  supports_oauth: boolean;
  oauth_configured: boolean;
}

export interface IntegrationConnection {
  id: string;
  provider: string;
  account_label: string;
  auth_type: string;
  status: "connected" | "expired" | "disconnected" | "error";
  scopes: string[];
  metadata_json: Record<string, unknown>;
  masked_preview: Record<string, string>;
  expires_at: string | null;
  last_tested_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkflowTrigger {
  id: string;
  workflow_id: string;
  trigger_type: "webhook" | "schedule" | "google_form" | "manual";
  name: string;
  is_active: boolean;
  webhook_token: string;
  has_secret?: boolean;
  cron_expression?: string | null;
  timezone: string;
  config_json: Record<string, unknown>;
  last_triggered_at?: string | null;
  next_run_at?: string | null;
  created_at: string;
}

export interface WorkflowTemplate {
  slug: string;
  name: string;
  description: string;
  category: string;
  mode: WorkflowMode;
  tags: string[];
  availability: "ready_out_of_box" | "requires_integration_setup";
  required_integrations: string[];
  steps: Array<Partial<WorkflowStepInput> & { step_key: string; title: string; agent_role?: string }>;
}

export interface BusinessLead {
  id: string;
  workflow_id: string | null;
  execution_id: string | null;
  source: string;
  customer_name: string;
  company_name: string;
  email: string;
  phone: string;
  product_requirement: string;
  quantity: number | null;
  budget: number | null;
  delivery_date: string | null;
  additional_notes: string;
  lead_score: number;
  lead_category: "Hot" | "Warm" | "Cold";
  score_breakdown: Record<string, unknown>;
  explanation: string;
  lead_status: "new" | "pending_approval" | "contacted" | "qualified" | "converted" | "archived";
  email_draft: string | null;
  email_sent: boolean;
  created_at: string;
  updated_at: string;
}

export interface LeadStats {
  total_leads: number;
  hot_leads: number;
  warm_leads: number;
  cold_leads: number;
  contacted_leads: number;
  avg_score: number;
  pipeline_budget_usd: number;
  by_category: Array<{ category: string; count: number }>;
  by_status: Array<{ status: string; count: number }>;
}

export interface WorkflowArtifact {
  id: string;
  execution_id: string;
  title: string;
  format: string;
  filename: string;
  byte_size: number;
  metadata_json: Record<string, unknown>;
  created_at: string;
}

export interface AiWorkflowGenerateResult {
  suggested_name: string;
  description: string;
  mode: WorkflowMode;
  category: string;
  explanation: string;
  steps: WorkflowStepInput[];
  validation_passed: boolean;
  warnings: string[];
  missing_integrations: string[];
}

export interface AiWorkflowEditResult {
  diff_summary: string;
  explanation: string;
  steps: WorkflowStepInput[];
  validation_passed: boolean;
  warnings: string[];
  missing_integrations: string[];
}

export interface TestNodeResult {
  node_type: string;
  status: string;
  latency_ms: number;
  tokens: { input_tokens: number; output_tokens: number };
  resolved_config: Record<string, unknown>;
  output: Record<string, unknown>;
}
