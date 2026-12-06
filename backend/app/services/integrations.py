"""OAuth 2.0 management, encrypted credential resolution, and real external app integration executors."""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from typing import Any
from urllib.parse import urlencode
from uuid import UUID

import httpx
from supabase import Client

from app.core.config import Settings, get_settings
from app.core.crypto import decrypt_credentials, encrypt_credentials, mask_credential_preview
from app.core.exceptions import ConfigurationError, ValidationError
from app.core.security import validate_external_url
from app.core.supabase_client import sb_exec

GOOGLE_OAUTH_SCOPES = [
    "openid",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/spreadsheets",
    "https://www.googleapis.com/auth/forms.responses.readonly",
    "https://www.googleapis.com/auth/forms.body.readonly",
    "https://www.googleapis.com/auth/gmail.modify",
    "https://www.googleapis.com/auth/drive.file",
    "https://www.googleapis.com/auth/calendar.events",
]

INTEGRATION_CATALOG: list[dict[str, Any]] = [
    {
        "provider": "google",
        "name": "Google Workspace (Sheets, Forms, Gmail, Drive, Calendar)",
        "category": "productivity",
        "auth_type": "oauth2",
        "description": "Connect your Google account via OAuth 2.0 with minimal required scopes for Sheets, Forms, Gmail, Drive, and Calendar.",
        "scopes": GOOGLE_OAUTH_SCOPES,
        "setup_fields": [],
        "supports_oauth": True,
        "notes": "Requires GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_OAUTH_REDIRECT_URI configured in backend env.",
    },
    {
        "provider": "openai",
        "name": "OpenAI (BYOK)",
        "category": "ai",
        "auth_type": "api_key",
        "description": "Use your own OpenAI API key for GPT models inside AI Agent nodes.",
        "scopes": [],
        "setup_fields": [
            {"key": "api_key", "label": "OpenAI API Key", "secret": True, "placeholder": "sk-..."}
        ],
        "supports_oauth": False,
    },
    {
        "provider": "anthropic",
        "name": "Anthropic Claude (BYOK)",
        "category": "ai",
        "auth_type": "api_key",
        "description": "Use your own Anthropic API key for Claude models inside AI Agent nodes.",
        "scopes": [],
        "setup_fields": [
            {
                "key": "api_key",
                "label": "Anthropic API Key",
                "secret": True,
                "placeholder": "sk-ant-...",
            }
        ],
        "supports_oauth": False,
    },
    {
        "provider": "gemini",
        "name": "Google Gemini (BYOK)",
        "category": "ai",
        "auth_type": "api_key",
        "description": "Override the platform Gemini key with your own Google AI Studio key.",
        "scopes": [],
        "setup_fields": [
            {"key": "api_key", "label": "Gemini API Key", "secret": True, "placeholder": "AIza..."}
        ],
        "supports_oauth": False,
    },
    {
        "provider": "slack",
        "name": "Slack",
        "category": "communication",
        "auth_type": "bearer",
        "description": "Post formatted lead alerts and workflow updates via Slack Bot Token or Incoming Webhook.",
        "scopes": ["chat:write"],
        "setup_fields": [
            {
                "key": "bot_token",
                "label": "Bot Token (xoxb-...)",
                "secret": True,
                "placeholder": "xoxb-...",
            },
            {
                "key": "webhook_url",
                "label": "Or Incoming Webhook URL",
                "secret": True,
                "placeholder": "https://hooks.slack.com/services/...",
            },
        ],
        "supports_oauth": False,
    },
    {
        "provider": "telegram",
        "name": "Telegram Bot",
        "category": "communication",
        "auth_type": "api_key",
        "description": "Send instant Telegram notifications via Telegram Bot API.",
        "scopes": [],
        "setup_fields": [
            {
                "key": "bot_token",
                "label": "Bot Token",
                "secret": True,
                "placeholder": "123456:ABC-...",
            }
        ],
        "supports_oauth": False,
    },
    {
        "provider": "notion",
        "name": "Notion",
        "category": "productivity",
        "auth_type": "bearer",
        "description": "Query Notion databases and create structured pages from workflow runs.",
        "scopes": [],
        "setup_fields": [
            {
                "key": "api_key",
                "label": "Internal Integration Secret",
                "secret": True,
                "placeholder": "ntn_...",
            }
        ],
        "supports_oauth": False,
    },
    {
        "provider": "github",
        "name": "GitHub",
        "category": "developer",
        "auth_type": "bearer",
        "description": "Read issues, create tickets, or comment on pull requests via GitHub REST API.",
        "scopes": ["repo"],
        "setup_fields": [
            {
                "key": "token",
                "label": "Personal Access Token",
                "secret": True,
                "placeholder": "ghp_...",
            }
        ],
        "supports_oauth": False,
    },
    {
        "provider": "http_bearer",
        "name": "Custom REST API / Bearer",
        "category": "developer",
        "auth_type": "bearer",
        "description": "Reusable encrypted Bearer token or API key header for HTTP Request nodes.",
        "scopes": [],
        "setup_fields": [
            {
                "key": "token",
                "label": "Bearer Token / API Key",
                "secret": True,
                "placeholder": "...",
            },
            {
                "key": "header_name",
                "label": "Header Name (default: Authorization)",
                "secret": False,
                "placeholder": "Authorization",
            },
        ],
        "supports_oauth": False,
    },
]


def _oauth_signing_secret(settings: Settings) -> bytes:
    seed = (
        settings.credential_encryption_key
        or settings.resolved_supabase_key
        or "agentflow-oauth-dev-secret"
    )
    return hashlib.sha256(seed.encode("utf-8")).digest()


def build_google_oauth_url(user_id: UUID, settings: Settings | None = None) -> str:
    """Create a Google OAuth 2.0 consent URL with an HMAC-signed anti-CSRF state parameter."""
    cfg = settings or get_settings()
    if (
        not cfg.google_client_id
        or not cfg.google_client_secret
        or not cfg.google_oauth_redirect_uri
    ):
        raise ConfigurationError(
            "Google OAuth is not configured on the server. Set GOOGLE_CLIENT_ID, "
            "GOOGLE_CLIENT_SECRET, and GOOGLE_OAUTH_REDIRECT_URI."
        )
    nonce = secrets.token_urlsafe(12)
    payload = f"{user_id}:{nonce}"
    sig = hmac.new(_oauth_signing_secret(cfg), payload.encode("utf-8"), hashlib.sha256).hexdigest()[
        :24
    ]
    state = f"{payload}:{sig}"
    params = {
        "client_id": cfg.google_client_id,
        "redirect_uri": cfg.google_oauth_redirect_uri,
        "response_type": "code",
        "scope": " ".join(GOOGLE_OAUTH_SCOPES),
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
        "state": state,
    }
    return f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}"


def verify_google_oauth_state(state: str, settings: Settings | None = None) -> UUID:
    """Verify HMAC signature of Google OAuth callback state and extract user_id."""
    cfg = settings or get_settings()
    parts = state.split(":")
    if len(parts) != 3:
        raise ValidationError("Invalid OAuth state parameter.")
    uid_str, nonce, sig = parts
    expected = hmac.new(
        _oauth_signing_secret(cfg), f"{uid_str}:{nonce}".encode(), hashlib.sha256
    ).hexdigest()[:24]
    if not hmac.compare_digest(sig, expected):
        raise ValidationError("OAuth state verification failed.")
    return UUID(uid_str)


async def exchange_google_oauth_code(
    client: Client,
    *,
    code: str,
    state: str,
    settings: Settings | None = None,
) -> dict[str, Any]:
    """Exchange authorization code for tokens, fetch user email, encrypt, and persist connection."""
    cfg = settings or get_settings()
    user_id = verify_google_oauth_state(state, cfg)
    if (
        not cfg.google_client_id
        or not cfg.google_client_secret
        or not cfg.google_oauth_redirect_uri
    ):
        raise ConfigurationError("Google OAuth client credentials are not configured.")

    async with httpx.AsyncClient(timeout=15.0) as http:
        tok_resp = await http.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": cfg.google_client_id,
                "client_secret": cfg.google_client_secret,
                "redirect_uri": cfg.google_oauth_redirect_uri,
                "grant_type": "authorization_code",
            },
        )
        if tok_resp.status_code >= 400:
            raise ValidationError(f"Google OAuth token exchange failed ({tok_resp.status_code}).")
        tok_data = tok_resp.json()
        access_token = str(tok_data.get("access_token") or "")
        refresh_token = str(tok_data.get("refresh_token") or "")
        expires_in = int(tok_data.get("expires_in") or 3600)
        if not access_token:
            raise ValidationError("Google OAuth did not return an access token.")

        email_label = "Google Account"
        ui_resp = await http.get(
            "https://www.googleapis.com/oauth2/v2/userinfo",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if ui_resp.status_code == 200:
            email_label = str(ui_resp.json().get("email") or "Google Account")

    expires_at = (datetime.now(UTC) + timedelta(seconds=max(60, expires_in - 60))).isoformat()
    enc = encrypt_credentials(
        {"access_token": access_token, "refresh_token": refresh_token, "email": email_label},
        cfg,
    )
    row_data = {
        "user_id": str(user_id),
        "provider": "google",
        "account_label": email_label,
        "auth_type": "oauth2",
        "status": "connected",
        "scopes": str(tok_data.get("scope") or "").split(),
        "encrypted_credentials": enc,
        "metadata_json": {"email": email_label},
        "expires_at": expires_at,
        "last_tested_at": datetime.now(UTC).isoformat(),
    }
    res = await sb_exec(lambda: client.table("integration_connections").insert(row_data).execute())
    return (res.data or [row_data])[0]


async def get_valid_google_access_token(
    client: Client,
    *,
    user_id: UUID,
    connection_id: str | None = None,
    settings: Settings | None = None,
) -> str:
    """Resolve and auto-refresh an encrypted Google OAuth access token."""
    cfg = settings or get_settings()

    def _q():
        q = (
            client.table("integration_connections")
            .select("*")
            .eq("user_id", str(user_id))
            .eq("provider", "google")
            .neq("status", "disconnected")
        )
        if connection_id:
            q = q.eq("id", connection_id)
        return q.order("updated_at", desc=True).limit(1).execute()

    res = await sb_exec(_q)
    rows = res.data or []
    if not rows:
        raise ValidationError(
            "No connected Google account found. Connect Google in Integrations first."
        )
    conn = rows[0]
    creds = decrypt_credentials(conn.get("encrypted_credentials") or "", cfg)
    access_token = str(creds.get("access_token") or "")
    refresh_token = str(creds.get("refresh_token") or "")
    exp_str = conn.get("expires_at")

    needs_refresh = False
    if exp_str:
        try:
            exp_dt = datetime.fromisoformat(str(exp_str).replace("Z", "+00:00"))
            needs_refresh = datetime.now(UTC) >= exp_dt
        except ValueError:
            needs_refresh = False

    if not needs_refresh and access_token:
        return access_token

    if not refresh_token or not cfg.google_client_id or not cfg.google_client_secret:
        if access_token:
            return access_token
        raise ValidationError(
            "Google token expired and no refresh token is available. Reconnect Google."
        )

    async with httpx.AsyncClient(timeout=15.0) as http:
        ref_resp = await http.post(
            "https://oauth2.googleapis.com/token",
            data={
                "client_id": cfg.google_client_id,
                "client_secret": cfg.google_client_secret,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
        )
    if ref_resp.status_code >= 400:
        await sb_exec(
            lambda: (
                client.table("integration_connections")
                .update({"status": "expired"})
                .eq("id", conn["id"])
                .execute()
            )
        )
        raise ValidationError("Google OAuth token expired; please reconnect your Google account.")

    ref_data = ref_resp.json()
    new_access = str(ref_data.get("access_token") or "")
    expires_in = int(ref_data.get("expires_in") or 3600)
    new_exp = (datetime.now(UTC) + timedelta(seconds=max(60, expires_in - 60))).isoformat()
    new_enc = encrypt_credentials(
        {**creds, "access_token": new_access},
        cfg,
    )
    await sb_exec(
        lambda: (
            client.table("integration_connections")
            .update(
                {
                    "status": "connected",
                    "encrypted_credentials": new_enc,
                    "expires_at": new_exp,
                    "updated_at": datetime.now(UTC).isoformat(),
                }
            )
            .eq("id", conn["id"])
            .execute()
        )
    )
    return new_access


async def _get_connection_creds(
    client: Client,
    *,
    user_id: UUID,
    provider: str,
    connection_id: str | None = None,
) -> dict[str, Any]:
    def _q():
        q = (
            client.table("integration_connections")
            .select("*")
            .eq("user_id", str(user_id))
            .eq("provider", provider)
            .eq("status", "connected")
        )
        if connection_id:
            q = q.eq("id", connection_id)
        return q.order("updated_at", desc=True).limit(1).execute()

    res = await sb_exec(_q)
    rows = res.data or []
    if not rows:
        raise ValidationError(
            f"No connected '{provider}' integration found. Connect it in Integrations first."
        )
    return decrypt_credentials(rows[0].get("encrypted_credentials") or "")


def serialize_connection_safe(row: dict[str, Any]) -> dict[str, Any]:
    """Return connection metadata with masked credential preview (never raw tokens)."""
    preview = {}
    try:
        preview = mask_credential_preview(
            decrypt_credentials(row.get("encrypted_credentials") or "")
        )
    except Exception:
        preview = {}
    return {
        "id": row["id"],
        "provider": row["provider"],
        "account_label": row.get("account_label") or row["provider"],
        "auth_type": row.get("auth_type") or "api_key",
        "status": row.get("status") or "connected",
        "scopes": row.get("scopes") or [],
        "metadata_json": row.get("metadata_json") or {},
        "masked_preview": preview,
        "expires_at": row.get("expires_at"),
        "last_tested_at": row.get("last_tested_at"),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


async def test_integration_connection(
    client: Client, user_id: UUID, conn: dict[str, Any]
) -> dict[str, Any]:
    """Perform a live provider API health check using decrypted credentials."""
    provider = conn["provider"]
    creds = decrypt_credentials(conn.get("encrypted_credentials") or "")
    ok = False
    detail = ""

    async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as http:
        if provider == "google":
            tok = await get_valid_google_access_token(
                client, user_id=user_id, connection_id=str(conn["id"])
            )
            r = await http.get(
                "https://www.googleapis.com/oauth2/v2/userinfo",
                headers={"Authorization": f"Bearer {tok}"},
            )
            ok = r.status_code == 200
            detail = r.json().get("email", "OK") if ok else f"HTTP {r.status_code}"
        elif provider == "openai":
            r = await http.get(
                "https://api.openai.com/v1/models",
                headers={"Authorization": f"Bearer {creds.get('api_key', '')}"},
            )
            ok = r.status_code == 200
            detail = "OpenAI API key verified" if ok else f"HTTP {r.status_code}"
        elif provider == "anthropic":
            r = await http.get(
                "https://api.anthropic.com/v1/models",
                headers={
                    "x-api-key": str(creds.get("api_key", "")),
                    "anthropic-version": "2023-06-01",
                },
            )
            ok = r.status_code == 200
            detail = "Anthropic API key verified" if ok else f"HTTP {r.status_code}"
        elif provider == "gemini":
            r = await http.get(
                "https://generativelanguage.googleapis.com/v1beta/models",
                params={"key": str(creds.get("api_key", ""))},
            )
            ok = r.status_code == 200
            detail = "Gemini API key verified" if ok else f"HTTP {r.status_code}"
        elif provider == "slack":
            if creds.get("bot_token"):
                r = await http.post(
                    "https://slack.com/api/auth.test",
                    headers={"Authorization": f"Bearer {creds['bot_token']}"},
                )
                ok = r.status_code == 200 and bool(r.json().get("ok"))
                detail = str(r.json().get("team") or r.json().get("error") or "Checked")
            elif creds.get("webhook_url"):
                validate_external_url(str(creds["webhook_url"]))
                ok = True
                detail = "Webhook URL validated"
        elif provider == "telegram":
            r = await http.get(f"https://api.telegram.org/bot{creds.get('bot_token', '')}/getMe")
            ok = r.status_code == 200 and bool(r.json().get("ok"))
            detail = str((r.json().get("result") or {}).get("username") or f"HTTP {r.status_code}")
        elif provider == "notion":
            r = await http.get(
                "https://api.notion.com/v1/users/me",
                headers={
                    "Authorization": f"Bearer {creds.get('api_key', '')}",
                    "Notion-Version": "2022-06-28",
                },
            )
            ok = r.status_code == 200
            detail = "Notion token verified" if ok else f"HTTP {r.status_code}"
        elif provider == "github":
            r = await http.get(
                "https://api.github.com/user",
                headers={
                    "Authorization": f"Bearer {creds.get('token', '')}",
                    "Accept": "application/vnd.github+json",
                },
            )
            ok = r.status_code == 200
            detail = str(r.json().get("login") or f"HTTP {r.status_code}")
        else:
            ok = bool(creds)
            detail = "Stored credential verified" if ok else "Empty credentials"

    new_status = "connected" if ok else "error"
    await sb_exec(
        lambda: (
            client.table("integration_connections")
            .update({"status": new_status, "last_tested_at": datetime.now(UTC).isoformat()})
            .eq("id", str(conn["id"]))
            .execute()
        )
    )
    return {"connected": ok, "status": new_status, "detail": detail}


async def execute_integration_node(
    *,
    node_type: str,
    config: dict[str, Any],
    client: Client,
    user_id: UUID,
    http_client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """Execute a real external integration / HTTP node using encrypted OAuth or API keys."""

    async def _run(http: httpx.AsyncClient) -> dict[str, Any]:
        if node_type == "action.http_request":
            method = str(config.get("method") or "GET").upper()
            if method not in {"GET", "POST", "PUT", "PATCH", "DELETE"}:
                raise ValidationError(f"Unsupported HTTP method '{method}'.")
            url = validate_external_url(str(config.get("url") or ""))
            headers = dict(config.get("headers") or {})
            if config.get("connection_id"):
                creds = await _get_connection_creds(
                    client,
                    user_id=user_id,
                    provider="http_bearer",
                    connection_id=str(config["connection_id"]),
                )
                hdr_name = str(creds.get("header_name") or "Authorization")
                tok = str(creds.get("token") or "")
                if tok:
                    headers.setdefault(
                        hdr_name, f"Bearer {tok}" if hdr_name.lower() == "authorization" else tok
                    )
            resp = await http.request(
                method,
                url,
                headers=headers,
                params=config.get("query") or None,
                json=config.get("body") if method in {"POST", "PUT", "PATCH"} else None,
            )
            try:
                body_out: Any = resp.json()
            except Exception:
                body_out = resp.text[:8000]
            return {
                "status_code": resp.status_code,
                "ok": 200 <= resp.status_code < 300,
                "data": body_out,
                "output_data": body_out
                if isinstance(body_out, dict)
                else {"body": body_out, "status_code": resp.status_code},
            }

        if node_type == "integration.google_sheets":
            token = await get_valid_google_access_token(
                client, user_id=user_id, connection_id=config.get("connection_id")
            )
            hdrs = {"Authorization": f"Bearer {token}"}
            op = str(config.get("operation") or "append_row")
            sheet_id = str(config.get("spreadsheet_id") or "")
            rng = str(config.get("range") or "Sheet1!A1")

            if op == "create_spreadsheet":
                r = await http.post(
                    "https://sheets.googleapis.com/v4/spreadsheets",
                    headers=hdrs,
                    json={"properties": {"title": str(config.get("title") or "AgentFlow Leads")}},
                )
                r.raise_for_status()
                d = r.json()
                return {
                    "operation": op,
                    "spreadsheet_id": d.get("spreadsheetId"),
                    "spreadsheet_url": d.get("spreadsheetUrl"),
                    "output_data": d,
                }
            if not sheet_id:
                raise ValidationError("Google Sheets node requires 'spreadsheet_id'.")
            if op == "read_rows":
                r = await http.get(
                    f"https://sheets.googleapis.com/v4/spreadsheets/{sheet_id}/values/{rng}",
                    headers=hdrs,
                )
                r.raise_for_status()
                d = r.json()
                return {"operation": op, "values": d.get("values", []), "output_data": d}
            if op == "append_row":
                row_vals = config.get("values") or []
                if isinstance(row_vals, list) and row_vals and not isinstance(row_vals[0], list):
                    row_vals = [row_vals]
                r = await http.post(
                    f"https://sheets.googleapis.com/v4/spreadsheets/{sheet_id}/values/{rng}:append",
                    headers=hdrs,
                    params={"valueInputOption": "USER_ENTERED"},
                    json={"values": row_vals},
                )
                r.raise_for_status()
                d = r.json()
                return {"operation": op, "updates": d.get("updates", {}), "output_data": d}
            if op == "update_row":
                row_vals = config.get("values") or []
                if isinstance(row_vals, list) and row_vals and not isinstance(row_vals[0], list):
                    row_vals = [row_vals]
                r = await http.put(
                    f"https://sheets.googleapis.com/v4/spreadsheets/{sheet_id}/values/{rng}",
                    headers=hdrs,
                    params={"valueInputOption": "USER_ENTERED"},
                    json={"values": row_vals},
                )
                r.raise_for_status()
                return {"operation": op, "output_data": r.json()}
            if op == "find_rows":
                r = await http.get(
                    f"https://sheets.googleapis.com/v4/spreadsheets/{sheet_id}/values/{rng}",
                    headers=hdrs,
                )
                r.raise_for_status()
                rows = r.json().get("values", [])
                needle = str(config.get("search_value") or "").lower()
                matches = [rw for rw in rows if any(needle in str(cell).lower() for cell in rw)]
                return {
                    "operation": op,
                    "matches": matches,
                    "count": len(matches),
                    "output_data": {"matches": matches},
                }

        if node_type == "integration.google_forms":
            token = await get_valid_google_access_token(
                client, user_id=user_id, connection_id=config.get("connection_id")
            )
            hdrs = {"Authorization": f"Bearer {token}"}
            form_id = str(config.get("form_id") or "")
            if not form_id:
                raise ValidationError("Google Forms node requires 'form_id'.")
            op = str(config.get("operation") or "list_responses")
            url = (
                f"https://forms.googleapis.com/v1/forms/{form_id}"
                if op == "get_form"
                else f"https://forms.googleapis.com/v1/forms/{form_id}/responses"
            )
            r = await http.get(url, headers=hdrs)
            r.raise_for_status()
            d = r.json()
            return {"operation": op, "output_data": d, **d}

        if node_type == "integration.gmail":
            token = await get_valid_google_access_token(
                client, user_id=user_id, connection_id=config.get("connection_id")
            )
            hdrs = {"Authorization": f"Bearer {token}"}
            op = str(config.get("operation") or "create_draft")

            if op == "list_messages":
                r = await http.get(
                    "https://gmail.googleapis.com/gmail/v1/users/me/messages",
                    headers=hdrs,
                    params={
                        "q": str(config.get("query") or ""),
                        "maxResults": int(config.get("max_results") or 10),
                    },
                )
                r.raise_for_status()
                return {"operation": op, "output_data": r.json()}

            if op == "read_message":
                mid = str(config.get("message_id") or "")
                r = await http.get(
                    f"https://gmail.googleapis.com/gmail/v1/users/me/messages/{mid}", headers=hdrs
                )
                r.raise_for_status()
                return {"operation": op, "output_data": r.json()}

            msg = EmailMessage()
            msg["To"] = str(config.get("to") or "")
            msg["Subject"] = str(config.get("subject") or "Follow-up")
            if config.get("thread_id") and config.get("in_reply_to"):
                msg["In-Reply-To"] = str(config["in_reply_to"])
            msg.set_content(str(config.get("body") or ""))
            raw_b64 = base64.urlsafe_b64encode(msg.as_bytes()).decode("ascii")
            payload_body: dict[str, Any] = {"raw": raw_b64}
            if config.get("thread_id"):
                payload_body["threadId"] = str(config["thread_id"])

            if op == "create_draft":
                r = await http.post(
                    "https://gmail.googleapis.com/gmail/v1/users/me/drafts",
                    headers=hdrs,
                    json={"message": payload_body},
                )
                r.raise_for_status()
                d = r.json()
                return {"operation": op, "draft_id": d.get("id"), "output_data": d}

            r = await http.post(
                "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
                headers=hdrs,
                json=payload_body,
            )
            r.raise_for_status()
            d = r.json()
            return {"operation": op, "message_id": d.get("id"), "sent": True, "output_data": d}

        if node_type == "integration.google_drive":
            token = await get_valid_google_access_token(
                client, user_id=user_id, connection_id=config.get("connection_id")
            )
            hdrs = {"Authorization": f"Bearer {token}"}
            op = str(config.get("operation") or "list_files")
            if op == "list_files":
                r = await http.get(
                    "https://www.googleapis.com/drive/v3/files",
                    headers=hdrs,
                    params={"pageSize": 20},
                )
                r.raise_for_status()
                return {"operation": op, "output_data": r.json()}
            if op == "create_folder":
                r = await http.post(
                    "https://www.googleapis.com/drive/v3/files",
                    headers=hdrs,
                    json={
                        "name": str(config.get("folder_name") or "AgentFlow"),
                        "mimeType": "application/vnd.google-apps.folder",
                    },
                )
                r.raise_for_status()
                return {"operation": op, "output_data": r.json()}
            if op == "get_metadata":
                fid = str(config.get("file_id") or "")
                r = await http.get(f"https://www.googleapis.com/drive/v3/files/{fid}", headers=hdrs)
                r.raise_for_status()
                return {"operation": op, "output_data": r.json()}

        if node_type == "integration.google_calendar":
            token = await get_valid_google_access_token(
                client, user_id=user_id, connection_id=config.get("connection_id")
            )
            hdrs = {"Authorization": f"Bearer {token}"}
            op = str(config.get("operation") or "create_event")
            cal_id = str(config.get("calendar_id") or "primary")
            if op == "list_events":
                r = await http.get(
                    f"https://www.googleapis.com/calendar/v3/calendars/{cal_id}/events",
                    headers=hdrs,
                )
                r.raise_for_status()
                return {"operation": op, "output_data": r.json()}
            ev_body = {
                "summary": str(config.get("summary") or "Lead Follow-up"),
                "description": str(config.get("description") or ""),
                "start": {
                    "dateTime": str(
                        config.get("start_iso")
                        or (datetime.now(UTC) + timedelta(days=1)).isoformat()
                    )
                },
                "end": {
                    "dateTime": str(
                        config.get("end_iso")
                        or (datetime.now(UTC) + timedelta(days=1, minutes=30)).isoformat()
                    )
                },
            }
            r = await http.post(
                f"https://www.googleapis.com/calendar/v3/calendars/{cal_id}/events",
                headers=hdrs,
                json=ev_body,
            )
            r.raise_for_status()
            return {"operation": op, "output_data": r.json()}

        if node_type == "integration.slack":
            creds = await _get_connection_creds(
                client, user_id=user_id, provider="slack", connection_id=config.get("connection_id")
            )
            text = str(config.get("text") or "")
            if creds.get("webhook_url"):
                wh_url = validate_external_url(str(creds["webhook_url"]))
                r = await http.post(wh_url, json={"text": text})
                r.raise_for_status()
                return {"delivered": True, "output_data": {"delivered": True, "text": text}}
            r = await http.post(
                "https://slack.com/api/chat.postMessage",
                headers={"Authorization": f"Bearer {creds.get('bot_token', '')}"},
                json={"channel": str(config.get("channel") or "#general"), "text": text},
            )
            r.raise_for_status()
            return {"delivered": bool(r.json().get("ok")), "output_data": r.json()}

        if node_type == "integration.telegram":
            creds = await _get_connection_creds(
                client,
                user_id=user_id,
                provider="telegram",
                connection_id=config.get("connection_id"),
            )
            r = await http.post(
                f"https://api.telegram.org/bot{creds.get('bot_token', '')}/sendMessage",
                json={
                    "chat_id": str(config.get("chat_id") or ""),
                    "text": str(config.get("text") or ""),
                },
            )
            r.raise_for_status()
            return {"delivered": True, "output_data": r.json()}

        if node_type == "integration.notion":
            creds = await _get_connection_creds(
                client,
                user_id=user_id,
                provider="notion",
                connection_id=config.get("connection_id"),
            )
            hdrs = {
                "Authorization": f"Bearer {creds.get('api_key', '')}",
                "Notion-Version": "2022-06-28",
            }
            op = str(config.get("operation") or "query_database")
            db_id = str(config.get("database_id") or "")
            if op == "create_page":
                r = await http.post(
                    "https://api.notion.com/v1/pages",
                    headers=hdrs,
                    json={
                        "parent": {"database_id": db_id},
                        "properties": config.get("properties") or {},
                    },
                )
            else:
                r = await http.post(
                    f"https://api.notion.com/v1/databases/{db_id}/query", headers=hdrs, json={}
                )
            r.raise_for_status()
            return {"operation": op, "output_data": r.json()}

        if node_type == "integration.github":
            creds = await _get_connection_creds(
                client,
                user_id=user_id,
                provider="github",
                connection_id=config.get("connection_id"),
            )
            hdrs = {
                "Authorization": f"Bearer {creds.get('token', '')}",
                "Accept": "application/vnd.github+json",
            }
            repo = str(config.get("repo") or "")
            op = str(config.get("operation") or "list_issues")
            if op == "create_issue":
                r = await http.post(
                    f"https://api.github.com/repos/{repo}/issues",
                    headers=hdrs,
                    json={
                        "title": str(config.get("title") or "Workflow Issue"),
                        "body": str(config.get("body") or ""),
                    },
                )
            else:
                r = await http.get(f"https://api.github.com/repos/{repo}/issues", headers=hdrs)
            r.raise_for_status()
            return {"operation": op, "output_data": r.json()}

        raise ValidationError(f"Unsupported integration node '{node_type}'.")

    if http_client is not None:
        return await _run(http_client)
    async with httpx.AsyncClient(timeout=15.0, follow_redirects=False) as http:
        return await _run(http)
