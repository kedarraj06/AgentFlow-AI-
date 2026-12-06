"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Flame, MailCheck, Snowflake, Sun, Users, X } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  SearchField,
  Select,
  Skeleton,
} from "@/components/ui/primitives";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";
import type { BusinessLead } from "@/types/api";

export default function LeadsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [selectedLead, setSelectedLead] = useState<BusinessLead | null>(null);

  const statsQuery = useQuery({
    queryKey: ["leads", "stats"],
    queryFn: api.getLeadStats,
  });

  const leadsQuery = useQuery({
    queryKey: ["leads", "list", categoryFilter, search],
    queryFn: () =>
      api.listLeads({
        category: categoryFilter || undefined,
        search: search || undefined,
      }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, lead_status }: { id: string; lead_status: BusinessLead["lead_status"] }) =>
      api.updateLeadStatus(id, lead_status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["leads"] });
    },
  });

  const stats = statsQuery.data;
  const leads = useMemo(() => leadsQuery.data?.items ?? [], [leadsQuery.data]);

  if (statsQuery.isLoading || leadsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-14 w-full" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (statsQuery.isError || leadsQuery.isError) {
    return (
      <ErrorState
        message={
          leadsQuery.error instanceof ApiError
            ? leadsQuery.error.message
            : "Failed to load leads pipeline"
        }
        onRetry={() => {
          statsQuery.refetch();
          leadsQuery.refetch();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Leads & CRM Pipeline"
        description="Real-time scored customer enquiries from Google Forms and Webhook automations. Zero fabricated metrics."
        actions={
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={() => api.exportLeads("csv")}>
              <Download className="h-3.5 w-3.5" /> CSV
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => api.exportLeads("xlsx")}>
              <Download className="h-3.5 w-3.5" /> Excel (.xlsx)
            </Button>
          </div>
        }
      />

      {/* Real KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Total Leads</span>
            <Users className="h-4 w-4 text-primary" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-foreground">
            {stats?.total_leads ?? 0}
          </div>
          <div className="mt-1 text-xs text-secondary">
            Avg Score: {stats?.avg_score ?? 0} / 100
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Hot Leads</span>
            <Flame className="h-4 w-4 text-destructive" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-foreground">
            {stats?.hot_leads ?? 0}
          </div>
          <div className="mt-1 text-xs text-secondary">Warm: {stats?.warm_leads ?? 0}</div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Contacted via Gmail</span>
            <MailCheck className="h-4 w-4 text-success" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-foreground">
            {stats?.contacted_leads ?? 0}
          </div>
          <div className="mt-1 text-xs text-secondary">Approved outbound sends</div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Reported Pipeline Budget</span>
            <Sun className="h-4 w-4 text-warning" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-foreground">
            ${(stats?.pipeline_budget_usd ?? 0).toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-secondary">Cold leads: {stats?.cold_leads ?? 0}</div>
        </Card>
      </div>

      {/* Category Distribution Chart */}
      {stats && stats.total_leads > 0 && (
        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold text-foreground">Lead Category Distribution</h2>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.by_category}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                <XAxis dataKey="category" stroke="var(--text-secondary)" fontSize={12} />
                <YAxis allowDecimals={false} stroke="var(--text-secondary)" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-default)",
                    color: "var(--text-primary)",
                  }}
                />
                <Bar dataKey="count" fill="var(--accent-primary)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}

      {/* Filter & Leads Table */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder="Search customer, company, email..."
          className="w-full sm:w-80"
        />
        <Select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="w-full sm:w-44"
          aria-label="Filter by lead category"
        >
          <option value="">All Categories</option>
          <option value="Hot">Hot</option>
          <option value="Warm">Warm</option>
          <option value="Cold">Cold</option>
        </Select>
      </div>

      {leads.length === 0 ? (
        <EmptyState
          title="No leads captured yet"
          description="Use the Google Forms Lead Qualification template or send a lead webhook payload to start qualifying leads automatically."
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-elevated/60 text-muted uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3">Lead</th>
                <th className="px-4 py-3">Requirement</th>
                <th className="px-4 py-3">Budget</th>
                <th className="px-4 py-3">Score</th>
                <th className="px-4 py-3">Email Sent</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {leads.map((lead) => (
                <tr
                  key={lead.id}
                  onClick={() => setSelectedLead(lead)}
                  className="cursor-pointer hover:bg-hover/40"
                >
                  <td className="px-4 py-3">
                    <div className="font-semibold text-foreground">
                      {lead.customer_name || lead.email}
                    </div>
                    <div className="text-secondary">
                      {lead.company_name ? `${lead.company_name} • ` : ""}
                      {lead.email}
                    </div>
                  </td>
                  <td className="max-w-xs px-4 py-3 text-secondary">
                    <span className="line-clamp-2">{lead.product_requirement || "—"}</span>
                  </td>
                  <td className="px-4 py-3 font-mono text-foreground">
                    {lead.budget != null ? `$${lead.budget.toLocaleString()}` : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 font-semibold ${
                        lead.lead_category === "Hot"
                          ? "border-destructive/30 bg-destructive/10 text-destructive"
                          : lead.lead_category === "Warm"
                            ? "border-warning/30 bg-warning/10 text-warning"
                            : "border-border bg-elevated text-secondary"
                      }`}
                    >
                      {lead.lead_category === "Cold" && <Snowflake className="h-3 w-3" />}
                      {lead.lead_score} ({lead.lead_category})
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {lead.email_sent ? (
                      <span className="text-success font-medium">Sent</span>
                    ) : (
                      <span className="text-muted">Not sent</span>
                    )}
                  </td>
                  <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                    <Select
                      value={lead.lead_status}
                      onChange={(e) =>
                        statusMutation.mutate({
                          id: lead.id,
                          lead_status: e.target.value as BusinessLead["lead_status"],
                        })
                      }
                      className="h-8 w-36 text-xs"
                    >
                      <option value="new">New</option>
                      <option value="pending_approval">Pending Approval</option>
                      <option value="contacted">Contacted</option>
                      <option value="qualified">Qualified</option>
                      <option value="converted">Converted</option>
                      <option value="archived">Archived</option>
                    </Select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {/* Slide-over Lead Details Drawer */}
      {selectedLead && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50"
          onClick={() => setSelectedLead(null)}
          role="dialog"
          aria-modal="true"
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-md flex-col border-l border-border bg-surface shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  {selectedLead.customer_name || selectedLead.email}
                </h2>
                <p className="text-xs text-secondary">
                  {selectedLead.company_name || "Individual Inquiry"} • {selectedLead.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLead(null)}
                aria-label="Close lead details"
                className="rounded-sm p-1.5 text-secondary hover:bg-hover hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-md border border-border bg-elevated/40 p-3">
                  <div className="text-muted">Score &amp; Band</div>
                  <div className="mt-1 text-base font-semibold text-foreground">
                    {selectedLead.lead_score} / 100 ({selectedLead.lead_category})
                  </div>
                </div>
                <div className="rounded-md border border-border bg-elevated/40 p-3">
                  <div className="text-muted">Budget / Quantity</div>
                  <div className="mt-1 text-base font-semibold text-foreground">
                    {selectedLead.budget != null
                      ? `$${selectedLead.budget.toLocaleString()}`
                      : "—"}{" "}
                    / {selectedLead.quantity ?? "—"}
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <span className="font-semibold text-secondary uppercase tracking-wider text-[11px]">
                  Product Requirement
                </span>
                <p className="rounded-md border border-border bg-elevated/30 p-3 text-sm text-foreground leading-relaxed">
                  {selectedLead.product_requirement || "No requirement details provided."}
                </p>
              </div>

              {Object.keys(selectedLead.score_breakdown || {}).length > 0 && (
                <div className="space-y-1.5">
                  <span className="font-semibold text-secondary uppercase tracking-wider text-[11px]">
                    Scoring Breakdown
                  </span>
                  <div className="divide-y divide-border rounded-md border border-border">
                    {Object.entries(selectedLead.score_breakdown).map(([k, v]) => (
                      <div key={k} className="flex justify-between px-3 py-2">
                        <span className="capitalize text-secondary">{k.replace(/_/g, " ")}</span>
                        <span className="font-mono font-medium text-foreground">{String(v)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedLead.email_draft && (
                <div className="space-y-1.5">
                  <span className="font-semibold text-secondary uppercase tracking-wider text-[11px]">
                    Outreach Email Draft
                  </span>
                  <pre className="whitespace-pre-wrap rounded-md border border-border bg-elevated/40 p-3 font-sans text-xs text-foreground leading-relaxed">
                    {selectedLead.email_draft}
                  </pre>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
