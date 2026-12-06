"""Deterministic configurable lead normalization, deduplication, and scoring engine."""

from __future__ import annotations

import hashlib
import re
from typing import Any


def _to_number(raw: Any) -> float | None:
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        return float(raw)
    text = str(raw).strip()
    if not text:
        return None
    cleaned = re.sub(r"[^0-9.\-]", "", text.replace(",", ""))
    if not cleaned:
        return None
    try:
        return float(cleaned)
    except ValueError:
        return None


def normalize_lead_payload(raw: dict[str, Any]) -> dict[str, Any]:
    """Normalize Google Form / webhook enquiry keys into standard lead fields."""
    lowered = {str(k).strip().lower(): v for k, v in raw.items()}

    def _pick(*candidates: str) -> str:
        for c in candidates:
            for k, v in lowered.items():
                if (k == c or c in k) and v not in (None, ""):
                    return str(v).strip()
        return ""

    customer_name = _pick("customer_name", "full_name", "name", "contact_name")
    company_name = _pick("company_name", "company", "organization", "business")
    email = _pick("email", "email_address", "work_email").lower()
    phone = _pick("phone", "phone_number", "mobile", "whatsapp")
    requirement = _pick(
        "product_requirement", "requirement", "requirements", "message", "details", "use_case"
    )
    quantity_raw = _pick("quantity", "qty", "units", "seats")
    budget_raw = _pick("budget", "estimated_budget", "spend", "amount")
    delivery_date = _pick("delivery_date", "timeline", "target_date", "deadline")
    additional_notes = _pick("additional_requirements", "additional_notes", "notes", "comments")

    return {
        "customer_name": customer_name,
        "company_name": company_name,
        "email": email,
        "phone": phone,
        "product_requirement": requirement,
        "quantity": _to_number(quantity_raw),
        "budget": _to_number(budget_raw),
        "delivery_date": delivery_date,
        "additional_notes": additional_notes,
        "raw_payload": raw,
    }


def compute_lead_dedup_hash(user_id: str, normalized: dict[str, Any]) -> str:
    """Compute a deterministic hash preventing duplicate lead records on repeated submits."""
    email = str(normalized.get("email") or "").strip().lower()
    req = str(normalized.get("product_requirement") or "").strip().lower()[:180]
    name = str(normalized.get("customer_name") or "").strip().lower()
    basis = f"{user_id}|{email or name}|{req}"
    return hashlib.sha256(basis.encode("utf-8")).hexdigest()


def score_lead_deterministic(
    normalized: dict[str, Any],
    *,
    rules: dict[str, Any] | None = None,
    ai_assessment: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Calculate a transparent 0-100 lead score with configurable weights and Hot/Warm/Cold bands."""
    cfg = rules or {}
    hot_threshold = int(cfg.get("hot_threshold", 80))
    warm_threshold = int(cfg.get("warm_threshold", 50))
    target_budget = float(cfg.get("target_budget", 50000))
    target_quantity = float(cfg.get("target_quantity", 50))

    budget = _to_number(normalized.get("budget")) or 0.0
    quantity = _to_number(normalized.get("quantity")) or 0.0
    delivery = str(normalized.get("delivery_date") or "").lower()
    req = str(normalized.get("product_requirement") or "").strip()

    # 1. Budget component (0-35 points)
    if budget >= target_budget:
        budget_pts = 35
    elif budget >= target_budget * 0.4:
        budget_pts = 24
    elif budget >= target_budget * 0.1:
        budget_pts = 14
    elif budget > 0:
        budget_pts = 6
    else:
        budget_pts = 0

    # 2. Quantity / scale component (0-20 points)
    if quantity >= target_quantity:
        qty_pts = 20
    elif quantity >= max(5.0, target_quantity * 0.2):
        qty_pts = 13
    elif quantity > 0:
        qty_pts = 6
    else:
        qty_pts = 0

    # 3. Urgency component (0-15 points)
    if any(
        k in delivery for k in ("immediate", "urgent", "asap", "this week", "this month", "days")
    ):
        urgency_pts = 15
    elif delivery:
        urgency_pts = 9
    else:
        urgency_pts = 3

    # 4. Completeness component (0-15 points)
    filled = sum(
        1
        for k in ("customer_name", "company_name", "email", "phone", "product_requirement")
        if normalized.get(k)
    )
    completeness_pts = int(round((filled / 5.0) * 15))

    # 5. Requirement clarity / AI intent bonus (0-15 points)
    intent_pts = 0
    if ai_assessment and isinstance(ai_assessment.get("intent_score"), (int, float)):
        intent_pts = max(0, min(15, int(round(float(ai_assessment["intent_score"]) * 0.15))))
    elif len(req) >= 60:
        intent_pts = 12
    elif len(req) >= 20:
        intent_pts = 8
    elif req:
        intent_pts = 4

    total = max(0, min(100, budget_pts + qty_pts + urgency_pts + completeness_pts + intent_pts))

    if total >= hot_threshold:
        category = "Hot"
    elif total >= warm_threshold:
        category = "Warm"
    else:
        category = "Cold"

    breakdown = {
        "budget_points": budget_pts,
        "quantity_points": qty_pts,
        "urgency_points": urgency_pts,
        "completeness_points": completeness_pts,
        "requirement_intent_points": intent_pts,
        "thresholds": {"hot_min": hot_threshold, "warm_min": warm_threshold},
    }

    reasons: list[str] = []
    reasons.append(f"Budget scored {budget_pts}/35 (reported: {budget:g})")
    reasons.append(f"Quantity scored {qty_pts}/20 (reported: {quantity:g})")
    reasons.append(f"Urgency scored {urgency_pts}/15")
    reasons.append(f"Completeness scored {completeness_pts}/15 ({filled}/5 key fields)")
    reasons.append(f"Requirement clarity/intent scored {intent_pts}/15")
    if ai_assessment and ai_assessment.get("summary"):
        reasons.append(f"AI assessment: {ai_assessment['summary']}")

    return {
        **normalized,
        "lead_score": total,
        "lead_category": category,
        "score_breakdown": breakdown,
        "explanation": "; ".join(reasons),
    }
