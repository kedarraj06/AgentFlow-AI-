"use client";

import React from "react";
import { AlertTriangle } from "lucide-react";

interface ErrorBoundaryProps {
  fallbackTitle?: string;
  fallbackText?: string;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * Prevents a single malformed chart, diagram, or block from crashing an entire AI report.
 */
export class ResponseErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-md border border-warning/30 bg-warning/10 p-3 text-xs text-secondary">
          <div className="flex items-center gap-2 font-medium text-warning">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{this.props.fallbackTitle ?? "Visual block could not be rendered"}</span>
          </div>
          {this.props.fallbackText && (
            <p className="mt-1.5 whitespace-pre-wrap font-mono text-[11px] text-secondary">
              {this.props.fallbackText}
            </p>
          )}
        </div>
      );
    }
    return this.props.children;
  }
}
