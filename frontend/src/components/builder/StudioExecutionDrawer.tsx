"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Copy,
  Eraser,
  ExternalLink,
  Play,
  RotateCcw,
  Terminal,
} from "lucide-react";
import { RichResponseRenderer } from "@/components/responses";
import {
  Button,
  Input,
  Select,
  StatusBadge,
  Textarea,
} from "@/components/ui/primitives";
import { normalizeToRichResponse } from "@/lib/richResponse";
import { cn, formatDurationMs, formatTokens, formatUsd } from "@/lib/utils";
import { api } from "@/services/endpoints";

type DrawerTab = "timeline" | "logs" | "test_input" | "output" | "errors" | "usage";

interface TestFormValues {
  customer_name: string;
  company_name: string;
  email: string;
  budget: string;
  quantity: string;
  delivery_date: string;
  product_requirement: string;
}

const SAMPLE_FORM: TestFormValues = {
  customer_name: "Priya Nair",
  company_name: "Apex Logistics",
  email: "priya@apexlogistics.com",
  budget: "85000",
  quantity: "120",
  delivery_date: "within 2 weeks",
  product_requirement: "Enterprise multi-warehouse automation & CRM follow-up workflow",
};

const EMPTY_FORM: TestFormValues = {
  customer_name: "",
  company_name: "",
  email: "",
  budget: "",
  quantity: "",
  delivery_date: "",
  product_requirement: "",
};

export function StudioExecutionDrawer({
  workflowId,
  activeExecutionId,
  open,
  onOpenChange,
  onExecutionStarted,
  externalTriggerOpenTest,
}: {
  workflowId: string;
  activeExecutionId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onExecutionStarted: (executionId: string) => void;
  externalTriggerOpenTest?: number;
}) {
  const [heightPx, setHeightPx] = useState(260);
  const [tab, setTab] = useState<DrawerTab>("test_input");
  const [inputMode, setInputMode] = useState<"form" | "json">("form");
  const [formVals, setFormVals] = useState<TestFormValues>(SAMPLE_FORM);
  const [objective, setObjective] = useState("Test run with sample trigger data");
  const [jsonOverride, setJsonOverride] = useState(JSON.stringify(SAMPLE_FORM, null, 2));
  const [logSearch, setLogSearch] = useState("");
  const [logLevel, setLogLevel] = useState("all");
  const [clearedBeforeId, setClearedBeforeId] = useState<number>(0);
  const [runError, setRunError] = useState<string | null>(null);
  const [expandedStep, setExpandedStep] = useState<string | null>(null);
  const prevSignalRef = useRef<number | undefined>(externalTriggerOpenTest);

  useEffect(() => {
    if (
      externalTriggerOpenTest !== undefined &&
      externalTriggerOpenTest !== prevSignalRef.current
    ) {
      prevSignalRef.current = externalTriggerOpenTest;
      if (!open) onOpenChange(true);
      setTab("test_input");
    }
  }, [externalTriggerOpenTest, open, onOpenChange]);

  const detailQuery = useQuery({
    queryKey: ["execution-drawer", activeExecutionId],
    queryFn: () => api.getExecution(activeExecutionId!),
    enabled: Boolean(activeExecutionId),
    refetchInterval: (q) => {
      const st = q.state.data?.status;
      return st && !["completed", "failed", "cancelled"].includes(st) ? 2000 : false;
    },
  });

  const runMutation = useMutation({
    mutationFn: async () => {
      let initial_input: Record<string, unknown>;
      if (inputMode === "json") {
        try {
          initial_input = JSON.parse(jsonOverride || "{}") as Record<string, unknown>;
        } catch {
          throw new Error("Advanced JSON input is not valid JSON.");
        }
      } else {
        initial_input = {
          customer_name: formVals.customer_name,
          company_name: formVals.company_name,
          email: formVals.email,
          budget: formVals.budget ? Number(formVals.budget) : 0,
          quantity: formVals.quantity ? Number(formVals.quantity) : 0,
          delivery_date: formVals.delivery_date,
          product_requirement: formVals.product_requirement,
          source: "studio_test_form",
        };
      }
      return api.createExecution({
        workflow_id: workflowId,
        objective: objective.trim() || "Workflow test execution",
        initial_input,
      });
    },
    onSuccess: (ex) => {
      setRunError(null);
      onOpenChange(true);
      setTab("timeline");
      onExecutionStarted(ex.id);
    },
    onError: (err) => setRunError((err as Error).message),
  });

  const detail = detailQuery.data;

  const filteredLogs = useMemo(() => {
    const raw = (detail?.logs ?? []).filter((l) => l.id > clearedBeforeId);
    const q = logSearch.trim().toLowerCase();
    return raw.filter((l) => {
      if (logLevel !== "all" && l.level.toLowerCase() !== logLevel) return false;
      if (!q) return true;
      return (
        l.message.toLowerCase().includes(q) ||
        l.event_type.toLowerCase().includes(q) ||
        (l.actor_id ?? "").toLowerCase().includes(q)
      );
    });
  }, [detail?.logs, clearedBeforeId, logLevel, logSearch]);

  const errorItems = useMemo(() => {
    const stepErrs = (detail?.agent_outputs ?? [])
      .filter((o) => o.status === "failed" || o.error_message)
      .map((o) => ({
        title: o.title,
        message: o.error_message || "Step failed",
      }));
    const logErrs = (detail?.logs ?? [])
      .filter((l) => l.level.toLowerCase() === "error")
      .map((l) => ({
        title: l.event_type,
        message: l.message,
      }));
    return [...stepErrs, ...logErrs];
  }, [detail]);

  const canonicalOutput = useMemo(() => {
    if (!detail) return null;
    if (detail.rich_report) return detail.rich_report;
    if (detail.final_output) {
      return normalizeToRichResponse(detail.final_output, {
        fallbackTitle: detail.workflow_name ?? "Execution Result",
        objective: detail.objective,
      });
    }
    return null;
  }, [detail]);

  return (
    <section
      className="relative shrink-0 border-t border-border bg-surface"
      aria-label="Execution logs and testing"
    >
      {open && (
        <div
          role="separator"
          aria-orientation="horizontal"
          title="Drag to resize execution panel"
          onMouseDown={(e) => {
            const startY = e.clientY;
            const startH = heightPx;
            const onMove = (ev: MouseEvent) => {
              const delta = startY - ev.clientY;
              setHeightPx(Math.max(180, Math.min(520, startH + delta)));
            };
            const onUp = () => {
              window.removeEventListener("mousemove", onMove);
              window.removeEventListener("mouseup", onUp);
            };
            window.addEventListener("mousemove", onMove);
            window.addEventListener("mouseup", onUp);
          }}
          className="h-1 w-full cursor-row-resize hover:bg-primary/40 transition-colors"
        />
      )}

      {/* Compact 36px Collapsed/Header Bar */}
      <div className="flex h-9 items-center justify-between px-3 sm:px-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onOpenChange(!open)}
            className="flex items-center gap-1.5 text-xs font-semibold text-foreground hover:text-primary"
          >
            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
            <Terminal className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />
            <span>Execution logs</span>
          </button>

          {detail ? (
            <div className="flex items-center gap-2">
              <StatusBadge status={detail.status} />
              <span className="hidden sm:inline text-[11px] text-secondary tabular-nums">
                {detail.agent_outputs?.filter((o) => o.status === "completed").length ?? 0}/
                {detail.agent_outputs?.length ?? detail.step_count} steps
              </span>
            </div>
          ) : (
            <span className="hidden sm:inline text-xs text-muted">No active execution</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {detail && (
            <Link
              href={`/executions/${detail.id}`}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <span className="hidden sm:inline">Full Monitor</span>
              <ExternalLink className="h-3 w-3" />
            </Link>
          )}
          <button
            type="button"
            onClick={() => {
              onOpenChange(true);
              setTab("test_input");
            }}
            className="inline-flex items-center gap-1 rounded-sm border border-border bg-elevated px-2.5 py-1 text-xs font-medium text-foreground hover:bg-hover"
          >
            <Activity className="h-3 w-3 text-primary" />
            <span>Test form</span>
          </button>
        </div>
      </div>

      {open && (
        <div
          style={{ height: `${heightPx}px` }}
          className="flex flex-col border-t border-border bg-background/60"
        >
          {/* Drawer Tabs */}
          <div className="flex items-center justify-between gap-2 border-b border-border bg-surface px-3 overflow-x-auto">
            <div className="flex items-center gap-1 text-xs">
              {(
                [
                  { id: "test_input", label: "Test Input" },
                  { id: "timeline", label: "Execution Timeline" },
                  { id: "logs", label: `Logs (${filteredLogs.length})` },
                  { id: "output", label: "Output" },
                  { id: "errors", label: `Errors (${errorItems.length})` },
                  { id: "usage", label: "AI Usage" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cn(
                    "whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium transition-colors",
                    tab === item.id
                      ? "border-primary text-primary"
                      : "border-transparent text-secondary hover:text-foreground"
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Drawer Content */}
          <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
            {tab === "test_input" && (
              <div className="mx-auto max-w-4xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 rounded-sm border border-border bg-surface p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setInputMode("form")}
                      className={cn(
                        "rounded-xs px-2.5 py-1 font-medium",
                        inputMode === "form"
                          ? "bg-primary/15 text-primary"
                          : "text-secondary hover:text-foreground"
                      )}
                    >
                      Friendly Form
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setJsonOverride(
                          JSON.stringify(
                            {
                              customer_name: formVals.customer_name,
                              company_name: formVals.company_name,
                              email: formVals.email,
                              budget: Number(formVals.budget || 0),
                              quantity: Number(formVals.quantity || 0),
                              delivery_date: formVals.delivery_date,
                              product_requirement: formVals.product_requirement,
                            },
                            null,
                            2
                          )
                        );
                        setInputMode("json");
                      }}
                      className={cn(
                        "rounded-xs px-2.5 py-1 font-medium",
                        inputMode === "json"
                          ? "bg-primary/15 text-primary"
                          : "text-secondary hover:text-foreground"
                      )}
                    >
                      Advanced JSON
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setFormVals(SAMPLE_FORM);
                        setJsonOverride(JSON.stringify(SAMPLE_FORM, null, 2));
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Load sample
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setFormVals(EMPTY_FORM);
                        setJsonOverride("{}");
                      }}
                    >
                      <Eraser className="h-3.5 w-3.5" /> Clear
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      loading={runMutation.isPending}
                      onClick={() => runMutation.mutate()}
                    >
                      <Play className="h-3.5 w-3.5" /> Run Test
                    </Button>
                  </div>
                </div>

                {runError && (
                  <div className="rounded-sm border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    {runError}
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-secondary">Run Objective</label>
                  <Input
                    value={objective}
                    onChange={(e) => setObjective(e.target.value)}
                    placeholder="What is this test run evaluating?"
                    className="h-8 text-xs"
                  />
                </div>

                {inputMode === "form" ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-secondary">Customer Name</label>
                      <Input
                        value={formVals.customer_name}
                        onChange={(e) =>
                          setFormVals((p) => ({ ...p, customer_name: e.target.value }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-secondary">Company Name</label>
                      <Input
                        value={formVals.company_name}
                        onChange={(e) =>
                          setFormVals((p) => ({ ...p, company_name: e.target.value }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-secondary">Email</label>
                      <Input
                        type="email"
                        value={formVals.email}
                        onChange={(e) => setFormVals((p) => ({ ...p, email: e.target.value }))}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-secondary">Budget (USD)</label>
                      <Input
                        type="number"
                        value={formVals.budget}
                        onChange={(e) => setFormVals((p) => ({ ...p, budget: e.target.value }))}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-secondary">Quantity</label>
                      <Input
                        type="number"
                        value={formVals.quantity}
                        onChange={(e) => setFormVals((p) => ({ ...p, quantity: e.target.value }))}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-secondary">Delivery Date / Timeline</label>
                      <Input
                        value={formVals.delivery_date}
                        onChange={(e) =>
                          setFormVals((p) => ({ ...p, delivery_date: e.target.value }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2 lg:col-span-3">
                      <label className="text-[11px] font-medium text-secondary">
                        Requirement / Message
                      </label>
                      <Input
                        value={formVals.product_requirement}
                        onChange={(e) =>
                          setFormVals((p) => ({ ...p, product_requirement: e.target.value }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                ) : (
                  <Textarea
                    rows={7}
                    value={jsonOverride}
                    onChange={(e) => setJsonOverride(e.target.value)}
                    className="font-mono text-xs"
                    aria-label="Trigger payload JSON"
                  />
                )}
              </div>
            )}

            {tab === "timeline" && (
              <div className="space-y-2">
                {detail?.agent_outputs?.length ? (
                  detail.agent_outputs.map((out) => (
                    <div
                      key={out.id}
                      className="rounded-md border border-border bg-surface px-3 py-2 text-xs"
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() =>
                          setExpandedStep((prev) => (prev === out.id ? null : out.id))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            setExpandedStep((prev) => (prev === out.id ? null : out.id));
                          }
                        }}
                        className="flex cursor-pointer items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="truncate font-semibold text-foreground">{out.title}</span>
                          <span className="text-[11px] text-muted">{out.agent_name_snapshot}</span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          {out.attempt_count > 1 && (
                            <span className="text-[11px] text-warning">
                              {out.attempt_count} attempts
                            </span>
                          )}
                          {out.duration_ms != null && (
                            <span className="font-mono text-[11px] text-secondary tabular-nums">
                              {formatDurationMs(out.duration_ms)}
                            </span>
                          )}
                          <StatusBadge status={out.status} />
                        </div>
                      </div>
                      {expandedStep === out.id && (
                        <pre className="mt-2 max-h-40 overflow-auto rounded-sm bg-elevated p-2 font-mono text-[11px] text-foreground">
                          {JSON.stringify(out.output_payload ?? {}, null, 2)}
                        </pre>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="py-8 text-center text-xs text-muted">
                    Run a test execution to inspect per-node execution steps and timing.
                  </p>
                )}
              </div>
            )}

            {tab === "logs" && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Input
                      value={logSearch}
                      onChange={(e) => setLogSearch(e.target.value)}
                      placeholder="Filter logs..."
                      className="h-7 w-48 text-xs"
                    />
                    <Select
                      value={logLevel}
                      onChange={(e) => setLogLevel(e.target.value)}
                      className="h-7 w-28 text-xs"
                    >
                      <option value="all">All levels</option>
                      <option value="info">Info</option>
                      <option value="warning">Warning</option>
                      <option value="error">Error</option>
                    </Select>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        navigator.clipboard.writeText(
                          filteredLogs.map((l) => `[${l.event_type}] ${l.message}`).join("\n")
                        )
                      }
                    >
                      <Copy className="h-3 w-3" /> Copy
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        const maxId = (detail?.logs ?? []).reduce(
                          (m, item) => Math.max(m, item.id),
                          0
                        );
                        setClearedBeforeId(maxId);
                      }}
                    >
                      Clear
                    </Button>
                  </div>
                </div>

                <div className="rounded-md border border-border bg-surface p-2.5 font-mono text-[11px] space-y-1">
                  {filteredLogs.length > 0 ? (
                    filteredLogs.map((l) => (
                      <div key={l.id} className="leading-relaxed text-secondary">
                        <span className="text-primary">[{l.event_type}]</span> {l.message}
                      </div>
                    ))
                  ) : (
                    <span className="text-muted">No matching execution logs.</span>
                  )}
                </div>
              </div>
            )}

            {tab === "output" && (
              <div>
                {canonicalOutput ? (
                  <div className="rounded-md border border-border bg-surface p-4">
                    <RichResponseRenderer
                      content={canonicalOutput}
                      executionId={detail?.id}
                      canServerExport={detail?.status === "completed"}
                      compact
                    />
                  </div>
                ) : (
                  <p className="py-8 text-center text-xs text-muted">
                    Final workflow output will appear here once an execution completes.
                  </p>
                )}
              </div>
            )}

            {tab === "errors" && (
              <div className="space-y-2">
                {errorItems.length > 0 ? (
                  errorItems.map((e, i) => (
                    <div
                      key={i}
                      className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
                    >
                      <div className="font-semibold">{e.title}</div>
                      <p className="mt-0.5">{e.message}</p>
                    </div>
                  ))
                ) : (
                  <p className="py-8 text-center text-xs text-muted">No execution errors recorded.</p>
                )}
              </div>
            )}

            {tab === "usage" && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-md border border-border bg-surface p-3">
                  <div className="text-[11px] text-muted">Executed Steps</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                    {detail?.step_count ?? 0}
                  </div>
                </div>
                <div className="rounded-md border border-border bg-surface p-3">
                  <div className="text-[11px] text-muted">Total Tokens</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                    {detail
                      ? formatTokens(detail.total_input_tokens + detail.total_output_tokens)
                      : "0"}
                  </div>
                </div>
                <div className="rounded-md border border-border bg-surface p-3">
                  <div className="text-[11px] text-muted">Estimated AI Cost</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                    {detail ? formatUsd(detail.total_estimated_cost_usd) : "$0.0000"}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
