import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const secs = ms / 1000;
  if (secs < 60) return `${secs.toFixed(1)}s`;
  const mins = Math.floor(secs / 60);
  const rem = Math.round(secs % 60);
  return `${mins}m ${rem}s`;
}

export function formatUsd(value: string | number | null | undefined): string {
  const num = typeof value === "string" ? Number.parseFloat(value) : (value ?? 0);
  if (Number.isNaN(num)) return "$0.0000";
  if (num > 0 && num < 0.0001) return "<$0.0001";
  return `$${num.toFixed(4)}`;
}

export function formatTokens(count: number | null | undefined): string {
  return (count ?? 0).toLocaleString();
}

export function formatRelativeDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
