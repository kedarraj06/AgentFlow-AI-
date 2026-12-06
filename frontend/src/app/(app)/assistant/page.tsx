"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button, Card, Select, Textarea } from "@/components/ui/primitives";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";
import type { AiWorkflowGenerateResult, WorkflowMode } from "@/types/api";

const EXAMPLE_PROMPTS = [
  "When a Google Form lead is submitted, validate the email, score the lead Hot/Warm/Cold, log to Google Sheets, require approval before sending a Gmail follow-up.",
  "Receive a webhook payload, normalize customer fields in Python without spending any AI tokens, and output structured JSON.",
  "Every Monday at 9 AM run a multi-agent competitive intelligence research & analysis workflow and prepare an executive PDF brief.",
];

export default function AiWorkflowAssistantPage() {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [preferredMode, setPreferredMode] = useState<string>("auto");
  const [includeApproval, setIncludeApproval] = useState(true);
  const [generated, setGenerated] = useState<AiWorkflowGenerateResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const generateMutation = useMutation({
    mutationFn: () =>
      api.aiGenerateWorkflow({
        prompt,
        preferred_mode: preferredMode === "auto" ? null : (preferredMode as WorkflowMode),
        include_approval_step: includeApproval,
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setGenerated(res);
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : (err as Error).message);
    },
  });

  const createMutation = useMutation({
    mutationFn: () => {
      if (!generated) throw new Error("Nothing generated");
      return api.createWorkflow({
        name: generated.suggested_name,
        description: generated.description,
        mode: generated.mode,
        category: generated.category,
        steps: generated.steps,
      });
    },
    onSuccess: (wf) => {
      router.push(`/workflows/${wf.id}/builder`);
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : (err as Error).message);
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Workflow Assistant"
        description="Describe any business automation, multi-agent research process, or hybrid app workflow in plain English — AgentFlow generates a validated, editable graph."
      />

      <Card className="p-6 space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold uppercase tracking-wider text-secondary">
            What should your workflow automate?
          </label>
          <Textarea
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe triggers, logic conditions, AI agents, app actions, and human approvals..."
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {EXAMPLE_PROMPTS.map((ex, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setPrompt(ex)}
              className="rounded-sm border border-border bg-elevated px-2.5 py-1 text-left text-xs text-secondary hover:border-primary/40 hover:text-foreground"
            >
              Try example #{i + 1}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-4">
          <div className="flex flex-wrap items-center gap-4">
            <Select
              value={preferredMode}
              onChange={(e) => setPreferredMode(e.target.value)}
              className="w-52 text-xs"
              aria-label="Preferred Mode"
            >
              <option value="auto">Auto-detect Optimal Mode</option>
              <option value="automation">Traditional Automation (0 AI cost)</option>
              <option value="ai_agents">AI Agents Workflow</option>
              <option value="hybrid">Hybrid Intelligence</option>
            </Select>

            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={includeApproval}
                onChange={(e) => setIncludeApproval(e.target.checked)}
                className="accent-primary"
              />
              <span>Require Human Approval gate for outbound actions</span>
            </label>
          </div>

          <Button
            type="button"
            loading={generateMutation.isPending}
            disabled={prompt.trim().length < 5}
            onClick={() => generateMutation.mutate()}
          >
            <Sparkles className="h-4 w-4" /> Generate Validated Workflow
          </Button>
        </div>

        {errorMsg && (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            {errorMsg}
          </div>
        )}
      </Card>

      {generated && (
        <Card className="p-6 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded-sm border border-primary/30 bg-primary/10 px-2 py-0.5 text-xs font-medium uppercase text-primary">
                  {generated.mode.replace(/_/g, " ")}
                </span>
                <span className="text-xs text-muted">{generated.steps.length} validated nodes</span>
              </div>
              <h2 className="mt-2 text-lg font-semibold text-foreground">
                {generated.suggested_name}
              </h2>
              <p className="mt-1 text-sm text-secondary">{generated.explanation}</p>
            </div>

            <Button
              type="button"
              loading={createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              Open in Visual Studio <ArrowRight className="h-4 w-4" />
            </Button>
          </div>

          {generated.missing_integrations.length > 0 && (
            <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-xs text-warning">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                Connect these apps in Integrations before running live:{" "}
                <strong>{generated.missing_integrations.join(", ")}</strong>
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
            {generated.steps.map((s, idx) => (
              <div
                key={s.step_key}
                className="rounded-md border border-border bg-elevated/60 p-3 space-y-1"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-foreground">
                    {idx + 1}. {s.title}
                  </span>
                  <span className="font-mono text-[10px] text-primary">{s.node_type}</span>
                </div>
                <div className="text-[11px] text-muted">
                  Depends on: {s.depends_on.length > 0 ? s.depends_on.join(", ") : "Trigger root"}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
