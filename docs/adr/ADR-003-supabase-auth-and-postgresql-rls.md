# ADR-003: Supabase Auth JWT Verification with Defense-in-Depth PostgreSQL RLS

- **Status:** Accepted
- **Date:** 2026-12-05
- **Decision Makers:** Architecture Initialization

## Context
AgentFlow AI stores sensitive user prompts, agent configurations, tool payloads, execution outputs, and cost telemetry. Cross-user data leakage is unacceptable.

## Alternatives Considered
1. **Custom JWT Auth in FastAPI:** Full control, but duplicates password hashing, recovery emails, token rotation, and session security already handled by Supabase Auth.
2. **Frontend Direct-to-Supabase Queries Only:** Fast for CRUD, but bypasses centralized backend validation, plan checking, and orchestration rules.
3. **Supabase Auth on Frontend + FastAPI JWT Verification + User-Scoped Repositories + PostgreSQL RLS:** Backend acts as the single API gateway for application data, enforces `user_id` ownership on every query, and PostgreSQL RLS provides a database-level safety net.

## Decision
Use **Supabase Auth** for user identity, verify Supabase JWTs on every protected FastAPI `/api/v1` route, enforce `user_id` ownership in all backend services/repositories, and enable **PostgreSQL Row Level Security (RLS)** on all user-owned tables.

## Rationale
- Eliminates custom auth boilerplate while preserving strict backend control over business logic and AI orchestration.
- Defense-in-depth ensures that neither a missing `WHERE user_id = ...` clause nor direct database queries can leak another user's records.

## Consequences
- **Positive:** Production-grade auth flows (signup, login, password reset), strict isolation, no `SUPABASE_SERVICE_ROLE_KEY` ever exposed to Next.js.
- **Negative / Trade-offs:** Local development requires a Supabase project (cloud dev instance or Supabase CLI local stack) or carefully isolated test JWT fixtures for automated pytest runs.
