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
  agent_id: string | null;
  step_order: number;
  depends_on: string[];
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

export interface Workflow {
  id: string;
  user_id: string | null;
  name: string;
  description: string;
  mode: "visual" | "ai_planned" | "hybrid";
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

export interface ExecutionDetail extends Execution {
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
