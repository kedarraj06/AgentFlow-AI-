"""Provider resolver factory supporting Gemini, OpenAI, Anthropic, and user BYOK credentials."""

from __future__ import annotations

from uuid import UUID

from supabase import Client

from app.core.config import Settings, get_settings
from app.core.crypto import decrypt_credentials
from app.core.exceptions import ConfigurationError
from app.core.supabase_client import sb_exec
from app.providers.anthropic_provider import AnthropicProvider
from app.providers.base import BaseLLMProvider
from app.providers.gemini import GeminiProvider
from app.providers.openai_provider import OpenAIProvider


async def _find_user_provider_key(
    client: Client, user_id: UUID, provider: str, settings: Settings
) -> str | None:
    try:
        res = await sb_exec(
            lambda: (
                client.table("integration_connections")
                .select("encrypted_credentials, status")
                .eq("user_id", str(user_id))
                .eq("provider", provider)
                .eq("status", "connected")
                .order("updated_at", desc=True)
                .limit(1)
                .execute()
            )
        )
        rows = res.data or []
        if not rows:
            return None
        creds = decrypt_credentials(rows[0].get("encrypted_credentials") or "", settings)
        key = str(creds.get("api_key") or "").strip()
        return key or None
    except Exception:
        return None


async def resolve_llm_provider(
    *,
    provider_name: str,
    client: Client | None = None,
    user_id: UUID | None = None,
    settings: Settings | None = None,
    default_gemini_provider: BaseLLMProvider | None = None,
) -> BaseLLMProvider:
    """Resolve the requested LLM provider using user BYOK key first, then server env key."""
    cfg = settings or get_settings()
    norm = (provider_name or "gemini").strip().lower()

    if norm == "gemini":
        if client and user_id:
            byok = await _find_user_provider_key(client, user_id, "gemini", cfg)
            if byok:
                custom_cfg = cfg.model_copy(update={"gemini_api_key": byok})
                return GeminiProvider(custom_cfg)
        return default_gemini_provider or GeminiProvider(cfg)

    if norm == "openai":
        api_key = (
            await _find_user_provider_key(client, user_id, "openai", cfg)
            if client and user_id
            else None
        ) or cfg.openai_api_key
        return OpenAIProvider(api_key)

    if norm == "anthropic":
        api_key = (
            await _find_user_provider_key(client, user_id, "anthropic", cfg)
            if client and user_id
            else None
        ) or cfg.anthropic_api_key
        return AnthropicProvider(api_key)

    raise ConfigurationError(f"Unsupported LLM provider '{provider_name}'.")
