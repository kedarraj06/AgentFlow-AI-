"use client";

import React, { useState } from "react";
import { Check, ChevronDown, ChevronRight, Copy } from "lucide-react";
import { ReportBlockRenderer } from "@/components/responses/ReportBlockRenderer";
import { sectionToMarkdown } from "@/lib/richResponse";
import type { ReportSection as ReportSectionType } from "@/types/api";

export function ReportSection({ section }: { section: ReportSectionType }) {
  const [collapsed, setCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopySection = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(sectionToMarkdown(section));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  return (
    <section
      id={section.id}
      className="scroll-mt-20 rounded-md border border-border bg-surface/60 transition-colors"
    >
      <div className="flex items-center justify-between gap-3 border-b border-border/70 px-5 py-3.5">
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          aria-expanded={!collapsed}
          className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4 shrink-0 text-secondary" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-secondary" aria-hidden="true" />
          )}
          {section.emoji && (
            <span className="text-base shrink-0" aria-hidden="true">
              {section.emoji}
            </span>
          )}
          <h2 className="truncate text-lg font-semibold tracking-tight text-foreground">
            {section.title}
          </h2>
        </button>

        <button
          type="button"
          onClick={handleCopySection}
          aria-label={`Copy section ${section.title}`}
          className="inline-flex shrink-0 items-center gap-1 rounded-sm px-2 py-1 text-xs font-medium text-secondary transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
              <span className="text-success">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Copy</span>
            </>
          )}
        </button>
      </div>

      {!collapsed && (
        <div className="space-y-3 px-5 py-4">
          {section.summary && (
            <p className="text-sm font-medium text-secondary">{section.summary}</p>
          )}
          {section.blocks.map((block, idx) => (
            <ReportBlockRenderer key={`${section.id}-blk-${idx}`} block={block} />
          ))}
        </div>
      )}
    </section>
  );
}
