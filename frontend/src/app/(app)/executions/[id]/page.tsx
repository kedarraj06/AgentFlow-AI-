"use client";

import React, { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Bot,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  GitBranch,
  Globe2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  StopCircle,
  Terminal,
  Wrench,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  MarkdownRenderer,
  RichResponseRenderer,
  SourcesList,
} from "@/components/responses";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Select,
  Skeleton,
  StatusBadge,
} from "@/components/ui/primitives";
import { useExecutionStream } from "@/hooks/useExecutionStream";
import { normalizeToRichResponse } from "@/lib/richResponse";
import { formatDurationMs, formatRelativeDate, formatTokens, formatUsd } from "@/lib/utils";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";
import type { AgentOutput, ExecutionLog } from "@/types/api";

const ExecutionDagGraph = dynamic(
  () => import("@/components/responses/WorkflowDiagram").then((m) => m.ExecutionDagGraph),
  {
    ssr: false,
    loading: () => <Skeleton className="h-[440px] w-full" />,
  }
);

type ExecutionTab = "result" | "graph" | "activity" | "sources" | "logs";

function formatTimestamp(ts: string | null | undefined): string {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return ts;
  }
}

function AgentActivityCard({
  output,
  defaultExpanded,
}: {
  output: AgentOutput;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(Boolean(defaultExpanded));
  const [showRawJson, setShowRawJson] = useState(false);

  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((p) => !p)}
        aria-expanded={expanded}
        className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-hover/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <div className="flex min-w-0 items-center gap-3">
          {expanded ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-secondary" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-secondary" aria-hidden="true" />
          )}
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-primary/15 text-primary">
            <Bot className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">{output.title}</p>
            <p className="font-mono text-xs text-secondary">
              {output.agent_name_snapshot} ({output.agent_role_snapshot}) · attempts=
              {output.attempt_count}
              {output.tool_calls_json.length > 0
                ? ` · ${output.tool_calls_json.length} tool call${
                    output.tool_calls_json.length === 1 ? "" : "s"
                  }`
                : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="inline-flex items-center gap-1 font-mono text-xs text-secondary tabular-nums">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {formatDurationMs(output.duration_ms)}
          </span>
          <StatusBadge status={output.status} />
        </div>
      </button>

      {expanded && (
        <div className="space-y-4 border-t border-border px-5 py-4">
          {output.error_message && (
            <div className="rounded-sm border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
              {output.error_message}
            </div>
          )}

          {output.output_payload ? (
            <RichResponseRenderer
              content={output.output_payload}
              fallbackTitle={`${output.agent_name_snapshot} Output`}
              compact
            />
          ) : (
            <p className="text-xs text-secondary">No agent output recorded yet.</p>
          )}

          {output.tool_calls_json.length > 0 && (
            <div className="rounded-sm border border-border bg-elevated p-3">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-secondary">
                <Wrench className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Tool Invocations ({output.tool_calls_json.length})
              </p>
              <div className="space-y-2">
                {output.tool_calls_json.map((tc, i) => (
                  <div
                    key={i}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border bg-surface px-3 py-2 text-xs"
                  >
                    <span className="font-mono font-medium text-foreground">
                      {String(tc.tool_key ?? "tool")}
                    </span>
                    <span className="text-secondary truncate max-w-md">
                      {tc.status === "failed"
                        ? `Failed: ${String(tc.error ?? "error")}`
                        : JSON.stringify(tc.arguments ?? {})}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <button
              type="button"
              onClick={() => setShowRawJson((p) => !p)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-secondary hover:text-foreground"
            >
              {showRawJson ? (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Developer View (Input &amp; Raw Output JSON)</span>
            </button>

            {showRawJson && (
              <div className="mt-2 grid gap-3 lg:grid-cols-2">
                <div>
                  <p className="mb-1 text-[11px] font-medium uppercase text-secondary">
                    Step Input Payload
                  </p>
                  <pre className="max-h-56 overflow-auto rounded-sm border border-border bg-elevated p-3 font-mono text-xs text-secondary">
                    {JSON.stringify(output.input_payload ?? {}, null, 2)}
                  </pre>
                </div>
                <div>
                  <p className="mb-1 text-[11px] font-medium uppercase text-secondary">
                    Raw Step Output &amp; Tool JSON
                  </p>
                  <pre className="max-h-56 overflow-auto rounded-sm border border-border bg-elevated p-3 font-mono text-xs text-foreground">
                    {JSON.stringify(
                      { output: output.output_payload, tool_calls: output.tool_calls_json },
                      null,
                      2
                    )}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

export default function ExecutionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [streamLogs, setStreamLogs] = useState<ExecutionLog[]>([]);
  const [logLevelFilter, setLogLevelFilter] = useState("all");
  const [decisionNote, setDecisionNote] = useState("");
  const [showApprovalRaw, setShowApprovalRaw] = useState(false);
  const [activeTab, setActiveTab] = useState<ExecutionTab>("result");
  const [tabInitialized, setTabInitialized] = useState(false);
  const [wasActiveOnLoad, setWasActiveOnLoad] = useState(false);
  const [selectedStepKey, setSelectedStepKey] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ["executions", id],
    queryFn: () => api.getExecution(id),
    enabled: Boolean(id),
    refetchInterval: (query) => {
      const st = query.state.data?.status;
      return st && ["completed", "failed", "cancelled"].includes(st) ? false : 4000;
    },
  });

  useEffect(() => {
    const st = detailQuery.data?.status;
    if (!st) return;
    if (!tabInitialized) {
      setTabInitialized(true);
      if (st === "completed") {
        setActiveTab("result");
      } else if (st === "failed" || st === "cancelled") {
        setActiveTab("activity");
      } else {
        setWasActiveOnLoad(true);
        setActiveTab("graph");
      }
      return;
    }
    if (wasActiveOnLoad && st === "completed") {
      setWasActiveOnLoad(false);
      setActiveTab("result");
    }
  }, [detailQuery.data?.status, tabInitialized, wasActiveOnLoad]);

  const approvalsQuery = useQuery({
    queryKey: ["approvals", "list", { status: "pending" }],
    queryFn: () => api.listApprovals({ status: "pending", limit: 50 }),
    enabled: detailQuery.data?.status === "waiting_for_approval",
  });

  const isActive = Boolean(
    detailQuery.data &&
      !["completed", "failed", "cancelled"].includes(detailQuery.data.status)
  );

  const maxInitialSeq = useMemo(() => {
    const logs = detailQuery.data?.logs ?? [];
    return logs.reduce((acc, l) => Math.max(acc, l.sequence_no), 0);
  }, [detailQuery.data?.logs]);

  const { connected } = useExecutionStream({
    executionId: id,
    enabled: isActive,
    initialSequence: maxInitialSeq,
    onEvent: (log) => {
      setStreamLogs((prev) =>
        prev.some((p) => p.sequence_no === log.sequence_no) ? prev : [...prev, log]
      );
      queryClient.invalidateQueries({ queryKey: ["executions", id] });
    },
    onStreamEnd: () => {
      queryClient.invalidateQueries({ queryKey: ["executions", id] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => api.cancelExecution(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["executions", id] }),
  });

  const retryMutation = useMutation({
    mutationFn: () => api.retryExecution(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["executions", id] }),
  });

  const decisionMutation = useMutation({
    mutationFn: (vars: { approvalId: string; decision: "approve" | "reject" }) =>
      api.decideApproval(vars.approvalId, {
        decision: vars.decision,
        note: decisionNote || undefined,
      }),
    onSuccess: () => {
      setDecisionNote("");
      queryClient.invalidateQueries({ queryKey: ["executions", id] });
      queryClient.invalidateQueries({ queryKey: ["approvals"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
    },
  });

  if (detailQuery.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }
  if (detailQuery.isError) {
    return (
      <ErrorState
        message={(detailQuery.error as ApiError).message}
        requestId={(detailQuery.error as ApiError).requestId}
        onRetry={() => detailQuery.refetch()}
      />
    );
  }

  const ex = detailQuery.data;
  const allLogs = [...ex.logs];
  for (const sl of streamLogs) {
    if (!allLogs.some((l) => l.sequence_no === sl.sequence_no)) {
      allLogs.push(sl);
    }
  }
  allLogs.sort((a, b) => a.sequence_no - b.sequence_no);
  const filteredLogs =
    logLevelFilter === "all" ? allLogs : allLogs.filter((l) => l.level === logLevelFilter);

  const pendingApproval = (approvalsQuery.data?.items ?? []).find(
    (a) => a.execution_id === ex.id && a.status === "pending"
  );

  const canonicalReport =
    ex.rich_report ??
    normalizeToRichResponse(ex.final_output, {
      fallbackTitle: ex.workflow_name ?? "Workflow Execution Report",
      objective: ex.objective,
    });

  const completedSteps = ex.agent_outputs.filter((o) => o.status === "completed").length;
  const totalSteps = ex.agent_outputs.length || ex.step_count;
  const totalDurMs =
    ex.started_at && ex.completed_at
      ? new Date(ex.completed_at).getTime() - new Date(ex.started_at).getTime()
      : null;

  const selectedGraphStep =
    ex.agent_outputs.find((o) => o.step_key === selectedStepKey) ?? ex.agent_outputs[0] ?? null;

  const approvalArgs = (pendingApproval?.proposed_payload?.arguments ??
    pendingApproval?.proposed_payload) as Record<string, unknown> | undefined;

  const tabs: Array<{
    key: ExecutionTab;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
    badge?: string | number;
  }> = [
    { key: "result", label: "Final Result", Icon: FileText },
    { key: "graph", label: "Workflow Visualization", Icon: GitBranch, badge: totalSteps },
    { key: "activity", label: "Agent Activity", Icon: Activity, badge: ex.agent_outputs.length },
    {
      key: "sources",
      label: "Sources",
      Icon: Globe2,
      badge: canonicalReport?.sources.length ?? 0,
    },
    { key: "logs", label: "Technical Logs", Icon: Terminal, badge: allLogs.length },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={ex.workflow_name || "Execution Monitor"}
        description={ex.objective}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={ex.status} />
            {connected && (
              <span className="inline-flex items-center gap-1 rounded-sm border border-success/30 bg-success/10 px-2 py-0.5 font-mono text-[11px] text-success">
                SSE Live
              </span>
            )}
            {["queued", "running", "waiting_for_approval"].includes(ex.status) && (
              <Button
                variant="danger"
                size="sm"
                loading={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate()}
              >
                <StopCircle className="h-4 w-4" aria-hidden="true" />
                Cancel
              </Button>
            )}
            {["failed", "cancelled"].includes(ex.status) && (
              <Button
                variant="secondary"
                size="sm"
                loading={retryMutation.isPending}
                onClick={() => retryMutation.mutate()}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Retry
              </Button>
            )}
          </div>
        }
      />

      {/* Top-Level Execution Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="p-4">
          <p className="text-xs text-secondary">Steps &amp; Tools</p>
          <p className="mt-1 text-base font-semibold tabular-nums text-foreground">
            {completedSteps} / {totalSteps} steps · {ex.tool_call_count} tools
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-secondary">Duration</p>
          <p className="mt-1 text-base font-semibold tabular-nums text-foreground">
            {formatDurationMs(totalDurMs)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-secondary">Timestamps</p>
          <p className="mt-1 text-xs text-foreground tabular-nums">
            Start: {formatTimestamp(ex.started_at)}
          </p>
          <p className="text-xs text-secondary tabular-nums">
            End: {formatTimestamp(ex.completed_at)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-secondary">Token Usage</p>
          <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground">
            {formatTokens(ex.total_input_tokens)} in / {formatTokens(ex.total_output_tokens)} out
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-secondary">Estimated API Cost</p>
          <p className="mt-1 font-mono text-base font-semibold tabular-nums text-foreground">
            {formatUsd(ex.total_estimated_cost_usd)}
          </p>
        </Card>
      </div>

      {/* Live Progress Banner for Running / Queued Executions */}
      {["queued", "running", "retrying"].includes(ex.status) && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-info/30 bg-info/10 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <Loader2 className="h-4 w-4 animate-spin text-info shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-foreground">
                Workflow is actively executing ({completedSteps} of {totalSteps || "?"} steps finished)
              </p>
              <p className="text-xs text-secondary">
                Inspect the live dependency graph or agent activity as steps complete. Final Report unlocks automatically when finished.
              </p>
            </div>
          </div>
        </Card>
      )}

      {/* Inline HITL Approval Banner */}
      {pendingApproval && (
        <Card className="space-y-4 border-warning/40 bg-warning/10 p-5">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Human Approval Required: {pendingApproval.action_summary}
              </h2>
              <p className="mt-1 text-sm text-secondary">{pendingApproval.consequences_summary}</p>
            </div>
          </div>

          {approvalArgs && (
            <div className="rounded-md border border-border bg-surface p-4 space-y-2">
              {typeof approvalArgs.report_title === "string" && (
                <p className="text-sm font-semibold text-foreground">{approvalArgs.report_title}</p>
              )}
              {typeof approvalArgs.target_url === "string" && (
                <p className="font-mono text-xs text-primary break-all">
                  Destination: {approvalArgs.target_url}
                </p>
              )}
              {typeof approvalArgs.summary === "string" && (
                <MarkdownRenderer content={approvalArgs.summary} className="text-sm" />
              )}
              <button
                type="button"
                onClick={() => setShowApprovalRaw((p) => !p)}
                className="text-xs font-medium text-secondary hover:text-foreground"
              >
                {showApprovalRaw ? "Hide raw JSON payload" : "Show raw JSON payload"}
              </button>
              {showApprovalRaw && (
                <pre className="mt-2 overflow-x-auto rounded-sm border border-border bg-elevated p-3 font-mono text-xs text-foreground">
                  {JSON.stringify(pendingApproval.proposed_payload, null, 2)}
                </pre>
              )}
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Input
              placeholder="Optional decision note..."
              value={decisionNote}
              onChange={(e) => setDecisionNote(e.target.value)}
            />
            <div className="flex gap-2 shrink-0">
              <Button
                variant="danger"
                size="sm"
                loading={decisionMutation.isPending}
                onClick={() =>
                  decisionMutation.mutate({ approvalId: pendingApproval.id, decision: "reject" })
                }
              >
                Reject
              </Button>
              <Button
                size="sm"
                loading={decisionMutation.isPending}
                onClick={() =>
                  decisionMutation.mutate({ approvalId: pendingApproval.id, decision: "approve" })
                }
              >
                Approve &amp; Resume
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Actionable Error Banner */}
      {ex.error_message && (
        <Card className="border-destructive/40 bg-destructive/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono text-xs font-semibold text-destructive">
                {ex.error_code || "EXECUTION_ERROR"}
              </p>
              <p className="mt-1 text-sm text-foreground">{ex.error_message}</p>
            </div>
            {["failed", "cancelled"].includes(ex.status) && (
              <Button
                variant="secondary"
                size="sm"
                loading={retryMutation.isPending}
                onClick={() => retryMutation.mutate()}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Retry Execution
              </Button>
            )}
          </div>
        </Card>
      )}

      {/* Tabbed Workspace Navigation */}
      <div
        role="tablist"
        aria-label="Execution views"
        className="flex flex-wrap gap-1.5 border-b border-border pb-2"
      >
        {tabs.map(({ key, label, Icon, badge }) => {
          const active = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(key)}
              className={`inline-flex items-center gap-2 rounded-sm px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                active
                  ? "bg-primary text-primary-foreground"
                  : "bg-surface text-secondary hover:bg-hover hover:text-foreground border border-border"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{label}</span>
              {badge !== undefined && (
                <span
                  className={`rounded-sm px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                    active ? "bg-black/20 text-white" : "bg-elevated text-secondary"
                  }`}
                >
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Final Result (Primary Deliverable Experience) */}
      {activeTab === "result" && (
        <Card className="p-6">
          {canonicalReport ? (
            <RichResponseRenderer
              content={canonicalReport}
              executionId={ex.id}
              canServerExport={ex.status === "completed"}
            />
          ) : (
            <EmptyState
              title="Final deliverable not ready yet"
              description={
                isActive
                  ? "This workflow is still running. Switch to Workflow Visualization or Agent Activity to follow progress live."
                  : "No final output was produced for this execution."
              }
            />
          )}
        </Card>
      )}

      {/* Tab 2: Workflow Visualization */}
      {activeTab === "graph" && (
        <div className="space-y-4">
          <ExecutionDagGraph
            steps={ex.agent_outputs}
            selectedStepKey={selectedGraphStep?.step_key ?? null}
            onSelectStep={(k) => setSelectedStepKey(k)}
          />
          {selectedGraphStep && (
            <Card className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-secondary">
                    Selected Node Details
                  </p>
                  <h3 className="text-base font-semibold text-foreground">
                    {selectedGraphStep.title}
                  </h3>
                  <p className="font-mono text-xs text-secondary">
                    {selectedGraphStep.agent_name_snapshot} ({selectedGraphStep.agent_role_snapshot}
                    ) · {formatDurationMs(selectedGraphStep.duration_ms)}
                  </p>
                </div>
                <StatusBadge status={selectedGraphStep.status} />
              </div>
              {selectedGraphStep.output_payload ? (
                <RichResponseRenderer
                  content={selectedGraphStep.output_payload}
                  fallbackTitle={selectedGraphStep.title}
                  compact
                />
              ) : (
                <p className="text-sm text-secondary">
                  Step is currently {selectedGraphStep.status}.
                </p>
              )}
            </Card>
          )}
        </div>
      )}

      {/* Tab 3: Agent Activity */}
      {activeTab === "activity" && (
        <div className="space-y-3">
          {ex.agent_outputs.length === 0 ? (
            <EmptyState
              title="Waiting for steps to initialize"
              description="Individual agent execution cards will appear here once the worker claims the run."
            />
          ) : (
            ex.agent_outputs.map((out, idx) => (
              <AgentActivityCard
                key={out.id}
                output={out}
                defaultExpanded={idx === ex.agent_outputs.length - 1 || out.status === "failed"}
              />
            ))
          )}
        </div>
      )}

      {/* Tab 4: Sources */}
      {activeTab === "sources" && (
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Retrieved &amp; Cited Sources
              </h2>
              <p className="text-xs text-secondary">
                Sources marked &ldquo;Verified Retrieval&rdquo; were directly fetched via controlled search/URL tools during this execution.
              </p>
            </div>
          </div>

          {canonicalReport && canonicalReport.sources.length > 0 ? (
            <SourcesList sources={canonicalReport.sources} />
          ) : (
            <EmptyState
              title="No external sources recorded"
              description="This execution did not record web search or URL fetch references."
            />
          )}
        </Card>
      )}

      {/* Tab 5: Technical Logs */}
      {activeTab === "logs" && (
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-primary" aria-hidden="true" />
              <h2 className="text-base font-semibold text-foreground">
                Execution Event Stream ({filteredLogs.length})
              </h2>
            </div>
            <div className="w-40">
              <Select
                aria-label="Filter log level"
                value={logLevelFilter}
                onChange={(e) => setLogLevelFilter(e.target.value)}
              >
                <option value="all">All levels</option>
                <option value="info">Info</option>
                <option value="warning">Warning</option>
                <option value="error">Error</option>
              </Select>
            </div>
          </div>

          <div className="max-h-[480px] overflow-y-auto rounded-sm border border-border bg-elevated p-3 font-mono text-xs">
            {filteredLogs.length === 0 ? (
              <p className="text-secondary">No logs emitted yet.</p>
            ) : (
              <div className="space-y-1.5">
                {filteredLogs.map((log) => (
                  <div key={log.sequence_no} className="flex flex-wrap gap-2">
                    <span className="text-muted">#{log.sequence_no}</span>
                    <span className="text-secondary">{formatRelativeDate(log.created_at)}</span>
                    <span
                      className={
                        log.level === "error"
                          ? "text-destructive"
                          : log.level === "warning"
                            ? "text-warning"
                            : "text-info"
                      }
                    >
                      [{log.event_type}]
                    </span>
                    {log.actor_id && <span className="text-primary">{log.actor_id}:</span>}
                    <span className="text-foreground">{log.message}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
