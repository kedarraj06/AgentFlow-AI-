"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  GitBranch,
  LayoutGrid,
  List,
  Play,
  Plus,
  Trash2,
  Workflow as WorkflowIcon,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Button,
  Card,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
  SearchField,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
} from "@/components/ui/primitives";
import { formatRelativeDate } from "@/lib/utils";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";
import type { Workflow } from "@/types/api";

export default function WorkflowsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState("all");
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");
  const [archiveTarget, setArchiveTarget] = useState<Workflow | null>(null);
  const [runTarget, setRunTarget] = useState<Workflow | null>(null);
  const [objective, setObjective] = useState("");

  const workflowsQuery = useQuery({
    queryKey: ["workflows", "list", { search }],
    queryFn: () => api.listWorkflows({ search: search || undefined, limit: 50 }),
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => api.deleteWorkflow(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workflows"] });
      setArchiveTarget(null);
    },
  });

  const runMutation = useMutation({
    mutationFn: (payload: { workflow_id: string; objective: string }) =>
      api.createExecution(payload, `wf_${Date.now()}`),
    onSuccess: (ex) => {
      queryClient.invalidateQueries({ queryKey: ["executions"] });
      setRunTarget(null);
      router.push(`/executions/${ex.id}`);
    },
  });

  const items = useMemo(() => {
    const raw = workflowsQuery.data?.items ?? [];
    if (modeFilter === "all") return raw;
    return raw.filter((w) => w.mode === modeFilter);
  }, [workflowsQuery.data, modeFilter]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workflows"
        description="Build deterministic business automations, multi-agent pipelines, or hybrid orchestrations."
        actions={
          <Link href="/workflows/new">
            <Button size="sm">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create Workflow
            </Button>
          </Link>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder="Filter workflows by name..."
            className="w-full sm:max-w-xs"
          />
          <Select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            className="h-9 w-44 text-xs"
            aria-label="Filter by mode"
          >
            <option value="all">All modes</option>
            <option value="automation">Automation (0 AI cost)</option>
            <option value="ai_agents">AI Agents</option>
            <option value="hybrid">Hybrid</option>
          </Select>
        </div>

        <div className="flex items-center gap-3">
          <p className="text-xs text-secondary tabular-nums">{items.length} workflows</p>
          <div className="flex items-center rounded-md border border-border bg-surface p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              aria-label="Grid view"
              className={`rounded-sm p-1.5 ${
                viewMode === "grid"
                  ? "bg-primary/15 text-primary"
                  : "text-secondary hover:text-foreground"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              aria-label="Table view"
              className={`rounded-sm p-1.5 ${
                viewMode === "table"
                  ? "bg-primary/15 text-primary"
                  : "text-secondary hover:text-foreground"
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {workflowsQuery.isError && (
        <ErrorState
          message={(workflowsQuery.error as ApiError).message}
          requestId={(workflowsQuery.error as ApiError).requestId}
          onRetry={() => workflowsQuery.refetch()}
        />
      )}

      {workflowsQuery.isPending ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-44" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="No workflows found"
          description="Create your first multi-agent workflow or generate one using the AI planner."
          action={
            <Link href="/workflows/new">
              <Button>Create Workflow</Button>
            </Link>
          }
        />
      ) : viewMode === "table" ? (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-elevated/60 text-muted uppercase">
              <tr>
                <th className="px-4 py-3">Workflow</th>
                <th className="px-4 py-3">Mode</th>
                <th className="px-4 py-3">Steps</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Updated</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((wf) => (
                <tr key={wf.id} className="hover:bg-hover/40">
                  <td className="px-4 py-3">
                    <Link
                      href={`/workflows/${wf.id}/builder`}
                      className="text-sm font-semibold text-foreground hover:text-primary"
                    >
                      {wf.name}
                    </Link>
                    <p className="line-clamp-1 text-secondary">{wf.description}</p>
                  </td>
                  <td className="px-4 py-3 capitalize text-secondary">
                    {wf.mode.replace(/_/g, " ")}
                  </td>
                  <td className="px-4 py-3 tabular-nums text-secondary">{wf.steps.length}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={wf.is_active !== false ? "active" : "cancelled"} />
                  </td>
                  <td className="px-4 py-3 text-secondary">
                    {formatRelativeDate(wf.updated_at)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Link href={`/workflows/${wf.id}/builder`}>
                        <Button variant="secondary" size="sm">
                          <GitBranch className="h-3.5 w-3.5" /> Studio
                        </Button>
                      </Link>
                      <Button
                        size="sm"
                        onClick={() => {
                          setRunTarget(wf);
                          setObjective("");
                        }}
                      >
                        <Play className="h-3.5 w-3.5" /> Run
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {items.map((wf) => (
            <Card key={wf.id} className="flex flex-col justify-between p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <Link
                    href={`/workflows/${wf.id}/builder`}
                    className="text-base font-semibold text-foreground hover:text-primary"
                  >
                    {wf.name}
                  </Link>
                  <StatusBadge status={wf.is_active !== false ? "active" : "cancelled"} />
                </div>
                <p className="mt-2 line-clamp-2 text-sm text-secondary">
                  {wf.description || "No description provided."}
                </p>
                <div className="mt-3 flex items-center gap-2 text-xs text-muted">
                  <span className="capitalize">{wf.mode.replace(/_/g, " ")}</span>
                  <span>•</span>
                  <span>{wf.steps.length} steps</span>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-border pt-3">
                <span className="text-xs text-secondary">
                  Updated {formatRelativeDate(wf.updated_at)}
                </span>
                <div className="flex items-center gap-1.5">
                  <Link href={`/workflows/${wf.id}/builder`}>
                    <Button variant="secondary" size="sm" title="Visual Studio">
                      <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                      Studio
                    </Button>
                  </Link>
                  <Button
                    size="sm"
                    onClick={() => {
                      setRunTarget(wf);
                      setObjective("");
                    }}
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    Run
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setArchiveTarget(wf)}
                    aria-label={`Archive ${wf.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Run Workflow Dialog */}
      {runTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
        >
          <Card className="w-full max-w-lg rounded-lg p-6">
            <div className="flex items-center gap-2">
              <WorkflowIcon className="h-5 w-5 text-primary" />
              <h2 className="text-base font-semibold">Run: {runTarget.name}</h2>
            </div>
            <p className="mt-1 text-xs text-secondary">
              Enter the task objective for this execution ({runTarget.steps.length} configured steps).
            </p>
            <Textarea
              className="mt-4"
              rows={4}
              placeholder="Describe the objective to execute..."
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
            />
            {runMutation.isError && (
              <p className="mt-2 text-xs text-destructive">
                {(runMutation.error as ApiError).message}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setRunTarget(null)}>
                Cancel
              </Button>
              <Button
                loading={runMutation.isPending}
                disabled={objective.trim().length < 5}
                onClick={() =>
                  runMutation.mutate({ workflow_id: runTarget.id, objective: objective.trim() })
                }
              >
                Start Execution
              </Button>
            </div>
          </Card>
        </div>
      )}

      <ConfirmationDialog
        open={Boolean(archiveTarget)}
        title="Archive workflow?"
        description={`"${archiveTarget?.name}" will be archived and hidden from active workflows. Past execution history remains preserved.`}
        confirmLabel="Archive"
        destructive
        loading={archiveMutation.isPending}
        onCancel={() => setArchiveTarget(null)}
        onConfirm={() => archiveTarget && archiveMutation.mutate(archiveTarget.id)}
      />
    </div>
  );
}
