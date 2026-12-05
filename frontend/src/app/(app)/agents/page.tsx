"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Button,
  Card,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
  SearchField,
  Skeleton,
  StatusBadge,
} from "@/components/ui/primitives";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";
import type { Agent } from "@/types/api";

export default function AgentsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Agent | null>(null);

  const agentsQuery = useQuery({
    queryKey: ["agents", "list", { search }],
    queryFn: () => api.listAgents({ search: search || undefined, limit: 100 }),
  });

  const toggleMutation = useMutation({
    mutationFn: (agent: Agent) => api.updateAgent(agent.id, { is_active: !agent.is_active }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["agents"] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteAgent(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["agents"] });
      setDeleteTarget(null);
    },
  });

  const items = agentsQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Agents"
        description="Configure specialized AI agents, Gemini models, system instructions, and tool permissions."
        actions={
          <Link href="/agents/new">
            <Button size="sm">
              <Plus className="h-4 w-4" />
              Create Agent
            </Button>
          </Link>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder="Search agents by name or role..."
          className="w-full sm:max-w-sm"
        />
        <p className="text-xs text-secondary tabular-nums">{agentsQuery.data?.total ?? 0} agents</p>
      </div>

      {agentsQuery.isError && (
        <ErrorState
          message={(agentsQuery.error as ApiError).message}
          requestId={(agentsQuery.error as ApiError).requestId}
          onRetry={() => agentsQuery.refetch()}
        />
      )}

      {agentsQuery.isPending ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-48" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="No agents configured"
          description="Create specialized agents (Planner, Researcher, Analyst, Writer, Reviewer) for your workflows."
          action={
            <Link href="/agents/new">
              <Button>Create Agent</Button>
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {items.map((agent) => (
            <Card key={agent.id} className="flex flex-col justify-between p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-sm bg-primary/15 text-primary">
                      <Bot className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div>
                      <Link
                        href={`/agents/${agent.id}`}
                        className="text-sm font-semibold text-foreground hover:text-primary"
                      >
                        {agent.name}
                      </Link>
                      <p className="font-mono text-xs text-secondary">{agent.role}</p>
                    </div>
                  </div>
                  <StatusBadge status={agent.is_active ? "active" : "cancelled"} />
                </div>

                <p className="mt-3 line-clamp-2 text-sm text-secondary">
                  {agent.description || agent.system_instructions}
                </p>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  <span className="rounded-sm border border-border bg-elevated px-2 py-0.5 font-mono text-[11px] text-secondary">
                    {agent.model_name}
                  </span>
                  {agent.tools.map((t) => (
                    <span
                      key={t.tool_id}
                      className="rounded-sm border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[11px] text-primary"
                    >
                      {t.key}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-border pt-3">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => toggleMutation.mutate(agent)}
                  loading={toggleMutation.isPending}
                >
                  {agent.is_active ? "Disable" : "Enable"}
                </Button>
                <div className="flex items-center gap-1.5">
                  <Link href={`/agents/${agent.id}`}>
                    <Button variant="secondary" size="sm">
                      Configure
                    </Button>
                  </Link>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeleteTarget(agent)}
                    aria-label={`Delete ${agent.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <ConfirmationDialog
        open={Boolean(deleteTarget)}
        title="Delete agent?"
        description={`"${deleteTarget?.name}" will be permanently removed. Historical execution snapshots remain preserved.`}
        confirmLabel="Delete"
        destructive
        loading={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      />
    </div>
  );
}
