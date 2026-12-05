"""Authenticated user profile and model preferences endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from supabase import Client

from app.api.dependencies import get_bootstrapped_user, get_supabase_client
from app.core.config import get_settings
from app.core.security import AuthenticatedUser
from app.providers.gemini import GeminiProvider
from app.repositories import supabase_repo as repo
from app.schemas.common import ProfileResponse, ProfileUpdate

router = APIRouter(prefix="/me", tags=["profile"])


@router.get("", response_model=ProfileResponse)
async def get_my_profile(
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> ProfileResponse:
    row = await repo.get_profile(client, user.id)
    return ProfileResponse.model_validate(row)


@router.patch("", response_model=ProfileResponse)
async def update_my_profile(
    payload: ProfileUpdate,
    user: AuthenticatedUser = Depends(get_bootstrapped_user),
    client: Client = Depends(get_supabase_client),
) -> ProfileResponse:
    updates = payload.model_dump(exclude_unset=True)
    if "monthly_cost_limit_usd" in updates and updates["monthly_cost_limit_usd"] is not None:
        updates["monthly_cost_limit_usd"] = str(updates["monthly_cost_limit_usd"])
    row = await repo.update_profile(client, user.id, updates)
    return ProfileResponse.model_validate(row)


@router.get("/models")
async def list_available_models(
    _user: AuthenticatedUser = Depends(get_bootstrapped_user),
) -> dict[str, object]:
    """Return configured Gemini model and live available models."""
    settings = get_settings()
    recommended = [
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash",
        "gemini-2.5-pro",
        "gemini-2.5-flash",
    ]
    live_models: list[str] = []
    try:
        provider = GeminiProvider(settings)
        live_models = await provider.list_available_models()
    except Exception:
        live_models = recommended

    return {
        "configured_default": settings.gemini_model,
        "fallback_model": settings.gemini_fallback_model,
        "models": live_models or recommended,
    }
