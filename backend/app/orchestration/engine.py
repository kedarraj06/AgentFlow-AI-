"""LangGraph-powered multi-agent workflow orchestration engine backed by Supabase client."""

from __future__ import annotations

import operator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Any, TypedDict
from uuid import UUID

from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, START, StateGraph
from supabase import Client

from app.agents.runner import AgentRunner, AgentRuntimeConfig
from app.core.config import Settings, get_settings
from app.core.exceptions import BudgetExceededError, ConfigurationError, ValidationError
from app.core.logging import execution_id_ctx, get_logger
from app.core.supabase_client import sb_exec
from app.orchestration.validator import validate_workflow_dag
from app.providers.base import BaseLLMProvider
from app.providers.gemini import GeminiProvider
from app.repositories import supabase_repo as repo
from app.schemas.workflows import WorkflowStepInput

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
    step_results: Annotated[dict[str, dict[str, Any]], merge_step_results]
    completed_steps: Annotated[list[str], operator.add]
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
    agent: AgentRuntimeConfig
    existing_output_id: str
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
                    agent_id=UUID(s["agent_id"]) if s.get("agent_id") else None,
                    step_order=int(s["step_order"]),
                    depends_on=list(s.get("depends_on") or []),
                    instructions_override=s.get("instructions_override"),
                    requires_approval=bool(s.get("requires_approval", False)),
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

        plans: list[StepExecutionPlan] = []
        for vs in validated:
            if vs.agent_id is None:
                raise ValidationError(f"Step '{vs.step_key}' references missing agent.")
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

            existing_out = existing_outputs.get(vs.step_key)
            if existing_out is None:
                existing_out = await repo.insert_agent_output(
                    self.client,
                    {
                        "execution_id": execution["id"],
                        "user_id": execution["user_id"],
                        "step_key": vs.step_key,
                        "agent_id": agent_obj["id"],
                        "agent_name_snapshot": agent_obj["name"],
                        "agent_role_snapshot": agent_obj["role"],
                        "title": vs.title,
                        "status": "pending",
                        "depends_on": vs.depends_on,
                    },
                )

            approved_req = approved_by_output.get(existing_out["id"])
            plans.append(
                StepExecutionPlan(
                    step_key=vs.step_key,
                    title=vs.title,
                    depends_on=vs.depends_on,
                    instructions_override=vs.instructions_override,
                    requires_approval=vs.requires_approval and approved_req is None,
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

                if plan.requires_approval:
                    checkpoint_id = f"{execution['id']}:{plan.step_key}:pre_step"
                    await repo.update_agent_output(
                        self.client, plan.existing_output_id, {"status": "waiting_for_approval"}
                    )
                    await repo.insert_approval(
                        self.client,
                        {
                            "execution_id": execution["id"],
                            "agent_output_id": plan.existing_output_id,
                            "user_id": execution["user_id"],
                            "checkpoint_id": checkpoint_id,
                            "action_type": "step_execution",
                            "action_summary": f"Approve execution of step '{plan.title}' ({plan.agent.name})",
                            "proposed_payload": {
                                "step_key": plan.step_key,
                                "agent_name": plan.agent.name,
                                "upstream_keys": list(state.get("step_results", {}).keys()),
                            },
                            "consequences_summary": (
                                f"Agent '{plan.agent.name}' will execute '{plan.title}' using model "
                                f"'{plan.agent.model_name}' and configured tools."
                            ),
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
                        actor_id=plan.agent.name,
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

                upstream = {
                    dep: state["step_results"].get(dep)
                    for dep in plan.depends_on
                    if dep in state.get("step_results", {})
                }
                if not upstream and state.get("step_results"):
                    upstream = state["step_results"]

                await repo.update_agent_output(
                    self.client,
                    plan.existing_output_id,
                    {
                        "status": "running",
                        "started_at": datetime.now(UTC).isoformat(),
                        "input_payload": {
                            "objective": execution["objective"],
                            "upstream_context": upstream,
                        },
                    },
                )
                await self._log(
                    execution,
                    event_type="task_started",
                    actor_type="agent",
                    actor_id=plan.agent.name,
                    message=f"{plan.agent.name} started '{plan.title}'.",
                    payload={"step_key": plan.step_key, "model": plan.agent.model_name},
                )

                approved_tool = (
                    plan.approved_payload
                    if plan.approved_payload and plan.approved_payload.get("tool_key")
                    else None
                )

                t_start = datetime.now(UTC)
                result = await self.runner.run_step(
                    agent=plan.agent,
                    objective=execution["objective"],
                    step_title=plan.title,
                    instructions_override=plan.instructions_override,
                    upstream_outputs=upstream,
                    approved_tool_call=approved_tool,
                    max_tool_calls_remaining=max(
                        0,
                        self.settings.max_tool_calls - int(cur_exec.get("tool_call_count") or 0),
                    ),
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
                    actor_type="agent",
                    actor_id=plan.agent.name,
                    message=f"{plan.agent.name} completed '{plan.title}' in {duration_ms}ms.",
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

        compiled = graph_builder.compile(checkpointer=MemorySaver())
        initial_state: WorkflowGraphState = {
            "execution_id": execution["id"],
            "objective": execution["objective"],
            "step_results": {
                p.step_key: p.precomputed_output
                for p in plans
                if p.already_completed and p.precomputed_output is not None
            },
            "completed_steps": [p.step_key for p in plans if p.already_completed],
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
                last_key = plans[-1].step_key
                step_results = final_state.get("step_results", {})
                final_step_data = step_results.get(last_key, {})
                final_output = {
                    "summary": final_step_data.get("summary", "Workflow completed."),
                    "deliverable": final_step_data.get("deliverable", ""),
                    "key_findings": final_step_data.get("key_findings", []),
                    "steps": step_results,
                }
                latest = await repo.update_execution(
                    self.client,
                    execution["id"],
                    {
                        "status": "completed",
                        "final_output": final_output,
                        "completed_at": datetime.now(UTC).isoformat(),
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
