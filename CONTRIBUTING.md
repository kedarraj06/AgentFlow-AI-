# Contributing to AgentFlow AI

Thank you for contributing to **AgentFlow AI**. This repository uses a structured, documentation-first engineering workflow designed for incremental multi-session development.

---

## 1. Before You Start

1. Read [AGENTS.md](AGENTS.md), [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md), and [docs/development/PROJECT_STATUS.md](docs/development/PROJECT_STATUS.md).
2. Review the relevant guidelines:
   - Coding standards: [docs/development/CODING_STANDARDS.md](docs/development/CODING_STANDARDS.md)
   - Backend standards: [docs/development/BACKEND_GUIDELINES.md](docs/development/BACKEND_GUIDELINES.md)
   - Frontend standards: [docs/development/FRONTEND_GUIDELINES.md](docs/development/FRONTEND_GUIDELINES.md)
   - Design system: [docs/design/DESIGN_SYSTEM.md](docs/design/DESIGN_SYSTEM.md)
3. Check `.agents/skills/` for repeatable procedures matching your task (e.g., adding an API endpoint, UI component, migration, agent, or tool).

---

## 2. Branch Naming

Use descriptive, lowercase, hyphen-separated branch names prefixed by category:

- `feat/<short-topic>` — New feature or phase milestone (e.g., `feat/workflow-execution-sse`)
- `fix/<short-topic>` — Bug fix (e.g., `fix/dag-cycle-validator`)
- `docs/<short-topic>` — Documentation updates (e.g., `docs/api-pagination-contract`)
- `refactor/<short-topic>` — Internal refactoring without behavior change
- `test/<short-topic>` — Test additions or test harness improvements
- `chore/<short-topic>` — Tooling, dependencies, or configuration maintenance
- `ci/<short-topic>` — GitHub Actions or build pipeline updates
- `security/<short-topic>` — Security hardening or vulnerability remediation

---

## 3. Conventional Commits

All commit messages must follow the [Conventional Commits](https://www.conventionalcommits.org/) specification:

```text
<type>(<optional-scope>): <imperative summary>
```

Approved types:

| Type | Usage |
| :--- | :--- |
| `feat:` | New user-facing or system capability |
| `fix:` | Bug fix |
| `docs:` | Documentation-only changes |
| `refactor:` | Code restructuring without behavior change |
| `test:` | Adding or updating tests |
| `chore:` | Maintenance, scaffolding, dependency updates |
| `ci:` | CI/CD workflow changes |
| `perf:` | Performance improvements |
| `security:` | Security fixes, permission tightening, dependency patches |

Examples:
- `feat(orchestration): add deterministic DAG cycle validator`
- `fix(api): enforce owner check on execution cancel endpoint`
- `docs(adr): record SSE selection over WebSockets`

---

## 4. Code Review & Pull Request Expectations

Every pull request must:

1. **Stay Focused:** Address one logical change or roadmap task. Avoid unrelated edits.
2. **Maintain Consistency:** Follow the design tokens, shared layouts, API error envelope, and architectural boundaries.
3. **Include Tests:** Add or update unit/integration tests using mocked LLM providers (`pytest` / frontend tests). Never disable or weaken tests to force a pass.
4. **Pass Quality Gates:** Ensure linting (`ruff`, `eslint`), formatting, strict TypeScript checking (`tsc --noEmit`), and production build checks pass.
5. **Update Tracking Docs:** Update `docs/development/PROJECT_STATUS.md`, `docs/development/CHANGELOG.md`, and any affected architecture or API specs.
6. **Contain Zero Secrets:** Verify no `.env`, API keys, tokens, or credentials appear in diffs.
