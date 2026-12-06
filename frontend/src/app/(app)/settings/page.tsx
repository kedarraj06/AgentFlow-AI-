"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Moon, Plug, ShieldCheck, Sun } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useTheme } from "@/components/providers";
import { Button, Card, ErrorState, Input, Select, Skeleton } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();
  const profileQuery = useQuery({ queryKey: ["me"], queryFn: api.getProfile });
  const modelsQuery = useQuery({ queryKey: ["me", "models"], queryFn: api.listModels });

  const [section, setSection] = useState<"general" | "ai" | "credentials" | "appearance">("general");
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

      {/* Organized Settings Section Navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-border pb-3">
        {(
          [
            { id: "general", label: "General & Account" },
            { id: "ai", label: "AI Providers & Budgets" },
            { id: "credentials", label: "Credentials & Security" },
            { id: "appearance", label: "Appearance" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSection(tab.id)}
            className={cn(
              "rounded-sm px-3 py-1.5 text-xs font-medium transition-colors",
              section === tab.id
                ? "bg-primary/15 text-primary"
                : "text-secondary hover:bg-hover hover:text-foreground"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {section === "general" && (
        <Card className="max-w-2xl space-y-5 p-6">
          <h2 className="text-base font-semibold text-foreground">Account Profile</h2>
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
          <div className="flex justify-end border-t border-border pt-4">
            <Button
              loading={updateMutation.isPending}
              onClick={() => {
                setSaved(false);
                updateMutation.mutate();
              }}
            >
              Save Profile
            </Button>
          </div>
        </Card>
      )}

      {section === "ai" && (
        <Card className="max-w-2xl space-y-5 p-6">
          <h2 className="text-base font-semibold text-foreground">Default Model &amp; Guardrails</h2>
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
                Configured default: {modelsQuery.data.configured_default} · Automatic fallback:{" "}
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
              Save AI Settings
            </Button>
          </div>
        </Card>
      )}

      {section === "credentials" && (
        <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
          <Card className="flex flex-col justify-between p-5 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">API Keys &amp; OAuth Connections</h2>
              <p className="mt-1 text-xs text-secondary">
                Manage encrypted BYOK OpenAI/Anthropic/Gemini keys, Google OAuth 2.0, Slack, Telegram, Notion, and GitHub connections.
              </p>
            </div>
            <Link href="/integrations">
              <Button size="sm" variant="secondary">
                <Plug className="h-3.5 w-3.5" /> Open Integrations Hub
              </Button>
            </Link>
          </Card>

          <Card className="flex flex-col justify-between p-5 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Account Security &amp; Sessions</h2>
              <p className="mt-1 text-xs text-secondary">
                Review JWT authentication status, password update, and workspace isolation settings.
              </p>
            </div>
            <Link href="/settings/security">
              <Button size="sm" variant="secondary">
                <ShieldCheck className="h-3.5 w-3.5" /> Security &amp; Profile
              </Button>
            </Link>
          </Card>
        </div>
      )}

      {section === "appearance" && (
        <Card className="max-w-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-foreground">Interface Theme</h2>
          <p className="text-xs text-secondary">
            Switch cleanly between AgentFlow AI Light and Dark workspace palettes.
          </p>
          <div className="flex items-center justify-between rounded-md border border-border bg-elevated/40 p-4">
            <div className="flex items-center gap-3">
              {theme === "dark" ? (
                <Moon className="h-5 w-5 text-primary" />
              ) : (
                <Sun className="h-5 w-5 text-primary" />
              )}
              <div>
                <div className="text-sm font-medium capitalize text-foreground">
                  {theme} Mode Active
                </div>
                <div className="text-xs text-secondary">Persisted locally in your browser</div>
              </div>
            </div>
            <Button type="button" size="sm" variant="secondary" onClick={toggleTheme}>
              Switch to {theme === "dark" ? "Light" : "Dark"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
