"""Deterministic workflow DAG validator (cycle detection, limits, and ownership)."""

from __future__ import annotations

from collections import defaultdict, deque
from collections.abc import Iterable

from app.core.config import get_settings
from app.core.exceptions import ValidationError
from app.schemas.workflows import WorkflowStepInput


def validate_workflow_dag(
    steps: Iterable[WorkflowStepInput],
    *,
    max_steps: int | None = None,
) -> list[WorkflowStepInput]:
    """Validate step keys, dependencies, limits, and acyclicity; return topological order."""
    step_list = list(steps)
    limit = max_steps or get_settings().max_workflow_steps
    if not step_list:
        raise ValidationError("Workflow must contain at least one step.")
    if len(step_list) > limit:
        raise ValidationError(
            f"Workflow contains {len(step_list)} steps, exceeding MAX_WORKFLOW_STEPS ({limit})."
        )

    by_key: dict[str, WorkflowStepInput] = {}
    for step in step_list:
        if step.step_key in by_key:
            raise ValidationError(f"Duplicate step_key '{step.step_key}' in workflow.")
        by_key[step.step_key] = step

    in_degree: dict[str, int] = {k: 0 for k in by_key}
    adj: dict[str, list[str]] = defaultdict(list)

    for step in step_list:
        for dep in step.depends_on:
            if dep == step.step_key:
                raise ValidationError(f"Step '{step.step_key}' cannot depend on itself.")
            if dep not in by_key:
                raise ValidationError(
                    f"Step '{step.step_key}' references unknown dependency '{dep}'."
                )
            adj[dep].append(step.step_key)
            in_degree[step.step_key] += 1

    queue: deque[str] = deque(
        sorted(
            [k for k, deg in in_degree.items() if deg == 0],
            key=lambda k: by_key[k].step_order,
        )
    )
    ordered: list[WorkflowStepInput] = []

    while queue:
        current = queue.popleft()
        ordered.append(by_key[current])
        for nxt in sorted(adj[current], key=lambda k: by_key[k].step_order):
            in_degree[nxt] -= 1
            if in_degree[nxt] == 0:
                queue.append(nxt)

    if len(ordered) != len(by_key):
        raise ValidationError(
            "Workflow graph contains a circular dependency and cannot be executed."
        )

    return ordered
