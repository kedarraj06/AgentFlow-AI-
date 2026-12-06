"use client";

import React, { useCallback, useState } from "react";
import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  addEdge,
  useReactFlow,
  useViewport,
  type Connection,
  type Edge,
  type Node,
  type OnEdgesChange,
  type OnNodesChange,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  LayoutGrid,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Redo2,
  Scan,
  Sparkles,
  Undo2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { UniversalNodeSpec } from "@/types/api";
import { StudioNodeCard } from "./StudioNodeCard";
import { formatEdgeLabel, type StudioNodeData } from "./types";

const NODE_TYPES = {
  studioNode: StudioNodeCard,
};

function FloatingZoomBar() {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  const { zoom } = useViewport();
  const pct = Math.round((zoom || 1) * 100);

  return (
    <div className="flex items-center gap-0.5 rounded-md border border-border bg-surface/95 px-1.5 py-1 shadow-sm backdrop-blur">
      <button
        type="button"
        onClick={() => zoomOut({ duration: 150 })}
        className="rounded-sm p-1 text-secondary hover:bg-hover hover:text-foreground"
        title="Zoom out"
        aria-label="Zoom out"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <span className="min-w-[42px] text-center font-mono text-[11px] font-medium tabular-nums text-foreground">
        {pct}%
      </span>
      <button
        type="button"
        onClick={() => zoomIn({ duration: 150 })}
        className="rounded-sm p-1 text-secondary hover:bg-hover hover:text-foreground"
        title="Zoom in"
        aria-label="Zoom in"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
      <div className="mx-0.5 h-4 w-px bg-border" />
      <button
        type="button"
        onClick={() => fitView({ padding: 0.22, duration: 220 })}
        className="rounded-sm p-1 text-secondary hover:bg-hover hover:text-foreground"
        title="Fit workflow to screen"
        aria-label="Fit view"
      >
        <Scan className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function StudioCanvas({
  nodes,
  edges,
  onNodesChange,
  onEdgesChange,
  setEdges,
  onSelectNode,
  onDropNodeSpec,
  onOpenLibrary,
  libraryOpen,
  onToggleCopilot,
  copilotOpen,
  focusMode,
  onToggleFocusMode,
  onAutoLayout,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
}: {
  nodes: Node<StudioNodeData>[];
  edges: Edge[];
  onNodesChange: OnNodesChange<Node<StudioNodeData>>;
  onEdgesChange: OnEdgesChange<Edge>;
  setEdges: React.Dispatch<React.SetStateAction<Edge[]>>;
  onSelectNode: (stepKey: string | null) => void;
  onDropNodeSpec: (spec: UniversalNodeSpec, position: { x: number; y: number }) => void;
  onOpenLibrary: () => void;
  libraryOpen: boolean;
  onToggleCopilot: () => void;
  copilotOpen: boolean;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  onAutoLayout: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}) {
  const { screenToFlowPosition } = useReactFlow();
  const [showMinimap, setShowMinimap] = useState(true);

  const onConnect = useCallback(
    (conn: Connection) => {
      const label = formatEdgeLabel(conn.sourceHandle);
      setEdges((eds) =>
        addEdge(
          {
            ...conn,
            label,
            type: "smoothstep",
            animated: true,
            style: {
              stroke:
                label === "False" || label === "Cold"
                  ? "var(--text-muted)"
                  : "var(--accent-primary)",
              strokeWidth: 1.75,
            },
            labelStyle: { fill: "var(--text-primary)", fontSize: 11, fontWeight: 600 },
            labelBgStyle: { fill: "var(--bg-surface)", fillOpacity: 0.95 },
            labelBgPadding: [4, 2] as [number, number],
            labelBgBorderRadius: 4,
          },
          eds
        )
      );
    },
    [setEdges]
  );

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const raw = e.dataTransfer.getData("application/agentflow-node");
      if (!raw) return;
      try {
        const spec = JSON.parse(raw) as UniversalNodeSpec;
        const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
        onDropNodeSpec(spec, pos);
      } catch {
        // ignore invalid drag payload
      }
    },
    [screenToFlowPosition, onDropNodeSpec]
  );

  return (
    <div className="relative flex-1 min-h-0 min-w-0 h-full w-full bg-background">
      {/* Top-Left Floating Action Pill: Add Node + History + Auto Layout */}
      <div className="absolute left-3 top-3 z-20 flex items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenLibrary}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium shadow-sm transition-colors",
            libraryOpen
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-surface/95 text-foreground hover:bg-hover"
          )}
          title="Add Node (Shift+A)"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add node</span>
        </button>

        <div className="flex items-center gap-0.5 rounded-md border border-border bg-surface/95 p-0.5 shadow-sm backdrop-blur">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="rounded-sm p-1.5 text-secondary hover:bg-hover hover:text-foreground disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
            className="rounded-sm p-1.5 text-secondary hover:bg-hover hover:text-foreground disabled:opacity-40"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <div className="mx-0.5 h-4 w-px bg-border" />
          <button
            type="button"
            onClick={onAutoLayout}
            title="Auto-layout workflow"
            className="inline-flex items-center gap-1 rounded-sm px-2 py-1 text-xs font-medium text-secondary hover:bg-hover hover:text-foreground"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Layout</span>
          </button>
        </div>
      </div>

      {/* Top-Right Floating Pill: AI Copilot & Focus Mode */}
      <div className="absolute right-3 top-3 z-20 flex items-center gap-1.5">
        <button
          type="button"
          onClick={onToggleCopilot}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium shadow-sm transition-colors",
            copilotOpen
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-surface/95 text-foreground hover:bg-hover"
          )}
          title="Toggle AI Workflow Copilot"
        >
          <Sparkles className="h-3.5 w-3.5 text-primary" />
          <span>AI Copilot</span>
        </button>

        <button
          type="button"
          onClick={onToggleFocusMode}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium shadow-sm transition-colors",
            focusMode
              ? "border-primary/40 bg-primary/15 text-primary hover:bg-primary/25"
              : "border-border bg-surface/95 text-secondary hover:bg-hover hover:text-foreground"
          )}
          title={focusMode ? "Exit Focus Mode (F)" : "Focus Mode (F)"}
        >
          {focusMode ? (
            <>
              <Minimize2 className="h-3.5 w-3.5" />
              <span>Exit Focus</span>
            </>
          ) : (
            <>
              <Maximize2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Focus</span>
            </>
          )}
        </button>
      </div>

      {/* Bottom-Left Floating Zoom Toolbar */}
      <div className="absolute bottom-3 left-3 z-20">
        <FloatingZoomBar />
      </div>

      {/* Bottom-Right Compact MiniMap Toggle */}
      <div className="hidden md:block absolute bottom-3 right-3 z-20">
        <button
          type="button"
          onClick={() => setShowMinimap((m) => !m)}
          className="mb-1.5 ml-auto flex items-center gap-1 rounded-sm border border-border bg-surface/95 px-2 py-0.5 text-[10px] font-medium text-secondary shadow-sm hover:text-foreground"
          title={showMinimap ? "Hide minimap" : "Show minimap"}
        >
          <MapIcon className="h-3 w-3" />
          <span>{showMinimap ? "Hide map" : "Map"}</span>
        </button>
      </div>

      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onNodeClick={(_, node) => onSelectNode(node.id)}
        onPaneClick={() => onSelectNode(null)}
        snapToGrid
        snapGrid={[16, 16]}
        deleteKeyCode={["Backspace", "Delete"]}
        fitView
        fitViewOptions={{ padding: 0.25 }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1.2}
          color="var(--border-default)"
        />
        {showMinimap && (
          <MiniMap
            pannable
            zoomable
            className="!hidden md:!block !bottom-10 !right-3"
            style={{ width: 144, height: 92 }}
            nodeColor="var(--accent-primary)"
            nodeStrokeWidth={2}
          />
        )}
      </ReactFlow>
    </div>
  );
}
