"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GitBranch, Play } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Button,
  Card,
  ErrorState,
  Skeleton,
  StatusBadge,
  Textarea,
} from "@/components/ui/primitives";
import { formatRelativeDate } from "@/lib/utils";
import { stripMarkdownPreview } from "@/lib/richResponse";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";

export default function WorkflowDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [objective, setObjective] = useState("");

  const wfQuery = useQuery({
    queryKey: ["workflows", id],
    queryFn: () => api.getWorkflow(id),
    enabled: Boolean(id),
  });

  const runsQuery = useQuery({
    queryKey: ["executions", "byWorkflow", id],
    queryFn: () => api.listExecutions({ workflow_id: id, limit: 10 }),
    enabled: Boolean(id),
  });

  const runMutation = useMutation({
    mutationFn: () =>
      api.createExecution({ workflow_id: id, objective: objective.trim() }, `wfd_${Date.now()}`),
    onSuccess: (ex) => {
      queryClient.invalidateQueries({ queryKey: ["executions"] });
      router.push(`/executions/${ex.id}`);
    },
  });

  if (wfQuery.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (wfQuery.isError) {
    return (
      <ErrorState
        message={(wfQuery.error as ApiError).message}
        requestId={(wfQuery.error as ApiError).requestId}
        onRetry={() => wfQuery.refetch()}
      />
    );
  }

  const wf = wfQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={wf.name}
        description={wf.description || "Configured multi-agent workflow."}
        actions={
          <Link href={`/workflows/${wf.id}/builder`}>
            <Button variant="secondary" size="sm">
              <GitBranch className="h-4 w-4" />
              Open Visual Builder
            </Button>
          </Link>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <h2 className="text-base font-semibold">Pipeline Steps ({wf.steps.length})</h2>
          <div className="mt-4 space-y-3">
            {wf.steps.map((s, idx) => (
              <div
                key={s.id}
                className="flex items-center justify-between rounded-sm border border-border bg-elevated p-3"
              >
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {idx + 1}. {s.title}
                  </p>
                  <p className="font-mono text-xs text-secondary">
                    step={s.step_key} · agent={s.agent_name || "Unassigned"} · depends_on=[
                    {s.depends_on.join(", ")}]
                  </p>
                </div>
                {s.requires_approval && <StatusBadge status="waiting_for_approval" />}
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-base font-semibold">Execute Workflow</h2>
          <p className="mt-1 text-xs text-secondary">
            Submit a new task objective for this workflow.
          </p>
          <Textarea
            className="mt-3"
            rows={4}
            placeholder="Enter task objective..."
            value={objective}
            onChange={(e) => setObjective(e.target.value)}
          />
          {runMutation.isError && (
            <p className="mt-2 text-xs text-destructive">
              {(runMutation.error as ApiError).message}
            </p>
          )}
          <Button
            className="mt-3 w-full"
            loading={runMutation.isPending}
            disabled={objective.trim().length < 5}
            onClick={() => runMutation.mutate()}
          >
            <Play className="h-4 w-4" />
            Start Execution
          </Button>
        </Card>
      </div>

      <Card className="p-5">
        <h2 className="mb-3 text-base font-semibold">Recent Executions</h2>
        {(runsQuery.data?.items.length ?? 0) === 0 ? (
          <p className="text-sm text-secondary">No executions yet for this workflow.</p>
        ) : (
          <div className="divide-y divide-border">
            {runsQuery.data?.items.map((ex) => (
              <Link
                key={ex.id}
                href={`/executions/${ex.id}`}
                className="flex items-center justify-between gap-4 py-3 px-2 rounded-sm hover:bg-hover/40"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{ex.objective}</p>
                  {ex.final_output && (
                    <p className="mt-0.5 truncate text-xs text-secondary">
                      {stripMarkdownPreview(
                        ex.final_output.summary ?? ex.final_output.deliverable,
                        120
                      )}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <StatusBadge status={ex.status} />
                  <span className="text-xs text-secondary">
                    {formatRelativeDate(ex.created_at)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
