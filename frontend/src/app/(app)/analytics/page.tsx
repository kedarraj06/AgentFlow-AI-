"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, EmptyState, ErrorState, Select, Skeleton } from "@/components/ui/primitives";
import { formatDurationMs, formatTokens, formatUsd } from "@/lib/utils";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";

export default function AnalyticsPage() {
  const [days, setDays] = useState(30);

  const overviewQuery = useQuery({
    queryKey: ["analytics", "overview"],
    queryFn: api.getAnalyticsOverview,
  });

  const usageQuery = useQuery({
    queryKey: ["analytics", "usage", days],
    queryFn: () => api.getAnalyticsUsage(days),
  });

  const overview = overviewQuery.data;
  const usage = usageQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Usage & Cost Analytics"
        description="Real token consumption, execution throughput, and estimated Gemini API costs across your workspace."
        actions={
          <div className="w-36">
            <Select
              aria-label="Analytics timeframe"
              value={String(days)}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
            </Select>
          </div>
        }
      />

      <Card className="border-info/30 bg-info/10 px-4 py-3 text-xs text-foreground">
        <strong>Cost Disclaimer:</strong> Monetary figures shown below are{" "}
        <strong>estimated API costs</strong> derived from persisted token counts and configurable
        pricing tables. Check your Google Cloud / AI Studio billing console for authoritative invoices.
      </Card>

      {(overviewQuery.isError || usageQuery.isError) && (
        <ErrorState
          message={
            ((overviewQuery.error || usageQuery.error) as ApiError)?.message ||
            "Failed to load analytics."
          }
          onRetry={() => {
            overviewQuery.refetch();
            usageQuery.refetch();
          }}
        />
      )}

      {overviewQuery.isPending ? (
        <div className="grid gap-4 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="p-4">
            <p className="text-xs text-secondary">Total Runs</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {overview?.total_executions ?? 0}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-secondary">Success Rate</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{overview?.success_rate ?? 0}%</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-secondary">Average Duration</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {formatDurationMs(overview?.avg_duration_ms)}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-secondary">Estimated Total Cost</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {formatUsd(overview?.total_estimated_cost_usd)}
            </p>
          </Card>
        </div>
      )}

      {usageQuery.isPending ? (
        <Skeleton className="h-80 w-full" />
      ) : (usage?.daily.length ?? 0) === 0 ? (
        <EmptyState
          title="No usage data in this period"
          description="Run workflows to populate daily token consumption and cost trend visualizations."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="p-5">
            <h2 className="mb-4 text-sm font-semibold text-foreground">
              Daily Token Consumption
            </h2>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={usage?.daily ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                  <XAxis dataKey="date" stroke="var(--text-secondary)" fontSize={11} />
                  <YAxis stroke="var(--text-secondary)" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--bg-elevated)",
                      borderColor: "var(--border-default)",
                      color: "var(--text-primary)",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="input_tokens"
                    stackId="1"
                    stroke="var(--chart-2)"
                    fill="var(--chart-2)"
                    fillOpacity={0.35}
                    name="Input Tokens"
                  />
                  <Area
                    type="monotone"
                    dataKey="output_tokens"
                    stackId="1"
                    stroke="var(--chart-1)"
                    fill="var(--chart-1)"
                    fillOpacity={0.5}
                    name="Output Tokens"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="mb-4 text-sm font-semibold text-foreground">
              Daily Workflow Executions
            </h2>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={usage?.daily ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                  <XAxis dataKey="date" stroke="var(--text-secondary)" fontSize={11} />
                  <YAxis stroke="var(--text-secondary)" fontSize={11} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--bg-elevated)",
                      borderColor: "var(--border-default)",
                      color: "var(--text-primary)",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Bar
                    dataKey="executions"
                    fill="var(--chart-1)"
                    radius={[4, 4, 0, 0]}
                    name="Runs"
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>
      )}

      {/* Model Breakdown Table */}
      <Card className="overflow-x-auto p-5">
        <h2 className="mb-3 text-base font-semibold text-foreground">Usage by Model</h2>
        {(usage?.by_model.length ?? 0) === 0 ? (
          <p className="text-sm text-secondary">No model usage records yet.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs text-secondary">
              <tr>
                <th className="py-2 pr-4 font-medium">Provider</th>
                <th className="py-2 pr-4 font-medium">Model</th>
                <th className="py-2 pr-4 font-medium">LLM Calls</th>
                <th className="py-2 pr-4 font-medium">Input Tokens</th>
                <th className="py-2 pr-4 font-medium">Output Tokens</th>
                <th className="py-2 font-medium">Estimated Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono text-xs">
              {usage?.by_model.map((m) => (
                <tr key={`${m.provider}-${m.model_name}`}>
                  <td className="py-2.5 pr-4">{m.provider}</td>
                  <td className="py-2.5 pr-4 text-foreground">{m.model_name}</td>
                  <td className="py-2.5 pr-4 tabular-nums">{m.calls}</td>
                  <td className="py-2.5 pr-4 tabular-nums">{formatTokens(m.input_tokens)}</td>
                  <td className="py-2.5 pr-4 tabular-nums">{formatTokens(m.output_tokens)}</td>
                  <td className="py-2.5 tabular-nums text-foreground">
                    {formatUsd(m.estimated_cost_usd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
