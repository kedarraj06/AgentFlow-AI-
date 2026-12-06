"""AI-assisted workflow planner with deterministic DAG validation (Supabase-backed)."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field
from supabase import Client

from app.core.config import get_settings
from app.core.exceptions import ValidationError
from app.core.supabase_client import sb_exec
from app.nodes.registry import get_node_registry
from app.orchestration.validator import validate_workflow_dag
from app.providers.base import BaseLLMProvider, LLMRequest
from app.providers.factory import resolve_llm_provider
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


_ROLE_ALIASES = {
    "plan": "planner",
    "planning": "planner",
    "research": "researcher",
    "search": "researcher",
    "analysis": "analyst",
    "analyze": "analyst",
    "write": "writer",
    "writing": "writer",
    "review": "reviewer",
    "verify": "verifier",
}


def resolve_planned_agent(
    requested_role: str, agents: list[dict[str, object]]
) -> tuple[dict[str, object], bool]:
    """Match an AI-planned role string against user agents by role, name, or alias."""
    needle = requested_role.strip().lower()
    stripped = needle.removesuffix(" agent").strip()

    by_role = {str(a["role"]).strip().lower(): a for a in agents}
    by_name = {str(a["name"]).strip().lower(): a for a in agents}

    for candidate in (
        needle,
        stripped,
        _ROLE_ALIASES.get(needle, ""),
        _ROLE_ALIASES.get(stripped, ""),
    ):
        if candidate and candidate in by_role:
            return by_role[candidate], True
        if candidate and candidate in by_name:
            return by_name[candidate], True

    for ag in agents:
        role_l = str(ag["role"]).strip().lower()
        name_l = str(ag["name"]).strip().lower()
        if (stripped and (stripped in role_l or stripped in name_l)) or (
            role_l and role_l in needle
        ):
            return ag, True

    return agents[0], False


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

    agent_catalog = "\n".join(
        f"- role='{a['role']}', name='{a['name']}': {a.get('description', '')}" for a in agents
    )

    llm = provider or GeminiProvider()
    settings = get_settings()
    prompt = (
        f"USER OBJECTIVE:\n{objective}\n\n"
        f"AVAILABLE AGENTS:\n{agent_catalog}\n\n"
        "Design a clear acyclic workflow (DAG) of 3 to 6 steps assigning each step to one of the "
        "available agents. Set agent_role to the exact 'role' identifier from AVAILABLE AGENTS "
        "(for example: 'planner', 'researcher', 'analyst', 'writer', 'reviewer'). "
        "Use short alphanumeric step_keys (e.g. plan, research, analyze, write, review). "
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

    step_inputs: list[WorkflowStepInput] = []
    for idx, ps in enumerate(parsed.steps):
        matched_agent, exact_or_alias = resolve_planned_agent(ps.agent_role, agents)
        if not exact_or_alias:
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


class _UniversalPlannedStep(BaseModel):
    step_key: str
    title: str
    node_type: str
    agent_role: str | None = None
    depends_on: list[str] = Field(default_factory=list)
    config_json: dict[str, Any] = Field(default_factory=dict)
    edge_metadata: list[dict[str, Any]] = Field(default_factory=list)
    instructions_override: str | None = None
    requires_approval: bool = False


class _UniversalPlannedWorkflow(BaseModel):
    suggested_name: str
    description: str
    mode: str = "hybrid"
    category: str = "general"
    explanation: str
    steps: list[_UniversalPlannedStep]


class _UniversalWorkflowEdit(BaseModel):
    diff_summary: str
    explanation: str
    steps: list[_UniversalPlannedStep]


def _layout_steps_by_depth(steps: list[WorkflowStepInput]) -> list[WorkflowStepInput]:
    """Assign clean horizontal DAG coordinates by topological depth."""
    depth_map: dict[str, int] = {}
    row_counts: dict[int, int] = {}
    for st in steps:
        depth = 0 if not st.depends_on else max(depth_map.get(dep, 0) for dep in st.depends_on) + 1
        depth_map[st.step_key] = depth
        lane = row_counts.get(depth, 0)
        row_counts[depth] = lane + 1
        st.position_x = 80.0 + depth * 310.0
        st.position_y = 100.0 + lane * 170.0
    return steps


def _normalize_universal_steps(
    raw_steps: list[_UniversalPlannedStep],
    *,
    agents: list[dict[str, Any]],
    connected_providers: set[str],
    max_steps: int,
) -> tuple[list[WorkflowStepInput], list[str], list[str]]:
    """Validate AI-proposed nodes strictly against UniversalNodeRegistry and compute warnings."""
    registry = get_node_registry()
    warnings: list[str] = []
    missing_integrations: list[str] = []
    step_inputs: list[WorkflowStepInput] = []

    for idx, ps in enumerate(raw_steps):
        nt = ps.node_type.strip()
        if not registry.exists(nt):
            warnings.append(f"Unsupported node_type '{nt}' replaced with 'logic.data_mapping'.")
            nt = "logic.data_mapping"
        spec = registry.get(nt)
        agent_id: UUID | None = None
        if nt.startswith("ai."):
            if not agents:
                raise ValidationError(
                    "Your workflow requires an AI Agent node, but no active agent exists in your workspace."
                )
            matched_agent, exact = resolve_planned_agent(ps.agent_role or "assistant", agents)
            if not exact:
                warnings.append(
                    f"AI step '{ps.title}' role '{ps.agent_role}' mapped to '{matched_agent['name']}'."
                )
            agent_id = UUID(matched_agent["id"])
        if (
            spec
            and spec.required_credential_provider
            and spec.required_credential_provider not in connected_providers
            and spec.required_credential_provider not in missing_integrations
        ):
            missing_integrations.append(spec.required_credential_provider)

        requires_app = bool(ps.requires_approval or (spec and spec.requires_approval_default))
        step_inputs.append(
            WorkflowStepInput(
                step_key=ps.step_key.strip().replace(" ", "_")[:64],
                title=ps.title[:160],
                node_type=nt,
                agent_id=agent_id,
                step_order=idx,
                depends_on=[d.strip() for d in ps.depends_on if d.strip()],
                config_json=dict(ps.config_json or {}),
                edge_metadata=list(ps.edge_metadata or []),
                instructions_override=ps.instructions_override,
                requires_approval=requires_app,
            )
        )

    ordered = validate_workflow_dag(step_inputs, max_steps=max_steps)
    ordered = _layout_steps_by_depth(ordered)
    return ordered, warnings, missing_integrations


async def generate_universal_workflow(
    client: Client,
    *,
    user_id: UUID,
    prompt: str,
    preferred_mode: str | None = None,
    include_approval_step: bool = True,
    provider: BaseLLMProvider | None = None,
) -> dict[str, Any]:
    """Generate a complete 3-mode (automation / ai_agents / hybrid) workflow from English."""
    agents, _ = await repo.list_agents(client, user_id, is_active=True, limit=100, offset=0)
    connections_res = await sb_exec(
        lambda: (
            client.table("integration_connections")
            .select("provider,status")
            .eq("user_id", str(user_id))
            .execute()
        )
    )
    connected_providers = {
        str(c["provider"]) for c in (connections_res.data or []) if c.get("status") == "connected"
    }

    registry = get_node_registry()
    node_catalog = "\n".join(
        f"- {n.node_type} ({n.category}): {n.description}"
        + (
            f" [requires integration={n.required_credential_provider}]"
            if n.required_credential_provider
            else ""
        )
        for n in registry.list_all()
    )
    agent_catalog = (
        "\n".join(
            f"- role='{a['role']}', name='{a['name']}': {a.get('description', '')}" for a in agents
        )
        or "(No custom agents configured; avoid ai.* nodes unless automation/logic suffices.)"
    )

    settings = get_settings()
    llm = provider or await resolve_llm_provider(
        provider_name="gemini",
        client=client,
        user_id=user_id,
        settings=settings,
        default_gemini_provider=GeminiProvider(),
    )

    mode_hint = (
        f"Prefer mode '{preferred_mode}'."
        if preferred_mode in {"automation", "ai_agents", "hybrid"}
        else "Choose the optimal mode: 'automation' (0 LLM tokens when deterministic rules suffice), 'ai_agents' (multi-agent reasoning), or 'hybrid' (triggers + logic + AI + app actions)."
    )

    full_prompt = (
        f"USER REQUEST:\n{prompt}\n\n"
        f"{mode_hint}\n\n"
        f"APPROVED NODE TYPES (use ONLY these exact node_type strings):\n{node_catalog}\n\n"
        f"AVAILABLE WORKSPACE AGENTS:\n{agent_catalog}\n\n"
        "Instructions:\n"
        "1. Start with a `trigger.*` node (e.g. trigger.webhook, trigger.google_form, trigger.schedule, trigger.manual).\n"
        "2. Wire downstream configs with safe variable references like `{{trigger.output.email}}` or `{{score_lead.output.category}}`.\n"
        '3. For conditional branching (`logic.if_else` or `logic.switch` or `logic.lead_score`), set `edge_metadata` entries on downstream steps like `[{"source": "parent_step_key", "source_handle": "true"}]`.\n'
        + (
            "4. Set `requires_approval: true` or add a `hitl.approval` step before outbound email/external writes.\n"
            if include_approval_step
            else ""
        )
        + "5. Provide a clear plain-English `explanation` describing what the workflow does step by step."
    )

    resp = await llm.generate(
        LLMRequest(
            system_instructions=(
                "You are an expert business automation and multi-agent workflow architect. "
                "Output strictly valid JSON matching the requested schema."
            ),
            prompt=full_prompt,
            model_name=settings.gemini_model,
            temperature=0.2,
            max_output_tokens=2500,
            response_schema=_UniversalPlannedWorkflow,
            timeout_seconds=settings.default_agent_timeout,
        )
    )
    parsed = _UniversalPlannedWorkflow.model_validate(resp.parsed_output or {})
    ordered, warnings, missing_integrations = _normalize_universal_steps(
        parsed.steps,
        agents=agents,
        connected_providers=connected_providers,
        max_steps=settings.max_workflow_steps,
    )
    if resp.fallback_used and resp.fallback_reason:
        warnings.append(resp.fallback_reason)

    mode = parsed.mode if parsed.mode in {"automation", "ai_agents", "hybrid"} else "hybrid"
    return {
        "suggested_name": parsed.suggested_name,
        "description": parsed.description,
        "mode": mode,
        "category": parsed.category,
        "explanation": parsed.explanation,
        "steps": [s.model_dump(mode="json") for s in ordered],
        "validation_passed": True,
        "warnings": warnings,
        "missing_integrations": missing_integrations,
    }


async def propose_workflow_nl_edit(
    client: Client,
    *,
    user_id: UUID,
    prompt: str,
    workflow_name: str,
    workflow_mode: str,
    current_steps: list[dict[str, Any]],
    provider: BaseLLMProvider | None = None,
) -> dict[str, Any]:
    """Modify an existing workflow graph from natural-language instructions."""
    agents, _ = await repo.list_agents(client, user_id, is_active=True, limit=100, offset=0)
    connections_res = await sb_exec(
        lambda: (
            client.table("integration_connections")
            .select("provider,status")
            .eq("user_id", str(user_id))
            .execute()
        )
    )
    connected_providers = {
        str(c["provider"]) for c in (connections_res.data or []) if c.get("status") == "connected"
    }

    registry = get_node_registry()
    node_catalog = ", ".join(n.node_type for n in registry.list_all())
    settings = get_settings()
    llm = provider or await resolve_llm_provider(
        provider_name="gemini",
        client=client,
        user_id=user_id,
        settings=settings,
        default_gemini_provider=GeminiProvider(),
    )

    edit_prompt = (
        f"WORKFLOW NAME: {workflow_name} (mode={workflow_mode})\n"
        f"CURRENT STEPS JSON:\n{current_steps}\n\n"
        f"AVAILABLE NODE TYPES: {node_catalog}\n\n"
        f"USER EDIT INSTRUCTION:\n{prompt}\n\n"
        "Return the complete updated `steps` list preserving existing valid steps/configs where unchanged, "
        "adding/modifying/removing nodes requested by the user, plus a concise `diff_summary` and `explanation`."
    )

    resp = await llm.generate(
        LLMRequest(
            system_instructions=(
                "You edit existing workflow DAGs cleanly and deterministically. Output strictly valid JSON."
            ),
            prompt=edit_prompt,
            model_name=settings.gemini_model,
            temperature=0.2,
            max_output_tokens=2500,
            response_schema=_UniversalWorkflowEdit,
            timeout_seconds=settings.default_agent_timeout,
        )
    )
    parsed = _UniversalWorkflowEdit.model_validate(resp.parsed_output or {})
    ordered, warnings, missing_integrations = _normalize_universal_steps(
        parsed.steps,
        agents=agents,
        connected_providers=connected_providers,
        max_steps=settings.max_workflow_steps,
    )
    return {
        "diff_summary": parsed.diff_summary,
        "explanation": parsed.explanation,
        "steps": [s.model_dump(mode="json") for s in ordered],
        "validation_passed": True,
        "warnings": warnings,
        "missing_integrations": missing_integrations,
    }
