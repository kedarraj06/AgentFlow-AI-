"""Pydantic schemas for dashboard overview and token/cost analytics."""

from __future__ import annotations

from decimal import Decimal

from pydantic import BaseModel


class AnalyticsOverviewResponse(BaseModel):
    total_workflows: int
    total_agents: int
    active_agents: int
    total_executions: int
    active_executions: int
    completed_executions: int
    failed_executions: int
    waiting_approvals: int
    success_rate: float
    avg_duration_ms: float
    total_input_tokens: int
    total_output_tokens: int
    total_estimated_cost_usd: Decimal


class DailyUsagePoint(BaseModel):
    date: str
    executions: int
    input_tokens: int
    output_tokens: int
    estimated_cost_usd: Decimal


class ModelUsageBreakdown(BaseModel):
    provider: str
    model_name: str
    calls: int
    input_tokens: int
    output_tokens: int
    estimated_cost_usd: Decimal


class AnalyticsUsageResponse(BaseModel):
    days: int
    daily: list[DailyUsagePoint]
    by_model: list[ModelUsageBreakdown]
