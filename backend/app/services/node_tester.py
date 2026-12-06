"""Single-node dry-run / test preview service for Studio Builder."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from supabase import Client

from app.agents.runner import AgentRunner, AgentRuntimeConfig
from app.core.config import get_settings
from app.core.exceptions import ValidationError
from app.nodes.registry import get_node_registry
from app.orchestration.expressions import evaluate_expression
from app.providers.factory import resolve_llm_provider
from app.providers.gemini import GeminiProvider
from app.repositories import supabase_repo as repo
from app.services.code_sandbox import execute_code_node
from app.services.integrations import execute_integration_node
from app.services.logic_executor import execute_logic_node


async def execute_single_node_preview(
    *,
    client: Client,
    user_id: UUID,
    node_type: str,
    title: str = "Test Node",
    config_json: dict[str, Any] | None = None,
    sample_input: dict[str, Any] | None = None,
    agent_id: UUID | None = None,
) -> dict[str, Any]:
    """Execute one node in isolation using sample input data and return output/metadata."""
    registry = get_node_registry()
    if not registry.exists(node_type):
        raise ValidationError(f"Unsupported node_type '{node_type}'.")

    sample = dict(sample_input or {})
    config = dict(config_json or {})
    trigger_data = sample.get("trigger") if isinstance(sample.get("trigger"), dict) else sample
    expr_ctx: dict[str, Any] = {
        "trigger": {"output": trigger_data, **trigger_data},
        "objective": str(sample.get("objective") or title),
        "input": sample,
    }
    # Allow referencing arbitrary upstream step keys passed inside sample_input["steps"]
    if isinstance(sample.get("steps"), dict):
        for k, v in sample["steps"].items():
            if isinstance(v, dict):
                expr_ctx[str(k)] = {"output": v, **v}

    resolved_cfg = evaluate_expression(config, expr_ctx, strict=False)
    if not isinstance(resolved_cfg, dict):
        resolved_cfg = config

    t0 = datetime.now(UTC)
    tokens = {"input_tokens": 0, "output_tokens": 0}

    if node_type.startswith("trigger."):
        output = {
            "summary": f"Trigger '{title}' parsed incoming payload.",
            "output_data": trigger_data,
            **trigger_data,
        }
    elif node_type.startswith("logic."):
        output = await execute_logic_node(
            node_type=node_type,
            config=config,
            input_data=sample,
            context=expr_ctx,
        )
    elif node_type.startswith("code."):
        runtime = str(
            resolved_cfg.get("runtime")
            or (node_type.split(".", 1)[1] if "." in node_type else "python")
        )
        output = await execute_code_node(
            runtime=runtime,
            code=str(config.get("code") or ""),
            input_data=sample,
            context=expr_ctx,
            timeout_seconds=int(resolved_cfg.get("timeout_seconds") or 5),
        )
    elif node_type.startswith("integration.") or node_type.startswith("action."):
        output = await execute_integration_node(
            node_type=node_type,
            config=resolved_cfg,
            client=client,
            user_id=user_id,
        )
    elif node_type == "hitl.approval":
        output = {
            "summary": "HITL approval gate preview generated.",
            "action_summary": str(resolved_cfg.get("action_summary") or f"Approve '{title}'"),
            "destination": str(
                resolved_cfg.get("destination") or resolved_cfg.get("recipient") or ""
            ),
            "proposed_payload": resolved_cfg.get("payload_template") or resolved_cfg,
            "requires_human_approval": True,
        }
    elif node_type.startswith("output."):
        src_val = sample
        if resolved_cfg.get("source_path"):
            src_val = evaluate_expression(str(resolved_cfg["source_path"]), expr_ctx, strict=False)
        output = {
            "summary": f"Output formatter '{title}' ({node_type}) preview ready.",
            "output_data": src_val,
        }
    else:
        # ai.* nodes
        if not agent_id:
            raise ValidationError("Select an AI Agent on this node before testing it.")
        agent_row = await repo.get_agent_by_id(client, agent_id, user_id)
        if not agent_row:
            raise ValidationError(f"Agent '{agent_id}' not found.")

        settings = get_settings()
        gemini_default = GeminiProvider()
        active_provider = await resolve_llm_provider(
            provider_name=str(agent_row.get("provider") or "gemini"),
            client=client,
            user_id=user_id,
            settings=settings,
            default_gemini_provider=gemini_default,
        )
        runtime_cfg = AgentRuntimeConfig(
            id=str(agent_row["id"]),
            name=agent_row["name"],
            role=agent_row["role"],
            system_prompt=agent_row["system_prompt"],
            provider=str(agent_row.get("provider") or "gemini"),
            model_name=str(agent_row.get("model_name") or settings.gemini_model),
            temperature=float(agent_row.get("temperature") or 0.3),
            max_tokens=int(agent_row.get("max_tokens") or 2048),
            timeout_seconds=int(agent_row.get("timeout_seconds") or settings.default_agent_timeout),
            max_retries=1,
            allowed_tools=list(agent_row.get("allowed_tools") or []),
            require_approval_for_tools=[],
        )
        runner = AgentRunner(active_provider)
        res = await runner.run_step(
            agent=runtime_cfg,
            objective=str(sample.get("objective") or title),
            step_title=title,
            instructions_override=(
                str(resolved_cfg.get("instructions_override"))
                if resolved_cfg.get("instructions_override")
                else None
            ),
            upstream_outputs={"trigger_input": trigger_data},
            max_tool_calls_remaining=3,
        )
        output = res.output_payload
        tokens = {
            "input_tokens": res.input_tokens,
            "output_tokens": res.output_tokens,
        }

    latency_ms = int((datetime.now(UTC) - t0).total_seconds() * 1000)
    return {
        "node_type": node_type,
        "status": "passed",
        "latency_ms": latency_ms,
        "tokens": tokens,
        "resolved_config": resolved_cfg,
        "output": output,
    }
