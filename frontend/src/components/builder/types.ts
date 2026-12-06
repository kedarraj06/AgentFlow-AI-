import type { UniversalNodeSpec } from "@/types/api";

export interface StudioNodeData extends Record<string, unknown> {
  stepKey: string;
  title: string;
  nodeType: string;
  agentId: string;
  agentName: string;
  agentProvider?: string;
  agentModel?: string;
  agentTools?: string[];
  configJson: Record<string, unknown>;
  errorPolicy: "fail" | "continue" | "retry";
  timeoutSeconds: number;
  instructionsOverride: string;
  requiresApproval: boolean;
  outputPorts: string[];
  executionStatus?: string;
  onDuplicateNode?: (stepKey: string) => void;
  onDeleteNode?: (stepKey: string) => void;
}

export interface CategoryMeta {
  label: string;
  iconBg: string;
  iconText: string;
  accentBorder: string;
}

export const CATEGORY_META: Record<string, CategoryMeta> = {
  trigger: {
    label: "Trigger",
    iconBg: "bg-primary/15",
    iconText: "text-primary",
    accentBorder: "border-primary/40",
  },
  ai_agent: {
    label: "AI Agent",
    iconBg: "bg-accent/15",
    iconText: "text-accent",
    accentBorder: "border-accent/40",
  },
  logic: {
    label: "Logic",
    iconBg: "bg-warning/15",
    iconText: "text-warning",
    accentBorder: "border-warning/40",
  },
  code: {
    label: "Code",
    iconBg: "bg-info/15",
    iconText: "text-info",
    accentBorder: "border-info/40",
  },
  integration: {
    label: "Application",
    iconBg: "bg-success/15",
    iconText: "text-success",
    accentBorder: "border-success/40",
  },
  approval: {
    label: "Human Approval",
    iconBg: "bg-warning/20",
    iconText: "text-warning",
    accentBorder: "border-warning/50",
  },
  output: {
    label: "Output",
    iconBg: "bg-success/15",
    iconText: "text-success",
    accentBorder: "border-success/40",
  },
};

export function inferCategoryFromNodeType(nodeType: string): string {
  if (nodeType.startsWith("trigger.")) return "trigger";
  if (nodeType.startsWith("ai.")) return "ai_agent";
  if (nodeType.startsWith("logic.")) return "logic";
  if (nodeType.startsWith("code.")) return "code";
  if (nodeType.startsWith("integration.") || nodeType.startsWith("action.")) return "integration";
  if (nodeType === "hitl.approval") return "approval";
  if (nodeType.startsWith("output.")) return "output";
  return "ai_agent";
}

export function getDefaultPortsForNode(
  nodeType: string,
  catalog?: UniversalNodeSpec[]
): string[] {
  const match = catalog?.find((c) => c.node_type === nodeType);
  if (match && match.output_ports.length > 0) return match.output_ports;
  if (nodeType === "logic.if_else") return ["true", "false"];
  if (nodeType === "logic.switch") return ["branch_a", "branch_b", "default"];
  if (nodeType === "logic.lead_score") return ["Hot", "Warm", "Cold"];
  if (nodeType === "hitl.approval") return ["approved", "rejected"];
  return ["default"];
}

export function getNodeOperationSubtitle(data: StudioNodeData): string {
  const nt = data.nodeType || "";
  const cfg = data.configJson || {};
  const op = typeof cfg.operation === "string" ? cfg.operation : "";

  if (nt === "trigger.google_form") return "New form response";
  if (nt === "trigger.webhook") return "Webhook event";
  if (nt === "trigger.schedule") return cfg.cron_expression ? `Schedule (${cfg.cron_expression})` : "Cron schedule";
  if (nt === "trigger.manual") return "Manual launch";
  if (nt.startsWith("ai.")) return data.agentName ? data.agentName : "Select AI agent";
  if (nt === "logic.if_else") return "Condition";
  if (nt === "logic.switch") return "Multi-way branch";
  if (nt === "logic.validate_data") return "Validate required fields";
  if (nt === "logic.lead_score") return "Score Hot / Warm / Cold";
  if (nt === "logic.data_mapping") return "Map fields";
  if (nt === "logic.deduplicate") return "Deduplicate records";
  if (nt === "code.python") return "Python transform";
  if (nt === "code.javascript") return "JavaScript transform";
  if (nt === "code.json_transform") return "JSON transform";
  if (nt === "integration.google_sheets") return op === "read_rows" ? "Read rows" : "Append / update row";
  if (nt === "integration.gmail") return op === "send_email" ? "Send email" : "Create draft";
  if (nt === "integration.slack") return "Post Slack message";
  if (nt === "integration.telegram") return "Send Telegram message";
  if (nt === "integration.notion") return "Create Notion page";
  if (nt === "integration.github") return "GitHub action";
  if (nt === "integration.http_request") return `${String(cfg.method || "GET")} HTTP request`;
  if (nt === "hitl.approval") return "Human approval gate";
  if (nt === "output.pdf") return "Export PDF report";
  if (nt === "output.docx") return "Export Word document";
  if (nt === "output.xlsx") return "Export Excel sheet";
  if (nt === "output.json") return "Return JSON output";
  if (nt === "output.deliverable") return "Final deliverable";
  return nt.replace(/^[a-z]+\./, "").replace(/_/g, " ");
}

export function hasNodeConfigWarning(data: StudioNodeData): string | null {
  const nt = data.nodeType || "";
  const cfg = data.configJson || {};
  if (nt.startsWith("ai.") && !data.agentId) return "Assign an AI Agent";
  if (nt === "integration.http_request" && !cfg.url) return "Set target URL";
  if (nt === "integration.google_forms" && !cfg.form_id) return "Set Form ID";
  return null;
}

export function formatEdgeLabel(raw?: unknown): string | undefined {
  if (!raw) return undefined;
  const val = String(raw).trim();
  if (!val || val === "default") return undefined;
  if (val.toLowerCase() === "true") return "True";
  if (val.toLowerCase() === "false") return "False";
  if (val.toLowerCase() === "approved") return "Approved";
  if (val.toLowerCase() === "rejected") return "Rejected";
  return val;
}
