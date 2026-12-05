"""Real-data dashboard overview and token/cost analytics endpoints (Supabase-backed)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from supabase import Client

from app.api.dependencies import get_bootstrapped_user, get_supabase_client
from app.core.security import AuthenticatedUser
from app.schemas.analytics import AnalyticsOverviewResponse, AnalyticsUsageResponse
from app.services import workspace as ws

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.get("/overview", response_model=AnalyticsOverviewResponse)
async def analytics_overview(
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> AnalyticsOverviewResponse:
    return await ws.get_analytics_overview(client, user.id)


@router.get("/usage", response_model=AnalyticsUsageResponse)
async def analytics_usage(
    days: int = Query(default=30, ge=1, le=90),
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> AnalyticsUsageResponse:
    return await ws.get_analytics_usage(client, user.id, days=days)
