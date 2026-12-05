"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button, Card, Input, Select, Textarea } from "@/components/ui/primitives";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";

const agentSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters"),
  role: z.string().min(2, "Role is required"),
  description: z.string().max(1000).optional(),
  system_instructions: z.string().min(10, "Provide clear system instructions"),
  model_name: z.string().min(2),
  temperature: z.coerce.number().min(0).max(2),
  timeout_seconds: z.coerce.number().int().min(5).max(300),
  max_retries: z.coerce.number().int().min(0).max(5),
});

type AgentFormValues = z.infer<typeof agentSchema>;

export default function NewAgentPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [selectedTools, setSelectedTools] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const toolsQuery = useQuery({ queryKey: ["tools"], queryFn: api.listTools });
  const modelsQuery = useQuery({ queryKey: ["me", "models"], queryFn: api.listModels });

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<AgentFormValues>({
    resolver: zodResolver(agentSchema),
    defaultValues: {
      model_name: "gemini-3.5-flash-lite",
      temperature: 0.3,
      timeout_seconds: 60,
      max_retries: 2,
    },
  });

  const createMutation = useMutation({
    mutationFn: (values: AgentFormValues) =>
      api.createAgent({
        name: values.name,
        role: values.role,
        description: values.description ?? "",
        system_instructions: values.system_instructions,
        provider: "gemini",
        model_name: values.model_name,
        model_params: { temperature: values.temperature, max_output_tokens: 2048 },
        timeout_seconds: values.timeout_seconds,
        max_retries: values.max_retries,
        is_active: true,
        tool_keys: selectedTools,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["agents"] });
      router.push("/agents");
    },
    onError: (err) => {
      setSubmitError(err instanceof ApiError ? err.message : "Failed to create agent.");
    },
  });

  const toggleTool = (key: string) => {
    setSelectedTools((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Create Agent"
        description="Define a reusable AI agent persona with Gemini model configuration and tool permissions."
      />

      {submitError && (
        <div className="rounded-sm border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {submitError}
        </div>
      )}

      <Card className="p-6">
        <form onSubmit={handleSubmit((v) => createMutation.mutate(v))} className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="ag-name" className="mb-1 block text-xs font-medium text-secondary">
                Agent Name
              </label>
              <Input id="ag-name" placeholder="e.g., Technical Researcher" {...register("name")} />
              {errors.name && <p className="mt-1 text-xs text-destructive">{errors.name.message}</p>}
            </div>

            <div>
              <label htmlFor="ag-role" className="mb-1 block text-xs font-medium text-secondary">
                Role Identifier
              </label>
              <Input id="ag-role" placeholder="e.g., researcher" {...register("role")} />
              {errors.role && <p className="mt-1 text-xs text-destructive">{errors.role.message}</p>}
            </div>
          </div>

          <div>
            <label htmlFor="ag-desc" className="mb-1 block text-xs font-medium text-secondary">
              Description
            </label>
            <Input
              id="ag-desc"
              placeholder="Short capability summary shown to workflow planners..."
              {...register("description")}
            />
          </div>

          <div>
            <label htmlFor="ag-inst" className="mb-1 block text-xs font-medium text-secondary">
              System Instructions
            </label>
            <Textarea
              id="ag-inst"
              rows={5}
              placeholder="Define the agent's responsibilities, analytical rigor, and output style..."
              {...register("system_instructions")}
            />
            {errors.system_instructions && (
              <p className="mt-1 text-xs text-destructive">{errors.system_instructions.message}</p>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-4">
            <div className="md:col-span-2">
              <label htmlFor="ag-model" className="mb-1 block text-xs font-medium text-secondary">
                Gemini Model
              </label>
              <Select id="ag-model" {...register("model_name")}>
                {(modelsQuery.data?.models ?? ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-2.5-pro"]).map(
                  (m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  )
                )}
              </Select>
            </div>

            <div>
              <label htmlFor="ag-temp" className="mb-1 block text-xs font-medium text-secondary">
                Temperature
              </label>
              <Input id="ag-temp" type="number" step="0.1" {...register("temperature")} />
            </div>

            <div>
              <label htmlFor="ag-timeout" className="mb-1 block text-xs font-medium text-secondary">
                Timeout (sec)
              </label>
              <Input id="ag-timeout" type="number" {...register("timeout_seconds")} />
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-secondary">Approved Tool Permissions</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {(toolsQuery.data ?? []).map((t) => (
                <label
                  key={t.key}
                  className="flex cursor-pointer items-start gap-2.5 rounded-sm border border-border bg-elevated p-3"
                >
                  <input
                    type="checkbox"
                    checked={selectedTools.includes(t.key)}
                    onChange={() => toggleTool(t.key)}
                    className="mt-0.5"
                  />
                  <div>
                    <p className="text-xs font-semibold text-foreground">
                      {t.name}{" "}
                      <span className="font-mono text-[10px] text-secondary">({t.risk_level})</span>
                    </p>
                    <p className="text-xs text-secondary">{t.description}</p>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t border-border pt-4">
            <Button type="button" variant="secondary" onClick={() => router.push("/agents")}>
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting || createMutation.isPending}>
              Create Agent
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
