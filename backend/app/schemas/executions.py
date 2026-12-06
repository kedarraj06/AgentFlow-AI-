"""Pydantic schemas for workflow executions, agent outputs, and logs."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.rich_response import RichResponse


class ExecutionCreate(BaseModel):
    workflow_id: UUID | None = None
    objective: str = Field(min_length=5, max_length=5000)
    initial_input: dict[str, Any] = Field(default_factory=dict)
    token_budget: int | None = Field(default=None, ge=1000, le=5000000)
    require_final_approval: bool = False
    idempotency_key: str | None = Field(default=None, max_length=128)


class AgentOutputResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    execution_id: UUID
    step_key: str
    agent_id: UUID | None = None
    agent_name_snapshot: str
    agent_role_snapshot: str
    title: str
    status: str
    attempt_count: int
    depends_on: list[str] = Field(default_factory=list)
    input_payload: dict[str, Any] | None = None
    output_payload: dict[str, Any] | None = None
    tool_calls_json: list[dict[str, Any]] = Field(default_factory=list)
    error_message: str | None = None
    started_at: datetime | None = None
    completed_at: datetime | None = None
    duration_ms: int | None = None
    created_at: datetime


class ExecutionLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    execution_id: UUID
    sequence_no: int
    level: str
    event_type: str
    actor_type: str
    actor_id: str | None = None
    message: str
    payload: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime


class ExecutionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID | None = None
    workflow_id: UUID | None = None
    workflow_version_id: UUID | None = None
    objective: str
    status: str
    token_budget: int
    total_input_tokens: int
    total_output_tokens: int
    total_estimated_cost_usd: Decimal
    step_count: int
    tool_call_count: int
    final_output: dict[str, Any] | None = None
    error_code: str | None = None
    error_message: str | None = None
    cancel_requested: bool
    started_at: datetime | None = None
    completed_at: datetime | None = None
    is_demo: bool
    created_at: datetime
    updated_at: datetime


class ExecutionDetailResponse(ExecutionResponse):
    workflow_name: str | None = None
    rich_report: RichResponse | None = None
    agent_outputs: list[AgentOutputResponse] = Field(default_factory=list)
    logs: list[ExecutionLogResponse] = Field(default_factory=list)
