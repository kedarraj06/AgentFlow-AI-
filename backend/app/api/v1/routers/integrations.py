"""Integration connections, BYOK credentials, and Google Workspace OAuth2 endpoints."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlencode
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from supabase import Client

from app.api.dependencies import get_bootstrapped_user, get_supabase_client
from app.core.config import get_settings
from app.core.crypto import encrypt_credentials
from app.core.exceptions import NotFoundError, ValidationError
from app.core.security import AuthenticatedUser
from app.core.supabase_client import get_supabase, sb_exec
from app.services.integrations import (
    INTEGRATION_CATALOG,
    build_google_oauth_url,
    exchange_google_oauth_code,
    serialize_connection_safe,
    test_integration_connection,
)

router = APIRouter(prefix="/integrations", tags=["integrations"])

_CATALOG_BY_PROVIDER = {item["provider"]: item for item in INTEGRATION_CATALOG}


class IntegrationConnectRequest(BaseModel):
    provider: str = Field(..., min_length=1, max_length=60)
    account_label: str | None = Field(default=None, max_length=160)
    credentials: dict[str, Any] = Field(default_factory=dict)
    metadata_json: dict[str, Any] = Field(default_factory=dict)


@router.get("/catalog")
async def get_integration_catalog(
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
) -> dict[str, Any]:
    """Return all supported integrations along with OAuth server readiness flags."""
    del user
    settings = get_settings()
    google_ready = bool(settings.google_client_id and settings.google_client_secret)
    catalog = []
    for spec in INTEGRATION_CATALOG:
        catalog.append(
            {
                **spec,
                "oauth_configured": google_ready if spec["provider"] == "google" else False,
            }
        )
    return {"items": catalog}


@router.get("")
async def list_user_connections(
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    """List connected integrations with masked credential previews only."""
    res = await sb_exec(
        lambda: (
            client.table("integration_connections")
            .select("*")
            .eq("user_id", str(user.id))
            .order("created_at", desc=True)
            .execute()
        )
    )
    return {"items": [serialize_connection_safe(r) for r in (res.data or [])]}


@router.post("/connect", status_code=status.HTTP_201_CREATED)
async def connect_integration(
    payload: IntegrationConnectRequest,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    """Store an encrypted API key, bot token, or webhook URL integration."""
    provider = payload.provider.strip().lower()
    spec = _CATALOG_BY_PROVIDER.get(provider)
    if not spec:
        raise ValidationError(f"Unsupported integration provider '{provider}'.")
    if not payload.credentials:
        raise ValidationError("Provide credentials or configuration values to connect.")

    settings = get_settings()
    encrypted = encrypt_credentials(payload.credentials, settings)
    label = (payload.account_label or spec["name"]).strip()[:160]

    existing = await sb_exec(
        lambda: (
            client.table("integration_connections")
            .select("id")
            .eq("user_id", str(user.id))
            .eq("provider", provider)
            .eq("account_label", label)
            .limit(1)
            .execute()
        )
    )
    row_data = {
        "user_id": str(user.id),
        "provider": provider,
        "auth_type": spec["auth_type"],
        "account_label": label,
        "status": "connected",
        "encrypted_credentials": encrypted,
        "metadata_json": payload.metadata_json,
        "scopes": list(spec.get("scopes") or []),
        "last_tested_at": datetime.now(UTC).isoformat(),
        "updated_at": datetime.now(UTC).isoformat(),
    }
    if existing.data:
        conn_id = existing.data[0]["id"]
        upd = await sb_exec(
            lambda: (
                client.table("integration_connections").update(row_data).eq("id", conn_id).execute()
            )
        )
        row = upd.data[0]
    else:
        ins = await sb_exec(
            lambda: client.table("integration_connections").insert(row_data).execute()
        )
        row = ins.data[0]
    return serialize_connection_safe(row)


@router.get("/google/oauth/start")
async def google_oauth_start(
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
) -> dict[str, str]:
    """Return Google OAuth2 authorization URL so frontend can redirect cleanly."""
    settings = get_settings()
    url = build_google_oauth_url(user.id, settings)
    return {"authorization_url": url}


@router.get("/google/oauth/callback")
async def google_oauth_callback(
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
):
    """Handle Google OAuth2 callback, verify signed state, store encrypted tokens, and redirect."""
    settings = get_settings()
    frontend_base = settings.cors_origin_list[0].rstrip("/") if settings.cors_origin_list else ""

    if error:
        if frontend_base:
            return RedirectResponse(
                url=f"{frontend_base}/integrations?{urlencode({'oauth_error': error})}"
            )
        raise HTTPException(status_code=400, detail=f"Google OAuth returned error: {error}")

    if not code or not state:
        raise HTTPException(status_code=400, detail="Missing code or state parameter.")

    sb = get_supabase(settings)
    conn = await exchange_google_oauth_code(sb, code=code, state=state, settings=settings)

    if frontend_base:
        return RedirectResponse(
            url=f"{frontend_base}/integrations?{urlencode({'connected': 'google'})}"
        )
    return serialize_connection_safe(conn)


@router.post("/{connection_id}/test")
async def test_connection_endpoint(
    connection_id: UUID,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> dict[str, Any]:
    """Test a stored connection by verifying token presence/refreshability and live API ping."""
    res = await sb_exec(
        lambda: (
            client.table("integration_connections")
            .select("*")
            .eq("id", str(connection_id))
            .eq("user_id", str(user.id))
            .limit(1)
            .execute()
        )
    )
    if not res.data:
        raise NotFoundError(f"Integration connection '{connection_id}' not found.")
    result = await test_integration_connection(client, user.id, res.data[0])
    await sb_exec(
        lambda: (
            client.table("integration_connections")
            .update({"last_tested_at": datetime.now(UTC).isoformat()})
            .eq("id", str(connection_id))
            .execute()
        )
    )
    return result


@router.delete("/{connection_id}", status_code=status.HTTP_204_NO_CONTENT)
async def disconnect_integration(
    connection_id: UUID,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> None:
    """Delete an owned integration connection and its encrypted secrets."""
    res = await sb_exec(
        lambda: (
            client.table("integration_connections")
            .select("id")
            .eq("id", str(connection_id))
            .eq("user_id", str(user.id))
            .limit(1)
            .execute()
        )
    )
    if not res.data:
        raise NotFoundError(f"Integration connection '{connection_id}' not found.")
    await sb_exec(
        lambda: (
            client.table("integration_connections")
            .delete()
            .eq("id", str(connection_id))
            .eq("user_id", str(user.id))
            .execute()
        )
    )
