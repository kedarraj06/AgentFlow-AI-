import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MarkdownRenderer } from "../src/components/responses/MarkdownRenderer";
import { RichResponseRenderer } from "../src/components/responses/RichResponseRenderer";
import type { RichResponse } from "../src/types/api";

describe("Rich AI Response Rendering System", () => {
  it("renders Markdown cleanly without raw heading/bold markers and neutralizes XSS", () => {
    const md = [
      "## Executive Overview",
      "",
      "This **verified insight** includes [Safe Link](https://example.com) and [Bad Link](javascript:alert(1)).",
      "",
      "<script>window.__xss = true;</script>",
      "",
      "- Item One",
      "- [x] Completed check",
      "",
      "| Metric | Value |",
      "| :--- | :--- |",
      "| Latency | 120ms |",
    ].join("\n");

    const { container } = render(<MarkdownRenderer content={md} />);
    expect(screen.getByRole("heading", { level: 2, name: "Executive Overview" })).toBeInTheDocument();
    expect(screen.getByText("verified insight").tagName.toLowerCase()).toBe("strong");
    expect(screen.getByText("Latency")).toBeInTheDocument();
    expect(screen.getByText("120ms")).toBeInTheDocument();

    // No raw markdown symbols leaking as text
    expect(container.textContent).not.toContain("## Executive Overview");
    expect(container.textContent).not.toContain("**verified insight**");

    // XSS blocked
    expect(container.querySelector("script")).toBeNull();
    const links = Array.from(container.querySelectorAll("a"));
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe("https://example.com/");
  });

  it("renders structured reports with sections, KPI cards, recommendations, sources, and expandable review", () => {
    const rich: RichResponse = {
      schema_version: "1.0",
      response_type: "data_analysis",
      title: "Q4 Market Share Report",
      executive_summary: "Cloud AI spending accelerated across top platforms.",
      key_findings: ["GPU infrastructure demand remained strong."],
      content_blocks: [
        {
          type: "metric_grid",
          metrics: [{ label: "Revenue Growth", value: "42%", delta: "+8%", trend: "up" }],
        },
      ],
      sections: [
        {
          id: "sec-1",
          title: "Company Breakdown",
          blocks: [{ type: "paragraph", text: "NVIDIA and Microsoft led enterprise growth." }],
        },
      ],
      recommendations: ["Prioritize hybrid cloud governance."],
      sources: [
        {
          id: "src_1",
          title: "Market Filing",
          url: "https://example.com/filing",
          publisher: "example.com",
          verified: true,
        },
      ],
      visualizations: [],
      review: {
        reviewer_name: "Reviewer Agent",
        quality_score: 0.94,
        approved: true,
        feedback_summary: "Strong numerical grounding.",
        strengths: ["Clear structure"],
        gaps_identified: [],
      },
      metadata: {
        objective: "Analyze Q4 market share",
        schema_repaired: false,
        fallback_mode: false,
        step_count: 4,
        estimated_data_present: false,
      },
    };

    render(<RichResponseRenderer content={rich} />);
    expect(screen.getByRole("heading", { level: 1, name: "Q4 Market Share Report" })).toBeInTheDocument();
    expect(screen.getByText("42%")).toBeInTheDocument();
    expect(screen.getByText("Prioritize hybrid cloud governance.")).toBeInTheDocument();
    expect(screen.getByText("Verified Retrieval")).toBeInTheDocument();

    // Quality Review collapsed by default, expandable on click
    expect(screen.queryByText("Strong numerical grounding.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText(/Quality Review/i));
    expect(screen.getByText("Strong numerical grounding.")).toBeInTheDocument();
  });

  it("renders simple answers concisely without heavy report layout", () => {
    render(
      <RichResponseRenderer
        content={{ summary: "Paris.", deliverable: "The capital of France is Paris." }}
        fallbackTitle="Quick Answer"
        forceSimple
      />
    );
    expect(screen.getByText("The capital of France is Paris.")).toBeInTheDocument();
    expect(screen.queryByText("Executive Summary")).not.toBeInTheDocument();
    expect(screen.queryByText("Contents")).not.toBeInTheDocument();
  });

  it("handles legacy Markdown-only outputs gracefully", () => {
    render(
      <RichResponseRenderer
        content={{
          summary: "Legacy summary.",
          deliverable: "# Legacy Report\n\n## Findings\n\n- Works cleanly.",
        }}
      />
    );
    expect(screen.getByRole("heading", { level: 1, name: "Legacy Report" })).toBeInTheDocument();
    expect(screen.getByText("Works cleanly.")).toBeInTheDocument();
  });
});
