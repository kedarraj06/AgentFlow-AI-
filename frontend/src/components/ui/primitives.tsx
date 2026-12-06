"use client";

import React from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Inbox,
  Loader2,
  PauseCircle,
  RefreshCw,
  Search,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";

/* --------------------------------- Button --------------------------------- */
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "outline";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", loading, disabled, children, ...props }, ref) => {
    const variants: Record<NonNullable<ButtonProps["variant"]>, string> = {
      primary:
        "bg-primary text-primary-foreground hover:bg-primary-hover border border-transparent shadow-xs",
      secondary:
        "bg-elevated text-foreground hover:bg-hover border border-border",
      outline:
        "bg-transparent text-foreground hover:bg-hover border border-border",
      ghost: "bg-transparent text-secondary hover:text-foreground hover:bg-hover border border-transparent",
      danger: "bg-destructive/15 text-destructive hover:bg-destructive/25 border border-destructive/40",
    };
    const sizes: Record<NonNullable<ButtonProps["size"]>, string> = {
      sm: "h-8 px-3 text-xs gap-1.5",
      md: "h-9 px-4 text-sm gap-2",
      lg: "h-10 px-5 text-sm gap-2",
    };
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cn(
          "inline-flex items-center justify-center rounded-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-50",
          variants[variant],
          sizes[size],
          className
        )}
        {...props}
      >
        {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {children}
      </button>
    );
  }
);
Button.displayName = "Button";

/* ---------------------------------- Card ---------------------------------- */
export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-md border border-border bg-surface text-foreground",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/* ---------------------------------- Input --------------------------------- */
export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      "h-9 w-full rounded-sm border border-border bg-elevated px-3 text-sm text-foreground placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50",
      className
    )}
    {...props}
  />
));
Input.displayName = "Input";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      "w-full rounded-sm border border-border bg-elevated px-3 py-2 text-sm text-foreground placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50",
      className
    )}
    {...props}
  />
));
Textarea.displayName = "Textarea";

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      "h-9 w-full rounded-sm border border-border bg-elevated px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50",
      className
    )}
    {...props}
  >
    {children}
  </select>
));
Select.displayName = "Select";

/* ------------------------------- StatusBadge ------------------------------ */
export function StatusBadge({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  const map: Record<
    string,
    { label: string; style: string; Icon: React.ComponentType<{ className?: string }> }
  > = {
    completed: {
      label: "Completed",
      style: "bg-success/15 text-success border-success/30",
      Icon: CheckCircle2,
    },
    approved: {
      label: "Approved",
      style: "bg-success/15 text-success border-success/30",
      Icon: CheckCircle2,
    },
    active: {
      label: "Active",
      style: "bg-success/15 text-success border-success/30",
      Icon: CheckCircle2,
    },
    running: {
      label: "Running",
      style: "bg-info/15 text-info border-info/30",
      Icon: Loader2,
    },
    queued: {
      label: "Queued",
      style: "bg-info/15 text-info border-info/30",
      Icon: Clock,
    },
    pending: {
      label: "Pending",
      style: "bg-warning/15 text-warning border-warning/30",
      Icon: Clock,
    },
    waiting_for_approval: {
      label: "Needs Approval",
      style: "bg-warning/15 text-warning border-warning/30",
      Icon: PauseCircle,
    },
    retrying: {
      label: "Retrying",
      style: "bg-warning/15 text-warning border-warning/30",
      Icon: RefreshCw,
    },
    failed: {
      label: "Failed",
      style: "bg-destructive/15 text-destructive border-destructive/30",
      Icon: XCircle,
    },
    rejected: {
      label: "Rejected",
      style: "bg-destructive/15 text-destructive border-destructive/30",
      Icon: XCircle,
    },
    cancelled: {
      label: "Cancelled",
      style: "bg-elevated text-secondary border-border",
      Icon: XCircle,
    },
    sensitive: {
      label: "Sensitive",
      style: "bg-warning/15 text-warning border-warning/30",
      Icon: AlertCircle,
    },
    standard: {
      label: "Standard",
      style: "bg-info/15 text-info border-info/30",
      Icon: CheckCircle2,
    },
    read_only: {
      label: "Read Only",
      style: "bg-elevated text-secondary border-border",
      Icon: CheckCircle2,
    },
  };

  const entry = map[normalized] ?? {
    label: status.replace(/_/g, " "),
    style: "bg-elevated text-secondary border-border",
    Icon: Clock,
  };
  const Icon = entry.Icon;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs font-medium",
        entry.style
      )}
    >
      <Icon
        className={cn("h-3.5 w-3.5", normalized === "running" && "animate-spin")}
        aria-hidden="true"
      />
      <span>{entry.label}</span>
    </span>
  );
}

/* -------------------------------- Skeleton -------------------------------- */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-elevated", className)} />;
}

/* ------------------------------- EmptyState ------------------------------- */
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <Card className="flex flex-col items-center justify-center p-10 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-lg border border-border bg-elevated text-secondary">
        <Inbox className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="text-base font-semibold text-foreground">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-secondary">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </Card>
  );
}

/* ------------------------------- ErrorState ------------------------------- */
export function ErrorState({
  title = "Something went wrong",
  message,
  requestId,
  onRetry,
}: {
  title?: string;
  message: string;
  requestId?: string;
  onRetry?: () => void;
}) {
  return (
    <Card className="border-destructive/40 bg-destructive/5 p-6">
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
        <div className="flex-1 space-y-2">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          <p className="text-sm text-secondary">{message}</p>
          {requestId && (
            <p className="font-mono text-xs text-secondary">
              Request ID: <span className="text-foreground">{requestId}</span>
            </p>
          )}
          {onRetry && (
            <div className="pt-1">
              <Button variant="secondary" size="sm" onClick={onRetry}>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Retry
              </Button>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------- SearchField ------------------------------ */
export function SearchField({
  value,
  onChange,
  placeholder = "Search...",
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cn("relative", className)}>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary"
        aria-hidden="true"
      />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="pl-9"
        aria-label={placeholder}
      />
    </div>
  );
}

/* --------------------------- ConfirmationDialog --------------------------- */
export function ConfirmationDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <Card className="w-full max-w-md rounded-lg border border-border bg-surface p-6">
        <h2 id="confirm-dialog-title" className="text-base font-semibold text-foreground">
          {title}
        </h2>
        <p className="mt-2 text-sm text-secondary">{description}</p>
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="secondary" onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button
            variant={destructive ? "danger" : "primary"}
            onClick={onConfirm}
            loading={loading}
          >
            {confirmLabel}
          </Button>
        </div>
      </Card>
    </div>
  );
}
