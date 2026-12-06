"""Comprehensive end-to-end tests for 3-mode workflows, Google Form Lead Automation, HITL edit-and-approve, isolated code sandbox, integrations, and security."""

from __future__ import annotations

import copy
import json
import uuid
from datetime import UTC, datetime
from typing import Any
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.api.dependencies import get_bootstrapped_user, get_supabase_client
from app.core.config import Settings
from app.core.crypto import decrypt_credentials, encrypt_credentials, mask_credential_preview
from app.core.exceptions import ValidationError
from app.core.security import AuthenticatedUser
from app.main import app
from app.orchestration.engine import OrchestrationEngine
from app.orchestration.expressions import ExpressionError, evaluate_expression
from app.providers.base import BaseLLMProvider, LLMRequest, LLMResponse
from app.services.code_sandbox import execute_code_node
from app.services.cron_utils import compute_next_cron_run, validate_cron_expression
from app.services.integrations import build_google_oauth_url, verify_google_oauth_state


class _FakeResult:
    def __init__(self, data: list[dict[str, Any]], count: int | None = None) -> None:
        self.data = data
        self.count = len(data) if count is None else count


class _FakeTableQuery:
    def __init__(self, db: dict[str, list[dict[str, Any]]], table_name: str) -> None:
        self._db = db
        self._table = table_name
        self._op = "select"
        self._payload: Any = None
        self._filters: list[tuple[str, str, Any]] = []
        self._or_expr: str | None = None
        self._order_col: str | None = None
        self._order_desc = False
        self._limit: int | None = None
        self._range: tuple[int, int] | None = None
        self._count_exact = False

    def select(self, _cols: str = "*", count: str | None = None) -> _FakeTableQuery:
        self._op = "select"
        self._count_exact = count == "exact"
        return self

    def insert(self, payload: dict[str, Any] | list[dict[str, Any]]) -> _FakeTableQuery:
        self._op = "insert"
        self._payload = payload
        return self

    def update(self, payload: dict[str, Any]) -> _FakeTableQuery:
        self._op = "update"
        self._payload = payload
        return self

    def upsert(self, payload: dict[str, Any], on_conflict: str | None = None) -> _FakeTableQuery:
        del on_conflict
        self._op = "upsert"
        self._payload = payload
        return self

    def delete(self) -> _FakeTableQuery:
        self._op = "delete"
        return self

    def eq(self, col: str, val: Any) -> _FakeTableQuery:
        self._filters.append(("eq", col, val))
        return self

    def neq(self, col: str, val: Any) -> _FakeTableQuery:
        self._filters.append(("neq", col, val))
        return self

    def ilike(self, col: str, pattern: str) -> _FakeTableQuery:
        self._filters.append(("ilike", col, pattern))
        return self

    def lte(self, col: str, val: Any) -> _FakeTableQuery:
        self._filters.append(("lte", col, val))
        return self

    def in_(self, col: str, vals: list[Any]) -> _FakeTableQuery:
        self._filters.append(("in", col, set(vals)))
        return self

    def or_(self, expr: str) -> _FakeTableQuery:
        self._or_expr = expr
        return self

    def order(self, col: str, desc: bool = False) -> _FakeTableQuery:
        self._order_col = col
        self._order_desc = desc
        return self

    def limit(self, n: int) -> _FakeTableQuery:
        self._limit = n
        return self

    def range(self, start: int, end: int) -> _FakeTableQuery:
        self._range = (start, end)
        return self

    def _matches(self, row: dict[str, Any]) -> bool:
        for op, col, val in self._filters:
            rv = row.get(col)
            if op == "eq":
                if (
                    str(rv) != str(val)
                    if isinstance(val, (uuid.UUID, str)) and rv is not None
                    else rv != val
                ):
                    return False
            elif op == "neq":
                if str(rv) == str(val):
                    return False
            elif op == "lte":
                if rv is None or str(rv) > str(val):
                    return False
            elif op == "in":
                if rv not in val:
                    return False
            elif op == "ilike":
                needle = str(val).strip("%").lower()
                if needle not in str(rv or "").lower():
                    return False
        if self._or_expr:
            hit = False
            for clause in self._or_expr.split(","):
                parts = clause.split(".ilike.")
                if len(parts) == 2:
                    c_name, pat = parts[0].strip(), parts[1].strip("%").lower()
                    if pat in str(row.get(c_name) or "").lower():
                        hit = True
                        break
            if not hit:
                return False
        return True

    def execute(self) -> _FakeResult:
        rows = self._db.setdefault(self._table, [])
        now_iso = datetime.now(UTC).isoformat()

        if self._op == "insert":
            items = self._payload if isinstance(self._payload, list) else [self._payload]
            inserted = []
            for item in items:
                row = copy.deepcopy(item)
                row.setdefault("id", str(uuid.uuid4()))
                row.setdefault("created_at", now_iso)
                row.setdefault("updated_at", now_iso)
                rows.append(row)
                inserted.append(copy.deepcopy(row))
            return _FakeResult(inserted)

        if self._op == "upsert":
            row = copy.deepcopy(self._payload)
            row.setdefault("id", str(uuid.uuid4()))
            row.setdefault("created_at", now_iso)
            row.setdefault("updated_at", now_iso)
            rows.append(row)
            return _FakeResult([copy.deepcopy(row)])

        if self._op == "update":
            updated = []
            for r in rows:
                if self._matches(r):
                    r.update(copy.deepcopy(self._payload))
                    r["updated_at"] = now_iso
                    updated.append(copy.deepcopy(r))
            return _FakeResult(updated)

        if self._op == "delete":
            kept = []
            deleted = []
            for r in rows:
                if self._matches(r):
                    deleted.append(copy.deepcopy(r))
                else:
                    kept.append(r)
            self._db[self._table] = kept
            return _FakeResult(deleted)

        matched = [copy.deepcopy(r) for r in rows if self._matches(r)]
        total = len(matched)
        if self._order_col:
            matched.sort(key=lambda x: str(x.get(self._order_col) or ""), reverse=self._order_desc)
        if self._range is not None:
            start, end = self._range
            matched = matched[start : end + 1]
        elif self._limit is not None:
            matched = matched[: self._limit]

        # Hydrate workflow_steps relation when workflows queried in fake DB
        if self._table == "workflows":
            all_steps = self._db.get("workflow_steps", [])
            for w in matched:
                w_steps = [copy.deepcopy(s) for s in all_steps if s.get("workflow_id") == w["id"]]
                w_steps.sort(key=lambda s: int(s.get("step_order") or 0))
                w["workflow_steps"] = w_steps

        return _FakeResult(matched, count=total if self._count_exact else None)


class FakeSupabaseClient:
    """In-memory multi-table Supabase emulator sufficient for full FastAPI + Engine E2E runs."""

    def __init__(self) -> None:
        self.db: dict[str, list[dict[str, Any]]] = {
            "profiles": [],
            "agents": [],
            "workflows": [],
            "workflow_steps": [],
            "workflow_versions": [],
            "executions": [],
            "agent_outputs": [],
            "execution_logs": [],
            "approval_requests": [],
            "model_usage": [],
            "integration_connections": [],
            "workflow_triggers": [],
            "webhook_receipts": [],
            "business_leads": [],
            "workflow_artifacts": [],
        }

    def table(self, name: str) -> _FakeTableQuery:
        return _FakeTableQuery(self.db, name)


class _ForbiddenLLMProvider(BaseLLMProvider):
    provider_name = "forbidden"

    async def generate(self, request: LLMRequest) -> LLMResponse:
        raise AssertionError(
            f"LLM should NEVER be called in zero-token automation mode! ({request.prompt})"
        )


def test_expression_evaluator_safe_resolution_and_injection_defense() -> None:
    ctx = {
        "trigger": {
            "output": {
                "email": "lead@acme.com",
                "nested": {"budget": 75000, "tags": ["enterprise", "urgent"]},
            }
        }
    }
    assert evaluate_expression("{{trigger.output.email}}", ctx) == "lead@acme.com"
    assert evaluate_expression("{{trigger.output.nested.tags[0]}}", ctx) == "enterprise"
    assert evaluate_expression("{{trigger.output.missing | 'fallback'}}", ctx) == "fallback"
    assert (
        evaluate_expression(
            "Hello {{trigger.output.email}} (budget={{trigger.output.nested.budget}})", ctx
        )
        == "Hello lead@acme.com (budget=75000)"
    )
    # Private/dunder traversal must never resolve internals
    with pytest.raises(ExpressionError):
        evaluate_expression("{{trigger.__class__.__mro__}}", ctx, strict=True)


@pytest.mark.asyncio
async def test_code_sandbox_executes_python_and_blocks_secret_access() -> None:
    res = await execute_code_node(
        runtime="python",
        code="email = input_data.get('email', '')\nresult = {'domain': email.split('@')[-1], 'count': 2}",
        input_data={"email": "founder@startup.io"},
    )
    assert res["result"] == {"domain": "startup.io", "count": 2}

    jt = await execute_code_node(
        runtime="json_transform",
        code=json.dumps({"name": "{{input.customer_name}}", "budget": "{{input.budget}}"}),
        input_data={"customer_name": "Alice", "budget": 90000, "ignored": "x"},
    )
    assert jt["result"] == {"name": "Alice", "budget": 90000}

    with pytest.raises(ValidationError, match="restricted"):
        await execute_code_node(
            runtime="python",
            code="import os\nresult = {'env': dict(os.environ)}",
            input_data={},
        )


def test_credential_encryption_masking_and_oauth_state_verification() -> None:
    settings = Settings(
        _env_file=None,
        app_env="test",
        google_client_id="gid",
        google_client_secret="gsec",
        google_oauth_redirect_uri="http://localhost:8000/cb",
    )
    secret_payload = {"api_key": "sk-proj-verysecret1234567890", "refresh_token": "1//09abcdef"}
    cipher = encrypt_credentials(secret_payload, settings)
    assert "verysecret" not in cipher
    assert decrypt_credentials(cipher, settings) == secret_payload
    masked = mask_credential_preview(secret_payload)
    assert "verysecret" not in json.dumps(masked)
    assert masked["api_key"].endswith("7890")

    uid = uuid.uuid4()
    url = build_google_oauth_url(uid, settings)
    assert "accounts.google.com" in url
    state = [p.split("=", 1)[1] for p in url.split("?")[1].split("&") if p.startswith("state=")][0]
    from urllib.parse import unquote

    assert verify_google_oauth_state(unquote(state), settings) == uid
    with pytest.raises(ValidationError):
        verify_google_oauth_state("tampered:nonce:badhex", settings)


def test_cron_validation_and_next_run_computation() -> None:
    validate_cron_expression("*/15 * * * *")
    nxt = compute_next_cron_run("*/15 * * * *", after=datetime(2026, 12, 6, 10, 2, tzinfo=UTC))
    assert nxt.minute % 15 == 0
    with pytest.raises(ValueError):
        validate_cron_expression("bad cron")


@pytest.mark.asyncio
async def test_zero_llm_automation_workflow_consumes_zero_tokens_and_branches() -> None:
    sb = FakeSupabaseClient()
    uid = uuid.uuid4()
    wf_id = uuid.uuid4()
    ver_id = uuid.uuid4()
    exec_id = uuid.uuid4()
    now_iso = datetime.now(UTC).isoformat()

    steps_snapshot = [
        {
            "step_key": "hook",
            "title": "Webhook Trigger",
            "node_type": "trigger.webhook",
            "depends_on": [],
            "step_order": 0,
        },
        {
            "step_key": "check",
            "title": "Check High Value",
            "node_type": "logic.if_else",
            "depends_on": ["hook"],
            "step_order": 1,
            "config_json": {
                "operator": "gte",
                "left_value": "{{trigger.output.amount}}",
                "right_value": 1000,
            },
        },
        {
            "step_key": "vip_code",
            "title": "Compute Discount",
            "node_type": "code.python",
            "depends_on": ["check"],
            "step_order": 2,
            "edge_metadata": [{"source": "check", "source_handle": "true"}],
            "config_json": {"code": "result = {'vip': True, 'discount_pct': 15}"},
        },
        {
            "step_key": "std_out",
            "title": "Standard Path",
            "node_type": "output.json",
            "depends_on": ["check"],
            "step_order": 3,
            "edge_metadata": [{"source": "check", "source_handle": "false"}],
            "config_json": {},
        },
    ]
    sb.db["workflows"].append(
        {
            "id": str(wf_id),
            "user_id": str(uid),
            "name": "Zero LLM Flow",
            "mode": "automation",
            "current_version_id": str(ver_id),
        }
    )
    for st in steps_snapshot:
        sb.db["workflow_steps"].append({"id": str(uuid.uuid4()), "workflow_id": str(wf_id), **st})
    sb.db["workflow_versions"].append(
        {
            "id": str(ver_id),
            "workflow_id": str(wf_id),
            "user_id": str(uid),
            "version_number": 1,
            "definition_snapshot": {"steps": steps_snapshot},
        }
    )
    sb.db["executions"].append(
        {
            "id": str(exec_id),
            "user_id": str(uid),
            "workflow_id": str(wf_id),
            "workflow_version_id": str(ver_id),
            "objective": "Process incoming order",
            "status": "queued",
            "input_payload": {"initial_input": {"amount": 2500}},
            "token_budget": 100000,
            "step_count": 0,
            "tool_call_count": 0,
            "total_input_tokens": 0,
            "total_output_tokens": 0,
            "total_estimated_cost_usd": "0",
            "created_at": now_iso,
        }
    )

    engine = OrchestrationEngine(sb, provider=_ForbiddenLLMProvider())
    res = await engine.execute(exec_id)
    assert res["status"] == "completed"
    assert res["total_input_tokens"] == 0
    assert res["total_output_tokens"] == 0

    outputs = {
        o["step_key"]: o for o in sb.db["agent_outputs"] if o["execution_id"] == str(exec_id)
    }
    assert outputs["vip_code"]["status"] == "completed"
    assert outputs["vip_code"]["output_payload"]["result"]["vip"] is True
    assert outputs["std_out"]["status"] == "skipped"


def test_mandatory_google_forms_lead_automation_e2e_lifecycle() -> None:
    """E2E: Template -> Trigger -> Webhook Dedup -> Lead Scoring -> Sheets Mock -> HITL Edit & Approve -> Gmail Mock -> Leads KPIs & XLSX."""
    sb = FakeSupabaseClient()
    user_a = AuthenticatedUser(id=uuid.uuid4(), email="owner@agentflow.ai")
    user_b = AuthenticatedUser(id=uuid.uuid4(), email="other@agentflow.ai")
    current_user = user_a

    from app.core.config import get_settings

    # Connected encrypted Google OAuth credentials for owner
    enc_google = encrypt_credentials(
        {
            "access_token": "ya29.mock-token",
            "refresh_token": "1//mock-refresh",
            "email": "sales@agentflow.ai",
        },
        get_settings(),
    )
    sb.db["integration_connections"].append(
        {
            "id": str(uuid.uuid4()),
            "user_id": str(user_a.id),
            "provider": "google",
            "account_label": "sales@agentflow.ai",
            "auth_type": "oauth2",
            "status": "connected",
            "scopes": [
                "https://www.googleapis.com/auth/spreadsheets",
                "https://www.googleapis.com/auth/gmail.send",
            ],
            "encrypted_credentials": enc_google,
            "metadata_json": {"email": "sales@agentflow.ai"},
            "expires_at": "2099-01-01T00:00:00+00:00",
            "created_at": datetime.now(UTC).isoformat(),
            "updated_at": datetime.now(UTC).isoformat(),
        }
    )

    app.dependency_overrides[get_bootstrapped_user] = lambda: current_user
    app.dependency_overrides[get_supabase_client] = lambda: sb

    recorded_http_calls: list[dict[str, Any]] = []

    class _MockTransport(httpx.AsyncBaseTransport):
        async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
            body = json.loads(request.content.decode("utf-8")) if request.content else {}
            recorded_http_calls.append(
                {"url": str(request.url), "method": request.method, "body": body}
            )
            if "sheets.googleapis.com" in str(request.url):
                return httpx.Response(200, json={"updates": {"updatedRange": "Leads!A2:G2"}})
            if "gmail.googleapis.com" in str(request.url):
                return httpx.Response(200, json={"id": "msg_mock_123", "threadId": "thr_mock_123"})
            return httpx.Response(404, json={"error": "unexpected url"})

    real_async_client = httpx.AsyncClient

    def _patched_async_client(*_args, **_kwargs):
        return real_async_client(transport=_MockTransport())

    try:
        with (
            patch("app.api.v1.routers.triggers.get_supabase", return_value=sb),
            patch("app.services.integrations.httpx.AsyncClient", side_effect=_patched_async_client),
        ):
            client = TestClient(app)

            # 1. Instantiate Google Forms Lead Automation template
            t_resp = client.post(
                "/api/v1/templates/google-form-lead-automation/use",
                json={"name": "Inbound Form Automation"},
            )
            assert t_resp.status_code == 201
            wf_data = t_resp.json()
            assert wf_data["mode"] == "hybrid"

            # 2. Fetch created Google Form trigger & test wrong webhook token rejection
            trigs = client.get(f"/api/v1/triggers?workflow_id={wf_data['id']}").json()["items"]
            assert len(trigs) == 1
            trig = trigs[0]
            bad_hook = client.post(
                f"/api/v1/hooks/{trig['id']}/wrong-token", json={"email": "a@b.com"}
            )
            assert bad_hook.status_code == 422

            # 3. Submit Hot Google Form lead payload + verify duplicate protection
            lead_payload = {
                "customer_name": "Priya Nair",
                "company_name": "Apex Logistics",
                "email": "priya@apexlogistics.com",
                "phone": "+1-415-555-0192",
                "product_requirement": "Custom enterprise multi-warehouse workflow automation & CRM integration",
                "quantity": 120,
                "budget": 85000,
                "delivery_date": "urgent this month",
                "source": "google_forms",
            }
            hook1 = client.post(
                f"/api/v1/hooks/{trig['id']}/{trig['webhook_token']}", json=lead_payload
            )
            assert hook1.status_code == 202
            assert hook1.json()["duplicate"] is False
            exec_id = hook1.json()["execution_id"]

            hook2 = client.post(
                f"/api/v1/hooks/{trig['id']}/{trig['webhook_token']}", json=lead_payload
            )
            assert hook2.status_code == 202
            assert hook2.json()["duplicate"] is True

            # 4. Run Part A: pauses at HITL approval BEFORE sending Gmail!
            import asyncio

            engine = OrchestrationEngine(sb, provider=_ForbiddenLLMProvider())
            part_a = asyncio.run(engine.execute(uuid.UUID(exec_id)))
            assert part_a["status"] == "waiting_for_approval"

            # Sheets write succeeded before approval pause, Gmail did NOT fire yet
            assert any("sheets.googleapis.com" in c["url"] for c in recorded_http_calls)
            assert not any("gmail.googleapis.com" in c["url"] for c in recorded_http_calls)

            # Lead record exists & scored Hot
            leads_list = client.get("/api/v1/leads").json()["items"]
            assert len(leads_list) == 1
            assert leads_list[0]["lead_category"] == "Hot"
            assert leads_list[0]["lead_score"] >= 80
            assert leads_list[0]["email_sent"] is False

            # 5. Cross-user isolation check on approval & lead
            current_user = user_b
            assert client.get("/api/v1/leads").json()["items"] == []
            assert (
                client.patch(
                    f"/api/v1/leads/{leads_list[0]['id']}", json={"lead_status": "qualified"}
                ).status_code
                == 404
            )
            current_user = user_a

            # 6. Owner inspects pending approval, edits subject/body & approves!
            approvals = client.get("/api/v1/approvals?status=pending").json()["items"]
            assert len(approvals) == 1
            appr_id = approvals[0]["id"]
            dec_resp = client.post(
                f"/api/v1/approvals/{appr_id}/decision",
                json={
                    "decision": "approve",
                    "note": "Edited greeting and approved",
                    "edited_payload": {
                        "arguments": {
                            "to": "priya@apexlogistics.com",
                            "subject": "Welcome to AgentFlow AI — Apex Logistics",
                            "body": "Hi Priya, approved tailored proposal attached!",
                        }
                    },
                },
            )
            assert dec_resp.status_code == 200
            assert dec_resp.json()["status"] == "approved"

            # 7. Run Part B: executes approved Gmail node with edited payload & completes workflow
            part_b = asyncio.run(engine.execute(uuid.UUID(exec_id)))
            assert part_b["status"] == "completed"
            assert any("gmail.googleapis.com" in c["url"] for c in recorded_http_calls)

            # Lead updated cleanly to contacted + email_sent=True
            updated_leads = client.get("/api/v1/leads").json()["items"]
            assert updated_leads[0]["lead_status"] == "contacted"
            assert updated_leads[0]["email_sent"] is True

            # 8. Also submit a Cold lead -> should route to cold_archive and skip HITL & Gmail
            cold_payload = {
                "customer_name": "Curious Student",
                "email": "student@example.org",
                "product_requirement": "Just testing",
                "budget": 0,
            }
            cold_hook = client.post(
                f"/api/v1/hooks/{trig['id']}/{trig['webhook_token']}", json=cold_payload
            )
            cold_exec_id = cold_hook.json()["execution_id"]
            gmail_count_before = sum(
                1 for c in recorded_http_calls if "gmail.googleapis.com" in c["url"]
            )
            cold_res = asyncio.run(engine.execute(uuid.UUID(cold_exec_id)))
            assert cold_res["status"] == "completed"
            gmail_count_after = sum(
                1 for c in recorded_http_calls if "gmail.googleapis.com" in c["url"]
            )
            assert gmail_count_after == gmail_count_before

            # 9. Verify Real Lead Stats API & XLSX Export
            stats = client.get("/api/v1/leads/stats").json()
            assert stats["total_leads"] == 2
            assert stats["hot_leads"] == 1
            assert stats["cold_leads"] == 1
            assert stats["contacted_leads"] == 1
            assert stats["pipeline_budget_usd"] == 85000.0

            xlsx_resp = client.get("/api/v1/leads/export?format=xlsx")
            assert xlsx_resp.status_code == 200
            assert xlsx_resp.content[:2] == b"PK"

            # 10. Universal Node catalog endpoint
            nodes_resp = client.get("/api/v1/workflows/nodes")
            assert nodes_resp.status_code == 200
            node_types = {n["node_type"] for n in nodes_resp.json()["items"]}
            assert {
                "trigger.google_form",
                "logic.lead_score",
                "code.python",
                "integration.gmail",
                "hitl.approval",
            }.issubset(node_types)
    finally:
        app.dependency_overrides.clear()


def test_integrations_crud_and_ai_workflow_generation() -> None:
    """Verify integration API-key encryption/masking + AI workflow generation & security checks."""
    sb = FakeSupabaseClient()
    owner = AuthenticatedUser(id=uuid.uuid4(), email="owner@agentflow.ai")
    intruder = AuthenticatedUser(id=uuid.uuid4(), email="intruder@agentflow.ai")
    current_user = owner

    app.dependency_overrides[get_bootstrapped_user] = lambda: current_user
    app.dependency_overrides[get_supabase_client] = lambda: sb

    class _MockPlannerLLM(BaseLLMProvider):
        provider_name = "gemini"

        async def generate(self, request: LLMRequest) -> LLMResponse:
            del request
            return LLMResponse(
                content="{}",
                parsed_output={
                    "suggested_name": "Slack Incident Notifier",
                    "description": "Validate alert webhook and notify Slack.",
                    "mode": "automation",
                    "category": "operations",
                    "explanation": "Receives a webhook payload, validates email, and notifies Slack.",
                    "steps": [
                        {
                            "step_key": "hook_in",
                            "title": "Webhook",
                            "node_type": "trigger.webhook",
                            "depends_on": [],
                        },
                        {
                            "step_key": "validate_alert",
                            "title": "Validate Alert",
                            "node_type": "logic.validate_data",
                            "depends_on": ["hook_in"],
                            "config_json": {"required_fields": ["email"]},
                        },
                        {
                            "step_key": "notify_slack",
                            "title": "Notify Slack",
                            "node_type": "integration.slack",
                            "depends_on": ["validate_alert"],
                            "config_json": {"text": "Alert for {{trigger.output.email}}"},
                        },
                    ],
                },
                provider="gemini",
                model_name="gemini-2.5-flash",
                input_tokens=40,
                output_tokens=60,
            )

    try:
        client = TestClient(app)

        # 1. Connect OpenAI BYOK key and ensure raw key is never returned
        c_resp = client.post(
            "/api/v1/integrations/connect",
            json={
                "provider": "openai",
                "account_label": "Prod OpenAI",
                "credentials": {"api_key": "sk-super-secret-openai-9988"},
            },
        )
        assert c_resp.status_code == 201
        assert "super-secret" not in c_resp.text
        conn_id = c_resp.json()["id"]

        listed = client.get("/api/v1/integrations").json()["items"]
        assert len(listed) == 1
        assert listed[0]["masked_preview"]["api_key"].endswith("9988")

        # Cross-user cannot delete
        current_user = intruder
        assert client.delete(f"/api/v1/integrations/{conn_id}").status_code == 404
        current_user = owner

        # 2. AI Workflow Generator flags missing slack integration honestly
        with patch(
            "app.services.planner.resolve_llm_provider",
            new=AsyncMock(return_value=_MockPlannerLLM()),
        ):
            gen = client.post(
                "/api/v1/workflows/ai-generate",
                json={"prompt": "When a webhook arrives validate email and send Slack alert"},
            )
            assert gen.status_code == 200
            body = gen.json()
            assert body["mode"] == "automation"
            assert body["validation_passed"] is True
            assert "slack" in body["missing_integrations"]
            assert len(body["steps"]) == 3
    finally:
        app.dependency_overrides.clear()
