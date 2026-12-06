"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Wrench } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, ErrorState, Skeleton, StatusBadge } from "@/components/ui/primitives";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";

export default function ToolsPage() {
  const [schemaOpen, setSchemaOpen] = useState<Record<string, boolean>>({});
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
          {(toolsQuery.data ?? []).map((tool) => {
            const propsObj =
              (tool.input_schema?.properties as Record<string, Record<string, unknown>> | undefined) ??
              {};
            const requiredSet = new Set(
              Array.isArray(tool.input_schema?.required)
                ? (tool.input_schema.required as string[])
                : []
            );
            const propEntries = Object.entries(propsObj);
            const showSchema = Boolean(schemaOpen[tool.id]);

            return (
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

                {propEntries.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {propEntries.map(([paramName, paramSpec]) => (
                      <span
                        key={paramName}
                        className="rounded-sm border border-border bg-elevated px-2 py-0.5 font-mono text-[11px] text-secondary"
                      >
                        {paramName}
                        {requiredSet.has(paramName) ? "*" : ""}:{" "}
                        <span className="text-foreground">
                          {String(paramSpec?.type ?? "any")}
                        </span>
                      </span>
                    ))}
                  </div>
                )}

                <div>
                  <button
                    type="button"
                    onClick={() =>
                      setSchemaOpen((prev) => ({ ...prev, [tool.id]: !prev[tool.id] }))
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-secondary hover:text-foreground"
                  >
                    {showSchema ? (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Developer JSON Schema</span>
                  </button>
                  {showSchema && (
                    <pre className="mt-2 overflow-x-auto rounded-sm border border-border bg-elevated p-3 font-mono text-xs text-foreground">
                      {JSON.stringify(tool.input_schema, null, 2)}
                    </pre>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
