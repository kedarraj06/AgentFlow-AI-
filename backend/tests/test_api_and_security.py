"""API contract, health check, config validation, and auth enforcement tests."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import app


def test_health_endpoint_returns_ok_and_request_id() -> None:
    client = TestClient(app)
    resp = client.get("/api/v1/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert resp.headers.get("X-Request-ID", "").startswith("req_")


def test_protected_routes_require_bearer_token() -> None:
    client = TestClient(app)
    for path in [
        "/api/v1/me",
        "/api/v1/agents",
        "/api/v1/workflows",
        "/api/v1/executions",
        "/api/v1/approvals",
        "/api/v1/analytics/overview",
    ]:
        resp = client.get(path)
        assert resp.status_code == 401
        body = resp.json()
        assert body["error"]["code"] == "UNAUTHORIZED"
        assert "request_id" in body["error"]


def test_supabase_config_validation_without_database_url() -> None:
    empty = Settings(
        _env_file=None, supabase_url="", supabase_secret_key="", supabase_service_role_key=""
    )
    assert empty.is_supabase_configured is False
    assert "SUPABASE_URL" in empty.missing_supabase_vars()

    valid = Settings(
        _env_file=None,
        supabase_url="https://example.supabase.co/rest/v1/",
        supabase_secret_key="sb_secret_test_value",
    )
    assert valid.is_supabase_configured is True
    assert valid.supabase_base_url == "https://example.supabase.co"
    assert valid.resolved_supabase_key == "sb_secret_test_value"
