"use client";

import React from "react";
import dynamic from "next/dynamic";
import { CheckSquare, Square } from "lucide-react";
import { CodeBlock } from "@/components/responses/CodeBlock";
import { ImageCard } from "@/components/responses/ImageGallery";
import { CalloutCard, InsightCard, TimelineCard } from "@/components/responses/InsightCard";
import { MarkdownRenderer } from "@/components/responses/MarkdownRenderer";
import { MetricGrid } from "@/components/responses/MetricCard";
import { ComparisonTable, ReportTable } from "@/components/responses/ReportTable";
import { ResponseErrorBoundary } from "@/components/responses/ResponseErrorBoundary";
import { SourceCitationCard } from "@/components/responses/SourceCitation";
import type { ContentBlock } from "@/types/api";

const ReportChart = dynamic(
  () => import("@/components/responses/ReportChart").then((m) => m.ReportChart),
  {
    ssr: false,
    loading: () => (
      <div className="my-4 h-64 animate-pulse rounded-md border border-border bg-elevated" />
    ),
  }
);

const WorkflowDiagram = dynamic(
  () => import("@/components/responses/WorkflowDiagram").then((m) => m.WorkflowDiagram),
  {
    ssr: false,
    loading: () => (
      <div className="my-4 h-44 animate-pulse rounded-md border border-border bg-elevated" />
    ),
  }
);

export function ReportBlockRenderer({ block }: { block: ContentBlock }) {
  return (
    <ResponseErrorBoundary fallbackTitle="Content block unavailable">
      {(() => {
        switch (block.type) {
          case "paragraph":
            return <MarkdownRenderer content={block.text} />;
          case "heading": {
            const cls =
              block.level === 1
                ? "mt-6 mb-3 text-2xl font-semibold text-foreground"
                : block.level === 2
                  ? "mt-5 mb-2 text-xl font-semibold text-foreground"
                  : block.level === 3
                    ? "mt-4 mb-1.5 text-base font-semibold text-foreground"
                    : "mt-3 mb-1 text-sm font-semibold text-foreground";
            return (
              <div className={cls}>
                {block.emoji && <span className="mr-2" aria-hidden="true">{block.emoji}</span>}
                {block.text}
              </div>
            );
          }
          case "markdown":
            return <MarkdownRenderer content={block.content} />;
          case "bullet_list":
            return (
              <ul className="my-3 list-disc space-y-1.5 pl-5 text-sm leading-7 text-foreground/95">
                {block.items.map((item, idx) => (
                  <li key={idx}>
                    <MarkdownRenderer content={item} className="text-sm [&>p]:my-0" />
                  </li>
                ))}
              </ul>
            );
          case "numbered_list":
            return (
              <ol className="my-3 list-decimal space-y-1.5 pl-5 text-sm leading-7 text-foreground/95">
                {block.items.map((item, idx) => (
                  <li key={idx}>
                    <MarkdownRenderer content={item} className="text-sm [&>p]:my-0" />
                  </li>
                ))}
              </ol>
            );
          case "checklist":
            return (
              <ul className="my-3 space-y-2 rounded-md border border-border bg-elevated p-4">
                {block.items.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-sm">
                    {item.checked ? (
                      <CheckSquare className="mt-1 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                    ) : (
                      <Square className="mt-1 h-4 w-4 shrink-0 text-secondary" aria-hidden="true" />
                    )}
                    <div>
                      <span className={item.checked ? "text-foreground" : "text-foreground/90"}>
                        {item.label}
                      </span>
                      {item.note && <p className="text-xs text-secondary">{item.note}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            );
          case "table":
            return <ReportTable caption={block.caption} headers={block.headers} rows={block.rows} />;
          case "comparison":
            return (
              <ComparisonTable
                title={block.title}
                columns={block.columns}
                rows={block.rows}
              />
            );
          case "metric_grid":
            return <MetricGrid metrics={block.metrics} />;
          case "insight":
            return (
              <InsightCard
                title={block.title}
                body={block.body}
                category={block.category}
                emoji={block.emoji}
              />
            );
          case "callout":
            return (
              <CalloutCard variant={block.variant} title={block.title} body={block.body} />
            );
          case "image":
            return (
              <ImageCard
                image={{
                  url: block.url,
                  alt: block.alt,
                  caption: block.caption,
                  attribution: block.attribution,
                }}
              />
            );
          case "chart":
            return <ReportChart chart={block} />;
          case "diagram":
            return <WorkflowDiagram diagram={block} />;
          case "timeline":
            return <TimelineCard title={block.title} items={block.items} />;
          case "code":
            return <CodeBlock code={block.code} language={block.language} caption={block.caption} />;
          case "citation":
            return (
              <div className="my-3">
                <SourceCitationCard
                  source={{
                    id: block.url,
                    title: block.title,
                    url: block.url,
                    publisher: block.publisher || "Cited Source",
                    verified: Boolean(block.verified),
                    snippet: block.quote,
                  }}
                />
              </div>
            );
          case "divider":
            return (
              <div className="my-5 flex items-center gap-3">
                <hr className="flex-1 border-border" />
                {block.label && (
                  <span className="text-xs font-medium uppercase tracking-wider text-secondary">
                    {block.label}
                  </span>
                )}
                <hr className="flex-1 border-border" />
              </div>
            );
          default:
            return null;
        }
      })()}
    </ResponseErrorBoundary>
  );
}
