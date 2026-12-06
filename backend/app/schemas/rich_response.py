"""Versioned, validated structured AI response schemas and safe block definitions."""

from __future__ import annotations

import math
from typing import Annotated, Any, Literal
from urllib.parse import urlparse

from pydantic import BaseModel, Field, field_validator, model_validator

ResponseType = Literal[
    "research",
    "data_analysis",
    "technical",
    "business_analysis",
    "planning",
    "simple",
    "general",
]


def sanitize_safe_http_url(raw: str | None) -> str | None:
    """Allow only clean http/https URLs; strip unsafe schemes (javascript:, data:, file:)."""
    if not raw or not isinstance(raw, str):
        return None
    cleaned = raw.strip()
    parsed = urlparse(cleaned)
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.netloc:
        return None
    return cleaned[:2000]


class ChecklistItem(BaseModel):
    label: str = Field(min_length=1, max_length=500)
    checked: bool = False
    note: str | None = Field(default=None, max_length=500)


class MetricItem(BaseModel):
    label: str = Field(min_length=1, max_length=120)
    value: str = Field(min_length=1, max_length=80)
    unit: str | None = Field(default=None, max_length=40)
    delta: str | None = Field(default=None, max_length=60)
    trend: Literal["up", "down", "neutral", "none"] = "none"
    is_estimated: bool = False


class ChartSeries(BaseModel):
    key: str = Field(min_length=1, max_length=80)
    label: str = Field(min_length=1, max_length=120)
    unit: str | None = Field(default=None, max_length=40)


class DiagramNode(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    label: str = Field(min_length=1, max_length=160)
    role: str | None = Field(default=None, max_length=80)
    status: str | None = Field(default=None, max_length=40)


class DiagramEdge(BaseModel):
    source: str = Field(min_length=1, max_length=80)
    target: str = Field(min_length=1, max_length=80)
    label: str | None = Field(default=None, max_length=100)


class TimelineEntry(BaseModel):
    phase: str = Field(min_length=1, max_length=80)
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=1000)
    timeframe: str | None = Field(default=None, max_length=80)
    status: Literal["completed", "in_progress", "planned", "blocked"] = "planned"


class ComparisonRow(BaseModel):
    aspect: str = Field(min_length=1, max_length=160)
    values: list[str] = Field(default_factory=list, max_length=12)


class ParagraphBlock(BaseModel):
    type: Literal["paragraph"] = "paragraph"
    text: str = Field(min_length=1, max_length=12000)


class HeadingBlock(BaseModel):
    type: Literal["heading"] = "heading"
    level: Literal[1, 2, 3, 4] = 2
    text: str = Field(min_length=1, max_length=300)
    emoji: str | None = Field(default=None, max_length=16)


class MarkdownBlock(BaseModel):
    type: Literal["markdown"] = "markdown"
    content: str = Field(min_length=1, max_length=60000)


class BulletListBlock(BaseModel):
    type: Literal["bullet_list"] = "bullet_list"
    items: list[str] = Field(default_factory=list, max_length=100)


class NumberedListBlock(BaseModel):
    type: Literal["numbered_list"] = "numbered_list"
    items: list[str] = Field(default_factory=list, max_length=100)


class ChecklistBlock(BaseModel):
    type: Literal["checklist"] = "checklist"
    items: list[ChecklistItem] = Field(default_factory=list, max_length=100)


class TableBlock(BaseModel):
    type: Literal["table"] = "table"
    caption: str | None = Field(default=None, max_length=240)
    headers: list[str] = Field(default_factory=list, max_length=20)
    rows: list[list[str]] = Field(default_factory=list, max_length=200)


class MetricGridBlock(BaseModel):
    type: Literal["metric_grid"] = "metric_grid"
    metrics: list[MetricItem] = Field(default_factory=list, max_length=12)


class InsightBlock(BaseModel):
    type: Literal["insight"] = "insight"
    title: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=2000)
    category: Literal["insight", "opportunity", "risk", "takeaway"] = "insight"
    emoji: str | None = Field(default=None, max_length=16)


class CalloutBlock(BaseModel):
    type: Literal["callout"] = "callout"
    variant: Literal["info", "success", "warning", "error"] = "info"
    title: str | None = Field(default=None, max_length=200)
    body: str = Field(min_length=1, max_length=3000)


class ImageBlock(BaseModel):
    type: Literal["image"] = "image"
    url: str = Field(min_length=10, max_length=2000)
    alt: str = Field(min_length=1, max_length=300)
    caption: str | None = Field(default=None, max_length=400)
    attribution: str | None = Field(default=None, max_length=300)

    @field_validator("url")
    @classmethod
    def _validate_url(cls, value: str) -> str:
        safe = sanitize_safe_http_url(value)
        if not safe:
            raise ValueError("Image URL must use http or https.")
        return safe


class ChartBlock(BaseModel):
    type: Literal["chart"] = "chart"
    title: str = Field(min_length=1, max_length=200)
    chart_type: Literal["bar", "horizontal_bar", "line", "area", "pie", "donut"] = "bar"
    x_key: str = Field(default="label", max_length=80)
    unit: str | None = Field(default=None, max_length=40)
    series: list[ChartSeries] = Field(default_factory=list, max_length=8)
    data: list[dict[str, Any]] = Field(default_factory=list, max_length=60)
    is_estimated: bool = False
    caption: str | None = Field(default=None, max_length=400)

    @model_validator(mode="after")
    def _validate_numeric_rows(self) -> ChartBlock:
        if not self.series and self.data:
            # Infer numeric keys automatically from the first row if series was omitted
            sample = self.data[0]
            inferred: list[ChartSeries] = []
            for k, v in sample.items():
                if k == self.x_key:
                    continue
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    inferred.append(ChartSeries(key=str(k), label=str(k).replace("_", " ").title()))
            self.series = inferred[:6]

        cleaned_rows: list[dict[str, Any]] = []
        series_keys = [s.key for s in self.series]
        for row in self.data:
            if not isinstance(row, dict):
                continue
            label_val = row.get(self.x_key) or row.get("name") or row.get("label")
            if label_val is None:
                continue
            cleaned: dict[str, Any] = {self.x_key: str(label_val)[:80]}
            has_num = False
            for sk in series_keys:
                raw_val = row.get(sk)
                if isinstance(raw_val, bool):
                    continue
                if isinstance(raw_val, (int, float)) and math.isfinite(float(raw_val)):
                    cleaned[sk] = round(float(raw_val), 4)
                    has_num = True
                elif isinstance(raw_val, str):
                    try:
                        num = float(raw_val.replace(",", "").strip())
                        if math.isfinite(num):
                            cleaned[sk] = round(num, 4)
                            has_num = True
                    except ValueError:
                        continue
            if has_num:
                cleaned_rows.append(cleaned)
        self.data = cleaned_rows
        return self


class DiagramBlock(BaseModel):
    type: Literal["diagram"] = "diagram"
    title: str = Field(min_length=1, max_length=200)
    diagram_type: Literal[
        "flowchart",
        "architecture",
        "process",
        "decision_tree",
        "timeline",
        "roadmap",
        "execution_graph",
    ] = "flowchart"
    mermaid_code: str | None = Field(default=None, max_length=8000)
    nodes: list[DiagramNode] = Field(default_factory=list, max_length=40)
    edges: list[DiagramEdge] = Field(default_factory=list, max_length=80)
    caption: str | None = Field(default=None, max_length=400)


class TimelineBlock(BaseModel):
    type: Literal["timeline"] = "timeline"
    title: str | None = Field(default=None, max_length=200)
    items: list[TimelineEntry] = Field(default_factory=list, max_length=30)


class CodeBlock(BaseModel):
    type: Literal["code"] = "code"
    language: str = Field(default="text", max_length=40)
    code: str = Field(min_length=1, max_length=30000)
    caption: str | None = Field(default=None, max_length=240)


class ComparisonBlock(BaseModel):
    type: Literal["comparison"] = "comparison"
    title: str | None = Field(default=None, max_length=200)
    columns: list[str] = Field(default_factory=list, max_length=10)
    rows: list[ComparisonRow] = Field(default_factory=list, max_length=50)


class CitationBlock(BaseModel):
    type: Literal["citation"] = "citation"
    title: str = Field(min_length=1, max_length=300)
    url: str = Field(min_length=8, max_length=2000)
    publisher: str | None = Field(default=None, max_length=160)
    quote: str | None = Field(default=None, max_length=1000)
    verified: bool = False

    @field_validator("url")
    @classmethod
    def _validate_url(cls, value: str) -> str:
        safe = sanitize_safe_http_url(value)
        if not safe:
            raise ValueError("Citation URL must use http or https.")
        return safe


class DividerBlock(BaseModel):
    type: Literal["divider"] = "divider"
    label: str | None = Field(default=None, max_length=120)


ContentBlock = Annotated[
    ParagraphBlock
    | HeadingBlock
    | MarkdownBlock
    | BulletListBlock
    | NumberedListBlock
    | ChecklistBlock
    | TableBlock
    | MetricGridBlock
    | InsightBlock
    | CalloutBlock
    | ImageBlock
    | ChartBlock
    | DiagramBlock
    | TimelineBlock
    | CodeBlock
    | ComparisonBlock
    | CitationBlock
    | DividerBlock,
    Field(discriminator="type"),
]


class ReportSection(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    title: str = Field(min_length=1, max_length=200)
    emoji: str | None = Field(default=None, max_length=16)
    summary: str | None = Field(default=None, max_length=1000)
    blocks: list[ContentBlock] = Field(default_factory=list, max_length=80)


class SourceCitation(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    title: str = Field(min_length=1, max_length=300)
    url: str = Field(min_length=8, max_length=2000)
    publisher: str = Field(default="Web Source", max_length=160)
    retrieved_at: str | None = None
    verified: bool = False
    section_refs: list[str] = Field(default_factory=list, max_length=20)
    snippet: str | None = Field(default=None, max_length=600)

    @field_validator("url")
    @classmethod
    def _validate_url(cls, value: str) -> str:
        safe = sanitize_safe_http_url(value)
        if not safe:
            raise ValueError("Source URL must use http or https.")
        return safe


class QualityReviewSummary(BaseModel):
    reviewer_name: str = Field(default="Reviewer Agent", max_length=120)
    step_key: str | None = Field(default=None, max_length=80)
    quality_score: float | None = Field(default=None, ge=0.0, le=1.0)
    approved: bool = True
    needs_revision: bool = False
    feedback_summary: str = Field(default="", max_length=3000)
    strengths: list[str] = Field(default_factory=list, max_length=20)
    gaps_identified: list[str] = Field(default_factory=list, max_length=20)
    verified_claims_note: str | None = Field(default=None, max_length=1000)
    unverified_citations: list[str] = Field(default_factory=list, max_length=50)
    revision_attempted: bool = False


class RichResponseMetadata(BaseModel):
    objective: str = ""
    workflow_name: str | None = None
    execution_id: str | None = None
    generated_at: str | None = None
    schema_repaired: bool = False
    fallback_mode: bool = False
    step_count: int = 0
    estimated_data_present: bool = False


class RichResponse(BaseModel):
    """Canonical versioned structured AI deliverable schema (v1.0)."""

    schema_version: Literal["1.0"] = "1.0"
    response_type: ResponseType = "general"
    title: str = Field(min_length=1, max_length=240)
    subtitle: str | None = Field(default=None, max_length=400)
    executive_summary: str | None = Field(default=None, max_length=4000)
    sections: list[ReportSection] = Field(default_factory=list, max_length=30)
    content_blocks: list[ContentBlock] = Field(default_factory=list, max_length=80)
    key_findings: list[str] = Field(default_factory=list, max_length=30)
    recommendations: list[str] = Field(default_factory=list, max_length=30)
    sources: list[SourceCitation] = Field(default_factory=list, max_length=80)
    visualizations: list[ChartBlock | DiagramBlock] = Field(default_factory=list, max_length=15)
    review: QualityReviewSummary | None = None
    metadata: RichResponseMetadata = Field(default_factory=RichResponseMetadata)
