"use client";

import React, { useEffect, useId, useMemo, useState } from "react";
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  type Edge,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ArrowRight, GitBranch } from "lucide-react";
import { useTheme } from "@/components/providers";
import { ResponseErrorBoundary } from "@/components/responses/ResponseErrorBoundary";
import { StatusBadge } from "@/components/ui/primitives";
import { formatDurationMs } from "@/lib/utils";
import type { AgentOutput, DiagramBlock } from "@/types/api";

function buildMermaidFromGraph(diagram: DiagramBlock): string | null {
  if (diagram.mermaid_code && diagram.mermaid_code.trim()) {
    return diagram.mermaid_code.trim();
  }
  if (!diagram.nodes.length) return null;
  const lines = ["flowchart LR"];
  for (const n of diagram.nodes) {
    const cleanLabel = n.label.replace(/"/g, "'");
    lines.push(`  ${n.id}["${cleanLabel}"]`);
  }
  for (const e of diagram.edges) {
    if (e.label) {
      lines.push(`  ${e.source} -->|${e.label.replace(/\|/g, "/")}| ${e.target}`);
    } else {
      lines.push(`  ${e.source} --> ${e.target}`);
    }
  }
  return lines.join("\n");
}

function StructuredDiagramFallback({ diagram }: { diagram: DiagramBlock }) {
  if (diagram.nodes.length > 0) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {diagram.nodes.map((node, idx) => (
          <React.Fragment key={node.id}>
            <div className="rounded-sm border border-border bg-elevated px-3 py-2 text-xs">
              <p className="font-semibold text-foreground">{node.label}</p>
              {node.role && <p className="font-mono text-[11px] text-secondary">{node.role}</p>}
            </div>
            {idx < diagram.nodes.length - 1 && (
              <ArrowRight className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
            )}
          </React.Fragment>
        ))}
      </div>
    );
  }
  if (diagram.mermaid_code) {
    return (
      <pre className="overflow-x-auto rounded-sm border border-border bg-elevated p-3 font-mono text-xs text-secondary">
        {diagram.mermaid_code}
      </pre>
    );
  }
  return null;
}

export function WorkflowDiagram({ diagram }: { diagram: DiagramBlock }) {
  const { theme } = useTheme();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [svgMarkup, setSvgMarkup] = useState<string | null>(null);
  const [renderFailed, setRenderFailed] = useState(false);

  const mermaidSrc = useMemo(() => buildMermaidFromGraph(diagram), [diagram]);

  useEffect(() => {
    let cancelled = false;
    if (!mermaidSrc) {
      setSvgMarkup(null);
      return;
    }

    async function renderMermaid() {
      try {
        const mermaidMod = await import("mermaid");
        const mermaid = mermaidMod.default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: theme === "light" ? "default" : "dark",
          flowchart: { useMaxWidth: true, htmlLabels: false },
        });
        const valid = await mermaid.parse(mermaidSrc!, { suppressErrors: true });
        if (!valid) {
          if (!cancelled) setRenderFailed(true);
          return;
        }
        const { svg } = await mermaid.render(`af_mmd_${uid}`, mermaidSrc!);
        if (!cancelled) {
          setSvgMarkup(svg);
          setRenderFailed(false);
        }
      } catch {
        if (!cancelled) setRenderFailed(true);
      }
    }

    renderMermaid();
    return () => {
      cancelled = true;
    };
  }, [mermaidSrc, theme, uid]);

  return (
    <ResponseErrorBoundary fallbackTitle={`Diagram: ${diagram.title}`}>
      <div className="my-4 rounded-md border border-border bg-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-primary" aria-hidden="true" />
            <h4 className="text-sm font-semibold text-foreground">{diagram.title}</h4>
          </div>
          <span className="rounded-sm border border-border bg-elevated px-2 py-0.5 font-mono text-[10px] uppercase text-secondary">
            {diagram.diagram_type.replace(/_/g, " ")}
          </span>
        </div>

        {svgMarkup && !renderFailed ? (
          <div
            className="overflow-x-auto rounded-sm border border-border bg-elevated p-3 [&_svg]:mx-auto [&_svg]:max-w-full"
            // Mermaid rendered strictly with securityLevel: 'strict' and htmlLabels: false
            dangerouslySetInnerHTML={{ __html: svgMarkup }}
          />
        ) : (
          <StructuredDiagramFallback diagram={diagram} />
        )}

        {diagram.caption && (
          <p className="mt-2 text-xs text-secondary">{diagram.caption}</p>
        )}
      </div>
    </ResponseErrorBoundary>
  );
}

/**
 * Interactive @xyflow/react execution graph reflecting real AgentOutput steps and dependencies.
 */
export function ExecutionDagGraph({
  steps,
  selectedStepKey,
  onSelectStep,
}: {
  steps: AgentOutput[];
  selectedStepKey?: string | null;
  onSelectStep?: (stepKey: string) => void;
}) {
  const { nodes, edges } = useMemo(() => {
    if (!steps.length) return { nodes: [] as Node[], edges: [] as Edge[] };

    // Topological depth computation so parallel steps align in columns cleanly
    const byKey = new Map(steps.map((s) => [s.step_key, s]));
    const depthCache = new Map<string, number>();

    const getDepth = (key: string, seen = new Set<string>()): number => {
      if (depthCache.has(key)) return depthCache.get(key)!;
      if (seen.has(key)) return 0;
      seen.add(key);
      const step = byKey.get(key);
      if (!step || !step.depends_on.length) {
        depthCache.set(key, 0);
        return 0;
      }
      const maxParent = Math.max(
        ...step.depends_on.map((dep) => getDepth(dep, new Set(seen)))
      );
      const d = maxParent + 1;
      depthCache.set(key, d);
      return d;
    };

    const rowCounts = new Map<number, number>();
    const builtNodes: Node[] = steps.map((step) => {
      const col = getDepth(step.step_key);
      const row = rowCounts.get(col) ?? 0;
      rowCounts.set(col, row + 1);

      const isSelected = selectedStepKey === step.step_key;
      const borderColor =
        step.status === "completed"
          ? "var(--status-success)"
          : step.status === "failed"
            ? "var(--status-error)"
            : step.status === "waiting_for_approval"
              ? "var(--status-warning)"
              : step.status === "running"
                ? "var(--status-info)"
                : "var(--border-default)";

      return {
        id: step.step_key,
        position: { x: 40 + col * 290, y: 40 + row * 135 },
        data: {
          label: (
            <div className="space-y-1.5 text-left">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-foreground">
                  {step.title}
                </span>
                <StatusBadge status={step.status} />
              </div>
              <div className="flex items-center justify-between font-mono text-[10px] text-secondary">
                <span className="truncate">
                  {step.agent_name_snapshot} ({step.agent_role_snapshot})
                </span>
                <span className="tabular-nums">{formatDurationMs(step.duration_ms)}</span>
              </div>
            </div>
          ),
        },
        style: {
          background: isSelected ? "var(--bg-elevated)" : "var(--bg-surface)",
          color: "var(--text-primary)",
          border: `1.5px solid ${isSelected ? "var(--accent-primary)" : borderColor}`,
          borderRadius: "10px",
          padding: "10px 12px",
          width: 245,
        },
      };
    });

    const builtEdges: Edge[] = steps.flatMap((step) =>
      step.depends_on.map((dep) => ({
        id: `${dep}->${step.step_key}`,
        source: dep,
        target: step.step_key,
        animated: step.status === "running",
        style: { stroke: "var(--accent-secondary)", strokeWidth: 1.75 },
      }))
    );

    return { nodes: builtNodes, edges: builtEdges };
  }, [steps, selectedStepKey]);

  if (!steps.length) {
    return (
      <div className="rounded-md border border-border bg-elevated p-8 text-center text-sm text-secondary">
        Workflow graph will appear once execution steps initialize.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="hidden h-[440px] overflow-hidden rounded-md border border-border bg-surface md:block">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodeClick={(_evt, node) => onSelectStep?.(node.id)}
          fitView
          nodesDraggable={false}
          nodesConnectable={false}
        >
          <Background color="var(--border-default)" gap={18} />
          <Controls />
          <MiniMap nodeColor="var(--accent-primary)" maskColor="rgba(9, 9, 11, 0.45)" />
        </ReactFlow>
      </div>

      {/* Responsive mobile dependency list */}
      <div className="space-y-2 md:hidden">
        {steps.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => onSelectStep?.(s.step_key)}
            className="w-full rounded-md border border-border bg-surface p-3 text-left"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground">{s.title}</span>
              <StatusBadge status={s.status} />
            </div>
            <p className="mt-1 font-mono text-xs text-secondary">
              {s.agent_name_snapshot} ({s.agent_role_snapshot}) · {formatDurationMs(s.duration_ms)}
              {s.depends_on.length > 0 ? ` · after [${s.depends_on.join(", ")}]` : ""}
            </p>
          </button>
        ))}
      </div>
    </div>
  );
}
