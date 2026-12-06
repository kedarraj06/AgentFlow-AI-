"""Business Leads CRM & Analytics endpoints (strictly derived from persisted DB rows)."""

from __future__ import annotations

import csv
import io
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from supabase import Client

from app.api.dependencies import get_bootstrapped_user, get_supabase_client
from app.core.exceptions import NotFoundError
from app.core.security import AuthenticatedUser
from app.core.supabase_client import sb_exec
from app.schemas.rich_response import RichResponse, TableBlock
from app.services.exporter import generate_xlsx_bytes

router = APIRouter(prefix="/leads", tags=["leads"])


class LeadUpdateRequest(BaseModel):
    lead_status: str = Field(
        ...,
        pattern="^(new|pending_approval|contacted|qualified|converted|archived)$",
    )


@router.get("")
async def list_leads(
    category: str | None = Query(default=None),
    lead_status: str | None = Query(default=None),
    search: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    """List persisted business leads for the authenticated workspace owner."""

    def _q():
        q = client.table("business_leads").select("*", count="exact").eq("user_id", str(user.id))
        if category:
            q = q.eq("lead_category", category)
        if lead_status:
            q = q.eq("lead_status", lead_status)
        if search:
            term = search.strip().replace(",", "")
            q = q.or_(
                f"customer_name.ilike.%{term}%,company_name.ilike.%{term}%,email.ilike.%{term}%,product_requirement.ilike.%{term}%"
            )
        return q.order("created_at", desc=True).range(offset, offset + limit - 1).execute()

    res = await sb_exec(_q)
    return {
        "items": res.data or [],
        "total": int(getattr(res, "count", None) or len(res.data or [])),
        "limit": limit,
        "offset": offset,
    }


@router.get("/stats")
async def get_lead_stats(
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    """Compute real lead KPI summary & category/budget breakdowns solely from business_leads."""
    res = await sb_exec(
        lambda: (
            client.table("business_leads")
            .select("lead_category,lead_status,lead_score,budget,email_sent")
            .eq("user_id", str(user.id))
            .execute()
        )
    )
    rows = res.data or []
    total = len(rows)
    by_category = {"Hot": 0, "Warm": 0, "Cold": 0}
    by_status: dict[str, int] = {}
    scores: list[int] = []
    emailed = 0
    total_budget = 0.0

    for r in rows:
        cat = str(r.get("lead_category") or "Cold")
        by_category[cat] = by_category.get(cat, 0) + 1
        st = str(r.get("lead_status") or "new")
        by_status[st] = by_status.get(st, 0) + 1
        scores.append(int(r.get("lead_score") or 0))
        if r.get("email_sent"):
            emailed += 1
        if r.get("budget") is not None:
            total_budget += float(r["budget"])

    avg_score = round(sum(scores) / total, 1) if total else 0.0
    return {
        "total_leads": total,
        "hot_leads": by_category.get("Hot", 0),
        "warm_leads": by_category.get("Warm", 0),
        "cold_leads": by_category.get("Cold", 0),
        "contacted_leads": emailed,
        "avg_score": avg_score,
        "pipeline_budget_usd": round(total_budget, 2),
        "by_category": [{"category": k, "count": v} for k, v in by_category.items()],
        "by_status": [{"status": k, "count": v} for k, v in by_status.items()],
    }


@router.patch("/{lead_id}")
async def update_lead_status(
    lead_id: UUID,
    payload: LeadUpdateRequest,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    """Update status on an owned lead record."""
    res = await sb_exec(
        lambda: (
            client.table("business_leads")
            .select("id")
            .eq("id", str(lead_id))
            .eq("user_id", str(user.id))
            .limit(1)
            .execute()
        )
    )
    if not res.data:
        raise NotFoundError(f"Lead '{lead_id}' not found.")
    upd = await sb_exec(
        lambda: (
            client.table("business_leads")
            .update(
                {"lead_status": payload.lead_status, "updated_at": datetime.now(UTC).isoformat()}
            )
            .eq("id", str(lead_id))
            .eq("user_id", str(user.id))
            .execute()
        )
    )
    return upd.data[0]


@router.get("/export")
async def export_leads(
    format: str = Query(default="csv", pattern="^(csv|xlsx)$"),
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> Response:
    """Export all user leads to CSV or XLSX."""
    res = await sb_exec(
        lambda: (
            client.table("business_leads")
            .select("*")
            .eq("user_id", str(user.id))
            .order("created_at", desc=True)
            .execute()
        )
    )
    rows = res.data or []
    headers = [
        "Customer",
        "Company",
        "Email",
        "Phone",
        "Score",
        "Category",
        "Status",
        "Budget",
        "Requirement",
        "Created At",
    ]
    table_rows = [
        [
            str(r.get("customer_name") or ""),
            str(r.get("company_name") or ""),
            str(r.get("email") or ""),
            str(r.get("phone") or ""),
            str(r.get("lead_score") or 0),
            str(r.get("lead_category") or "Cold"),
            str(r.get("lead_status") or "new"),
            str(r.get("budget") or ""),
            str(r.get("product_requirement") or ""),
            str(r.get("created_at") or ""),
        ]
        for r in rows
    ]

    if format == "xlsx":
        report = RichResponse(
            title="Business Leads Export",
            executive_summary=f"Exported {len(rows)} qualified business leads.",
            content_blocks=[
                TableBlock(
                    title="Business Leads",
                    headers=headers,
                    rows=[[str(cell) for cell in row] for row in table_rows],
                )
            ],
        )
        content = generate_xlsx_bytes(report)
        return Response(
            content=content,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": 'attachment; filename="agentflow-leads.xlsx"'},
        )

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(headers)
    writer.writerows(table_rows)
    return Response(
        content=buf.getvalue().encode("utf-8-sig"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="agentflow-leads.csv"'},
    )
