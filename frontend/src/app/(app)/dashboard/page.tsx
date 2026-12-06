"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Bot, CheckCircle2, Coins, LayoutTemplate, Play, Plug, Sparkles, Users, AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
} from "@/components/ui/primitives";
import { formatDurationMs, formatRelativeDate, formatTokens, formatUsd } from "@/lib/utils";
import { stripMarkdownPreview } from "@/lib/richResponse";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";

export default function DashboardPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [selectedWorkflowId, setSelectedWorkflowId] = useState("");
  const [objective, setObjective] = useState("");
  const [launchError, setLaunchError] = useState<string | null>(null);

  const overviewQuery = useQuery({
    queryKey: ["analytics", "overview"],
    queryFn: api.getAnalyticsOverview,
  });

  const workflowsQuery = useQuery({
    queryKey: ["workflows", "list", { limit: 20 }],
    queryFn: () => api.listWorkflows({ limit: 20 }),
  });

  const executionsQuery = useQuery({
    queryKey: ["executions", "recent"],
    queryFn: () => api.listExecutions({ limit: 6 }),
    refetchInterval: 10_000,
  });

  const agentsQuery = useQuery({
    queryKey: ["agents", "dashboard"],
    queryFn: () => api.listAgents({ limit: 6 }),
  });

  const launchMutation = useMutation({
    mutationFn: (payload: { workflow_id: string; objective: string }) =>
      api.createExecution(payload, `dash_${Date.now()}`),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["executions"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
      router.push(`/executions/${created.id}`);
    },
    onError: (err) => {
      setLaunchError(err instanceof ApiError ? err.message : "Failed to start execution.");
    },
  });

  const workflows = workflowsQuery.data?.items ?? [];
  const activeWorkflowId = selectedWorkflowId || workflows[0]?.id || "";

  const handleLaunch = (e: React.FormEvent) => {
    e.preventDefault();
    setLaunchError(null);
    if (!activeWorkflowId) {
      setLaunchError("Create or select a workflow first.");
      return;
    }
    if (objective.trim().length < 5) {
      setLaunchError("Enter an objective of at least 5 characters.");
      return;
    }
    launchMutation.mutate({ workflow_id: activeWorkflowId, objective: objective.trim() });
  };

  const overview = overviewQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description="Monitor multi-agent workflows, execution health, pending approvals, and estimated token spend."
        actions={
          <>
            <Link href="/templates">
              <Button variant="secondary" size="sm">
                <LayoutTemplate className="h-4 w-4" aria-hidden="true" />
                Templates
              </Button>
            </Link>
            <Link href="/integrations">
              <Button variant="secondary" size="sm">
                <Plug className="h-4 w-4" aria-hidden="true" />
                Integrations
              </Button>
            </Link>
            <Link href="/leads">
              <Button variant="secondary" size="sm">
                <Users className="h-4 w-4" aria-hidden="true" />
                Leads
              </Button>
            </Link>
            <Link href="/assistant">
              <Button size="sm">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                AI Builder
              </Button>
            </Link>
          </>
        }
      />

      {overviewQuery.isError && (
        <ErrorState
          message={(overviewQuery.error as ApiError).message}
          requestId={(overviewQuery.error as ApiError).requestId}
          onRetry={() => overviewQuery.refetch()}
        />
      )}

      {/* KPI Metrics */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {overviewQuery.isPending ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28" />)
        ) : (
          <>
            <Card className="p-5">
              <div className="flex items-center justify-between text-xs font-medium text-secondary">
                <span>Total Executions</span>
                <Activity className="h-4 w-4 text-primary" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground">
                {overview?.total_executions ?? 0}
              </p>
              <p className="mt-1 text-xs text-secondary tabular-nums">
                {overview?.active_executions ?? 0} active · {overview?.total_workflows ?? 0} workflows
              </p>
            </Card>

            <Card className="p-5">
              <div className="flex items-center justify-between text-xs font-medium text-secondary">
                <span>Success Rate</span>
                <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground">
                {overview?.success_rate ?? 0}%
              </p>
              <p className="mt-1 text-xs text-secondary tabular-nums">
                {overview?.completed_executions ?? 0} completed · {overview?.failed_executions ?? 0} failed
              </p>
            </Card>

            <Card className="p-5">
              <div className="flex items-center justify-between text-xs font-medium text-secondary">
                <span>Active Agents</span>
                <Bot className="h-4 w-4 text-info" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground">
                {overview?.active_agents ?? 0}{" "}
                <span className="text-sm font-normal text-secondary">
                  / {overview?.total_agents ?? 0}
                </span>
              </p>
              <p className="mt-1 text-xs text-secondary tabular-nums">
                Avg duration: {formatDurationMs(overview?.avg_duration_ms)}
              </p>
            </Card>

            <Card className="p-5">
              <div className="flex items-center justify-between text-xs font-medium text-secondary">
                <span>Estimated API Cost</span>
                <Coins className="h-4 w-4 text-warning" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground">
                {formatUsd(overview?.total_estimated_cost_usd)}
              </p>
              <p className="mt-1 text-xs text-secondary tabular-nums">
                {formatTokens((overview?.total_input_tokens ?? 0) + (overview?.total_output_tokens ?? 0))}{" "}
                tokens (estimated)
              </p>
            </Card>
          </>
        )}
      </div>

      {/* Pending Approvals Callout */}
      {(overview?.waiting_approvals ?? 0) > 0 && (
        <Card className="flex flex-col gap-3 border-warning/40 bg-warning/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-foreground">
                {overview?.waiting_approvals} workflow{" "}
                {overview?.waiting_approvals === 1 ? "action awaits" : "actions await"} human approval
              </p>
              <p className="text-xs text-secondary">
                Review proposed tool payloads and approve or reject to resume execution.
              </p>
            </div>
          </div>
          <Link href="/approvals">
            <Button size="sm" variant="secondary">
              Review Approvals
            </Button>
          </Link>
        </Card>
      )}

      {/* Quick Objective Launch */}
      <Card className="p-5">
        <h2 className="text-base font-semibold text-foreground">Run Multi-Agent Workflow</h2>
        <p className="mt-1 text-xs text-secondary">
          Submit a task objective and dispatch it asynchronously to the LangGraph orchestration worker.
        </p>
        <form onSubmit={handleLaunch} className="mt-4 space-y-3">
          <div className="grid gap-3 md:grid-cols-3">
            <div className="md:col-span-1">
              <label htmlFor="quick-wf" className="mb-1 block text-xs font-medium text-secondary">
                Workflow
              </label>
              <Select
                id="quick-wf"
                value={activeWorkflowId}
                onChange={(e) => setSelectedWorkflowId(e.target.value)}
                disabled={workflowsQuery.isPending || workflows.length === 0}
              >
                {workflows.length === 0 ? (
                  <option value="">No workflows available</option>
                ) : (
                  workflows.map((wf) => (
                    <option key={wf.id} value={wf.id}>
                      {wf.name} ({wf.steps.length} steps)
                    </option>
                  ))
                )}
              </Select>
            </div>
            <div className="md:col-span-2">
              <label htmlFor="quick-obj" className="mb-1 block text-xs font-medium text-secondary">
                Task Objective
              </label>
              <Textarea
                id="quick-obj"
                rows={2}
                placeholder="e.g., Research top multi-agent AI platforms, compare architectures, and prepare an executive brief."
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
              />
            </div>
          </div>
          {launchError && <p className="text-xs text-destructive">{launchError}</p>}
          <div className="flex justify-end">
            <Button type="submit" loading={launchMutation.isPending} disabled={workflows.length === 0}>
              <Play className="h-4 w-4" aria-hidden="true" />
              Start Execution
            </Button>
          </div>
        </form>
      </Card>

      {/* Recent Executions & Configured Agents */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">Recent Executions</h2>
            <Link href="/executions" className="text-xs font-medium text-primary hover:underline">
              View all
            </Link>
          </div>

          {executionsQuery.isPending ? (
            <Skeleton className="h-56 w-full" />
          ) : (executionsQuery.data?.items.length ?? 0) === 0 ? (
            <EmptyState
              title="No executions yet"
              description="Run a workflow above to inspect live agent collaboration, logs, and costs."
            />
          ) : (
            <Card className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs text-secondary">
                  <tr>
                    <th className="px-4 py-3 font-medium">Objective</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Tokens</th>
                    <th className="px-4 py-3 font-medium">Started</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {executionsQuery.data?.items.map((ex) => (
                    <tr key={ex.id} className="hover:bg-hover/60">
                      <td className="max-w-xs px-4 py-3">
                        <Link
                          href={`/executions/${ex.id}`}
                          className="line-clamp-1 font-medium text-foreground hover:text-primary"
                        >
                          {ex.objective}
                        </Link>
                        {ex.final_output && (
                          <p className="mt-0.5 line-clamp-1 text-xs text-secondary">
                            {stripMarkdownPreview(
                              ex.final_output.summary ?? ex.final_output.deliverable,
                              95
                            )}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={ex.status} />
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums text-secondary">
                        {formatTokens(ex.total_input_tokens + ex.total_output_tokens)}
                      </td>
                      <td className="px-4 py-3 text-xs text-secondary">
                        {formatRelativeDate(ex.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </div>

        <div>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">Agent Activity</h2>
            <Link href="/agents" className="text-xs font-medium text-primary hover:underline">
              Manage
            </Link>
          </div>
          {agentsQuery.isPending ? (
            <Skeleton className="h-56 w-full" />
          ) : (
            <Card className="divide-y divide-border">
              {(agentsQuery.data?.items ?? []).map((agent) => (
                <Link
                  key={agent.id}
                  href={`/agents/${agent.id}`}
                  className="flex items-center justify-between px-4 py-3 hover:bg-hover/60"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">{agent.name}</p>
                    <p className="truncate font-mono text-xs text-secondary">
                      {agent.role} · {agent.model_name}
                    </p>
                  </div>
                  <StatusBadge status={agent.is_active ? "active" : "cancelled"} />
                </Link>
              ))}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
