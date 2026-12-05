"""Shared pagination, profile, and tool schemas."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class PaginatedResponse[T](BaseModel):
    """Standard paginated collection envelope."""

    items: list[T]
    total: int
    limit: int
    offset: int


class ProfileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: str
    display_name: str | None = None
    default_model: str
    default_token_budget: int
    monthly_cost_limit_usd: Decimal | None = None
    preferences: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime
    updated_at: datetime


class ProfileUpdate(BaseModel):
    display_name: str | None = Field(default=None, max_length=120)
    default_model: str | None = Field(default=None, min_length=2, max_length=100)
    default_token_budget: int | None = Field(default=None, ge=1000, le=5000000)
    monthly_cost_limit_usd: Decimal | None = Field(default=None, ge=Decimal("0"))
    preferences: dict[str, Any] | None = None


class ToolResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    key: str
    name: str
    description: str
    category: str
    input_schema: dict[str, Any]
    output_schema: dict[str, Any]
    risk_level: str
    requires_approval: bool
    is_active: bool
