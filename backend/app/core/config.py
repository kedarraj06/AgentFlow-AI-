"""Typed application settings loaded from environment variables (Supabase-only backend)."""

from __future__ import annotations

from functools import lru_cache
from urllib.parse import urlparse

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings validated at startup without direct PostgreSQL URLs."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "AgentFlow AI"
    app_env: str = "development"
    debug: bool = False
    api_host: str = "0.0.0.0"
    api_port: int = 8000
    api_prefix: str = "/api/v1"
    log_level: str = "INFO"

    frontend_url: str = "http://localhost:3000"
    cors_origins: str = "http://localhost:3000"

    # Supabase client & Auth configuration (modern SUPABASE_SECRET_KEY or legacy SUPABASE_SERVICE_ROLE_KEY)
    supabase_url: str = ""
    supabase_secret_key: str = ""
    supabase_service_role_key: str = ""
    supabase_jwt_audience: str = "authenticated"

    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    gemini_fallback_model: str = "gemini-3.5-flash-lite"
    openai_api_key: str = ""
    anthropic_api_key: str = ""

    # Encryption & OAuth 2.0
    credential_encryption_key: str = ""
    google_client_id: str = ""
    google_client_secret: str = ""
    google_oauth_redirect_uri: str = ""

    max_workflow_steps: int = Field(default=25, ge=1, le=100)
    max_tool_calls: int = Field(default=40, ge=1, le=200)
    default_agent_timeout: int = Field(default=60, ge=5, le=300)
    max_agent_retries: int = Field(default=2, ge=0, le=5)
    default_workflow_token_budget: int = Field(default=100000, ge=1000)

    worker_poll_interval_seconds: float = 1.0
    worker_lease_seconds: int = 120
    enable_embedded_worker: bool = False

    @property
    def cors_origin_list(self) -> list[str]:
        """Parse comma-separated CORS origins into a clean allowlist."""
        origins = [
            item.strip().rstrip("/") for item in self.cors_origins.split(",") if item.strip()
        ]
        if self.frontend_url:
            fe = self.frontend_url.strip().rstrip("/")
            if fe and fe not in origins:
                origins.append(fe)
        return origins

    @property
    def supabase_base_url(self) -> str:
        """Return canonical Supabase project origin even if /rest/v1/ was appended."""
        raw = self.supabase_url.strip()
        if not raw:
            return ""
        parsed = urlparse(raw)
        if parsed.scheme and parsed.netloc:
            return f"{parsed.scheme}://{parsed.netloc}"
        return raw.rstrip("/")

    @property
    def resolved_supabase_key(self) -> str:
        """Return modern SUPABASE_SECRET_KEY if set, else legacy SUPABASE_SERVICE_ROLE_KEY."""
        secret = self.supabase_secret_key.strip()
        if secret and "replace-with" not in secret:
            return secret
        legacy = self.supabase_service_role_key.strip()
        if legacy and "replace-with" not in legacy:
            return legacy
        return ""

    def missing_supabase_vars(self) -> list[str]:
        """Identify missing or placeholder Supabase environment variable names (never values)."""
        missing: list[str] = []
        base = self.supabase_base_url
        if not base or "your-project-ref" in base or "replace-with" in base:
            missing.append("SUPABASE_URL")
        if not self.resolved_supabase_key:
            missing.append("SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY)")
        return missing

    @property
    def is_supabase_configured(self) -> bool:
        """Return True when Supabase URL and server key are present and non-placeholder."""
        return len(self.missing_supabase_vars()) == 0


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()
