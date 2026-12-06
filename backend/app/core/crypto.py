"""Authenticated encryption at rest for OAuth tokens and BYOK API credentials."""

from __future__ import annotations

import base64
import hashlib
import json
from typing import Any

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import Settings, get_settings
from app.core.exceptions import ConfigurationError, ValidationError


def _derive_fernet(settings: Settings | None = None) -> Fernet:
    cfg = settings or get_settings()
    raw_key = cfg.credential_encryption_key.strip()
    if raw_key and "replace-with" not in raw_key:
        try:
            return Fernet(raw_key.encode("utf-8"))
        except Exception:
            # Accept arbitrary passphrase by deriving a deterministic 32-byte Fernet key
            digest = hashlib.sha256(raw_key.encode("utf-8")).digest()
            return Fernet(base64.urlsafe_b64encode(digest))

    # Development / Pytest fallback derived from configured Supabase server key when in non-prod
    if cfg.app_env != "production":
        seed = (
            cfg.resolved_supabase_key or cfg.gemini_api_key or "agentflow-local-dev-ephemeral-seed"
        )
        digest = hashlib.sha256(f"agentflow-cred:{seed}".encode()).digest()
        return Fernet(base64.urlsafe_b64encode(digest))

    raise ConfigurationError(
        "CREDENTIAL_ENCRYPTION_KEY must be configured in production to encrypt integration credentials."
    )


def encrypt_credentials(payload: dict[str, Any], settings: Settings | None = None) -> str:
    """Encrypt a credentials JSON dictionary into an authenticated Fernet token."""
    fernet = _derive_fernet(settings)
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    return fernet.encrypt(raw).decode("utf-8")


def decrypt_credentials(token: str, settings: Settings | None = None) -> dict[str, Any]:
    """Decrypt a stored Fernet token back into a credentials dictionary."""
    if not token:
        return {}
    fernet = _derive_fernet(settings)
    try:
        raw = fernet.decrypt(token.encode("utf-8"))
        parsed = json.loads(raw.decode("utf-8"))
        return parsed if isinstance(parsed, dict) else {}
    except (InvalidToken, json.JSONDecodeError) as exc:
        raise ValidationError("Stored integration credentials could not be decrypted.") from exc


def mask_credential_preview(payload: dict[str, Any]) -> dict[str, str]:
    """Produce safe masked display hints (last 4 chars only) for UI inspection."""
    masked: dict[str, str] = {}
    for k, v in payload.items():
        if not v:
            continue
        s = str(v)
        if any(secret_kw in k.lower() for secret_kw in ("key", "token", "secret", "password")):
            masked[k] = f"••••{s[-4:]}" if len(s) > 4 else "••••"
        else:
            masked[k] = s
    return masked
