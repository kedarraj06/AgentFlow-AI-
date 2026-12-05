"""FastAPI dependency injection for Supabase authentication and client access."""

from __future__ import annotations

from fastapi import Depends, Header
from supabase import Client

from app.core.exceptions import UnauthorizedError
from app.core.security import AuthenticatedUser, verify_supabase_token
from app.core.supabase_client import get_supabase
from app.services.seed import ensure_user_bootstrapped


def get_supabase_client() -> Client:
    """Return the reusable backend Supabase client."""
    return get_supabase()


async def get_current_user(
    authorization: str | None = Header(default=None),
) -> AuthenticatedUser:
    """Validate Bearer Supabase JWT from Authorization header."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise UnauthorizedError("Missing or invalid Authorization Bearer token.")
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise UnauthorizedError("Empty authentication token.")
    return await verify_supabase_token(token)


async def get_bootstrapped_user(
    user: AuthenticatedUser = Depends(get_current_user),
    client: Client = Depends(get_supabase_client),
) -> AuthenticatedUser:
    """Ensure the authenticated user's profile and starter workspace exist in Supabase."""
    await ensure_user_bootstrapped(client, user.id, user.email)
    return user
