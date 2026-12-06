"use client";

import React from "react";
import { BarChart3, BookOpen, Calendar, Code2, Cpu, FileCheck2, Maximize2, Minimize2, Sparkles } from "lucide-react";
import { ReportExportMenu } from "@/components/responses/ReportExportMenu";
import { Button } from "@/components/ui/primitives";
import { formatResponseTypeLabel } from "@/lib/richResponse";
import type { ResponseType, RichResponse } from "@/types/api";

function TypeIcon({ type }: { type: ResponseType }) {
  const cls = "h-3.5 w-3.5 text-primary";
  switch (type) {
    case "research":
      return <BookOpen className={cls} aria-hidden="true" />;
    case "data_analysis":
      return <BarChart3 className={cls} aria-hidden="true" />;
    case "technical":
      return <Code2 className={cls} aria-hidden="true" />;
    case "business_analysis":
      return <FileCheck2 className={cls} aria-hidden="true" />;
    case "planning":
      return <Calendar className={cls} aria-hidden="true" />;
    default:
      return <Sparkles className={cls} aria-hidden="true" />;
  }
}

export interface ReportHeaderProps {
  report: RichResponse;
  executionId?: string | null;
  canServerExport?: boolean;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

export function ReportHeader({
  report,
  executionId,
  canServerExport = false,
  isFullscreen = false,
  onToggleFullscreen,
}: ReportHeaderProps) {
  const genDate = report.metadata.generated_at
    ? new Date(report.metadata.generated_at).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : null;

  return (
    <div className="border-b border-border pb-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-2 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-sm border border-primary/30 bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              <TypeIcon type={report.response_type} />
              <span>{formatResponseTypeLabel(report.response_type)}</span>
            </span>
            {report.metadata.workflow_name && (
              <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-elevated px-2 py-0.5 text-xs text-secondary">
                <Cpu className="h-3 w-3" aria-hidden="true" />
                {report.metadata.workflow_name}
              </span>
            )}
            {genDate && (
              <span className="text-xs text-secondary">Generated {genDate}</span>
            )}
          </div>

          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-[1.75rem] leading-tight">
            {report.title}
          </h1>

          {report.subtitle && report.subtitle !== report.metadata.workflow_name && (
            <p className="text-sm text-secondary">{report.subtitle}</p>
          )}
        </div>

        <div className="flex flex-wrap items-start gap-2 shrink-0">
          <ReportExportMenu
            executionId={executionId}
            canServerExport={canServerExport}
            report={report}
          />
          {onToggleFullscreen && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onToggleFullscreen}
              title={isFullscreen ? "Exit full-screen reading mode" : "Full-screen reading mode"}
              aria-label={isFullscreen ? "Exit full-screen reading mode" : "Full-screen reading mode"}
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
