"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronRight, Pencil, ShieldAlert, X } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { MarkdownRenderer } from "@/components/responses";
import {
  Button,
  Card,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
  Input,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
} from "@/components/ui/primitives";
import { formatRelativeDate } from "@/lib/utils";
import { ApiError } from "@/services/apiClient";
import { api } from "@/services/endpoints";
import type { ApprovalRequest } from "@/types/api";

export default function ApprovalsPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("pending");
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [rawOpenById, setRawOpenById] = useState<Record<string, boolean>>({});
  const [editOpenById, setEditOpenById] = useState<Record<string, boolean>>({});
  const [editedTextById, setEditedTextById] = useState<Record<string, string>>({});
  const [editErrorById, setEditErrorById] = useState<Record<string, string>>({});
  const [rejectTarget, setRejectTarget] = useState<ApprovalRequest | null>(null);

  const approvalsQuery = useQuery({
    queryKey: ["approvals", "list", { statusFilter }],
    queryFn: () => api.listApprovals({ status: statusFilter || undefined, limit: 50 }),
    refetchInterval: 10_000,
  });

  const decideMutation = useMutation({
    mutationFn: (vars: {
      id: string;
      decision: "approve" | "reject";
      note?: string;
      edited_payload?: Record<string, unknown>;
    }) =>
      api.decideApproval(vars.id, {
        decision: vars.decision,
        note: vars.note,
        edited_payload: vars.edited_payload,
      }),
    onSuccess: () => {
      setRejectTarget(null);
      queryClient.invalidateQueries({ queryKey: ["approvals"] });
      queryClient.invalidateQueries({ queryKey: ["executions"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
    },
  });

  const items = approvalsQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Approval Center"
        description="Inspect proposed sensitive operations and approve or reject checkpointed workflow runs."
      />

      <div className="flex items-center justify-between gap-3">
        <div className="w-52">
          <Select
            aria-label="Filter approval status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="">All</option>
          </Select>
        </div>
        <p className="text-xs text-secondary tabular-nums">{approvalsQuery.data?.total ?? 0} requests</p>
      </div>

      {approvalsQuery.isError && (
        <ErrorState
          message={(approvalsQuery.error as ApiError).message}
          requestId={(approvalsQuery.error as ApiError).requestId}
          onRetry={() => approvalsQuery.refetch()}
        />
      )}

      {approvalsQuery.isPending ? (
        <div className="space-y-4">
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="No approval requests"
          description="Sensitive tool calls and approval-gated workflow steps will pause here for your review."
        />
      ) : (
        <div className="space-y-4">
          {items.map((req) => (
            <Card key={req.id} className="space-y-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-sm bg-warning/15 text-warning">
                    <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-foreground">{req.action_summary}</h2>
                    <p className="mt-0.5 text-sm text-secondary">{req.consequences_summary}</p>
                    <div className="mt-1 flex flex-wrap gap-3 font-mono text-xs text-secondary">
                      <span>Type: {req.action_type}</span>
                      <span>Created: {formatRelativeDate(req.created_at)}</span>
                      <Link
                        href={`/executions/${req.execution_id}`}
                        className="text-primary hover:underline"
                      >
                        Inspect Execution
                      </Link>
                    </div>
                  </div>
                </div>
                <StatusBadge status={req.status} />
              </div>

              {(() => {
                const payload = req.proposed_payload ?? {};
                const nestedArgs =
                  typeof payload.arguments === "object" && payload.arguments !== null
                    ? (payload.arguments as Record<string, unknown>)
                    : payload;
                const showRaw = Boolean(rawOpenById[req.id]);
                return (
                  <div className="space-y-2 rounded-md border border-border bg-elevated p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                        Proposed Action Preview
                      </span>
                      {typeof payload.tool_key === "string" && (
                        <span className="rounded-sm border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[11px] text-primary">
                          Tool: {payload.tool_key}
                        </span>
                      )}
                    </div>
                    {typeof nestedArgs.report_title === "string" && (
                      <p className="text-sm font-semibold text-foreground">
                        {nestedArgs.report_title}
                      </p>
                    )}
                    {typeof nestedArgs.target_url === "string" && (
                      <p className="font-mono text-xs text-primary break-all">
                        Target: {nestedArgs.target_url}
                      </p>
                    )}
                    {typeof nestedArgs.summary === "string" && (
                      <MarkdownRenderer content={nestedArgs.summary} className="text-sm" />
                    )}
                    {typeof nestedArgs.agent_name === "string" && (
                      <p className="text-xs text-secondary">
                        Step <span className="font-mono text-foreground">{String(nestedArgs.step_key ?? "")}</span> · Agent:{" "}
                        <span className="font-medium text-foreground">{nestedArgs.agent_name}</span>
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setRawOpenById((prev) => ({ ...prev, [req.id]: !prev[req.id] }))
                      }
                      className="inline-flex items-center gap-1 pt-1 text-xs font-medium text-secondary hover:text-foreground"
                    >
                      {showRaw ? (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Developer JSON Payload</span>
                    </button>
                    {showRaw && (
                      <pre className="overflow-x-auto rounded-sm border border-border bg-surface p-3 font-mono text-xs text-foreground">
                        {JSON.stringify(req.proposed_payload, null, 2)}
                      </pre>
                    )}
                  </div>
                );
              })()}

              {req.status === "pending" ? (
                <div className="space-y-3 border-t border-border pt-3">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => {
                        setEditOpenById((prev) => ({ ...prev, [req.id]: !prev[req.id] }));
                        if (!editedTextById[req.id]) {
                          setEditedTextById((prev) => ({
                            ...prev,
                            [req.id]: JSON.stringify(
                              req.proposed_payload?.arguments ?? req.proposed_payload ?? {},
                              null,
                              2
                            ),
                          }));
                        }
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {editOpenById[req.id]
                          ? "Hide Payload Editor"
                          : "Edit Payload Before Approving (e.g. Email Recipient/Subject/Body)"}
                      </span>
                    </button>
                  </div>

                  {editOpenById[req.id] && (
                    <div className="space-y-1.5">
                      <Textarea
                        rows={7}
                        className="font-mono text-xs"
                        value={editedTextById[req.id] ?? "{}"}
                        onChange={(e) =>
                          setEditedTextById((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        aria-label="Edit proposed action arguments JSON"
                      />
                      {editErrorById[req.id] && (
                        <p className="text-xs text-destructive">{editErrorById[req.id]}</p>
                      )}
                    </div>
                  )}

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <Input
                      placeholder="Add review note (optional)..."
                      value={notesById[req.id] ?? ""}
                      onChange={(e) =>
                        setNotesById((prev) => ({ ...prev, [req.id]: e.target.value }))
                      }
                    />
                    <div className="flex gap-2 shrink-0">
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => setRejectTarget(req)}
                        disabled={decideMutation.isPending}
                      >
                        <X className="h-4 w-4" />
                        Reject
                      </Button>
                      <Button
                        size="sm"
                        loading={decideMutation.isPending}
                        onClick={() => {
                          let edited_payload: Record<string, unknown> | undefined;
                          if (editOpenById[req.id] && editedTextById[req.id]) {
                            try {
                              const parsed = JSON.parse(editedTextById[req.id]) as Record<
                                string,
                                unknown
                              >;
                              edited_payload = { arguments: parsed };
                              setEditErrorById((prev) => ({ ...prev, [req.id]: "" }));
                            } catch {
                              setEditErrorById((prev) => ({
                                ...prev,
                                [req.id]: "Edited payload must be valid JSON.",
                              }));
                              return;
                            }
                          }
                          decideMutation.mutate({
                            id: req.id,
                            decision: "approve",
                            note: notesById[req.id],
                            edited_payload,
                          });
                        }}
                      >
                        <Check className="h-4 w-4" />
                        {editOpenById[req.id] ? "Save Edits & Approve" : "Approve & Resume"}
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                req.decision_note && (
                  <p className="text-xs text-secondary">Decision note: {req.decision_note}</p>
                )
              )}
            </Card>
          ))}
        </div>
      )}

      <ConfirmationDialog
        open={Boolean(rejectTarget)}
        title="Reject approval request?"
        description="Rejecting will halt and fail the paused workflow execution without invoking the sensitive operation."
        confirmLabel="Reject Execution"
        destructive
        loading={decideMutation.isPending}
        onCancel={() => setRejectTarget(null)}
        onConfirm={() =>
          rejectTarget &&
          decideMutation.mutate({
            id: rejectTarget.id,
            decision: "reject",
            note: notesById[rejectTarget.id],
          })
        }
      />
    </div>
  );
}
