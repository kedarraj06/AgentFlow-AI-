"""Provider-independent LLM interface and normalized DTOs."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any

from pydantic import BaseModel


class LLMRequest(BaseModel):
    """Provider-agnostic LLM invocation contract."""

    system_instructions: str
    prompt: str
    model_name: str
    temperature: float = 0.3
    max_output_tokens: int = 2048
    response_schema: type[BaseModel] | None = None
    timeout_seconds: int = 60


class LLMResponse(BaseModel):
    """Normalized LLM output, token usage, and latency."""

    content: str
    parsed_output: dict[str, Any] | None = None
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: int = 0
    provider: str
    model_name: str
    fallback_used: bool = False
    fallback_reason: str | None = None


class BaseLLMProvider(ABC):
    """Abstract interface decoupling orchestration from concrete LLM SDKs."""

    provider_name: str

    @abstractmethod
    async def generate(self, request: LLMRequest) -> LLMResponse:
        """Execute a single completion or structured-output call."""
