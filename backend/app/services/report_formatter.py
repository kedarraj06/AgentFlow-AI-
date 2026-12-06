"""Canonical structured report normalization, repair, citation verification, and Markdown fallback."""

from __future__ import annotations

import json
import re
from typing import Any
from urllib.parse import urlparse

from pydantic import TypeAdapter
from pydantic import ValidationError as PydanticValidationError

from app.schemas.rich_response import (
    ChartBlock,
    ContentBlock,
    DiagramBlock,
    MarkdownBlock,
    QualityReviewSummary,
    ReportSection,
    ResponseType,
    RichResponse,
    RichResponseMetadata,
    SourceCitation,
    sanitize_safe_http_url,
)

_BLOCK_ADAPTER = TypeAdapter(ContentBlock)
_REVIEWER_ROLES = {"reviewer", "verifier", "fact_checker", "qa", "auditor"}
_WRITER_ROLES = {"writer", "editor", "synthesizer", "reporter"}
_URL_REGEX = re.compile(r"https?://[^\s\)\]>\"']+")
_MD_LINK_REGEX = re.compile(r"\[([^\]]{1,140})\]\((https?://[^\s\)]+)\)")

_SECTION_EMOJI_MAP: list[tuple[tuple[str, ...], str]] = [
    (("executive summary", "overview", "abstract"), "📋"),
    (("key finding", "highlight", "insight", "takeaway"), "💡"),
    (("profile", "company", "competitor", "comparison", "benchmark"), "📊"),
    (("financial", "metric", "kpi", "cost", "revenue", "valuation"), "📈"),
    (("architecture", "technical", "system", "diagram", "implementation", "code"), "⚙️"),
    (("risk", "security", "limitation", "challenge", "warning"), "⚠️"),
    (("opportunity", "strength", "advantage"), "🚀"),
    (("roadmap", "timeline", "plan", "milestone", "phase"), "🗓️"),
    (("recommend", "next step", "action", "conclusion"), "✅"),
    (("source", "reference", "citation"), "🔗"),
]


def _slugify(text: str, fallback: str = "section") -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug[:64] or fallback


def _pick_section_emoji(title: str, response_type: ResponseType) -> str | None:
    if response_type == "simple":
        return None
    low = title.lower()
    for keywords, emoji in _SECTION_EMOJI_MAP:
        if any(kw in low for kw in keywords):
            return emoji
    return None


def infer_response_type(
    objective: str,
    deliverable: str,
    hint: str | None = None,
    has_charts_or_metrics: bool = False,
) -> ResponseType:
    """Adaptively classify the deliverable presentation mode from hint, objective, and content."""
    valid_types: set[str] = {
        "research",
        "data_analysis",
        "technical",
        "business_analysis",
        "planning",
        "simple",
        "general",
    }
    if hint and hint.strip().lower() in valid_types:
        return hint.strip().lower()  # type: ignore[return-value]

    obj = objective.lower()
    body = deliverable.strip()

    # Concise direct answers without multi-section structure stay clean & lightweight
    if (
        len(body) < 650
        and body.count("\n## ") == 0
        and body.count("\n# ") <= 1
        and "|" not in body
        and "```" not in body
        and not has_charts_or_metrics
    ):
        return "simple"

    if any(
        k in obj
        for k in (
            "kpi",
            "dataset",
            "metrics",
            "statistics",
            "revenue",
            "trend",
            "data analysis",
            "chart",
        )
    ):
        return "data_analysis"
    if any(
        k in obj for k in ("roadmap", "timeline", "milestone", "schedule", "sprint", "project plan")
    ):
        return "planning"
    if any(
        k in obj
        for k in (
            "architecture",
            "api",
            "code",
            "system design",
            "backend",
            "frontend",
            "kubernetes",
            "sql",
            "sdk",
        )
    ):
        return "technical"
    if any(
        k in obj
        for k in (
            "swot",
            "market",
            "business",
            "share market",
            "stock",
            "valuation",
            "strategy",
            "competitor",
            "pricing",
        )
    ):
        return "business_analysis"
    if any(
        k in obj
        for k in ("research", "compare", "literature", "study", "report", "evaluate", "frameworks")
    ):
        return "research"
    return "general"


def extract_verified_tool_sources(
    agent_outputs: list[dict[str, Any]],
) -> dict[str, SourceCitation]:
    """Collect deduplicated real URLs retrieved via search/fetch tool calls during the run."""
    sources: dict[str, SourceCitation] = {}
    for out in agent_outputs:
        retrieved_at = out.get("completed_at") or out.get("started_at")
        tool_calls = out.get("tool_calls_json") or []
        if not isinstance(tool_calls, list):
            continue
        for tc in tool_calls:
            if not isinstance(tc, dict):
                continue
            tkey = str(tc.get("tool_key", ""))
            output = tc.get("output") or {}
            if not isinstance(output, dict):
                continue

            if tkey == "web_search":
                for item in output.get("results") or []:
                    if not isinstance(item, dict):
                        continue
                    safe = sanitize_safe_http_url(item.get("url"))
                    if not safe:
                        continue
                    norm = safe.rstrip("/")
                    if norm not in sources:
                        host = urlparse(safe).netloc.removeprefix("www.")
                        sources[norm] = SourceCitation(
                            id=f"src_{len(sources) + 1}",
                            title=str(item.get("title") or host or safe)[:280],
                            url=safe,
                            publisher=host or "Web Search",
                            retrieved_at=str(retrieved_at) if retrieved_at else None,
                            verified=True,
                            snippet=str(item.get("snippet") or "")[:500] or None,
                        )
            elif tkey == "safe_url_fetch":
                safe = sanitize_safe_http_url(output.get("url"))
                if safe:
                    norm = safe.rstrip("/")
                    if norm not in sources:
                        host = urlparse(safe).netloc.removeprefix("www.")
                        sources[norm] = SourceCitation(
                            id=f"src_{len(sources) + 1}",
                            title=str(output.get("title") or host or safe)[:280],
                            url=safe,
                            publisher=host or "Fetched Page",
                            retrieved_at=str(retrieved_at) if retrieved_at else None,
                            verified=True,
                            snippet=str(output.get("excerpt") or "")[:500] or None,
                        )
    return sources


def parse_json_payload_safe(raw: Any) -> tuple[dict[str, Any] | None, bool]:
    """Parse dict or JSON string safely, stripping markdown fences if present."""
    if raw is None:
        return None, False
    if isinstance(raw, dict):
        return raw, False
    if not isinstance(raw, str) or not raw.strip():
        return None, False

    text = raw.strip()
    repaired = False
    if text.startswith("```"):
        repaired = True
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\s*```$", "", text)
    try:
        parsed = json.loads(text)
        return (parsed, repaired) if isinstance(parsed, dict) else (None, True)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end > start:
            try:
                parsed = json.loads(text[start : end + 1])
                return (parsed, True) if isinstance(parsed, dict) else (None, True)
            except json.JSONDecodeError:
                return None, True
        return None, True


def _validate_blocks_safely(raw_blocks: Any) -> tuple[list[ContentBlock], bool]:
    """Validate content blocks individually so a single malformed block never breaks a report."""
    if not isinstance(raw_blocks, list):
        return [], bool(raw_blocks is not None)
    valid: list[ContentBlock] = []
    repaired = False
    for item in raw_blocks:
        if not isinstance(item, dict):
            repaired = True
            continue
        try:
            block = _BLOCK_ADAPTER.validate_python(item)
            if isinstance(block, ChartBlock) and not block.data:
                repaired = True
                continue
            valid.append(block)
        except PydanticValidationError:
            repaired = True
    return valid, repaired


def split_markdown_into_sections(
    markdown_text: str,
    response_type: ResponseType,
) -> tuple[str | None, str | None, list[ReportSection], list[ContentBlock]]:
    """Extract H1 title, optional executive summary, and H2 sections from Markdown safely."""
    text = (markdown_text or "").replace("\r\n", "\n").strip()
    if not text:
        return None, None, [], []

    lines = text.split("\n")
    extracted_title: str | None = None
    body_lines: list[str] = []
    in_code_fence = False

    for idx, line in enumerate(lines):
        stripped = line.strip()
        if stripped.startswith("```"):
            in_code_fence = not in_code_fence
        if (
            not in_code_fence
            and idx < 5
            and extracted_title is None
            and stripped.startswith("# ")
            and not stripped.startswith("## ")
        ):
            extracted_title = stripped[2:].strip()[:220]
            continue
        body_lines.append(line)

    cleaned = "\n".join(body_lines).strip()
    if not cleaned:
        return extracted_title, None, [], []

    if response_type == "simple":
        return extracted_title, None, [], [MarkdownBlock(content=cleaned)]

    # Split by top-level H2 headings outside fenced code blocks
    sections_raw: list[tuple[str, list[str]]] = []
    intro_lines: list[str] = []
    current_heading: str | None = None
    current_lines: list[str] = []
    in_fence = False

    for line in cleaned.split("\n"):
        stripped = line.strip()
        if stripped.startswith("```"):
            in_fence = not in_fence
        if not in_fence and line.startswith("## "):
            if current_heading is None:
                intro_lines = current_lines
            else:
                sections_raw.append((current_heading, current_lines))
            current_heading = line[3:].strip()[:180]
            current_lines = []
        else:
            current_lines.append(line)

    if current_heading is None:
        return extracted_title, None, [], [MarkdownBlock(content=cleaned)]
    sections_raw.append((current_heading, current_lines))

    exec_summary: str | None = None
    intro_text = "\n".join(intro_lines).strip()
    sections: list[ReportSection] = []
    used_ids: set[str] = set()

    if intro_text:
        if len(intro_text) <= 900 and "```" not in intro_text and "|" not in intro_text:
            exec_summary = intro_text
        else:
            sections.append(
                ReportSection(
                    id="overview",
                    title="Overview",
                    emoji=_pick_section_emoji("Overview", response_type),
                    blocks=[MarkdownBlock(content=intro_text)],
                )
            )
            used_ids.add("overview")

    for idx, (heading, sec_lines) in enumerate(sections_raw):
        sec_body = "\n".join(sec_lines).strip()
        if not sec_body:
            continue
        low_h = heading.lower()
        if (
            exec_summary is None
            and idx == 0
            and any(k in low_h for k in ("executive summary", "summary", "abstract"))
            and len(sec_body) <= 1800
            and "|" not in sec_body
            and "```" not in sec_body
        ):
            exec_summary = sec_body
            continue

        base_id = _slugify(heading, f"section-{idx + 1}")
        sec_id = base_id
        suffix = 2
        while sec_id in used_ids:
            sec_id = f"{base_id}-{suffix}"
            suffix += 1
        used_ids.add(sec_id)

        sections.append(
            ReportSection(
                id=sec_id,
                title=heading,
                emoji=_pick_section_emoji(heading, response_type),
                blocks=[MarkdownBlock(content=sec_body)],
            )
        )

    return extracted_title, exec_summary, sections, []


def _extract_deliverable_text(payload: dict[str, Any] | None) -> str:
    if not isinstance(payload, dict):
        return ""
    deliv = payload.get("deliverable")
    if isinstance(deliv, str) and deliv.strip():
        return deliv.strip()
    summ = payload.get("summary")
    if isinstance(summ, str) and summ.strip():
        return summ.strip()
    return ""


def _looks_like_review_note_only(summary: str, deliverable: str) -> bool:
    """Detect when a Reviewer agent wrote an audit note rather than the full deliverable."""
    if not deliverable:
        return True
    s_low = summary.lower()
    d_low = deliverable.lower()
    return bool(
        len(deliverable) < 420
        and any(
            phrase in s_low or phrase in d_low
            for phrase in (
                "quality review",
                "completed the final review",
                "reviewed the draft",
                "report is complete",
                "approved for",
                "meets all requirements",
            )
        )
    )


def _choose_primary_and_review_outputs(
    agent_outputs: list[dict[str, Any]],
    final_output: dict[str, Any] | None,
) -> tuple[dict[str, Any], QualityReviewSummary | None]:
    """Separate the primary deliverable output from Reviewer audit feedback."""
    completed = [
        o for o in agent_outputs if o.get("status") == "completed" and o.get("output_payload")
    ]
    reviewer_step: dict[str, Any] | None = None
    writer_step: dict[str, Any] | None = None
    best_non_reviewer: dict[str, Any] | None = None
    best_non_reviewer_len = -1

    for out in completed:
        role = str(out.get("agent_role_snapshot") or "").strip().lower()
        payload = out.get("output_payload") or {}
        deliv = _extract_deliverable_text(payload)
        if role in _REVIEWER_ROLES:
            reviewer_step = out
        else:
            if role in _WRITER_ROLES:
                writer_step = out
            if len(deliv) > best_non_reviewer_len:
                best_non_reviewer_len = len(deliv)
                best_non_reviewer = out

    # Fallback: read review object if already saved in final_output
    review_meta: QualityReviewSummary | None = None
    if isinstance(final_output, dict) and isinstance(final_output.get("review"), dict):
        try:
            review_meta = QualityReviewSummary.model_validate(final_output["review"])
        except PydanticValidationError:
            review_meta = None

    if reviewer_step and review_meta is None:
        r_payload = reviewer_step.get("output_payload") or {}
        r_summary = str(r_payload.get("summary") or "").strip()
        r_findings = [str(x) for x in (r_payload.get("key_findings") or []) if str(x).strip()]
        r_gaps = [str(x) for x in (r_payload.get("gaps_identified") or []) if str(x).strip()]
        raw_score = r_payload.get("quality_score")
        q_score: float | None = None
        if isinstance(raw_score, (int, float)):
            q_score = max(0.0, min(1.0, float(raw_score)))
        review_meta = QualityReviewSummary(
            reviewer_name=str(reviewer_step.get("agent_name_snapshot") or "Reviewer Agent"),
            step_key=str(reviewer_step.get("step_key") or ""),
            quality_score=q_score,
            approved=not bool(r_payload.get("needs_revision", False)),
            needs_revision=bool(r_payload.get("needs_revision", False)),
            feedback_summary=r_summary or "Quality review completed.",
            strengths=r_findings[:10],
            gaps_identified=r_gaps[:10],
        )

    # Choose the richest actual deliverable payload
    if isinstance(final_output, dict) and final_output.get("primary_step_key"):
        primary_key = str(final_output["primary_step_key"])
        matched = next((o for o in completed if o.get("step_key") == primary_key), None)
        if matched and matched.get("output_payload"):
            return dict(matched["output_payload"]), review_meta

    candidate_writer = writer_step or best_non_reviewer
    fo_deliv = _extract_deliverable_text(final_output)
    fo_summary = str((final_output or {}).get("summary") or "")

    if reviewer_step and candidate_writer:
        r_payload = dict(reviewer_step.get("output_payload") or {})
        w_payload = dict(candidate_writer.get("output_payload") or {})
        r_deliv = _extract_deliverable_text(r_payload)
        w_deliv = _extract_deliverable_text(w_payload)

        # If Reviewer output is only a review note or substantially shorter than Writer's deliverable,
        # prioritize the Writer's full deliverable and keep Reviewer strictly in Quality Review!
        if _looks_like_review_note_only(str(r_payload.get("summary") or ""), r_deliv) or (
            len(w_deliv) > 250 and len(r_deliv) < int(len(w_deliv) * 0.7)
        ):
            return w_payload, review_meta

        # Even when Reviewer reproduced the full deliverable, avoid showing Reviewer's "Completed final quality review..." as report executive summary
        if "quality review" in str(r_payload.get("summary") or "").lower():
            merged = dict(r_payload)
            if w_payload.get("summary"):
                merged["summary"] = w_payload["summary"]
            if not merged.get("key_findings") and w_payload.get("key_findings"):
                merged["key_findings"] = w_payload["key_findings"]
            return merged, review_meta
        return r_payload, review_meta

    if candidate_writer and (not fo_deliv or _looks_like_review_note_only(fo_summary, fo_deliv)):
        return dict(candidate_writer.get("output_payload") or {}), review_meta

    if isinstance(final_output, dict) and (fo_deliv or fo_summary):
        merged_fo = dict(final_output)
        if candidate_writer and isinstance(candidate_writer.get("output_payload"), dict):
            cw_payload = candidate_writer["output_payload"]
            if "quality review" in fo_summary.lower() and isinstance(
                cw_payload.get("summary"), str
            ):
                merged_fo["summary"] = cw_payload["summary"]
            for extra_key in (
                "structured_blocks_json",
                "structured_report",
                "response_type",
                "recommendations",
            ):
                if not merged_fo.get(extra_key) and cw_payload.get(extra_key):
                    merged_fo[extra_key] = cw_payload[extra_key]
        return merged_fo, review_meta

    if completed:
        return dict(completed[-1].get("output_payload") or {}), review_meta

    return {}, review_meta


def build_canonical_rich_report(
    *,
    objective: str,
    final_output: dict[str, Any] | None,
    agent_outputs: list[dict[str, Any]],
    workflow_name: str | None = None,
    execution_id: str | None = None,
    generated_at: str | None = None,
) -> RichResponse:
    """Assemble a canonical, schema-validated RichResponse from execution data or historical rows."""
    # If a valid v1.0 rich_report was already saved cleanly, validate and refresh sources/review
    if isinstance(final_output, dict) and isinstance(final_output.get("rich_report"), dict):
        try:
            existing = RichResponse.model_validate(final_output["rich_report"])
            return existing
        except PydanticValidationError:
            pass

    primary_payload, review_meta = _choose_primary_and_review_outputs(agent_outputs, final_output)
    structured_raw, repaired = parse_json_payload_safe(
        primary_payload.get("structured_report")
        or primary_payload.get("structured_blocks_json")
        or (final_output.get("structured_report") if isinstance(final_output, dict) else None)
    )

    deliverable_md = _extract_deliverable_text(primary_payload)
    summary_text = str(primary_payload.get("summary") or "").strip() or None
    key_findings = [
        str(item).strip()
        for item in (primary_payload.get("key_findings") or [])
        if str(item).strip()
    ][:25]
    recommendations = [
        str(item).strip()
        for item in (primary_payload.get("recommendations") or [])
        if str(item).strip()
    ][:25]

    structured_blocks: list[ContentBlock] = []
    structured_visuals: list[ChartBlock | DiagramBlock] = []
    structured_sections: list[ReportSection] = []
    structured_title: str | None = None
    structured_subtitle: str | None = None
    structured_exec_summary: str | None = None
    structured_type_hint: str | None = None

    if structured_raw:
        structured_title = (
            str(structured_raw.get("title")).strip()[:220] if structured_raw.get("title") else None
        )
        structured_subtitle = (
            str(structured_raw.get("subtitle")).strip()[:360]
            if structured_raw.get("subtitle")
            else None
        )
        structured_exec_summary = (
            str(structured_raw.get("executive_summary")).strip()[:3800]
            if structured_raw.get("executive_summary")
            else None
        )
        if structured_raw.get("response_type"):
            structured_type_hint = str(structured_raw["response_type"])
        if isinstance(structured_raw.get("recommendations"), list) and not recommendations:
            recommendations = [
                str(r).strip() for r in structured_raw["recommendations"] if str(r).strip()
            ][:25]
        if isinstance(structured_raw.get("key_findings"), list) and not key_findings:
            key_findings = [
                str(f).strip() for f in structured_raw["key_findings"] if str(f).strip()
            ][:25]

        # Validate optional blocks/charts/diagrams/metrics/timeline cleanly
        candidate_blocks: list[Any] = []
        if isinstance(structured_raw.get("metrics"), list) and structured_raw["metrics"]:
            candidate_blocks.append({"type": "metric_grid", "metrics": structured_raw["metrics"]})
        if isinstance(structured_raw.get("content_blocks"), list):
            candidate_blocks.extend(structured_raw["content_blocks"])
        if isinstance(structured_raw.get("charts"), list):
            for ch in structured_raw["charts"]:
                if isinstance(ch, dict):
                    candidate_blocks.append({"type": "chart", **ch})
        if isinstance(structured_raw.get("diagrams"), list):
            for dg in structured_raw["diagrams"]:
                if isinstance(dg, dict):
                    candidate_blocks.append({"type": "diagram", **dg})
        if isinstance(structured_raw.get("timeline"), list) and structured_raw["timeline"]:
            candidate_blocks.append({"type": "timeline", "items": structured_raw["timeline"]})

        validated_blocks, block_rep = _validate_blocks_safely(candidate_blocks)
        repaired = repaired or block_rep
        for vb in validated_blocks:
            if isinstance(vb, (ChartBlock, DiagramBlock)):
                structured_visuals.append(vb)
            else:
                structured_blocks.append(vb)

        if isinstance(structured_raw.get("sections"), list):
            for idx, sec in enumerate(structured_raw["sections"]):
                if not isinstance(sec, dict) or not sec.get("title"):
                    repaired = True
                    continue
                sec_blocks, sec_rep = _validate_blocks_safely(sec.get("blocks") or [])
                repaired = repaired or sec_rep
                if sec_blocks or sec.get("summary"):
                    structured_sections.append(
                        ReportSection(
                            id=_slugify(str(sec.get("id") or sec["title"]), f"sec-{idx + 1}"),
                            title=str(sec["title"])[:180],
                            emoji=str(sec["emoji"])[:16] if sec.get("emoji") else None,
                            summary=str(sec["summary"])[:900] if sec.get("summary") else None,
                            blocks=sec_blocks,
                        )
                    )

    resp_type = infer_response_type(
        objective,
        deliverable_md,
        hint=structured_type_hint,
        has_charts_or_metrics=bool(structured_blocks or structured_visuals),
    )

    md_title, md_exec_summary, md_sections, md_flat_blocks = split_markdown_into_sections(
        deliverable_md, resp_type
    )

    # Combine structured sections with Markdown sections (avoiding duplication)
    final_sections = structured_sections if structured_sections else md_sections
    final_flat_blocks = [*structured_blocks]
    if not final_sections or (md_flat_blocks and not md_sections):
        final_flat_blocks.extend(md_flat_blocks)

    title = (
        structured_title
        or md_title
        or (objective.strip()[:120] + ("..." if len(objective.strip()) > 120 else ""))
        or "Workflow Execution Report"
    )
    exec_summary = structured_exec_summary or md_exec_summary or summary_text

    # Reconcile real tool sources vs URLs mentioned in text
    verified_sources_map = extract_verified_tool_sources(agent_outputs)
    unverified_urls: list[str] = []
    combined_text = "\n".join(
        [deliverable_md, exec_summary or "", *(s.title for s in final_sections)]
    )
    mentioned_urls: list[tuple[str, str]] = []
    for label, url in _MD_LINK_REGEX.findall(combined_text):
        mentioned_urls.append((label, url))
    for bare in _URL_REGEX.findall(combined_text):
        cleaned_bare = bare.rstrip(".,;:!?")
        if not any(u == cleaned_bare for _, u in mentioned_urls):
            mentioned_urls.append((cleaned_bare, cleaned_bare))

    for label, raw_url in mentioned_urls:
        safe = sanitize_safe_http_url(raw_url)
        if not safe:
            continue
        norm = safe.rstrip("/")
        if norm in verified_sources_map:
            continue
        # Also allow prefix match if page fetched root or exact match
        matched_key = next(
            (
                k
                for k in verified_sources_map
                if urlparse(k).netloc == urlparse(norm).netloc and norm in k
            ),
            None,
        )
        if matched_key is None:
            unverified_urls.append(safe)
            host = urlparse(safe).netloc.removeprefix("www.")
            verified_sources_map[norm] = SourceCitation(
                id=f"src_{len(verified_sources_map) + 1}",
                title=label[:240] if label and label != raw_url else (host or safe),
                url=safe,
                publisher=host or "Referenced Link",
                verified=False,
            )

    sources_list = list(verified_sources_map.values())
    if review_meta is not None:
        review_meta.unverified_citations = unverified_urls[:25]
        if any(s.verified for s in sources_list) and not unverified_urls:
            review_meta.verified_claims_note = (
                "All cited URLs match sources retrieved via tool calls during this run."
            )
        elif unverified_urls:
            review_meta.verified_claims_note = f"{len(unverified_urls)} cited URL(s) did not originate from verified retrieval tool calls."
        else:
            review_meta.verified_claims_note = "No external web retrieval sources were recorded; verify claims before external distribution."

    est_present = any(isinstance(v, ChartBlock) and v.is_estimated for v in structured_visuals)

    return RichResponse(
        schema_version="1.0",
        response_type=resp_type,
        title=title,
        subtitle=structured_subtitle or workflow_name,
        executive_summary=exec_summary,
        sections=final_sections,
        content_blocks=final_flat_blocks,
        key_findings=key_findings,
        recommendations=recommendations,
        sources=sources_list,
        visualizations=structured_visuals,
        review=review_meta,
        metadata=RichResponseMetadata(
            objective=objective,
            workflow_name=workflow_name,
            execution_id=execution_id,
            generated_at=generated_at,
            schema_repaired=repaired,
            fallback_mode=not bool(structured_raw),
            step_count=len(agent_outputs),
            estimated_data_present=est_present,
        ),
    )
