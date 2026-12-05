"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GitBranch, Play, Plus, Trash2, Workflow as WorkflowIcon } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Button,
  Card,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
  SearchField,
  Skeleton,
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

  const items = workflowsQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workflows"
        description="Design reusable multi-agent workflows visually or with AI-assisted planning."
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
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder="Filter workflows by name..."
          className="w-full sm:max-w-sm"
        />
        <p className="text-xs text-secondary tabular-nums">
          {workflowsQuery.data?.total ?? 0} workflows
        </p>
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
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {items.map((wf) => (
            <Card key={wf.id} className="flex flex-col justify-between p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <Link
                    href={`/workflows/${wf.id}`}
                    className="text-base font-semibold text-foreground hover:text-primary"
                  >
                    {wf.name}
                  </Link>
                  <span className="rounded-sm border border-border bg-elevated px-2 py-0.5 font-mono text-[11px] text-secondary">
                    {wf.mode}
                  </span>
                </div>
                <p className="mt-2 line-clamp-2 text-sm text-secondary">
                  {wf.description || "No description provided."}
                </p>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {wf.steps.map((s) => (
                    <span
                      key={s.id}
                      className="rounded-sm border border-border bg-elevated px-2 py-0.5 text-xs text-secondary"
                    >
                      {s.agent_name || s.step_key}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-border pt-3">
                <span className="text-xs text-secondary">
                  Updated {formatRelativeDate(wf.updated_at)}
                </span>
                <div className="flex items-center gap-1.5">
                  <Link href={`/workflows/${wf.id}/builder`}>
                    <Button variant="secondary" size="sm" title="Visual Builder">
                      <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                      Builder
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
