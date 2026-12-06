"use client";

import React from "react";
import { MarkdownRenderer } from "@/components/responses/MarkdownRenderer";
import type { ComparisonRow } from "@/types/api";

export function ReportTable({
  caption,
  headers,
  rows,
}: {
  caption?: string | null;
  headers: string[];
  rows: string[][];
}) {
  if (!headers.length) return null;
  return (
    <div className="my-4 overflow-hidden rounded-md border border-border bg-surface">
      {caption && (
        <div className="border-b border-border bg-elevated px-4 py-2 text-xs font-medium text-secondary">
          {caption}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="border-b border-border bg-elevated text-xs font-semibold uppercase tracking-wider text-secondary">
            <tr>
              {headers.map((h, i) => (
                <th key={i} className="px-4 py-2.5">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row, rIdx) => (
              <tr key={rIdx} className="hover:bg-hover/40">
                {headers.map((_, cIdx) => (
                  <td key={cIdx} className="px-4 py-2.5 align-top text-foreground/95">
                    <MarkdownRenderer
                      content={row[cIdx] ?? ""}
                      className="text-sm [&>p]:my-0"
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ComparisonTable({
  title,
  columns,
  rows,
}: {
  title?: string | null;
  columns: string[];
  rows: ComparisonRow[];
}) {
  return (
    <ReportTable
      caption={title}
      headers={["Aspect", ...columns]}
      rows={rows.map((r) => [r.aspect, ...r.values])}
    />
  );
}
