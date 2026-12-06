"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ReactFlowProvider, useEdgesState, useNodesState, type Edge, type Node } from "@xyflow/react";
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  MoreHorizontal,
  Play,
  Save,
  Trash2,
} from "lucide-react";
import { AiWorkflowAssistantDrawer } from "@/components/builder/AiWorkflowAssistantDrawer";
import { NodeInspectorPanel } from "@/components/builder/NodeInspectorPanel";
import { NodeLibrarySidebar } from "@/components/builder/NodeLibrarySidebar";
import { StudioCanvas } from "@/components/builder/StudioCanvas";
import { StudioExecutionDrawer } from "@/components/builder/StudioExecutionDrawer";
import {
  formatEdgeLabel,
  getDefaultPortsForNode,
  type StudioNodeData,
} from "@/components/builder/types";
import {
  Button,
  Card,
  ConfirmationDialog,
  ErrorState,
  Input,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
} from "@/components/ui/primitives";
import { cn, formatRelativeDate, formatTokens } from "@/lib/utils";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";
import type { UniversalNodeSpec, WorkflowMode, WorkflowStepInput } from "@/types/api";

interface GraphSnapshot {
  nodes: Node<StudioNodeData>[];
  edges: Edge[];
}

type StudioTab = "editor" | "executions" | "settings";

export default function VisualWorkflowBuilderPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();

  const wfQuery = useQuery({
    queryKey: ["workflows", id],
    queryFn: () => api.getWorkflow(id),
    enabled: Boolean(id),
  });
  const nodesCatalogQuery = useQuery({
    queryKey: ["universal-nodes"],
    queryFn: () => api.listUniversalNodes(),
  });
  const agentsQuery = useQuery({
    queryKey: ["agents", "active"],
    queryFn: () => api.listAgents({ is_active: true, limit: 100 }),
  });
  const connectionsQuery = useQuery({
    queryKey: ["integrations", "list"],
    queryFn: () => api.listIntegrations(),
  });
  const triggersQuery = useQuery({
    queryKey: ["triggers", id],
    queryFn: () => api.listTriggers(id),
    enabled: Boolean(id),
  });
  const wfExecutionsQuery = useQuery({
    queryKey: ["executions", "byWorkflow", id],
    queryFn: () => api.listExecutions({ workflow_id: id, limit: 25 }),
    enabled: Boolean(id),
  });

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<StudioNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [studioTab, setStudioTab] = useState<StudioTab>("editor");
  const [wfName, setWfName] = useState("");
  const [wfDescription, setWfDescription] = useState("");
  const [workflowMode, setWorkflowMode] = useState<WorkflowMode>("hybrid");
  const [isActive, setIsActive] = useState(true);
  const [dirty, setDirty] = useState(false);

  // Contextual Panel States (clean canvas-first defaults: ALL closed!)
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [execDrawerOpen, setExecDrawerOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [testSignal, setTestSignal] = useState(0);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [activeExecId, setActiveExecId] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const historyRef = useRef<GraphSnapshot[]>([]);
  const redoRef = useRef<GraphSnapshot[]>([]);
  const clipboardRef = useRef<Node<StudioNodeData> | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const hydratedRef = useRef<string | null>(null);

  const catalog = useMemo(() => nodesCatalogQuery.data?.items ?? [], [nodesCatalogQuery.data]);
  const agents = useMemo(() => agentsQuery.data?.items ?? [], [agentsQuery.data]);
  const connections = useMemo(() => connectionsQuery.data?.items ?? [], [connectionsQuery.data]);
  const triggers = useMemo(() => triggersQuery.data?.items ?? [], [triggersQuery.data]);

  const pushHistory = useCallback((currNodes: Node<StudioNodeData>[], currEdges: Edge[]) => {
    historyRef.current = [...historyRef.current.slice(-24), { nodes: currNodes, edges: currEdges }];
    redoRef.current = [];
  }, []);

  const handleDeleteNode = useCallback(
    (stepKey: string) => {
      pushHistory(nodes, edges);
      setNodes((ns) => ns.filter((n) => n.id !== stepKey));
      setEdges((eds) => eds.filter((e) => e.source !== stepKey && e.target !== stepKey));
      if (selectedNodeId === stepKey) setSelectedNodeId(null);
      setDirty(true);
    },
    [nodes, edges, selectedNodeId, pushHistory, setNodes, setEdges]
  );

  const handleDuplicateNode = useCallback(
    (stepKey: string) => {
      const target = nodes.find((n) => n.id === stepKey);
      if (!target) return;
      pushHistory(nodes, edges);
      const newKey = `${stepKey}_copy_${Date.now().toString().slice(-4)}`;
      const cloned: Node<StudioNodeData> = {
        ...target,
        id: newKey,
        position: { x: target.position.x + 48, y: target.position.y + 48 },
        data: {
          ...target.data,
          stepKey: newKey,
          title: `${target.data.title} Copy`,
        },
      };
      setNodes((ns) => [...ns, cloned]);
      setSelectedNodeId(newKey);
      setDirty(true);
    },
    [nodes, edges, pushHistory, setNodes]
  );

  const hydrateFromSteps = useCallback(
    (steps: WorkflowStepInput[]) => {
      const loadedNodes: Node<StudioNodeData>[] = steps.map((s, idx) => {
        const nt = s.node_type || "ai.agent";
        const matchedAgent = agents.find((a) => a.id === s.agent_id);
        return {
          id: s.step_key,
          type: "studioNode",
          position: { x: s.position_x || 80 + idx * 290, y: s.position_y || 120 },
          data: {
            stepKey: s.step_key,
            title: s.title,
            nodeType: nt,
            agentId: s.agent_id ?? "",
            agentName: matchedAgent?.name ?? (s as { agent_name?: string }).agent_name ?? "",
            agentProvider: matchedAgent?.provider,
            agentModel: matchedAgent?.model_name,
            agentTools: matchedAgent?.tools?.map((t) => t.name) ?? [],
            configJson: s.config_json ?? {},
            errorPolicy: s.error_policy ?? "fail",
            timeoutSeconds: s.timeout_seconds ?? 60,
            instructionsOverride: s.instructions_override ?? "",
            requiresApproval: Boolean(s.requires_approval),
            outputPorts: getDefaultPortsForNode(nt, catalog),
            onDuplicateNode: handleDuplicateNode,
            onDeleteNode: handleDeleteNode,
          },
        };
      });

      const loadedEdges: Edge[] = steps.flatMap((s) =>
        s.depends_on.map((dep) => {
          const em = (s.edge_metadata ?? []).find((m) => String(m?.source || "") === dep);
          const handle = em?.source_handle ? String(em.source_handle) : undefined;
          const label = formatEdgeLabel(handle);
          return {
            id: `${dep}->${s.step_key}`,
            source: dep,
            sourceHandle: handle && handle !== "default" ? handle : undefined,
            target: s.step_key,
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
          };
        })
      );
      setNodes(loadedNodes);
      setEdges(loadedEdges);
    },
    [agents, catalog, handleDeleteNode, handleDuplicateNode, setEdges, setNodes]
  );

  useEffect(() => {
    const wf = wfQuery.data;
    if (!wf) return;
    const hydrationStamp = `${wf.id}:${wf.updated_at}:${catalog.length}:${agents.length}`;
    if (hydratedRef.current === hydrationStamp) return;
    hydratedRef.current = hydrationStamp;
    setWfName(wf.name);
    setWfDescription(wf.description || "");
    setWorkflowMode(wf.mode || "hybrid");
    setIsActive(wf.is_active ?? true);
    hydrateFromSteps(wf.steps);
    setDirty(false);
  }, [wfQuery.data, catalog.length, agents.length, hydrateFromSteps]);

  const toggleFocusMode = useCallback((forced?: boolean) => {
    setFocusMode((prev) => {
      const next = typeof forced === "boolean" ? forced : !prev;
      if (next) {
        setLibraryOpen(false);
        setCopilotOpen(false);
        setSelectedNodeId(null);
        setExecDrawerOpen(false);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("agentflow:focus-mode", { detail: { active: focusMode } }));
  }, [focusMode]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as globalThis.Node | null)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  // Keyboard shortcuts: Escape, Shift+A, F (focus), Ctrl+Z/Y/C/V/D
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLibraryOpen(false);
        setCopilotOpen(false);
        setSelectedNodeId(null);
        setMoreMenuOpen(false);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.shiftKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setLibraryOpen((o) => !o);
      } else if (!e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        toggleFocusMode();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        const prev = historyRef.current.pop();
        if (prev) {
          redoRef.current.push({ nodes, edges });
          setNodes(prev.nodes);
          setEdges(prev.edges);
          setDirty(true);
        }
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))
      ) {
        e.preventDefault();
        const nxt = redoRef.current.pop();
        if (nxt) {
          historyRef.current.push({ nodes, edges });
          setNodes(nxt.nodes);
          setEdges(nxt.edges);
          setDirty(true);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && selectedNodeId) {
        const hit = nodes.find((n) => n.id === selectedNodeId);
        if (hit) clipboardRef.current = hit;
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v" && clipboardRef.current) {
        e.preventDefault();
        handleDuplicateNode(clipboardRef.current.id);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d" && selectedNodeId) {
        e.preventDefault();
        handleDuplicateNode(selectedNodeId);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [nodes, edges, selectedNodeId, setNodes, setEdges, handleDuplicateNode, toggleFocusMode]);

  const addNodeAt = useCallback(
    (spec: UniversalNodeSpec, position?: { x: number; y: number }) => {
      pushHistory(nodes, edges);
      const baseSlug = spec.node_type.replace(/[^a-zA-Z0-9]+/g, "_");
      const key = `${baseSlug}_${nodes.length + 1}_${Date.now().toString().slice(-3)}`;
      const defaultAgent = spec.node_type.startsWith("ai.") ? agents[0] : undefined;
      const newNode: Node<StudioNodeData> = {
        id: key,
        type: "studioNode",
        position: position ?? { x: 100 + nodes.length * 70, y: 120 + (nodes.length % 3) * 110 },
        data: {
          stepKey: key,
          title: spec.name,
          nodeType: spec.node_type,
          agentId: defaultAgent?.id ?? "",
          agentName: defaultAgent?.name ?? "",
          agentProvider: defaultAgent?.provider,
          agentModel: defaultAgent?.model_name,
          agentTools: defaultAgent?.tools?.map((t) => t.name) ?? [],
          configJson: {},
          errorPolicy: "fail",
          timeoutSeconds: spec.default_timeout_seconds || 60,
          instructionsOverride: "",
          requiresApproval: spec.requires_approval_default,
          outputPorts: spec.output_ports?.length ? spec.output_ports : ["default"],
          onDuplicateNode: handleDuplicateNode,
          onDeleteNode: handleDeleteNode,
        },
      };
      setNodes((ns) => [...ns, newNode]);
      setSelectedNodeId(key);
      setCopilotOpen(false);
      setLibraryOpen(false);
      setDirty(true);
    },
    [agents, edges, handleDeleteNode, handleDuplicateNode, nodes, pushHistory, setNodes]
  );

  const handleAutoLayout = useCallback(() => {
    pushHistory(nodes, edges);
    const depth = new Map<string, number>();
    const laneCount = new Map<number, number>();
    const getDepth = (nid: string, seen = new Set<string>()): number => {
      if (depth.has(nid)) return depth.get(nid)!;
      if (seen.has(nid)) return 0;
      seen.add(nid);
      const parents = edges.filter((e) => e.target === nid).map((e) => e.source);
      const d = parents.length === 0 ? 0 : Math.max(...parents.map((p) => getDepth(p, seen))) + 1;
      depth.set(nid, d);
      return d;
    };
    setNodes((ns) =>
      ns.map((n) => {
        const d = getDepth(n.id);
        const lane = laneCount.get(d) ?? 0;
        laneCount.set(d, lane + 1);
        return { ...n, position: { x: 80 + d * 290, y: 80 + lane * 150 } };
      })
    );
    setDirty(true);
  }, [edges, nodes, pushHistory, setNodes]);

  const buildPayloadSteps = useCallback((): WorkflowStepInput[] => {
    return nodes.map((n, idx) => {
      const incoming = edges.filter((e) => e.target === n.id);
      const deps = Array.from(new Set(incoming.map((e) => e.source)));
      const edgeMeta = incoming
        .filter((e) => Boolean(e.sourceHandle || e.label))
        .map((e) => ({
          source: e.source,
          source_handle: String(e.sourceHandle || e.label || "default"),
        }));
      return {
        step_key: n.id,
        title: n.data.title,
        node_type: n.data.nodeType || "ai.agent",
        agent_id: n.data.nodeType?.startsWith("ai.") ? n.data.agentId || null : null,
        step_order: idx,
        depends_on: deps,
        edge_metadata: edgeMeta,
        config_json: n.data.configJson ?? {},
        error_policy: n.data.errorPolicy ?? "fail",
        timeout_seconds: n.data.timeoutSeconds ?? 60,
        instructions_override: n.data.instructionsOverride || null,
        requires_approval: n.data.requiresApproval,
        position_x: n.position.x,
        position_y: n.position.y,
      };
    });
  }, [edges, nodes]);

  const saveMutation = useMutation({
    mutationFn: () =>
      api.updateWorkflow(id, {
        name: wfName.trim() || wfQuery.data?.name,
        description: wfDescription,
        mode: workflowMode,
        is_active: isActive,
        steps: buildPayloadSteps(),
      }),
    onSuccess: () => {
      setErrorMessage(null);
      setDirty(false);
      setSaveMessage("Published");
      queryClient.invalidateQueries({ queryKey: ["workflows", id] });
      window.setTimeout(() => setSaveMessage(null), 2200);
    },
    onError: (err) => {
      setSaveMessage(null);
      setErrorMessage(err instanceof ApiError ? err.message : "Failed to save workflow.");
    },
  });

  const duplicateMutation = useMutation({
    mutationFn: () => api.duplicateWorkflow(id),
    onSuccess: (wf) => {
      setMoreMenuOpen(false);
      router.push(`/workflows/${wf.id}/builder`);
    },
  });

  const archiveMutation = useMutation({
    mutationFn: () => api.deleteWorkflow(id),
    onSuccess: () => router.push("/workflows"),
  });

  const selectedNode = useMemo(
    () => (selectedNodeId ? nodes.find((n) => n.id === selectedNodeId) ?? null : null),
    [nodes, selectedNodeId]
  );

  const upstreamKeysForSelected = useMemo(() => {
    if (!selectedNodeId) return [];
    return edges.filter((e) => e.target === selectedNodeId).map((e) => e.source);
  }, [edges, selectedNodeId]);

  const updateSelectedNode = useCallback(
    (patch: Partial<StudioNodeData>) => {
      if (!selectedNodeId) return;
      setNodes((ns) =>
        ns.map((n) => (n.id === selectedNodeId ? { ...n, data: { ...n.data, ...patch } } : n))
      );
      setDirty(true);
    },
    [selectedNodeId, setNodes]
  );

  const handleExportJson = async () => {
    setMoreMenuOpen(false);
    try {
      const data = await api.exportWorkflowJson(id);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(wfName || "workflow").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMessage((err as Error).message);
    }
  };

  if (wfQuery.isLoading) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-[calc(100vh-140px)] w-full" />
      </div>
    );
  }
  if (wfQuery.isError || !wfQuery.data) {
    return (
      <div className="p-6">
        <ErrorState
          message={wfQuery.error instanceof ApiError ? wfQuery.error.message : "Failed to load workflow"}
          onRetry={() => wfQuery.refetch()}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Compact Organized Workflow Studio Header */}
      {!focusMode && (
        <header className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-surface px-3 sm:px-4 py-1.5">
          {/* Left: Back, Inline Editable Name, Save Status, Mode */}
          <div className="flex flex-1 min-w-0 items-center gap-1.5 sm:gap-2">
            <Link
              href="/workflows"
              className="rounded-sm p-1.5 text-secondary hover:bg-hover hover:text-foreground shrink-0"
              title="Back to Workflows"
              aria-label="Back to Workflows"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>

            <Input
              value={wfName}
              onChange={(e) => {
                setWfName(e.target.value);
                setDirty(true);
              }}
              aria-label="Workflow name"
              className="h-8 min-w-[96px] flex-1 max-w-[220px] border-transparent bg-transparent px-1.5 text-sm font-semibold hover:border-border focus-visible:bg-elevated"
            />

            <span
              className={cn(
                "hidden sm:inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-[11px] font-medium",
                saveMutation.isPending
                  ? "text-info"
                  : dirty
                    ? "text-warning"
                    : "text-success"
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  saveMutation.isPending
                    ? "bg-info animate-pulse"
                    : dirty
                      ? "bg-warning"
                      : "bg-success"
                )}
              />
              {saveMutation.isPending
                ? "Saving"
                : saveMessage
                  ? saveMessage
                  : dirty
                    ? "Unsaved"
                    : "Saved"}
            </span>

            <span className="hidden lg:inline-block rounded-sm border border-border bg-elevated px-2 py-0.5 text-[11px] capitalize text-secondary">
              {workflowMode.replace(/_/g, " ")}
            </span>
          </div>

          {/* Center: Clean Mode Switcher Tabs */}
          <div className="hidden md:flex items-center rounded-md border border-border bg-elevated/60 p-0.5 text-xs">
            {(
              [
                { id: "editor", label: "Editor" },
                { id: "executions", label: "Executions" },
                { id: "settings", label: "Settings" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setStudioTab(t.id)}
                className={cn(
                  "rounded-sm px-3 py-1 font-medium transition-colors",
                  studioTab === t.id
                    ? "bg-surface text-foreground shadow-xs"
                    : "text-secondary hover:text-foreground"
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Right: Active Toggle, Publish, Test Run, More Menu */}
          <div className="flex items-center gap-2 shrink-0">
            <label
              className="hidden sm:inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-elevated/50 px-2.5 py-1 text-xs font-medium text-foreground"
              title="Enable or pause scheduled & webhook triggers"
            >
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => {
                  setIsActive(e.target.checked);
                  setDirty(true);
                }}
                className="accent-primary"
              />
              <span>Active</span>
            </label>

            <Button
              type="button"
              size="sm"
              variant="secondary"
              loading={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              <Save className="h-3.5 w-3.5" />
              <span>{dirty ? "Publish" : "Save"}</span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => {
                setStudioTab("editor");
                setTestSignal((s) => s + 1);
              }}
            >
              <Play className="h-3.5 w-3.5" />
              <span>Test run</span>
            </Button>

            <div className="relative" ref={moreMenuRef}>
              <button
                type="button"
                onClick={() => setMoreMenuOpen((o) => !o)}
                aria-label="More workflow actions"
                className="rounded-sm border border-border bg-surface p-1.5 text-secondary hover:bg-hover hover:text-foreground"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>

              {moreMenuOpen && (
                <div className="absolute right-0 top-9 z-40 w-48 rounded-md border border-border bg-surface p-1 shadow-lg">
                  <button
                    type="button"
                    onClick={() => duplicateMutation.mutate()}
                    className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-xs text-foreground hover:bg-hover"
                  >
                    <Copy className="h-3.5 w-3.5 text-secondary" /> Clone workflow
                  </button>
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-xs text-foreground hover:bg-hover"
                  >
                    <Download className="h-3.5 w-3.5 text-secondary" /> Export JSON
                  </button>
                  <Link
                    href={`/workflows/${id}`}
                    onClick={() => setMoreMenuOpen(false)}
                    className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-xs text-foreground hover:bg-hover"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-secondary" /> Workflow Details
                  </Link>
                  <div className="my-1 border-t border-border" />
                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setArchiveConfirmOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-xs text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Archive workflow
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
      )}

      {errorMessage && (
        <div className="flex items-center justify-between border-b border-destructive/30 bg-destructive/10 px-4 py-1.5 text-xs text-destructive">
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="font-medium underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="md:hidden border-b border-border bg-elevated/70 px-3 py-1.5 text-[11px] text-secondary">
        Mobile preview mode: inspect workflow steps and launch Test Runs here, or open on tablet/desktop for full drag-and-drop editing.
      </div>

      {/* Main Content Area by Active Studio Tab */}
      {studioTab === "editor" && (
        <>
          <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
            {/* Contextual Floating Node Library */}
            <NodeLibrarySidebar
              open={libraryOpen}
              catalog={catalog}
              onSelectNode={(spec) => addNodeAt(spec)}
              onClose={() => setLibraryOpen(false)}
            />

            {/* Dominant Full-Viewport Canvas */}
            <ReactFlowProvider>
              <StudioCanvas
                nodes={nodes}
                edges={edges}
                onNodesChange={(changes) => {
                  onNodesChange(changes);
                  if (changes.some((c) => c.type === "remove" || c.type === "position")) {
                    setDirty(true);
                  }
                }}
                onEdgesChange={(changes) => {
                  onEdgesChange(changes);
                  if (changes.some((c) => c.type === "remove")) setDirty(true);
                }}
                setEdges={setEdges}
                onSelectNode={(nid) => {
                  setSelectedNodeId(nid);
                  if (nid) {
                    setCopilotOpen(false);
                    setLibraryOpen(false);
                  }
                }}
                onDropNodeSpec={(spec, pos) => addNodeAt(spec, pos)}
                onOpenLibrary={() => {
                  setLibraryOpen((o) => !o);
                }}
                libraryOpen={libraryOpen}
                onToggleCopilot={() => {
                  setCopilotOpen((o) => {
                    const next = !o;
                    if (next) setSelectedNodeId(null);
                    return next;
                  });
                }}
                copilotOpen={copilotOpen}
                focusMode={focusMode}
                onToggleFocusMode={() => toggleFocusMode()}
                onAutoLayout={handleAutoLayout}
                onUndo={() => {
                  const prev = historyRef.current.pop();
                  if (prev) {
                    redoRef.current.push({ nodes, edges });
                    setNodes(prev.nodes);
                    setEdges(prev.edges);
                    setDirty(true);
                  }
                }}
                onRedo={() => {
                  const nxt = redoRef.current.pop();
                  if (nxt) {
                    historyRef.current.push({ nodes, edges });
                    setNodes(nxt.nodes);
                    setEdges(nxt.edges);
                    setDirty(true);
                  }
                }}
                canUndo={historyRef.current.length > 0}
                canRedo={redoRef.current.length > 0}
              />
            </ReactFlowProvider>

            {/* Contextual Node Properties Drawer (opens ONLY when node clicked) */}
            <NodeInspectorPanel
              nodeData={selectedNode?.data ?? null}
              upstreamKeys={upstreamKeysForSelected}
              agents={agents}
              connections={connections}
              triggers={triggers}
              onChange={updateSelectedNode}
              onDuplicate={handleDuplicateNode}
              onDelete={handleDeleteNode}
              onClose={() => setSelectedNodeId(null)}
            />

            {/* Contextual AI Copilot Drawer (opens ONLY when AI Copilot clicked) */}
            <AiWorkflowAssistantDrawer
              open={copilotOpen}
              workflowId={id}
              onApplyProposedSteps={(proposed) => {
                pushHistory(nodes, edges);
                hydrateFromSteps(proposed);
                setDirty(true);
                setCopilotOpen(false);
              }}
              onClose={() => setCopilotOpen(false)}
            />
          </div>

          {/* Collapsible 36px Bottom Execution & Form Test Drawer */}
          {!focusMode && (
            <StudioExecutionDrawer
              workflowId={id}
              activeExecutionId={activeExecId}
              open={execDrawerOpen}
              onOpenChange={setExecDrawerOpen}
              onExecutionStarted={(eid) => setActiveExecId(eid)}
              externalTriggerOpenTest={testSignal}
            />
          )}
        </>
      )}

      {studioTab === "executions" && (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-5xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-foreground">Workflow Executions</h2>
                <p className="text-xs text-secondary">
                  Recent runs for {wfName || wfQuery.data.name}
                </p>
              </div>
              <Button size="sm" onClick={() => setStudioTab("editor")}>
                Return to Editor
              </Button>
            </div>

            <Card className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-elevated/60 text-muted uppercase">
                  <tr>
                    <th className="px-4 py-2.5">Objective</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Tokens</th>
                    <th className="px-4 py-2.5">Started</th>
                    <th className="px-4 py-2.5 text-right">Monitor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(wfExecutionsQuery.data?.items ?? []).map((ex) => (
                    <tr key={ex.id} className="hover:bg-hover/40">
                      <td className="max-w-md truncate px-4 py-3 font-medium text-foreground">
                        {ex.objective}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={ex.status} />
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-secondary">
                        {formatTokens(ex.total_input_tokens + ex.total_output_tokens)}
                      </td>
                      <td className="px-4 py-3 text-secondary">
                        {formatRelativeDate(ex.created_at)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/executions/${ex.id}`}
                          className="text-primary font-medium hover:underline"
                        >
                          Inspect
                        </Link>
                      </td>
                    </tr>
                  ))}
                  {(wfExecutionsQuery.data?.items ?? []).length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-secondary">
                        No runs recorded for this workflow yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </Card>
          </div>
        </div>
      )}

      {studioTab === "settings" && (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-2xl space-y-5">
            <Card className="p-6 space-y-4">
              <h2 className="text-base font-semibold text-foreground">Workflow Configuration</h2>
              <div className="space-y-1">
                <label className="text-xs font-medium text-secondary">Workflow Name</label>
                <Input
                  value={wfName}
                  onChange={(e) => {
                    setWfName(e.target.value);
                    setDirty(true);
                  }}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-secondary">Description</label>
                <Textarea
                  rows={3}
                  value={wfDescription}
                  onChange={(e) => {
                    setWfDescription(e.target.value);
                    setDirty(true);
                  }}
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-secondary">Execution Mode</label>
                  <Select
                    value={workflowMode}
                    onChange={(e) => {
                      setWorkflowMode(e.target.value as WorkflowMode);
                      setDirty(true);
                    }}
                  >
                    <option value="automation">Traditional Automation (0 AI tokens)</option>
                    <option value="ai_agents">AI Agents Workflow</option>
                    <option value="hybrid">Hybrid Intelligence</option>
                  </Select>
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => {
                        setIsActive(e.target.checked);
                        setDirty(true);
                      }}
                      className="accent-primary"
                    />
                    <span>Active for webhook &amp; scheduled runs</span>
                  </label>
                </div>
              </div>
              <div className="flex justify-end gap-2 border-t border-border pt-4">
                <Button
                  type="button"
                  loading={saveMutation.isPending}
                  onClick={() => saveMutation.mutate()}
                >
                  <Check className="h-3.5 w-3.5" /> Save Settings
                </Button>
              </div>
            </Card>
          </div>
        </div>
      )}

      <ConfirmationDialog
        open={archiveConfirmOpen}
        title="Archive this workflow?"
        description="Archived workflows will no longer appear in your active list, while historical execution logs remain preserved."
        confirmLabel="Archive Workflow"
        destructive
        loading={archiveMutation.isPending}
        onCancel={() => setArchiveConfirmOpen(false)}
        onConfirm={() => archiveMutation.mutate()}
      />
    </div>
  );
}
