"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ListChecks,
  ShieldCheck,
  X,
} from "lucide-react";
import { MarkdownRenderer } from "@/components/responses/MarkdownRenderer";
import { ReportBlockRenderer } from "@/components/responses/ReportBlockRenderer";
import { ReportHeader } from "@/components/responses/ReportHeader";
import { ReportSection } from "@/components/responses/ReportSection";
import { KeyTakeawayCard } from "@/components/responses/InsightCard";
import { ReportExportMenu } from "@/components/responses/ReportExportMenu";
import { SourcesList } from "@/components/responses/SourceCitation";
import { Button, Card } from "@/components/ui/primitives";
import type { QualityReviewSummary, RichResponse } from "@/types/api";

function QualityReviewAccordion({ review }: { review: QualityReviewSummary }) {
  const [open, setOpen] = useState(false);
  const pct =
    typeof review.quality_score === "number"
      ? `${Math.round(review.quality_score * 100)}%`
      : null;

  return (
    <Card className="overflow-hidden border-border bg-elevated/50">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-hover/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
          <div>
            <span className="text-sm font-semibold text-foreground">
              Quality Review &amp; Citation Verification
            </span>
            <span className="ml-2 text-xs text-secondary">by {review.reviewer_name}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {pct && (
            <span className="rounded-sm border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-xs font-medium text-primary tabular-nums">
              Quality Score: {pct}
            </span>
          )}
          {open ? (
            <ChevronDown className="h-4 w-4 text-secondary" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4 text-secondary" aria-hidden="true" />
          )}
        </div>
      </button>

      {open && (
        <div className="space-y-3 border-t border-border px-5 py-4 text-sm">
          {review.feedback_summary && (
            <p className="text-foreground/95">{review.feedback_summary}</p>
          )}
          {review.verified_claims_note && (
            <div className="flex items-start gap-2 rounded-sm border border-border bg-surface p-3 text-xs text-secondary">
              {review.unverified_citations && review.unverified_citations.length > 0 ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              )}
              <span>{review.verified_claims_note}</span>
            </div>
          )}
          {review.strengths.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-secondary">
                Strengths Noted
              </p>
              <ul className="list-disc space-y-1 pl-5 text-xs text-secondary">
                {review.strengths.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </div>
          )}
          {review.gaps_identified.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-warning">
                Gaps / Caveats Identified
              </p>
              <ul className="list-disc space-y-1 pl-5 text-xs text-warning">
                {review.gaps_identified.map((g, i) => (
                  <li key={i}>{g}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

export interface ReportViewerProps {
  report: RichResponse;
  executionId?: string | null;
  canServerExport?: boolean;
  compact?: boolean;
}

export function ReportViewer({
  report,
  executionId,
  canServerExport = false,
  compact = false,
}: ReportViewerProps) {
  const [fullscreen, setFullscreen] = useState(false);

  // Simple direct answer mode: concise, clean typography without decorative chrome
  if (report.response_type === "simple") {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <h2 className="text-base font-semibold text-foreground">{report.title}</h2>
          <ReportExportMenu
            executionId={executionId}
            canServerExport={canServerExport}
            report={report}
          />
        </div>
        {report.executive_summary && !report.content_blocks.length && (
          <MarkdownRenderer content={report.executive_summary} />
        )}
        {report.content_blocks.map((blk, idx) => (
          <ReportBlockRenderer key={`simple-blk-${idx}`} block={blk} />
        ))}
        {report.review && !compact && <QualityReviewAccordion review={report.review} />}
      </div>
    );
  }

  const hasToc = !compact && report.sections.length >= 2;

  const bodyContent = (isFull: boolean) => (
    <div className="space-y-6">
      <ReportHeader
        report={report}
        executionId={executionId}
        canServerExport={canServerExport}
        isFullscreen={isFull}
        onToggleFullscreen={compact ? undefined : () => setFullscreen((p) => !p)}
      />

      <div className={hasToc ? "grid gap-6 xl:grid-cols-[230px_minmax(0,1fr)]" : "space-y-6"}>
        {hasToc && (
          <aside className="hidden xl:block">
            <div className="sticky top-6 rounded-md border border-border bg-surface p-4">
              <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-secondary">
                Contents
              </p>
              <nav aria-label="Report sections" className="space-y-1">
                {report.executive_summary && (
                  <a
                    href="#executive-summary"
                    className="block truncate rounded-sm px-2 py-1 text-xs text-secondary hover:bg-hover hover:text-foreground"
                  >
                    Executive Summary
                  </a>
                )}
                {report.sections.map((sec) => (
                  <a
                    key={sec.id}
                    href={`#${sec.id}`}
                    className="block truncate rounded-sm px-2 py-1 text-xs text-secondary hover:bg-hover hover:text-foreground"
                  >
                    {sec.title}
                  </a>
                ))}
                {report.recommendations.length > 0 && (
                  <a
                    href="#recommendations"
                    className="block truncate rounded-sm px-2 py-1 text-xs text-secondary hover:bg-hover hover:text-foreground"
                  >
                    Recommendations
                  </a>
                )}
                {report.sources.length > 0 && (
                  <a
                    href="#report-sources"
                    className="block truncate rounded-sm px-2 py-1 text-xs text-secondary hover:bg-hover hover:text-foreground"
                  >
                    Sources ({report.sources.length})
                  </a>
                )}
              </nav>
            </div>
          </aside>
        )}

        <div className="min-w-0 space-y-6">
          {report.executive_summary && (
            <div
              id="executive-summary"
              className="scroll-mt-20 rounded-md border-l-4 border-primary bg-elevated/70 p-5"
            >
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
                Executive Summary
              </p>
              <MarkdownRenderer content={report.executive_summary} />
            </div>
          )}

          {report.key_findings.length > 0 && (
            <KeyTakeawayCard title="Key Findings" items={report.key_findings} />
          )}

          {report.content_blocks.length > 0 && (
            <div className="space-y-4">
              {report.content_blocks.map((blk, idx) => (
                <ReportBlockRenderer key={`flat-${idx}`} block={blk} />
              ))}
            </div>
          )}

          {report.sections.length > 0 && (
            <div className="space-y-4">
              {report.sections.map((sec) => (
                <ReportSection key={sec.id} section={sec} />
              ))}
            </div>
          )}

          {report.visualizations.length > 0 && (
            <div className="space-y-4">
              {report.visualizations.map((vis, idx) => (
                <ReportBlockRenderer key={`vis-${idx}`} block={vis} />
              ))}
            </div>
          )}

          {report.recommendations.length > 0 && (
            <section
              id="recommendations"
              className="scroll-mt-20 rounded-md border border-success/30 bg-success/5 p-5"
            >
              <div className="mb-3 flex items-center gap-2">
                <ListChecks className="h-4 w-4 text-success" aria-hidden="true" />
                <h2 className="text-base font-semibold text-foreground">Recommendations</h2>
              </div>
              <ol className="list-decimal space-y-2 pl-5 text-sm text-foreground/95">
                {report.recommendations.map((rec, idx) => (
                  <li key={idx}>
                    <MarkdownRenderer content={rec} className="text-sm [&>p]:my-0" />
                  </li>
                ))}
              </ol>
            </section>
          )}

          {report.sources.length > 0 && !compact && (
            <section id="report-sources" className="scroll-mt-20 space-y-3">
              <h2 className="text-base font-semibold text-foreground">
                Sources &amp; Citations ({report.sources.length})
              </h2>
              <SourcesList sources={report.sources} />
            </section>
          )}

          {report.review && !compact && <QualityReviewAccordion review={report.review} />}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {bodyContent(false)}

      {fullscreen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Full screen reader: ${report.title}`}
          className="fixed inset-0 z-50 overflow-y-auto bg-background px-4 py-6 sm:px-8"
        >
          <div className="mx-auto max-w-5xl rounded-md border border-border bg-surface p-6 shadow-xl">
            <div className="mb-4 flex justify-end">
              <Button variant="secondary" size="sm" onClick={() => setFullscreen(false)}>
                <X className="h-4 w-4" aria-hidden="true" />
                Close Reader
              </Button>
            </div>
            {bodyContent(true)}
          </div>
        </div>
      )}
    </>
  );
}
