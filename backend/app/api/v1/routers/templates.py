"""Verified Workflow Templates library API endpoints."""

from __future__ import annotations

import secrets
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field
from supabase import Client

from app.api.dependencies import get_bootstrapped_user, get_supabase_client
from app.core.exceptions import NotFoundError
from app.core.security import AuthenticatedUser
from app.core.supabase_client import sb_exec
from app.repositories import supabase_repo as repo
from app.schemas.workflows import WorkflowCreate, WorkflowResponse, WorkflowStepInput
from app.services import workspace as ws
from app.services.planner import resolve_planned_agent
from app.services.templates import get_template_by_slug, list_templates

router = APIRouter(prefix="/templates", tags=["templates"])


class UseTemplateRequest(BaseModel):
    name: str | None = Field(default=None, max_length=160)
    create_default_trigger: bool = True


@router.get("")
async def get_templates(
    category: str | None = Query(default=None),
    mode: str | None = Query(default=None),
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
) -> dict[str, Any]:
    """List verified workflow templates with availability badges."""
    del user
    return {"items": list_templates(category=category, mode=mode)}


@router.get("/{slug}")
async def get_template_detail(
    slug: str,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
) -> dict[str, Any]:
    """Inspect a single verified template including steps and required integrations."""
    del user
    tmpl = get_template_by_slug(slug)
    if not tmpl:
        raise NotFoundError(f"Template '{slug}' not found.")
    return tmpl


@router.post("/{slug}/use", response_model=WorkflowResponse, status_code=status.HTTP_201_CREATED)
async def instantiate_template(
    slug: str,
    payload: UseTemplateRequest | None = None,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> WorkflowResponse:
    """Create a real user workflow (and default trigger if requested) from a template."""
    opts = payload or UseTemplateRequest()
    tmpl = get_template_by_slug(slug)
    if not tmpl:
        raise NotFoundError(f"Template '{slug}' not found.")

    agents, _ = await repo.list_agents(client, user.id, is_active=True, limit=100, offset=0)
    steps: list[WorkflowStepInput] = []
    for idx, st in enumerate(tmpl["steps"]):
        nt = st.get("node_type", "ai.agent")
        agent_id: UUID | None = None
        if nt.startswith("ai.") and agents:
            matched, _ = resolve_planned_agent(st.get("agent_role") or "assistant", agents)
            agent_id = UUID(matched["id"])

        steps.append(
            WorkflowStepInput(
                step_key=st["step_key"],
                title=st["title"],
                node_type=nt,
                agent_id=agent_id,
                step_order=idx,
                depends_on=list(st.get("depends_on") or []),
                config_json=dict(st.get("config_json") or {}),
                edge_metadata=list(st.get("edge_metadata") or [])
                if isinstance(st.get("edge_metadata"), list)
                else [],
                requires_approval=bool(st.get("requires_approval", False)),
                position_x=float(st.get("position_x", 80.0 + idx * 260.0)),
                position_y=float(st.get("position_y", 120.0)),
            )
        )

    wf_create = WorkflowCreate(
        name=(opts.name or tmpl["name"])[:160],
        description=tmpl["description"],
        mode=tmpl["mode"],
        is_active=True,
        category=tmpl["category"],
        tags=list(tmpl.get("tags") or []),
        steps=steps,
    )
    created = await ws.create_workflow(client, user.id, wf_create)

    rec_trig = tmpl.get("recommended_trigger")
    if opts.create_default_trigger and rec_trig:
        trig_type = rec_trig.get("trigger_type", "manual")
        if trig_type in ("webhook", "google_form", "schedule"):
            await sb_exec(
                lambda: (
                    client.table("workflow_triggers")
                    .insert(
                        {
                            "user_id": str(user.id),
                            "workflow_id": str(created.id),
                            "trigger_type": "google_form"
                            if (rec_trig.get("config") or {}).get("source") == "google_form"
                            else trig_type,
                            "name": f"{created.name} Trigger",
                            "is_active": True,
                            "webhook_token": secrets.token_hex(24),
                            "cron_expression": rec_trig.get("cron_expression"),
                            "config_json": rec_trig.get("config") or {},
                        }
                    )
                    .execute()
                )
            )
    return created
