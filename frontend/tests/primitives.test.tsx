import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  ConfirmationDialog,
  EmptyState,
  ErrorState,
  StatusBadge,
} from "../src/components/ui/primitives";

describe("UI Primitives", () => {
  it("renders accessible status badges with label text", () => {
    render(
      <div>
        <StatusBadge status="completed" />
        <StatusBadge status="waiting_for_approval" />
        <StatusBadge status="failed" />
      </div>
    );
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getByText("Needs Approval")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
  });

  it("renders EmptyState and ErrorState with requestId and retry action", () => {
    const onRetry = vi.fn();
    render(
      <div>
        <EmptyState title="Nothing here" description="Create a workflow." />
        <ErrorState message="Server timeout" requestId="req_123" onRetry={onRetry} />
      </div>
    );
    expect(screen.getByText("Nothing here")).toBeInTheDocument();
    expect(screen.getByText("req_123")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Retry"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("handles ConfirmationDialog confirm and cancel", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmationDialog
        open={true}
        title="Delete item?"
        description="Cannot be undone."
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );
    fireEvent.click(screen.getByText("Confirm"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
