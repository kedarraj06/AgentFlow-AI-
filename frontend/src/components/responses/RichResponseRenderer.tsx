"use client";

import React, { useMemo } from "react";
import { ReportViewer } from "@/components/responses/ReportViewer";
import { ResponseErrorBoundary } from "@/components/responses/ResponseErrorBoundary";
import { normalizeToRichResponse } from "@/lib/richResponse";
import type { RichResponse } from "@/types/api";

export interface RichResponseRendererProps {
  /** Pre-built RichResponse, AgentOutput.output_payload, final_output, or Markdown string */
  content: RichResponse | Record<string, unknown> | string | null | undefined;
  fallbackTitle?: string;
  objective?: string;
  executionId?: string | null;
  canServerExport?: boolean;
  compact?: boolean;
  forceSimple?: boolean;
  emptyFallback?: string;
}

/**
 * Global single entry point for safely rendering any AI-generated response across AgentFlow AI.
 */
export function RichResponseRenderer({
  content,
  fallbackTitle,
  objective,
  executionId,
  canServerExport = false,
  compact = false,
  forceSimple = false,
  emptyFallback = "No output recorded yet.",
}: RichResponseRendererProps) {
  const report = useMemo(
    () =>
      normalizeToRichResponse(content, {
        fallbackTitle,
        objective,
        forceSimple,
      }),
    [content, fallbackTitle, objective, forceSimple]
  );

  if (!report) {
    return <p className="text-sm text-secondary">{emptyFallback}</p>;
  }

  return (
    <ResponseErrorBoundary
      fallbackTitle="Could not display formatted response"
      fallbackText={report.executive_summary ?? ""}
    >
      <ReportViewer
        report={report}
        executionId={executionId}
        canServerExport={canServerExport}
        compact={compact}
      />
    </ResponseErrorBoundary>
  );
}
