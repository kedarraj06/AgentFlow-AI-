"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Sparkles, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button, Card, Input, Select, Textarea } from "@/components/ui/primitives";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";
import type { WorkflowStepInput } from "@/types/api";

export default function NewWorkflowPage() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [mode, setMode] = useState<"hybrid" | "visual" | "ai_planned">("hybrid");
  const [planObjective, setPlanObjective] = useState("");
  const [includeApproval, setIncludeApproval] = useState(false);
  const [steps, setSteps] = useState<WorkflowStepInput[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const agentsQuery = useQuery({
    queryKey: ["agents", "all"],
    queryFn: () => api.listAgents({ is_active: true, limit: 100 }),
  });
  const agents = agentsQuery.data?.items ?? [];

  const planMutation = useMutation({
    mutationFn: () =>
      api.planPreview({ objective: planObjective.trim(), include_approval_step: includeApproval }),
    onSuccess: (res) => {
      setErrorMsg(null);
      if (!name.trim()) setName(res.suggested_name);
      setSteps(res.steps);
      setWarnings(res.warnings);
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : "Failed to generate AI plan.");
    },
  });

  const createMutation = useMutation({
    mutationFn: () =>
      api.createWorkflow({
        name: name.trim(),
        description: description.trim(),
        mode,
        steps,
      }),
    onSuccess: (wf) => {
      queryClient.invalidateQueries({ queryKey: ["workflows"] });
      router.push(`/workflows/${wf.id}/builder`);
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : "Failed to save workflow.");
    },
  });

  const addManualStep = () => {
    const idx = steps.length;
    const prevKey = idx > 0 ? steps[idx - 1].step_key : null;
    setSteps((prev) => [
      ...prev,
      {
        step_key: `step_${idx + 1}`,
        title: `Step ${idx + 1}`,
        agent_id: agents[0]?.id ?? null,
        step_order: idx,
        depends_on: prevKey ? [prevKey] : [],
        requires_approval: false,
        position_x: 80 + idx * 260,
        position_y: 120,
      },
    ]);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Create Workflow"
        description="Use Gemini AI-assisted planning or build steps manually, then customize in the visual builder."
      />

      {errorMsg && (
        <div className="rounded-sm border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {errorMsg}
        </div>
      )}

      {/* AI Planner Panel */}
      <Card className="p-5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
          <h2 className="text-base font-semibold">AI-Assisted DAG Planner</h2>
        </div>
        <p className="mt-1 text-xs text-secondary">
          Describe an objective and Gemini will generate a validated task graph mapped to your active agents.
        </p>
        <div className="mt-4 space-y-3">
          <Textarea
            rows={3}
            placeholder="e.g., Research the top 5 AI observability tools, compare pricing and architecture, and draft a technical selection report."
            value={planObjective}
            onChange={(e) => setPlanObjective(e.target.value)}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-secondary">
              <input
                type="checkbox"
                checked={includeApproval}
                onChange={(e) => setIncludeApproval(e.target.checked)}
                className="rounded border-border bg-elevated"
              />
              Require human approval gate on final step
            </label>
            <Button
              type="button"
              variant="secondary"
              loading={planMutation.isPending}
              disabled={planObjective.trim().length < 10 || agents.length === 0}
              onClick={() => planMutation.mutate()}
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Generate Validated Plan
            </Button>
          </div>
          {warnings.length > 0 && (
            <div className="rounded-sm border border-warning/40 bg-warning/10 p-3 text-xs text-warning">
              {warnings.map((w, i) => (
                <p key={i}>{w}</p>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* Workflow Metadata & Steps */}
      <Card className="space-y-5 p-5">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="md:col-span-2">
            <label htmlFor="wf-name" className="mb-1 block text-xs font-medium text-secondary">
              Workflow Name
            </label>
            <Input
              id="wf-name"
              placeholder="e.g., Competitive AI Market Research"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="wf-mode" className="mb-1 block text-xs font-medium text-secondary">
              Mode
            </label>
            <Select
              id="wf-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as "hybrid" | "visual" | "ai_planned")}
            >
              <option value="hybrid">Hybrid</option>
              <option value="ai_planned">AI Planned</option>
              <option value="visual">Visual</option>
            </Select>
          </div>
        </div>

        <div>
          <label htmlFor="wf-desc" className="mb-1 block text-xs font-medium text-secondary">
            Description
          </label>
          <Textarea
            id="wf-desc"
            rows={2}
            placeholder="Describe what this workflow accomplishes..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="border-t border-border pt-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Workflow Steps ({steps.length})</h3>
            <Button type="button" variant="secondary" size="sm" onClick={addManualStep}>
              <Plus className="h-3.5 w-3.5" />
              Add Step
            </Button>
          </div>

          {steps.length === 0 ? (
            <p className="text-xs text-secondary">
              Generate an AI plan above or click &ldquo;Add Step&rdquo; to build steps manually.
            </p>
          ) : (
            <div className="space-y-3">
              {steps.map((step, idx) => (
                <div
                  key={`${step.step_key}-${idx}`}
                  className="grid gap-3 rounded-sm border border-border bg-elevated p-3 md:grid-cols-12 md:items-center"
                >
                  <div className="md:col-span-2">
                    <label className="mb-1 block text-[11px] text-secondary">Step Key</label>
                    <Input
                      value={step.step_key}
                      onChange={(e) =>
                        setSteps((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, step_key: e.target.value } : s))
                        )
                      }
                    />
                  </div>
                  <div className="md:col-span-3">
                    <label className="mb-1 block text-[11px] text-secondary">Title</label>
                    <Input
                      value={step.title}
                      onChange={(e) =>
                        setSteps((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, title: e.target.value } : s))
                        )
                      }
                    />
                  </div>
                  <div className="md:col-span-3">
                    <label className="mb-1 block text-[11px] text-secondary">Agent</label>
                    <Select
                      value={step.agent_id ?? ""}
                      onChange={(e) =>
                        setSteps((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, agent_id: e.target.value } : s))
                        )
                      }
                    >
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.role})
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="md:col-span-2">
                    <label className="mb-1 block text-[11px] text-secondary">Depends On</label>
                    <Input
                      placeholder="comma keys"
                      value={step.depends_on.join(",")}
                      onChange={(e) =>
                        setSteps((prev) =>
                          prev.map((s, i) =>
                            i === idx
                              ? {
                                  ...s,
                                  depends_on: e.target.value
                                    .split(",")
                                    .map((v) => v.trim())
                                    .filter(Boolean),
                                }
                              : s
                          )
                        )
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 md:col-span-2 md:pt-4">
                    <label className="inline-flex items-center gap-1.5 text-xs text-secondary">
                      <input
                        type="checkbox"
                        checked={step.requires_approval}
                        onChange={(e) =>
                          setSteps((prev) =>
                            prev.map((s, i) =>
                              i === idx ? { ...s, requires_approval: e.target.checked } : s
                            )
                          )
                        }
                      />
                      HITL
                    </label>
                    <button
                      type="button"
                      onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded-sm p-1 text-destructive hover:bg-hover"
                      aria-label={`Remove ${step.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-3 border-t border-border pt-4">
          <Button variant="secondary" onClick={() => router.push("/workflows")}>
            Cancel
          </Button>
          <Button
            loading={createMutation.isPending}
            disabled={name.trim().length < 2 || steps.length === 0}
            onClick={() => createMutation.mutate()}
          >
            Save &amp; Open Visual Builder
          </Button>
        </div>
      </Card>
    </div>
  );
}
