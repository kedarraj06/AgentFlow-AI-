"use client";

import React from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  Lightbulb,
  Rocket,
  Sparkles,
} from "lucide-react";
import { MarkdownRenderer } from "@/components/responses/MarkdownRenderer";
import type { TimelineEntry } from "@/types/api";
import { cn } from "@/lib/utils";

export function KeyTakeawayCard({
  title = "Key Findings",
  items,
}: {
  title?: string;
  items: string[];
}) {
  if (!items.length) return null;
  return (
    <div className="my-4 rounded-md border border-primary/25 bg-primary/5 p-4">
      <div className="mb-2.5 flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      </div>
      <ul className="space-y-2">
        {items.map((item, idx) => (
          <li key={idx} className="flex items-start gap-2.5 text-sm leading-6 text-foreground/95">
            <CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <MarkdownRenderer content={item} className="text-sm [&>p]:my-0" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function InsightCard({
  title,
  body,
  category = "insight",
  emoji,
}: {
  title: string;
  body: string;
  category?: "insight" | "opportunity" | "risk" | "takeaway";
  emoji?: string | null;
}) {
  const styles: Record<string, { border: string; Icon: React.ComponentType<{ className?: string }> }> = {
    insight: { border: "border-info/30 bg-info/10 text-info", Icon: Lightbulb },
    opportunity: { border: "border-success/30 bg-success/10 text-success", Icon: Rocket },
    risk: { border: "border-warning/30 bg-warning/10 text-warning", Icon: AlertTriangle },
    takeaway: { border: "border-primary/30 bg-primary/10 text-primary", Icon: Sparkles },
  };
  const cfg = styles[category] ?? styles.insight;
  const Icon = cfg.Icon;

  return (
    <div className={cn("my-3 rounded-md border p-4", cfg.border)}>
      <div className="flex items-center gap-2 font-semibold text-sm text-foreground">
        {emoji ? (
          <span aria-hidden="true">{emoji}</span>
        ) : (
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        <span>{title}</span>
      </div>
      <div className="mt-1.5 text-sm text-foreground/90">
        <MarkdownRenderer content={body} className="text-sm [&>p]:my-1" />
      </div>
    </div>
  );
}

export function CalloutCard({
  variant = "info",
  title,
  body,
}: {
  variant?: "info" | "success" | "warning" | "error";
  title?: string | null;
  body: string;
}) {
  const styles = {
    info: { box: "border-info/35 bg-info/10", iconColor: "text-info", Icon: Info },
    success: { box: "border-success/35 bg-success/10", iconColor: "text-success", Icon: CheckCircle2 },
    warning: { box: "border-warning/35 bg-warning/10", iconColor: "text-warning", Icon: AlertTriangle },
    error: { box: "border-destructive/35 bg-destructive/10", iconColor: "text-destructive", Icon: AlertCircle },
  };
  const cfg = styles[variant] ?? styles.info;
  const Icon = cfg.Icon;

  return (
    <div className={cn("my-3 flex items-start gap-3 rounded-md border p-4", cfg.box)}>
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", cfg.iconColor)} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title && <p className="mb-1 text-sm font-semibold text-foreground">{title}</p>}
        <MarkdownRenderer content={body} className="text-sm [&>p]:my-0.5" />
      </div>
    </div>
  );
}

export function TimelineCard({
  title,
  items,
}: {
  title?: string | null;
  items: TimelineEntry[];
}) {
  if (!items.length) return null;
  return (
    <div className="my-4 rounded-md border border-border bg-surface p-4">
      {title && <h3 className="mb-4 text-sm font-semibold text-foreground">{title}</h3>}
      <div className="relative space-y-4 pl-6 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-px before:bg-border">
        {items.map((item, idx) => (
          <div key={`${item.phase}-${idx}`} className="relative">
            <span
              className={cn(
                "absolute -left-[19px] top-1.5 flex h-3 w-3 rounded-full border-2 border-surface",
                item.status === "completed"
                  ? "bg-success"
                  : item.status === "in_progress"
                    ? "bg-info"
                    : item.status === "blocked"
                      ? "bg-destructive"
                      : "bg-primary"
              )}
            />
            <div className="rounded-sm border border-border bg-elevated p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-sm bg-primary/15 px-2 py-0.5 font-mono text-[11px] font-medium text-primary">
                    {item.phase}
                  </span>
                  <span className="text-sm font-semibold text-foreground">{item.title}</span>
                </div>
                {item.timeframe && (
                  <span className="inline-flex items-center gap-1 text-xs text-secondary">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    {item.timeframe}
                  </span>
                )}
              </div>
              {item.description && (
                <p className="mt-1.5 text-sm text-secondary">{item.description}</p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
