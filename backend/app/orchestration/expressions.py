"""Restricted, eval-free expression engine for {{node.output.field}} variable mapping."""

from __future__ import annotations

import re
from typing import Any

_TEMPLATE_RE = re.compile(r"\{\{\s*([^}]+?)\s*\}\}")
_WHOLE_EXPR_RE = re.compile(r"^\{\{\s*([^}]+?)\s*\}\}$")
_IDENT_PART_RE = re.compile(r"^([a-zA-Z0-9_\-]+)(?:\[(\d+)\])?$")


class ExpressionError(ValueError):
    """Raised when a strict variable reference cannot be resolved."""


def _resolve_path(context: dict[str, Any], path_expr: str) -> tuple[bool, Any]:
    """Traverse dot/bracket paths safely inside a plain dictionary/list context."""
    parts = [p.strip() for p in path_expr.split(".") if p.strip()]
    if not parts:
        return False, None

    cur: Any = context
    for part in parts:
        match = _IDENT_PART_RE.match(part)
        if not match:
            return False, None
        key, idx_str = match.group(1), match.group(2)
        if isinstance(cur, dict) and key in cur:
            cur = cur[key]
        else:
            return False, None
        if idx_str is not None:
            idx = int(idx_str)
            if isinstance(cur, (list, tuple)) and 0 <= idx < len(cur):
                cur = cur[idx]
            else:
                return False, None
    return True, cur


def _parse_single_expression(raw_expr: str) -> tuple[str, Any, bool]:
    """Parse `path | 'fallback'` into `(path, default_value, has_default)`."""
    if "|" in raw_expr:
        left, right = raw_expr.split("|", 1)
        path = left.strip()
        default_raw = right.strip()
        if (default_raw.startswith("'") and default_raw.endswith("'")) or (
            default_raw.startswith('"') and default_raw.endswith('"')
        ):
            return path, default_raw[1:-1], True
        if default_raw.lower() == "true":
            return path, True, True
        if default_raw.lower() == "false":
            return path, False, True
        if default_raw.lower() in {"null", "none"}:
            return path, None, True
        try:
            if "." in default_raw:
                return path, float(default_raw), True
            return path, int(default_raw), True
        except ValueError:
            return path, default_raw, True
    return raw_expr.strip(), None, False


def evaluate_expression(
    expr_or_value: Any,
    context: dict[str, Any],
    *,
    strict: bool = False,
) -> Any:
    """Resolve `{{...}}` mappings across dicts, lists, and strings without `eval()`."""
    if isinstance(expr_or_value, dict):
        return {k: evaluate_expression(v, context, strict=strict) for k, v in expr_or_value.items()}
    if isinstance(expr_or_value, list):
        return [evaluate_expression(item, context, strict=strict) for item in expr_or_value]
    if not isinstance(expr_or_value, str):
        return expr_or_value

    whole_match = _WHOLE_EXPR_RE.match(expr_or_value.strip())
    if whole_match:
        path, default_val, has_default = _parse_single_expression(whole_match.group(1))
        found, val = _resolve_path(context, path)
        if found and val is not None:
            return val
        if has_default:
            return default_val
        if strict:
            raise ExpressionError(f"Missing variable '{path}' in workflow context.")
        return ""

    if "{{" not in expr_or_value:
        return expr_or_value

    def _replace(m: re.Match[str]) -> str:
        path, default_val, has_default = _parse_single_expression(m.group(1))
        found, val = _resolve_path(context, path)
        if found and val is not None:
            return str(val)
        if has_default:
            return str(default_val)
        if strict:
            raise ExpressionError(f"Missing variable '{path}' in workflow context.")
        return ""

    return _TEMPLATE_RE.sub(_replace, expr_or_value)


def extract_referenced_variables(value: Any) -> list[str]:
    """Inspect a config structure and list all referenced `{{node.output...}}` paths."""
    found: list[str] = []
    if isinstance(value, str):
        for m in _TEMPLATE_RE.finditer(value):
            path, _, _ = _parse_single_expression(m.group(1))
            if path not in found:
                found.append(path)
    elif isinstance(value, dict):
        for v in value.values():
            for p in extract_referenced_variables(v):
                if p not in found:
                    found.append(p)
    elif isinstance(value, list):
        for v in value:
            for p in extract_referenced_variables(v):
                if p not in found:
                    found.append(p)
    return found
