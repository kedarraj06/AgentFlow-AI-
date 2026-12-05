"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Wrench } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, ErrorState, Skeleton, StatusBadge } from "@/components/ui/primitives";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";

export default function ToolsPage() {
  const toolsQuery = useQuery({
    queryKey: ["tools"],
    queryFn: api.listTools,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tool Registry"
        description="Controlled, schema-validated tools available for per-agent permission assignment."
      />

      {toolsQuery.isError && (
        <ErrorState
          message={(toolsQuery.error as ApiError).message}
          requestId={(toolsQuery.error as ApiError).requestId}
          onRetry={() => toolsQuery.refetch()}
        />
      )}

      {toolsQuery.isPending ? (
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-44" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {(toolsQuery.data ?? []).map((tool) => (
            <Card key={tool.id} className="space-y-3 p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-sm bg-elevated text-primary">
                    <Wrench className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">{tool.name}</h2>
                    <p className="font-mono text-xs text-secondary">
                      {tool.key} · {tool.category}
                    </p>
                  </div>
                </div>
                <StatusBadge status={tool.risk_level} />
              </div>

              <p className="text-sm text-secondary">{tool.description}</p>

              <div className="rounded-sm border border-border bg-elevated p-3">
                <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-secondary">
                  Input Schema
                </p>
                <pre className="overflow-x-auto font-mono text-xs text-foreground">
                  {JSON.stringify(tool.input_schema, null, 2)}
                </pre>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
