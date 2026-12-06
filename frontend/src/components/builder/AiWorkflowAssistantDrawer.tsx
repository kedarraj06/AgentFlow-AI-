"use client";

import React, { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, Send, Sparkles, X } from "lucide-react";
import { Button, Input } from "@/components/ui/primitives";
import { api } from "@/services/endpoints";
import type { AiWorkflowEditResult, WorkflowStepInput } from "@/types/api";

const COPILOT_SUGGESTIONS = [
  "Add a Google Sheets node to log incoming data",
  "Create a condition for Hot leads",
  "Add an approval step before sending emails",
  "Explain what this workflow does",
];

export function AiWorkflowAssistantDrawer({
  open,
  workflowId,
  onApplyProposedSteps,
  onClose,
}: {
  open: boolean;
  workflowId: string;
  onApplyProposedSteps: (steps: WorkflowStepInput[]) => void;
  onClose: () => void;
}) {
  const [prompt, setPrompt] = useState("");
  const [proposal, setProposal] = useState<AiWorkflowEditResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const editMutation = useMutation({
    mutationFn: (instruction: string) => api.aiEditWorkflow(workflowId, { prompt: instruction }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setProposal(res);
    },
    onError: (err) => setErrorMsg((err as Error).message),
  });

  if (!open) return null;

  return (
    <aside
      className="fixed inset-y-14 right-0 z-30 flex w-full sm:w-[360px] flex-col border-l border-border bg-surface shadow-xl md:relative md:inset-y-auto md:z-10 md:shadow-none"
      aria-label="AI Workflow Copilot"
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-sm bg-primary/15 text-primary">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-xs font-semibold text-foreground">AI Copilot</h2>
            <p className="text-[11px] text-secondary">Edit or explain graph in English</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close AI Copilot"
          className="rounded-sm p-1 text-secondary hover:bg-hover hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="space-y-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Quick Commands
          </span>
          <div className="flex flex-col gap-1.5">
            {COPILOT_SUGGESTIONS.map((cmd) => (
              <button
                key={cmd}
                type="button"
                onClick={() => {
                  setPrompt(cmd);
                  editMutation.mutate(cmd);
                }}
                className="rounded-md border border-border bg-elevated/50 px-3 py-2 text-left text-xs text-foreground transition-colors hover:border-primary/40 hover:bg-hover"
              >
                {cmd}
              </button>
            ))}
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
            {errorMsg}
          </div>
        )}

        {proposal && (
          <div className="rounded-md border border-primary/40 bg-primary/5 p-3.5 space-y-3 text-xs">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-primary">
                Proposed Changes
              </span>
              <h3 className="mt-1 font-semibold text-foreground">{proposal.diff_summary}</h3>
              <p className="mt-1 text-secondary leading-relaxed">{proposal.explanation}</p>
            </div>

            {proposal.missing_integrations.length > 0 && (
              <p className="rounded-sm bg-warning/10 px-2.5 py-1.5 text-warning">
                Requires setup: {proposal.missing_integrations.join(", ")}
              </p>
            )}

            <div className="space-y-1 max-h-40 overflow-y-auto">
              {proposal.steps.map((s, idx) => (
                <div
                  key={s.step_key}
                  className="flex items-center justify-between rounded-sm border border-border bg-surface px-2.5 py-1.5"
                >
                  <span className="truncate font-medium text-foreground">
                    {idx + 1}. {s.title}
                  </span>
                  <span className="font-mono text-[10px] text-muted">{s.node_type}</span>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                className="flex-1"
                onClick={() => {
                  onApplyProposedSteps(proposal.steps);
                  setProposal(null);
                  setPrompt("");
                }}
              >
                <Check className="h-3.5 w-3.5" /> Apply Changes
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setProposal(null)}
              >
                Reject
              </Button>
            </div>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (prompt.trim().length >= 3) editMutation.mutate(prompt.trim());
        }}
        className="flex items-center gap-2 border-t border-border p-3"
      >
        <Input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Describe workflow edit..."
          className="h-9 text-xs"
        />
        <Button
          type="submit"
          size="sm"
          loading={editMutation.isPending}
          disabled={prompt.trim().length < 3}
          aria-label="Send command"
        >
          <Send className="h-3.5 w-3.5" />
        </Button>
      </form>
    </aside>
  );
}
