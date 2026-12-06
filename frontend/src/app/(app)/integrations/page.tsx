"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Plug,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  SearchField,
  Skeleton,
  StatusBadge,
} from "@/components/ui/primitives";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";
import type { IntegrationCatalogItem } from "@/types/api";

export default function IntegrationsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [modalItem, setModalItem] = useState<IntegrationCatalogItem | null>(null);
  const [accountLabel, setAccountLabel] = useState("");
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const catalogQuery = useQuery({
    queryKey: ["integrations", "catalog"],
    queryFn: api.listIntegrationCatalog,
  });
  const connsQuery = useQuery({
    queryKey: ["integrations", "list"],
    queryFn: api.listIntegrations,
  });

  const connectMutation = useMutation({
    mutationFn: () => {
      if (!modalItem) throw new Error("No provider selected");
      return api.connectIntegration({
        provider: modalItem.provider,
        account_label: accountLabel.trim() || modalItem.name,
        credentials: fieldValues,
      });
    },
    onSuccess: (conn) => {
      setBanner({ kind: "ok", text: `Connected ${conn.account_label} (${conn.provider}).` });
      setModalItem(null);
      setFieldValues({});
      setAccountLabel("");
      queryClient.invalidateQueries({ queryKey: ["integrations", "list"] });
    },
    onError: (err) => {
      setBanner({
        kind: "err",
        text: err instanceof ApiError ? `${err.message} (${err.requestId})` : (err as Error).message,
      });
    },
  });

  const oauthMutation = useMutation({
    mutationFn: api.startGoogleOAuth,
    onSuccess: ({ authorization_url }) => {
      window.location.href = authorization_url;
    },
    onError: (err) => {
      setBanner({
        kind: "err",
        text: err instanceof ApiError ? err.message : "Could not start Google OAuth flow.",
      });
    },
  });

  const testMutation = useMutation({
    mutationFn: (id: string) => api.testIntegration(id),
    onSuccess: (res) => {
      setBanner({
        kind: res.connected ? "ok" : "err",
        text: `${res.connected ? "Connection healthy" : "Check failed"}: ${res.detail}`,
      });
      queryClient.invalidateQueries({ queryKey: ["integrations", "list"] });
    },
    onError: (err) => {
      setBanner({ kind: "err", text: (err as Error).message });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.disconnectIntegration(id),
    onSuccess: () => {
      setBanner({ kind: "ok", text: "Integration disconnected and encrypted credentials removed." });
      queryClient.invalidateQueries({ queryKey: ["integrations", "list"] });
    },
  });

  const catalog = useMemo(() => catalogQuery.data?.items ?? [], [catalogQuery.data]);
  const connections = useMemo(() => connsQuery.data?.items ?? [], [connsQuery.data]);
  const categories = useMemo(
    () => ["all", ...Array.from(new Set(catalog.map((c) => c.category)))],
    [catalog]
  );

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((item) => {
      if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.provider.toLowerCase().includes(q)
      );
    });
  }, [catalog, search, categoryFilter]);

  if (catalogQuery.isLoading || connsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-14 w-full" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Skeleton key={i} className="h-44 w-full" />
          ))}
        </div>
      </div>
    );
  }

  if (catalogQuery.isError) {
    return (
      <ErrorState
        message={
          catalogQuery.error instanceof ApiError
            ? catalogQuery.error.message
            : "Failed to load integrations catalog"
        }
        onRetry={() => catalogQuery.refetch()}
      />
    );
  }

  return (
    <div className="space-y-8">
      <PageHeader
        title="Integrations Hub"
        description="Connect Google Workspace (OAuth 2.0), messaging apps, developer tools, and BYOK LLM provider keys with encrypted storage."
      />

      {banner && (
        <div
          className={`rounded-md border px-4 py-3 text-sm ${
            banner.kind === "ok"
              ? "border-success/40 bg-success/10 text-success"
              : "border-destructive/40 bg-destructive/10 text-destructive"
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Active Connected Accounts */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-secondary">
          Connected Accounts ({connections.length})
        </h2>
        {connections.length === 0 ? (
          <EmptyState
            title="No connected integrations yet"
            description="Connect Google Workspace, Slack, Telegram, Notion, GitHub, or BYOK AI keys below to automate external actions."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {connections.map((conn) => (
              <Card key={conn.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm text-foreground">{conn.account_label}</div>
                    <div className="font-mono text-xs text-muted">
                      {conn.provider} • {conn.auth_type}
                    </div>
                  </div>
                  <StatusBadge status={conn.status === "connected" ? "active" : "failed"} />
                </div>

                {Object.keys(conn.masked_preview || {}).length > 0 && (
                  <div className="rounded-sm bg-elevated px-2.5 py-1.5 font-mono text-[11px] text-secondary">
                    {Object.entries(conn.masked_preview).map(([k, v]) => (
                      <div key={k}>
                        {k}: {v}
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={testMutation.isPending}
                    onClick={() => testMutation.mutate(conn.id)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Test
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    loading={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate(conn.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Disconnect
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Integration Catalog */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-sm border px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                  categoryFilter === cat
                    ? "border-primary/40 bg-primary/15 text-primary"
                    : "border-border bg-surface text-secondary hover:text-foreground"
                }`}
              >
                {cat.replace(/_/g, " ")}
              </button>
            ))}
          </div>
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder="Search integrations..."
            className="w-full sm:w-64"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredCatalog.map((item) => {
            const connectedCount = connections.filter((c) => c.provider === item.provider).length;
            return (
              <Card key={item.provider} className="flex flex-col justify-between p-5 space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-elevated text-primary">
                        {item.category === "ai_provider" ? (
                          <KeyRound className="h-4 w-4" />
                        ) : (
                          <Plug className="h-4 w-4" />
                        )}
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-foreground">{item.name}</h3>
                        <span className="text-[11px] uppercase tracking-wider text-muted">
                          {item.category.replace(/_/g, " ")}
                        </span>
                      </div>
                    </div>
                    {connectedCount > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-sm border border-success/30 bg-success/10 px-2 py-0.5 text-[11px] font-medium text-success">
                        <CheckCircle2 className="h-3 w-3" /> {connectedCount}
                      </span>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed text-secondary">{item.description}</p>
                </div>

                <div className="flex items-center justify-between border-t border-border pt-3">
                  <span className="font-mono text-[11px] text-muted">{item.auth_type}</span>
                  {item.supports_oauth ? (
                    item.oauth_configured ? (
                      <Button
                        type="button"
                        size="sm"
                        loading={oauthMutation.isPending}
                        onClick={() => oauthMutation.mutate()}
                      >
                        Connect Google OAuth <ExternalLink className="h-3.5 w-3.5" />
                      </Button>
                    ) : (
                      <span className="text-[11px] text-warning">
                        Set GOOGLE_CLIENT_ID / SECRET in backend .env
                      </span>
                    )
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setModalItem(item);
                        setAccountLabel(item.name);
                        setFieldValues({});
                      }}
                    >
                      Configure
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      </section>

      {/* Connect API Key / Webhook Modal */}
      {modalItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
        >
          <Card className="w-full max-w-md space-y-4 p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-foreground">
                Connect {modalItem.name}
              </h2>
              <button
                type="button"
                onClick={() => setModalItem(null)}
                className="rounded-sm p-1 text-muted hover:text-foreground"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-secondary">Account Label</label>
                <Input
                  value={accountLabel}
                  onChange={(e) => setAccountLabel(e.target.value)}
                  placeholder="Work / Production Account"
                />
              </div>
              {modalItem.setup_fields.map((f) => (
                <div key={f.key} className="space-y-1">
                  <label className="text-xs font-medium text-secondary">{f.label}</label>
                  <Input
                    type={f.secret ? "password" : "text"}
                    value={fieldValues[f.key] ?? ""}
                    onChange={(e) =>
                      setFieldValues((prev) => ({ ...prev, [f.key]: e.target.value }))
                    }
                    placeholder={f.placeholder || ""}
                  />
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setModalItem(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                loading={connectMutation.isPending}
                onClick={() => connectMutation.mutate()}
              >
                Encrypt &amp; Save
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
