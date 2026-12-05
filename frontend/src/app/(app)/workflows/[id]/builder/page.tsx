"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Play, Plus, Save, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Button,
  Card,
  ErrorState,
  Input,
  Select,
  Skeleton,
} from "@/components/ui/primitives";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";
import type { WorkflowStepInput } from "@/types/api";

interface BuilderNodeData extends Record<string, unknown> {
  label: string;
  stepKey: string;
  agentId: string;
  agentName: string;
  requiresApproval: boolean;
  instructionsOverride: string;
}

export default function VisualWorkflowBuilderPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();

  const wfQuery = useQuery({
    queryKey: ["workflows", id],
    queryFn: () => api.getWorkflow(id),
    enabled: Boolean(id),
  });
  const agentsQuery = useQuery({
    queryKey: ["agents", "active"],
    queryFn: () => api.listAgents({ is_active: true, limit: 100 }),
  });

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<BuilderNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const agents = useMemo(() => agentsQuery.data?.items ?? [], [agentsQuery.data]);

  useEffect(() => {
    const wf = wfQuery.data;
    if (!wf) return;
    const loadedNodes: Node<BuilderNodeData>[] = wf.steps.map((s, idx) => ({
      id: s.step_key,
      position: { x: s.position_x || 80 + idx * 250, y: s.position_y || 120 },
      data: {
        label: `${s.title} (${s.agent_name || "Unassigned"})`,
        stepKey: s.step_key,
        agentId: s.agent_id ?? "",
        agentName: s.agent_name ?? "",
        requiresApproval: s.requires_approval,
        instructionsOverride: s.instructions_override ?? "",
      },
      style: {
        background: "var(--bg-surface)",
        color: "var(--text-primary)",
        border: "1px solid var(--border-default)",
        borderRadius: "8px",
        padding: "10px 14px",
        fontSize: "12px",
        width: 210,
      },
    }));

    const loadedEdges: Edge[] = wf.steps.flatMap((s) =>
      s.depends_on.map((dep) => ({
        id: `${dep}->${s.step_key}`,
        source: dep,
        target: s.step_key,
        animated: true,
        style: { stroke: "var(--accent-secondary)" },
      }))
    );

    setNodes(loadedNodes);
    setEdges(loadedEdges);
    if (loadedNodes[0]) setSelectedNodeId(loadedNodes[0].id);
  }, [wfQuery.data, setNodes, setEdges]);

  const onConnect = useCallback(
    (connection: Connection) => {
      if (connection.source && connection.target && connection.source !== connection.target) {
        setEdges((eds) =>
          addEdge(
            {
              ...connection,
              animated: true,
              style: { stroke: "var(--accent-secondary)" },
            },
            eds
          )
        );
      }
    },
    [setEdges]
  );

  const saveMutation = useMutation({
    mutationFn: () => {
      const stepsPayload: WorkflowStepInput[] = nodes.map((node, idx) => {
        const deps = edges.filter((e) => e.target === node.id).map((e) => e.source);
        const titleOnly = node.data.label.replace(/\s*\([^)]*\)$/, "").trim() || node.id;
        return {
          step_key: node.id,
          title: titleOnly,
          agent_id: node.data.agentId || null,
          step_order: idx,
          depends_on: Array.from(new Set(deps)),
          instructions_override: node.data.instructionsOverride || null,
          requires_approval: node.data.requiresApproval,
          position_x: node.position.x,
          position_y: node.position.y,
        };
      });
      return api.updateWorkflow(id, { steps: stepsPayload });
    },
    onSuccess: () => {
      setErrorMessage(null);
      setSaveMessage("Saved new immutable workflow version.");
      queryClient.invalidateQueries({ queryKey: ["workflows", id] });
    },
    onError: (err) => {
      setSaveMessage(null);
      setErrorMessage(err instanceof ApiError ? err.message : "Failed to save workflow graph.");
    },
  });

  const addNode = () => {
    const newId = `step_${nodes.length + 1}_${Date.now().toString().slice(-3)}`;
    const defaultAgent = agents[0];
    const newNode: Node<BuilderNodeData> = {
      id: newId,
      position: { x: 100 + nodes.length * 240, y: 140 },
      data: {
        label: `New Step (${defaultAgent?.name ?? "Select Agent"})`,
        stepKey: newId,
        agentId: defaultAgent?.id ?? "",
        agentName: defaultAgent?.name ?? "",
        requiresApproval: false,
        instructionsOverride: "",
      },
      style: {
        background: "var(--bg-surface)",
        color: "var(--text-primary)",
        border: "1px solid var(--border-default)",
        borderRadius: "8px",
        padding: "10px 14px",
        fontSize: "12px",
        width: 210,
      },
    };
    setNodes((nds) => [...nds, newNode]);
    setSelectedNodeId(newId);
  };

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;

  if (wfQuery.isPending) {
    return <Skeleton className="h-[520px] w-full" />;
  }
  if (wfQuery.isError) {
    return (
      <ErrorState
        message={(wfQuery.error as ApiError).message}
        requestId={(wfQuery.error as ApiError).requestId}
        onRetry={() => wfQuery.refetch()}
      />
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={`Builder: ${wfQuery.data.name}`}
        description="Connect agent nodes to define dependencies, configure approval gates, and save a new validated version."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={addNode}>
              <Plus className="h-4 w-4" />
              Add Node
            </Button>
            <Button size="sm" loading={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
              <Save className="h-4 w-4" />
              Save Version
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => router.push(`/workflows/${id}`)}
            >
              <Play className="h-4 w-4" />
              Run Page
            </Button>
          </>
        }
      />

      {errorMessage && (
        <div className="rounded-sm border border-destructive/40 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {errorMessage}
        </div>
      )}
      {saveMessage && (
        <div className="rounded-sm border border-success/40 bg-success/10 px-4 py-2 text-sm text-success">
          {saveMessage}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-4">
        {/* Desktop Interactive Canvas */}
        <Card className="hidden h-[540px] overflow-hidden md:block lg:col-span-3">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_evt, node) => setSelectedNodeId(node.id)}
            fitView
          >
            <Background color="#27272f" gap={18} />
            <Controls />
            <MiniMap
              nodeColor="#8b5cf6"
              maskColor="rgba(9, 9, 11, 0.7)"
              style={{ background: "var(--bg-surface)" }}
            />
          </ReactFlow>
        </Card>

        {/* Mobile Step List Fallback */}
        <Card className="space-y-2 p-4 md:hidden">
          <p className="text-xs font-medium text-secondary">Steps (Tap to edit)</p>
          {nodes.map((node) => (
            <button
              key={node.id}
              type="button"
              onClick={() => setSelectedNodeId(node.id)}
              className="flex w-full items-center justify-between rounded-sm border border-border bg-elevated p-3 text-left text-sm"
            >
              <span>{node.data.label}</span>
              <span className="font-mono text-xs text-secondary">{node.id}</span>
            </button>
          ))}
        </Card>

        {/* Node Inspector Panel */}
        <Card className="space-y-4 p-4">
          <h2 className="text-sm font-semibold text-foreground">Node Inspector</h2>
          {!selectedNode ? (
            <p className="text-xs text-secondary">Click any node on the canvas to configure it.</p>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-secondary">Step Key</label>
                <Input value={selectedNode.id} disabled />
              </div>

              <div>
                <label className="mb-1 block text-xs text-secondary">Step Title</label>
                <Input
                  value={selectedNode.data.label.replace(/\s*\([^)]*\)$/, "")}
                  onChange={(e) => {
                    const titleVal = e.target.value;
                    setNodes((nds) =>
                      nds.map((n) =>
                        n.id === selectedNode.id
                          ? {
                              ...n,
                              data: {
                                ...n.data,
                                label: `${titleVal} (${n.data.agentName || "Agent"})`,
                              },
                            }
                          : n
                      )
                    );
                  }}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-secondary">Assigned Agent</label>
                <Select
                  value={selectedNode.data.agentId}
                  onChange={(e) => {
                    const ag = agents.find((a) => a.id === e.target.value);
                    setNodes((nds) =>
                      nds.map((n) =>
                        n.id === selectedNode.id
                          ? {
                              ...n,
                              data: {
                                ...n.data,
                                agentId: e.target.value,
                                agentName: ag?.name ?? "Agent",
                                label: `${n.data.label.replace(/\s*\([^)]*\)$/, "")} (${ag?.name ?? "Agent"})`,
                              },
                            }
                          : n
                      )
                    );
                  }}
                >
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.role})
                    </option>
                  ))}
                </Select>
              </div>

              <label className="flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={selectedNode.data.requiresApproval}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setNodes((nds) =>
                      nds.map((n) =>
                        n.id === selectedNode.id
                          ? { ...n, data: { ...n.data, requiresApproval: checked } }
                          : n
                      )
                    );
                  }}
                />
                Require human approval before step
              </label>

              <div className="pt-2">
                <Button
                  variant="danger"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    const targetId = selectedNode.id;
                    setNodes((nds) => nds.filter((n) => n.id !== targetId));
                    setEdges((eds) =>
                      eds.filter((e) => e.source !== targetId && e.target !== targetId)
                    );
                    setSelectedNodeId(null);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove Node
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
