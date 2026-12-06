"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, LayoutTemplate, Wrench } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Button,
  Card,
  ErrorState,
  SearchField,
  Select,
  Skeleton,
} from "@/components/ui/primitives";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";

export default function TemplatesPage() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState("all");
  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const templatesQuery = useQuery({
    queryKey: ["templates"],
    queryFn: () => api.listTemplates(),
  });

  const useMutationRef = useMutation({
    mutationFn: (slug: string) => {
      setActiveSlug(slug);
      return api.useTemplate(slug);
    },
    onSuccess: (wf) => {
      router.push(`/workflows/${wf.id}/builder`);
    },
    onError: (err) => {
      setActiveSlug(null);
      setErrorMsg(err instanceof ApiError ? err.message : (err as Error).message);
    },
  });

  const templates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (templatesQuery.data?.items ?? []).filter((t) => {
      if (modeFilter !== "all" && t.mode !== modeFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [templatesQuery.data, search, modeFilter]);

  if (templatesQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-14 w-full" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Skeleton key={i} className="h-52 w-full" />
          ))}
        </div>
      </div>
    );
  }

  if (templatesQuery.isError) {
    return (
      <ErrorState
        message={
          templatesQuery.error instanceof ApiError
            ? templatesQuery.error.message
            : "Failed to load workflow templates"
        }
        onRetry={() => templatesQuery.refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workflow Templates"
        description="Start from verified production blueprints across zero-token business automation, multi-agent research, and hybrid Google Workspace flows."
      />

      {errorMsg && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {errorMsg}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder="Search templates, tags, or apps..."
          className="w-full sm:w-80"
        />
        <Select
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value)}
          className="w-full sm:w-48"
          aria-label="Filter by mode"
        >
          <option value="all">All Workflow Modes</option>
          <option value="automation">Traditional Automation (0 AI cost)</option>
          <option value="ai_agents">AI Agents</option>
          <option value="hybrid">Hybrid Intelligence</option>
        </Select>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {templates.map((tpl) => {
          const isReady = tpl.availability === "ready_out_of_box";
          return (
            <Card key={tpl.slug} className="flex flex-col justify-between p-5 space-y-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-sm border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium uppercase text-primary">
                    <LayoutTemplate className="h-3 w-3" />
                    {tpl.mode.replace(/_/g, " ")}
                  </span>
                  {isReady ? (
                    <span className="inline-flex items-center gap-1 rounded-sm border border-success/30 bg-success/10 px-2 py-0.5 text-[11px] font-medium text-success">
                      <CheckCircle2 className="h-3 w-3" /> Ready Now
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-sm border border-warning/30 bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning">
                      <Wrench className="h-3 w-3" /> Setup:{" "}
                      {tpl.required_integrations.join(", ")}
                    </span>
                  )}
                </div>

                <div>
                  <h2 className="text-base font-semibold text-foreground">{tpl.name}</h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-secondary">
                    {tpl.description}
                  </p>
                </div>

                {/* Flow Preview Strip */}
                <div className="flex flex-wrap items-center gap-1 pt-1">
                  {tpl.steps.slice(0, 5).map((st, idx) => (
                    <React.Fragment key={st.step_key}>
                      <span className="rounded-sm border border-border bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-secondary">
                        {st.title}
                      </span>
                      {idx < Math.min(tpl.steps.length, 5) - 1 && (
                        <span className="text-muted text-[10px]">→</span>
                      )}
                    </React.Fragment>
                  ))}
                  {tpl.steps.length > 5 && (
                    <span className="text-[10px] text-muted">+{tpl.steps.length - 5} more</span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-border pt-3">
                <span className="text-xs text-muted">{tpl.steps.length} nodes</span>
                <Button
                  type="button"
                  size="sm"
                  loading={useMutationRef.isPending && activeSlug === tpl.slug}
                  onClick={() => useMutationRef.mutate(tpl.slug)}
                >
                  Use Template <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
