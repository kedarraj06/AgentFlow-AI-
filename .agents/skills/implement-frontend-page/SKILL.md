---
name: implement-frontend-page
description: >-
  Use this skill when creating or modifying any Next.js App Router page in
  AgentFlow AI to ensure design system consistency, shared AppShell usage,
  accessibility, and full UI state handling.
---

# Implement a Frontend Page

## Steps

1. **Read Authoritative Specs:**
   - Read `docs/design/DESIGN_SYSTEM.md`, `docs/design/UI_UX_GUIDELINES.md`, and the matching section in `docs/design/PAGE_SPECIFICATIONS.md`.
   - Read `docs/development/FRONTEND_GUIDELINES.md`.
2. **Inspect Existing Components & Services:**
   - Check `frontend/src/components/` (`ui/`, `layout/`, domain folders) and `frontend/src/services/` so you reuse existing primitives, hooks, and typed API clients.
3. **Implement Route Structure:**
   - Place authenticated routes under `frontend/src/app/(app)/` (inside shared `AppShell`) and public/auth routes under `frontend/src/app/(public)/` or `(auth)/`.
   - Use `PageHeader` for title, subtitle, and actions; never recreate sidebars or top bars.
   - Use semantic CSS/Tailwind design tokens only (zero hardcoded hex colors).
4. **Implement All UI States:**
   - Handle `loading` (`Skeleton`), `empty` (`EmptyState`), `success`, `error` (`ErrorState` displaying `request_id`), `unauthorized`, and mutation `pending`/`disabled` states.
   - Never display hardcoded fake metrics as real data.
5. **Verify:**
   - Run `npm run lint`, `npx tsc --noEmit`, `npm test`, and `npm run build` inside `frontend/`.
   - Verify desktop (`1280px+`), tablet (`768px`), and mobile (`375px`) responsiveness and keyboard/ARIA accessibility.
