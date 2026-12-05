---
trigger: model_decision
description: "Apply when writing, running, or reviewing backend Pytest suites, frontend tests, or AI orchestration tests."
---

# Testing Rules

Reference: `docs/development/TESTING_STRATEGY.md`.

1. Use mocked `BaseLLMProvider` implementations in all automated unit, integration, and CI tests; never burn live API credits in automated suites.
2. Cover auth/ownership isolation, DAG cycle rejection, tool permission enforcement, HITL pause/resume, retries, and idempotency.
3. Never delete, skip, or weaken failing tests to force a passing result.
4. Report test results only after actually running the commands on the final code state.
