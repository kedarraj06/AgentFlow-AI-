import { apiFetch, getAccessToken, getApiBaseUrl, ApiError } from "@/services/apiClient";
import type {
  Agent,
  AiWorkflowEditResult,
  AiWorkflowGenerateResult,
  AnalyticsOverview,
  AnalyticsUsage,
  ApprovalRequest,
  BusinessLead,
  Execution,
  ExecutionDetail,
  IntegrationCatalogItem,
  IntegrationConnection,
  LeadStats,
  PaginatedResponse,
  PlanPreview,
  Profile,
  TestNodeResult,
  ToolDefinition,
  UniversalNodeSpec,
  Workflow,
  WorkflowArtifact,
  WorkflowMode,
  WorkflowStepInput,
  WorkflowTemplate,
  WorkflowTrigger,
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
    mode: WorkflowMode;
    is_active?: boolean;
    category?: string;
    tags?: string[];
    steps: WorkflowStepInput[];
  }) => apiFetch<Workflow>("/workflows", { method: "POST", body: JSON.stringify(payload) }),
  updateWorkflow: (id: string, payload: Record<string, unknown>) =>
    apiFetch<Workflow>(`/workflows/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteWorkflow: (id: string) => apiFetch<void>(`/workflows/${id}`, { method: "DELETE" }),
  duplicateWorkflow: (id: string) => apiFetch<Workflow>(`/workflows/${id}/duplicate`, { method: "POST" }),
  exportWorkflowJson: (id: string) => apiFetch<Record<string, unknown>>(`/workflows/${id}/export`),
  importWorkflowJson: (payload: Record<string, unknown>) =>
    apiFetch<Workflow>("/workflows/import", { method: "POST", body: JSON.stringify(payload) }),
  listUniversalNodes: (category?: string) =>
    apiFetch<{ items: UniversalNodeSpec[] }>(
      `/workflows/nodes${category ? `?category=${encodeURIComponent(category)}` : ""}`
    ),
  testWorkflowNode: (payload: {
    node_type: string;
    title: string;
    config_json: Record<string, unknown>;
    sample_input: Record<string, unknown>;
    agent_id?: string | null;
  }) =>
    apiFetch<TestNodeResult>("/workflows/test-node", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  aiGenerateWorkflow: (payload: {
    prompt: string;
    preferred_mode?: WorkflowMode | null;
    include_approval_step?: boolean;
  }) =>
    apiFetch<AiWorkflowGenerateResult>("/workflows/ai-generate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  aiEditWorkflow: (workflowId: string, payload: { prompt: string }) =>
    apiFetch<AiWorkflowEditResult>(`/workflows/${workflowId}/ai-edit`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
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
    payload: {
      workflow_id: string;
      objective: string;
      token_budget?: number;
      initial_input?: Record<string, unknown>;
    },
    idempotencyKey?: string
  ) =>
    apiFetch<Execution>("/executions", {
      method: "POST",
      body: JSON.stringify(payload),
      idempotencyKey,
    }),
  cancelExecution: (id: string) => apiFetch<Execution>(`/executions/${id}/cancel`, { method: "POST" }),
  retryExecution: (id: string) => apiFetch<Execution>(`/executions/${id}/retry`, { method: "POST" }),
  exportExecutionReport: async (
    id: string,
    format: "pdf" | "docx" | "xlsx" | "csv" | "md" | "json"
  ): Promise<string> => {
    const token = await getAccessToken();
    const resp = await fetch(`${getApiBaseUrl()}/executions/${id}/export?format=${format}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!resp.ok) {
      let message = `Export failed (${resp.status})`;
      let code = "EXPORT_ERROR";
      let requestId = resp.headers.get("X-Request-ID") ?? "unknown";
      try {
        const parsed = (await resp.json()) as { error?: { message?: string; code?: string; request_id?: string } };
        if (parsed.error?.message) message = parsed.error.message;
        if (parsed.error?.code) code = parsed.error.code;
        if (parsed.error?.request_id) requestId = parsed.error.request_id;
      } catch {
        // Non-JSON error body
      }
      throw new ApiError(message, resp.status, code, requestId);
    }

    const blob = await resp.blob();
    const disp = resp.headers.get("Content-Disposition") ?? "";
    const match = disp.match(/filename="?([^";]+)"?/i);
    const filename = match?.[1] ?? `agentflow-report.${format}`;

    const blobUrl = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(blobUrl), 2000);
    return filename;
  },

  listApprovals: (params?: { status?: string; limit?: number; offset?: number }) => {
    const q = new URLSearchParams();
    if (params?.status) q.set("status", params.status);
    if (params?.limit) q.set("limit", String(params.limit));
    if (params?.offset) q.set("offset", String(params.offset));
    const qs = q.toString();
    return apiFetch<PaginatedResponse<ApprovalRequest>>(`/approvals${qs ? `?${qs}` : ""}`);
  },
  decideApproval: (
    id: string,
    payload: {
      decision: "approve" | "reject";
      note?: string;
      edited_payload?: Record<string, unknown>;
    }
  ) =>
    apiFetch<ApprovalRequest>(`/approvals/${id}/decision`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getAnalyticsOverview: () => apiFetch<AnalyticsOverview>("/analytics/overview"),
  getAnalyticsUsage: (days = 30) => apiFetch<AnalyticsUsage>(`/analytics/usage?days=${days}`),

  // Integrations Hub & Google OAuth
  listIntegrationCatalog: () => apiFetch<{ items: IntegrationCatalogItem[] }>("/integrations/catalog"),
  listIntegrations: () => apiFetch<{ items: IntegrationConnection[] }>("/integrations"),
  connectIntegration: (payload: {
    provider: string;
    account_label?: string;
    credentials: Record<string, unknown>;
    metadata_json?: Record<string, unknown>;
  }) => apiFetch<IntegrationConnection>("/integrations/connect", { method: "POST", body: JSON.stringify(payload) }),
  startGoogleOAuth: () => apiFetch<{ authorization_url: string }>("/integrations/google/oauth/start"),
  testIntegration: (id: string) =>
    apiFetch<{ connected: boolean; status: string; detail: string }>(`/integrations/${id}/test`, {
      method: "POST",
    }),
  disconnectIntegration: (id: string) => apiFetch<void>(`/integrations/${id}`, { method: "DELETE" }),

  // Triggers (Webhook, Schedule, Google Form)
  listTriggers: (workflowId?: string) =>
    apiFetch<{ items: WorkflowTrigger[] }>(
      `/triggers${workflowId ? `?workflow_id=${encodeURIComponent(workflowId)}` : ""}`
    ),
  createTrigger: (payload: {
    workflow_id: string;
    trigger_type: "webhook" | "schedule" | "google_form" | "manual";
    name: string;
    is_active?: boolean;
    cron_expression?: string | null;
    webhook_secret?: string | null;
    config_json?: Record<string, unknown>;
  }) => apiFetch<WorkflowTrigger>("/triggers", { method: "POST", body: JSON.stringify(payload) }),
  updateTrigger: (id: string, payload: Record<string, unknown>) =>
    apiFetch<WorkflowTrigger>(`/triggers/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteTrigger: (id: string) => apiFetch<void>(`/triggers/${id}`, { method: "DELETE" }),

  // Verified Workflow Templates
  listTemplates: (params?: { category?: string; mode?: string }) => {
    const q = new URLSearchParams();
    if (params?.category) q.set("category", params.category);
    if (params?.mode) q.set("mode", params.mode);
    const qs = q.toString();
    return apiFetch<{ items: WorkflowTemplate[] }>(`/templates${qs ? `?${qs}` : ""}`);
  },
  useTemplate: (slug: string, payload?: { name?: string; create_default_trigger?: boolean }) =>
    apiFetch<Workflow>(`/templates/${slug}/use`, {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    }),

  // Business Leads CRM & Export
  listLeads: (params?: { category?: string; lead_status?: string; search?: string }) => {
    const q = new URLSearchParams();
    if (params?.category) q.set("category", params.category);
    if (params?.lead_status) q.set("lead_status", params.lead_status);
    if (params?.search) q.set("search", params.search);
    const qs = q.toString();
    return apiFetch<PaginatedResponse<BusinessLead>>(`/leads${qs ? `?${qs}` : ""}`);
  },
  getLeadStats: () => apiFetch<LeadStats>("/leads/stats"),
  updateLeadStatus: (id: string, lead_status: BusinessLead["lead_status"]) =>
    apiFetch<BusinessLead>(`/leads/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ lead_status }),
    }),
  exportLeads: async (format: "csv" | "xlsx") => {
    const token = await getAccessToken();
    const resp = await fetch(`${getApiBaseUrl()}/leads/export?format=${format}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) throw new ApiError(`Lead export failed (${resp.status})`, resp.status, "EXPORT_ERROR", "unknown");
    const blob = await resp.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `agentflow-leads.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(url), 2000);
  },

  // Artifacts Library
  listArtifacts: (params?: { execution_id?: string; format?: string }) => {
    const q = new URLSearchParams();
    if (params?.execution_id) q.set("execution_id", params.execution_id);
    if (params?.format) q.set("format", params.format);
    const qs = q.toString();
    return apiFetch<PaginatedResponse<WorkflowArtifact>>(`/artifacts${qs ? `?${qs}` : ""}`);
  },
  deleteArtifact: (id: string) => apiFetch<void>(`/artifacts/${id}`, { method: "DELETE" }),
};
