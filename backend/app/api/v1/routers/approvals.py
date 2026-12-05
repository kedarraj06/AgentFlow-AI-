"""Human-in-the-Loop (HITL) approval endpoints (Supabase-backed)."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Query
from supabase import Client

from app.api.dependencies import get_bootstrapped_user, get_supabase_client
from app.core.security import AuthenticatedUser
from app.repositories import supabase_repo as repo
from app.schemas.approvals import ApprovalDecisionRequest, ApprovalRequestResponse
from app.schemas.common import PaginatedResponse
from app.services import workspace as ws

router = APIRouter(prefix="/approvals", tags=["approvals"])


@router.get("", response_model=PaginatedResponse[ApprovalRequestResponse])
async def list_approvals(
    status_filter: str | None = Query(default=None, alias="status"),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> PaginatedResponse[ApprovalRequestResponse]:
    rows, total = await repo.list_approvals(
        client, user.id, status_filter=status_filter, limit=limit, offset=offset
    )
    return PaginatedResponse(
        items=[ApprovalRequestResponse.model_validate(r) for r in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{approval_id}", response_model=ApprovalRequestResponse)
async def get_approval_detail(
    approval_id: UUID,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> ApprovalRequestResponse:
    row = await repo.get_owned_approval(client, user.id, approval_id)
    return ApprovalRequestResponse.model_validate(row)


@router.post("/{approval_id}/decision", response_model=ApprovalRequestResponse)
async def decide_approval_endpoint(
    approval_id: UUID,
    payload: ApprovalDecisionRequest,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> ApprovalRequestResponse:
    row = await ws.decide_approval(client, user.id, approval_id, payload)
    return ApprovalRequestResponse.model_validate(row)
