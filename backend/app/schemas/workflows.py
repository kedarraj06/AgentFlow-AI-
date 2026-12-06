"""Pydantic schemas for workflows, workflow steps, versions, and AI planning."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class WorkflowStepInput(BaseModel):
    step_key: str = Field(min_length=1, max_length=80, pattern="^[a-zA-Z0-9_-]+$")
    title: str = Field(min_length=2, max_length=160)
    node_type: str = Field(default="ai.agent", max_length=80)
    agent_id: UUID | None = None
    step_order: int = Field(default=0, ge=0)
    depends_on: list[str] = Field(default_factory=list)
    edge_metadata: list[dict[str, Any]] = Field(default_factory=list)
    config_json: dict[str, Any] = Field(default_factory=dict)
    instructions_override: str | None = Field(default=None, max_length=6000)
    requires_approval: bool = False
    error_policy: str = Field(default="fail", pattern="^(fail|continue|retry)$")
    timeout_seconds: int = Field(default=60, ge=1, le=300)
    position_x: float = 120.0
    position_y: float = 120.0


class WorkflowStepResponse(WorkflowStepInput):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    workflow_id: UUID
    agent_name: str | None = None
    agent_role: str | None = None
    created_at: datetime


class WorkflowCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    description: str = Field(default="", max_length=2000)
    mode: str = Field(
        default="hybrid",
        pattern="^(visual|ai_planned|hybrid|automation|ai_agents)$",
    )
    is_active: bool = True
    category: str = Field(default="general", max_length=64)
    tags: list[str] = Field(default_factory=list, max_length=20)
    steps: list[WorkflowStepInput] = Field(default_factory=list)


class WorkflowUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    description: str | None = Field(default=None, max_length=2000)
    mode: str | None = Field(
        default=None,
        pattern="^(visual|ai_planned|hybrid|automation|ai_agents)$",
    )
    is_active: bool | None = None
    category: str | None = Field(default=None, max_length=64)
    tags: list[str] | None = Field(default=None, max_length=20)
    is_archived: bool | None = None
    steps: list[WorkflowStepInput] | None = None


class WorkflowVersionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    workflow_id: UUID
    version_number: int
    nodes_json: list[dict[str, Any]]
    edges_json: list[dict[str, Any]]
    validation_hash: str
    is_published: bool
    created_at: datetime


class WorkflowResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID | None = None
    name: str
    description: str
    mode: str
    is_active: bool = True
    category: str = "general"
    tags: list[str] = Field(default_factory=list)
    current_version_id: UUID | None = None
    is_archived: bool
    is_demo: bool
    steps: list[WorkflowStepResponse] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class PlanPreviewRequest(BaseModel):
    objective: str = Field(min_length=10, max_length=4000)
    include_approval_step: bool = False


class PlanPreviewResponse(BaseModel):
    objective: str
    suggested_name: str
    steps: list[WorkflowStepInput]
    validation_passed: bool
    warnings: list[str] = Field(default_factory=list)
