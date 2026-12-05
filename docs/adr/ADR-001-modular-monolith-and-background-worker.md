# ADR-001: Modular Monolith Backend with PostgreSQL-Backed Background Worker

- **Status:** Accepted
- **Date:** 2026-12-05
- **Decision Makers:** Architecture Initialization

## Context
AgentFlow AI requires multi-step LangGraph workflow executions that can run for minutes and pause indefinitely for Human-in-the-Loop (HITL) approvals. Hosting targets Render web and worker services and Supabase PostgreSQL. Relying on open HTTP requests or FastAPI in-memory `BackgroundTasks` loses execution state on server restarts, deploys, or Render instance cycling.

## Alternatives Considered
1. **FastAPI `BackgroundTasks` in Web Process:** Zero extra infra, but non-durable—restarts kill running workflows and lose state.
2. **Microservices + Redis + Celery/ARQ:** High horizontal throughput, but adds Redis provisioning, extra operational cost, and distributed complexity before Phase 1 MVP validation.
3. **Modular Monolith + Dedicated Render Background Worker + PostgreSQL Queue (`FOR UPDATE SKIP LOCKED`):** Same codebase/Docker image deployed as a web API service and a worker process; uses PostgreSQL (already required for Supabase and LangGraph checkpointing) as the durable job queue.

## Decision
Adopt a **modular monolith** backend with a dedicated **Background Worker** process claiming queued/resumed `workflow_executions` rows via PostgreSQL `FOR UPDATE SKIP LOCKED` with worker lease heartbeats.

## Rationale
- Guarantees durability across Render web restarts without introducing Redis prematurely.
- Keeps strict internal module boundaries (`api`, `services`, `orchestration`, `agents`, `tools`, `repositories`).
- Allows future migration to Redis/ARQ behind the execution queue service interface if concurrency exceeds PostgreSQL polling capacity.

## Consequences
- **Positive:** Durable async runs, simpler initial deployment, single database technology, native transactional consistency between execution status and queued work.
- **Negative / Trade-offs:** Render deployment requires running both a web service and a worker service (or documenting local dual-process startup); worker polling introduces ~0.5–1s claim latency (acceptable for LLM workflows).
- **Revisit Criteria:** Introduce Redis/task queue if active concurrent runs exceed ~50–100 simultaneous jobs or DB CPU contention from worker polling becomes measurable.
