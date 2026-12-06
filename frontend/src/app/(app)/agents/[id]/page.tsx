"use client";

import React, { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/layout/PageHeader";
import { MarkdownRenderer } from "@/components/responses";
import {
  Button,
  Card,
  ErrorState,
  Input,
  Select,
  Skeleton,
  Textarea,
} from "@/components/ui/primitives";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";

export default function AgentConfigPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();

  const agentQuery = useQuery({
    queryKey: ["agents", id],
    queryFn: () => api.getAgent(id),
    enabled: Boolean(id),
  });
  const toolsQuery = useQuery({ queryKey: ["tools"], queryFn: api.listTools });
  const modelsQuery = useQuery({ queryKey: ["me", "models"], queryFn: api.listModels });

  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [modelName, setModelName] = useState("gemini-3.5-flash-lite");
  const [temperature, setTemperature] = useState("0.3");
  const [timeoutSec, setTimeoutSec] = useState("60");
  const [maxRetries, setMaxRetries] = useState("2");
  const [isActive, setIsActive] = useState(true);
  const [toolKeys, setToolKeys] = useState<string[]>([]);
  const [savedBanner, setSavedBanner] = useState(false);
  const [previewInstructions, setPreviewInstructions] = useState(false);

  useEffect(() => {
    const a = agentQuery.data;
    if (!a) return;
    setName(a.name);
    setRole(a.role);
    setDescription(a.description);
    setInstructions(a.system_instructions);
    setModelName(a.model_name);
    setTemperature(String(a.model_params?.temperature ?? 0.3));
    setTimeoutSec(String(a.timeout_seconds));
    setMaxRetries(String(a.max_retries));
    setIsActive(a.is_active);
    setToolKeys(a.tools.map((t) => t.key));
  }, [agentQuery.data]);

  const updateMutation = useMutation({
    mutationFn: () =>
      api.updateAgent(id, {
        name,
        role,
        description,
        system_instructions: instructions,
        model_name: modelName,
        model_params: { temperature: Number(temperature) || 0.3, max_output_tokens: 2048 },
        timeout_seconds: Number(timeoutSec) || 60,
        max_retries: Number(maxRetries) || 2,
        is_active: isActive,
        tool_keys: toolKeys,
      }),
    onSuccess: () => {
      setSavedBanner(true);
      queryClient.invalidateQueries({ queryKey: ["agents"] });
    },
  });

  if (agentQuery.isPending) {
    return <Skeleton className="h-96 w-full" />;
  }
  if (agentQuery.isError) {
    return (
      <ErrorState
        message={(agentQuery.error as ApiError).message}
        requestId={(agentQuery.error as ApiError).requestId}
        onRetry={() => agentQuery.refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Configure: ${agentQuery.data.name}`}
        description="Update agent instructions, Gemini model, execution limits, and tool allowlists."
      />

      {savedBanner && (
        <div className="rounded-sm border border-success/40 bg-success/10 px-4 py-2 text-sm text-success">
          Agent configuration saved.
        </div>
      )}
      {updateMutation.isError && (
        <div className="rounded-sm border border-destructive/40 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {(updateMutation.error as ApiError).message}
        </div>
      )}

      <Card className="space-y-5 p-6">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-secondary">Name</label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-secondary">Role</label>
            <Input value={role} onChange={(e) => setRole(e.target.value)} />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-secondary">Description</label>
          <Input value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label className="block text-xs font-medium text-secondary">
              System Instructions
            </label>
            <button
              type="button"
              onClick={() => setPreviewInstructions((p) => !p)}
              className="text-xs font-medium text-primary hover:underline"
            >
              {previewInstructions ? "Edit Raw Instructions" : "Preview Formatted"}
            </button>
          </div>
          {previewInstructions ? (
            <div className="rounded-sm border border-border bg-elevated p-4">
              <MarkdownRenderer content={instructions || "_No instructions configured._"} />
            </div>
          ) : (
            <Textarea
              rows={6}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
            />
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-4">
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-secondary">Model</label>
            <Select value={modelName} onChange={(e) => setModelName(e.target.value)}>
              {Array.from(
                new Set([
                  modelName,
                  ...(modelsQuery.data?.models ?? [
                    "gemini-3.5-flash-lite",
                    "gemini-3.5-flash",
                    "gemini-2.5-pro",
                  ]),
                ])
              ).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-secondary">Temperature</label>
            <Input
              type="number"
              step="0.1"
              value={temperature}
              onChange={(e) => setTemperature(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-secondary">Timeout (s)</label>
            <Input
              type="number"
              value={timeoutSec}
              onChange={(e) => setTimeoutSec(e.target.value)}
            />
          </div>
        </div>

        <div className="flex items-center gap-6">
          <div className="w-32">
            <label className="mb-1 block text-xs font-medium text-secondary">Max Retries</label>
            <Input
              type="number"
              value={maxRetries}
              onChange={(e) => setMaxRetries(e.target.value)}
            />
          </div>
          <label className="mt-4 inline-flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            Agent Enabled
          </label>
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-secondary">Permitted Tools</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {(toolsQuery.data ?? []).map((t) => (
              <label
                key={t.key}
                className="flex cursor-pointer items-start gap-2.5 rounded-sm border border-border bg-elevated p-3"
              >
                <input
                  type="checkbox"
                  checked={toolKeys.includes(t.key)}
                  onChange={() =>
                    setToolKeys((prev) =>
                      prev.includes(t.key) ? prev.filter((k) => k !== t.key) : [...prev, t.key]
                    )
                  }
                  className="mt-0.5"
                />
                <div>
                  <p className="text-xs font-semibold text-foreground">
                    {t.name} <span className="font-mono text-[10px]">({t.risk_level})</span>
                  </p>
                  <p className="text-xs text-secondary">{t.description}</p>
                </div>
              </label>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-3 border-t border-border pt-4">
          <Button variant="secondary" onClick={() => router.push("/agents")}>
            Back
          </Button>
          <Button
            loading={updateMutation.isPending}
            onClick={() => {
              setSavedBanner(false);
              updateMutation.mutate();
            }}
          >
            Save Configuration
          </Button>
        </div>
      </Card>
    </div>
  );
}
