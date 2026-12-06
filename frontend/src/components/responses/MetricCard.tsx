"use client";

import React from "react";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import type { MetricItem } from "@/types/api";
import { cn } from "@/lib/utils";

export function MetricCard({ item }: { item: MetricItem }) {
  const trend = item.trend ?? "none";
  return (
    <div className="rounded-md border border-border bg-elevated p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-secondary">{item.label}</p>
        {item.is_estimated && (
          <span className="rounded-sm border border-warning/30 bg-warning/10 px-1.5 py-0.5 text-[10px] font-medium text-warning">
            Estimated
          </span>
        )}
      </div>
      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
          {item.value}
        </span>
        {item.unit && <span className="text-xs text-secondary">{item.unit}</span>}
      </div>
      {item.delta && (
        <div
          className={cn(
            "mt-1.5 inline-flex items-center gap-1 text-xs font-medium tabular-nums",
            trend === "up"
              ? "text-success"
              : trend === "down"
                ? "text-destructive"
                : "text-secondary"
          )}
        >
          {trend === "up" && <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />}
          {trend === "down" && <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />}
          {trend === "neutral" && <Minus className="h-3.5 w-3.5" aria-hidden="true" />}
          <span>{item.delta}</span>
        </div>
      )}
    </div>
  );
}

export function MetricGrid({ metrics }: { metrics: MetricItem[] }) {
  if (!metrics.length) return null;
  return (
    <div className="my-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {metrics.map((m, idx) => (
        <MetricCard key={`${m.label}-${idx}`} item={m} />
      ))}
    </div>
  );
}
