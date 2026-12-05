---
trigger: model_decision
description: "Apply when creating or updating project documentation, ADRs, API specs, status trackers, or changelogs."
---

# Documentation Rules

1. Maintain a single authoritative source per topic under `docs/` and link rather than duplicate.
2. Preserve unrelated existing comments and documentation when editing files.
3. Never document planned features as already implemented, tested, or deployed.
4. Record significant architectural decisions as ADRs in `docs/adr/` using `ADR-000-template.md`.
5. Update `docs/development/PROJECT_STATUS.md` and `docs/development/CHANGELOG.md` after every meaningful milestone.
