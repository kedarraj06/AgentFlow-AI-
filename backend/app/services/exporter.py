"""Canonical PDF, Word (.docx), Markdown, and JSON report exporters with SSRF image safety."""

from __future__ import annotations

import csv
import io
import re
from datetime import UTC, datetime
from typing import Any
from xml.sax.saxutils import escape as xml_escape

import httpx
import matplotlib
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Inches, Pt, RGBColor
from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.figure import Figure
from matplotlib.patches import FancyBboxPatch
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from PIL import Image as PILImage
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.platypus import (
    HRFlowable,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from reportlab.platypus import (
    Image as RLImage,
)

from app.core.security import validate_external_url
from app.schemas.rich_response import (
    BulletListBlock,
    CalloutBlock,
    ChartBlock,
    ChecklistBlock,
    CodeBlock,
    ComparisonBlock,
    ContentBlock,
    DiagramBlock,
    DividerBlock,
    HeadingBlock,
    ImageBlock,
    InsightBlock,
    MarkdownBlock,
    MetricGridBlock,
    NumberedListBlock,
    ParagraphBlock,
    RichResponse,
    TableBlock,
    TimelineBlock,
)

matplotlib.use("Agg")

_MAX_IMAGE_BYTES = 2 * 1024 * 1024
_CHART_PALETTE = ["#7C3AED", "#4F46E5", "#2563EB", "#16A34A", "#D97706", "#DB2777"]
_MERMAID_EDGE_RE = re.compile(
    r"([A-Za-z0-9_]+)(?:\[([^\]]+)\])?\s*--+>(?:\|([^|]+)\|)?\s*([A-Za-z0-9_]+)(?:\[([^\]]+)\])?"
)


def sanitize_filename(name: str, fallback: str = "agentflow-report") -> str:
    """Create a filesystem-safe ASCII download filename stem."""
    cleaned = re.sub(r"[^a-zA-Z0-9._-]+", "-", name.strip()).strip("-._")
    return (cleaned[:72] or fallback).lower()


async def _fetch_safe_image_bytes(url: str) -> bytes | None:
    """Safely download and re-encode an approved external image URL (SSRF-guarded)."""
    try:
        safe_url = validate_external_url(url)
        async with httpx.AsyncClient(timeout=5.0, follow_redirects=False) as client:
            resp = await client.get(safe_url, headers={"User-Agent": "AgentFlowAI-Exporter/1.0"})
        if resp.status_code != 200:
            return None
        ctype = resp.headers.get("content-type", "").lower()
        if not ctype.startswith("image/"):
            return None
        raw = resp.content
        if not raw or len(raw) > _MAX_IMAGE_BYTES:
            return None
        with PILImage.open(io.BytesIO(raw)) as img:
            converted = img.convert("RGB")
            converted.thumbnail((1200, 900))
            out = io.BytesIO()
            converted.save(out, format="PNG")
            return out.getvalue()
    except Exception:
        return None


def _render_chart_png(chart: ChartBlock) -> bytes | None:
    """Render a ChartBlock deterministically to a crisp light-mode PNG for PDF/Word."""
    if not chart.data or not chart.series:
        return None
    fig = Figure(figsize=(6.8, 3.6), dpi=180, facecolor="#FFFFFF")
    FigureCanvasAgg(fig)
    ax = fig.add_subplot(111)
    ax.set_facecolor("#FFFFFF")

    labels = [str(row.get(chart.x_key, ""))[:26] for row in chart.data]
    x_positions = list(range(len(labels)))
    ctype = chart.chart_type

    if ctype in {"pie", "donut"}:
        first_series = chart.series[0]
        vals = [max(0.0, float(row.get(first_series.key) or 0.0)) for row in chart.data]
        if sum(vals) <= 0:
            return None
        wedge_props = (
            {"width": 0.45, "edgecolor": "#FFFFFF"}
            if ctype == "donut"
            else {"edgecolor": "#FFFFFF"}
        )
        ax.pie(
            vals,
            labels=labels,
            autopct="%1.1f%%",
            colors=[_CHART_PALETTE[i % len(_CHART_PALETTE)] for i in range(len(vals))],
            wedgeprops=wedge_props,
            textprops={"fontsize": 8, "color": "#1E293B"},
        )
    elif ctype == "horizontal_bar":
        height = 0.72 / max(1, len(chart.series))
        for idx, s in enumerate(chart.series):
            vals = [float(row.get(s.key) or 0.0) for row in chart.data]
            offsets = [pos + (idx - (len(chart.series) - 1) / 2) * height for pos in x_positions]
            ax.barh(
                offsets,
                vals,
                height=height * 0.9,
                label=s.label,
                color=_CHART_PALETTE[idx % len(_CHART_PALETTE)],
            )
        ax.set_yticks(x_positions)
        ax.set_yticklabels(labels, fontsize=8, color="#334155")
        ax.invert_yaxis()
        ax.grid(axis="x", linestyle="--", alpha=0.35, color="#CBD5E1")
    elif ctype in {"line", "area"}:
        for idx, s in enumerate(chart.series):
            vals = [float(row.get(s.key) or 0.0) for row in chart.data]
            col = _CHART_PALETTE[idx % len(_CHART_PALETTE)]
            ax.plot(x_positions, vals, marker="o", linewidth=2, label=s.label, color=col)
            if ctype == "area":
                ax.fill_between(x_positions, vals, alpha=0.16, color=col)
        ax.set_xticks(x_positions)
        ax.set_xticklabels(
            labels,
            rotation=20 if len(labels) > 5 else 0,
            ha="right" if len(labels) > 5 else "center",
            fontsize=8,
            color="#334155",
        )
        ax.grid(axis="y", linestyle="--", alpha=0.35, color="#CBD5E1")
    else:
        width = 0.72 / max(1, len(chart.series))
        for idx, s in enumerate(chart.series):
            vals = [float(row.get(s.key) or 0.0) for row in chart.data]
            offsets = [pos + (idx - (len(chart.series) - 1) / 2) * width for pos in x_positions]
            ax.bar(
                offsets,
                vals,
                width=width * 0.9,
                label=s.label,
                color=_CHART_PALETTE[idx % len(_CHART_PALETTE)],
            )
        ax.set_xticks(x_positions)
        ax.set_xticklabels(
            labels,
            rotation=20 if len(labels) > 5 else 0,
            ha="right" if len(labels) > 5 else "center",
            fontsize=8,
            color="#334155",
        )
        ax.grid(axis="y", linestyle="--", alpha=0.35, color="#CBD5E1")

    title_str = chart.title + (" (Estimated)" if chart.is_estimated else "")
    ax.set_title(title_str, fontsize=10.5, fontweight="bold", color="#0F172A", pad=10)
    if chart.unit and ctype not in {"pie", "donut", "horizontal_bar"}:
        ax.set_ylabel(chart.unit, fontsize=8, color="#475569")
    elif chart.unit and ctype == "horizontal_bar":
        ax.set_xlabel(chart.unit, fontsize=8, color="#475569")
    if ctype not in {"pie", "donut"} and len(chart.series) > 1:
        ax.legend(fontsize=8, frameon=False)
    for spine in ("top", "right"):
        if spine in ax.spines:
            ax.spines[spine].set_visible(False)
    for spine in ("left", "bottom"):
        if spine in ax.spines:
            ax.spines[spine].set_color("#CBD5E1")

    fig.tight_layout()
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=180, facecolor="#FFFFFF")
    return buf.getvalue()


def _extract_diagram_nodes_edges(
    diagram: DiagramBlock,
) -> tuple[list[tuple[str, str]], list[tuple[str, str, str]]]:
    nodes: dict[str, str] = {n.id: n.label for n in diagram.nodes}
    edges: list[tuple[str, str, str]] = [(e.source, e.target, e.label or "") for e in diagram.edges]
    if not nodes and diagram.mermaid_code:
        for src, src_lbl, edge_lbl, dst, dst_lbl in _MERMAID_EDGE_RE.findall(diagram.mermaid_code):
            if src not in nodes:
                nodes[src] = (src_lbl or src).strip().strip('"')
            if dst not in nodes:
                nodes[dst] = (dst_lbl or dst).strip().strip('"')
            edges.append((src, dst, (edge_lbl or "").strip()))
    return list(nodes.items()), edges


def _render_diagram_png(diagram: DiagramBlock) -> bytes | None:
    """Render structured diagram nodes/edges cleanly as a left-to-right flow PNG."""
    nodes, edges = _extract_diagram_nodes_edges(diagram)
    if not nodes:
        return None
    count = min(len(nodes), 10)
    nodes = nodes[:count]
    cols = min(count, 4)
    rows = (count + cols - 1) // cols

    fig = Figure(figsize=(7.2, max(2.2, rows * 1.65)), dpi=180, facecolor="#FFFFFF")
    FigureCanvasAgg(fig)
    ax = fig.add_subplot(111)
    ax.set_facecolor("#FFFFFF")
    ax.set_xlim(0, cols * 2.4)
    ax.set_ylim(0, rows * 1.6 + 0.5)
    ax.axis("off")
    ax.set_title(diagram.title, fontsize=10.5, fontweight="bold", color="#0F172A", pad=8)

    coords: dict[str, tuple[float, float]] = {}
    for idx, (nid, label) in enumerate(nodes):
        r = idx // cols
        c = idx % cols
        x = c * 2.4 + 0.25
        y = (rows - 1 - r) * 1.6 + 0.3
        coords[nid] = (x + 0.9, y + 0.45)
        box = FancyBboxPatch(
            (x, y),
            1.8,
            0.9,
            boxstyle="round,pad=0.06,rounding_size=0.12",
            facecolor="#F5F3FF",
            edgecolor="#7C3AED",
            linewidth=1.2,
        )
        ax.add_patch(box)
        wrapped = label[:34] + ("..." if len(label) > 34 else "")
        ax.text(
            x + 0.9,
            y + 0.45,
            wrapped,
            ha="center",
            va="center",
            fontsize=7.8,
            fontweight="bold",
            color="#0F172A",
            wrap=True,
        )

    for src, dst, _elbl in edges:
        if src in coords and dst in coords:
            sx, sy = coords[src]
            dx, dy = coords[dst]
            ax.annotate(
                "",
                xy=(dx, dy),
                xytext=(sx, sy),
                arrowprops={
                    "arrowstyle": "->",
                    "color": "#4F46E5",
                    "lw": 1.2,
                    "shrinkA": 26,
                    "shrinkB": 26,
                },
            )

    fig.tight_layout()
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=180, facecolor="#FFFFFF")
    return buf.getvalue()


def _parse_markdown_for_export(md_text: str) -> list[dict[str, Any]]:
    """Parse common GFM Markdown into clean structural primitives (never raw ## or ** leaks)."""
    lines = (md_text or "").replace("\r\n", "\n").split("\n")
    items: list[dict[str, Any]] = []
    i = 0

    while i < len(lines):
        raw = lines[i]
        stripped = raw.strip()

        if not stripped:
            i += 1
            continue

        # Code block
        if stripped.startswith("```"):
            lang = stripped[3:].strip() or "text"
            code_lines: list[str] = []
            i += 1
            while i < len(lines) and not lines[i].strip().startswith("```"):
                code_lines.append(lines[i])
                i += 1
            items.append({"type": "code", "language": lang, "code": "\n".join(code_lines)})
            i += 1
            continue

        # Horizontal rule
        if re.match(r"^([-*_])\1{2,}$", stripped):
            items.append({"type": "hr"})
            i += 1
            continue

        # Heading
        h_match = re.match(r"^(#{1,4})\s+(.+)$", stripped)
        if h_match:
            items.append(
                {
                    "type": "heading",
                    "level": len(h_match.group(1)),
                    "text": h_match.group(2).strip(),
                }
            )
            i += 1
            continue

        # GFM Table
        if (
            "|" in stripped
            and i + 1 < len(lines)
            and re.match(r"^\|?[\s:|\-]+\|[\s:|\-]*$", lines[i + 1].strip())
        ):
            headers = [c.strip() for c in stripped.strip("|").split("|")]
            i += 2
            rows: list[list[str]] = []
            while i < len(lines) and "|" in lines[i].strip() and lines[i].strip():
                row_cells = [c.strip() for c in lines[i].strip().strip("|").split("|")]
                while len(row_cells) < len(headers):
                    row_cells.append("")
                rows.append(row_cells[: len(headers)])
                i += 1
            items.append({"type": "table", "headers": headers, "rows": rows})
            continue

        # Blockquote
        if stripped.startswith(">"):
            q_lines: list[str] = []
            while i < len(lines) and lines[i].strip().startswith(">"):
                q_lines.append(lines[i].strip().lstrip(">").strip())
                i += 1
            items.append({"type": "blockquote", "text": " ".join(q_lines)})
            continue

        # Bullet / checklist
        if re.match(r"^[-*+]\s+", stripped):
            list_entries: list[str] = []
            while i < len(lines) and re.match(r"^\s*[-*+]\s+", lines[i]):
                item_txt = re.sub(r"^\s*[-*+]\s+", "", lines[i]).strip()
                if item_txt.startswith("[x] ") or item_txt.startswith("[X] "):
                    item_txt = "[Done] " + item_txt[4:]
                elif item_txt.startswith("[ ] "):
                    item_txt = "[ ] " + item_txt[4:]
                list_entries.append(item_txt)
                i += 1
            items.append({"type": "bullet_list", "items": list_entries})
            continue

        # Numbered list
        if re.match(r"^\d+\.\s+", stripped):
            num_entries: list[str] = []
            while i < len(lines) and re.match(r"^\s*\d+\.\s+", lines[i]):
                num_entries.append(re.sub(r"^\s*\d+\.\s+", "", lines[i]).strip())
                i += 1
            items.append({"type": "numbered_list", "items": num_entries})
            continue

        # Paragraph
        p_lines: list[str] = [stripped]
        i += 1
        while (
            i < len(lines)
            and lines[i].strip()
            and not lines[i].strip().startswith(("#", ">", "```", "- ", "* ", "+ "))
            and not re.match(r"^\d+\.\s+", lines[i].strip())
        ):
            p_lines.append(lines[i].strip())
            i += 1
        items.append({"type": "paragraph", "text": " ".join(p_lines)})

    return items


def _inline_md_to_rl_xml(text: str) -> str:
    """Convert inline **bold**, *italic*, `code`, and [link](url) safely into ReportLab XML."""
    escaped = xml_escape(text)
    escaped = re.sub(
        r"\[([^\]]+)\]\((https?://[^\)]+)\)", r'<u><font color="#4F46E5">\1</font></u>', escaped
    )
    escaped = re.sub(r"`([^`]+)`", r'<font name="Courier" size="9">\1</font>', escaped)
    escaped = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", escaped)
    escaped = re.sub(r"\*([^*]+)\*", r"<i>\1</i>", escaped)
    return escaped


def _strip_md_markers(text: str) -> str:
    out = re.sub(r"\[([^\]]+)\]\((https?://[^\)]+)\)", r"\1 (\2)", text)
    out = re.sub(r"`([^`]+)`", r"\1", out)
    out = re.sub(r"\*\*([^*]+)\*\*", r"\1", out)
    out = re.sub(r"\*([^*]+)\*", r"\1", out)
    return out


def _add_inline_md_runs_to_docx(paragraph: Any, text: str) -> None:
    """Render **bold**, *italic*, and `code` cleanly as real Word runs."""
    clean_text = re.sub(r"\[([^\]]+)\]\((https?://[^\)]+)\)", r"\1 (\2)", text)
    token_re = re.compile(r"(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)")
    pos = 0
    for match in token_re.finditer(clean_text):
        if match.start() > pos:
            paragraph.add_run(clean_text[pos : match.start()])
        tok = match.group(0)
        if tok.startswith("**") and tok.endswith("**"):
            run = paragraph.add_run(tok[2:-2])
            run.bold = True
        elif tok.startswith("*") and tok.endswith("*"):
            run = paragraph.add_run(tok[1:-1])
            run.italic = True
        elif tok.startswith("`") and tok.endswith("`"):
            run = paragraph.add_run(tok[1:-1])
            run.font.name = "Consolas"
            run.font.size = Pt(9.5)
        pos = match.end()
    if pos < len(clean_text):
        paragraph.add_run(clean_text[pos:])


class _NumberedPDFCanvas(rl_canvas.Canvas):
    """Custom ReportLab canvas drawing crisp AgentFlow AI running headers and Page X of Y footers."""

    def __init__(
        self, *args: Any, report_title: str = "AgentFlow AI Report", **kwargs: Any
    ) -> None:
        super().__init__(*args, **kwargs)
        self._saved_page_states: list[dict[str, Any]] = []
        self._report_title = report_title

    def showPage(self) -> None:
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self) -> None:
        num_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self._draw_chrome(num_pages)
            super().showPage()
        super().save()

    def _draw_chrome(self, page_count: int) -> None:
        page_num = self._pageNumber
        width, height = letter
        self.saveState()
        self.setStrokeColor(colors.HexColor("#E2E8F0"))
        self.setLineWidth(0.6)
        self.line(0.65 * inch, height - 0.55 * inch, width - 0.65 * inch, height - 0.55 * inch)
        self.setFont("Helvetica-Bold", 8.5)
        self.setFillColor(colors.HexColor("#7C3AED"))
        self.drawString(0.65 * inch, height - 0.45 * inch, "AGENTFLOW AI")
        self.setFont("Helvetica", 8.5)
        self.setFillColor(colors.HexColor("#64748B"))
        self.drawRightString(width - 0.65 * inch, height - 0.45 * inch, self._report_title[:65])

        self.line(0.65 * inch, 0.55 * inch, width - 0.65 * inch, 0.55 * inch)
        self.setFont("Helvetica", 8)
        self.drawString(
            0.65 * inch, 0.38 * inch, "Generated via AgentFlow AI Multi-Agent Orchestration"
        )
        self.drawRightString(width - 0.65 * inch, 0.38 * inch, f"Page {page_num} of {page_count}")
        self.restoreState()


async def generate_pdf_bytes(report: RichResponse) -> bytes:
    """Render a canonical RichResponse into a clean multi-page white-background PDF."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=letter,
        leftMargin=0.65 * inch,
        rightMargin=0.65 * inch,
        topMargin=0.78 * inch,
        bottomMargin=0.75 * inch,
        title=report.title,
        author="AgentFlow AI",
    )
    avail_w = letter[0] - 1.3 * inch

    base = getSampleStyleSheet()
    styles = {
        "title": ParagraphStyle(
            "AFTitle",
            parent=base["Title"],
            fontName="Helvetica-Bold",
            fontSize=20,
            leading=25,
            textColor=colors.HexColor("#0F172A"),
            alignment=TA_LEFT,
            spaceAfter=6,
        ),
        "subtitle": ParagraphStyle(
            "AFSubtitle",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=10.5,
            leading=15,
            textColor=colors.HexColor("#475569"),
            spaceAfter=10,
        ),
        "h2": ParagraphStyle(
            "AFH2",
            parent=base["Heading2"],
            fontName="Helvetica-Bold",
            fontSize=14,
            leading=19,
            textColor=colors.HexColor("#0F172A"),
            spaceBefore=14,
            spaceAfter=6,
            keepWithNext=True,
        ),
        "h3": ParagraphStyle(
            "AFH3",
            parent=base["Heading3"],
            fontName="Helvetica-Bold",
            fontSize=11.5,
            leading=16,
            textColor=colors.HexColor("#1E293B"),
            spaceBefore=10,
            spaceAfter=4,
            keepWithNext=True,
        ),
        "body": ParagraphStyle(
            "AFBody",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=10,
            leading=15,
            textColor=colors.HexColor("#1E293B"),
            spaceAfter=6,
        ),
        "quote": ParagraphStyle(
            "AFQuote",
            parent=base["Normal"],
            fontName="Helvetica-Oblique",
            fontSize=9.8,
            leading=14.5,
            textColor=colors.HexColor("#334155"),
            leftIndent=12,
            spaceAfter=6,
        ),
        "code": ParagraphStyle(
            "AFCode",
            parent=base["Code"],
            fontName="Courier",
            fontSize=8.2,
            leading=11.5,
            textColor=colors.HexColor("#0F172A"),
            backColor=colors.HexColor("#F1F5F9"),
            leftIndent=8,
            rightIndent=8,
            spaceBefore=4,
            spaceAfter=8,
        ),
        "meta": ParagraphStyle(
            "AFMeta",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=8.5,
            leading=12,
            textColor=colors.HexColor("#475569"),
        ),
        "cell": ParagraphStyle(
            "AFCell",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=8.6,
            leading=12,
            textColor=colors.HexColor("#1E293B"),
        ),
        "cell_hdr": ParagraphStyle(
            "AFCellHdr",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=8.8,
            leading=12,
            textColor=colors.HexColor("#0F172A"),
        ),
    }

    story: list[Any] = []
    story.append(Paragraph(xml_escape(report.title), styles["title"]))
    if report.subtitle:
        story.append(Paragraph(xml_escape(report.subtitle), styles["subtitle"]))

    gen_date = report.metadata.generated_at or datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")
    meta_rows = [
        [
            Paragraph("<b>Report Type</b>", styles["cell_hdr"]),
            Paragraph(xml_escape(report.response_type.replace("_", " ").title()), styles["cell"]),
            Paragraph("<b>Generated</b>", styles["cell_hdr"]),
            Paragraph(xml_escape(str(gen_date)[:25]), styles["cell"]),
        ],
    ]
    if report.metadata.objective:
        meta_rows.append(
            [
                Paragraph("<b>Objective</b>", styles["cell_hdr"]),
                Paragraph(xml_escape(report.metadata.objective), styles["cell"]),
                Paragraph("<b>Steps</b>", styles["cell_hdr"]),
                Paragraph(str(report.metadata.step_count), styles["cell"]),
            ]
        )
    meta_table = Table(meta_rows, colWidths=[1.05 * inch, 3.35 * inch, 0.9 * inch, 1.9 * inch])
    meta_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F8FAFC")),
                ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor("#CBD5E1")),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#E2E8F0")),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]
        )
    )
    story.append(meta_table)
    story.append(Spacer(1, 10))

    if report.executive_summary:
        exec_tbl = Table(
            [
                [Paragraph("<b>Executive Summary</b>", styles["h3"])],
                [Paragraph(_inline_md_to_rl_xml(report.executive_summary), styles["body"])],
            ],
            colWidths=[avail_w],
        )
        exec_tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F5F3FF")),
                    ("LINEBEFORE", (0, 0), (0, -1), 3, colors.HexColor("#7C3AED")),
                    ("TOPPADDING", (0, 0), (-1, -1), 7),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                    ("LEFTPADDING", (0, 0), (-1, -1), 10),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                ]
            )
        )
        story.append(exec_tbl)
        story.append(Spacer(1, 10))

    if report.key_findings:
        story.append(Paragraph("Key Findings", styles["h2"]))
        for finding in report.key_findings:
            story.append(Paragraph(f"&bull; {_inline_md_to_rl_xml(finding)}", styles["body"]))

    if len(report.sections) >= 3:
        story.append(Paragraph("Table of Contents", styles["h2"]))
        for idx, sec in enumerate(report.sections, start=1):
            story.append(Paragraph(f"{idx}. {xml_escape(sec.title)}", styles["meta"]))
        story.append(Spacer(1, 8))
        story.append(HRFlowable(width="100%", thickness=0.6, color=colors.HexColor("#CBD5E1")))

    async def _append_block_to_pdf(block: ContentBlock) -> None:
        if isinstance(block, ParagraphBlock):
            story.append(Paragraph(_inline_md_to_rl_xml(block.text), styles["body"]))
        elif isinstance(block, HeadingBlock):
            st = styles["h2"] if block.level <= 2 else styles["h3"]
            story.append(Paragraph(xml_escape(block.text), st))
        elif isinstance(block, MarkdownBlock):
            for item in _parse_markdown_for_export(block.content):
                itype = item["type"]
                if itype == "heading":
                    st = styles["h2"] if item["level"] <= 2 else styles["h3"]
                    story.append(Paragraph(_inline_md_to_rl_xml(item["text"]), st))
                elif itype == "paragraph":
                    story.append(Paragraph(_inline_md_to_rl_xml(item["text"]), styles["body"]))
                elif itype == "blockquote":
                    story.append(Paragraph(_inline_md_to_rl_xml(item["text"]), styles["quote"]))
                elif itype == "bullet_list":
                    for b in item["items"]:
                        story.append(Paragraph(f"&bull; {_inline_md_to_rl_xml(b)}", styles["body"]))
                elif itype == "numbered_list":
                    for n_idx, n in enumerate(item["items"], start=1):
                        story.append(
                            Paragraph(f"{n_idx}. {_inline_md_to_rl_xml(n)}", styles["body"])
                        )
                elif itype == "code":
                    story.append(
                        Paragraph(xml_escape(item["code"]).replace("\n", "<br/>"), styles["code"])
                    )
                elif itype == "hr":
                    story.append(
                        HRFlowable(width="100%", thickness=0.6, color=colors.HexColor("#CBD5E1"))
                    )
                    story.append(Spacer(1, 6))
                elif itype == "table" and item["headers"]:
                    t_rows = [
                        [Paragraph(xml_escape(h), styles["cell_hdr"]) for h in item["headers"]]
                    ]
                    for r in item["rows"]:
                        t_rows.append(
                            [Paragraph(_inline_md_to_rl_xml(c), styles["cell"]) for c in r]
                        )
                    cw = avail_w / max(1, len(item["headers"]))
                    tbl = Table(t_rows, colWidths=[cw] * len(item["headers"]), repeatRows=1)
                    tbl.setStyle(
                        TableStyle(
                            [
                                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F1F5F9")),
                                (
                                    "ROWBACKGROUNDS",
                                    (0, 1),
                                    (-1, -1),
                                    [colors.white, colors.HexColor("#F8FAFC")],
                                ),
                                ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor("#CBD5E1")),
                                ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                                ("TOPPADDING", (0, 0), (-1, -1), 5),
                                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                            ]
                        )
                    )
                    story.append(tbl)
                    story.append(Spacer(1, 8))
        elif isinstance(block, BulletListBlock):
            for it in block.items:
                story.append(Paragraph(f"&bull; {_inline_md_to_rl_xml(it)}", styles["body"]))
        elif isinstance(block, NumberedListBlock):
            for idx, it in enumerate(block.items, start=1):
                story.append(Paragraph(f"{idx}. {_inline_md_to_rl_xml(it)}", styles["body"]))
        elif isinstance(block, ChecklistBlock):
            for ci in block.items:
                mark = "[x]" if ci.checked else "[ ]"
                story.append(Paragraph(f"{mark} {_inline_md_to_rl_xml(ci.label)}", styles["body"]))
        elif isinstance(block, TableBlock) and block.headers:
            t_rows = [[Paragraph(xml_escape(h), styles["cell_hdr"]) for h in block.headers]]
            for r in block.rows:
                padded = (r + [""] * len(block.headers))[: len(block.headers)]
                t_rows.append([Paragraph(_inline_md_to_rl_xml(c), styles["cell"]) for c in padded])
            cw = avail_w / max(1, len(block.headers))
            tbl = Table(t_rows, colWidths=[cw] * len(block.headers), repeatRows=1)
            tbl.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F1F5F9")),
                        ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor("#CBD5E1")),
                        ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                        ("TOPPADDING", (0, 0), (-1, -1), 5),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                    ]
                )
            )
            story.append(tbl)
            story.append(Spacer(1, 8))
        elif isinstance(block, MetricGridBlock) and block.metrics:
            rows_m = [
                [
                    Paragraph("<b>Metric</b>", styles["cell_hdr"]),
                    Paragraph("<b>Value</b>", styles["cell_hdr"]),
                    Paragraph("<b>Delta / Note</b>", styles["cell_hdr"]),
                ]
            ]
            for m in block.metrics:
                val = f"{m.value}{(' ' + m.unit) if m.unit else ''}"
                note = (m.delta or "") + (" (Estimated)" if m.is_estimated else "")
                rows_m.append(
                    [
                        Paragraph(xml_escape(m.label), styles["cell"]),
                        Paragraph(xml_escape(val), styles["cell"]),
                        Paragraph(xml_escape(note), styles["cell"]),
                    ]
                )
            tbl = Table(rows_m, colWidths=[2.6 * inch, 2.0 * inch, 2.6 * inch], repeatRows=1)
            tbl.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F1F5F9")),
                        ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor("#CBD5E1")),
                        ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                        ("TOPPADDING", (0, 0), (-1, -1), 5),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                    ]
                )
            )
            story.append(tbl)
            story.append(Spacer(1, 8))
        elif isinstance(block, (InsightBlock, CalloutBlock)):
            title_p = f"<b>{xml_escape(block.title)}</b>: " if block.title else ""
            story.append(Paragraph(title_p + _inline_md_to_rl_xml(block.body), styles["quote"]))
        elif isinstance(block, CodeBlock):
            story.append(Paragraph(xml_escape(block.code).replace("\n", "<br/>"), styles["code"]))
        elif isinstance(block, TimelineBlock) and block.items:
            for ti in block.items:
                story.append(
                    Paragraph(
                        f"<b>{xml_escape(ti.phase)} &mdash; {xml_escape(ti.title)}</b>: {_inline_md_to_rl_xml(ti.description)}",
                        styles["body"],
                    )
                )
        elif isinstance(block, ComparisonBlock) and block.columns:
            headers = ["Aspect", *block.columns]
            rows_c = [[Paragraph(xml_escape(h), styles["cell_hdr"]) for h in headers]]
            for cr in block.rows:
                vals = (cr.values + [""] * len(block.columns))[: len(block.columns)]
                rows_c.append(
                    [Paragraph(xml_escape(cr.aspect), styles["cell_hdr"])]
                    + [Paragraph(_inline_md_to_rl_xml(v), styles["cell"]) for v in vals]
                )
            cw = avail_w / len(headers)
            tbl = Table(rows_c, colWidths=[cw] * len(headers), repeatRows=1)
            tbl.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F1F5F9")),
                        ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor("#CBD5E1")),
                        ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                        ("TOPPADDING", (0, 0), (-1, -1), 5),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                    ]
                )
            )
            story.append(tbl)
            story.append(Spacer(1, 8))
        elif isinstance(block, ChartBlock):
            png = _render_chart_png(block)
            if png:
                story.append(
                    RLImage(io.BytesIO(png), width=min(avail_w, 6.4 * inch), height=3.4 * inch)
                )
                if block.caption:
                    story.append(Paragraph(xml_escape(block.caption), styles["meta"]))
                story.append(Spacer(1, 8))
        elif isinstance(block, DiagramBlock):
            png = _render_diagram_png(block)
            if png:
                story.append(
                    RLImage(io.BytesIO(png), width=min(avail_w, 6.6 * inch), height=2.6 * inch)
                )
                if block.caption:
                    story.append(Paragraph(xml_escape(block.caption), styles["meta"]))
                story.append(Spacer(1, 8))
        elif isinstance(block, ImageBlock):
            img_bytes = await _fetch_safe_image_bytes(block.url)
            if img_bytes:
                with PILImage.open(io.BytesIO(img_bytes)) as im:
                    w, h = im.size
                scale_w = min(avail_w, 5.8 * inch)
                scale_h = scale_w * (h / max(1, w))
                story.append(
                    RLImage(io.BytesIO(img_bytes), width=scale_w, height=min(scale_h, 4.5 * inch))
                )
                cap = block.caption or block.alt
                story.append(
                    Paragraph(
                        xml_escape(cap + (f" ({block.attribution})" if block.attribution else "")),
                        styles["meta"],
                    )
                )
                story.append(Spacer(1, 8))
        elif isinstance(block, DividerBlock):
            story.append(HRFlowable(width="100%", thickness=0.6, color=colors.HexColor("#CBD5E1")))
            story.append(Spacer(1, 6))

    for blk in report.content_blocks:
        await _append_block_to_pdf(blk)

    for sec in report.sections:
        story.append(Paragraph(xml_escape(sec.title), styles["h2"]))
        if sec.summary:
            story.append(Paragraph(_inline_md_to_rl_xml(sec.summary), styles["body"]))
        for blk in sec.blocks:
            await _append_block_to_pdf(blk)

    for vis in report.visualizations:
        await _append_block_to_pdf(vis)

    if report.recommendations:
        story.append(Paragraph("Recommendations", styles["h2"]))
        for idx, rec in enumerate(report.recommendations, start=1):
            story.append(Paragraph(f"{idx}. {_inline_md_to_rl_xml(rec)}", styles["body"]))

    if report.sources:
        story.append(Paragraph("Sources & References", styles["h2"]))
        for idx, src in enumerate(report.sources, start=1):
            badge = "Verified Retrieval" if src.verified else "Cited Link"
            story.append(
                Paragraph(
                    f"[{idx}] <b>{xml_escape(src.title)}</b> ({xml_escape(src.publisher)} &middot; {badge})<br/><font color='#4F46E5'>{xml_escape(src.url)}</font>",
                    styles["meta"],
                )
            )
            story.append(Spacer(1, 4))

    doc.build(
        story,
        canvasmaker=lambda *args, **kwargs: _NumberedPDFCanvas(
            *args, report_title=report.title, **kwargs
        ),
    )
    return buf.getvalue()


def _shade_docx_cell(cell: Any, hex_fill: str) -> None:
    shading = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{hex_fill}"/>')
    cell._tc.get_or_add_tcPr().append(shading)


def _add_docx_page_number(paragraph: Any) -> None:
    run = paragraph.add_run("Page ")
    run.font.size = Pt(8.5)
    run.font.color.rgb = RGBColor(0x64, 0x74, 0x8B)
    fld1 = OxmlElement("w:fldSimple")
    fld1.set(qn("w:instr"), "PAGE")
    paragraph._p.append(fld1)
    run2 = paragraph.add_run(" of ")
    run2.font.size = Pt(8.5)
    run2.font.color.rgb = RGBColor(0x64, 0x74, 0x8B)
    fld2 = OxmlElement("w:fldSimple")
    fld2.set(qn("w:instr"), "NUMPAGES")
    paragraph._p.append(fld2)


async def generate_docx_bytes(report: RichResponse) -> bytes:
    """Render a canonical RichResponse into an editable Microsoft Word (.docx) document."""
    doc = Document()
    for section in doc.sections:
        section.top_margin = Inches(0.8)
        section.bottom_margin = Inches(0.8)
        section.left_margin = Inches(0.8)
        section.right_margin = Inches(0.8)
        hdr = section.header.paragraphs[0]
        hdr_run = hdr.add_run(f"AGENTFLOW AI  |  {report.title[:70]}")
        hdr_run.font.size = Pt(8.5)
        hdr_run.font.color.rgb = RGBColor(0x64, 0x74, 0x8B)
        ftr = section.footer.paragraphs[0]
        ftr.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        _add_docx_page_number(ftr)

    normal_style = doc.styles["Normal"]
    normal_style.font.name = "Calibri"
    normal_style.font.size = Pt(10.5)
    normal_style.font.color.rgb = RGBColor(0x1E, 0x29, 0x3B)

    title_p = doc.add_heading(report.title, level=0)
    for r in title_p.runs:
        r.font.color.rgb = RGBColor(0x0F, 0x17, 0x2A)

    if report.subtitle:
        sub_p = doc.add_paragraph(report.subtitle)
        for r in sub_p.runs:
            r.font.size = Pt(11)
            r.font.color.rgb = RGBColor(0x47, 0x55, 0x69)

    gen_date = report.metadata.generated_at or datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")
    meta_tbl = doc.add_table(rows=2 if report.metadata.objective else 1, cols=2)
    meta_tbl.style = "Table Grid"
    meta_tbl.cell(0, 0).text = f"Report Type: {report.response_type.replace('_', ' ').title()}"
    meta_tbl.cell(0, 1).text = f"Generated: {str(gen_date)[:25]}"
    _shade_docx_cell(meta_tbl.cell(0, 0), "F8FAFC")
    _shade_docx_cell(meta_tbl.cell(0, 1), "F8FAFC")
    if report.metadata.objective:
        meta_tbl.cell(1, 0).text = f"Objective: {report.metadata.objective}"
        meta_tbl.cell(1, 1).text = f"Workflow Steps: {report.metadata.step_count}"
        _shade_docx_cell(meta_tbl.cell(1, 0), "F8FAFC")
        _shade_docx_cell(meta_tbl.cell(1, 1), "F8FAFC")

    if report.executive_summary:
        doc.add_heading("Executive Summary", level=1)
        p = doc.add_paragraph()
        _add_inline_md_runs_to_docx(p, report.executive_summary)

    if report.key_findings:
        doc.add_heading("Key Findings", level=1)
        for finding in report.key_findings:
            p = doc.add_paragraph(style="List Bullet")
            _add_inline_md_runs_to_docx(p, finding)

    def _add_docx_table(headers: list[str], rows: list[list[str]]) -> None:
        if not headers:
            return
        tbl = doc.add_table(rows=1 + len(rows), cols=len(headers))
        tbl.style = "Table Grid"
        for c_idx, h in enumerate(headers):
            cell = tbl.cell(0, c_idx)
            cell.text = ""
            run = cell.paragraphs[0].add_run(_strip_md_markers(h))
            run.bold = True
            _shade_docx_cell(cell, "F1F5F9")
        for r_idx, row in enumerate(rows, start=1):
            padded = (row + [""] * len(headers))[: len(headers)]
            for c_idx, val in enumerate(padded):
                cell = tbl.cell(r_idx, c_idx)
                cell.text = ""
                _add_inline_md_runs_to_docx(cell.paragraphs[0], val)
        doc.add_paragraph()

    async def _append_block_to_docx(block: ContentBlock) -> None:
        if isinstance(block, ParagraphBlock):
            p = doc.add_paragraph()
            _add_inline_md_runs_to_docx(p, block.text)
        elif isinstance(block, HeadingBlock):
            doc.add_heading(block.text, level=min(3, block.level))
        elif isinstance(block, MarkdownBlock):
            for item in _parse_markdown_for_export(block.content):
                itype = item["type"]
                if itype == "heading":
                    doc.add_heading(_strip_md_markers(item["text"]), level=min(3, item["level"]))
                elif itype == "paragraph":
                    p = doc.add_paragraph()
                    _add_inline_md_runs_to_docx(p, item["text"])
                elif itype == "blockquote":
                    p = doc.add_paragraph()
                    p.paragraph_format.left_indent = Inches(0.3)
                    r = p.add_run(_strip_md_markers(item["text"]))
                    r.italic = True
                elif itype == "bullet_list":
                    for b in item["items"]:
                        p = doc.add_paragraph(style="List Bullet")
                        _add_inline_md_runs_to_docx(p, b)
                elif itype == "numbered_list":
                    for n in item["items"]:
                        p = doc.add_paragraph(style="List Number")
                        _add_inline_md_runs_to_docx(p, n)
                elif itype == "code":
                    p = doc.add_paragraph()
                    r = p.add_run(item["code"])
                    r.font.name = "Consolas"
                    r.font.size = Pt(9)
                elif itype == "table":
                    _add_docx_table(item["headers"], item["rows"])
        elif isinstance(block, BulletListBlock):
            for b in block.items:
                p = doc.add_paragraph(style="List Bullet")
                _add_inline_md_runs_to_docx(p, b)
        elif isinstance(block, NumberedListBlock):
            for n in block.items:
                p = doc.add_paragraph(style="List Number")
                _add_inline_md_runs_to_docx(p, n)
        elif isinstance(block, ChecklistBlock):
            for ci in block.items:
                p = doc.add_paragraph(style="List Bullet")
                _add_inline_md_runs_to_docx(p, f"{'[x]' if ci.checked else '[ ]'} {ci.label}")
        elif isinstance(block, TableBlock):
            _add_docx_table(block.headers, block.rows)
        elif isinstance(block, MetricGridBlock) and block.metrics:
            _add_docx_table(
                ["Metric", "Value", "Notes"],
                [
                    [
                        m.label,
                        f"{m.value} {m.unit or ''}".strip(),
                        (m.delta or "") + (" (Estimated)" if m.is_estimated else ""),
                    ]
                    for m in block.metrics
                ],
            )
        elif isinstance(block, (InsightBlock, CalloutBlock)):
            p = doc.add_paragraph()
            if block.title:
                tr = p.add_run(f"{block.title}: ")
                tr.bold = True
            _add_inline_md_runs_to_docx(p, block.body)
        elif isinstance(block, CodeBlock):
            p = doc.add_paragraph()
            r = p.add_run(block.code)
            r.font.name = "Consolas"
            r.font.size = Pt(9)
        elif isinstance(block, TimelineBlock) and block.items:
            _add_docx_table(
                ["Phase", "Milestone", "Timeframe", "Description"],
                [[ti.phase, ti.title, ti.timeframe or "", ti.description] for ti in block.items],
            )
        elif isinstance(block, ComparisonBlock) and block.columns:
            _add_docx_table(
                ["Aspect", *block.columns],
                [[cr.aspect, *cr.values] for cr in block.rows],
            )
        elif isinstance(block, ChartBlock):
            png = _render_chart_png(block)
            if png:
                doc.add_picture(io.BytesIO(png), width=Inches(6.2))
                if block.caption:
                    doc.add_paragraph(block.caption)
        elif isinstance(block, DiagramBlock):
            png = _render_diagram_png(block)
            if png:
                doc.add_picture(io.BytesIO(png), width=Inches(6.3))
                if block.caption:
                    doc.add_paragraph(block.caption)
        elif isinstance(block, ImageBlock):
            img_bytes = await _fetch_safe_image_bytes(block.url)
            if img_bytes:
                doc.add_picture(io.BytesIO(img_bytes), width=Inches(5.6))
                doc.add_paragraph(block.caption or block.alt)

    for blk in report.content_blocks:
        await _append_block_to_docx(blk)

    for sec in report.sections:
        doc.add_heading(sec.title, level=1)
        if sec.summary:
            p = doc.add_paragraph()
            _add_inline_md_runs_to_docx(p, sec.summary)
        for blk in sec.blocks:
            await _append_block_to_docx(blk)

    for vis in report.visualizations:
        await _append_block_to_docx(vis)

    if report.recommendations:
        doc.add_heading("Recommendations", level=1)
        for rec in report.recommendations:
            p = doc.add_paragraph(style="List Number")
            _add_inline_md_runs_to_docx(p, rec)

    if report.sources:
        doc.add_heading("Sources & References", level=1)
        _add_docx_table(
            ["Title", "Publisher", "Status", "URL"],
            [
                [s.title, s.publisher, "Verified Retrieval" if s.verified else "Cited Link", s.url]
                for s in report.sources
            ],
        )

    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def generate_markdown_bytes(report: RichResponse) -> bytes:
    """Export canonical RichResponse as clean portable Markdown."""
    parts: list[str] = [f"# {report.title}"]
    if report.subtitle:
        parts.append(f"*{report.subtitle}*")
    if report.executive_summary:
        parts.append(f"## Executive Summary\n\n{report.executive_summary}")
    if report.key_findings:
        parts.append("## Key Findings\n\n" + "\n".join(f"- {f}" for f in report.key_findings))

    def _blk_md(blk: ContentBlock) -> str:
        if isinstance(blk, MarkdownBlock):
            return blk.content
        if isinstance(blk, ParagraphBlock):
            return blk.text
        if isinstance(blk, HeadingBlock):
            return f"{'#' * blk.level} {blk.text}"
        if isinstance(blk, BulletListBlock):
            return "\n".join(f"- {x}" for x in blk.items)
        if isinstance(blk, NumberedListBlock):
            return "\n".join(f"{i}. {x}" for i, x in enumerate(blk.items, start=1))
        if isinstance(blk, TableBlock) and blk.headers:
            hdr = "| " + " | ".join(blk.headers) + " |"
            sep = "| " + " | ".join("---" for _ in blk.headers) + " |"
            rows = "\n".join("| " + " | ".join(r) + " |" for r in blk.rows)
            return "\n".join([hdr, sep, rows])
        if isinstance(blk, CodeBlock):
            return f"```{blk.language}\n{blk.code}\n```"
        if isinstance(blk, (InsightBlock, CalloutBlock)):
            return f"> **{blk.title or blk.type.title()}:** {blk.body}"
        if isinstance(blk, DiagramBlock) and blk.mermaid_code:
            return f"```mermaid\n{blk.mermaid_code}\n```"
        return ""

    for blk in report.content_blocks:
        txt = _blk_md(blk)
        if txt:
            parts.append(txt)

    for sec in report.sections:
        sec_lines = [f"## {sec.title}"]
        if sec.summary:
            sec_lines.append(sec.summary)
        for blk in sec.blocks:
            txt = _blk_md(blk)
            if txt:
                sec_lines.append(txt)
        parts.append("\n\n".join(sec_lines))

    if report.recommendations:
        parts.append(
            "## Recommendations\n\n"
            + "\n".join(f"{i}. {r}" for i, r in enumerate(report.recommendations, start=1))
        )
    if report.sources:
        parts.append(
            "## Sources\n\n"
            + "\n".join(f"- [{s.title}]({s.url}) ({s.publisher})" for s in report.sources)
        )

    return "\n\n".join(parts).encode("utf-8")


def _extract_tabular_datasets(report: RichResponse) -> list[tuple[str, list[str], list[list[str]]]]:
    """Collect tables, comparison grids, metrics, and chart series into tabular sheets."""
    datasets: list[tuple[str, list[str], list[list[str]]]] = []
    all_blocks: list[ContentBlock] = [*report.content_blocks]
    for sec in report.sections:
        all_blocks.extend(sec.blocks)
    all_blocks.extend(report.visualizations)

    for idx, blk in enumerate(all_blocks, start=1):
        if isinstance(blk, TableBlock) and blk.headers:
            datasets.append((blk.caption or f"Table {idx}", blk.headers, blk.rows))
        elif isinstance(blk, ComparisonBlock) and blk.columns:
            datasets.append(
                (
                    blk.title or f"Comparison {idx}",
                    ["Aspect", *blk.columns],
                    [[r.aspect, *r.values] for r in blk.rows],
                )
            )
        elif isinstance(blk, MetricGridBlock) and blk.metrics:
            datasets.append(
                (
                    "KPI Metrics",
                    ["Metric", "Value", "Unit", "Delta", "Estimated"],
                    [
                        [
                            m.label,
                            m.value,
                            m.unit or "",
                            m.delta or "",
                            "Yes" if m.is_estimated else "No",
                        ]
                        for m in blk.metrics
                    ],
                )
            )
        elif isinstance(blk, ChartBlock) and blk.data and blk.series:
            headers = [blk.x_key, *[s.label for s in blk.series]]
            rows = [
                [str(r.get(blk.x_key, "")), *[str(r.get(s.key, "")) for s in blk.series]]
                for r in blk.data
            ]
            datasets.append((blk.title or f"Chart {idx}", headers, rows))
        elif isinstance(blk, MarkdownBlock):
            for item in _parse_markdown_for_export(blk.content):
                if item["type"] == "table" and item["headers"]:
                    datasets.append(
                        (f"Markdown Table {len(datasets) + 1}", item["headers"], item["rows"])
                    )
    return datasets


def generate_xlsx_bytes(report: RichResponse) -> bytes:
    """Export canonical RichResponse summary, findings, and tables into an Excel (.xlsx) workbook."""
    wb = Workbook()
    summary_ws = wb.active
    summary_ws.title = "Summary"
    hdr_fill = PatternFill(start_color="F1F5F9", end_color="F1F5F9", fill_type="solid")
    hdr_font = Font(bold=True, color="0F172A")

    summary_ws.append(["Field", "Value"])
    for cell in summary_ws[1]:
        cell.fill = hdr_fill
        cell.font = hdr_font

    summary_ws.append(["Title", report.title])
    summary_ws.append(["Report Type", report.response_type.replace("_", " ").title()])
    summary_ws.append(["Objective", report.metadata.objective])
    if report.executive_summary:
        summary_ws.append(["Executive Summary", _strip_md_markers(report.executive_summary)])
    for i, f in enumerate(report.key_findings, start=1):
        summary_ws.append([f"Key Finding {i}", _strip_md_markers(f)])
    for i, r in enumerate(report.recommendations, start=1):
        summary_ws.append([f"Recommendation {i}", _strip_md_markers(r)])

    summary_ws.column_dimensions["A"].width = 24
    summary_ws.column_dimensions["B"].width = 88

    for idx, (sheet_title, headers, rows) in enumerate(_extract_tabular_datasets(report), start=1):
        clean_title = re.sub(r"[\[\]:*?/\\]", "", sheet_title)[:28] or f"Data {idx}"
        ws = wb.create_sheet(title=clean_title)
        ws.append(headers)
        for cell in ws[1]:
            cell.fill = hdr_fill
            cell.font = hdr_font
        for r in rows:
            ws.append([_strip_md_markers(str(c)) for c in r])
        for col in ws.columns:
            max_len = max((len(str(c.value or "")) for c in col), default=12)
            ws.column_dimensions[col[0].column_letter].width = min(48, max(14, max_len + 3))

    if report.sources:
        src_ws = wb.create_sheet(title="Sources")
        src_ws.append(["Title", "Publisher", "Verified", "URL"])
        for cell in src_ws[1]:
            cell.fill = hdr_fill
            cell.font = hdr_font
        for s in report.sources:
            src_ws.append([s.title, s.publisher, "Yes" if s.verified else "No", s.url])

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def generate_csv_bytes(report: RichResponse) -> bytes:
    """Export primary table or key findings from a RichResponse as UTF-8 CSV."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    datasets = _extract_tabular_datasets(report)
    if datasets:
        _name, headers, rows = datasets[0]
        writer.writerow(headers)
        for r in rows:
            writer.writerow([_strip_md_markers(str(c)) for c in r])
    else:
        writer.writerow(["Section", "Item", "Content"])
        writer.writerow(["Header", "Title", report.title])
        if report.executive_summary:
            writer.writerow(
                ["Summary", "Executive Summary", _strip_md_markers(report.executive_summary)]
            )
        for i, f in enumerate(report.key_findings, start=1):
            writer.writerow(["Findings", f"Finding {i}", _strip_md_markers(f)])
        for i, r in enumerate(report.recommendations, start=1):
            writer.writerow(["Recommendations", f"Recommendation {i}", _strip_md_markers(r)])
    return buf.getvalue().encode("utf-8")
