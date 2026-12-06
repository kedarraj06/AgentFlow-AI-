"use client";

import React from "react";
import { CheckCircle2, ExternalLink, Link2 } from "lucide-react";
import { sanitizeSafeHttpUrl } from "@/lib/richResponse";
import type { SourceCitation as SourceCitationType } from "@/types/api";
import { formatRelativeDate } from "@/lib/utils";

export function SourceCitationCard({ source }: { source: SourceCitationType }) {
  const safeUrl = sanitizeSafeHttpUrl(source.url);
  return (
    <div className="flex flex-col justify-between rounded-md border border-border bg-elevated p-3.5 transition-colors hover:bg-hover/40">
      <div>
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-medium text-foreground line-clamp-2">{source.title}</p>
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[10px] font-medium ${
              source.verified
                ? "border-success/30 bg-success/10 text-success"
                : "border-warning/30 bg-warning/10 text-warning"
            }`}
          >
            {source.verified ? (
              <>
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                Verified Retrieval
              </>
            ) : (
              <>
                <Link2 className="h-3 w-3" aria-hidden="true" />
                Cited Link
              </>
            )}
          </span>
        </div>

        <p className="mt-1 text-xs text-secondary">
          {source.publisher}
          {source.retrieved_at ? ` · Retrieved ${formatRelativeDate(source.retrieved_at)}` : ""}
        </p>

        {source.snippet && (
          <p className="mt-2 line-clamp-2 text-xs text-secondary">{source.snippet}</p>
        )}
      </div>

      {safeUrl && (
        <a
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex items-center gap-1 truncate text-xs font-medium text-primary hover:underline"
        >
          <span className="truncate">{safeUrl}</span>
          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

export function SourcesList({ sources }: { sources: SourceCitationType[] }) {
  if (!sources.length) return null;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {sources.map((src) => (
        <SourceCitationCard key={src.id} source={src} />
      ))}
    </div>
  );
}
