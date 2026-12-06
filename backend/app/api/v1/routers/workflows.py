"""Workflow CRUD, versioning, and AI-assisted planning endpoints (Supabase-backed)."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field
from supabase import Client

from app.api.dependencies import get_bootstrapped_user, get_supabase_client
from app.core.security import AuthenticatedUser
from app.core.supabase_client import sb_exec
from app.nodes.registry import get_node_registry
from app.orchestration.expressions import evaluate_expression, extract_referenced_variables
from app.repositories import supabase_repo as repo
from app.schemas.common import PaginatedResponse
from app.schemas.workflows import (
    PlanPreviewRequest,
    PlanPreviewResponse,
    WorkflowCreate,
    WorkflowResponse,
    WorkflowStepInput,
    WorkflowUpdate,
    WorkflowVersionResponse,
)
from app.services import workspace as ws
from app.services.node_tester import execute_single_node_preview
from app.services.planner import (
    generate_plan_preview,
    generate_universal_workflow,
    propose_workflow_nl_edit,
)

router = APIRouter(prefix="/workflows", tags=["workflows"])


class UniversalAIGenerateRequest(BaseModel):
    prompt: str = Field(..., min_length=5, max_length=4000)
    preferred_mode: str | None = Field(default=None)
    include_approval_step: bool = True


class UniversalAIEditRequest(BaseModel):
    prompt: str = Field(..., min_length=3, max_length=4000)


class TestNodeRequest(BaseModel):
    node_type: str
    title: str = "Test Node"
    config_json: dict[str, Any] = Field(default_factory=dict)
    sample_input: dict[str, Any] = Field(default_factory=dict)
    agent_id: UUID | None = None


class TestExpressionRequest(BaseModel):
    expression: str
    context: dict[str, Any] = Field(default_factory=dict)
    strict: bool = False


class WorkflowImportRequest(BaseModel):
    name: str | None = None
    description: str | None = None
    mode: str = "hybrid"
    category: str = "general"
    tags: list[str] = Field(default_factory=list)
    steps: list[dict[str, Any]] = Field(default_factory=list)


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


@router.get("/nodes")
async def list_universal_nodes(
    category: str | None = Query(default=None),
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
) -> dict[str, Any]:
    """Return all approved node specifications from UniversalNodeRegistry."""
    del user
    reg = get_node_registry()
    nodes = reg.list_all()
    if category:
        nodes = [n for n in nodes if n.category == category]
    return {"items": [n.to_dict() for n in nodes]}


@router.post("/test-node")
async def test_single_node_endpoint(
    payload: TestNodeRequest,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    """Dry-run a single workflow node with sample JSON input before running full workflow."""
    return await execute_single_node_preview(
        client=client,
        user_id=user.id,
        node_type=payload.node_type,
        title=payload.title,
        config_json=payload.config_json,
        sample_input=payload.sample_input,
        agent_id=payload.agent_id,
    )


@router.post("/test-expression")
async def test_expression_endpoint(
    payload: TestExpressionRequest,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
) -> dict[str, Any]:
    """Evaluate a safe `{{path | default}}` mapping expression against sample JSON."""
    del user
    evaluated = evaluate_expression(payload.expression, payload.context, strict=payload.strict)
    return {
        "expression": payload.expression,
        "variables": extract_referenced_variables(payload.expression),
        "result": evaluated,
    }


@router.post("/ai-generate")
async def ai_generate_universal_workflow_endpoint(
    payload: UniversalAIGenerateRequest,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    """Generate a validated 3-mode workflow directly from a natural-language prompt."""
    return await generate_universal_workflow(
        client,
        user_id=user.id,
        prompt=payload.prompt,
        preferred_mode=payload.preferred_mode,
        include_approval_step=payload.include_approval_step,
    )


@router.post("/import", response_model=WorkflowResponse, status_code=status.HTTP_201_CREATED)
async def import_workflow_json(
    payload: WorkflowImportRequest,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> WorkflowResponse:
    """Import an exported AgentFlow AI workflow JSON blueprint cleanly."""
    steps = [WorkflowStepInput.model_validate(s) for s in payload.steps]
    wf_create = WorkflowCreate(
        name=(payload.name or "Imported Workflow")[:160],
        description=payload.description,
        mode=payload.mode,
        category=payload.category,
        tags=payload.tags,
        steps=steps,
    )
    return await ws.create_workflow(client, user.id, wf_create)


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


@router.post("/{workflow_id}/ai-edit")
async def ai_edit_workflow_endpoint(
    workflow_id: UUID,
    payload: UniversalAIEditRequest,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    """Propose natural-language modifications to an existing workflow graph."""
    wf = await repo.get_owned_workflow(client, user.id, workflow_id)
    return await propose_workflow_nl_edit(
        client,
        user_id=user.id,
        prompt=payload.prompt,
        workflow_name=wf["name"],
        workflow_mode=wf["mode"],
        current_steps=list(wf.get("steps") or []),
    )


@router.post(
    "/{workflow_id}/duplicate", response_model=WorkflowResponse, status_code=status.HTTP_201_CREATED
)
async def duplicate_workflow_endpoint(
    workflow_id: UUID,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> WorkflowResponse:
    """Clone an owned workflow and all its steps."""
    wf = await repo.get_owned_workflow(client, user.id, workflow_id)
    steps = [
        WorkflowStepInput(
            step_key=s["step_key"],
            title=s["title"],
            node_type=s.get("node_type") or "ai.agent",
            agent_id=UUID(s["agent_id"]) if s.get("agent_id") else None,
            step_order=int(s.get("step_order") or idx),
            depends_on=list(s.get("depends_on") or []),
            config_json=dict(s.get("config_json") or {}),
            edge_metadata=list(s.get("edge_metadata") or [])
            if isinstance(s.get("edge_metadata"), list)
            else [],
            error_policy=str(s.get("error_policy") or "fail"),
            timeout_seconds=int(s.get("timeout_seconds") or 60),
            instructions_override=s.get("instructions_override"),
            requires_approval=bool(s.get("requires_approval")),
            position_x=float(s.get("position_x") or 0.0),
            position_y=float(s.get("position_y") or 0.0),
        )
        for idx, s in enumerate(wf.get("steps") or [])
    ]
    return await ws.create_workflow(
        client,
        user.id,
        WorkflowCreate(
            name=f"{wf['name']} (Copy)"[:160],
            description=wf.get("description"),
            mode=wf.get("mode") or "hybrid",
            is_active=True,
            category=wf.get("category") or "general",
            tags=list(wf.get("tags") or []),
            steps=steps,
        ),
    )


@router.get("/{workflow_id}/export")
async def export_workflow_json(
    workflow_id: UUID,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    """Export an owned workflow definition as portable JSON."""
    wf = await repo.get_owned_workflow(client, user.id, workflow_id)
    return {
        "schema_version": "1.0",
        "name": wf["name"],
        "description": wf.get("description"),
        "mode": wf.get("mode") or "hybrid",
        "category": wf.get("category") or "general",
        "tags": wf.get("tags") or [],
        "steps": [
            {
                "step_key": s["step_key"],
                "title": s["title"],
                "node_type": s.get("node_type") or "ai.agent",
                "step_order": s.get("step_order") or idx,
                "depends_on": s.get("depends_on") or [],
                "config_json": s.get("config_json") or {},
                "edge_metadata": s.get("edge_metadata") or {},
                "error_policy": s.get("error_policy") or "fail",
                "timeout_seconds": s.get("timeout_seconds") or 60,
                "instructions_override": s.get("instructions_override"),
                "requires_approval": bool(s.get("requires_approval")),
                "position_x": float(s.get("position_x") or 0.0),
                "position_y": float(s.get("position_y") or 0.0),
            }
            for idx, s in enumerate(wf.get("steps") or [])
        ],
    }
