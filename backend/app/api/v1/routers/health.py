"""Liveness and Supabase readiness endpoints."""

from __future__ import annotations

from fastapi import APIRouter, status
from fastapi.responses import JSONResponse

from app.core.config import get_settings
from app.core.supabase_client import check_supabase_readiness

router = APIRouter(tags=["health"])


@router.get("/health")
async def health_check() -> dict[str, str]:
    settings = get_settings()
    return {"status": "ok", "service": settings.app_name, "version": "0.1.0"}


@router.get("/ready")
async def readiness_check() -> JSONResponse:
    result = await check_supabase_readiness()
    code = (
        status.HTTP_200_OK
        if result.get("status") == "ready"
        else status.HTTP_503_SERVICE_UNAVAILABLE
    )
    return JSONResponse(status_code=code, content=result)
