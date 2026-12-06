"""Application services using Supabase repository for CRUD, versioning, approvals, and analytics."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

from supabase import Client

from app.core.config import get_settings
from app.core.exceptions import ConflictError, ValidationError
from app.core.supabase_client import sb_exec
from app.orchestration.validator import validate_workflow_dag
from app.repositories import supabase_repo as repo
from app.schemas.agents import AgentCreate, AgentResponse, AgentToolRef, AgentUpdate
from app.schemas.analytics import (
    AnalyticsOverviewResponse,
    AnalyticsUsageResponse,
    DailyUsagePoint,
    ModelUsageBreakdown,
)
from app.schemas.approvals import ApprovalDecisionRequest
from app.schemas.executions import ExecutionCreate
from app.schemas.workflows import (
    WorkflowCreate,
    WorkflowResponse,
    WorkflowStepInput,
    WorkflowStepResponse,
    WorkflowUpdate,
)


def serialize_agent(row: dict[str, Any]) -> AgentResponse:
    """Convert Supabase agent dict into AgentResponse."""
    tools = [AgentToolRef.model_validate(t) for t in (row.get("tools") or [])]
    return AgentResponse(
        id=UUID(row["id"]),
        user_id=UUID(row["user_id"]) if row.get("user_id") else None,
        name=row["name"],
        role=row["role"],
        description=row.get("description") or "",
        system_instructions=row["system_instructions"],
        provider=row["provider"],
        model_name=row["model_name"],
        model_params=row.get("model_params") or {},
        timeout_seconds=int(row["timeout_seconds"]),
        max_retries=int(row["max_retries"]),
        is_active=bool(row["is_active"]),
        is_template=bool(row.get("is_template", False)),
        is_demo=bool(row.get("is_demo", False)),
        tools=tools,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def serialize_workflow(row: dict[str, Any]) -> WorkflowResponse:
    """Convert Supabase workflow dict + steps into WorkflowResponse."""
    steps = [
        WorkflowStepResponse(
            id=UUID(s["id"]),
            workflow_id=UUID(s["workflow_id"]),
            step_key=s["step_key"],
            title=s["title"],
            node_type=str(s.get("node_type") or "ai.agent"),
            agent_id=UUID(s["agent_id"]) if s.get("agent_id") else None,
            agent_name=s.get("agent_name"),
            agent_role=s.get("agent_role"),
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
            created_at=s["created_at"],
        )
        for s in sorted(row.get("steps") or [], key=lambda item: item.get("step_order", 0))
    ]
    return WorkflowResponse(
        id=UUID(row["id"]),
        user_id=UUID(row["user_id"]) if row.get("user_id") else None,
        name=row["name"],
        description=row.get("description") or "",
        mode=row["mode"],
        is_active=bool(row.get("is_active", True)),
        category=str(row.get("category") or "general"),
        tags=list(row.get("tags") or []),
        current_version_id=UUID(row["current_version_id"])
        if row.get("current_version_id")
        else None,
        is_archived=bool(row.get("is_archived", False)),
        is_demo=bool(row.get("is_demo", False)),
        steps=steps,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


async def create_agent(client: Client, user_id: UUID, payload: AgentCreate) -> AgentResponse:
    data = payload.model_dump(exclude={"tool_keys"})
    row = await repo.create_agent(client, user_id, data, payload.tool_keys)
    return serialize_agent(row)


async def update_agent(
    client: Client, user_id: UUID, agent_id: UUID, payload: AgentUpdate
) -> AgentResponse:
    data = payload.model_dump(exclude_unset=True)
    tool_keys = data.pop("tool_keys", None)
    row = await repo.update_agent(client, user_id, agent_id, data, tool_keys)
    return serialize_agent(row)


async def _validate_step_agents(
    client: Client, user_id: UUID, steps: list[WorkflowStepInput]
) -> dict[str, dict[str, Any]]:
    ai_steps = [s for s in steps if str(s.node_type or "ai.agent").startswith("ai.")]
    if any(s.agent_id is None for s in ai_steps):
        raise ValidationError("Every AI Agent step must be assigned to an active agent.")
    agent_ids = list({str(s.agent_id) for s in steps if s.agent_id is not None})
    if not agent_ids:
        return {}
    res = await sb_exec(
        lambda: (
            client.table("agents")
            .select("*")
            .eq("user_id", str(user_id))
            .in_("id", agent_ids)
            .execute()
        )
    )
    found = {a["id"]: a for a in (res.data or [])}
    missing = [aid for aid in agent_ids if aid not in found]
    if missing:
        raise ValidationError(f"Agents not found or not owned by user: {', '.join(missing)}")
    return found


def _build_step_row(
    workflow_id: str,
    version_id: str,
    user_id: UUID,
    s: WorkflowStepInput,
    idx: int,
) -> dict[str, Any]:
    return {
        "workflow_id": workflow_id,
        "workflow_version_id": version_id,
        "user_id": str(user_id),
        "step_key": s.step_key,
        "title": s.title,
        "node_type": s.node_type or "ai.agent",
        "agent_id": str(s.agent_id) if s.agent_id else None,
        "step_order": idx,
        "depends_on": s.depends_on,
        "edge_metadata": s.edge_metadata,
        "config_json": s.config_json,
        "instructions_override": s.instructions_override,
        "requires_approval": s.requires_approval,
        "error_policy": s.error_policy,
        "timeout_seconds": s.timeout_seconds,
        "position_x": s.position_x,
        "position_y": s.position_y,
    }


async def _publish_workflow_version(
    client: Client,
    workflow_id: str,
    user_id: UUID,
    steps: list[WorkflowStepInput],
    agent_map: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    ver_res = await sb_exec(
        lambda: (
            client.table("workflow_versions")
            .select("version_number")
            .eq("workflow_id", workflow_id)
            .order("version_number", desc=True)
            .limit(1)
            .execute()
        )
    )
    next_ver = int(ver_res.data[0]["version_number"]) + 1 if ver_res.data else 1

    nodes_json = [
        {
            "id": s.step_key,
            "label": s.title,
            "node_type": s.node_type or "ai.agent",
            "agent_id": str(s.agent_id) if s.agent_id else None,
            "agent_name": agent_map.get(str(s.agent_id), {}).get("name", "") if s.agent_id else "",
            "config_json": s.config_json,
            "position": {"x": s.position_x, "y": s.position_y},
        }
        for s in steps
    ]
    edges_json = [
        {
            "id": f"{dep}->{s.step_key}",
            "source": dep,
            "target": s.step_key,
            "source_handle": next(
                (
                    em.get("source_handle")
                    for em in (s.edge_metadata or [])
                    if isinstance(em, dict) and em.get("source") == dep
                ),
                None,
            ),
        }
        for s in steps
        for dep in s.depends_on
    ]
    snapshots = {
        aid: {
            "id": ag["id"],
            "name": ag["name"],
            "role": ag["role"],
            "model_name": ag["model_name"],
        }
        for aid, ag in agent_map.items()
    }
    v_hash = hashlib.sha256(
        json.dumps({"nodes": nodes_json, "edges": edges_json}, sort_keys=True).encode()
    ).hexdigest()

    created = await sb_exec(
        lambda: (
            client.table("workflow_versions")
            .insert(
                {
                    "workflow_id": workflow_id,
                    "user_id": str(user_id),
                    "version_number": next_ver,
                    "nodes_json": nodes_json,
                    "edges_json": edges_json,
                    "agent_snapshots_json": snapshots,
                    "validation_hash": v_hash,
                    "is_published": True,
                }
            )
            .execute()
        )
    )
    ver = created.data[0]
    await sb_exec(
        lambda: (
            client.table("workflows")
            .update({"current_version_id": ver["id"]})
            .eq("id", workflow_id)
            .execute()
        )
    )
    return ver


async def create_workflow(
    client: Client, user_id: UUID, payload: WorkflowCreate
) -> WorkflowResponse:
    ordered_steps = validate_workflow_dag(payload.steps) if payload.steps else []
    agent_map = await _validate_step_agents(client, user_id, ordered_steps) if ordered_steps else {}

    wf_insert = {
        "user_id": str(user_id),
        "name": payload.name,
        "description": payload.description,
        "mode": payload.mode,
        "is_active": payload.is_active,
        "category": payload.category,
        "tags": payload.tags,
    }
    wf_res = await sb_exec(lambda: client.table("workflows").insert(wf_insert).execute())
    wf = wf_res.data[0]

    version_id: str | None = None
    if ordered_steps:
        ver = await _publish_workflow_version(client, wf["id"], user_id, ordered_steps, agent_map)
        version_id = ver["id"]

        step_rows = [
            _build_step_row(wf["id"], version_id, user_id, s, idx)
            for idx, s in enumerate(ordered_steps)
        ]
        await sb_exec(lambda: client.table("workflow_steps").insert(step_rows).execute())

    full = await repo.get_owned_workflow(client, user_id, UUID(wf["id"]))
    return serialize_workflow(full)


async def update_workflow(
    client: Client, user_id: UUID, workflow_id: UUID, payload: WorkflowUpdate
) -> WorkflowResponse:
    await repo.get_owned_workflow(client, user_id, workflow_id)
    updates: dict[str, Any] = {}
    if payload.name is not None:
        updates["name"] = payload.name
    if payload.description is not None:
        updates["description"] = payload.description
    if payload.mode is not None:
        updates["mode"] = payload.mode
    if payload.is_active is not None:
        updates["is_active"] = payload.is_active
    if payload.category is not None:
        updates["category"] = payload.category
    if payload.tags is not None:
        updates["tags"] = payload.tags
    if payload.is_archived is not None:
        updates["is_archived"] = payload.is_archived

    if updates:
        await sb_exec(
            lambda: (
                client.table("workflows")
                .update(updates)
                .eq("id", str(workflow_id))
                .eq("user_id", str(user_id))
                .execute()
            )
        )

    if payload.steps is not None:
        ordered_steps = validate_workflow_dag(payload.steps)
        agent_map = await _validate_step_agents(client, user_id, ordered_steps)
        ver = await _publish_workflow_version(
            client, str(workflow_id), user_id, ordered_steps, agent_map
        )
        await sb_exec(
            lambda: (
                client.table("workflow_steps")
                .delete()
                .eq("workflow_id", str(workflow_id))
                .execute()
            )
        )
        step_rows = [
            _build_step_row(str(workflow_id), ver["id"], user_id, s, idx)
            for idx, s in enumerate(ordered_steps)
        ]
        await sb_exec(lambda: client.table("workflow_steps").insert(step_rows).execute())

    full = await repo.get_owned_workflow(client, user_id, workflow_id)
    return serialize_workflow(full)


async def queue_execution(
    client: Client, user_id: UUID, payload: ExecutionCreate
) -> dict[str, Any]:
    settings = get_settings()
    if payload.idempotency_key:
        existing_res = await sb_exec(
            lambda: (
                client.table("executions")
                .select("*")
                .eq("user_id", str(user_id))
                .eq("idempotency_key", payload.idempotency_key)
                .limit(1)
                .execute()
            )
        )
        if existing_res.data:
            return existing_res.data[0]

    if payload.workflow_id is None:
        raise ValidationError("Select a workflow to execute.")
    wf = await repo.get_owned_workflow(client, user_id, payload.workflow_id)
    if not wf.get("steps"):
        raise ValidationError("Selected workflow has no steps configured.")

    ex_insert: dict[str, Any] = {
        "user_id": str(user_id),
        "workflow_id": wf["id"],
        "workflow_version_id": wf.get("current_version_id"),
        "objective": payload.objective,
        "status": "queued",
        "idempotency_key": payload.idempotency_key,
        "token_budget": payload.token_budget or settings.default_workflow_token_budget,
    }
    if payload.initial_input:
        ex_insert["final_output"] = {"trigger_input": payload.initial_input}

    ex_res = await sb_exec(lambda: client.table("executions").insert(ex_insert).execute())
    execution = ex_res.data[0]
    await repo.append_execution_log(
        client,
        {
            "execution_id": execution["id"],
            "user_id": str(user_id),
            "sequence_no": 1,
            "level": "info",
            "event_type": "execution_queued",
            "actor_type": "user",
            "actor_id": str(user_id),
            "message": f"Queued execution for workflow '{wf['name']}'.",
            "payload": {"workflow_id": wf["id"]},
        },
    )
    return execution


async def decide_approval(
    client: Client,
    user_id: UUID,
    approval_id: UUID,
    payload: ApprovalDecisionRequest,
) -> dict[str, Any]:
    approval = await repo.get_owned_approval(client, user_id, approval_id)
    if approval["status"] != "pending":
        raise ConflictError(f"Approval request is already '{approval['status']}'.")

    exp_str = approval.get("expires_at")
    if exp_str:
        try:
            exp_dt = datetime.fromisoformat(str(exp_str).replace("Z", "+00:00"))
            if datetime.now(UTC) > exp_dt:
                await repo.update_approval(client, str(approval_id), {"status": "expired"})
                raise ConflictError("Approval request has expired.")
        except ConflictError:
            raise
        except ValueError:
            pass

    now_iso = datetime.now(UTC).isoformat()
    new_status = "approved" if payload.decision == "approve" else "rejected"
    proposed = dict(approval.get("proposed_payload") or {})
    if new_status == "approved" and payload.edited_payload is not None:
        proposed = {**proposed, **payload.edited_payload, "edited_by_human": True}
    payload_hash = hashlib.sha256(
        json.dumps(proposed, sort_keys=True, default=str).encode("utf-8")
    ).hexdigest()
    proposed["approved_payload_hash"] = payload_hash

    updated = await repo.update_approval(
        client,
        str(approval_id),
        {
            "status": new_status,
            "proposed_payload": proposed,
            "decision_note": payload.note,
            "decided_by": str(user_id),
            "decided_at": now_iso,
        },
    )

    execution = await repo.get_owned_execution(client, user_id, UUID(approval["execution_id"]))
    next_seq = (await repo.get_max_log_sequence(client, execution["id"])) + 1

    if new_status == "approved":
        if execution["status"] == "waiting_for_approval":
            await repo.update_execution(
                client,
                execution["id"],
                {"status": "queued", "locked_by": None, "locked_until": None},
            )
        await repo.append_execution_log(
            client,
            {
                "execution_id": execution["id"],
                "user_id": str(user_id),
                "sequence_no": next_seq,
                "level": "info",
                "event_type": "approval_resolved",
                "actor_type": "user",
                "actor_id": str(user_id),
                "message": f"Human approval granted for '{approval['action_summary']}'. Execution re-queued.",
                "payload": {"approval_id": approval["id"], "decision": "approved"},
            },
        )
    else:
        reason = payload.note or "Rejected by human reviewer."
        await repo.update_execution(
            client,
            execution["id"],
            {
                "status": "failed",
                "error_code": "APPROVAL_REJECTED",
                "error_message": reason,
                "completed_at": now_iso,
            },
        )
        if approval.get("agent_output_id"):
            await repo.update_agent_output(
                client,
                approval["agent_output_id"],
                {"status": "failed", "error_message": reason, "completed_at": now_iso},
            )
        await repo.append_execution_log(
            client,
            {
                "execution_id": execution["id"],
                "user_id": str(user_id),
                "sequence_no": next_seq,
                "level": "warning",
                "event_type": "approval_resolved",
                "actor_type": "user",
                "actor_id": str(user_id),
                "message": f"Human approval rejected: {reason}",
                "payload": {"approval_id": approval["id"], "decision": "rejected"},
            },
        )

    return updated


async def get_analytics_overview(client: Client, user_id: UUID) -> AnalyticsOverviewResponse:
    wf_res = await sb_exec(
        lambda: (
            client.table("workflows")
            .select("id", count="exact")
            .eq("user_id", str(user_id))
            .eq("is_archived", False)
            .execute()
        )
    )
    ag_res = await sb_exec(
        lambda: client.table("agents").select("id, is_active").eq("user_id", str(user_id)).execute()
    )
    ex_res = await sb_exec(
        lambda: (
            client.table("executions")
            .select(
                "status, started_at, completed_at, total_input_tokens, total_output_tokens, total_estimated_cost_usd"
            )
            .eq("user_id", str(user_id))
            .execute()
        )
    )
    app_res = await sb_exec(
        lambda: (
            client.table("approval_requests")
            .select("id", count="exact")
            .eq("user_id", str(user_id))
            .eq("status", "pending")
            .execute()
        )
    )

    agents = ag_res.data or []
    executions = ex_res.data or []

    active_executions = sum(
        1
        for e in executions
        if e["status"] in {"pending", "queued", "running", "retrying", "waiting_for_approval"}
    )
    completed_executions = sum(1 for e in executions if e["status"] == "completed")
    failed_executions = sum(1 for e in executions if e["status"] == "failed")
    terminal = completed_executions + failed_executions
    success_rate = round((completed_executions / terminal) * 100.0, 1) if terminal > 0 else 0.0

    durations: list[float] = []
    for e in executions:
        if e.get("started_at") and e.get("completed_at"):
            start_dt = datetime.fromisoformat(str(e["started_at"]).replace("Z", "+00:00"))
            end_dt = datetime.fromisoformat(str(e["completed_at"]).replace("Z", "+00:00"))
            durations.append((end_dt - start_dt).total_seconds() * 1000.0)
    avg_duration_ms = round(sum(durations) / len(durations), 1) if durations else 0.0

    return AnalyticsOverviewResponse(
        total_workflows=int(wf_res.count if wf_res.count is not None else len(wf_res.data or [])),
        total_agents=len(agents),
        active_agents=sum(1 for a in agents if a.get("is_active")),
        total_executions=len(executions),
        active_executions=active_executions,
        completed_executions=completed_executions,
        failed_executions=failed_executions,
        waiting_approvals=int(
            app_res.count if app_res.count is not None else len(app_res.data or [])
        ),
        success_rate=success_rate,
        avg_duration_ms=avg_duration_ms,
        total_input_tokens=sum(int(e.get("total_input_tokens") or 0) for e in executions),
        total_output_tokens=sum(int(e.get("total_output_tokens") or 0) for e in executions),
        total_estimated_cost_usd=sum(
            (Decimal(str(e.get("total_estimated_cost_usd") or "0")) for e in executions),
            Decimal("0"),
        ),
    )


async def get_analytics_usage(
    client: Client, user_id: UUID, days: int = 30
) -> AnalyticsUsageResponse:
    since_iso = (datetime.now(UTC) - timedelta(days=days)).isoformat()
    usage_res = await sb_exec(
        lambda: (
            client.table("model_usage")
            .select("*")
            .eq("user_id", str(user_id))
            .gte("created_at", since_iso)
            .execute()
        )
    )
    exec_res = await sb_exec(
        lambda: (
            client.table("executions")
            .select("created_at")
            .eq("user_id", str(user_id))
            .gte("created_at", since_iso)
            .execute()
        )
    )

    daily_map: dict[str, DailyUsagePoint] = {}
    for ex in exec_res.data or []:
        d = (
            datetime.fromisoformat(str(ex["created_at"]).replace("Z", "+00:00"))
            .astimezone(UTC)
            .strftime("%Y-%m-%d")
        )
        pt = daily_map.get(
            d,
            DailyUsagePoint(
                date=d,
                executions=0,
                input_tokens=0,
                output_tokens=0,
                estimated_cost_usd=Decimal("0"),
            ),
        )
        pt.executions += 1
        daily_map[d] = pt

    model_map: dict[tuple[str, str], ModelUsageBreakdown] = {}
    for r in usage_res.data or []:
        d = (
            datetime.fromisoformat(str(r["created_at"]).replace("Z", "+00:00"))
            .astimezone(UTC)
            .strftime("%Y-%m-%d")
        )
        pt = daily_map.get(
            d,
            DailyUsagePoint(
                date=d,
                executions=0,
                input_tokens=0,
                output_tokens=0,
                estimated_cost_usd=Decimal("0"),
            ),
        )
        pt.input_tokens += int(r.get("input_tokens") or 0)
        pt.output_tokens += int(r.get("output_tokens") or 0)
        pt.estimated_cost_usd += Decimal(str(r.get("estimated_cost_usd") or "0"))
        daily_map[d] = pt

        mkey = (r["provider"], r["model_name"])
        mb = model_map.get(
            mkey,
            ModelUsageBreakdown(
                provider=r["provider"],
                model_name=r["model_name"],
                calls=0,
                input_tokens=0,
                output_tokens=0,
                estimated_cost_usd=Decimal("0"),
            ),
        )
        mb.calls += 1
        mb.input_tokens += int(r.get("input_tokens") or 0)
        mb.output_tokens += int(r.get("output_tokens") or 0)
        mb.estimated_cost_usd += Decimal(str(r.get("estimated_cost_usd") or "0"))
        model_map[mkey] = mb

    return AnalyticsUsageResponse(
        days=days,
        daily=sorted(daily_map.values(), key=lambda x: x.date),
        by_model=sorted(model_map.values(), key=lambda x: x.estimated_cost_usd, reverse=True),
    )
