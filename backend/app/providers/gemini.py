"""Google Gemini provider using the official google-genai SDK."""

from __future__ import annotations

import asyncio
import json
import time
from typing import Any

from google import genai
from google.genai import errors as genai_errors
from google.genai import types as genai_types
from pydantic import BaseModel

from app.core.config import Settings, get_settings
from app.core.exceptions import ConfigurationError, ExternalProviderError, RateLimitError
from app.core.logging import get_logger
from app.providers.base import BaseLLMProvider, LLMRequest, LLMResponse

logger = get_logger(__name__)


class GeminiProvider(BaseLLMProvider):
    """Google Gemini adapter built on google.genai.Client."""

    provider_name = "gemini"

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
        if not self.settings.gemini_api_key or "replace-with" in self.settings.gemini_api_key:
            raise ConfigurationError("GEMINI_API_KEY is not configured in backend/.env.")
        self._client = genai.Client(api_key=self.settings.gemini_api_key)

    async def list_available_models(self) -> list[str]:
        """List Gemini models supporting generateContent for the configured API key."""

        def _fetch() -> list[str]:
            models: list[str] = []
            for model in self._client.models.list():
                actions = getattr(model, "supported_actions", None) or []
                name = getattr(model, "name", "")
                if name and ("generateContent" in actions or not actions):
                    models.append(name.removeprefix("models/"))
            return models

        return await asyncio.to_thread(_fetch)

    async def generate(self, request: LLMRequest) -> LLMResponse:
        """Generate text or structured JSON output with transparent fallback on unavailable model."""
        primary_model = request.model_name or self.settings.gemini_model
        fallback_model = self.settings.gemini_fallback_model

        try:
            return await self._invoke_model(request, primary_model)
        except ExternalProviderError as exc:
            msg = exc.message.lower()
            is_unavailable = (
                "not found" in msg
                or "no longer available" in msg
                or "not supported" in msg
                or "404" in msg
            )
            if is_unavailable and fallback_model and fallback_model != primary_model:
                logger.warning(
                    "Configured Gemini model unavailable; falling back on same provider",
                    extra={
                        "extra_fields": {
                            "requested_model": primary_model,
                            "fallback_model": fallback_model,
                        }
                    },
                )
                resp = await self._invoke_model(request, fallback_model)
                resp.fallback_used = True
                resp.fallback_reason = (
                    f"Configured model '{primary_model}' unavailable; used '{fallback_model}'."
                )
                return resp
            raise

    async def _invoke_model(self, request: LLMRequest, model_name: str) -> LLMResponse:
        start = time.perf_counter()

        config_kwargs: dict[str, Any] = {
            "system_instruction": request.system_instructions,
            "temperature": request.temperature,
            "max_output_tokens": request.max_output_tokens,
        }
        if request.response_schema is not None:
            config_kwargs["response_mime_type"] = "application/json"
            config_kwargs["response_schema"] = request.response_schema

        gen_config = genai_types.GenerateContentConfig(**config_kwargs)

        def _call() -> Any:
            return self._client.models.generate_content(
                model=model_name,
                contents=request.prompt,
                config=gen_config,
            )

        try:
            raw_resp = await asyncio.wait_for(
                asyncio.to_thread(_call),
                timeout=request.timeout_seconds,
            )
        except TimeoutError as exc:
            raise ExternalProviderError(
                f"Gemini request timed out after {request.timeout_seconds}s."
            ) from exc
        except genai_errors.APIError as exc:
            status_code = getattr(exc, "code", None)
            detail = getattr(exc, "message", None) or str(exc)
            if status_code == 429:
                raise RateLimitError(f"Gemini rate limit exceeded: {detail}") from exc
            raise ExternalProviderError(f"Gemini API error ({status_code}): {detail}") from exc
        except Exception as exc:
            raise ExternalProviderError(
                f"Gemini invocation failed: {type(exc).__name__}: {exc}"
            ) from exc

        latency_ms = int((time.perf_counter() - start) * 1000)
        text = getattr(raw_resp, "text", None) or ""
        usage = getattr(raw_resp, "usage_metadata", None)
        input_tokens = int(getattr(usage, "prompt_token_count", 0) or 0)
        output_tokens = int(getattr(usage, "candidates_token_count", 0) or 0)

        parsed_output: dict[str, Any] | None = None
        if request.response_schema is not None:
            parsed_obj = getattr(raw_resp, "parsed", None)
            if isinstance(parsed_obj, BaseModel):
                parsed_output = parsed_obj.model_dump(mode="json")
            elif isinstance(parsed_obj, dict):
                parsed_output = parsed_obj
            elif text:
                try:
                    loaded = json.loads(text)
                    validated = request.response_schema.model_validate(loaded)
                    parsed_output = validated.model_dump(mode="json")
                except Exception as exc:
                    raise ExternalProviderError(
                        f"Gemini structured output failed schema validation: {exc}"
                    ) from exc

        return LLMResponse(
            content=text,
            parsed_output=parsed_output,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            latency_ms=latency_ms,
            provider=self.provider_name,
            model_name=model_name,
        )
