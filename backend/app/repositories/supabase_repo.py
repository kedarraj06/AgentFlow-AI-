"""Data access repository backed exclusively by the official supabase-py client."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

from supabase import Client

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.core.supabase_client import sb_exec


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


async def list_active_tools(client: Client) -> list[dict[str, Any]]:
    res = await sb_exec(
        lambda: client.table("tools").select("*").eq("is_active", True).order("name").execute()
    )
    return list(res.data or [])


async def upsert_tool(client: Client, row: dict[str, Any]) -> dict[str, Any]:
    res = await sb_exec(lambda: client.table("tools").upsert(row, on_conflict="key").execute())
    return (res.data or [row])[0]


async def upsert_pricing(client: Client, row: dict[str, Any]) -> dict[str, Any]:
    res = await sb_exec(
        lambda: (
            client.table("model_pricing_configs")
            .upsert(row, on_conflict="provider,model_name")
            .execute()
        )
    )
    return (res.data or [row])[0]


async def get_active_pricing(
    client: Client, provider: str, model_name: str
) -> dict[str, Any] | None:
    res = await sb_exec(
        lambda: (
            client.table("model_pricing_configs")
            .select("*")
            .eq("provider", provider)
            .eq("model_name", model_name)
            .eq("is_active", True)
            .limit(1)
            .execute()
        )
    )
    rows = res.data or []
    return rows[0] if rows else None


async def get_profile(client: Client, user_id: UUID) -> dict[str, Any] | None:
    res = await sb_exec(
        lambda: client.table("profiles").select("*").eq("id", str(user_id)).limit(1).execute()
    )
    rows = res.data or []
    return rows[0] if rows else None


async def insert_profile(client: Client, data: dict[str, Any]) -> dict[str, Any]:
    res = await sb_exec(lambda: client.table("profiles").insert(data).execute())
    return (res.data or [data])[0]


async def update_profile(client: Client, user_id: UUID, updates: dict[str, Any]) -> dict[str, Any]:
    res = await sb_exec(
        lambda: client.table("profiles").update(updates).eq("id", str(user_id)).execute()
    )
    rows = res.data or []
    if not rows:
        raise NotFoundError("Profile not found.")
    return rows[0]


async def _attach_tools_to_agents(
    client: Client, agents: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    if not agents:
        return []
    agent_ids = [a["id"] for a in agents]
    perm_res = await sb_exec(
        lambda: (
            client.table("agent_tool_permissions")
            .select("agent_id, tool_id, requires_approval_override, tools(*)")
            .in_("agent_id", agent_ids)
            .execute()
        )
    )
    by_agent: dict[str, list[dict[str, Any]]] = {aid: [] for aid in agent_ids}
    for row in perm_res.data or []:
        tool_obj = row.get("tools")
        if not tool_obj:
            continue
        by_agent.setdefault(row["agent_id"], []).append(
            {
                "tool_id": tool_obj["id"],
                "key": tool_obj["key"],
                "name": tool_obj["name"],
                "risk_level": tool_obj["risk_level"],
                "requires_approval": tool_obj["requires_approval"],
                "requires_approval_override": row.get("requires_approval_override"),
            }
        )
    for ag in agents:
        ag["tools"] = by_agent.get(ag["id"], [])
    return agents


async def list_agents(
    client: Client,
    user_id: UUID,
    *,
    is_active: bool | None = None,
    search: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], int]:
    def _run():
        q = client.table("agents").select("*", count="exact").eq("user_id", str(user_id))
        if is_active is not None:
            q = q.eq("is_active", is_active)
        if search:
            pat = f"%{search.strip()}%"
            q = q.or_(f"name.ilike.{pat},role.ilike.{pat}")
        return q.order("created_at", desc=True).range(offset, offset + limit - 1).execute()

    res = await sb_exec(_run)
    rows = await _attach_tools_to_agents(client, list(res.data or []))
    total = int(res.count if res.count is not None else len(rows))
    return rows, total


async def get_owned_agent(client: Client, user_id: UUID, agent_id: UUID) -> dict[str, Any]:
    res = await sb_exec(
        lambda: (
            client.table("agents")
            .select("*")
            .eq("id", str(agent_id))
            .eq("user_id", str(user_id))
            .limit(1)
            .execute()
        )
    )
    rows = res.data or []
    if not rows:
        raise NotFoundError("Agent not found.")
    enriched = await _attach_tools_to_agents(client, rows)
    return enriched[0]


async def set_agent_tools(client: Client, agent_id: str, tool_keys: list[str]) -> None:
    await sb_exec(
        lambda: client.table("agent_tool_permissions").delete().eq("agent_id", agent_id).execute()
    )
    if not tool_keys:
        return
    unique_keys = list(dict.fromkeys(tool_keys))
    t_res = await sb_exec(
        lambda: (
            client.table("tools")
            .select("id, key")
            .in_("key", unique_keys)
            .eq("is_active", True)
            .execute()
        )
    )
    found = {row["key"]: row["id"] for row in (t_res.data or [])}
    missing = [k for k in unique_keys if k not in found]
    if missing:
        raise ValidationError(f"Unknown or inactive tools: {', '.join(missing)}")
    perms = [{"agent_id": agent_id, "tool_id": found[k]} for k in unique_keys]
    await sb_exec(lambda: client.table("agent_tool_permissions").insert(perms).execute())


async def create_agent(
    client: Client, user_id: UUID, data: dict[str, Any], tool_keys: list[str]
) -> dict[str, Any]:
    row = {**data, "user_id": str(user_id)}
    res = await sb_exec(lambda: client.table("agents").insert(row).execute())
    created = (res.data or [])[0]
    await set_agent_tools(client, created["id"], tool_keys)
    return await get_owned_agent(client, user_id, UUID(created["id"]))


async def update_agent(
    client: Client,
    user_id: UUID,
    agent_id: UUID,
    updates: dict[str, Any],
    tool_keys: list[str] | None,
) -> dict[str, Any]:
    await get_owned_agent(client, user_id, agent_id)
    if updates:
        await sb_exec(
            lambda: (
                client.table("agents")
                .update(updates)
                .eq("id", str(agent_id))
                .eq("user_id", str(user_id))
                .execute()
            )
        )
    if tool_keys is not None:
        await set_agent_tools(client, str(agent_id), tool_keys)
    return await get_owned_agent(client, user_id, agent_id)


async def delete_agent(client: Client, user_id: UUID, agent_id: UUID) -> None:
    await get_owned_agent(client, user_id, agent_id)
    await sb_exec(
        lambda: (
            client.table("agents")
            .delete()
            .eq("id", str(agent_id))
            .eq("user_id", str(user_id))
            .execute()
        )
    )


async def _attach_steps_to_workflows(
    client: Client, workflows: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    if not workflows:
        return []
    wf_ids = [w["id"] for w in workflows]
    step_res = await sb_exec(
        lambda: (
            client.table("workflow_steps")
            .select("*, agents(name, role)")
            .in_("workflow_id", wf_ids)
            .order("step_order")
            .execute()
        )
    )
    by_wf: dict[str, list[dict[str, Any]]] = {wid: [] for wid in wf_ids}
    for row in step_res.data or []:
        ag = row.pop("agents", None) or {}
        row["agent_name"] = ag.get("name")
        row["agent_role"] = ag.get("role")
        by_wf.setdefault(row["workflow_id"], []).append(row)
    for wf in workflows:
        wf["steps"] = by_wf.get(wf["id"], [])
    return workflows


async def list_workflows(
    client: Client,
    user_id: UUID,
    *,
    include_archived: bool = False,
    search: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], int]:
    def _run():
        q = client.table("workflows").select("*", count="exact").eq("user_id", str(user_id))
        if not include_archived:
            q = q.eq("is_archived", False)
        if search:
            pat = f"%{search.strip()}%"
            q = q.or_(f"name.ilike.{pat},description.ilike.{pat}")
        return q.order("updated_at", desc=True).range(offset, offset + limit - 1).execute()

    res = await sb_exec(_run)
    rows = await _attach_steps_to_workflows(client, list(res.data or []))
    total = int(res.count if res.count is not None else len(rows))
    return rows, total


async def get_owned_workflow(client: Client, user_id: UUID, workflow_id: UUID) -> dict[str, Any]:
    res = await sb_exec(
        lambda: (
            client.table("workflows")
            .select("*")
            .eq("id", str(workflow_id))
            .eq("user_id", str(user_id))
            .limit(1)
            .execute()
        )
    )
    rows = res.data or []
    if not rows:
        raise NotFoundError("Workflow not found.")
    enriched = await _attach_steps_to_workflows(client, rows)
    return enriched[0]


async def list_workflow_versions(
    client: Client, user_id: UUID, workflow_id: UUID
) -> list[dict[str, Any]]:
    await get_owned_workflow(client, user_id, workflow_id)
    res = await sb_exec(
        lambda: (
            client.table("workflow_versions")
            .select("*")
            .eq("workflow_id", str(workflow_id))
            .eq("user_id", str(user_id))
            .order("version_number", desc=True)
            .execute()
        )
    )
    return list(res.data or [])


async def list_executions(
    client: Client,
    user_id: UUID,
    *,
    status_filter: str | None = None,
    workflow_id: UUID | None = None,
    limit: int = 20,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], int]:
    def _run():
        q = client.table("executions").select("*", count="exact").eq("user_id", str(user_id))
        if status_filter:
            q = q.eq("status", status_filter)
        if workflow_id:
            q = q.eq("workflow_id", str(workflow_id))
        return q.order("created_at", desc=True).range(offset, offset + limit - 1).execute()

    res = await sb_exec(_run)
    rows = list(res.data or [])
    total = int(res.count if res.count is not None else len(rows))
    return rows, total


async def get_owned_execution(client: Client, user_id: UUID, execution_id: UUID) -> dict[str, Any]:
    res = await sb_exec(
        lambda: (
            client.table("executions")
            .select("*")
            .eq("id", str(execution_id))
            .eq("user_id", str(user_id))
            .limit(1)
            .execute()
        )
    )
    rows = res.data or []
    if not rows:
        raise NotFoundError("Execution not found.")
    return rows[0]


async def get_execution_by_id(client: Client, execution_id: UUID) -> dict[str, Any] | None:
    res = await sb_exec(
        lambda: (
            client.table("executions").select("*").eq("id", str(execution_id)).limit(1).execute()
        )
    )
    rows = res.data or []
    return rows[0] if rows else None


async def update_execution(
    client: Client, execution_id: str, updates: dict[str, Any]
) -> dict[str, Any]:
    res = await sb_exec(
        lambda: client.table("executions").update(updates).eq("id", execution_id).execute()
    )
    return (res.data or [updates])[0]


async def list_agent_outputs(client: Client, execution_id: str) -> list[dict[str, Any]]:
    res = await sb_exec(
        lambda: (
            client.table("agent_outputs")
            .select("*")
            .eq("execution_id", execution_id)
            .order("created_at")
            .execute()
        )
    )
    return list(res.data or [])


async def insert_agent_output(client: Client, row: dict[str, Any]) -> dict[str, Any]:
    res = await sb_exec(lambda: client.table("agent_outputs").insert(row).execute())
    return (res.data or [row])[0]


async def update_agent_output(
    client: Client, output_id: str, updates: dict[str, Any]
) -> dict[str, Any]:
    res = await sb_exec(
        lambda: client.table("agent_outputs").update(updates).eq("id", output_id).execute()
    )
    return (res.data or [updates])[0]


async def list_execution_logs(
    client: Client, execution_id: str, *, since_sequence: int = 0
) -> list[dict[str, Any]]:
    def _run():
        q = (
            client.table("execution_logs")
            .select("*")
            .eq("execution_id", execution_id)
            .order("sequence_no")
        )
        if since_sequence > 0:
            q = q.gt("sequence_no", since_sequence)
        return q.execute()

    res = await sb_exec(_run)
    return list(res.data or [])


async def get_max_log_sequence(client: Client, execution_id: str) -> int:
    res = await sb_exec(
        lambda: (
            client.table("execution_logs")
            .select("sequence_no")
            .eq("execution_id", execution_id)
            .order("sequence_no", desc=True)
            .limit(1)
            .execute()
        )
    )
    rows = res.data or []
    return int(rows[0]["sequence_no"]) if rows else 0


async def append_execution_log(client: Client, row: dict[str, Any]) -> dict[str, Any]:
    res = await sb_exec(lambda: client.table("execution_logs").insert(row).execute())
    return (res.data or [row])[0]


async def list_approvals(
    client: Client,
    user_id: UUID,
    *,
    status_filter: str | None = None,
    execution_id: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], int]:
    def _run():
        q = client.table("approval_requests").select("*", count="exact").eq("user_id", str(user_id))
        if status_filter:
            q = q.eq("status", status_filter)
        if execution_id:
            q = q.eq("execution_id", execution_id)
        return q.order("created_at", desc=True).range(offset, offset + limit - 1).execute()

    res = await sb_exec(_run)
    rows = list(res.data or [])
    total = int(res.count if res.count is not None else len(rows))
    return rows, total


async def get_owned_approval(client: Client, user_id: UUID, approval_id: UUID) -> dict[str, Any]:
    res = await sb_exec(
        lambda: (
            client.table("approval_requests")
            .select("*")
            .eq("id", str(approval_id))
            .eq("user_id", str(user_id))
            .limit(1)
            .execute()
        )
    )
    rows = res.data or []
    if not rows:
        raise NotFoundError("Approval request not found.")
    return rows[0]


async def insert_approval(client: Client, row: dict[str, Any]) -> dict[str, Any]:
    res = await sb_exec(lambda: client.table("approval_requests").insert(row).execute())
    return (res.data or [row])[0]


async def update_approval(
    client: Client, approval_id: str, updates: dict[str, Any]
) -> dict[str, Any]:
    res = await sb_exec(
        lambda: client.table("approval_requests").update(updates).eq("id", approval_id).execute()
    )
    rows = res.data or []
    if not rows:
        raise ConflictError("Approval update conflicted with concurrent modification.")
    return rows[0]


async def insert_model_usage(client: Client, row: dict[str, Any]) -> dict[str, Any]:
    safe_row = dict(row)
    if isinstance(safe_row.get("estimated_cost_usd"), Decimal):
        safe_row["estimated_cost_usd"] = str(safe_row["estimated_cost_usd"])
    res = await sb_exec(lambda: client.table("model_usage").insert(safe_row).execute())
    return (res.data or [safe_row])[0]


async def claim_next_queued_execution(
    client: Client, worker_id: str, lease_seconds: int
) -> str | None:
    """Optimistically claim one queued/retrying or expired-lease execution via Supabase API."""
    now = datetime.now(UTC)
    now_iso = now.isoformat()
    lease_until = (now + timedelta(seconds=lease_seconds)).isoformat()

    res = await sb_exec(
        lambda: (
            client.table("executions")
            .select("id, status, locked_until")
            .in_("status", ["queued", "retrying", "running"])
            .order("created_at")
            .limit(10)
            .execute()
        )
    )
    for row in res.data or []:
        st = row["status"]
        locked_until = row.get("locked_until")
        expired = locked_until is None or str(locked_until) < now_iso
        if st in {"queued", "retrying"} and expired:
            upd = await sb_exec(
                lambda r_id=row["id"], r_st=st: (
                    client.table("executions")
                    .update(
                        {"status": "running", "locked_by": worker_id, "locked_until": lease_until}
                    )
                    .eq("id", r_id)
                    .eq("status", r_st)
                    .execute()
                )
            )
            if upd.data:
                return row["id"]
        elif st == "running" and locked_until is not None and str(locked_until) < now_iso:
            upd = await sb_exec(
                lambda r_id=row["id"], r_lu=locked_until: (
                    client.table("executions")
                    .update({"locked_by": worker_id, "locked_until": lease_until})
                    .eq("id", r_id)
                    .eq("status", "running")
                    .eq("locked_until", r_lu)
                    .execute()
                )
            )
            if upd.data:
                return row["id"]
    return None
