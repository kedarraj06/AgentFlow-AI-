# Coding Standards — AgentFlow AI

## 1. General Engineering Rules

- **Clarity Over Cleverness:** Write readable, explicit, maintainable code with shallow nesting and early returns.
- **No Duplication:** Extract shared helpers rather than copying logic across endpoints, services, or React components.
- **No Placeholder Implementations:** Never leave `TODO` stubs disguised as working features or return hardcoded fake data from real API endpoints/UI widgets.
- **Preserve Unrelated Comments:** Maintain existing docstrings and comments unrelated to your change.

---

## 2. Python Standards (`backend/`)

- **Version:** Python 3.12+
- **Linter & Formatter:** Ruff (`ruff check`, `ruff format --check`), configured in `backend/pyproject.toml` (100-char line length, 4-space indent).
- **Type Hints:** Annotate all function parameters, return types, and Pydantic/SQLAlchemy models (`from __future__ import annotations` where helpful). Avoid `Any` unless wrapping arbitrary validated JSONB payloads.
- **Naming:**
  - `snake_case` for modules, functions, variables, and database columns
  - `PascalCase` for classes, Pydantic schemas, SQLAlchemy models, and custom exceptions
  - `UPPER_SNAKE_CASE` for module constants and env vars
- **Docstrings:** Concise docstrings on all public modules, classes, services, and tool definitions; inline comments explain *why*, not *what*.

---

## 3. TypeScript & React Standards (`frontend/`)

- **TypeScript:** `strict: true` enabled; `noImplicitAny`, `strictNullChecks`. Never silence errors with `@ts-ignore` or `as any` without an explanatory comment and runtime guard.
- **Naming:**
  - `PascalCase.tsx` for React components (e.g., `AgentCard.tsx`)
  - `camelCase.ts` for hooks (`useExecutionStream.ts`), services (`agentService.ts`), and utilities
  - `kebab-case` for Next.js route folders
- **Formatting & Linting:** ESLint (Next.js core-web-vitals + TypeScript rules) + Prettier (2-space indent, LF line endings).
- **Component Structure:** Keep components focused (< ~200 lines where practical); extract complex state/data logic into custom hooks under `hooks/` or `features/`.

---

## 4. Code Review Checklist

Before considering any change ready:
1. Matches architecture boundaries (`AGENTS.md`).
2. Inputs validated via Pydantic (backend) and Zod (frontend).
3. Ownership/authorization enforced on all user resources.
4. No secrets, hardcoded URLs, or arbitrary hex colors introduced.
5. Tests added/updated and verified passing.
6. Docs (`PROJECT_STATUS.md`, `CHANGELOG.md`, specs) updated if contracts or status changed.
