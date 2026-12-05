"""Workflow CRUD, versioning, and AI-assisted planning endpoints (Supabase-backed)."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from supabase import Client

from app.api.dependencies import get_bootstrapped_user, get_supabase_client
from app.core.security import AuthenticatedUser
from app.core.supabase_client import sb_exec
from app.repositories import supabase_repo as repo
from app.schemas.common import PaginatedResponse
from app.schemas.workflows import (
    PlanPreviewRequest,
    PlanPreviewResponse,
    WorkflowCreate,
    WorkflowResponse,
    WorkflowUpdate,
    WorkflowVersionResponse,
)
from app.services import workspace as ws
from app.services.planner import generate_plan_preview

router = APIRouter(prefix="/workflows", tags=["workflows"])


@router.get("", response_model=PaginatedResponse[WorkflowResponse])
async def list_workflows(
    search: str | None = Query(default=None, max_length=120),
    include_archived: bool = Query(default=False),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> PaginatedResponse[WorkflowResponse]:
    rows, total = await repo.list_workflows(
        client,
        user.id,
        include_archived=include_archived,
        search=search,
        limit=limit,
        offset=offset,
    )
    return PaginatedResponse(
        items=[ws.serialize_workflow(w) for w in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.post("/plan-preview", response_model=PlanPreviewResponse)
async def plan_preview_endpoint(
    payload: PlanPreviewRequest,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> PlanPreviewResponse:
    return await generate_plan_preview(
        client,
        user_id=user.id,
        objective=payload.objective,
        include_approval_step=payload.include_approval_step,
    )


@router.post("", response_model=WorkflowResponse, status_code=status.HTTP_201_CREATED)
async def create_workflow_endpoint(
    payload: WorkflowCreate,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> WorkflowResponse:
    return await ws.create_workflow(client, user.id, payload)


@router.get("/{workflow_id}", response_model=WorkflowResponse)
async def get_workflow_endpoint(
    workflow_id: UUID,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> WorkflowResponse:
    wf = await repo.get_owned_workflow(client, user.id, workflow_id)
    return ws.serialize_workflow(wf)


@router.patch("/{workflow_id}", response_model=WorkflowResponse)
async def update_workflow_endpoint(
    workflow_id: UUID,
    payload: WorkflowUpdate,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> WorkflowResponse:
    return await ws.update_workflow(client, user.id, workflow_id, payload)


@router.delete("/{workflow_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_workflow_endpoint(
    workflow_id: UUID,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> None:
    await repo.get_owned_workflow(client, user.id, workflow_id)
    await sb_exec(
        lambda: (
            client.table("workflows")
            .update({"is_archived": True})
            .eq("id", str(workflow_id))
            .eq("user_id", str(user.id))
            .execute()
        )
    )


@router.get("/{workflow_id}/versions", response_model=list[WorkflowVersionResponse])
async def list_workflow_versions(
    workflow_id: UUID,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> list[WorkflowVersionResponse]:
    rows = await repo.list_workflow_versions(client, user.id, workflow_id)
    return [WorkflowVersionResponse.model_validate(r) for r in rows]
