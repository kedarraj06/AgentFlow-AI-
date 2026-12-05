import { getSupabaseClient } from "@/lib/supabase";
import type { ApiErrorDetail } from "@/types/api";

export class ApiError extends Error {
  status: number;
  code: string;
  requestId: string;
  details: ApiErrorDetail[];

  constructor(
    message: string,
    status: number,
    code = "API_ERROR",
    requestId = "unknown",
    details: ApiErrorDetail[] = []
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

export function getApiBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000/api/v1").replace(
    /\/+$/,
    ""
  );
}

export async function getAccessToken(): Promise<string> {
  const supabase = getSupabaseClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new ApiError("Not authenticated.", 401, "UNAUTHORIZED");
  }
  return token;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string } = {}
): Promise<T> {
  const token = await getAccessToken();
  const headers = new Headers(options.headers ?? {});
  headers.set("Authorization", `Bearer ${token}`);
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (options.idempotencyKey) {
    headers.set("Idempotency-Key", options.idempotencyKey);
  }
  if (!headers.has("X-Request-ID") && typeof crypto !== "undefined" && crypto.randomUUID) {
    headers.set("X-Request-ID", `req_${crypto.randomUUID().slice(0, 12)}`);
  }

  const resp = await fetch(`${getApiBaseUrl()}${path}`, {
    ...options,
    headers,
  });

  if (resp.status === 204) {
    return undefined as T;
  }

  const text = await resp.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = {};
  }

  if (!resp.ok) {
    const errObj = (parsed.error ?? {}) as Record<string, unknown>;
    throw new ApiError(
      String(errObj.message ?? `Request failed (${resp.status})`),
      resp.status,
      String(errObj.code ?? "API_ERROR"),
      String(errObj.request_id ?? resp.headers.get("X-Request-ID") ?? "unknown"),
      Array.isArray(errObj.details) ? (errObj.details as ApiErrorDetail[]) : []
    );
  }

  return parsed as T;
}
