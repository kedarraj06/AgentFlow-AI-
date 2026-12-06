"""OpenAI REST API provider behind BaseLLMProvider supporting BYOK and structured JSON."""

from __future__ import annotations

import json
import time
from typing import Any

import httpx

from app.core.exceptions import ConfigurationError, ExternalProviderError, RateLimitError
from app.providers.base import BaseLLMProvider, LLMRequest, LLMResponse


class OpenAIProvider(BaseLLMProvider):
    """Lightweight async OpenAI Chat Completions provider using httpx."""

    provider_name = "openai"

    def __init__(self, api_key: str) -> None:
        if not api_key or "replace-with" in api_key:
            raise ConfigurationError("OpenAI API key is not configured.")
        self._api_key = api_key.strip()

    async def generate(self, request: LLMRequest) -> LLMResponse:
        start = time.perf_counter()
        model_name = request.model_name or "gpt-4o-mini"

        messages = [
            {"role": "system", "content": request.system_instructions},
            {"role": "user", "content": request.prompt},
        ]
        body: dict[str, Any] = {
            "model": model_name,
            "messages": messages,
            "temperature": request.temperature,
            "max_tokens": request.max_output_tokens,
        }
        if request.response_schema is not None:
            body["response_format"] = {"type": "json_object"}
            schema_hint = json.dumps(request.response_schema.model_json_schema())
            messages[0]["content"] += f"\n\nReturn strict JSON matching schema: {schema_hint}"

        try:
            async with httpx.AsyncClient(timeout=float(request.timeout_seconds)) as client:
                resp = await client.post(
                    "https://api.openai.com/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {self._api_key}",
                        "Content-Type": "application/json",
                    },
                    json=body,
                )
        except httpx.TimeoutException as exc:
            raise ExternalProviderError(
                f"OpenAI request timed out after {request.timeout_seconds}s."
            ) from exc
        except Exception as exc:
            raise ExternalProviderError(f"OpenAI invocation failed: {exc}") from exc

        if resp.status_code == 429:
            raise RateLimitError("OpenAI rate limit exceeded.")
        if resp.status_code >= 400:
            raise ExternalProviderError(f"OpenAI API error ({resp.status_code}): {resp.text[:300]}")

        data = resp.json()
        choice = (data.get("choices") or [{}])[0]
        text = str((choice.get("message") or {}).get("content") or "")
        usage = data.get("usage") or {}
        in_tok = int(usage.get("prompt_tokens") or 0)
        out_tok = int(usage.get("completion_tokens") or 0)

        parsed_output: dict[str, Any] | None = None
        if request.response_schema is not None and text:
            try:
                loaded = json.loads(text)
                validated = request.response_schema.model_validate(loaded)
                parsed_output = validated.model_dump(mode="json")
            except Exception as exc:
                raise ExternalProviderError(
                    f"OpenAI structured output failed schema validation: {exc}"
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
