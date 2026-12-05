"""Structured JSON logging with correlation IDs and automatic secret redaction."""

from __future__ import annotations

import contextvars
import json
import logging
import re
from datetime import UTC, datetime
from typing import Any

request_id_ctx: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "request_id", default=None
)
execution_id_ctx: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "execution_id", default=None
)
user_id_ctx: contextvars.ContextVar[str | None] = contextvars.ContextVar("user_id", default=None)

_SECRET_KEY_RE = re.compile(
    r"(api[_-]?key|token|secret|password|authorization|service[_-]?role|cookie|database_url)",
    re.IGNORECASE,
)
_SECRET_VALUE_RE = re.compile(
    r"(Bearer\s+[A-Za-z0-9\-_\.]+|AIza[0-9A-Za-z\-_]{20,}|sb_(?:secret|publishable)_[A-Za-z0-9\-_]+|eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)"
)


def redact_value(value: Any, key: str | None = None) -> Any:
    """Recursively mask secret values in structured log payloads."""
    if key and _SECRET_KEY_RE.search(key):
        return "[REDACTED]"
    if isinstance(value, dict):
        return {str(k): redact_value(v, str(k)) for k, v in value.items()}
    if isinstance(value, list):
        return [redact_value(item) for item in value]
    if isinstance(value, str):
        return _SECRET_VALUE_RE.sub("[REDACTED]", value)
    return value


class JsonFormatter(logging.Formatter):
    """Emit structured JSON log lines safe for production log aggregators."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": redact_value(record.getMessage()),
        }
        req_id = request_id_ctx.get()
        exec_id = execution_id_ctx.get()
        uid = user_id_ctx.get()
        if req_id:
            payload["request_id"] = req_id
        if exec_id:
            payload["execution_id"] = exec_id
        if uid:
            payload["user_id"] = uid

        extra_fields = getattr(record, "extra_fields", None)
        if isinstance(extra_fields, dict):
            payload.update(redact_value(extra_fields))

        if record.exc_info and record.exc_info[0] is not None:
            payload["exception_type"] = record.exc_info[0].__name__

        return json.dumps(payload, default=str)


def configure_logging(level: str = "INFO") -> None:
    """Configure root logger with structured JSON formatting."""
    root = logging.getLogger()
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    root.handlers = [handler]


def get_logger(name: str) -> logging.Logger:
    """Return a named module logger."""
    return logging.getLogger(name)
