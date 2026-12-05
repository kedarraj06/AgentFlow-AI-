"""Controlled tool registry, schema validators, and safe built-in tools."""

from __future__ import annotations

import ipaddress
import json
import re
import socket
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from functools import lru_cache
from typing import Any
from urllib.parse import urlparse

import httpx
from pydantic import BaseModel, Field

from app.core.exceptions import ValidationError
from app.core.security import validate_external_url


class WebSearchInput(BaseModel):
    query: str = Field(min_length=2, max_length=300)
    max_results: int = Field(default=5, ge=1, le=10)


class WebSearchOutput(BaseModel):
    query: str
    results: list[dict[str, str]]
    source: str


class UrlFetchInput(BaseModel):
    url: str = Field(min_length=10, max_length=1000)
    max_chars: int = Field(default=4000, ge=200, le=12000)


class UrlFetchOutput(BaseModel):
    url: str
    status_code: int
    title: str
    excerpt: str


class JsonMetricsInput(BaseModel):
    values: list[float] = Field(min_length=1, max_length=1000)
    label: str = Field(default="series", max_length=80)


class JsonMetricsOutput(BaseModel):
    label: str
    count: int
    total: float
    mean: float
    minimum: float
    maximum: float


class PublishWebhookInput(BaseModel):
    target_url: str = Field(min_length=10, max_length=1000)
    report_title: str = Field(min_length=2, max_length=200)
    summary: str = Field(min_length=5, max_length=4000)


class PublishWebhookOutput(BaseModel):
    delivered: bool
    status_code: int
    target_url: str
    message: str


@dataclass(frozen=True, slots=True)
class ToolDefinition:
    """Registered tool specification with strict Pydantic I/O and risk metadata."""

    key: str
    name: str
    description: str
    category: str
    risk_level: str
    requires_approval: bool
    input_model: type[BaseModel]
    output_model: type[BaseModel]
    handler: Callable[[BaseModel], Awaitable[BaseModel]]


async def _web_search_handler(params: BaseModel) -> BaseModel:
    data = WebSearchInput.model_validate(params)
    results: list[dict[str, str]] = []

    # Query Wikipedia opensearch + DuckDuckGo Instant Answer APIs over HTTPS (no paid key required)
    async with httpx.AsyncClient(timeout=12.0, follow_redirects=False) as client:
        try:
            ddg = await client.get(
                "https://api.duckduckgo.com/",
                params={"q": data.query, "format": "json", "no_html": "1", "skip_disambig": "1"},
                headers={"User-Agent": "AgentFlowAI/0.1"},
            )
            if ddg.status_code == 200:
                payload = ddg.json()
                abstract = (payload.get("AbstractText") or "").strip()
                abstract_url = (payload.get("AbstractURL") or "").strip()
                if abstract:
                    results.append(
                        {
                            "title": payload.get("Heading") or data.query,
                            "url": abstract_url or "https://duckduckgo.com",
                            "snippet": abstract[:500],
                        }
                    )
                for topic in payload.get("RelatedTopics", []):
                    if isinstance(topic, dict) and topic.get("Text"):
                        results.append(
                            {
                                "title": str(topic.get("Text", ""))[:80],
                                "url": str(topic.get("FirstURL", "https://duckduckgo.com")),
                                "snippet": str(topic.get("Text", ""))[:400],
                            }
                        )
                    if len(results) >= data.max_results:
                        break
        except Exception:
            pass

        if len(results) < data.max_results:
            try:
                wiki = await client.get(
                    "https://en.wikipedia.org/w/api.php",
                    params={
                        "action": "query",
                        "list": "search",
                        "srsearch": data.query,
                        "format": "json",
                        "srlimit": data.max_results,
                    },
                    headers={"User-Agent": "AgentFlowAI/0.1"},
                )
                if wiki.status_code == 200:
                    for item in wiki.json().get("query", {}).get("search", []):
                        clean_snippet = re.sub(r"<[^>]+>", "", item.get("snippet", ""))
                        title = item.get("title", "")
                        slug = title.replace(" ", "_")
                        results.append(
                            {
                                "title": title,
                                "url": f"https://en.wikipedia.org/wiki/{slug}",
                                "snippet": clean_snippet[:400],
                            }
                        )
                        if len(results) >= data.max_results:
                            break
            except Exception:
                pass

    return WebSearchOutput(
        query=data.query,
        results=results[: data.max_results],
        source="duckduckgo_instant_and_wikipedia",
    )


async def _url_fetch_handler(params: BaseModel) -> BaseModel:
    data = UrlFetchInput.model_validate(params)
    safe_url = validate_external_url(data.url)

    async with httpx.AsyncClient(timeout=12.0, follow_redirects=False) as client:
        resp = await client.get(safe_url, headers={"User-Agent": "AgentFlowAI/0.1"})
        if 300 <= resp.status_code < 400 and resp.headers.get("location"):
            redirect_target = validate_external_url(resp.headers["location"])
            resp = await client.get(redirect_target, headers={"User-Agent": "AgentFlowAI/0.1"})

    raw_text = resp.text[: data.max_chars * 2]
    title_match = re.search(r"<title[^>]*>(.*?)</title>", raw_text, re.IGNORECASE | re.DOTALL)
    title = re.sub(r"\s+", " ", title_match.group(1)).strip() if title_match else safe_url
    cleaned = re.sub(r"<script[^>]*>.*?</script>", " ", raw_text, flags=re.IGNORECASE | re.DOTALL)
    cleaned = re.sub(r"<style[^>]*>.*?</style>", " ", cleaned, flags=re.IGNORECASE | re.DOTALL)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()

    return UrlFetchOutput(
        url=safe_url,
        status_code=resp.status_code,
        title=title[:180],
        excerpt=cleaned[: data.max_chars],
    )


async def _json_metrics_handler(params: BaseModel) -> BaseModel:
    data = JsonMetricsInput.model_validate(params)
    total = float(sum(data.values))
    count = len(data.values)
    return JsonMetricsOutput(
        label=data.label,
        count=count,
        total=round(total, 6),
        mean=round(total / count, 6),
        minimum=float(min(data.values)),
        maximum=float(max(data.values)),
    )


async def _publish_webhook_handler(params: BaseModel) -> BaseModel:
    data = PublishWebhookInput.model_validate(params)
    safe_url = validate_external_url(data.target_url)

    # Validate target host IP once more before outbound POST
    parsed = urlparse(safe_url)
    ip_str = socket.gethostbyname(parsed.hostname or "")
    ip_obj = ipaddress.ip_address(ip_str)
    if ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local:
        raise ValidationError("Blocked private destination IP for outbound webhook.")

    async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
        resp = await client.post(
            safe_url,
            json={"title": data.report_title, "summary": data.summary},
            headers={"User-Agent": "AgentFlowAI/0.1"},
        )
    return PublishWebhookOutput(
        delivered=200 <= resp.status_code < 300,
        status_code=resp.status_code,
        target_url=safe_url,
        message=f"Outbound webhook responded with HTTP {resp.status_code}.",
    )


class ToolRegistry:
    """In-process registry mapping tool keys to schema-validated async tools."""

    def __init__(self) -> None:
        self._tools: dict[str, ToolDefinition] = {}

    def register(self, tool: ToolDefinition) -> None:
        self._tools[tool.key] = tool

    def get(self, key: str) -> ToolDefinition | None:
        return self._tools.get(key)

    def list_all(self) -> list[ToolDefinition]:
        return list(self._tools.values())

    async def execute(self, key: str, raw_args: dict[str, Any]) -> dict[str, Any]:
        tool = self._tools.get(key)
        if tool is None:
            raise ValidationError(f"Tool '{key}' is not registered.")
        validated_in = tool.input_model.model_validate(raw_args)
        result = await tool.handler(validated_in)
        validated_out = tool.output_model.model_validate(result)
        return json.loads(validated_out.model_dump_json())


@lru_cache(maxsize=1)
def get_tool_registry() -> ToolRegistry:
    """Build and cache the default controlled tool registry."""
    registry = ToolRegistry()
    registry.register(
        ToolDefinition(
            key="web_search",
            name="Web Search",
            description="Retrieves public summary information and reference links for research queries.",
            category="retrieval",
            risk_level="read_only",
            requires_approval=False,
            input_model=WebSearchInput,
            output_model=WebSearchOutput,
            handler=_web_search_handler,
        )
    )
    registry.register(
        ToolDefinition(
            key="safe_url_fetch",
            name="Safe URL Fetch",
            description="Fetches public HTTP(S) web page text with SSRF protections blocking internal/private IPs.",
            category="retrieval",
            risk_level="standard",
            requires_approval=False,
            input_model=UrlFetchInput,
            output_model=UrlFetchOutput,
            handler=_url_fetch_handler,
        )
    )
    registry.register(
        ToolDefinition(
            key="json_metrics",
            name="Numeric Metrics Calculator",
            description="Computes deterministic aggregate statistics (count, sum, mean, min, max) over numeric arrays.",
            category="analytics",
            risk_level="read_only",
            requires_approval=False,
            input_model=JsonMetricsInput,
            output_model=JsonMetricsOutput,
            handler=_json_metrics_handler,
        )
    )
    registry.register(
        ToolDefinition(
            key="publish_webhook_report",
            name="Publish Report Webhook",
            description="Sends a finalized report summary to an external HTTPS webhook endpoint. Requires human approval.",
            category="integration",
            risk_level="sensitive",
            requires_approval=True,
            input_model=PublishWebhookInput,
            output_model=PublishWebhookOutput,
            handler=_publish_webhook_handler,
        )
    )
    return registry
