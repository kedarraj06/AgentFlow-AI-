"""Idempotent Supabase catalog seeding and starter workspace provisioning."""

from __future__ import annotations

import asyncio
import hashlib
import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from supabase import Client

from app.core.config import get_settings
from app.core.logging import get_logger
from app.core.supabase_client import get_supabase, reset_supabase_client, sb_exec
from app.repositories import supabase_repo as repo
from app.tools.registry import get_tool_registry

logger = get_logger(__name__)

DEMO_PROFILE_ID = uuid.UUID("00000000-0000-4000-8000-000000000001")

STARTER_AGENTS = [
    {
        "role": "planner",
        "name": "Planner Agent",
        "description": "Decomposes complex objectives into structured, dependency-ordered research and execution steps.",
        "system_instructions": (
            "You are the Planner Agent in AgentFlow AI. Analyze the user's objective, "
            "identify key sub-questions, define clear success criteria, and output a structured "
            "plan for downstream agents."
        ),
        "tools": [],
    },
    {
        "role": "researcher",
        "name": "Research Agent",
        "description": "Gathers factual evidence, market data, and technical details using approved retrieval tools.",
        "system_instructions": (
            "You are the Research Agent. Use web_search or safe_url_fetch when helpful to gather "
            "concrete, verifiable information addressing the objective and planner sub-questions. "
            "Cite URLs and avoid unsupported claims."
        ),
        "tools": ["web_search", "safe_url_fetch"],
    },
    {
        "role": "analyst",
        "name": "Analysis Agent",
        "description": "Evaluates collected research, compares alternatives, and synthesizes quantitative/qualitative insights.",
        "system_instructions": (
            "You are the Analysis Agent. Critically compare the findings gathered by the Research "
            "Agent, highlight strengths, trade-offs, risks, and quantitative metrics (using "
            "json_metrics when numeric arrays are present)."
        ),
        "tools": ["json_metrics"],
    },
    {
        "role": "writer",
        "name": "Writer Agent",
        "description": "Produces structured, clear, executive-ready reports and deliverables from verified analysis.",
        "system_instructions": (
            "You are the Writer Agent. Transform the Planner's structure, Research evidence, and "
            "Analyst comparisons into a cohesive, executive-ready Markdown report with clear headings, "
            "tables where useful, key findings, recommendations, and verified source URLs. "
            "Never fabricate statistics, metrics, or citations."
        ),
        "tools": [],
    },
    {
        "role": "reviewer",
        "name": "Reviewer Agent",
        "description": "Validates completeness, factual grounding, clarity, and alignment with the original objective.",
        "system_instructions": (
            "You are the Reviewer Agent. Audit the Writer's draft against the original objective and "
            "upstream evidence. Assign a quality_score (0.0 to 1.0), record strengths in key_findings, "
            "record unsupported claims or missing evidence in gaps_identified, and keep the complete "
            "deliverable intact rather than replacing it with a brief approval note."
        ),
        "tools": [],
    },
]

PRICING_SEED = [
    ("gemini", "gemini-2.5-flash", "0.1500", "0.6000"),
    ("gemini", "gemini-3.5-flash-lite", "0.1000", "0.4000"),
    ("gemini", "gemini-3.5-flash", "0.1500", "0.6000"),
    ("gemini", "gemini-2.5-pro", "1.2500", "5.0000"),
]


async def ensure_catalog_seeded(client: Client) -> dict[str, dict[str, Any]]:
    """Idempotently upsert platform tools and pricing configurations in Supabase."""
    registry = get_tool_registry()
    tools_by_key: dict[str, dict[str, Any]] = {}

    for tdef in registry.list_all():
        row = await repo.upsert_tool(
            client,
            {
                "key": tdef.key,
                "name": tdef.name,
                "description": tdef.description,
                "category": tdef.category,
                "input_schema": tdef.input_model.model_json_schema(),
                "output_schema": tdef.output_model.model_json_schema(),
                "risk_level": tdef.risk_level,
                "requires_approval": tdef.requires_approval,
                "is_active": True,
            },
        )
        tools_by_key[tdef.key] = row

    for provider, model_name, in_cost, out_cost in PRICING_SEED:
        await repo.upsert_pricing(
            client,
            {
                "provider": provider,
                "model_name": model_name,
                "input_cost_per_1m": in_cost,
                "output_cost_per_1m": out_cost,
                "is_active": True,
            },
        )

    return tools_by_key


async def ensure_user_bootstrapped(
    client: Client, user_id: uuid.UUID, email: str | None = None
) -> dict[str, Any]:
    """Ensure profile and starter agents/workflow/demo runs exist in Supabase (idempotent)."""
    tools_by_key = await ensure_catalog_seeded(client)
    settings = get_settings()

    existing_profile = await repo.get_profile(client, user_id)
    if existing_profile is not None:
        return existing_profile

    profile = await repo.insert_profile(
        client,
        {
            "id": str(user_id),
            "email": email or "user@agentflow.local",
            "display_name": (email.split("@")[0] if email and "@" in email else "Workspace Owner"),
            "default_model": settings.gemini_model,
            "default_token_budget": settings.default_workflow_token_budget,
            "preferences": {"theme": "dark"},
        },
    )

    existing_agents, total_agents = await repo.list_agents(client, user_id, limit=1, offset=0)
    if total_agents > 0 or existing_agents:
        return profile

    agents_by_role: dict[str, dict[str, Any]] = {}
    for spec in STARTER_AGENTS:
        created_ag = await repo.create_agent(
            client,
            user_id,
            {
                "name": spec["name"],
                "role": spec["role"],
                "description": spec["description"],
                "system_instructions": spec["system_instructions"],
                "provider": "gemini",
                "model_name": settings.gemini_model,
                "model_params": {"temperature": 0.3, "max_output_tokens": 2048},
                "timeout_seconds": settings.default_agent_timeout,
                "max_retries": settings.max_agent_retries,
                "is_active": True,
                "is_template": False,
                "is_demo": True,
            },
            list(spec["tools"]),
        )
        agents_by_role[spec["role"]] = created_ag

    wf_res = await sb_exec(
        lambda: (
            client.table("workflows")
            .insert(
                {
                    "user_id": str(user_id),
                    "name": "Enterprise AI Research & Synthesis Pipeline",
                    "description": "Starter multi-agent workflow: Planner -> Researcher -> Analyst -> Writer -> Reviewer.",
                    "mode": "hybrid",
                    "is_archived": False,
                    "is_demo": True,
                }
            )
            .execute()
        )
    )
    wf = wf_res.data[0]

    steps_spec = [
        ("plan", "Decompose Objective", "planner", 0, [], False, 80.0, 120.0),
        (
            "research",
            "Gather Market & Tech Evidence",
            "researcher",
            1,
            ["plan"],
            False,
            340.0,
            120.0,
        ),
        (
            "analyze",
            "Comparative Technical Analysis",
            "analyst",
            2,
            ["research"],
            False,
            600.0,
            120.0,
        ),
        ("write", "Draft Structured Report", "writer", 3, ["analyze"], False, 860.0, 120.0),
        ("review", "Final Quality Review", "reviewer", 4, ["write"], False, 1120.0, 120.0),
    ]

    nodes_json: list[dict[str, Any]] = []
    edges_json: list[dict[str, Any]] = []
    for key, title, role, _order, deps, _req_app, px, py in steps_spec:
        ag = agents_by_role[role]
        nodes_json.append(
            {
                "id": key,
                "label": title,
                "agent_id": ag["id"],
                "agent_name": ag["name"],
                "position": {"x": px, "y": py},
            }
        )
        for dep in deps:
            edges_json.append({"id": f"{dep}->{key}", "source": dep, "target": key})

    v_hash = hashlib.sha256(
        json.dumps({"nodes": nodes_json, "edges": edges_json}, sort_keys=True).encode()
    ).hexdigest()
    ver_res = await sb_exec(
        lambda: (
            client.table("workflow_versions")
            .insert(
                {
                    "workflow_id": wf["id"],
                    "user_id": str(user_id),
                    "version_number": 1,
                    "nodes_json": nodes_json,
                    "edges_json": edges_json,
                    "agent_snapshots_json": {
                        role: {"id": ag["id"], "name": ag["name"], "model_name": ag["model_name"]}
                        for role, ag in agents_by_role.items()
                    },
                    "validation_hash": v_hash,
                    "is_published": True,
                }
            )
            .execute()
        )
    )
    ver = ver_res.data[0]

    await sb_exec(
        lambda: (
            client.table("workflows")
            .update({"current_version_id": ver["id"]})
            .eq("id", wf["id"])
            .execute()
        )
    )

    step_rows = [
        {
            "workflow_id": wf["id"],
            "workflow_version_id": ver["id"],
            "user_id": str(user_id),
            "step_key": key,
            "title": title,
            "agent_id": agents_by_role[role]["id"],
            "step_order": order,
            "depends_on": deps,
            "requires_approval": req_app,
            "position_x": px,
            "position_y": py,
        }
        for key, title, role, order, deps, req_app, px, py in steps_spec
    ]
    await sb_exec(lambda: client.table("workflow_steps").insert(step_rows).execute())

    # Seed realistic completed + waiting_for_approval demo executions
    now = datetime.now(UTC)
    demo_exec_res = await sb_exec(
        lambda: (
            client.table("executions")
            .insert(
                {
                    "user_id": str(user_id),
                    "workflow_id": wf["id"],
                    "workflow_version_id": ver["id"],
                    "objective": "[Demo Seed] Compare top AI orchestration frameworks for enterprise reliability.",
                    "status": "completed",
                    "token_budget": 100000,
                    "total_input_tokens": 2140,
                    "total_output_tokens": 1180,
                    "total_estimated_cost_usd": "0.000686",
                    "step_count": 5,
                    "tool_call_count": 1,
                    "final_output": {
                        "summary": "Demo seed execution comparing stateful DAG orchestrators with HITL governance.",
                        "deliverable": (
                            "## Executive Summary (Demo Seed Record)\n\n"
                            "State-graph orchestration with persistent checkpointing and deterministic DAG "
                            "validation provides superior auditability and pause/resume reliability."
                        ),
                        "key_findings": [
                            "Graph-based state machines avoid uncontrolled agent loops.",
                            "Persistent checkpoints enable safe human-in-the-loop interrupts.",
                        ],
                    },
                    "started_at": (now - timedelta(hours=2, minutes=4)).isoformat(),
                    "completed_at": (now - timedelta(hours=2, minutes=3, seconds=42)).isoformat(),
                    "is_demo": True,
                    "created_at": (now - timedelta(hours=2, minutes=5)).isoformat(),
                }
            )
            .execute()
        )
    )
    demo_exec = demo_exec_res.data[0]

    for idx, (key, title, role, _order, deps, _req, _px, _py) in enumerate(steps_spec):
        ag = agents_by_role[role]
        step_start = now - timedelta(hours=2, minutes=4) + timedelta(seconds=idx * 3)
        step_end = step_start + timedelta(seconds=2)
        out_row = await repo.insert_agent_output(
            client,
            {
                "execution_id": demo_exec["id"],
                "user_id": str(user_id),
                "step_key": key,
                "agent_id": ag["id"],
                "agent_name_snapshot": ag["name"],
                "agent_role_snapshot": ag["role"],
                "title": title,
                "status": "completed",
                "attempt_count": 1,
                "depends_on": deps,
                "input_payload": {"objective": demo_exec["objective"]},
                "output_payload": {
                    "summary": f"[Demo Seed] {ag['name']} completed '{title}'.",
                    "key_findings": [f"Sample finding produced by {ag['name']}."],
                    "deliverable": f"Demo deliverable output for step `{key}`.",
                },
                "tool_calls_json": (
                    [
                        {
                            "tool_key": "web_search",
                            "arguments": {"query": "enterprise AI orchestration"},
                        }
                    ]
                    if role == "researcher"
                    else []
                ),
                "started_at": step_start.isoformat(),
                "completed_at": step_end.isoformat(),
                "duration_ms": 2100 + idx * 350,
            },
        )
        await repo.append_execution_log(
            client,
            {
                "execution_id": demo_exec["id"],
                "user_id": str(user_id),
                "sequence_no": idx + 1,
                "level": "info",
                "event_type": "task_completed",
                "actor_type": "agent",
                "actor_id": ag["name"],
                "message": f"[Demo Seed] {ag['name']} completed '{title}'.",
                "payload": {"step_key": key, "demo": True},
                "created_at": step_end.isoformat(),
            },
        )
        await repo.insert_model_usage(
            client,
            {
                "execution_id": demo_exec["id"],
                "agent_output_id": out_row["id"],
                "user_id": str(user_id),
                "provider": "gemini",
                "model_name": "gemini-3.5-flash-lite",
                "input_tokens": 428,
                "output_tokens": 236,
                "latency_ms": 1150 + idx * 120,
                "estimated_cost_usd": "0.000137",
                "created_at": step_end.isoformat(),
            },
        )

    wait_res = await sb_exec(
        lambda: (
            client.table("executions")
            .insert(
                {
                    "user_id": str(user_id),
                    "workflow_id": wf["id"],
                    "workflow_version_id": ver["id"],
                    "objective": "[Demo Seed] Prepare executive AI vendor brief and publish summary webhook.",
                    "status": "waiting_for_approval",
                    "token_budget": 100000,
                    "total_input_tokens": 620,
                    "total_output_tokens": 290,
                    "total_estimated_cost_usd": "0.000178",
                    "step_count": 1,
                    "tool_call_count": 0,
                    "started_at": (now - timedelta(minutes=20)).isoformat(),
                    "is_demo": True,
                    "created_at": (now - timedelta(minutes=21)).isoformat(),
                }
            )
            .execute()
        )
    )
    wait_exec = wait_res.data[0]
    wait_out = await repo.insert_agent_output(
        client,
        {
            "execution_id": wait_exec["id"],
            "user_id": str(user_id),
            "step_key": "publish",
            "agent_id": agents_by_role["reviewer"]["id"],
            "agent_name_snapshot": agents_by_role["reviewer"]["name"],
            "agent_role_snapshot": "reviewer",
            "title": "Publish External Brief Webhook",
            "status": "waiting_for_approval",
            "depends_on": ["write"],
            "input_payload": {"objective": wait_exec["objective"]},
        },
    )
    await repo.insert_approval(
        client,
        {
            "execution_id": wait_exec["id"],
            "agent_output_id": wait_out["id"],
            "user_id": str(user_id),
            "checkpoint_id": f"{wait_exec['id']}:publish:demo",
            "action_type": "sensitive_tool_call",
            "action_summary": "[Demo Seed] Approve outbound webhook delivery for executive brief",
            "proposed_payload": {
                "step_key": "publish",
                "tool_key": "publish_webhook_report",
                "arguments": {
                    "target_url": "https://httpbin.org/post",
                    "report_title": "Demo AI Vendor Brief",
                    "summary": "Sample seed payload awaiting human approval.",
                },
            },
            "consequences_summary": "Sends the summarized report payload to an external HTTPS endpoint.",
            "status": "pending",
            "expires_at": (now + timedelta(hours=24)).isoformat(),
        },
    )
    await repo.append_execution_log(
        client,
        {
            "execution_id": wait_exec["id"],
            "user_id": str(user_id),
            "sequence_no": 1,
            "level": "warning",
            "event_type": "approval_required",
            "actor_type": "agent",
            "actor_id": "Reviewer Agent",
            "message": "[Demo Seed] Paused for human approval before outbound webhook.",
            "payload": {"demo": True},
        },
    )

    _ = tools_by_key
    return profile


async def run_cli_seed() -> None:
    """Run idempotent catalog & demo baseline seed via Supabase client."""
    client = get_supabase()
    await ensure_catalog_seeded(client)
    await ensure_user_bootstrapped(client, DEMO_PROFILE_ID, "demo@agentflow.local")
    reset_supabase_client()
    logger.info("Supabase idempotent seed completed successfully.")


if __name__ == "__main__":
    asyncio.run(run_cli_seed())
