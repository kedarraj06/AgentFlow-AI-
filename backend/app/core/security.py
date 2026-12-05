"""Supabase JWT authentication and SSRF URL security validation."""

from __future__ import annotations

import ipaddress
import socket
from dataclasses import dataclass
from functools import lru_cache
from urllib.parse import urlparse
from uuid import UUID

import httpx
import jwt
from jwt import PyJWKClient

from app.core.config import Settings, get_settings
from app.core.exceptions import UnauthorizedError, ValidationError
from app.core.logging import get_logger, user_id_ctx

logger = get_logger(__name__)

_BLOCKED_HOSTNAMES = {"localhost", "localhost.localdomain", "metadata.google.internal"}


@dataclass(frozen=True, slots=True)
class AuthenticatedUser:
    """Verified user identity extracted from Supabase JWT."""

    id: UUID
    email: str | None = None
    role: str | None = None


@lru_cache(maxsize=4)
def _get_jwk_client(jwks_url: str) -> PyJWKClient:
    return PyJWKClient(jwks_url, cache_keys=True, lifespan=3600)


async def verify_supabase_token(token: str, settings: Settings | None = None) -> AuthenticatedUser:
    """Validate a Supabase access token via JWKS with /auth/v1/user fallback."""
    cfg = settings or get_settings()
    base_url = cfg.supabase_base_url
    if not base_url:
        raise UnauthorizedError("Supabase authentication is not configured.")

    jwks_url = f"{base_url}/auth/v1/.well-known/jwks.json"
    try:
        jwk_client = _get_jwk_client(jwks_url)
        signing_key = jwk_client.get_signing_key_from_jwt(token)
        payload = jwt.decode(
            token,
            signing_key.key,
            algorithms=["ES256", "RS256", "EdDSA"],
            audience=cfg.supabase_jwt_audience,
            options={"verify_exp": True},
        )
        sub = payload.get("sub")
        if not sub:
            raise UnauthorizedError("Invalid token subject claim.")
        user = AuthenticatedUser(
            id=UUID(str(sub)),
            email=payload.get("email"),
            role=payload.get("role"),
        )
        user_id_ctx.set(str(user.id))
        return user
    except jwt.ExpiredSignatureError as exc:
        raise UnauthorizedError("Session token has expired. Please sign in again.") from exc
    except jwt.InvalidTokenError:
        # Fallback for projects configured with legacy HS256 or key rotation edge cases
        return await _verify_via_supabase_auth_api(token, base_url, cfg.resolved_supabase_key)
    except Exception as exc:
        logger.warning(
            "JWKS verification fallback triggered",
            extra={"extra_fields": {"reason": type(exc).__name__}},
        )
        return await _verify_via_supabase_auth_api(token, base_url, cfg.resolved_supabase_key)


async def _verify_via_supabase_auth_api(
    token: str, base_url: str, service_role_key: str
) -> AuthenticatedUser:
    if not service_role_key:
        raise UnauthorizedError("Invalid or expired authentication token.")
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                f"{base_url}/auth/v1/user",
                headers={
                    "apikey": service_role_key,
                    "Authorization": f"Bearer {token}",
                },
            )
        if resp.status_code != 200:
            raise UnauthorizedError("Invalid or expired authentication token.")
        data = resp.json()
        user_id = data.get("id")
        if not user_id:
            raise UnauthorizedError("Invalid user identity returned by auth provider.")
        user = AuthenticatedUser(
            id=UUID(str(user_id)),
            email=data.get("email"),
            role=data.get("role"),
        )
        user_id_ctx.set(str(user.id))
        return user
    except UnauthorizedError:
        raise
    except Exception as exc:
        raise UnauthorizedError("Authentication verification failed.") from exc


def _is_disallowed_ip(ip_str: str) -> bool:
    ip = ipaddress.ip_address(ip_str)
    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def validate_external_url(raw_url: str) -> str:
    """Validate outbound HTTP(S) URLs against SSRF targets (localhost, link-local, private IPs)."""
    url = raw_url.strip()
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        raise ValidationError("Only http and https URLs are permitted.")
    if not parsed.hostname:
        raise ValidationError("URL must contain a valid hostname.")

    hostname = parsed.hostname.lower().rstrip(".")
    if (
        hostname in _BLOCKED_HOSTNAMES
        or hostname.endswith(".local")
        or hostname.endswith(".internal")
    ):
        raise ValidationError("Access to internal or localhost addresses is blocked.")

    # Direct IP literal check
    try:
        if _is_disallowed_ip(hostname):
            raise ValidationError("Access to private or link-local IP addresses is blocked.")
        return url
    except ValueError:
        pass

    # DNS resolution check to prevent private network SSRF
    try:
        addr_info = socket.getaddrinfo(
            hostname, parsed.port or (443 if parsed.scheme == "https" else 80)
        )
    except socket.gaierror as exc:
        raise ValidationError(f"Could not resolve hostname '{hostname}'.") from exc

    for entry in addr_info:
        ip_candidate = entry[4][0]
        if _is_disallowed_ip(ip_candidate):
            raise ValidationError("Resolved target IP is in a blocked private/internal range.")

    return url
