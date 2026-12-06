"""Anthropic Messages API provider behind BaseLLMProvider supporting BYOK and structured JSON."""

from __future__ import annotations

import json
import re
import time
from typing import Any

import httpx

from app.core.exceptions import ConfigurationError, ExternalProviderError, RateLimitError
from app.providers.base import BaseLLMProvider, LLMRequest, LLMResponse


class AnthropicProvider(BaseLLMProvider):
    """Lightweight async Anthropic Claude Messages provider using httpx."""

    provider_name = "anthropic"

    def __init__(self, api_key: str) -> None:
        if not api_key or "replace-with" in api_key:
            raise ConfigurationError("Anthropic API key is not configured.")
        self._api_key = api_key.strip()

    async def generate(self, request: LLMRequest) -> LLMResponse:
        start = time.perf_counter()
        model_name = request.model_name or "claude-3-5-haiku-latest"
        system_txt = request.system_instructions
        if request.response_schema is not None:
            schema_hint = json.dumps(request.response_schema.model_json_schema())
            system_txt += f"\n\nRespond ONLY with valid JSON matching schema: {schema_hint}"

        body: dict[str, Any] = {
            "model": model_name,
            "system": system_txt,
            "max_tokens": request.max_output_tokens,
            "temperature": request.temperature,
            "messages": [{"role": "user", "content": request.prompt}],
        }

        try:
            async with httpx.AsyncClient(timeout=float(request.timeout_seconds)) as client:
                resp = await client.post(
                    "https://api.anthropic.com/v1/messages",
                    headers={
                        "x-api-key": self._api_key,
                        "anthropic-version": "2023-06-01",
                        "Content-Type": "application/json",
                    },
                    json=body,
                )
        except httpx.TimeoutException as exc:
            raise ExternalProviderError(
                f"Anthropic request timed out after {request.timeout_seconds}s."
            ) from exc
        except Exception as exc:
            raise ExternalProviderError(f"Anthropic invocation failed: {exc}") from exc

        if resp.status_code == 429:
            raise RateLimitError("Anthropic rate limit exceeded.")
        if resp.status_code >= 400:
            raise ExternalProviderError(
                f"Anthropic API error ({resp.status_code}): {resp.text[:300]}"
            )

        data = resp.json()
        blocks = data.get("content") or []
        text = "".join(str(b.get("text") or "") for b in blocks if b.get("type") == "text").strip()
        usage = data.get("usage") or {}
        in_tok = int(usage.get("input_tokens") or 0)
        out_tok = int(usage.get("output_tokens") or 0)

        parsed_output: dict[str, Any] | None = None
        if request.response_schema is not None and text:
            cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip(), flags=re.IGNORECASE)
            try:
                loaded = json.loads(cleaned)
                validated = request.response_schema.model_validate(loaded)
                parsed_output = validated.model_dump(mode="json")
            except Exception as exc:
                raise ExternalProviderError(
                    f"Anthropic structured output failed schema validation: {exc}"
                ) from exc

        latency_ms = int((time.perf_counter() - start) * 1000)
        return LLMResponse(
            content=text,
            parsed_output=parsed_output,
            input_tokens=in_tok,
            output_tokens=out_tok,
            latency_ms=latency_ms,
            provider=self.provider_name,
            model_name=model_name,
        )
