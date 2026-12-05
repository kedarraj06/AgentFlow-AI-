"use client";

import React, { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  RefreshCw,
  StopCircle,
  Terminal,
  Wrench,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Button,
  Card,
  ErrorState,
  Input,
  Select,
  Skeleton,
  StatusBadge,
} from "@/components/ui/primitives";
import { useExecutionStream } from "@/hooks/useExecutionStream";
import { formatDurationMs, formatRelativeDate, formatTokens, formatUsd } from "@/lib/utils";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";
import type { ExecutionLog } from "@/types/api";

export default function ExecutionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [streamLogs, setStreamLogs] = useState<ExecutionLog[]>([]);
  const [logLevelFilter, setLogLevelFilter] = useState("all");
  const [decisionNote, setDecisionNote] = useState("");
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
      api.decideApproval(vars.approvalId, { decision: vars.decision, note: decisionNote || undefined }),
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
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-64 w-full" />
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

  const activeStep =
    ex.agent_outputs.find((o) => o.step_key === selectedStepKey) ?? ex.agent_outputs[0] ?? null;

  const totalDurMs =
    ex.started_at && ex.completed_at
      ? new Date(ex.completed_at).getTime() - new Date(ex.started_at).getTime()
      : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Execution Monitor"
        description={ex.objective}
        actions={
          <div className="flex items-center gap-2">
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
                <StopCircle className="h-4 w-4" />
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
                <RefreshCw className="h-4 w-4" />
                Retry
              </Button>
            )}
          </div>
        }
      />

      {/* Summary Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-secondary">Steps / Tools</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">
            {ex.step_count} steps · {ex.tool_call_count} tool calls
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-secondary">Duration</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">{formatDurationMs(totalDurMs)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-secondary">Token Usage</p>
          <p className="mt-1 font-mono text-base font-semibold tabular-nums">
            {formatTokens(ex.total_input_tokens)} in / {formatTokens(ex.total_output_tokens)} out
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-secondary">Estimated API Cost</p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums">
            {formatUsd(ex.total_estimated_cost_usd)}
          </p>
        </Card>
      </div>

      {/* Inline HITL Approval Card */}
      {pendingApproval && (
        <Card className="border-warning/40 bg-warning/10 p-5">
          <h2 className="text-base font-semibold text-foreground">
            Human Approval Required: {pendingApproval.action_summary}
          </h2>
          <p className="mt-1 text-sm text-secondary">{pendingApproval.consequences_summary}</p>
          <pre className="mt-3 overflow-x-auto rounded-sm border border-border bg-elevated p-3 font-mono text-xs text-foreground">
            {JSON.stringify(pendingApproval.proposed_payload, null, 2)}
          </pre>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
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

      {/* Error Banner */}
      {ex.error_message && (
        <Card className="border-destructive/40 bg-destructive/10 p-4">
          <p className="font-mono text-xs font-semibold text-destructive">
            {ex.error_code || "EXECUTION_ERROR"}
          </p>
          <p className="mt-1 text-sm text-foreground">{ex.error_message}</p>
        </Card>
      )}

      {/* Agent Outputs Timeline & Inspector */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-4 lg:col-span-1">
          <h2 className="mb-3 text-sm font-semibold text-foreground">Agent Execution Steps</h2>
          {ex.agent_outputs.length === 0 ? (
            <p className="text-xs text-secondary">Waiting for worker to initialize steps...</p>
          ) : (
            <div className="space-y-2">
              {ex.agent_outputs.map((out) => (
                <button
                  key={out.id}
                  type="button"
                  onClick={() => setSelectedStepKey(out.step_key)}
                  className={`w-full rounded-sm border p-3 text-left transition-colors ${
                    activeStep?.id === out.id
                      ? "border-primary bg-primary/10"
                      : "border-border bg-elevated hover:bg-hover"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">{out.title}</span>
                    <StatusBadge status={out.status} />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-secondary">
                    <span>
                      {out.agent_name_snapshot} ({out.agent_role_snapshot})
                    </span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="h-3 w-3" />
                      {formatDurationMs(out.duration_ms)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card className="space-y-4 p-5 lg:col-span-2">
          {!activeStep ? (
            <p className="text-sm text-secondary">Select a step to inspect its inputs and outputs.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div>
                  <h2 className="text-base font-semibold text-foreground">{activeStep.title}</h2>
                  <p className="font-mono text-xs text-secondary">
                    {activeStep.agent_name_snapshot} · attempts={activeStep.attempt_count} ·
                    duration={formatDurationMs(activeStep.duration_ms)}
                  </p>
                </div>
                <StatusBadge status={activeStep.status} />
              </div>

              {activeStep.error_message && (
                <div className="rounded-sm border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                  {activeStep.error_message}
                </div>
              )}

              <div>
                <h3 className="mb-1.5 text-xs font-medium uppercase tracking-wider text-secondary">
                  Agent Output
                </h3>
                {activeStep.output_payload ? (
                  <div className="space-y-3 rounded-sm border border-border bg-elevated p-4 text-sm">
                    {typeof activeStep.output_payload.summary === "string" && (
                      <p className="font-medium text-foreground">
                        {activeStep.output_payload.summary}
                      </p>
                    )}
                    {Array.isArray(activeStep.output_payload.key_findings) &&
                      activeStep.output_payload.key_findings.length > 0 && (
                        <ul className="list-disc space-y-1 pl-5 text-secondary">
                          {activeStep.output_payload.key_findings.map((f, idx) => (
                            <li key={idx}>{String(f)}</li>
                          ))}
                        </ul>
                      )}
                    {typeof activeStep.output_payload.deliverable === "string" && (
                      <pre className="whitespace-pre-wrap rounded-sm border border-border bg-surface p-3 font-mono text-xs text-foreground">
                        {activeStep.output_payload.deliverable}
                      </pre>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-secondary">No output recorded yet.</p>
                )}
              </div>

              {activeStep.tool_calls_json.length > 0 && (
                <div>
                  <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-secondary">
                    <Wrench className="h-3.5 w-3.5" />
                    Tool Calls ({activeStep.tool_calls_json.length})
                  </h3>
                  <pre className="overflow-x-auto rounded-sm border border-border bg-elevated p-3 font-mono text-xs text-foreground">
                    {JSON.stringify(activeStep.tool_calls_json, null, 2)}
                  </pre>
                </div>
              )}

              <div>
                <h3 className="mb-1.5 text-xs font-medium uppercase tracking-wider text-secondary">
                  Step Input Payload
                </h3>
                <pre className="max-h-48 overflow-auto rounded-sm border border-border bg-elevated p-3 font-mono text-xs text-secondary">
                  {JSON.stringify(activeStep.input_payload ?? {}, null, 2)}
                </pre>
              </div>
            </>
          )}
        </Card>
      </div>

      {/* Final Output */}
      {ex.final_output && (
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-success" />
            <h2 className="text-base font-semibold text-foreground">Final Workflow Result</h2>
          </div>
          {typeof ex.final_output.summary === "string" && (
            <p className="mb-3 text-sm font-medium text-foreground">{ex.final_output.summary}</p>
          )}
          <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-sm border border-border bg-elevated p-4 font-mono text-xs text-foreground">
            {typeof ex.final_output.deliverable === "string"
              ? ex.final_output.deliverable
              : JSON.stringify(ex.final_output, null, 2)}
          </pre>
        </Card>
      )}

      {/* Structured Execution Log Viewer */}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold text-foreground">
              Execution Logs ({filteredLogs.length})
            </h2>
          </div>
          <div className="w-36">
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

        <div className="max-h-80 overflow-y-auto rounded-sm border border-border bg-elevated p-3 font-mono text-xs">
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
    </div>
  );
}
