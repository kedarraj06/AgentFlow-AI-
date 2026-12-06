import type {
  ContentBlock,
  ReportSection,
  ResponseType,
  RichResponse,
} from "@/types/api";

export function sanitizeSafeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function stripMarkdownPreview(raw: unknown, maxLen = 140): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  const cleaned = raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[#>*_`~|-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen).trim()}...`;
}

export function formatResponseTypeLabel(type: ResponseType): string {
  const labels: Record<ResponseType, string> = {
    research: "Research Report",
    data_analysis: "Data Analysis",
    technical: "Technical Spec",
    business_analysis: "Business Brief",
    planning: "Action Plan",
    simple: "Direct Answer",
    general: "Workflow Deliverable",
  };
  return labels[type] ?? "Workflow Deliverable";
}

function slugify(input: string, fallback: string): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.slice(0, 64) || fallback;
}

/**
 * Normalize legacy Markdown strings, step output_payloads, or full RichResponse objects
 * safely into a canonical RichResponse so every screen renders consistently.
 */
export function normalizeToRichResponse(
  input: RichResponse | Record<string, unknown> | string | null | undefined,
  options?: { fallbackTitle?: string; objective?: string; forceSimple?: boolean }
): RichResponse | null {
  if (!input) return null;

  if (
    typeof input === "object" &&
    "schema_version" in input &&
    input.schema_version === "1.0" &&
    "title" in input
  ) {
    return input as RichResponse;
  }

  if (typeof input === "object" && "rich_report" in input && input.rich_report) {
    return input.rich_report as RichResponse;
  }

  let deliverable = "";
  let summary: string | null = null;
  let keyFindings: string[] = [];
  let recommendations: string[] = [];
  let responseType: ResponseType = options?.forceSimple ? "simple" : "general";

  if (typeof input === "string") {
    deliverable = input.trim();
  } else if (typeof input === "object") {
    const rec = input as Record<string, unknown>;
    if (typeof rec.deliverable === "string") deliverable = rec.deliverable.trim();
    if (typeof rec.summary === "string" && rec.summary.trim()) summary = rec.summary.trim();
    if (Array.isArray(rec.key_findings)) {
      keyFindings = rec.key_findings.map((x) => String(x).trim()).filter(Boolean);
    }
    if (Array.isArray(rec.recommendations)) {
      recommendations = rec.recommendations.map((x) => String(x).trim()).filter(Boolean);
    }
    if (typeof rec.response_type === "string") {
      const rt = rec.response_type as ResponseType;
      responseType = rt;
    }
    if (!deliverable && summary) {
      deliverable = summary;
      summary = null;
    }
    if (!deliverable && !summary) {
      deliverable = JSON.stringify(rec, null, 2);
      responseType = "technical";
    }
  }

  if (!deliverable && !summary && keyFindings.length === 0) {
    return null;
  }

  const normalizedMd = deliverable.replace(/\r\n/g, "\n");
  const isShortSimple =
    options?.forceSimple ||
    (normalizedMd.length < 650 &&
      !normalizedMd.includes("\n## ") &&
      !normalizedMd.includes("|") &&
      !normalizedMd.includes("```") &&
      keyFindings.length === 0);

  if (isShortSimple) {
    responseType = "simple";
  }

  // Extract H1 title and split ## headings for structured navigation if long
  let title = options?.fallbackTitle ?? "Workflow Result";
  const lines = normalizedMd.split("\n");
  const bodyLines: string[] = [];
  let foundH1 = false;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!foundH1 && i < 5 && trimmed.startsWith("# ") && !trimmed.startsWith("## ")) {
      title = trimmed.slice(2).trim();
      foundH1 = true;
      continue;
    }
    bodyLines.push(lines[i]);
  }
  const cleanedBody = bodyLines.join("\n").trim();

  const sections: ReportSection[] = [];
  const contentBlocks: ContentBlock[] = [];

  if (!isShortSimple && cleanedBody.includes("\n## ")) {
    const chunks = cleanedBody.split(/\n(?=## )/);
    chunks.forEach((chunk, idx) => {
      const trimmed = chunk.trim();
      if (!trimmed) return;
      if (trimmed.startsWith("## ")) {
        const firstNl = trimmed.indexOf("\n");
        const heading = firstNl === -1 ? trimmed.slice(3).trim() : trimmed.slice(3, firstNl).trim();
        const secBody = firstNl === -1 ? "" : trimmed.slice(firstNl + 1).trim();
        if (secBody) {
          sections.push({
            id: slugify(heading, `section-${idx + 1}`),
            title: heading,
            blocks: [{ type: "markdown", content: secBody }],
          });
        }
      } else if (!summary && trimmed.length <= 900) {
        summary = trimmed;
      } else {
        sections.push({
          id: `overview-${idx + 1}`,
          title: "Overview",
          blocks: [{ type: "markdown", content: trimmed }],
        });
      }
    });
  } else if (cleanedBody) {
    contentBlocks.push({ type: "markdown", content: cleanedBody });
  }

  return {
    schema_version: "1.0",
    response_type: responseType,
    title,
    executive_summary: summary,
    sections,
    content_blocks: contentBlocks,
    key_findings: keyFindings,
    recommendations,
    sources: [],
    visualizations: [],
    metadata: {
      objective: options?.objective ?? "",
      schema_repaired: false,
      fallback_mode: true,
      step_count: 1,
      estimated_data_present: false,
    },
  };
}

export function blockToMarkdown(block: ContentBlock): string {
  switch (block.type) {
    case "markdown":
      return block.content;
    case "paragraph":
      return block.text;
    case "heading":
      return `${"#".repeat(block.level)} ${block.text}`;
    case "bullet_list":
      return block.items.map((x) => `- ${x}`).join("\n");
    case "numbered_list":
      return block.items.map((x, idx) => `${idx + 1}. ${x}`).join("\n");
    case "checklist":
      return block.items
        .map((c) => `- [${c.checked ? "x" : " "}] ${c.label}${c.note ? ` — ${c.note}` : ""}`)
        .join("\n");
    case "table": {
      if (!block.headers.length) return "";
      const h = `| ${block.headers.join(" | ")} |`;
      const s = `| ${block.headers.map(() => "---").join(" | ")} |`;
      const r = block.rows.map((row) => `| ${row.join(" | ")} |`).join("\n");
      return [h, s, r].join("\n");
    }
    case "comparison": {
      if (!block.columns.length) return "";
      const cols = ["Aspect", ...block.columns];
      const h = `| ${cols.join(" | ")} |`;
      const s = `| ${cols.map(() => "---").join(" | ")} |`;
      const r = block.rows.map((row) => `| ${row.aspect} | ${row.values.join(" | ")} |`).join("\n");
      return [h, s, r].join("\n");
    }
    case "metric_grid":
      return block.metrics
        .map(
          (m) =>
            `- **${m.label}**: ${m.value}${m.unit ? ` ${m.unit}` : ""}${m.delta ? ` (${m.delta})` : ""}`
        )
        .join("\n");
    case "insight":
    case "callout":
      return `> **${block.title ?? block.type}:** ${block.body}`;
    case "code":
      return `\`\`\`${block.language ?? "text"}\n${block.code}\n\`\`\``;
    case "timeline":
      return block.items
        .map((t) => `- **${t.phase} — ${t.title}**${t.timeframe ? ` (${t.timeframe})` : ""}: ${t.description}`)
        .join("\n");
    case "diagram":
      return block.mermaid_code ? `\`\`\`mermaid\n${block.mermaid_code}\n\`\`\`` : `**Diagram:** ${block.title}`;
    case "citation":
      return `[${block.title}](${block.url})`;
    case "image":
      return `![${block.alt}](${block.url})`;
    case "divider":
      return "---";
    default:
      return "";
  }
}

export function sectionToMarkdown(section: ReportSection): string {
  const lines = [`## ${section.title}`];
  if (section.summary) lines.push(section.summary);
  for (const blk of section.blocks) {
    const txt = blockToMarkdown(blk);
    if (txt) lines.push(txt);
  }
  return lines.join("\n\n");
}

export function richResponseToMarkdown(report: RichResponse): string {
  const parts: string[] = [];
  if (report.response_type !== "simple") {
    parts.push(`# ${report.title}`);
  }
  if (report.executive_summary) {
    parts.push(
      report.response_type === "simple"
        ? report.executive_summary
        : `## Executive Summary\n\n${report.executive_summary}`
    );
  }
  if (report.key_findings.length > 0) {
    parts.push(`## Key Findings\n\n${report.key_findings.map((f) => `- ${f}`).join("\n")}`);
  }
  for (const blk of report.content_blocks) {
    const txt = blockToMarkdown(blk);
    if (txt) parts.push(txt);
  }
  for (const sec of report.sections) {
    parts.push(sectionToMarkdown(sec));
  }
  if (report.recommendations.length > 0) {
    parts.push(
      `## Recommendations\n\n${report.recommendations.map((r, i) => `${i + 1}. ${r}`).join("\n")}`
    );
  }
  if (report.sources.length > 0) {
    parts.push(
      `## Sources\n\n${report.sources.map((s) => `- [${s.title}](${s.url}) (${s.publisher})`).join("\n")}`
    );
  }
  return parts.join("\n\n");
}
