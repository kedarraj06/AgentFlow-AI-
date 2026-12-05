"""AI Agent CRUD and starter template endpoints (Supabase-backed)."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from supabase import Client

from app.api.dependencies import get_bootstrapped_user, get_supabase_client
from app.core.security import AuthenticatedUser
from app.repositories import supabase_repo as repo
from app.schemas.agents import AgentCreate, AgentResponse, AgentUpdate
from app.schemas.common import PaginatedResponse
from app.services import workspace as ws
from app.services.seed import STARTER_AGENTS

router = APIRouter(prefix="/agents", tags=["agents"])


@router.get("", response_model=PaginatedResponse[AgentResponse])
async def list_agents(
    is_active: bool | None = Query(default=None),
    search: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> PaginatedResponse[AgentResponse]:
    rows, total = await repo.list_agents(
        client,
        user.id,
        is_active=is_active,
        search=search,
        limit=limit,
        offset=offset,
    )
    return PaginatedResponse(
        items=[ws.serialize_agent(a) for a in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/templates")
async def list_agent_templates(
    _user: AuthenticatedUser = Depends(get_bootstrapped_user),
) -> dict[str, list[dict[str, object]]]:
    return {"items": STARTER_AGENTS}


@router.post("", response_model=AgentResponse, status_code=status.HTTP_201_CREATED)
async def create_agent_endpoint(
    payload: AgentCreate,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> AgentResponse:
    return await ws.create_agent(client, user.id, payload)


@router.get("/{agent_id}", response_model=AgentResponse)
async def get_agent_endpoint(
    agent_id: UUID,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> AgentResponse:
    row = await repo.get_owned_agent(client, user.id, agent_id)
    return ws.serialize_agent(row)


@router.patch("/{agent_id}", response_model=AgentResponse)
async def update_agent_endpoint(
    agent_id: UUID,
    payload: AgentUpdate,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> AgentResponse:
    return await ws.update_agent(client, user.id, agent_id, payload)


@router.delete("/{agent_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_agent_endpoint(
    agent_id: UUID,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> None:
    await repo.delete_agent(client, user.id, agent_id)
