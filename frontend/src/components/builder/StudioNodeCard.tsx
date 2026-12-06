"use client";

import React from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Code2,
  Copy,
  FileOutput,
  FileSpreadsheet,
  FileText,
  GitBranch,
  Globe,
  Loader2,
  Mail,
  MessageSquare,
  PauseCircle,
  Plug,
  ShieldCheck,
  Trash2,
  XCircle,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  CATEGORY_META,
  formatEdgeLabel,
  getNodeOperationSubtitle,
  hasNodeConfigWarning,
  inferCategoryFromNodeType,
  type StudioNodeData,
} from "./types";

function NodeGlyph({ nodeType, category }: { nodeType: string; category: string }) {
  if (nodeType === "trigger.google_form" || nodeType === "integration.google_forms") {
    return <FileText className="h-4 w-4" aria-hidden="true" />;
  }
  if (nodeType === "integration.google_sheets") {
    return <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />;
  }
  if (nodeType === "integration.gmail") {
    return <Mail className="h-4 w-4" aria-hidden="true" />;
  }
  if (nodeType === "integration.slack" || nodeType === "integration.telegram") {
    return <MessageSquare className="h-4 w-4" aria-hidden="true" />;
  }
  if (nodeType === "integration.http_request") {
    return <Globe className="h-4 w-4" aria-hidden="true" />;
  }

  switch (category) {
    case "trigger":
      return <Zap className="h-4 w-4" aria-hidden="true" />;
    case "ai_agent":
      return <Bot className="h-4 w-4" aria-hidden="true" />;
    case "logic":
      return <GitBranch className="h-4 w-4" aria-hidden="true" />;
    case "code":
      return <Code2 className="h-4 w-4" aria-hidden="true" />;
    case "integration":
      return <Plug className="h-4 w-4" aria-hidden="true" />;
    case "approval":
      return <ShieldCheck className="h-4 w-4" aria-hidden="true" />;
    default:
      return <FileOutput className="h-4 w-4" aria-hidden="true" />;
  }
}

function StatusIndicator({ status, warning }: { status?: string; warning: string | null }) {
  if (status) {
    const st = status.toLowerCase();
    if (st === "completed")
      return <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" aria-label="Completed" />;
    if (st === "running")
      return <Loader2 className="h-3.5 w-3.5 animate-spin text-info shrink-0" aria-label="Running" />;
    if (st === "waiting_for_approval")
      return <PauseCircle className="h-3.5 w-3.5 text-warning shrink-0" aria-label="Waiting approval" />;
    if (st === "failed")
      return <XCircle className="h-3.5 w-3.5 text-destructive shrink-0" aria-label="Failed" />;
  }
  if (warning) {
    return (
      <span title={warning} aria-label={warning}>
        <AlertTriangle className="h-3.5 w-3.5 text-warning shrink-0" />
      </span>
    );
  }
  return null;
}

function StudioNodeCardInner({ data, selected }: NodeProps) {
  const nd = data as StudioNodeData;
  const category = inferCategoryFromNodeType(nd.nodeType || "ai.agent");
  const meta = CATEGORY_META[category] ?? CATEGORY_META.ai_agent;
  const ports =
    Array.isArray(nd.outputPorts) && nd.outputPorts.length > 0 ? nd.outputPorts : ["default"];
  const isTrigger = category === "trigger";
  const subtitle = getNodeOperationSubtitle(nd);
  const configWarning = hasNodeConfigWarning(nd);
  const status = nd.executionStatus?.toLowerCase();

  return (
    <div
      className={cn(
        "group relative w-[224px] rounded-lg border bg-surface shadow-sm transition-all duration-150",
        selected
          ? "border-primary ring-2 ring-primary/25 shadow-md"
          : status === "running"
            ? cn("border-info ring-2 ring-info/20")
            : status === "failed"
              ? "border-destructive/70"
              : status === "waiting_for_approval"
                ? "border-warning/70"
                : status === "skipped"
                  ? "border-border opacity-55"
                  : "border-border hover:border-primary/50"
      )}
    >
      {!isTrigger && (
        <Handle
          type="target"
          position={Position.Left}
          className="!-left-1.5 !h-3 !w-3 !border-2 !border-surface !bg-secondary group-hover:!bg-primary transition-colors"
        />
      )}

      {/* Subtle hover/selected quick actions */}
      <div
        className={cn(
          "absolute -top-3 right-2 z-10 flex items-center gap-0.5 rounded-sm border border-border bg-surface px-1 py-0.5 opacity-0 shadow-sm transition-opacity group-hover:opacity-100",
          selected && "opacity-100"
        )}
      >
        {nd.onDuplicateNode && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              nd.onDuplicateNode?.(nd.stepKey);
            }}
            className="rounded-xs p-0.5 text-secondary hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            title="Duplicate node (Ctrl+D)"
            aria-label={`Duplicate ${nd.title}`}
          >
            <Copy className="h-3 w-3" />
          </button>
        )}
        {nd.onDeleteNode && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              nd.onDeleteNode?.(nd.stepKey);
            }}
            className="rounded-xs p-0.5 text-secondary hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-destructive"
            title="Delete node (Del)"
            aria-label={`Delete ${nd.title}`}
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}
      </div>

      {/* Main Neutral Card Body */}
      <div className="flex items-center gap-3 px-3.5 py-3">
        <div
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border/60",
            meta.iconBg,
            meta.iconText
          )}
        >
          <NodeGlyph nodeType={nd.nodeType} category={category} />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1.5">
            <span className="truncate text-[13px] font-semibold text-foreground leading-tight">
              {nd.title}
            </span>
            <StatusIndicator status={nd.executionStatus} warning={configWarning} />
          </div>
          <p className="mt-0.5 truncate text-[12px] text-secondary leading-tight">
            {subtitle}
          </p>
        </div>
      </div>

      {/* Compact badge strip only for approval gate or multi-branch handles */}
      {(nd.requiresApproval || ports.length > 1) && (
        <div className="flex items-center justify-between gap-2 border-t border-border/60 px-3 py-1.5 text-[11px]">
          {nd.requiresApproval ? (
            <span className="inline-flex items-center gap-1 font-medium text-warning">
              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
              Approval gate
            </span>
          ) : (
            <span className="text-muted">Branches</span>
          )}

          {ports.length > 1 && (
            <div className="flex items-center gap-1.5">
              {ports.map((p) => (
                <span
                  key={p}
                  className="rounded-sm bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-secondary"
                >
                  {formatEdgeLabel(p) ?? p}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Right output handles */}
      {ports.length === 1 ? (
        <Handle
          type="source"
          id={ports[0] === "default" ? undefined : ports[0]}
          position={Position.Right}
          className="!-right-1.5 !h-3 !w-3 !border-2 !border-surface !bg-primary"
        />
      ) : (
        ports.map((port, idx) => {
          const topPct = 28 + ((idx + 1) / (ports.length + 1)) * 56;
          return (
            <Handle
              key={port}
              type="source"
              id={port}
              position={Position.Right}
              style={{ top: `${topPct}%` }}
              className="!-right-1.5 !h-3 !w-3 !border-2 !border-surface !bg-warning"
            />
          );
        })
      )}
    </div>
  );
}

export const StudioNodeCard = React.memo(StudioNodeCardInner);
