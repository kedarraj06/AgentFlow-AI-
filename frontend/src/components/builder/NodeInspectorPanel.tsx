"use client";

import React, { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useMutation } from "@tanstack/react-query";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  MoreVertical,
  Play,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useTheme } from "@/components/providers";
import { Button, Input, Select, Textarea } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { ApiError, getApiBaseUrl } from "@/services/apiClient";
import { api } from "@/services/endpoints";
import type {
  Agent,
  IntegrationConnection,
  TestNodeResult,
  WorkflowTrigger,
} from "@/types/api";
import { CATEGORY_META, inferCategoryFromNodeType, type StudioNodeData } from "./types";

const MonacoEditor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => (
    <div className="h-44 w-full animate-pulse rounded-sm border border-border bg-elevated" />
  ),
});

type InspectorTab = "parameters" | "input" | "output" | "settings";

export function NodeInspectorPanel({
  nodeData,
  upstreamKeys,
  agents,
  connections,
  triggers,
  onChange,
  onDuplicate,
  onDelete,
  onClose,
}: {
  nodeData: StudioNodeData | null;
  upstreamKeys: string[];
  agents: Agent[];
  connections: IntegrationConnection[];
  triggers: WorkflowTrigger[];
  onChange: (patch: Partial<StudioNodeData>) => void;
  onDuplicate: (stepKey: string) => void;
  onDelete: (stepKey: string) => void;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const [tab, setTab] = useState<InspectorTab>("parameters");
  const [width, setWidth] = useState(360);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [sampleInputText, setSampleInputText] = useState(
    '{\n  "customer_name": "Priya Nair",\n  "email": "priya@acme.com",\n  "budget": 85000,\n  "product_requirement": "Enterprise automation workflow"\n}'
  );
  const [testResult, setTestResult] = useState<TestNodeResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    setTestResult(null);
    setTestError(null);
    setMenuOpen(false);
  }, [nodeData?.stepKey]);

  const testMutation = useMutation({
    mutationFn: async () => {
      if (!nodeData) throw new Error("No node selected");
      let parsedSample: Record<string, unknown> = {};
      try {
        parsedSample = JSON.parse(sampleInputText || "{}") as Record<string, unknown>;
      } catch {
        throw new Error("Sample Input JSON is not valid JSON.");
      }
      return api.testWorkflowNode({
        node_type: nodeData.nodeType,
        title: nodeData.title,
        config_json: nodeData.configJson,
        sample_input: parsedSample,
        agent_id: nodeData.agentId || null,
      });
    },
    onSuccess: (res) => {
      setTestError(null);
      setTestResult(res);
      setTab("output");
    },
    onError: (err) => {
      setTestResult(null);
      setTestError(err instanceof ApiError ? err.message : (err as Error).message);
      setTab("output");
    },
  });

  const variableChips = useMemo(() => {
    const base = [
      { label: "Trigger Email", expr: "{{trigger.output.email}}" },
      { label: "Customer Name", expr: "{{trigger.output.customer_name}}" },
      { label: "Budget", expr: "{{trigger.output.budget}}" },
      { label: "Requirement", expr: "{{trigger.output.product_requirement}}" },
    ];
    for (const uk of upstreamKeys) {
      base.push({ label: `${uk} Output`, expr: `{{${uk}.output.deliverable}}` });
      if (uk.includes("score")) {
        base.push(
          { label: "Lead Score", expr: `{{${uk}.output.lead_score}}` },
          { label: "Lead Category", expr: `{{${uk}.output.lead_category}}` }
        );
      }
    }
    return base;
  }, [upstreamKeys]);

  if (!nodeData) return null;

  const category = inferCategoryFromNodeType(nodeData.nodeType);
  const meta = CATEGORY_META[category] ?? CATEGORY_META.ai_agent;
  const cfg = nodeData.configJson || {};
  const updateCfg = (patch: Record<string, unknown>) => onChange({ configJson: { ...cfg, ...patch } });

  const apiBase = typeof window !== "undefined" ? getApiBaseUrl().replace(/\/$/, "") : "";
  const activeWebhookTrigger = triggers.find((t) => t.trigger_type !== "schedule");
  const webhookUrl = activeWebhookTrigger
    ? `${apiBase}/hooks/${activeWebhookTrigger.id}/${activeWebhookTrigger.webhook_token}`
    : null;

  const copyExpr = (expr: string) => {
    navigator.clipboard.writeText(expr);
    setCopiedKey(expr);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  return (
    <aside
      style={{ width: `${width}px` }}
      className="fixed inset-y-14 right-0 z-30 flex max-w-full flex-col border-l border-border bg-surface shadow-xl md:relative md:inset-y-auto md:z-10 md:shadow-none"
      aria-label="Node Properties Drawer"
    >
      {/* Subtle Desktop Left Resize Handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        title="Drag to resize panel"
        onMouseDown={(e) => {
          const startX = e.clientX;
          const startW = width;
          const onMove = (ev: MouseEvent) => {
            const delta = startX - ev.clientX;
            setWidth(Math.max(320, Math.min(480, startW + delta)));
          };
          const onUp = () => {
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
          };
          window.addEventListener("mousemove", onMove);
          window.addEventListener("mouseup", onUp);
        }}
        className="hidden md:block absolute left-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-primary/40 transition-colors"
      />

      {/* Drawer Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "rounded-sm px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                meta.iconBg,
                meta.iconText
              )}
            >
              {meta.label}
            </span>
          </div>
          <Input
            value={nodeData.title}
            onChange={(e) => onChange({ title: e.target.value })}
            aria-label="Node Name"
            className="mt-1.5 h-8 border-transparent bg-transparent px-1.5 text-sm font-semibold hover:border-border focus-visible:bg-elevated"
          />
        </div>

        <div className="relative flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="More node actions"
            className="rounded-sm p-1.5 text-secondary hover:bg-hover hover:text-foreground"
          >
            <MoreVertical className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close properties panel"
            className="rounded-sm p-1.5 text-secondary hover:bg-hover hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-9 z-40 w-44 rounded-md border border-border bg-surface p-1 shadow-lg">
              <button
                type="button"
                onClick={() => {
                  onDuplicate(nodeData.stepKey);
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-xs text-foreground hover:bg-hover"
              >
                <Copy className="h-3.5 w-3.5 text-secondary" /> Duplicate node
              </button>
              <button
                type="button"
                onClick={() => {
                  onDelete(nodeData.stepKey);
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-xs text-destructive hover:bg-destructive/10"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete node
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-4 border-b border-border px-2 pt-1 text-xs">
        {(
          [
            { id: "parameters", label: "Parameters" },
            { id: "input", label: "Input" },
            { id: "output", label: "Output" },
            { id: "settings", label: "Settings" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              "border-b-2 py-2 font-medium transition-colors",
              tab === t.id
                ? "border-primary text-primary"
                : "border-transparent text-secondary hover:text-foreground"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {tab === "parameters" && (
          <>
            {category === "trigger" && (
              <div className="space-y-3">
                {nodeData.nodeType === "trigger.schedule" ? (
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-secondary">
                      Cron Schedule (UTC)
                    </label>
                    <Input
                      value={String(cfg.cron_expression ?? "0 9 * * 1")}
                      onChange={(e) => updateCfg({ cron_expression: e.target.value })}
                      placeholder="0 9 * * 1"
                    />
                    <p className="text-[11px] text-muted">Format: minute hour day month weekday</p>
                  </div>
                ) : webhookUrl ? (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-secondary">Webhook Endpoint URL</label>
                    <div className="flex items-center gap-1.5">
                      <Input readOnly value={webhookUrl} className="font-mono text-xs" />
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          navigator.clipboard.writeText(webhookUrl);
                          setCopiedUrl(true);
                          window.setTimeout(() => setCopiedUrl(false), 1800);
                        }}
                      >
                        {copiedUrl ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="rounded-md border border-border bg-elevated/50 p-3 text-xs text-secondary">
                    Publish or save this workflow to generate a live webhook endpoint URL.
                  </p>
                )}
              </div>
            )}

            {category === "ai_agent" && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-secondary">Assigned AI Agent</label>
                  <Select
                    value={nodeData.agentId}
                    onChange={(e) => {
                      const chosen = agents.find((a) => a.id === e.target.value);
                      onChange({
                        agentId: e.target.value,
                        agentName: chosen?.name ?? "",
                        agentProvider: chosen?.provider,
                        agentModel: chosen?.model_name,
                        agentTools: chosen?.tools?.map((t) => t.name) ?? [],
                      });
                    }}
                  >
                    <option value="">Select AI Agent...</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.provider}/{a.model_name})
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-secondary">
                    Task Prompt / Instructions
                  </label>
                  <Textarea
                    rows={5}
                    value={nodeData.instructionsOverride}
                    onChange={(e) => onChange({ instructionsOverride: e.target.value })}
                    placeholder="What should this AI agent analyze, classify, or draft?"
                  />
                </div>
              </div>
            )}

            {category === "logic" && (
              <div className="space-y-3">
                {nodeData.nodeType === "logic.if_else" &&
                  (() => {
                    const firstCond =
                      Array.isArray(cfg.conditions) && cfg.conditions.length > 0
                        ? (cfg.conditions[0] as Record<string, unknown>)
                        : null;
                    const fieldVal = String(
                      firstCond?.field ?? cfg.left_value ?? "lead_score"
                    );
                    const opVal = String(
                      firstCond?.operator ?? cfg.operator ?? "greater_or_equal"
                    );
                    const rightVal = String(firstCond?.value ?? cfg.right_value ?? "50");
                    const setSingleCondition = (next: {
                      field?: string;
                      operator?: string;
                      value?: unknown;
                    }) =>
                      updateCfg({
                        conditions: [
                          {
                            field: next.field ?? fieldVal,
                            operator: next.operator ?? opVal,
                            value: next.value !== undefined ? next.value : rightVal,
                          },
                        ],
                      });
                    return (
                      <div className="space-y-3">
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-secondary">
                            Field or Variable
                          </label>
                          <Input
                            value={fieldVal}
                            onChange={(e) => setSingleCondition({ field: e.target.value })}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-secondary">Condition</label>
                            <Select
                              value={opVal}
                              onChange={(e) => setSingleCondition({ operator: e.target.value })}
                            >
                              <option value="equals">Equals</option>
                              <option value="not_equals">Not equals</option>
                              <option value="greater_than">Greater than</option>
                              <option value="greater_or_equal">Greater or equal</option>
                              <option value="less_than">Less than</option>
                              <option value="less_or_equal">Less or equal</option>
                              <option value="contains">Contains</option>
                              <option value="is_not_empty">Is not empty</option>
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-secondary">Value</label>
                            <Input
                              value={rightVal}
                              onChange={(e) => {
                                const raw = e.target.value;
                                const num = Number(raw);
                                setSingleCondition({
                                  value: raw !== "" && !Number.isNaN(num) ? num : raw,
                                });
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                {nodeData.nodeType === "logic.validate_data" && (
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-secondary">
                      Required Fields (comma-separated)
                    </label>
                    <Input
                      value={
                        Array.isArray(cfg.required_fields) ? cfg.required_fields.join(", ") : ""
                      }
                      onChange={(e) =>
                        updateCfg({
                          required_fields: e.target.value
                            .split(",")
                            .map((x) => x.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="email, product_requirement"
                    />
                  </div>
                )}

                {nodeData.nodeType === "logic.lead_score" && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-secondary">
                        Hot Lead (&gt;=)
                      </label>
                      <Input
                        type="number"
                        value={Number(cfg.hot_threshold ?? 80)}
                        onChange={(e) => updateCfg({ hot_threshold: Number(e.target.value || 80) })}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-secondary">
                        Warm Lead (&gt;=)
                      </label>
                      <Input
                        type="number"
                        value={Number(cfg.warm_threshold ?? 50)}
                        onChange={(e) =>
                          updateCfg({ warm_threshold: Number(e.target.value || 50) })
                        }
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {category === "code" && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-secondary">
                  {nodeData.nodeType === "code.javascript"
                    ? "JavaScript (Sandbox)"
                    : nodeData.nodeType === "code.json_transform"
                      ? "JSON Mapping"
                      : "Python Script (Sandbox)"}
                </label>
                <div className="overflow-hidden rounded-md border border-border">
                  <MonacoEditor
                    height="200px"
                    language={
                      nodeData.nodeType === "code.javascript"
                        ? "javascript"
                        : nodeData.nodeType === "code.json_transform"
                          ? "json"
                          : "python"
                    }
                    theme={theme === "dark" ? "vs-dark" : "light"}
                    value={String(cfg.code ?? "")}
                    onChange={(val) => updateCfg({ code: val ?? "" })}
                    options={{
                      minimap: { enabled: false },
                      fontSize: 12,
                      lineNumbers: "on",
                      scrollBeyondLastLine: false,
                      wordWrap: "on",
                    }}
                  />
                </div>
              </div>
            )}

            {category === "integration" && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-secondary">Connected Account</label>
                  <Select
                    value={String(cfg.connection_id ?? "")}
                    onChange={(e) => updateCfg({ connection_id: e.target.value || undefined })}
                  >
                    <option value="">Default workspace connection</option>
                    {connections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.account_label} ({c.provider})
                      </option>
                    ))}
                  </Select>
                </div>

                {nodeData.nodeType === "integration.gmail" && (
                  <>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-secondary">Operation</label>
                      <Select
                        value={String(cfg.operation ?? "send_email")}
                        onChange={(e) => updateCfg({ operation: e.target.value })}
                      >
                        <option value="send_email">Send email</option>
                        <option value="create_draft">Create draft</option>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-secondary">Recipient (To)</label>
                      <Input
                        value={String(cfg.to ?? "")}
                        onChange={(e) => updateCfg({ to: e.target.value })}
                        placeholder="{{trigger.output.email}}"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-secondary">Subject</label>
                      <Input
                        value={String(cfg.subject ?? "")}
                        onChange={(e) => updateCfg({ subject: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-secondary">Message Body</label>
                      <Textarea
                        rows={4}
                        value={String(cfg.body ?? "")}
                        onChange={(e) => updateCfg({ body: e.target.value })}
                      />
                    </div>
                  </>
                )}

                {nodeData.nodeType === "integration.google_sheets" && (
                  <>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-secondary">Operation</label>
                      <Select
                        value={String(cfg.operation ?? "append_row")}
                        onChange={(e) => updateCfg({ operation: e.target.value })}
                      >
                        <option value="append_row">Append row</option>
                        <option value="read_rows">Read rows</option>
                        <option value="update_row">Update row</option>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-secondary">Spreadsheet ID</label>
                      <Input
                        value={String(cfg.spreadsheet_id ?? "")}
                        onChange={(e) => updateCfg({ spreadsheet_id: e.target.value })}
                        placeholder="Google Sheet ID"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-secondary">Range</label>
                      <Input
                        value={String(cfg.range ?? "Leads!A:G")}
                        onChange={(e) => updateCfg({ range: e.target.value })}
                      />
                    </div>
                  </>
                )}

                {nodeData.nodeType === "integration.http_request" && (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-secondary">Method</label>
                        <Select
                          value={String(cfg.method ?? "GET")}
                          onChange={(e) => updateCfg({ method: e.target.value })}
                        >
                          <option value="GET">GET</option>
                          <option value="POST">POST</option>
                          <option value="PUT">PUT</option>
                          <option value="PATCH">PATCH</option>
                        </Select>
                      </div>
                      <div className="col-span-2 space-y-1">
                        <label className="text-xs font-medium text-secondary">URL</label>
                        <Input
                          value={String(cfg.url ?? "")}
                          onChange={(e) => updateCfg({ url: e.target.value })}
                          placeholder="https://api.example.com/..."
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {category === "approval" && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-secondary">Approval Prompt</label>
                  <Input
                    value={String(cfg.action_summary ?? "")}
                    onChange={(e) => updateCfg({ action_summary: e.target.value })}
                    placeholder="Approve follow-up email..."
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-secondary">Destination</label>
                    <Input
                      value={String(cfg.destination ?? "")}
                      onChange={(e) => updateCfg({ destination: e.target.value })}
                      placeholder="Gmail"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-secondary">Recipient</label>
                    <Input
                      value={String(cfg.recipient ?? "")}
                      onChange={(e) => updateCfg({ recipient: e.target.value })}
                      placeholder="{{score_lead.output.email}}"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Collapsible Advanced Configuration Disclosure */}
            <div className="border-t border-border pt-3">
              <button
                type="button"
                onClick={() => setShowAdvanced((s) => !s)}
                className="flex w-full items-center justify-between text-xs font-medium text-secondary hover:text-foreground"
              >
                <span>Advanced Configuration (JSON)</span>
                {showAdvanced ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
              {showAdvanced && (
                <Textarea
                  rows={6}
                  className="mt-2 font-mono text-xs"
                  value={JSON.stringify(cfg, null, 2)}
                  onChange={(e) => {
                    try {
                      onChange({ configJson: JSON.parse(e.target.value) });
                    } catch {
                      // allow partial JSON typing
                    }
                  }}
                />
              )}
            </div>
          </>
        )}

        {tab === "input" && (
          <div className="space-y-4">
            <div>
              <p className="text-xs font-medium text-foreground">Available Variables</p>
              <p className="mt-0.5 text-[11px] text-secondary">
                Click any variable to copy its mapping expression into your clipboard.
              </p>
              <div className="mt-2.5 divide-y divide-border rounded-md border border-border">
                {variableChips.map((item) => (
                  <button
                    key={item.expr}
                    type="button"
                    onClick={() => copyExpr(item.expr)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-hover"
                  >
                    <span className="font-medium text-foreground">{item.label}</span>
                    <span className="flex items-center gap-1.5 font-mono text-[11px] text-primary">
                      {copiedKey === item.expr ? (
                        <>
                          <Check className="h-3 w-3 text-success" /> Copied
                        </>
                      ) : (
                        item.expr
                      )}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-secondary">
                Sample Test Payload (for Test Node)
              </label>
              <Textarea
                rows={5}
                value={sampleInputText}
                onChange={(e) => setSampleInputText(e.target.value)}
                className="font-mono text-xs"
              />
            </div>
          </div>
        )}

        {tab === "output" && (
          <div className="space-y-3">
            {!testResult && !testError && (
              <div className="rounded-md border border-dashed border-border p-6 text-center text-xs text-secondary">
                Click <strong>Test Node</strong> below to inspect live step output without running the full workflow.
              </div>
            )}
            {testError && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                {testError}
              </div>
            )}
            {testResult && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between rounded-sm bg-success/10 px-3 py-1.5 text-xs font-medium text-success">
                  <span>Passed · {testResult.latency_ms}ms</span>
                  <span>
                    {testResult.tokens.input_tokens + testResult.tokens.output_tokens} tokens
                  </span>
                </div>
                <pre className="max-h-72 overflow-auto rounded-md border border-border bg-elevated p-3 font-mono text-xs text-foreground">
                  {JSON.stringify(testResult.output, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}

        {tab === "settings" && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-secondary">On Error</label>
                <Select
                  value={nodeData.errorPolicy || "fail"}
                  onChange={(e) =>
                    onChange({ errorPolicy: e.target.value as StudioNodeData["errorPolicy"] })
                  }
                >
                  <option value="fail">Fail Workflow</option>
                  <option value="continue">Continue Softly</option>
                  <option value="retry">Retry</option>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-secondary">Timeout (sec)</label>
                <Input
                  type="number"
                  min={1}
                  max={300}
                  value={nodeData.timeoutSeconds || 60}
                  onChange={(e) => onChange({ timeoutSeconds: Number(e.target.value || 60) })}
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 rounded-md border border-border bg-elevated/40 p-3 text-xs text-foreground">
              <input
                type="checkbox"
                checked={nodeData.requiresApproval}
                onChange={(e) => onChange({ requiresApproval: e.target.checked })}
                className="h-4 w-4 accent-primary"
              />
              <ShieldCheck className="h-4 w-4 text-warning shrink-0" />
              <span>Pause for Human Approval before this node runs</span>
            </label>

            <div className="rounded-md border border-border bg-elevated/40 p-3 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-muted">Node Type</span>
                <span className="font-mono text-foreground">{nodeData.nodeType}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Step Key</span>
                <span className="font-mono text-foreground">{nodeData.stepKey}</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Sticky Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-border bg-surface px-4 py-3">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          loading={testMutation.isPending}
          onClick={() => testMutation.mutate()}
        >
          <Play className="h-3.5 w-3.5" /> Test Node
        </Button>
        <Button type="button" size="sm" variant="primary" onClick={onClose}>
          Done
        </Button>
      </div>
    </aside>
  );
}
