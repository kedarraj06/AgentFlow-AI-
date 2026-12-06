"""LangGraph-powered multi-agent workflow orchestration engine backed by Supabase client."""

from __future__ import annotations

import operator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Any, TypedDict
from uuid import UUID

from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, START, StateGraph
from supabase import Client

from app.agents.runner import AgentRunner, AgentRunResult, AgentRuntimeConfig
from app.core.config import Settings, get_settings
from app.core.exceptions import BudgetExceededError, ConfigurationError, ValidationError
from app.core.logging import execution_id_ctx, get_logger
from app.core.supabase_client import sb_exec
from app.nodes.registry import get_node_registry
from app.orchestration.expressions import evaluate_expression
from app.orchestration.validator import validate_workflow_dag
from app.providers.base import BaseLLMProvider
from app.providers.factory import resolve_llm_provider
from app.providers.gemini import GeminiProvider
from app.repositories import supabase_repo as repo
from app.schemas.workflows import WorkflowStepInput
from app.services.code_sandbox import execute_code_node
from app.services.integrations import execute_integration_node
from app.services.lead_scoring import compute_lead_dedup_hash, normalize_lead_payload
from app.services.logic_executor import execute_logic_node
from app.services.report_formatter import build_canonical_rich_report

logger = get_logger(__name__)


def merge_step_results(
    left: dict[str, dict[str, Any]], right: dict[str, dict[str, Any]]
) -> dict[str, dict[str, Any]]:
    """Reducer ensuring parallel LangGraph branches merge cleanly without overwriting."""
    merged = dict(left or {})
    merged.update(right or {})
    return merged


class WorkflowGraphState(TypedDict):
    """Typed shared LangGraph state across workflow nodes."""

    execution_id: str
    objective: str
    trigger_input: dict[str, Any]
    step_results: Annotated[dict[str, dict[str, Any]], merge_step_results]
    completed_steps: Annotated[list[str], operator.add]
    skipped_steps: Annotated[list[str], operator.add]
    halted_for_approval: bool
    halted_reason: str | None
    cancelled: bool


@dataclass(slots=True)
class StepExecutionPlan:
    step_key: str
    title: str
    depends_on: list[str]
    instructions_override: str | None
    requires_approval: bool
    existing_output_id: str
    node_type: str = "ai.agent"
    config_json: dict[str, Any] = field(default_factory=dict)
    edge_metadata: list[dict[str, Any]] = field(default_factory=list)
    error_policy: str = "fail"
    timeout_seconds: int = 60
    agent: AgentRuntimeConfig | None = None
    already_completed: bool = False
    precomputed_output: dict[str, Any] | None = None
    approved_payload: dict[str, Any] | None = None


class OrchestrationEngine:
    """Compiles and executes a validated multi-agent workflow via LangGraph + Supabase."""

    def __init__(
        self,
        client: Client,
        provider: BaseLLMProvider | None = None,
        settings: Settings | None = None,
    ) -> None:
        self.client = client
        self.settings = settings or get_settings()
        self.provider = provider or GeminiProvider(self.settings)
        self.runner = AgentRunner(self.provider)
        self._seq_counter = 0

    async def _init_sequence(self, execution_id: str) -> None:
        self._seq_counter = await repo.get_max_log_sequence(self.client, execution_id)

    async def _log(
        self,
        execution: dict[str, Any],
        *,
        event_type: str,
        message: str,
        level: str = "info",
        actor_type: str = "system",
        actor_id: str | None = None,
        payload: dict[str, Any] | None = None,
    ) -> None:
        self._seq_counter += 1
        await repo.append_execution_log(
            self.client,
            {
                "execution_id": execution["id"],
                "user_id": execution["user_id"],
                "sequence_no": self._seq_counter,
                "level": level,
                "event_type": event_type,
                "actor_type": actor_type,
                "actor_id": actor_id,
                "message": message,
                "payload": payload or {},
            },
        )

    async def _estimate_cost(
        self, provider: str, model_name: str, in_tok: int, out_tok: int
    ) -> Decimal:
        cfg = await repo.get_active_pricing(self.client, provider, model_name)
        in_rate = Decimal(str(cfg["input_cost_per_1m"])) if cfg else Decimal("0.15")
        out_rate = Decimal(str(cfg["output_cost_per_1m"])) if cfg else Decimal("0.60")
        cost = (Decimal(in_tok) / Decimal(1_000_000)) * in_rate + (
            Decimal(out_tok) / Decimal(1_000_000)
        ) * out_rate
        return cost.quantize(Decimal("0.000001"))

    async def _load_plans(self, execution: dict[str, Any]) -> list[StepExecutionPlan]:
        steps_res = await sb_exec(
            lambda: (
                self.client.table("workflow_steps")
                .select("*")
                .eq("workflow_id", execution["workflow_id"])
                .order("step_order")
                .execute()
            )
        )
        wf_steps = list(steps_res.data or [])
        if not wf_steps:
            raise ValidationError("Selected workflow has no configured steps.")

        validated = validate_workflow_dag(
            [
                WorkflowStepInput(
                    step_key=s["step_key"],
                    title=s["title"],
                    node_type=str(s.get("node_type") or "ai.agent"),
                    agent_id=UUID(s["agent_id"]) if s.get("agent_id") else None,
                    step_order=int(s["step_order"]),
                    depends_on=list(s.get("depends_on") or []),
                    edge_metadata=list(s.get("edge_metadata") or []),
                    config_json=dict(s.get("config_json") or {}),
                    instructions_override=s.get("instructions_override"),
                    requires_approval=bool(s.get("requires_approval", False)),
                    error_policy=str(s.get("error_policy") or "fail"),
                    timeout_seconds=int(s.get("timeout_seconds") or 60),
                    position_x=float(s.get("position_x", 120.0)),
                    position_y=float(s.get("position_y", 120.0)),
                )
                for s in wf_steps
            ],
            max_steps=self.settings.max_workflow_steps,
        )

        existing_outputs = {
            o["step_key"]: o for o in await repo.list_agent_outputs(self.client, execution["id"])
        }

        approvals_res = await sb_exec(
            lambda: (
                self.client.table("approval_requests")
                .select("*")
                .eq("execution_id", execution["id"])
                .execute()
            )
        )
        approvals = list(approvals_res.data or [])
        approved_by_output = {
            a["agent_output_id"]: a
            for a in approvals
            if a["status"] == "approved" and a.get("agent_output_id")
        }
        rejected_any = [a for a in approvals if a["status"] == "rejected"]
        if rejected_any:
            raise ValidationError(
                f"Execution rejected by user during approval: {rejected_any[0].get('decision_note') or 'Rejected'}"
            )

        step_node_types = {s["step_key"]: str(s.get("node_type") or "ai.agent") for s in wf_steps}
        node_reg = get_node_registry()
        plans: list[StepExecutionPlan] = []
        for vs in validated:
            node_spec = node_reg.get(vs.node_type or "ai.agent")
            is_ai_node = str(vs.node_type or "ai.agent").startswith("ai.")
            runtime_cfg: AgentRuntimeConfig | None = None

            if is_ai_node:
                if vs.agent_id is None:
                    raise ValidationError(f"AI step '{vs.step_key}' references missing agent.")
                agent_obj = await repo.get_owned_agent(
                    self.client, UUID(execution["user_id"]), vs.agent_id
                )
                if not agent_obj.get("is_active"):
                    raise ValidationError(f"Assigned agent '{agent_obj['name']}' is disabled.")
                allowed_tools = [t["key"] for t in (agent_obj.get("tools") or [])]
                params = agent_obj.get("model_params") or {}
                runtime_cfg = AgentRuntimeConfig(
                    id=agent_obj["id"],
                    name=agent_obj["name"],
                    role=agent_obj["role"],
                    system_instructions=agent_obj["system_instructions"],
                    provider=agent_obj["provider"],
                    model_name=agent_obj["model_name"],
                    temperature=float(params.get("temperature", 0.3)),
                    max_output_tokens=int(params.get("max_output_tokens", 2048)),
                    timeout_seconds=int(agent_obj["timeout_seconds"]),
                    max_retries=int(agent_obj["max_retries"]),
                    allowed_tools=allowed_tools,
                )

            actor_name = (
                runtime_cfg.name if runtime_cfg else (node_spec.name if node_spec else vs.node_type)
            )
            actor_role = (
                runtime_cfg.role
                if runtime_cfg
                else (node_spec.category if node_spec else "automation")
            )

            existing_out = existing_outputs.get(vs.step_key)
            if existing_out is None:
                existing_out = await repo.insert_agent_output(
                    self.client,
                    {
                        "execution_id": execution["id"],
                        "user_id": execution["user_id"],
                        "step_key": vs.step_key,
                        "agent_id": runtime_cfg.id if runtime_cfg else None,
                        "agent_name_snapshot": actor_name,
                        "agent_role_snapshot": actor_role,
                        "title": vs.title,
                        "status": "pending",
                        "depends_on": vs.depends_on,
                    },
                )

            approved_req = approved_by_output.get(existing_out["id"])
            preceded_by_hitl = any(
                step_node_types.get(dep) == "hitl.approval" for dep in vs.depends_on
            )
            req_app_flag = vs.requires_approval or bool(
                node_spec
                and node_spec.requires_approval_default
                and not preceded_by_hitl
                and vs.config_json.get("require_approval", True)
            )
            plans.append(
                StepExecutionPlan(
                    step_key=vs.step_key,
                    title=vs.title,
                    depends_on=vs.depends_on,
                    instructions_override=vs.instructions_override,
                    requires_approval=req_app_flag and approved_req is None,
                    node_type=vs.node_type or "ai.agent",
                    config_json=vs.config_json,
                    edge_metadata=vs.edge_metadata,
                    error_policy=vs.error_policy,
                    timeout_seconds=vs.timeout_seconds,
                    agent=runtime_cfg,
                    existing_output_id=existing_out["id"],
                    already_completed=(existing_out["status"] == "completed"),
                    precomputed_output=existing_out.get("output_payload"),
                    approved_payload=(
                        approved_req.get("proposed_payload") if approved_req else None
                    ),
                )
            )
        return plans

    async def _maybe_run_bounded_revision(
        self,
        execution: dict[str, Any],
        plans: list[StepExecutionPlan],
        step_results: dict[str, dict[str, Any]],
    ) -> dict[str, Any]:
        """Run at most one bounded Writer revision pass if Reviewer flags critical gaps."""
        reviewer_plan = next(
            (
                p
                for p in reversed(plans)
                if p.agent is not None
                and p.agent.role.strip().lower()
                in {"reviewer", "verifier", "fact_checker", "qa", "auditor"}
            ),
            None,
        )
        writer_plan = next(
            (
                p
                for p in reversed(plans)
                if p.agent is not None
                and p.agent.role.strip().lower() in {"writer", "editor", "synthesizer", "reporter"}
            ),
            None,
        )
        if (
            reviewer_plan is None
            or writer_plan is None
            or reviewer_plan.agent is None
            or writer_plan.agent is None
        ):
            return execution

        rev_out = step_results.get(reviewer_plan.step_key) or {}
        score = rev_out.get("quality_score")
        needs_rev = bool(rev_out.get("needs_revision")) or (
            isinstance(score, (int, float)) and float(score) < 0.6
        )
        if not needs_rev:
            return execution

        cur_steps = int(execution.get("step_count") or 0)
        cur_tokens = int(execution.get("total_input_tokens") or 0) + int(
            execution.get("total_output_tokens") or 0
        )
        budget = int(execution.get("token_budget") or 100000)
        if cur_steps >= self.settings.max_workflow_steps - 1 or cur_tokens >= int(budget * 0.9):
            return execution

        gaps = rev_out.get("gaps_identified") or []
        revision_note = (
            "BOUNDED REVISION PASS: Address the Reviewer's feedback below and produce the complete, "
            "corrected deliverable.\n"
            f"Reviewer Summary: {rev_out.get('summary', '')}\n"
            f"Gaps Identified: {gaps}"
        )
        await self._log(
            execution,
            event_type="revision_requested",
            level="warning",
            actor_type="agent",
            actor_id=reviewer_plan.agent.name,
            message=f"{reviewer_plan.agent.name} requested 1 bounded revision pass for {writer_plan.agent.name}.",
            payload={"step_key": writer_plan.step_key, "quality_score": score},
        )
        upstream = {k: v for k, v in step_results.items() if k != writer_plan.step_key}
        res = await self.runner.run_step(
            agent=writer_plan.agent,
            objective=execution["objective"],
            step_title=f"{writer_plan.title} (Revision)",
            instructions_override=(writer_plan.instructions_override or "")
            + "\n\n"
            + revision_note,
            upstream_outputs=upstream,
            max_tool_calls_remaining=0,
        )
        step_results[writer_plan.step_key] = res.output_payload

        added_in = res.input_tokens
        added_out = res.output_tokens
        added_cost = Decimal("0")
        for usage in res.usage_records:
            c = await self._estimate_cost(
                usage["provider"],
                usage["model_name"],
                usage["input_tokens"],
                usage["output_tokens"],
            )
            await repo.insert_model_usage(
                self.client,
                {
                    "execution_id": execution["id"],
                    "agent_output_id": writer_plan.existing_output_id,
                    "user_id": execution["user_id"],
                    "provider": usage["provider"],
                    "model_name": usage["model_name"],
                    "input_tokens": usage["input_tokens"],
                    "output_tokens": usage["output_tokens"],
                    "latency_ms": usage["latency_ms"],
                    "estimated_cost_usd": str(c),
                },
            )
            added_cost += c

        await repo.update_agent_output(
            self.client,
            writer_plan.existing_output_id,
            {"output_payload": res.output_payload, "attempt_count": res.attempts + 1},
        )
        updated = await repo.update_execution(
            self.client,
            execution["id"],
            {
                "step_count": cur_steps + 1,
                "total_input_tokens": int(execution.get("total_input_tokens") or 0) + added_in,
                "total_output_tokens": int(execution.get("total_output_tokens") or 0) + added_out,
                "total_estimated_cost_usd": str(
                    Decimal(str(execution.get("total_estimated_cost_usd") or "0")) + added_cost
                ),
            },
        )
        await self._log(
            updated,
            event_type="revision_completed",
            actor_type="agent",
            actor_id=writer_plan.agent.name,
            message=f"{writer_plan.agent.name} completed bounded revision.",
        )
        return updated

    async def execute(self, execution_id: UUID) -> dict[str, Any]:
        """Execute or resume a queued workflow execution via LangGraph + Supabase."""
        execution_id_ctx.set(str(execution_id))
        execution = await repo.get_execution_by_id(self.client, execution_id)
        if execution is None:
            raise ValidationError(f"Execution '{execution_id}' not found.")

        await self._init_sequence(execution["id"])
        started_at = execution.get("started_at") or datetime.now(UTC).isoformat()
        execution = await repo.update_execution(
            self.client,
            execution["id"],
            {"status": "running", "started_at": started_at},
        )
        await self._log(
            execution,
            event_type="execution_started",
            message="Orchestration worker started LangGraph workflow execution.",
            payload={"workflow_id": execution.get("workflow_id")},
        )

        try:
            plans = await self._load_plans(execution)
        except Exception as exc:
            execution = await repo.update_execution(
                self.client,
                execution["id"],
                {
                    "status": "failed",
                    "error_code": "PLAN_VALIDATION_ERROR",
                    "error_message": str(exc),
                    "completed_at": datetime.now(UTC).isoformat(),
                },
            )
            await self._log(
                execution,
                event_type="execution_failed",
                level="error",
                message=f"Plan validation failed: {exc}",
            )
            return execution

        graph_builder = StateGraph(WorkflowGraphState)

        async def make_node(plan: StepExecutionPlan):
            async def _node(state: WorkflowGraphState) -> dict[str, Any]:
                fresh = await repo.get_execution_by_id(self.client, execution_id)
                if fresh and fresh.get("cancel_requested"):
                    return {"cancelled": True}
                if state.get("halted_for_approval") or state.get("cancelled"):
                    return {}

                if plan.already_completed and plan.precomputed_output is not None:
                    return {
                        "step_results": {plan.step_key: plan.precomputed_output},
                        "completed_steps": [plan.step_key],
                    }

                # Conditional branching skip check: skip inactive branch nodes deterministically
                skipped_set = set(state.get("skipped_steps") or [])
                if plan.depends_on:
                    edge_map = {
                        str(em.get("source")): str(em.get("source_handle") or "")
                        for em in (plan.edge_metadata or [])
                        if isinstance(em, dict) and em.get("source")
                    }
                    active_parents = 0
                    for dep in plan.depends_on:
                        if dep in skipped_set:
                            continue
                        parent_res = state.get("step_results", {}).get(dep) or {}
                        expected_handle = edge_map.get(dep, "").strip().lower()
                        actual_branch = str(parent_res.get("selected_branch") or "").strip().lower()
                        if expected_handle and actual_branch and expected_handle != actual_branch:
                            continue
                        active_parents += 1
                    if active_parents == 0:
                        await repo.update_agent_output(
                            self.client,
                            plan.existing_output_id,
                            {
                                "status": "skipped",
                                "completed_at": datetime.now(UTC).isoformat(),
                                "output_payload": {
                                    "skipped": True,
                                    "reason": "Inactive conditional branch",
                                },
                            },
                        )
                        await self._log(
                            execution,
                            event_type="task_skipped",
                            actor_type="system",
                            actor_id=plan.step_key,
                            message=f"Skipped '{plan.title}' because its conditional branch was not selected.",
                            payload={"step_key": plan.step_key},
                        )
                        return {"skipped_steps": [plan.step_key]}

                actor_label = plan.agent.name if plan.agent else plan.title
                upstream = {
                    dep: state["step_results"].get(dep)
                    for dep in plan.depends_on
                    if dep in state.get("step_results", {})
                }
                if not upstream and state.get("step_results"):
                    upstream = state["step_results"]

                merged_input: dict[str, Any] = dict(state.get("trigger_input") or {})
                for dep_res in upstream.values():
                    if isinstance(dep_res, dict):
                        out_inner = dep_res.get("output_data")
                        if isinstance(out_inner, dict):
                            merged_input.update(out_inner)
                        for k, v in dep_res.items():
                            if k not in {"deliverable", "structured_blocks_json", "tool_call"}:
                                merged_input[k] = v

                expr_ctx: dict[str, Any] = {
                    "objective": execution["objective"],
                    "trigger": {
                        "output": state.get("trigger_input") or {},
                        **(state.get("trigger_input") or {}),
                    },
                    "input": merged_input,
                }
                for sk, sv in (state.get("step_results") or {}).items():
                    if isinstance(sv, dict):
                        expr_ctx[sk] = {
                            "output": sv.get("output_data")
                            if isinstance(sv.get("output_data"), dict)
                            else sv,
                            **sv,
                        }

                resolved_config = evaluate_expression(
                    plan.config_json or {}, expr_ctx, strict=False
                )

                if plan.requires_approval:
                    checkpoint_id = f"{execution['id']}:{plan.step_key}:pre_step"
                    await repo.update_agent_output(
                        self.client, plan.existing_output_id, {"status": "waiting_for_approval"}
                    )
                    if (
                        plan.node_type.startswith("integration.")
                        or plan.node_type.startswith("action.")
                        or plan.node_type == "hitl.approval"
                    ):
                        prop_payload = {
                            "step_key": plan.step_key,
                            "node_type": plan.node_type,
                            "recipient": resolved_config.get("to")
                            or resolved_config.get("recipient")
                            or resolved_config.get("channel")
                            or "",
                            "destination": resolved_config.get("url")
                            or resolved_config.get("target_url")
                            or plan.node_type,
                            "operation": resolved_config.get("operation") or plan.title,
                            "arguments": resolved_config.get("payload_template") or resolved_config,
                        }
                        summary_txt = str(
                            resolved_config.get("action_summary")
                            or f"Approve '{plan.title}' ({plan.node_type})"
                        )
                        conseq_txt = f"Operation '{prop_payload['operation']}' targeting '{prop_payload['recipient'] or prop_payload['destination']}'."
                    else:
                        prop_payload = {
                            "step_key": plan.step_key,
                            "agent_name": actor_label,
                            "upstream_keys": list(state.get("step_results", {}).keys()),
                        }
                        summary_txt = f"Approve execution of step '{plan.title}' ({actor_label})"
                        conseq_txt = f"Step '{plan.title}' ({plan.node_type}) will execute with resolved upstream context."

                    await repo.insert_approval(
                        self.client,
                        {
                            "execution_id": execution["id"],
                            "agent_output_id": plan.existing_output_id,
                            "user_id": execution["user_id"],
                            "checkpoint_id": checkpoint_id,
                            "action_type": "step_execution",
                            "action_summary": summary_txt,
                            "proposed_payload": prop_payload,
                            "consequences_summary": conseq_txt,
                            "status": "pending",
                            "expires_at": (datetime.now(UTC) + timedelta(hours=24)).isoformat(),
                        },
                    )
                    await repo.update_execution(
                        self.client, execution["id"], {"status": "waiting_for_approval"}
                    )
                    await self._log(
                        execution,
                        event_type="approval_required",
                        level="warning",
                        actor_type="agent",
                        actor_id=actor_label,
                        message=f"Paused for human approval before step '{plan.title}'.",
                        payload={"step_key": plan.step_key, "checkpoint_id": checkpoint_id},
                    )
                    return {
                        "halted_for_approval": True,
                        "halted_reason": f"Waiting approval for step '{plan.title}'",
                    }

                cur_exec = fresh or execution
                if int(cur_exec.get("step_count") or 0) >= self.settings.max_workflow_steps:
                    raise BudgetExceededError("MAX_WORKFLOW_STEPS limit reached.")
                if int(cur_exec.get("total_input_tokens") or 0) + int(
                    cur_exec.get("total_output_tokens") or 0
                ) >= int(cur_exec.get("token_budget") or 100000):
                    raise BudgetExceededError("Workflow token budget exceeded.")

                await repo.update_agent_output(
                    self.client,
                    plan.existing_output_id,
                    {
                        "status": "running",
                        "started_at": datetime.now(UTC).isoformat(),
                        "input_payload": {
                            "objective": execution["objective"],
                            "trigger_input": state.get("trigger_input") or {},
                            "upstream_context": upstream,
                        },
                    },
                )
                await self._log(
                    execution,
                    event_type="task_started",
                    actor_type="agent" if plan.agent else "system",
                    actor_id=actor_label,
                    message=f"{actor_label} started '{plan.title}'.",
                    payload={"step_key": plan.step_key, "node_type": plan.node_type},
                )

                t_start = datetime.now(UTC)
                nt = plan.node_type or "ai.agent"

                try:
                    if not nt.startswith("ai."):
                        # Deterministic / Non-AI Node Execution (0 LLM tokens!)
                        if nt.startswith("trigger."):
                            trig_data = state.get("trigger_input") or {
                                "objective": execution["objective"]
                            }
                            out_payload = {
                                "summary": f"Trigger '{plan.title}' ingested payload.",
                                "deliverable": f"Trigger `{nt}` payload received.",
                                "output_data": trig_data,
                                **trig_data,
                            }
                        elif nt.startswith("logic."):
                            logic_res = await execute_logic_node(
                                node_type=nt,
                                config=plan.config_json or {},
                                input_data=merged_input,
                                context=expr_ctx,
                            )
                            out_payload = {
                                "summary": f"Logic '{plan.title}' evaluated cleanly (branch: {logic_res.get('selected_branch', 'default')}).",
                                "deliverable": f"**Branch:** `{logic_res.get('selected_branch', 'default')}`",
                                **logic_res,
                            }
                            if nt == "logic.lead_score":
                                await self._persist_lead_from_step(execution, logic_res)
                        elif nt.startswith("code."):
                            runtime = nt.split(".", 1)[1] if "." in nt else "python"
                            code_res = await execute_code_node(
                                runtime=str(resolved_config.get("runtime") or runtime),
                                code=str(plan.config_json.get("code") or ""),
                                input_data=merged_input,
                                context=expr_ctx,
                                timeout_seconds=int(
                                    resolved_config.get("timeout_seconds") or plan.timeout_seconds
                                ),
                            )
                            out_payload = {
                                "summary": f"Code node ({code_res['runtime']}) executed cleanly in isolated sandbox.",
                                "deliverable": f"Executed `{code_res['runtime']}` transform.",
                                **code_res,
                            }
                        elif nt.startswith("integration.") or nt.startswith("action."):
                            eff_cfg = dict(resolved_config)
                            if plan.approved_payload and isinstance(
                                plan.approved_payload.get("arguments"), dict
                            ):
                                eff_cfg = {**eff_cfg, **plan.approved_payload["arguments"]}
                            int_res = await execute_integration_node(
                                node_type=nt,
                                config=eff_cfg,
                                client=self.client,
                                user_id=UUID(execution["user_id"]),
                            )
                            out_payload = {
                                "summary": f"{actor_label} completed '{plan.title}'.",
                                "deliverable": f"Integration `{nt}` completed.",
                                **int_res,
                            }
                            if nt == "integration.gmail" and int_res.get("sent"):
                                await self._mark_execution_lead_emailed(execution["id"], eff_cfg)
                        elif nt == "hitl.approval":
                            approved_data = (
                                plan.approved_payload.get("arguments")
                                if plan.approved_payload
                                and isinstance(plan.approved_payload.get("arguments"), dict)
                                else resolved_config.get("payload_template") or merged_input
                            )
                            extra_fields = approved_data if isinstance(approved_data, dict) else {}
                            out_payload = {
                                "summary": f"Human approval granted for '{plan.title}'.",
                                "deliverable": "Approved and resumed execution.",
                                "approved": True,
                                "output_data": approved_data,
                                **extra_fields,
                            }
                        else:
                            # output.* nodes
                            src_val = merged_input
                            if resolved_config.get("source_path"):
                                src_val = evaluate_expression(
                                    str(resolved_config["source_path"]), expr_ctx, strict=False
                                )
                            out_payload = {
                                "summary": f"Prepared {nt} deliverable.",
                                "deliverable": (
                                    src_val.get("deliverable")
                                    if isinstance(src_val, dict)
                                    and isinstance(src_val.get("deliverable"), str)
                                    else str(merged_input.get("deliverable") or "")
                                ),
                                "output_data": src_val,
                            }

                        result = AgentRunResult(
                            output_payload=out_payload,
                            tool_calls=[],
                            usage_records=[],
                            input_tokens=0,
                            output_tokens=0,
                            attempts=1,
                        )
                    else:
                        assert plan.agent is not None
                        active_runner = self.runner
                        if (
                            plan.agent.provider != self.provider.provider_name
                            or plan.agent.provider != "gemini"
                        ):
                            try:
                                resolved_prov = await resolve_llm_provider(
                                    provider_name=plan.agent.provider,
                                    client=self.client,
                                    user_id=UUID(execution["user_id"]),
                                    settings=self.settings,
                                    default_gemini_provider=self.provider,
                                )
                                active_runner = AgentRunner(
                                    resolved_prov, self.runner.tool_registry
                                )
                            except Exception:
                                active_runner = self.runner

                        approved_tool = (
                            plan.approved_payload
                            if plan.approved_payload and plan.approved_payload.get("tool_key")
                            else None
                        )
                        effective_instructions = plan.instructions_override
                        if resolved_config.get("instructions_override"):
                            effective_instructions = str(resolved_config["instructions_override"])

                        result = await active_runner.run_step(
                            agent=plan.agent,
                            objective=execution["objective"],
                            step_title=plan.title,
                            instructions_override=effective_instructions,
                            upstream_outputs={
                                "trigger_input": state.get("trigger_input") or {},
                                **upstream,
                            },
                            approved_tool_call=approved_tool,
                            max_tool_calls_remaining=max(
                                0,
                                self.settings.max_tool_calls
                                - int(cur_exec.get("tool_call_count") or 0),
                            ),
                        )
                except (BudgetExceededError, ConfigurationError):
                    raise
                except Exception as step_exc:
                    if plan.error_policy != "continue":
                        raise
                    await self._log(
                        execution,
                        event_type="step_error_continued",
                        level="warning",
                        actor_type="system",
                        actor_id=actor_label,
                        message=f"Step '{plan.title}' errored with error_policy='continue': {step_exc}",
                        payload={"step_key": plan.step_key, "error": str(step_exc)[:500]},
                    )
                    result = AgentRunResult(
                        output_payload={
                            "summary": f"Step '{plan.title}' failed softly and continued.",
                            "deliverable": f"Soft failure: {step_exc}",
                            "has_error": True,
                            "error": str(step_exc)[:1000],
                            "selected_branch": "error",
                        },
                        tool_calls=[],
                        usage_records=[],
                        input_tokens=0,
                        output_tokens=0,
                        attempts=1,
                    )

                added_in = 0
                added_out = 0
                added_cost = Decimal("0")
                for usage in result.usage_records:
                    cost = await self._estimate_cost(
                        usage["provider"],
                        usage["model_name"],
                        usage["input_tokens"],
                        usage["output_tokens"],
                    )
                    await repo.insert_model_usage(
                        self.client,
                        {
                            "execution_id": execution["id"],
                            "agent_output_id": plan.existing_output_id,
                            "user_id": execution["user_id"],
                            "provider": usage["provider"],
                            "model_name": usage["model_name"],
                            "input_tokens": usage["input_tokens"],
                            "output_tokens": usage["output_tokens"],
                            "latency_ms": usage["latency_ms"],
                            "estimated_cost_usd": str(cost),
                        },
                    )
                    added_in += usage["input_tokens"]
                    added_out += usage["output_tokens"]
                    added_cost += cost
                    if usage.get("fallback_used") and usage.get("fallback_reason"):
                        await self._log(
                            execution,
                            event_type="model_fallback",
                            level="warning",
                            actor_type="agent",
                            actor_id=plan.agent.name,
                            message=usage["fallback_reason"],
                        )

                latest_exec = await repo.get_execution_by_id(self.client, execution_id) or cur_exec
                new_in_total = int(latest_exec.get("total_input_tokens") or 0) + added_in
                new_out_total = int(latest_exec.get("total_output_tokens") or 0) + added_out
                new_cost_total = (
                    Decimal(str(latest_exec.get("total_estimated_cost_usd") or "0")) + added_cost
                )
                new_tool_count = int(latest_exec.get("tool_call_count") or 0) + len(
                    result.tool_calls
                )

                for tc in result.tool_calls:
                    await self._log(
                        execution,
                        event_type="tool_called",
                        actor_type="tool",
                        actor_id=tc.get("tool_key"),
                        message=f"{plan.agent.name} invoked tool '{tc.get('tool_key')}'.",
                        payload={"step_key": plan.step_key},
                    )

                if result.pending_tool_approval is not None:
                    pending = result.pending_tool_approval
                    checkpoint_id = f"{execution['id']}:{plan.step_key}:tool:{pending['tool_key']}"
                    await repo.update_agent_output(
                        self.client,
                        plan.existing_output_id,
                        {
                            "status": "waiting_for_approval",
                            "attempt_count": result.attempts,
                            "tool_calls_json": result.tool_calls,
                            "output_payload": pending.get("partial_output"),
                        },
                    )
                    await repo.insert_approval(
                        self.client,
                        {
                            "execution_id": execution["id"],
                            "agent_output_id": plan.existing_output_id,
                            "user_id": execution["user_id"],
                            "checkpoint_id": checkpoint_id,
                            "action_type": "sensitive_tool_call",
                            "action_summary": (
                                f"Approve '{plan.agent.name}' calling sensitive tool '{pending['tool_key']}'"
                            ),
                            "proposed_payload": {
                                "step_key": plan.step_key,
                                "tool_key": pending["tool_key"],
                                "arguments": pending["arguments"],
                            },
                            "consequences_summary": pending.get(
                                "reason", "External side-effecting tool invocation."
                            ),
                            "status": "pending",
                            "expires_at": (datetime.now(UTC) + timedelta(hours=24)).isoformat(),
                        },
                    )
                    await repo.update_execution(
                        self.client,
                        execution["id"],
                        {
                            "status": "waiting_for_approval",
                            "total_input_tokens": new_in_total,
                            "total_output_tokens": new_out_total,
                            "total_estimated_cost_usd": str(new_cost_total),
                            "tool_call_count": new_tool_count,
                        },
                    )
                    await self._log(
                        execution,
                        event_type="approval_required",
                        level="warning",
                        actor_type="agent",
                        actor_id=plan.agent.name,
                        message=(f"Paused for human approval before tool '{pending['tool_key']}'."),
                        payload={"step_key": plan.step_key, "tool_key": pending["tool_key"]},
                    )
                    return {
                        "halted_for_approval": True,
                        "halted_reason": f"Waiting approval for tool '{pending['tool_key']}'",
                    }

                completed_at = datetime.now(UTC)
                duration_ms = int((completed_at - t_start).total_seconds() * 1000)
                await repo.update_agent_output(
                    self.client,
                    plan.existing_output_id,
                    {
                        "status": "completed",
                        "attempt_count": result.attempts,
                        "tool_calls_json": result.tool_calls,
                        "output_payload": result.output_payload,
                        "completed_at": completed_at.isoformat(),
                        "duration_ms": duration_ms,
                    },
                )
                await repo.update_execution(
                    self.client,
                    execution["id"],
                    {
                        "step_count": int(latest_exec.get("step_count") or 0) + 1,
                        "tool_call_count": new_tool_count,
                        "total_input_tokens": new_in_total,
                        "total_output_tokens": new_out_total,
                        "total_estimated_cost_usd": str(new_cost_total),
                    },
                )
                await self._log(
                    execution,
                    event_type="task_completed",
                    actor_type="agent" if plan.agent else "system",
                    actor_id=actor_label,
                    message=f"{actor_label} completed '{plan.title}' in {duration_ms}ms.",
                    payload={
                        "step_key": plan.step_key,
                        "duration_ms": duration_ms,
                        "input_tokens": result.input_tokens,
                        "output_tokens": result.output_tokens,
                    },
                )
                return {
                    "step_results": {plan.step_key: result.output_payload},
                    "completed_steps": [plan.step_key],
                }

            return _node

        for plan in plans:
            graph_builder.add_node(plan.step_key, await make_node(plan))

        roots = [p.step_key for p in plans if not p.depends_on]
        for r in roots:
            graph_builder.add_edge(START, r)

        has_dependents: set[str] = set()
        for plan in plans:
            for dep in plan.depends_on:
                graph_builder.add_edge(dep, plan.step_key)
                has_dependents.add(dep)

        leaves = [p.step_key for p in plans if p.step_key not in has_dependents]
        for leaf in leaves:
            graph_builder.add_edge(leaf, END)

        seed_trig: dict[str, Any] = {}
        if isinstance(execution.get("final_output"), dict) and isinstance(
            execution["final_output"].get("trigger_input"), dict
        ):
            seed_trig = execution["final_output"]["trigger_input"]
        elif isinstance(execution.get("input_payload"), dict) and isinstance(
            execution["input_payload"].get("initial_input"), dict
        ):
            seed_trig = execution["input_payload"]["initial_input"]

        compiled = graph_builder.compile(checkpointer=MemorySaver())
        initial_state: WorkflowGraphState = {
            "execution_id": execution["id"],
            "objective": execution["objective"],
            "trigger_input": seed_trig,
            "step_results": {
                p.step_key: p.precomputed_output
                for p in plans
                if p.already_completed and p.precomputed_output is not None
            },
            "completed_steps": [p.step_key for p in plans if p.already_completed],
            "skipped_steps": [],
            "halted_for_approval": False,
            "halted_reason": None,
            "cancelled": False,
        }

        try:
            final_state = await compiled.ainvoke(
                initial_state,
                config={"configurable": {"thread_id": execution["id"]}},
            )
            latest = await repo.get_execution_by_id(self.client, execution_id) or execution

            if final_state.get("cancelled") or latest.get("cancel_requested"):
                latest = await repo.update_execution(
                    self.client,
                    execution["id"],
                    {"status": "cancelled", "completed_at": datetime.now(UTC).isoformat()},
                )
                await self._log(
                    latest,
                    event_type="execution_cancelled",
                    level="warning",
                    message="Execution cancelled by user request.",
                )
            elif (
                final_state.get("halted_for_approval")
                or latest.get("status") == "waiting_for_approval"
            ):
                latest = await repo.update_execution(
                    self.client, execution["id"], {"status": "waiting_for_approval"}
                )
            else:
                step_results = dict(final_state.get("step_results", {}))
                latest = await self._maybe_run_bounded_revision(latest, plans, step_results)

                fresh_outputs = await repo.list_agent_outputs(self.client, execution["id"])
                wf_name: str | None = None
                if execution.get("workflow_id"):
                    try:
                        wf_obj = await repo.get_owned_workflow(
                            self.client, UUID(execution["user_id"]), UUID(execution["workflow_id"])
                        )
                        wf_name = wf_obj.get("name")
                    except Exception:
                        wf_name = None

                completed_ts = datetime.now(UTC).isoformat()
                rich_report = build_canonical_rich_report(
                    objective=execution["objective"],
                    final_output={"steps": step_results},
                    agent_outputs=fresh_outputs,
                    workflow_name=wf_name,
                    execution_id=str(execution["id"]),
                    generated_at=completed_ts,
                )

                # Separate Writer / primary deliverable from Reviewer audit feedback
                writer_plan = next(
                    (
                        p
                        for p in reversed(plans)
                        if p.agent is not None
                        and p.agent.role.strip().lower()
                        in {"writer", "editor", "synthesizer", "reporter"}
                    ),
                    None,
                )
                fallback_plan = plans[-1]
                primary_plan = writer_plan or fallback_plan
                primary_data = step_results.get(primary_plan.step_key, {})
                deliverable_text = (
                    primary_data.get("deliverable")
                    or step_results.get(fallback_plan.step_key, {}).get("deliverable")
                    or ""
                )

                final_output = {
                    "primary_step_key": primary_plan.step_key,
                    "title": rich_report.title,
                    "summary": rich_report.executive_summary
                    or primary_data.get("summary", "Workflow completed."),
                    "deliverable": deliverable_text,
                    "key_findings": rich_report.key_findings,
                    "recommendations": rich_report.recommendations,
                    "review": rich_report.review.model_dump(mode="json")
                    if rich_report.review
                    else None,
                    "sources": [s.model_dump(mode="json") for s in rich_report.sources],
                    "rich_report": rich_report.model_dump(mode="json"),
                    "steps": step_results,
                }
                latest = await repo.update_execution(
                    self.client,
                    execution["id"],
                    {
                        "status": "completed",
                        "final_output": final_output,
                        "completed_at": completed_ts,
                    },
                )
                await self._log(
                    latest,
                    event_type="execution_completed",
                    message="All workflow steps completed successfully.",
                    payload={
                        "total_input_tokens": latest.get("total_input_tokens"),
                        "total_output_tokens": latest.get("total_output_tokens"),
                        "estimated_cost_usd": str(latest.get("total_estimated_cost_usd")),
                    },
                )
            return latest
        except BudgetExceededError as exc:
            latest = await repo.update_execution(
                self.client,
                execution["id"],
                {
                    "status": "failed",
                    "error_code": exc.code,
                    "error_message": exc.message,
                    "completed_at": datetime.now(UTC).isoformat(),
                },
            )
            await self._log(
                latest, event_type="execution_failed", level="error", message=exc.message
            )
            return latest
        except ConfigurationError:
            raise
        except Exception as exc:
            logger.exception(
                "Workflow execution failed", extra={"extra_fields": {"error": str(exc)}}
            )
            latest = await repo.update_execution(
                self.client,
                execution["id"],
                {
                    "status": "failed",
                    "error_code": "EXECUTION_ERROR",
                    "error_message": str(exc)[:1000],
                    "completed_at": datetime.now(UTC).isoformat(),
                },
            )
            await self._log(
                latest,
                event_type="execution_failed",
                level="error",
                message=f"Execution failed: {exc}",
            )
            return latest

    async def _persist_lead_from_step(
        self, execution: dict[str, Any], logic_res: dict[str, Any]
    ) -> None:
        """Persist or deduplicate a scored lead record into business_leads."""
        try:
            normalized = normalize_lead_payload(logic_res.get("normalized_lead") or logic_res)
            dedup_hash = compute_lead_dedup_hash(execution["user_id"], normalized)
            existing = await sb_exec(
                lambda: (
                    self.client.table("business_leads")
                    .select("id")
                    .eq("user_id", execution["user_id"])
                    .eq("dedup_hash", dedup_hash)
                    .limit(1)
                    .execute()
                )
            )
            score_val = int(logic_res.get("lead_score") or logic_res.get("score") or 0)
            cat_val = str(
                logic_res.get("lead_category")
                or logic_res.get("category")
                or logic_res.get("selected_branch")
                or "Cold"
            )
            if cat_val not in ("Hot", "Warm", "Cold"):
                cat_val = "Cold"
            row_payload = {
                "user_id": execution["user_id"],
                "workflow_id": execution.get("workflow_id"),
                "execution_id": execution["id"],
                "source": str(
                    (logic_res.get("raw_payload") or {}).get("source")
                    or normalized.get("raw_payload", {}).get("source")
                    or "google_forms"
                ),
                "dedup_hash": dedup_hash,
                "customer_name": normalized.get("customer_name") or "",
                "company_name": normalized.get("company_name") or "",
                "email": normalized.get("email") or "",
                "phone": normalized.get("phone") or "",
                "product_requirement": normalized.get("product_requirement") or "",
                "quantity": normalized.get("quantity"),
                "budget": normalized.get("budget"),
                "delivery_date": normalized.get("delivery_date"),
                "additional_notes": normalized.get("additional_notes") or "",
                "lead_score": score_val,
                "lead_category": cat_val,
                "lead_status": "new",
                "email_sent": False,
                "explanation": str(logic_res.get("explanation") or ""),
                "raw_payload": normalized.get("raw_payload") or logic_res,
                "score_breakdown": logic_res.get("score_breakdown")
                or logic_res.get("breakdown")
                or {},
            }
            if existing.data:
                lead_id = existing.data[0]["id"]
                await sb_exec(
                    lambda: (
                        self.client.table("business_leads")
                        .update(row_payload)
                        .eq("id", lead_id)
                        .execute()
                    )
                )
            else:
                await sb_exec(
                    lambda: self.client.table("business_leads").insert(row_payload).execute()
                )
        except Exception as exc:
            logger.warning(
                "Non-fatal error persisting business lead",
                extra={"extra_fields": {"error": str(exc)}},
            )

    async def _mark_execution_lead_emailed(
        self, execution_id: str, email_cfg: dict[str, Any]
    ) -> None:
        """Update execution's linked lead status to contacted after Gmail send."""
        try:
            existing = await sb_exec(
                lambda: (
                    self.client.table("business_leads")
                    .select("id")
                    .eq("execution_id", execution_id)
                    .limit(1)
                    .execute()
                )
            )
            if existing.data:
                lead_id = existing.data[0]["id"]
                await sb_exec(
                    lambda: (
                        self.client.table("business_leads")
                        .update(
                            {
                                "lead_status": "contacted",
                                "email_sent": True,
                                "email_draft": str(email_cfg.get("body") or ""),
                                "updated_at": datetime.now(UTC).isoformat(),
                            }
                        )
                        .eq("id", lead_id)
                        .execute()
                    )
                )
        except Exception as exc:
            logger.warning(
                "Non-fatal error updating emailed lead status",
                extra={"extra_fields": {"error": str(exc)}},
            )
