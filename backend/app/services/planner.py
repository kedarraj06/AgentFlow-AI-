"""AI-assisted workflow planner with deterministic DAG validation (Supabase-backed)."""

from __future__ import annotations

from uuid import UUID

from pydantic import BaseModel, Field
from supabase import Client

from app.core.config import get_settings
from app.core.exceptions import ValidationError
from app.orchestration.validator import validate_workflow_dag
from app.providers.base import BaseLLMProvider, LLMRequest
from app.providers.gemini import GeminiProvider
from app.repositories import supabase_repo as repo
from app.schemas.workflows import PlanPreviewResponse, WorkflowStepInput


class _PlannedStepSchema(BaseModel):
    step_key: str
    title: str
    agent_role: str
    depends_on: list[str] = Field(default_factory=list)
    instructions_override: str | None = None
    requires_approval: bool = False


class _PlannedWorkflowSchema(BaseModel):
    suggested_name: str
    steps: list[_PlannedStepSchema]


async def generate_plan_preview(
    client: Client,
    *,
    user_id: UUID,
    objective: str,
    include_approval_step: bool = False,
    provider: BaseLLMProvider | None = None,
) -> PlanPreviewResponse:
    """Use Gemini to propose a multi-agent workflow DAG, then validate deterministically."""
    agents, _ = await repo.list_agents(client, user_id, is_active=True, limit=100, offset=0)
    if not agents:
        raise ValidationError("Create or activate at least one agent before planning a workflow.")

    by_role = {str(a["role"]).lower(): a for a in agents}
    agent_catalog = "\n".join(
        f"- role='{a['role']}', name='{a['name']}': {a.get('description', '')}" for a in agents
    )

    llm = provider or GeminiProvider()
    settings = get_settings()
    prompt = (
        f"USER OBJECTIVE:\n{objective}\n\n"
        f"AVAILABLE AGENTS:\n{agent_catalog}\n\n"
        "Design a clear acyclic workflow (DAG) of 3 to 6 steps assigning each step to one of the "
        "available agent roles. Use short alphanumeric step_keys (e.g. plan, research, analyze, write, review). "
        "Independent steps may share the same depends_on list to run in parallel."
        + (
            " Include a final review/publish step with requires_approval=true."
            if include_approval_step
            else ""
        )
    )

    resp = await llm.generate(
        LLMRequest(
            system_instructions=(
                "You are an enterprise workflow architect. Output strictly valid JSON matching the schema."
            ),
            prompt=prompt,
            model_name=settings.gemini_model,
            temperature=0.2,
            max_output_tokens=1500,
            response_schema=_PlannedWorkflowSchema,
            timeout_seconds=settings.default_agent_timeout,
        )
    )

    parsed = _PlannedWorkflowSchema.model_validate(resp.parsed_output or {})
    warnings: list[str] = []
    if resp.fallback_used and resp.fallback_reason:
        warnings.append(resp.fallback_reason)

    fallback_agent = agents[0]
    step_inputs: list[WorkflowStepInput] = []
    for idx, ps in enumerate(parsed.steps):
        matched_agent = by_role.get(ps.agent_role.lower(), fallback_agent)
        if ps.agent_role.lower() not in by_role:
            warnings.append(
                f"Role '{ps.agent_role}' mapped to active agent '{matched_agent['name']}'."
            )
        step_inputs.append(
            WorkflowStepInput(
                step_key=ps.step_key.strip().replace(" ", "_"),
                title=ps.title,
                agent_id=UUID(matched_agent["id"]),
                step_order=idx,
                depends_on=ps.depends_on,
                instructions_override=ps.instructions_override,
                requires_approval=ps.requires_approval,
                position_x=80.0 + idx * 260.0,
                position_y=120.0,
            )
        )

    ordered = validate_workflow_dag(step_inputs, max_steps=settings.max_workflow_steps)
    return PlanPreviewResponse(
        objective=objective,
        suggested_name=parsed.suggested_name,
        steps=ordered,
        validation_passed=True,
        warnings=warnings,
    )
