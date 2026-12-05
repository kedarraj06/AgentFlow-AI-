"use client";

import React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/primitives";

export default function GlobalErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
      <p className="font-mono text-sm text-destructive">500</p>
      <h1 className="mt-2 text-2xl font-semibold text-foreground">Unexpected application error</h1>
      <p className="mt-2 max-w-md text-sm text-secondary">
        Something went wrong while rendering this view. Try refreshing or return to your dashboard.
      </p>
      <div className="mt-6 flex gap-3">
        <Button onClick={reset}>Try again</Button>
        <Link
          href="/dashboard"
          className="inline-flex items-center rounded-sm border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground hover:bg-hover"
        >
          Dashboard
        </Link>
      </div>
    </div>
  );
}
