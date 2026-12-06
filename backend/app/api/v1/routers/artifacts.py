"""Workflow generated report & document artifacts management endpoints."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from supabase import Client

from app.api.dependencies import get_bootstrapped_user, get_supabase_client
from app.core.exceptions import NotFoundError
from app.core.security import AuthenticatedUser
from app.core.supabase_client import sb_exec

router = APIRouter(prefix="/artifacts", tags=["artifacts"])


@router.get("")
async def list_artifacts(
    execution_id: UUID | None = Query(default=None),
    format: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    """List persisted export & report artifact records belonging to the user."""

    def _q():
        q = (
            client.table("workflow_artifacts")
            .select("*", count="exact")
            .eq("user_id", str(user.id))
        )
        if execution_id is not None:
            q = q.eq("execution_id", str(execution_id))
        if format:
            q = q.eq("format", format)
        return q.order("created_at", desc=True).range(offset, offset + limit - 1).execute()

    res = await sb_exec(_q)
    return {
        "items": res.data or [],
        "total": int(getattr(res, "count", None) or len(res.data or [])),
        "limit": limit,
        "offset": offset,
    }


@router.delete("/{artifact_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_artifact(
    artifact_id: UUID,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> None:
    """Delete an owned artifact record."""
    res = await sb_exec(
        lambda: (
            client.table("workflow_artifacts")
            .select("id")
            .eq("id", str(artifact_id))
            .eq("user_id", str(user.id))
            .limit(1)
            .execute()
        )
    )
    if not res.data:
        raise NotFoundError(f"Artifact '{artifact_id}' not found.")
    await sb_exec(
        lambda: (
            client.table("workflow_artifacts")
            .delete()
            .eq("id", str(artifact_id))
            .eq("user_id", str(user.id))
            .execute()
        )
    )
