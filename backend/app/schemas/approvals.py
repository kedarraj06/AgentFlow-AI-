"""Pydantic schemas for human-in-the-loop approval requests."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class ApprovalRequestResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    execution_id: UUID
    agent_output_id: UUID | None = None
    checkpoint_id: str
    action_type: str
    action_summary: str
    proposed_payload: dict[str, Any]
    consequences_summary: str
    status: str
    decision_note: str | None = None
    decided_by: UUID | None = None
    decided_at: datetime | None = None
    expires_at: datetime | None = None
    created_at: datetime


class ApprovalDecisionRequest(BaseModel):
    decision: str = Field(pattern="^(approve|reject)$")
    note: str | None = Field(default=None, max_length=1000)
    edited_payload: dict[str, Any] | None = None
