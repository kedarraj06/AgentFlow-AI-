"""Controlled tool registry inspection endpoints (Supabase-backed)."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from supabase import Client

from app.api.dependencies import get_bootstrapped_user, get_supabase_client
from app.core.security import AuthenticatedUser
from app.repositories import supabase_repo as repo
from app.schemas.common import ToolResponse

router = APIRouter(prefix="/tools", tags=["tools"])


@router.get("", response_model=list[ToolResponse])
async def list_tools(
    _user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> list[ToolResponse]:
    rows = await repo.list_active_tools(client)
    return [ToolResponse.model_validate(r) for r in rows]
