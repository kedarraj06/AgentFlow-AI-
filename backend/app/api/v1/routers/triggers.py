"""Workflow triggers (Webhook, Schedule/Cron, Google Form) & token-secured webhook receiver."""

from __future__ import annotations

import hashlib
import hmac
import json
import secrets
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Request, status
from pydantic import BaseModel, Field
from supabase import Client

from app.api.dependencies import get_bootstrapped_user, get_supabase_client
from app.core.exceptions import NotFoundError, ValidationError
from app.core.security import AuthenticatedUser
from app.core.supabase_client import get_supabase, sb_exec
from app.repositories import supabase_repo as repo
from app.schemas.executions import ExecutionCreate
from app.services import workspace as ws
from app.services.cron_utils import compute_next_cron_run, validate_cron_expression
from app.services.lead_scoring import normalize_lead_payload

router = APIRouter(tags=["triggers"])


class TriggerCreateRequest(BaseModel):
    workflow_id: UUID
    trigger_type: str = Field(..., pattern="^(webhook|schedule|google_form|manual)$")
    name: str = Field(default="Workflow Trigger", min_length=1, max_length=160)
    is_active: bool = True
    cron_expression: str | None = Field(default=None, max_length=120)
    timezone: str = Field(default="UTC", max_length=64)
    webhook_secret: str | None = Field(default=None, max_length=160)
    config_json: dict[str, Any] = Field(default_factory=dict)


class TriggerUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    is_active: bool | None = None
    cron_expression: str | None = Field(default=None, max_length=120)
    config_json: dict[str, Any] | None = None


def _hash_secret(raw_secret: str) -> str:
    return hashlib.sha256(raw_secret.encode("utf-8")).hexdigest()


@router.get("/triggers")
async def list_triggers(
    workflow_id: UUID | None = Query(default=None),
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    """List owned workflow triggers."""

    def _q():
        q = client.table("workflow_triggers").select("*").eq("user_id", str(user.id))
        if workflow_id is not None:
            q = q.eq("workflow_id", str(workflow_id))
        return q.order("created_at", desc=True).execute()

    res = await sb_exec(_q)
    items = []
    for r in res.data or []:
        safe = dict(r)
        safe.pop("webhook_secret_hash", None)
        safe["has_secret"] = bool(r.get("webhook_secret_hash"))
        items.append(safe)
    return {"items": items}


@router.post("/triggers", status_code=status.HTTP_201_CREATED)
async def create_trigger(
    payload: TriggerCreateRequest,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    """Create a webhook, schedule, or Google Form trigger for an owned workflow."""
    await repo.get_owned_workflow(client, user.id, payload.workflow_id)
    next_run_at: str | None = None
    if payload.trigger_type == "schedule":
        if not payload.cron_expression:
            raise ValidationError("Schedule triggers require a valid 5-field cron_expression.")
        try:
            validate_cron_expression(payload.cron_expression)
            next_run_at = compute_next_cron_run(payload.cron_expression).isoformat()
        except ValueError as exc:
            raise ValidationError(str(exc)) from exc

    row_data: dict[str, Any] = {
        "user_id": str(user.id),
        "workflow_id": str(payload.workflow_id),
        "trigger_type": payload.trigger_type,
        "name": payload.name.strip(),
        "is_active": payload.is_active,
        "webhook_token": secrets.token_hex(24),
        "webhook_secret_hash": _hash_secret(payload.webhook_secret)
        if payload.webhook_secret
        else None,
        "cron_expression": payload.cron_expression,
        "timezone": payload.timezone or "UTC",
        "config_json": payload.config_json,
        "next_run_at": next_run_at,
    }
    res = await sb_exec(lambda: client.table("workflow_triggers").insert(row_data).execute())
    row = res.data[0]
    row.pop("webhook_secret_hash", None)
    return row


@router.patch("/triggers/{trigger_id}")
async def update_trigger(
    trigger_id: UUID,
    payload: TriggerUpdateRequest,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    """Toggle active status or update schedule/config on an owned trigger."""
    existing_res = await sb_exec(
        lambda: (
            client.table("workflow_triggers")
            .select("*")
            .eq("id", str(trigger_id))
            .eq("user_id", str(user.id))
            .limit(1)
            .execute()
        )
    )
    if not existing_res.data:
        raise NotFoundError(f"Trigger '{trigger_id}' not found.")
    existing = existing_res.data[0]
    patch: dict[str, Any] = {"updated_at": datetime.now(UTC).isoformat()}
    if payload.name is not None:
        patch["name"] = payload.name.strip()
    if payload.is_active is not None:
        patch["is_active"] = payload.is_active
    if payload.config_json is not None:
        patch["config_json"] = payload.config_json
    if payload.cron_expression is not None:
        try:
            validate_cron_expression(payload.cron_expression)
            patch["cron_expression"] = payload.cron_expression
            patch["next_run_at"] = compute_next_cron_run(payload.cron_expression).isoformat()
        except ValueError as exc:
            raise ValidationError(str(exc)) from exc
    elif payload.is_active and existing.get("cron_expression") and not existing.get("next_run_at"):
        patch["next_run_at"] = compute_next_cron_run(existing["cron_expression"]).isoformat()

    upd = await sb_exec(
        lambda: (
            client.table("workflow_triggers")
            .update(patch)
            .eq("id", str(trigger_id))
            .eq("user_id", str(user.id))
            .execute()
        )
    )
    row = upd.data[0]
    row.pop("webhook_secret_hash", None)
    return row


@router.delete("/triggers/{trigger_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_trigger(
    trigger_id: UUID,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> None:
    """Delete an owned workflow trigger."""
    existing = await sb_exec(
        lambda: (
            client.table("workflow_triggers")
            .select("id")
            .eq("id", str(trigger_id))
            .eq("user_id", str(user.id))
            .limit(1)
            .execute()
        )
    )
    if not existing.data:
        raise NotFoundError(f"Trigger '{trigger_id}' not found.")
    await sb_exec(
        lambda: (
            client.table("workflow_triggers")
            .delete()
            .eq("id", str(trigger_id))
            .eq("user_id", str(user.id))
            .execute()
        )
    )


@router.post("/hooks/{trigger_id}/{webhook_token}", status_code=status.HTTP_202_ACCEPTED)
async def ingest_webhook_trigger(
    trigger_id: UUID,
    webhook_token: str,
    request: Request,
    x_webhook_signature: str | None = Header(default=None, alias="X-Webhook-Signature"),
    x_idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> dict[str, Any]:
    """Receive an external webhook or Google Form submission, verify token & dedup, and queue execution."""
    sb = get_supabase()
    trig_res = await sb_exec(
        lambda: (
            sb.table("workflow_triggers").select("*").eq("id", str(trigger_id)).limit(1).execute()
        )
    )
    if not trig_res.data:
        raise NotFoundError("Webhook trigger not found.")
    trigger = trig_res.data[0]

    if not trigger.get("is_active"):
        raise ValidationError("Trigger is currently disabled.")
    if not hmac.compare_digest(str(trigger.get("webhook_token") or ""), webhook_token):
        raise ValidationError("Invalid webhook token.")

    raw_bytes = await request.body()
    if (
        trigger.get("webhook_secret_hash")
        and x_webhook_signature
        and _hash_secret(x_webhook_signature.strip()) != trigger["webhook_secret_hash"]
    ):
        raise ValidationError("Webhook signature mismatch.")

    try:
        payload = json.loads(raw_bytes.decode("utf-8")) if raw_bytes else {}
        if not isinstance(payload, dict):
            payload = {"data": payload}
    except json.JSONDecodeError as exc:
        raise ValidationError("Webhook payload must be valid JSON.") from exc

    # Duplicate protection using Idempotency-Key or payload content hash
    dedup_key = (
        x_idempotency_key.strip()
        if x_idempotency_key and x_idempotency_key.strip()
        else hashlib.sha256(
            raw_bytes or json.dumps(payload, sort_keys=True).encode("utf-8")
        ).hexdigest()[:64]
    )
    dup_res = await sb_exec(
        lambda: (
            sb.table("webhook_receipts")
            .select("execution_id")
            .eq("trigger_id", str(trigger_id))
            .eq("dedup_key", dedup_key)
            .limit(1)
            .execute()
        )
    )
    if dup_res.data:
        return {
            "duplicate": True,
            "execution_id": dup_res.data[0].get("execution_id"),
            "status": "deduplicated",
        }

    # Normalize Google Form fields if source resembles form payload while preserving raw keys
    normalized = (
        normalize_lead_payload(payload) if trigger.get("trigger_type") == "google_form" else {}
    )
    initial_input = {**payload, **({"normalized_lead": normalized} if normalized else {})}
    objective = str(
        payload.get("objective")
        or payload.get("product_requirement")
        or payload.get("requirement")
        or f"Triggered by {trigger.get('name', 'Webhook')}"
    )[:500]

    exec_row = await ws.queue_execution(
        sb,
        UUID(trigger["user_id"]),
        ExecutionCreate(
            workflow_id=UUID(trigger["workflow_id"]),
            objective=objective,
            idempotency_key=f"hook:{trigger_id}:{dedup_key}"[:120],
            initial_input=initial_input,
        ),
    )

    await sb_exec(
        lambda: (
            sb.table("webhook_receipts")
            .insert(
                {
                    "user_id": trigger["user_id"],
                    "trigger_id": str(trigger_id),
                    "dedup_key": dedup_key,
                    "execution_id": exec_row["id"],
                }
            )
            .execute()
        )
    )
    await sb_exec(
        lambda: (
            sb.table("workflow_triggers")
            .update({"last_triggered_at": datetime.now(UTC).isoformat()})
            .eq("id", str(trigger_id))
            .execute()
        )
    )

    return {
        "duplicate": False,
        "execution_id": exec_row["id"],
        "status": exec_row["status"],
    }
