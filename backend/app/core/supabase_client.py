"""Reusable Supabase Python SDK client singleton and health diagnostics."""

from __future__ import annotations

import asyncio
from typing import Any

from postgrest.exceptions import APIError as PostgrestAPIError
from supabase import Client, ClientOptions, create_client

from app.core.config import Settings, get_settings
from app.core.exceptions import ConfigurationError, ExternalProviderError
from app.core.logging import get_logger

logger = get_logger(__name__)

_supabase_client: Client | None = None


def get_supabase(settings: Settings | None = None) -> Client:
    """Return a cached reusable Supabase client configured with server-side credentials."""
    global _supabase_client
    if _supabase_client is not None:
        return _supabase_client

    cfg = settings or get_settings()
    missing = cfg.missing_supabase_vars()
    if missing:
        raise ConfigurationError(
            f"Missing required Supabase configuration: {', '.join(missing)}. "
            "Set these variables in backend/.env."
        )

    _supabase_client = create_client(
        cfg.supabase_base_url,
        cfg.resolved_supabase_key,
        options=ClientOptions(
            auto_refresh_token=False,
            persist_session=False,
        ),
    )
    return _supabase_client


def reset_supabase_client() -> None:
    """Clear cached Supabase client (primarily for shutdown/tests)."""
    global _supabase_client
    _supabase_client = None


async def sb_exec(fn: Any) -> Any:
    """Execute a synchronous supabase-py call safely in a worker thread."""
    try:
        return await asyncio.to_thread(fn)
    except PostgrestAPIError as exc:
        code = getattr(exc, "code", None)
        msg = getattr(exc, "message", None) or str(exc)
        if code == "PGRST205":
            raise ConfigurationError(
                "Supabase tables have not been created yet (missing schema cache entry). "
                "Run supabase/migrations/202612050001_initial_schema.sql in Supabase SQL Editor."
            ) from exc
        raise ExternalProviderError(f"Supabase database error ({code}): {msg}") from exc


async def check_supabase_readiness(settings: Settings | None = None) -> dict[str, Any]:
    """Verify Supabase API connectivity and schema availability."""
    cfg = settings or get_settings()
    missing = cfg.missing_supabase_vars()
    if missing:
        return {
            "status": "not_ready",
            "supabase": "unconfigured",
            "missing_vars": missing,
        }

    client = get_supabase(cfg)
    try:
        await asyncio.to_thread(lambda: client.table("tools").select("id").limit(1).execute())
        return {"status": "ready", "supabase": "connected", "schema": "ready"}
    except PostgrestAPIError as exc:
        code = getattr(exc, "code", None)
        if code == "PGRST205":
            return {
                "status": "not_ready",
                "supabase": "connected",
                "schema": "missing_tables",
                "detail": "Run supabase/migrations/202612050001_initial_schema.sql in Supabase SQL Editor.",
            }
        return {
            "status": "not_ready",
            "supabase": "error",
            "detail": f"Postgrest error {code}",
        }
    except Exception as exc:
        return {
            "status": "not_ready",
            "supabase": "error",
            "detail": type(exc).__name__,
        }
