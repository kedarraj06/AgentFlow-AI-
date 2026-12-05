---
trigger: glob
globs: "frontend/**/*"
description: "Frontend Next.js, TypeScript, Tailwind, and UI/UX consistency rules."
---

# Frontend & UI/UX Rules

Reference: `docs/design/DESIGN_SYSTEM.md`, `docs/design/UI_UX_GUIDELINES.md`, `docs/development/FRONTEND_GUIDELINES.md`.

1. Use centralized semantic CSS tokens and Tailwind variables (`#09090B` dark canvas, `#8B5CF6` primary purple, `#6366F1` indigo). Never hardcode raw hex colors in pages or components.
2. Wrap all authenticated routes in the shared `AppShell` layout; never duplicate sidebars or top bars per page.
3. Inspect `frontend/src/components/` before creating a new component; reuse or extend existing primitives.
4. Handle loading (`Skeleton`), empty (`EmptyState`), error (`ErrorState` with `request_id`), unauthorized, disabled, and partial states on every data-driven view.
5. Enforce TypeScript `strict: true`, React Hook Form + Zod for forms, WCAG 2.2 AA accessibility, and responsive layouts (`375px` to `1440px+`).
6. Never place business orchestration logic or private keys (`NEXT_PUBLIC_` secrets) in frontend code.
