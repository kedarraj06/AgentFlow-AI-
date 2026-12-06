"""Workflow execution endpoints, SSE event streaming, cancellation, and retries."""

from __future__ import annotations

import asyncio
import contextlib
import json
from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Request, status
from fastapi.responses import Response, StreamingResponse
from supabase import Client

from app.api.dependencies import get_bootstrapped_user, get_supabase_client
from app.core.exceptions import ConflictError
from app.core.security import AuthenticatedUser
from app.core.supabase_client import get_supabase, sb_exec
from app.repositories import supabase_repo as repo
from app.schemas.common import PaginatedResponse
from app.schemas.executions import (
    AgentOutputResponse,
    ExecutionCreate,
    ExecutionDetailResponse,
    ExecutionLogResponse,
    ExecutionResponse,
)
from app.services import workspace as ws
from app.services.exporter import (
    generate_csv_bytes,
    generate_docx_bytes,
    generate_markdown_bytes,
    generate_pdf_bytes,
    generate_xlsx_bytes,
    sanitize_filename,
)
from app.services.report_formatter import build_canonical_rich_report

router = APIRouter(prefix="/executions", tags=["executions"])

_TERMINAL_STATUSES = {"completed", "failed", "cancelled"}


@router.get("", response_model=PaginatedResponse[ExecutionResponse])
async def list_executions(
    status_filter: str | None = Query(default=None, alias="status"),
    workflow_id: UUID | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> PaginatedResponse[ExecutionResponse]:
    rows, total = await repo.list_executions(
        client,
        user.id,
        status_filter=status_filter,
        workflow_id=workflow_id,
        limit=limit,
        offset=offset,
    )
    return PaginatedResponse(
        items=[ExecutionResponse.model_validate(r) for r in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.post("", response_model=ExecutionResponse, status_code=status.HTTP_202_ACCEPTED)
async def create_execution_endpoint(
    payload: ExecutionCreate,
    idempotency_key_header: str | None = Header(default=None, alias="Idempotency-Key"),
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> ExecutionResponse:
    merged = payload.model_copy(
        update={"idempotency_key": payload.idempotency_key or idempotency_key_header}
    )
    ex = await ws.queue_execution(client, user.id, merged)
    return ExecutionResponse.model_validate(ex)


@router.get("/{execution_id}", response_model=ExecutionDetailResponse)
async def get_execution_detail(
    execution_id: UUID,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> ExecutionDetailResponse:
    ex = await repo.get_owned_execution(client, user.id, execution_id)
    outputs = await repo.list_agent_outputs(client, ex["id"])
    logs = await repo.list_execution_logs(client, ex["id"])

    wf_name: str | None = None
    if ex.get("workflow_id"):
        try:
            wf_obj = await repo.get_owned_workflow(client, user.id, UUID(str(ex["workflow_id"])))
            wf_name = wf_obj.get("name")
        except Exception:
            wf_name = None

    rich_report = None
    if ex.get("final_output") or any(
        o.get("status") == "completed" and o.get("output_payload") for o in outputs
    ):
        rich_report = build_canonical_rich_report(
            objective=ex["objective"],
            final_output=ex.get("final_output"),
            agent_outputs=outputs,
            workflow_name=wf_name,
            execution_id=str(ex["id"]),
            generated_at=str(
                ex.get("completed_at") or ex.get("updated_at") or ex.get("created_at") or ""
            ),
        )

    base = ExecutionResponse.model_validate(ex)
    return ExecutionDetailResponse(
        **base.model_dump(),
        workflow_name=wf_name,
        rich_report=rich_report,
        agent_outputs=[AgentOutputResponse.model_validate(o) for o in outputs],
        logs=[ExecutionLogResponse.model_validate(log_item) for log_item in logs],
    )


@router.get("/{execution_id}/export")
async def export_execution_report(
    execution_id: UUID,
    format: Literal["pdf", "docx", "xlsx", "csv", "md", "json"] = Query(default="pdf"),
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> Response:
    ex = await repo.get_owned_execution(client, user.id, execution_id)
    outputs = await repo.list_agent_outputs(client, ex["id"])
    has_output = bool(ex.get("final_output")) or any(
        o.get("status") == "completed" and o.get("output_payload") for o in outputs
    )
    if ex.get("status") != "completed" or not has_output:
        raise ConflictError("Execution must be completed with output before exporting a report.")

    wf_name: str | None = None
    if ex.get("workflow_id"):
        try:
            wf_obj = await repo.get_owned_workflow(client, user.id, UUID(str(ex["workflow_id"])))
            wf_name = wf_obj.get("name")
        except Exception:
            wf_name = None

    rich_report = build_canonical_rich_report(
        objective=ex["objective"],
        final_output=ex.get("final_output"),
        agent_outputs=outputs,
        workflow_name=wf_name,
        execution_id=str(ex["id"]),
        generated_at=str(ex.get("completed_at") or ex.get("updated_at") or ""),
    )

    stem = sanitize_filename(rich_report.title, f"execution-{str(execution_id)[:8]}")
    if format == "pdf":
        content = await asyncio.wait_for(generate_pdf_bytes(rich_report), timeout=45.0)
        media_type = "application/pdf"
        ext = "pdf"
    elif format == "docx":
        content = await asyncio.wait_for(generate_docx_bytes(rich_report), timeout=45.0)
        media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        ext = "docx"
    elif format == "xlsx":
        content = generate_xlsx_bytes(rich_report)
        media_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        ext = "xlsx"
    elif format == "csv":
        content = generate_csv_bytes(rich_report)
        media_type = "text/csv; charset=utf-8"
        ext = "csv"
    elif format == "md":
        content = generate_markdown_bytes(rich_report)
        media_type = "text/markdown; charset=utf-8"
        ext = "md"
    else:
        content = rich_report.model_dump_json(indent=2).encode("utf-8")
        media_type = "application/json; charset=utf-8"
        ext = "json"

    with contextlib.suppress(Exception):
        await sb_exec(
            lambda: (
                client.table("workflow_artifacts")
                .insert(
                    {
                        "user_id": str(user.id),
                        "execution_id": str(execution_id),
                        "title": rich_report.title[:240],
                        "format": ext,
                        "filename": f"{stem}.{ext}",
                        "byte_size": len(content),
                        "metadata_json": {"workflow_name": wf_name or ""},
                    }
                )
                .execute()
            )
        )

    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{stem}.{ext}"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("/{execution_id}/cancel", response_model=ExecutionResponse)
async def cancel_execution_endpoint(
    execution_id: UUID,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> ExecutionResponse:
    ex = await repo.get_owned_execution(client, user.id, execution_id)
    if ex["status"] in _TERMINAL_STATUSES:
        raise ConflictError(f"Cannot cancel execution already in '{ex['status']}' state.")

    updates: dict[str, object] = {"cancel_requested": True}
    if ex["status"] in {"pending", "queued", "waiting_for_approval"}:
        updates["status"] = "cancelled"
        updates["completed_at"] = datetime.now(UTC).isoformat()

    updated = await repo.update_execution(client, ex["id"], updates)
    seq = await repo.get_max_log_sequence(client, ex["id"])
    await repo.append_execution_log(
        client,
        {
            "execution_id": ex["id"],
            "user_id": str(user.id),
            "sequence_no": seq + 1,
            "level": "warning",
            "event_type": "execution_cancelled",
            "actor_type": "user",
            "actor_id": str(user.id),
            "message": "Cancellation requested by workspace owner.",
        },
    )
    return ExecutionResponse.model_validate(updated)


@router.post("/{execution_id}/retry", response_model=ExecutionResponse)
async def retry_execution_endpoint(
    execution_id: UUID,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> ExecutionResponse:
    ex = await repo.get_owned_execution(client, user.id, execution_id)
    if ex["status"] not in {"failed", "cancelled"}:
        raise ConflictError("Only failed or cancelled executions can be retried.")

    updated = await repo.update_execution(
        client,
        ex["id"],
        {
            "status": "queued",
            "cancel_requested": False,
            "error_code": None,
            "error_message": None,
            "completed_at": None,
            "locked_by": None,
            "locked_until": None,
        },
    )
    seq = await repo.get_max_log_sequence(client, ex["id"])
    await repo.append_execution_log(
        client,
        {
            "execution_id": ex["id"],
            "user_id": str(user.id),
            "sequence_no": seq + 1,
            "level": "info",
            "event_type": "execution_queued",
            "actor_type": "user",
            "actor_id": str(user.id),
            "message": "Execution re-queued for retry from latest completed step.",
        },
    )
    return ExecutionResponse.model_validate(updated)


@router.get("/{execution_id}/events")
async def stream_execution_events(
    execution_id: UUID,
    request: Request,
    since_sequence: int = Query(default=0, ge=0),
    last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> StreamingResponse:
    await repo.get_owned_execution(client, user.id, execution_id)

    start_seq = since_sequence
    if last_event_id and last_event_id.isdigit():
        start_seq = max(start_seq, int(last_event_id))

    async def event_generator():
        cursor = start_seq
        sb = get_supabase()
        idle_ticks = 0
        while True:
            if await request.is_disconnected():
                break

            logs = await repo.list_execution_logs(sb, str(execution_id), since_sequence=cursor)
            for log in logs:
                cursor = int(log["sequence_no"])
                idle_ticks = 0
                data = {
                    "id": log["id"],
                    "execution_id": log["execution_id"],
                    "sequence_no": log["sequence_no"],
                    "level": log["level"],
                    "event_type": log["event_type"],
                    "actor_type": log["actor_type"],
                    "actor_id": log.get("actor_id"),
                    "message": log["message"],
                    "payload": log.get("payload") or {},
                    "created_at": log["created_at"],
                }
                yield (
                    f"id: {log['sequence_no']}\n"
                    f"event: {log['event_type']}\n"
                    f"data: {json.dumps(data)}\n\n"
                )

            cur_exec = await repo.get_owned_execution(sb, user.id, execution_id)
            if cur_exec["status"] in _TERMINAL_STATUSES:
                yield f"event: stream_end\ndata: {json.dumps({'status': cur_exec['status']})}\n\n"
                break

            idle_ticks += 1
            if idle_ticks >= 20:
                idle_ticks = 0
                yield ": heartbeat\n\n"

            await asyncio.sleep(0.75)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
