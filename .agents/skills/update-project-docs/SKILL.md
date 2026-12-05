---
name: update-project-docs
description: >-
  Use this skill after completing any feature, architectural change, or phase
  milestone to keep PROJECT_STATUS.md, CHANGELOG.md, and affected specs
  accurate and internally consistent.
---

# Update Project Documentation

## Steps

1. **Identify Affected Authoritative Docs:**
   - Check whether API endpoints (`API_SPECIFICATION.md`), schema (`DATABASE_SCHEMA.md`), orchestration (`AGENT_ORCHESTRATION.md`), pages (`PAGE_SPECIFICATIONS.md`), or env vars (`ENVIRONMENT_VARIABLES.md`) changed.
   - Update only the authoritative document and cross-link rather than duplicating content.
2. **Record Architectural Decisions (If Applicable):**
   - Create a numbered ADR under `docs/adr/` from `docs/adr/ADR-000-template.md` for significant design or dependency decisions.
3. **Update Tracking Files:**
   - Update `docs/development/PROJECT_STATUS.md` with honest statuses (`Planned`, `In Progress`, `Implemented`, `Tested`, `Deployment Verified`), verified test commands, and next recommended steps.
   - Append a concise entry under `[Unreleased]` in `docs/development/CHANGELOG.md`.
4. **Verify Consistency:**
   - Ensure `README.md` status and links remain accurate and no planned feature is described as implemented.
