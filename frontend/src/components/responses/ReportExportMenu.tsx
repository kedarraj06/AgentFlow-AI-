"use client";

import React, { useState } from "react";
import { Check, Copy, Download, FileCode2, FileSpreadsheet, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";
import { richResponseToMarkdown } from "@/lib/richResponse";
import type { RichResponse } from "@/types/api";

export interface ReportExportMenuProps {
  executionId?: string | null;
  canServerExport?: boolean;
  report: RichResponse;
}

export function ReportExportMenu({
  executionId,
  canServerExport = false,
  report,
}: ReportExportMenuProps) {
  const [copied, setCopied] = useState(false);
  const [loadingFmt, setLoadingFmt] = useState<"pdf" | "docx" | "xlsx" | "csv" | "md" | "json" | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const handleCopyAll = async () => {
    try {
      await navigator.clipboard.writeText(richResponseToMarkdown(report));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setFeedback({ type: "error", text: "Clipboard access denied by browser." });
    }
  };

  const handleExport = async (format: "pdf" | "docx" | "xlsx" | "csv" | "md" | "json") => {
    if (!executionId || !canServerExport) {
      // Local fallback for md/json if no executionId
      if (format === "md" || format === "json") {
        const content =
          format === "md" ? richResponseToMarkdown(report) : JSON.stringify(report, null, 2);
        const blob = new Blob([content], {
          type: format === "md" ? "text/markdown;charset=utf-8" : "application/json;charset=utf-8",
        });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `agentflow-report.${format}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => window.URL.revokeObjectURL(url), 1500);
        return;
      }
      return;
    }

    setLoadingFmt(format);
    setFeedback(null);
    try {
      const filename = await api.exportExecutionReport(executionId, format);
      setFeedback({ type: "success", text: `Downloaded ${filename}` });
      window.setTimeout(() => setFeedback(null), 3500);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? `${err.message} (${err.requestId})`
          : "Export failed. Please try again.";
      setFeedback({ type: "error", text: msg });
    } finally {
      setLoadingFmt(null);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" onClick={handleCopyAll}>
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
              <span className="text-success">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copy Answer</span>
            </>
          )}
        </Button>

        {executionId && canServerExport && (
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={loadingFmt !== null}
              onClick={() => handleExport("pdf")}
            >
              {loadingFmt === "pdf" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              )}
              <span>Download PDF</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              disabled={loadingFmt !== null}
              onClick={() => handleExport("docx")}
            >
              {loadingFmt === "docx" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileText className="h-3.5 w-3.5 text-info" aria-hidden="true" />
              )}
              <span>Download Word</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              disabled={loadingFmt !== null}
              onClick={() => handleExport("xlsx")}
            >
              {loadingFmt === "xlsx" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5 text-success" aria-hidden="true" />
              )}
              <span>Excel</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              disabled={loadingFmt !== null}
              onClick={() => handleExport("csv")}
            >
              {loadingFmt === "csv" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />
              )}
              <span>CSV</span>
            </Button>
          </>
        )}

        <Button
          variant="ghost"
          size="sm"
          disabled={loadingFmt !== null}
          onClick={() => handleExport("md")}
          title="Download Markdown (.md)"
        >
          {loadingFmt === "md" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">.md</span>
        </Button>

        <Button
          variant="ghost"
          size="sm"
          disabled={loadingFmt !== null}
          onClick={() => handleExport("json")}
          title="Download Canonical JSON (.json)"
        >
          {loadingFmt === "json" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">.json</span>
        </Button>
      </div>

      {feedback && (
        <p
          role="status"
          className={`text-xs ${
            feedback.type === "error" ? "text-destructive" : "text-success"
          }`}
        >
          {feedback.text}
        </p>
      )}
    </div>
  );
}
