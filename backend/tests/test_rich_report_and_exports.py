"""Tests for canonical RichResponse formatting, citation grounding, PDF/DOCX exports, and export API security."""

from __future__ import annotations

import io
import json
import uuid
from unittest.mock import AsyncMock, patch

import pytest
from docx import Document as DocxDocument
from fastapi.testclient import TestClient

from app.api.dependencies import get_bootstrapped_user, get_supabase_client
from app.core.exceptions import NotFoundError
from app.core.security import AuthenticatedUser
from app.main import app
from app.services.exporter import generate_docx_bytes, generate_markdown_bytes, generate_pdf_bytes
from app.services.report_formatter import build_canonical_rich_report


def test_historical_reviewer_separation_and_citation_grounding() -> None:
    """Historical runs where Reviewer wrote an audit note must preserve Writer's full deliverable."""
    agent_outputs = [
        {
            "step_key": "research",
            "agent_name_snapshot": "Research Agent",
            "agent_role_snapshot": "researcher",
            "title": "Gather Evidence",
            "status": "completed",
            "completed_at": "2026-12-06T10:00:00Z",
            "tool_calls_json": [
                {
                    "tool_key": "web_search",
                    "output": {
                        "results": [
                            {
                                "title": "NVIDIA Financial Overview",
                                "url": "https://example.com/nvidia",
                                "snippet": "GPU data center growth.",
                            }
                        ]
                    },
                }
            ],
            "output_payload": {
                "summary": "Collected company market evidence.",
                "deliverable": "Research notes with https://example.com/nvidia",
            },
        },
        {
            "step_key": "write",
            "agent_name_snapshot": "Writer Agent",
            "agent_role_snapshot": "writer",
            "title": "Draft Report",
            "status": "completed",
            "output_payload": {
                "summary": "Comprehensive analysis of the top 5 global market-cap companies.",
                "key_findings": [
                    "NVIDIA leads AI accelerator growth.",
                    "Microsoft anchors cloud + AI.",
                ],
                "deliverable": (
                    "# Comprehensive Share Market Report\n\n"
                    "## 1. Company Profiles\n\n"
                    "- **NVIDIA (NVDA)**: Accelerated computing.\n"
                    "See [NVIDIA Overview](https://example.com/nvidia) and [Unverified Blog](https://unverified.example.org/post).\n\n"
                    "## 2. Valuation Comparison\n\n"
                    "| Company | Ticker | Primary Moat |\n"
                    "| :--- | :--- | :--- |\n"
                    "| NVIDIA | NVDA | CUDA ecosystem |\n"
                    "| Microsoft | MSFT | Enterprise cloud |\n"
                ),
            },
        },
        {
            "step_key": "review",
            "agent_name_snapshot": "Reviewer Agent",
            "agent_role_snapshot": "reviewer",
            "title": "Final Quality Review",
            "status": "completed",
            "output_payload": {
                "summary": "Completed the final quality review confirming strong structure.",
                "key_findings": ["Well structured comparison table."],
                "gaps_identified": ["Add Q4 guidance figures."],
                "quality_score": 0.92,
                "deliverable": "Reviewed and approved.",
            },
        },
    ]

    legacy_final_output = {
        "summary": "Completed the final quality review confirming strong structure.",
        "deliverable": "Reviewed and approved.",
    }

    report = build_canonical_rich_report(
        objective="Research the top 5 share market companies and get me a report",
        final_output=legacy_final_output,
        agent_outputs=agent_outputs,
        workflow_name="Enterprise Research Pipeline",
    )

    assert report.title == "Comprehensive Share Market Report"
    assert "Completed the final quality review" not in (report.executive_summary or "")
    assert "top 5 global market-cap companies" in (report.executive_summary or "")
    assert len(report.sections) >= 2
    assert report.review is not None
    assert report.review.quality_score == pytest.approx(0.92)
    assert "Add Q4 guidance figures." in report.review.gaps_identified

    verified_urls = {s.url for s in report.sources if s.verified}
    unverified_urls = {s.url for s in report.sources if not s.verified}
    assert "https://example.com/nvidia" in verified_urls
    assert "https://unverified.example.org/post" in unverified_urls
    assert "https://unverified.example.org/post" in report.review.unverified_citations


def test_structured_report_repairs_bad_blocks_and_sanitizes_urls() -> None:
    payload = {
        "summary": "Quarterly KPI comparison.",
        "structured_blocks_json": json.dumps(
            {
                "title": "Q4 KPI Snapshot",
                "response_type": "data_analysis",
                "metrics": [
                    {"label": "Revenue", "value": "$12.4M", "delta": "+18%", "trend": "up"}
                ],
                "charts": [
                    {
                        "title": "Quarterly Revenue",
                        "chart_type": "bar",
                        "x_key": "quarter",
                        "unit": "USD M",
                        "series": [{"key": "rev", "label": "Revenue"}],
                        "data": [
                            {"quarter": "Q1", "rev": 8.2},
                            {"quarter": "Q2", "rev": 10.1},
                            {"quarter": "Q3", "rev": 12.4},
                        ],
                    },
                    {
                        "title": "Empty Broken Chart",
                        "chart_type": "bar",
                        "data": [{"quarter": "Q1", "rev": "NaN"}],
                    },
                ],
                "content_blocks": [
                    {"type": "image", "url": "javascript:alert(1)", "alt": "XSS"},
                    {
                        "type": "callout",
                        "variant": "info",
                        "title": "Note",
                        "body": "Verified figures.",
                    },
                ],
                "diagrams": [
                    {
                        "title": "Data Pipeline",
                        "diagram_type": "flowchart",
                        "nodes": [{"id": "a", "label": "Ingest"}, {"id": "b", "label": "Analyze"}],
                        "edges": [{"source": "a", "target": "b", "label": "clean"}],
                    }
                ],
            }
        ),
        "deliverable": "## Summary\n\nRevenue expanded cleanly across Q1-Q3.",
    }
    report = build_canonical_rich_report(
        objective="Analyze Q1-Q3 revenue KPIs",
        final_output={"summary": payload["summary"], "deliverable": payload["deliverable"]},
        agent_outputs=[
            {
                "step_key": "analyze",
                "status": "completed",
                "agent_role_snapshot": "analyst",
                "output_payload": payload,
            }
        ],
    )
    assert report.response_type == "data_analysis"
    assert report.metadata.schema_repaired is True
    assert (
        len(report.visualizations) == 2
    )  # 1 valid ChartBlock + 1 DiagramBlock (broken chart dropped)
    # Malicious image block was rejected safely without breaking the rest
    assert not any(getattr(b, "type", "") == "image" for b in report.content_blocks)
    assert any(getattr(b, "type", "") == "metric_grid" for b in report.content_blocks)


def test_simple_question_stays_concise() -> None:
    report = build_canonical_rich_report(
        objective="What is the capital of France?",
        final_output={"summary": "Paris.", "deliverable": "The capital of France is Paris."},
        agent_outputs=[],
    )
    assert report.response_type == "simple"
    assert len(report.sections) == 0


@pytest.mark.asyncio
async def test_pdf_and_docx_export_multipage_with_charts_and_diagrams() -> None:
    long_md = "\n\n".join(
        [
            "# Enterprise Platform Benchmark Report",
            "## Executive Summary\n\nMulti-page verified report evaluating orchestration tools.",
            "## 1. Benchmark Table\n\n| Platform | Throughput | Latency (ms) |\n| :--- | :--- | :--- |\n| AgentFlow | 1200 | 140 |\n| Baseline | 450 | 320 |",
            *[
                f"## Section {i}\n\nDetailed findings paragraph number {i} covering **scalability**, *reliability*, and `checkpointer` design.\n\n- Point A for section {i}\n- Point B for section {i}"
                for i in range(2, 12)
            ],
        ]
    )
    structured = json.dumps(
        {
            "charts": [
                {
                    "title": "Latency Comparison",
                    "chart_type": "bar",
                    "x_key": "system",
                    "unit": "ms",
                    "series": [{"key": "ms", "label": "Latency"}],
                    "data": [{"system": "AgentFlow", "ms": 140}, {"system": "Baseline", "ms": 320}],
                }
            ],
            "diagrams": [
                {
                    "title": "Execution DAG",
                    "diagram_type": "flowchart",
                    "nodes": [
                        {"id": "n1", "label": "Plan"},
                        {"id": "n2", "label": "Execute"},
                        {"id": "n3", "label": "Review"},
                    ],
                    "edges": [{"source": "n1", "target": "n2"}, {"source": "n2", "target": "n3"}],
                }
            ],
            "recommendations": [
                "Adopt schema-validated outputs.",
                "Require HITL on outbound webhooks.",
            ],
        }
    )
    report = build_canonical_rich_report(
        objective="Benchmark orchestration platforms",
        final_output={"summary": "Benchmark completed.", "deliverable": long_md},
        agent_outputs=[
            {
                "step_key": "write",
                "status": "completed",
                "agent_role_snapshot": "writer",
                "output_payload": {
                    "summary": "Benchmark completed.",
                    "deliverable": long_md,
                    "structured_blocks_json": structured,
                },
            }
        ],
    )

    pdf_bytes = await generate_pdf_bytes(report)
    assert pdf_bytes.startswith(b"%PDF-")
    assert len(pdf_bytes) > 5000

    docx_bytes = await generate_docx_bytes(report)
    assert docx_bytes.startswith(b"PK")
    parsed_doc = DocxDocument(io.BytesIO(docx_bytes))
    full_text = "\n".join(p.text for p in parsed_doc.paragraphs)
    assert "Enterprise Platform Benchmark Report" in full_text
    assert "Adopt schema-validated outputs." in full_text
    assert len(parsed_doc.tables) >= 2

    md_bytes = generate_markdown_bytes(report)
    assert b"# Enterprise Platform Benchmark Report" in md_bytes


def test_export_endpoint_auth_ownership_and_formats() -> None:
    exec_id = uuid.uuid4()
    owner_id = uuid.uuid4()

    # 1. Unauthenticated request must return 401
    client = TestClient(app)
    unauth = client.get(f"/api/v1/executions/{exec_id}/export?format=pdf")
    assert unauth.status_code == 401

    # Override auth + Supabase client cleanly for isolated API tests
    app.dependency_overrides[get_bootstrapped_user] = lambda: AuthenticatedUser(
        id=owner_id, email="owner@test.dev"
    )
    app.dependency_overrides[get_supabase_client] = lambda: object()
    try:
        # 2. Invalid format -> 422
        bad_fmt = client.get(f"/api/v1/executions/{exec_id}/export?format=exe")
        assert bad_fmt.status_code == 422

        # 3. Non-owned execution -> 404
        with patch(
            "app.repositories.supabase_repo.get_owned_execution",
            new=AsyncMock(side_effect=NotFoundError("Execution not found.")),
        ):
            not_owned = client.get(f"/api/v1/executions/{exec_id}/export?format=pdf")
            assert not_owned.status_code == 404

        # 4. Incomplete execution -> 409 Conflict
        incomplete_exec = {
            "id": str(exec_id),
            "user_id": str(owner_id),
            "workflow_id": None,
            "objective": "Pending job",
            "status": "queued",
            "final_output": None,
        }
        with (
            patch(
                "app.repositories.supabase_repo.get_owned_execution",
                new=AsyncMock(return_value=incomplete_exec),
            ),
            patch(
                "app.repositories.supabase_repo.list_agent_outputs", new=AsyncMock(return_value=[])
            ),
        ):
            conflict = client.get(f"/api/v1/executions/{exec_id}/export?format=pdf")
            assert conflict.status_code == 409

        # 5. Completed execution -> PDF & DOCX download cleanly without invoking LLM
        completed_exec = {
            "id": str(exec_id),
            "user_id": str(owner_id),
            "workflow_id": None,
            "objective": "Summarize quarterly results",
            "status": "completed",
            "completed_at": "2026-12-06T12:00:00Z",
            "final_output": {
                "summary": "Quarterly results grew steadily.",
                "deliverable": "# Q4 Brief\n\n## Highlights\n\n- Strong customer retention.",
            },
        }
        with (
            patch(
                "app.repositories.supabase_repo.get_owned_execution",
                new=AsyncMock(return_value=completed_exec),
            ),
            patch(
                "app.repositories.supabase_repo.list_agent_outputs", new=AsyncMock(return_value=[])
            ),
        ):
            pdf_resp = client.get(f"/api/v1/executions/{exec_id}/export?format=pdf")
            assert pdf_resp.status_code == 200
            assert pdf_resp.headers["content-type"] == "application/pdf"
            assert "attachment; filename=" in pdf_resp.headers["content-disposition"]
            assert pdf_resp.content.startswith(b"%PDF-")

            docx_resp = client.get(f"/api/v1/executions/{exec_id}/export?format=docx")
            assert docx_resp.status_code == 200
            assert (
                docx_resp.headers["content-type"]
                == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            )
            assert docx_resp.content.startswith(b"PK")
    finally:
        app.dependency_overrides.clear()
