"""Minimal dependency-free 5-field UTC cron evaluator for scheduled workflow triggers."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta


def _parse_cron_field(field: str, min_val: int, max_val: int) -> set[int]:
    """Parse a single cron field (*, */n, a-b, a,b) into allowed integer values."""
    values: set[int] = set()
    for part in field.split(","):
        part = part.strip()
        if not part:
            continue
        if "/" in part:
            base, step_str = part.split("/", 1)
            step = max(1, int(step_str))
            if base == "*":
                start, end = min_val, max_val
            elif "-" in base:
                a_s, b_s = base.split("-", 1)
                start, end = int(a_s), int(b_s)
            else:
                start, end = int(base), max_val
            values.update(range(max(min_val, start), min(max_val, end) + 1, step))
        elif part == "*":
            values.update(range(min_val, max_val + 1))
        elif "-" in part:
            a_s, b_s = part.split("-", 1)
            values.update(range(max(min_val, int(a_s)), min(max_val, int(b_s)) + 1))
        else:
            val = int(part)
            if min_val <= val <= max_val:
                values.add(val)
    return values


def validate_cron_expression(expr: str) -> None:
    """Validate that a 5-field cron expression parses cleanly."""
    parts = expr.strip().split()
    if len(parts) != 5:
        raise ValueError("Cron expression must have exactly 5 fields: 'min hour day month dow'.")
    limits = [(0, 59), (0, 23), (1, 31), (1, 12), (0, 6)]
    for part, (lo, hi) in zip(parts, limits, strict=True):
        parsed = _parse_cron_field(part, lo, hi)
        if not parsed:
            raise ValueError(f"Invalid cron field '{part}'.")


def compute_next_cron_run(expr: str, after: datetime | None = None) -> datetime:
    """Compute the next UTC occurrence for a 5-field cron expression (checks up to 31 days)."""
    validate_cron_expression(expr)
    parts = expr.strip().split()
    mins = _parse_cron_field(parts[0], 0, 59)
    hours = _parse_cron_field(parts[1], 0, 23)
    days = _parse_cron_field(parts[2], 1, 31)
    months = _parse_cron_field(parts[3], 1, 12)
    dows = _parse_cron_field(parts[4], 0, 6)

    cur = (after or datetime.now(UTC)).astimezone(UTC).replace(second=0, microsecond=0) + timedelta(
        minutes=1
    )
    # Scan up to 45,000 minutes (~31 days) cleanly without external packages
    for _ in range(45000):
        # Python weekday(): Mon=0..Sun=6; cron: Sun=0..Sat=6
        cron_dow = (cur.weekday() + 1) % 7
        if (
            cur.minute in mins
            and cur.hour in hours
            and cur.day in days
            and cur.month in months
            and cron_dow in dows
        ):
            return cur
        cur += timedelta(minutes=1)
    return (after or datetime.now(UTC)) + timedelta(days=1)
