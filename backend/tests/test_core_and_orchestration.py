"""Unit tests for DAG validation, SSRF protection, secret redaction, and AgentRunner."""

from __future__ import annotations

import json
import uuid

import pytest

from app.agents.runner import AgentRunner, AgentRuntimeConfig
from app.core.exceptions import ExternalProviderError, ValidationError
from app.core.logging import redact_value
from app.core.security import validate_external_url
from app.orchestration.validator import validate_workflow_dag
from app.providers.base import BaseLLMProvider, LLMRequest, LLMResponse
from app.schemas.workflows import WorkflowStepInput


class MockLLMProvider(BaseLLMProvider):
    provider_name = "mock"

    def __init__(self, responses: list[LLMResponse | Exception]) -> None:
        self._responses = list(responses)
        self.calls = 0

    async def generate(self, request: LLMRequest) -> LLMResponse:
        self.calls += 1
        item = self._responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


def test_dag_validation_orders_parallel_and_sequential_steps() -> None:
    aid = uuid.uuid4()
    steps = [
        WorkflowStepInput(
            step_key="write", title="Write", agent_id=aid, step_order=3, depends_on=["a1", "a2"]
        ),
        WorkflowStepInput(step_key="plan", title="Plan", agent_id=aid, step_order=0, depends_on=[]),
        WorkflowStepInput(
            step_key="a1", title="Research 1", agent_id=aid, step_order=1, depends_on=["plan"]
        ),
        WorkflowStepInput(
            step_key="a2", title="Research 2", agent_id=aid, step_order=2, depends_on=["plan"]
        ),
    ]
    ordered = validate_workflow_dag(steps, max_steps=10)
    keys = [s.step_key for s in ordered]
    assert keys[0] == "plan"
    assert keys[-1] == "write"
    assert set(keys[1:3]) == {"a1", "a2"}


def test_dag_validation_rejects_cycles() -> None:
    aid = uuid.uuid4()
    steps = [
        WorkflowStepInput(step_key="a", title="Step A", agent_id=aid, depends_on=["b"]),
        WorkflowStepInput(step_key="b", title="Step B", agent_id=aid, depends_on=["a"]),
    ]
    with pytest.raises(ValidationError, match="circular dependency"):
        validate_workflow_dag(steps)


def test_dag_validation_rejects_over_limit() -> None:
    aid = uuid.uuid4()
    steps = [WorkflowStepInput(step_key=f"s{i}", title=f"Step {i}", agent_id=aid) for i in range(6)]
    with pytest.raises(ValidationError, match="MAX_WORKFLOW_STEPS"):
        validate_workflow_dag(steps, max_steps=5)


def test_ssrf_blocks_localhost_and_metadata_ips() -> None:
    for bad in [
        "http://127.0.0.1:8000/secret",
        "http://localhost/admin",
        "http://169.254.169.254/latest/meta-data",
        "file:///etc/passwd",
        "http://10.0.0.5/internal",
    ]:
        with pytest.raises(ValidationError):
            validate_external_url(bad)


def test_log_redaction_masks_sensitive_keys_and_tokens() -> None:
    payload = {
        "api_key": "AIzaSySecretKey123456789012345",
        "nested": {"authorization": "Bearer abc.def.ghi", "safe": "hello"},
    }
    redacted = redact_value(payload)
    assert redacted["api_key"] == "[REDACTED]"
    assert redacted["nested"]["authorization"] == "[REDACTED]"
    assert redacted["nested"]["safe"] == "hello"


@pytest.mark.asyncio
async def test_agent_runner_retries_transient_error_and_pauses_on_sensitive_tool() -> None:
    provider = MockLLMProvider(
        [
            ExternalProviderError("Transient 503"),
            LLMResponse(
                content="{}",
                parsed_output={
                    "summary": "Prepared report, requesting webhook publish.",
                    "key_findings": ["Finding 1"],
                    "deliverable": "Draft",
                    "tool_call": {
                        "tool_key": "publish_webhook_report",
                        "arguments_json": json.dumps(
                            {
                                "target_url": "https://example.com/hook",
                                "report_title": "Test",
                                "summary": "Summary body",
                            }
                        ),
                        "reason": "Deliver report",
                    },
                },
                input_tokens=100,
                output_tokens=50,
                latency_ms=120,
                provider="mock",
                model_name="mock-1",
            ),
        ]
    )
    runner = AgentRunner(provider)
    cfg = AgentRuntimeConfig(
        id=str(uuid.uuid4()),
        name="Reviewer",
        role="reviewer",
        system_instructions="Review and publish",
        max_retries=1,
        allowed_tools=["publish_webhook_report"],
    )
    res = await runner.run_step(
        agent=cfg,
        objective="Test objective",
        step_title="Publish",
        instructions_override=None,
        upstream_outputs={},
    )
    assert provider.calls == 2
    assert res.attempts == 2
    assert res.pending_tool_approval is not None
    assert res.pending_tool_approval["tool_key"] == "publish_webhook_report"


def test_planner_resolves_agent_names_and_role_aliases() -> None:
    from app.services.planner import resolve_planned_agent

    agents = [
        {"id": "1", "name": "Fact Checker", "role": "verifier"},
        {"id": "2", "name": "Research Agent", "role": "researcher"},
        {"id": "3", "name": "Analysis Agent", "role": "analyst"},
        {"id": "4", "name": "Writer Agent", "role": "writer"},
        {"id": "5", "name": "Reviewer Agent", "role": "reviewer"},
    ]
    ag, exact = resolve_planned_agent("Research Agent", agents)
    assert exact is True
    assert ag["id"] == "2"

    ag2, exact2 = resolve_planned_agent("Analysis Agent", agents)
    assert exact2 is True
    assert ag2["id"] == "3"

    ag3, exact3 = resolve_planned_agent("writer", agents)
    assert exact3 is True
    assert ag3["id"] == "4"

    ag4, exact4 = resolve_planned_agent("Reviewer Agent", agents)
    assert exact4 is True
    assert ag4["id"] == "5"
