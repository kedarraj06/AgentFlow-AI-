import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NodeLibrarySidebar } from "@/components/builder/NodeLibrarySidebar";
import {
  formatEdgeLabel,
  getDefaultPortsForNode,
  getNodeOperationSubtitle,
  hasNodeConfigWarning,
  inferCategoryFromNodeType,
} from "@/components/builder/types";
import { ReportExportMenu } from "@/components/responses/ReportExportMenu";
import type { RichResponse, UniversalNodeSpec } from "@/types/api";

const SAMPLE_CATALOG: UniversalNodeSpec[] = [
  {
    node_type: "trigger.google_form",
    category: "trigger",
    name: "Google Forms",
    description: "Ingest Google Form lead webhook",
    icon: "file-text",
    uses_ai: false,
    side_effect_level: "read_only",
    requires_approval_default: false,
    required_credential_provider: "google",
    output_ports: ["default"],
    default_timeout_seconds: 30,
    default_max_retries: 0,
    config_schema: {},
    output_schema: {},
  },
  {
    node_type: "logic.lead_score",
    category: "logic",
    name: "Lead Scoring",
    description: "Deterministic Hot/Warm/Cold lead scoring",
    icon: "flame",
    uses_ai: false,
    side_effect_level: "read_only",
    requires_approval_default: false,
    required_credential_provider: null,
    output_ports: ["Hot", "Warm", "Cold"],
    default_timeout_seconds: 15,
    default_max_retries: 0,
    config_schema: {},
    output_schema: {},
  },
  {
    node_type: "ai.agent",
    category: "ai_agent",
    name: "AI Agent",
    description: "Run an autonomous AI agent",
    icon: "bot",
    uses_ai: true,
    side_effect_level: "standard",
    requires_approval_default: false,
    required_credential_provider: null,
    output_ports: ["default"],
    default_timeout_seconds: 60,
    default_max_retries: 2,
    config_schema: {},
    output_schema: {},
  },
];

describe("Redesigned Visual Studio & Export Menu", () => {
  it("infers clean operation subtitles, warnings, and readable edge labels", () => {
    expect(inferCategoryFromNodeType("trigger.google_form")).toBe("trigger");
    expect(inferCategoryFromNodeType("logic.lead_score")).toBe("logic");
    expect(inferCategoryFromNodeType("code.python")).toBe("code");
    expect(inferCategoryFromNodeType("integration.gmail")).toBe("integration");
    expect(inferCategoryFromNodeType("hitl.approval")).toBe("approval");
    expect(inferCategoryFromNodeType("output.xlsx")).toBe("output");

    expect(getDefaultPortsForNode("logic.if_else")).toEqual(["true", "false"]);
    expect(getDefaultPortsForNode("logic.lead_score", SAMPLE_CATALOG)).toEqual([
      "Hot",
      "Warm",
      "Cold",
    ]);

    expect(formatEdgeLabel("true")).toBe("True");
    expect(formatEdgeLabel("false")).toBe("False");
    expect(formatEdgeLabel("default")).toBeUndefined();

    expect(
      getNodeOperationSubtitle({
        stepKey: "form_trigger",
        title: "Google Forms",
        nodeType: "trigger.google_form",
        agentId: "",
        agentName: "",
        configJson: {},
        errorPolicy: "fail",
        timeoutSeconds: 60,
        instructionsOverride: "",
        requiresApproval: false,
        outputPorts: ["default"],
      })
    ).toBe("New form response");

    expect(
      hasNodeConfigWarning({
        stepKey: "ai_1",
        title: "Lead Analysis",
        nodeType: "ai.agent",
        agentId: "",
        agentName: "",
        configJson: {},
        errorPolicy: "fail",
        timeoutSeconds: 60,
        instructionsOverride: "",
        requiresApproval: false,
        outputPorts: ["default"],
      })
    ).toBe("Assign an AI Agent");
  });

  it("opens contextual NodeLibrarySidebar, filters rows, and fires onSelectNode", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <NodeLibrarySidebar
        open={true}
        catalog={SAMPLE_CATALOG}
        onSelectNode={onSelect}
        onClose={onClose}
      />
    );

    expect(screen.getAllByText("Google Forms").length).toBeGreaterThan(0);
    expect(screen.getByText("Lead Scoring")).toBeInTheDocument();

    const search = screen.getByLabelText("Search node library");
    fireEvent.change(search, { target: { value: "Scoring" } });
    expect(screen.queryByText("Google Forms")).not.toBeInTheDocument();
    expect(screen.getByText("Lead Scoring")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Lead Scoring"));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].node_type).toBe("logic.lead_score");
  });

  it("renders PDF, Word, Excel, CSV, Markdown, and JSON actions when server export enabled", () => {
    const mockReport: RichResponse = {
      schema_version: "1.0",
      response_type: "general",
      title: "Q4 Lead Report",
      executive_summary: "Summary",
      sections: [],
      content_blocks: [],
      key_findings: [],
      recommendations: [],
      sources: [],
      visualizations: [],
      metadata: {
        objective: "Test",
        schema_repaired: false,
        fallback_mode: false,
        step_count: 1,
        estimated_data_present: false,
      },
    };
    render(<ReportExportMenu executionId="exec-1" canServerExport report={mockReport} />);
    expect(screen.getByText("Download PDF")).toBeInTheDocument();
    expect(screen.getByText("Download Word")).toBeInTheDocument();
    expect(screen.getByText("Excel")).toBeInTheDocument();
    expect(screen.getByText("CSV")).toBeInTheDocument();
    expect(screen.getByText(".md")).toBeInTheDocument();
    expect(screen.getByText(".json")).toBeInTheDocument();
  });
});
