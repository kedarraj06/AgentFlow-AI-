---
name: create-ui-component
description: >-
  Use this skill when designing or adding a reusable React UI component in
  frontend/src/components/ to preserve token consistency, accessibility, and
  avoid duplicate primitives.
---

# Create a Reusable UI Component

## Steps

1. **Check Existing Inventory:**
   - Inspect `frontend/src/components/ui/` and domain component folders (`layout/`, `agents/`, `workflows/`, `dashboard/`). Extend an existing component if it covers the pattern.
2. **Align With Design Tokens:**
   - Reference `docs/design/DESIGN_SYSTEM.md` for semantic color tokens, `Inter` / `JetBrains Mono` typography, `4px` spacing multiples, and `6px`/`8px`/`12px`/`16px` radii.
3. **Define Strict TypeScript Props & States:**
   - Export typed prop interfaces (`strict: true`), supporting standard `variant`, `size`, `disabled`, and `loading` states where applicable.
   - Ensure keyboard navigation, visible focus rings, ARIA attributes, and non-color-only status indicators (WCAG 2.2 AA).
4. **Add Tests & Verify:**
   - Add unit/render tests in `frontend/tests/` covering default, interactive, disabled, and accessible states.
   - Run `npm run lint`, `npx tsc --noEmit`, and `npm test`.
