"""Deterministic logic, branching, lead scoring, and data transformation node handlers (0 LLM tokens)."""

from __future__ import annotations

import asyncio
import re
from typing import Any

from app.core.exceptions import ValidationError
from app.orchestration.expressions import evaluate_expression
from app.services.lead_scoring import normalize_lead_payload, score_lead_deterministic

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _resolve_field(data: dict[str, Any], field_path: str, context: dict[str, Any]) -> Any:
    if field_path.startswith("{{") and field_path.endswith("}}"):
        return evaluate_expression(field_path, context, strict=False)
    if "." in field_path:
        val = evaluate_expression(f"{{{{{field_path}}}}}", {"input": data, **context}, strict=False)
        if val != "":
            return val
    return data.get(field_path)


def evaluate_condition_rule(
    rule: dict[str, Any], data: dict[str, Any], context: dict[str, Any]
) -> bool:
    """Evaluate one visual condition rule cleanly without arbitrary eval."""
    field = str(rule.get("field") or "")
    op = str(rule.get("operator") or "equals").strip().lower()
    expected = evaluate_expression(rule.get("value"), context, strict=False)
    actual = _resolve_field(data, field, context) if field else None

    if op == "is_empty":
        return actual is None or actual == "" or actual == [] or actual == {}
    if op == "is_not_empty":
        return not (actual is None or actual == "" or actual == [] or actual == {})
    if op == "is_true":
        return bool(actual) is True
    if op == "is_false":
        return bool(actual) is False

    a_str = "" if actual is None else str(actual)
    e_str = "" if expected is None else str(expected)

    if op == "equals":
        return a_str.lower() == e_str.lower()
    if op == "not_equals":
        return a_str.lower() != e_str.lower()
    if op == "contains":
        return e_str.lower() in a_str.lower()
    if op == "starts_with":
        return a_str.lower().startswith(e_str.lower())
    if op == "ends_with":
        return a_str.lower().endswith(e_str.lower())

    try:
        a_num = float(actual)
        e_num = float(expected)
    except (TypeError, ValueError):
        return False

    if op in ("greater_than", "gt"):
        return a_num > e_num
    if op in ("less_than", "lt"):
        return a_num < e_num
    if op in ("greater_or_equal", "gte"):
        return a_num >= e_num
    if op in ("less_or_equal", "lte"):
        return a_num <= e_num
    return False


async def execute_logic_node(
    *,
    node_type: str,
    config: dict[str, Any],
    input_data: dict[str, Any],
    context: dict[str, Any],
) -> dict[str, Any]:
    """Execute any deterministic logic/data node and return `{output, selected_branch}`."""
    resolved_cfg = evaluate_expression(config, context, strict=False)

    if node_type == "logic.if_else":
        combinator = str(resolved_cfg.get("combinator") or "AND").upper()
        conditions = list(resolved_cfg.get("conditions") or [])
        if not conditions and ("left_value" in resolved_cfg or "field" in resolved_cfg):
            conditions = [
                {
                    "field": resolved_cfg.get("field") or "__left_literal__",
                    "operator": resolved_cfg.get("operator") or "equals",
                    "value": resolved_cfg.get("value")
                    if "value" in resolved_cfg
                    else resolved_cfg.get("right_value"),
                }
            ]
            if "left_value" in resolved_cfg and "field" not in resolved_cfg:
                input_data = {**input_data, "__left_literal__": resolved_cfg.get("left_value")}
        if not conditions:
            matched = True
        elif combinator == "OR":
            matched = any(evaluate_condition_rule(c, input_data, context) for c in conditions)
        else:
            matched = all(evaluate_condition_rule(c, input_data, context) for c in conditions)
        branch = "true" if matched else "false"
        return {
            "selected_branch": branch,
            "matched": matched,
            "output_data": {**input_data, "_branch": branch},
        }

    if node_type == "logic.switch":
        field = str(resolved_cfg.get("field") or "")
        actual = str(_resolve_field(input_data, field, context) or "").strip().lower()
        cases = list(resolved_cfg.get("cases") or [])
        matched_branch = "default"
        for idx, case in enumerate(cases):
            expected = str(case.get("value") if isinstance(case, dict) else case).strip().lower()
            if actual == expected:
                matched_branch = str(
                    case.get("branch")
                    if isinstance(case, dict) and case.get("branch")
                    else f"case_{idx}"
                )
                break
        return {
            "selected_branch": matched_branch,
            "matched_value": actual,
            "output_data": {**input_data, "_branch": matched_branch},
        }

    if node_type == "logic.validate_data":
        required = [str(f) for f in (resolved_cfg.get("required_fields") or [])]
        email_fields = [str(f) for f in (resolved_cfg.get("email_fields") or [])]
        errors: list[str] = []
        for req in required:
            val = _resolve_field(input_data, req, context)
            if val is None or str(val).strip() == "":
                errors.append(f"Missing required field '{req}'.")
        for ef in email_fields:
            val = str(_resolve_field(input_data, ef, context) or "").strip()
            if val and not _EMAIL_RE.match(val):
                errors.append(f"Invalid email format in '{ef}'.")
        is_valid = len(errors) == 0
        return {
            "selected_branch": "valid" if is_valid else "invalid",
            "valid": is_valid,
            "validation_errors": errors,
            "output_data": input_data,
        }

    if node_type == "logic.data_mapping":
        mappings = dict(resolved_cfg.get("mappings") or {})
        mapped = dict(input_data)
        for target_key, val in mappings.items():
            mapped[str(target_key)] = val
        if resolved_cfg.get("normalize_lead"):
            mapped = {**mapped, **normalize_lead_payload(mapped)}
        return {"selected_branch": "default", "output_data": mapped, **mapped}

    if node_type == "logic.set_variables":
        variables = dict(resolved_cfg.get("variables") or {})
        merged = {**input_data, **variables}
        return {
            "selected_branch": "default",
            "variables": variables,
            "output_data": merged,
            **variables,
        }

    if node_type == "logic.lead_score":
        normalized = normalize_lead_payload(input_data)
        ai_ctx = resolved_cfg.get("ai_assessment")
        if not isinstance(ai_ctx, dict):
            ai_ctx = None
        scored = score_lead_deterministic(normalized, rules=resolved_cfg, ai_assessment=ai_ctx)
        cat_branch = str(scored["lead_category"]).lower()
        return {"selected_branch": cat_branch, "output_data": scored, **scored}

    if node_type == "logic.filter":
        path = str(resolved_cfg.get("items_path") or "items")
        raw_items = _resolve_field(input_data, path, context)
        items = list(raw_items) if isinstance(raw_items, list) else []
        conditions = list(resolved_cfg.get("conditions") or [])
        filtered = [
            it
            for it in items
            if isinstance(it, dict)
            and all(evaluate_condition_rule(c, it, context) for c in conditions)
        ]
        return {
            "selected_branch": "default",
            "items": filtered,
            "count": len(filtered),
            "output_data": {"items": filtered},
        }

    if node_type == "logic.sort":
        path = str(resolved_cfg.get("items_path") or "items")
        sort_by = str(resolved_cfg.get("sort_by") or "")
        desc = bool(resolved_cfg.get("descending", False))
        raw_items = _resolve_field(input_data, path, context)
        items = list(raw_items) if isinstance(raw_items, list) else []
        if sort_by:
            items.sort(
                key=lambda x: str(x.get(sort_by, "")) if isinstance(x, dict) else str(x),
                reverse=desc,
            )
        return {
            "selected_branch": "default",
            "items": items,
            "count": len(items),
            "output_data": {"items": items},
        }

    if node_type == "logic.deduplicate":
        path = str(resolved_cfg.get("items_path") or "items")
        key_field = str(resolved_cfg.get("key_field") or "email")
        raw_items = _resolve_field(input_data, path, context)
        items = list(raw_items) if isinstance(raw_items, list) else []
        seen: set[str] = set()
        deduped: list[Any] = []
        for it in items:
            key = str(it.get(key_field, "") if isinstance(it, dict) else it).strip().lower()
            if key not in seen:
                seen.add(key)
                deduped.append(it)
        return {
            "selected_branch": "default",
            "items": deduped,
            "count": len(deduped),
            "output_data": {"items": deduped},
        }

    if node_type == "logic.split":
        path = str(resolved_cfg.get("items_path") or "items")
        max_items = min(100, int(resolved_cfg.get("max_items") or 50))
        raw_items = _resolve_field(input_data, path, context)
        items = list(raw_items)[:max_items] if isinstance(raw_items, list) else [input_data]
        return {
            "selected_branch": "default",
            "items": items,
            "count": len(items),
            "output_data": {"items": items},
        }

    if node_type == "logic.loop":
        path = str(resolved_cfg.get("items_path") or "items")
        max_iter = min(50, max(1, int(resolved_cfg.get("max_iterations") or 20)))
        template = resolved_cfg.get("item_template") or {"item": "{{item}}"}
        raw_items = _resolve_field(input_data, path, context)
        items = list(raw_items)[:max_iter] if isinstance(raw_items, list) else []
        results = [
            evaluate_expression(template, {**context, "item": it, "index": idx}, strict=False)
            for idx, it in enumerate(items)
        ]
        return {
            "selected_branch": "default",
            "items": results,
            "count": len(results),
            "output_data": {"items": results},
        }

    if node_type == "logic.merge":
        return {
            "selected_branch": "default",
            "merged": True,
            "output_data": input_data,
            **input_data,
        }

    if node_type == "logic.wait":
        secs = max(0, min(60, int(resolved_cfg.get("seconds") or 1)))
        await asyncio.sleep(secs)
        return {"selected_branch": "default", "waited_seconds": secs, "output_data": input_data}

    if node_type == "logic.error_handler":
        fallback = dict(resolved_cfg.get("fallback_output") or {})
        return {
            "selected_branch": "default",
            "handled": True,
            "output_data": {**input_data, **fallback},
        }

    raise ValidationError(f"Unsupported logic node type '{node_type}'.")
