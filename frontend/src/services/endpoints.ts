import { apiFetch } from "@/services/apiClient";
import type {
  Agent,
  AnalyticsOverview,
  AnalyticsUsage,
  ApprovalRequest,
  Execution,
  ExecutionDetail,
  PaginatedResponse,
  PlanPreview,
  Profile,
  ToolDefinition,
  Workflow,
  WorkflowStepInput,
} from "@/types/api";

export const api = {
  getProfile: () => apiFetch<Profile>("/me"),
  updateProfile: (data: Partial<Pick<Profile, "display_name" | "default_model" | "default_token_budget" | "monthly_cost_limit_usd" | "preferences">>) =>
    apiFetch<Profile>("/me", { method: "PATCH", body: JSON.stringify(data) }),
  listModels: () =>
    apiFetch<{ configured_default: string; fallback_model: string; models: string[] }>("/me/models"),

  listTools: () => apiFetch<ToolDefinition[]>("/tools"),

  listAgents: (params?: { search?: string; is_active?: boolean; limit?: number; offset?: number }) => {
    const q = new URLSearchParams();
    if (params?.search) q.set("search", params.search);
    if (params?.is_active !== undefined) q.set("is_active", String(params.is_active));
    if (params?.limit) q.set("limit", String(params.limit));
    if (params?.offset) q.set("offset", String(params.offset));
    const qs = q.toString();
    return apiFetch<PaginatedResponse<Agent>>(`/agents${qs ? `?${qs}` : ""}`);
  },
  getAgent: (id: string) => apiFetch<Agent>(`/agents/${id}`),
  createAgent: (payload: {
    name: string;
    role: string;
    description: string;
    system_instructions: string;
    provider?: string;
    model_name: string;
    model_params?: Record<string, unknown>;
    timeout_seconds?: number;
    max_retries?: number;
    is_active?: boolean;
    tool_keys?: string[];
  }) => apiFetch<Agent>("/agents", { method: "POST", body: JSON.stringify(payload) }),
  updateAgent: (id: string, payload: Record<string, unknown>) =>
    apiFetch<Agent>(`/agents/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteAgent: (id: string) => apiFetch<void>(`/agents/${id}`, { method: "DELETE" }),

  listWorkflows: (params?: { search?: string; limit?: number; offset?: number }) => {
    const q = new URLSearchParams();
    if (params?.search) q.set("search", params.search);
    if (params?.limit) q.set("limit", String(params.limit));
    if (params?.offset) q.set("offset", String(params.offset));
    const qs = q.toString();
    return apiFetch<PaginatedResponse<Workflow>>(`/workflows${qs ? `?${qs}` : ""}`);
  },
  getWorkflow: (id: string) => apiFetch<Workflow>(`/workflows/${id}`),
  createWorkflow: (payload: {
    name: string;
    description: string;
    mode: "visual" | "ai_planned" | "hybrid";
    steps: WorkflowStepInput[];
  }) => apiFetch<Workflow>("/workflows", { method: "POST", body: JSON.stringify(payload) }),
  updateWorkflow: (id: string, payload: Record<string, unknown>) =>
    apiFetch<Workflow>(`/workflows/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteWorkflow: (id: string) => apiFetch<void>(`/workflows/${id}`, { method: "DELETE" }),
  planPreview: (payload: { objective: string; include_approval_step?: boolean }) =>
    apiFetch<PlanPreview>("/workflows/plan-preview", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listExecutions: (params?: { status?: string; workflow_id?: string; limit?: number; offset?: number }) => {
    const q = new URLSearchParams();
    if (params?.status) q.set("status", params.status);
    if (params?.workflow_id) q.set("workflow_id", params.workflow_id);
    if (params?.limit) q.set("limit", String(params.limit));
    if (params?.offset) q.set("offset", String(params.offset));
    const qs = q.toString();
    return apiFetch<PaginatedResponse<Execution>>(`/executions${qs ? `?${qs}` : ""}`);
  },
  getExecution: (id: string) => apiFetch<ExecutionDetail>(`/executions/${id}`),
  createExecution: (
    payload: { workflow_id: string; objective: string; token_budget?: number },
    idempotencyKey?: string
  ) =>
    apiFetch<Execution>("/executions", {
      method: "POST",
      body: JSON.stringify(payload),
      idempotencyKey,
    }),
  cancelExecution: (id: string) => apiFetch<Execution>(`/executions/${id}/cancel`, { method: "POST" }),
  retryExecution: (id: string) => apiFetch<Execution>(`/executions/${id}/retry`, { method: "POST" }),

  listApprovals: (params?: { status?: string; limit?: number; offset?: number }) => {
    const q = new URLSearchParams();
    if (params?.status) q.set("status", params.status);
    if (params?.limit) q.set("limit", String(params.limit));
    if (params?.offset) q.set("offset", String(params.offset));
    const qs = q.toString();
    return apiFetch<PaginatedResponse<ApprovalRequest>>(`/approvals${qs ? `?${qs}` : ""}`);
  },
  decideApproval: (id: string, payload: { decision: "approve" | "reject"; note?: string }) =>
    apiFetch<ApprovalRequest>(`/approvals/${id}/decision`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getAnalyticsOverview: () => apiFetch<AnalyticsOverview>("/analytics/overview"),
  getAnalyticsUsage: (days = 30) => apiFetch<AnalyticsUsage>(`/analytics/usage?days=${days}`),
};
