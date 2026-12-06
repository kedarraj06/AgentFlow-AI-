"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, ExternalLink, FileText, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Select,
  Skeleton,
} from "@/components/ui/primitives";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";

export default function ArtifactsPage() {
  const queryClient = useQueryClient();
  const [formatFilter, setFormatFilter] = useState("");
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const artifactsQuery = useQuery({
    queryKey: ["artifacts", formatFilter],
    queryFn: () => api.listArtifacts({ format: formatFilter || undefined }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteArtifact(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["artifacts"] }),
  });

  const items = useMemo(() => artifactsQuery.data?.items ?? [], [artifactsQuery.data]);

  const handleDownload = async (artifactId: string, executionId: string, format: string) => {
    setDownloadingId(artifactId);
    try {
      const allowed = ["pdf", "docx", "xlsx", "csv", "md", "json"] as const;
      const fmt = allowed.includes(format as (typeof allowed)[number])
        ? (format as (typeof allowed)[number])
        : "pdf";
      await api.exportExecutionReport(executionId, fmt);
    } finally {
      setDownloadingId(null);
    }
  };

  if (artifactsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (artifactsQuery.isError) {
    return (
      <ErrorState
        message={
          artifactsQuery.error instanceof ApiError
            ? artifactsQuery.error.message
            : "Failed to load generated artifacts"
        }
        onRetry={() => artifactsQuery.refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Artifacts"
        description="History of professional PDF, Word (.docx), Excel (.xlsx), CSV, Markdown, and JSON documents generated from workflow executions."
        actions={
          <Select
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value)}
            className="w-40 text-xs"
            aria-label="Filter by format"
          >
            <option value="">All Formats</option>
            <option value="pdf">PDF</option>
            <option value="docx">Word (.docx)</option>
            <option value="xlsx">Excel (.xlsx)</option>
            <option value="csv">CSV</option>
            <option value="md">Markdown</option>
            <option value="json">JSON</option>
          </Select>
        }
      />

      {items.length === 0 ? (
        <EmptyState
          title="No exported reports yet"
          description="Export any completed workflow execution to PDF, Word, Excel, or CSV and it will appear here automatically."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {items.map((art) => (
            <Card key={art.id} className="flex flex-col justify-between p-5 space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-sm border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-semibold uppercase text-primary">
                    <FileText className="h-3 w-3" /> .{art.format}
                  </span>
                  <span className="font-mono text-[11px] text-muted">
                    {Math.max(1, Math.round(art.byte_size / 1024))} KB
                  </span>
                </div>
                <h2 className="text-sm font-semibold text-foreground">{art.title}</h2>
                <p className="truncate font-mono text-[11px] text-muted">{art.filename}</p>
              </div>

              <div className="flex items-center justify-between border-t border-border pt-3">
                <Link
                  href={`/executions/${art.execution_id}`}
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                >
                  Execution <ExternalLink className="h-3 w-3" />
                </Link>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={downloadingId === art.id}
                    onClick={() => handleDownload(art.id, art.execution_id, art.format)}
                  >
                    <Download className="h-3.5 w-3.5" /> Re-download
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => deleteMutation.mutate(art.id)}
                    aria-label={`Delete ${art.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
