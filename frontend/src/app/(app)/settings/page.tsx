"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button, Card, ErrorState, Input, Select, Skeleton } from "@/components/ui/primitives";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const profileQuery = useQuery({ queryKey: ["me"], queryFn: api.getProfile });
  const modelsQuery = useQuery({ queryKey: ["me", "models"], queryFn: api.listModels });

  const [displayName, setDisplayName] = useState("");
  const [defaultModel, setDefaultModel] = useState("gemini-3.5-flash-lite");
  const [tokenBudget, setTokenBudget] = useState("100000");
  const [costLimit, setCostLimit] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const p = profileQuery.data;
    if (!p) return;
    setDisplayName(p.display_name ?? "");
    setDefaultModel(p.default_model);
    setTokenBudget(String(p.default_token_budget));
    setCostLimit(p.monthly_cost_limit_usd ?? "");
  }, [profileQuery.data]);

  const updateMutation = useMutation({
    mutationFn: () =>
      api.updateProfile({
        display_name: displayName || null,
        default_model: defaultModel,
        default_token_budget: Number(tokenBudget) || 100000,
        monthly_cost_limit_usd: costLimit ? costLimit : null,
      }),
    onSuccess: () => {
      setSaved(true);
      queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });

  if (profileQuery.isPending) {
    return <Skeleton className="h-80 w-full" />;
  }
  if (profileQuery.isError) {
    return (
      <ErrorState
        message={(profileQuery.error as ApiError).message}
        requestId={(profileQuery.error as ApiError).requestId}
        onRetry={() => profileQuery.refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workspace Settings"
        description="Configure default Gemini model selection, execution token budgets, and profile preferences."
        actions={
          <Link href="/settings/security">
            <Button variant="secondary" size="sm">
              <ShieldCheck className="h-4 w-4" />
              Profile &amp; Security
            </Button>
          </Link>
        }
      />

      {saved && (
        <div className="rounded-sm border border-success/40 bg-success/10 px-4 py-2 text-sm text-success">
          Settings updated.
        </div>
      )}

      <Card className="max-w-2xl space-y-5 p-6">
        <div>
          <label htmlFor="set-name" className="mb-1 block text-xs font-medium text-secondary">
            Display Name
          </label>
          <Input
            id="set-name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </div>

        <div>
          <label htmlFor="set-model" className="mb-1 block text-xs font-medium text-secondary">
            Default Gemini Model
          </label>
          <Select
            id="set-model"
            value={defaultModel}
            onChange={(e) => setDefaultModel(e.target.value)}
          >
            {Array.from(
              new Set([
                defaultModel,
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
          {modelsQuery.data && (
            <p className="mt-1 font-mono text-[11px] text-secondary">
              Backend configured: {modelsQuery.data.configured_default} · Automatic fallback:{" "}
              {modelsQuery.data.fallback_model}
            </p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="set-budget" className="mb-1 block text-xs font-medium text-secondary">
              Default Workflow Token Budget
            </label>
            <Input
              id="set-budget"
              type="number"
              value={tokenBudget}
              onChange={(e) => setTokenBudget(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="set-cost" className="mb-1 block text-xs font-medium text-secondary">
              Monthly Estimated Cost Cap (USD, optional)
            </label>
            <Input
              id="set-cost"
              type="number"
              step="0.01"
              placeholder="e.g., 25.00"
              value={costLimit}
              onChange={(e) => setCostLimit(e.target.value)}
            />
          </div>
        </div>

        <div className="flex justify-end border-t border-border pt-4">
          <Button
            loading={updateMutation.isPending}
            onClick={() => {
              setSaved(false);
              updateMutation.mutate();
            }}
          >
            Save Settings
          </Button>
        </div>
      </Card>
    </div>
  );
}
