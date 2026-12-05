"""Pydantic schemas for AI agent management."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class AgentToolRef(BaseModel):
    tool_id: UUID
    key: str
    name: str
    risk_level: str
    requires_approval: bool
    requires_approval_override: bool | None = None


class AgentBase(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    role: str = Field(min_length=2, max_length=80)
    description: str = Field(default="", max_length=1000)
    system_instructions: str = Field(min_length=5, max_length=12000)
    provider: str = Field(default="gemini", pattern="^(gemini)$")
    model_name: str = Field(default="gemini-2.5-flash", min_length=2, max_length=100)
    model_params: dict[str, Any] = Field(
        default_factory=lambda: {"temperature": 0.3, "max_output_tokens": 2048}
    )
    timeout_seconds: int = Field(default=60, ge=5, le=300)
    max_retries: int = Field(default=2, ge=0, le=5)
    is_active: bool = True


class AgentCreate(AgentBase):
    tool_keys: list[str] = Field(default_factory=list)


class AgentUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    role: str | None = Field(default=None, min_length=2, max_length=80)
    description: str | None = Field(default=None, max_length=1000)
    system_instructions: str | None = Field(default=None, min_length=5, max_length=12000)
    model_name: str | None = Field(default=None, min_length=2, max_length=100)
    model_params: dict[str, Any] | None = None
    timeout_seconds: int | None = Field(default=None, ge=5, le=300)
    max_retries: int | None = Field(default=None, ge=0, le=5)
    is_active: bool | None = None
    tool_keys: list[str] | None = None


class AgentResponse(AgentBase):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID | None = None
    is_template: bool
    is_demo: bool
    tools: list[AgentToolRef] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime
