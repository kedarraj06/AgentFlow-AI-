"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, RefreshCw, StopCircle } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Select,
  Skeleton,
  StatusBadge,
} from "@/components/ui/primitives";
import { stripMarkdownPreview } from "@/lib/richResponse";
import { formatDurationMs, formatRelativeDate, formatTokens, formatUsd } from "@/lib/utils";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";

export default function ExecutionsPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("");

  const execQuery = useQuery({
    queryKey: ["executions", "list", { statusFilter }],
    queryFn: () =>
      api.listExecutions({ status: statusFilter || undefined, limit: 50 }),
    refetchInterval: 8000,
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => api.cancelExecution(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["executions"] }),
  });

  const retryMutation = useMutation({
    mutationFn: (id: string) => api.retryExecution(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["executions"] }),
  });

  const items = execQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Execution History"
        description="Inspect past, running, waiting, and failed workflow executions with live logs and cost telemetry."
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="w-56">
          <Select
            aria-label="Filter executions by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="queued">Queued</option>
            <option value="running">Running</option>
            <option value="waiting_for_approval">Waiting for Approval</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
            <option value="cancelled">Cancelled</option>
          </Select>
        </div>
        <p className="text-xs text-secondary tabular-nums">
          {execQuery.data?.total ?? 0} total executions
        </p>
      </div>

      {execQuery.isError && (
        <ErrorState
          message={(execQuery.error as ApiError).message}
          requestId={(execQuery.error as ApiError).requestId}
          onRetry={() => execQuery.refetch()}
        />
      )}

      {execQuery.isPending ? (
        <Skeleton className="h-72 w-full" />
      ) : items.length === 0 ? (
        <EmptyState
          title="No executions match your filter"
          description="Launch a workflow from the Dashboard or Workflows page to see executions here."
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs text-secondary">
              <tr>
                <th className="px-4 py-3 font-medium">Objective</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Steps</th>
                <th className="px-4 py-3 font-medium">Duration</th>
                <th className="px-4 py-3 font-medium">Tokens / Est. Cost</th>
                <th className="px-4 py-3 font-medium">Created</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((ex) => {
                const durMs =
                  ex.started_at && ex.completed_at
                    ? new Date(ex.completed_at).getTime() - new Date(ex.started_at).getTime()
                    : null;
                return (
                  <tr key={ex.id} className="hover:bg-hover/60">
                    <td className="max-w-sm px-4 py-3">
                      <Link
                        href={`/executions/${ex.id}`}
                        className="line-clamp-2 font-medium text-foreground hover:text-primary"
                      >
                        {ex.objective}
                      </Link>
                      {ex.final_output && (
                        <p className="mt-1 line-clamp-1 text-xs text-secondary">
                          {stripMarkdownPreview(
                            ex.final_output.summary ?? ex.final_output.deliverable,
                            110
                          )}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={ex.status} />
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-secondary">
                      {ex.step_count}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-secondary">
                      {formatDurationMs(durMs)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-secondary">
                      {formatTokens(ex.total_input_tokens + ex.total_output_tokens)} ·{" "}
                      {formatUsd(ex.total_estimated_cost_usd)}
                    </td>
                    <td className="px-4 py-3 text-xs text-secondary">
                      {formatRelativeDate(ex.created_at)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {["queued", "running", "waiting_for_approval"].includes(ex.status) && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => cancelMutation.mutate(ex.id)}
                            title="Cancel execution"
                          >
                            <StopCircle className="h-4 w-4 text-destructive" />
                          </Button>
                        )}
                        {["failed", "cancelled"].includes(ex.status) && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => retryMutation.mutate(ex.id)}
                            title="Retry execution"
                          >
                            <RefreshCw className="h-4 w-4 text-primary" />
                          </Button>
                        )}
                        {ex.status === "completed" && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => api.exportExecutionReport(ex.id, "pdf")}
                              title="Download PDF Report"
                              aria-label="Download PDF Report"
                            >
                              <Download className="h-4 w-4 text-primary" aria-hidden="true" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => api.exportExecutionReport(ex.id, "docx")}
                              title="Download Word Report"
                              aria-label="Download Word Report"
                            >
                              <FileText className="h-4 w-4 text-info" aria-hidden="true" />
                            </Button>
                          </>
                        )}
                        <Link href={`/executions/${ex.id}`}>
                          <Button variant="secondary" size="sm">
                            {ex.status === "completed" ? "View Report" : "Inspect"}
                          </Button>
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
