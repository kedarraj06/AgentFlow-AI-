"""Supabase-backed background worker for durable LangGraph workflow executions."""

from __future__ import annotations

import asyncio
import contextlib
import os
import signal
import socket
from datetime import UTC, datetime
from uuid import UUID

from app.core.config import get_settings
from app.core.logging import configure_logging, get_logger
from app.core.supabase_client import (
    check_supabase_readiness,
    get_supabase,
    reset_supabase_client,
    sb_exec,
)
from app.orchestration.engine import OrchestrationEngine
from app.repositories import supabase_repo as repo
from app.schemas.executions import ExecutionCreate
from app.services import workspace as ws
from app.services.cron_utils import compute_next_cron_run

logger = get_logger(__name__)


async def process_one_execution(execution_id: UUID) -> None:
    """Run one claimed execution via LangGraph + Supabase client."""
    client = get_supabase()
    engine = OrchestrationEngine(client)
    await engine.execute(execution_id)
    await repo.update_execution(
        client,
        str(execution_id),
        {"locked_by": None, "locked_until": None},
    )


async def run_worker_until(stop_event: asyncio.Event, *, install_signals: bool = False) -> None:
    """Poll Supabase executions queue until ``stop_event`` is set."""
    settings = get_settings()
    configure_logging(settings.log_level)
    worker_id = f"{socket.gethostname()}-{os.getpid()}"

    if install_signals:

        def _request_stop(*_args) -> None:
            stop_event.set()

        for sig in (signal.SIGINT, signal.SIGTERM):
            with contextlib.suppress(Exception):
                signal.signal(sig, _request_stop)

    logger.info("AgentFlow worker started", extra={"extra_fields": {"worker_id": worker_id}})

    while not stop_event.is_set():
        missing = settings.missing_supabase_vars()
        if missing:
            logger.warning(
                "Worker waiting for required Supabase configuration",
                extra={"extra_fields": {"missing_vars": missing}},
            )
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(stop_event.wait(), timeout=15.0)
            continue

        readiness = await check_supabase_readiness(settings)
        if readiness.get("status") != "ready":
            logger.warning(
                "Worker waiting for Supabase schema readiness",
                extra={"extra_fields": readiness},
            )
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(stop_event.wait(), timeout=15.0)
            continue

        try:
            client = get_supabase(settings)
            await _dispatch_due_scheduled_triggers(client)
            exec_id_str = await repo.claim_next_queued_execution(
                client, worker_id, settings.worker_lease_seconds
            )
            if exec_id_str is not None:
                logger.info(
                    "Worker claimed execution",
                    extra={"extra_fields": {"execution_id": exec_id_str}},
                )
                await process_one_execution(UUID(exec_id_str))
                continue
        except Exception as exc:
            logger.exception(
                "Worker loop iteration error",
                extra={"extra_fields": {"error": f"{type(exc).__name__}: {exc}"}},
            )

        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(stop_event.wait(), timeout=settings.worker_poll_interval_seconds)

    reset_supabase_client()
    logger.info("AgentFlow worker stopped cleanly")


async def _dispatch_due_scheduled_triggers(client) -> None:
    """Poll workflow_triggers for due cron schedules and enqueue executions idempotently."""
    now = datetime.now(UTC)
    now_iso = now.isoformat()
    try:
        res = await sb_exec(
            lambda: (
                client.table("workflow_triggers")
                .select("*")
                .eq("is_active", True)
                .eq("trigger_type", "schedule")
                .lte("next_run_at", now_iso)
                .limit(10)
                .execute()
            )
        )
    except Exception:
        return

    for trig in res.data or []:
        cron_expr = trig.get("cron_expression")
        if not cron_expr:
            continue
        try:
            next_run = compute_next_cron_run(str(cron_expr), after=now).isoformat()
            await sb_exec(
                lambda t=trig, nr=next_run: (
                    client.table("workflow_triggers")
                    .update({"last_triggered_at": now_iso, "next_run_at": nr})
                    .eq("id", t["id"])
                    .execute()
                )
            )
            await ws.queue_execution(
                client,
                UUID(trig["user_id"]),
                ExecutionCreate(
                    workflow_id=UUID(trig["workflow_id"]),
                    objective=f"Scheduled run: {trig.get('name', 'Cron Trigger')}",
                    idempotency_key=f"cron:{trig['id']}:{now.strftime('%Y%m%d%H%M')}",
                    initial_input={"scheduled_at": now_iso, "trigger_id": trig["id"]},
                ),
            )
        except Exception as exc:
            logger.warning(
                "Failed dispatching scheduled trigger",
                extra={"extra_fields": {"trigger_id": trig.get("id"), "error": str(exc)}},
            )


async def worker_loop() -> None:
    """Continuously poll Supabase executions queue and run claimed LangGraph workflows."""
    await run_worker_until(asyncio.Event(), install_signals=True)


if __name__ == "__main__":
    asyncio.run(worker_loop())
