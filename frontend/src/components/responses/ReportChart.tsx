"use client";

import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, Table2 } from "lucide-react";
import { ResponseErrorBoundary } from "@/components/responses/ResponseErrorBoundary";
import type { ChartBlock } from "@/types/api";

const PALETTE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
];

const TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: "var(--bg-elevated)",
  borderColor: "var(--border-default)",
  borderRadius: "8px",
  color: "var(--text-primary)",
  fontSize: "12px",
};

export function ReportChart({ chart }: { chart: ChartBlock }) {
  const [showTable, setShowTable] = useState(false);

  const { safeData, safeSeries } = useMemo(() => {
    const xKey = chart.x_key || "label";
    const seriesList =
      chart.series.length > 0
        ? chart.series
        : Object.keys(chart.data[0] ?? {})
            .filter((k) => k !== xKey && typeof chart.data[0]?.[k] === "number")
            .slice(0, 6)
            .map((k) => ({ key: k, label: k, unit: chart.unit }));

    const cleanRows = (chart.data ?? [])
      .map((row) => {
        const label = row[xKey] ?? row.label ?? row.name;
        if (label === undefined || label === null) return null;
        const next: Record<string, string | number> = { [xKey]: String(label) };
        let validNums = 0;
        for (const s of seriesList) {
          const num = Number(row[s.key]);
          if (Number.isFinite(num)) {
            next[s.key] = num;
            validNums++;
          }
        }
        return validNums > 0 ? next : null;
      })
      .filter((r): r is Record<string, string | number> => r !== null);

    return { safeData: cleanRows, safeSeries: seriesList };
  }, [chart]);

  if (safeData.length === 0 || safeSeries.length === 0) {
    return null;
  }

  const xKey = chart.x_key || "label";

  return (
    <ResponseErrorBoundary fallbackTitle={`Chart unavailable: ${chart.title}`}>
      <div className="my-4 rounded-md border border-border bg-surface p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" aria-hidden="true" />
              <h4 className="text-sm font-semibold text-foreground">{chart.title}</h4>
              {chart.is_estimated && (
                <span className="rounded-sm border border-warning/30 bg-warning/10 px-1.5 py-0.5 text-[10px] font-medium text-warning">
                  Estimated Data
                </span>
              )}
            </div>
            {chart.unit && (
              <p className="mt-0.5 text-xs text-secondary">Unit: {chart.unit}</p>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowTable((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-elevated px-2.5 py-1 text-xs font-medium text-secondary transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{showTable ? "Chart View" : "Data Table"}</span>
          </button>
        </div>

        {showTable ? (
          <div className="overflow-x-auto rounded-sm border border-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-elevated text-secondary">
                <tr>
                  <th className="px-3 py-2 font-medium">{xKey}</th>
                  {safeSeries.map((s) => (
                    <th key={s.key} className="px-3 py-2 font-medium">
                      {s.label}
                      {s.unit || chart.unit ? ` (${s.unit || chart.unit})` : ""}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono">
                {safeData.map((row, idx) => (
                  <tr key={idx} className="hover:bg-hover/40">
                    <td className="px-3 py-2 font-sans text-foreground">{row[xKey]}</td>
                    {safeSeries.map((s) => (
                      <td key={s.key} className="px-3 py-2 tabular-nums text-foreground">
                        {row[s.key] ?? "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {chart.chart_type === "pie" || chart.chart_type === "donut" ? (
                <PieChart>
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: "12px", color: "var(--text-secondary)" }} />
                  <Pie
                    data={safeData}
                    dataKey={safeSeries[0].key}
                    nameKey={xKey}
                    cx="50%"
                    cy="50%"
                    innerRadius={chart.chart_type === "donut" ? 56 : 0}
                    outerRadius={95}
                    paddingAngle={2}
                  >
                    {safeData.map((_, idx) => (
                      <Cell key={idx} fill={PALETTE[idx % PALETTE.length]} />
                    ))}
                  </Pie>
                </PieChart>
              ) : chart.chart_type === "horizontal_bar" ? (
                <BarChart data={safeData} layout="vertical" margin={{ left: 24, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                  <XAxis type="number" stroke="var(--text-secondary)" fontSize={11} />
                  <YAxis
                    dataKey={xKey}
                    type="category"
                    width={110}
                    stroke="var(--text-secondary)"
                    fontSize={11}
                  />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  {safeSeries.length > 1 && (
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                  )}
                  {safeSeries.map((s, idx) => (
                    <Bar
                      key={s.key}
                      dataKey={s.key}
                      name={s.label}
                      fill={PALETTE[idx % PALETTE.length]}
                      radius={[0, 4, 4, 0]}
                    />
                  ))}
                </BarChart>
              ) : chart.chart_type === "line" ? (
                <LineChart data={safeData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                  <XAxis dataKey={xKey} stroke="var(--text-secondary)" fontSize={11} />
                  <YAxis stroke="var(--text-secondary)" fontSize={11} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  {safeSeries.length > 1 && (
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                  )}
                  {safeSeries.map((s, idx) => (
                    <Line
                      key={s.key}
                      type="monotone"
                      dataKey={s.key}
                      name={s.label}
                      stroke={PALETTE[idx % PALETTE.length]}
                      strokeWidth={2}
                      dot={{ r: 3 }}
                    />
                  ))}
                </LineChart>
              ) : chart.chart_type === "area" ? (
                <AreaChart data={safeData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                  <XAxis dataKey={xKey} stroke="var(--text-secondary)" fontSize={11} />
                  <YAxis stroke="var(--text-secondary)" fontSize={11} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  {safeSeries.length > 1 && (
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                  )}
                  {safeSeries.map((s, idx) => (
                    <Area
                      key={s.key}
                      type="monotone"
                      dataKey={s.key}
                      name={s.label}
                      stroke={PALETTE[idx % PALETTE.length]}
                      fill={PALETTE[idx % PALETTE.length]}
                      fillOpacity={0.22}
                    />
                  ))}
                </AreaChart>
              ) : (
                <BarChart data={safeData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                  <XAxis dataKey={xKey} stroke="var(--text-secondary)" fontSize={11} />
                  <YAxis stroke="var(--text-secondary)" fontSize={11} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  {safeSeries.length > 1 && (
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                  )}
                  {safeSeries.map((s, idx) => (
                    <Bar
                      key={s.key}
                      dataKey={s.key}
                      name={s.label}
                      fill={PALETTE[idx % PALETTE.length]}
                      radius={[4, 4, 0, 0]}
                    />
                  ))}
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        )}

        {chart.caption && (
          <p className="mt-2 text-xs text-secondary">{chart.caption}</p>
        )}
      </div>
    </ResponseErrorBoundary>
  );
}
