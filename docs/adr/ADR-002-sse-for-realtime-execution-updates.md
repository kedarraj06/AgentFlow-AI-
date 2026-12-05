# ADR-002: Server-Sent Events (SSE) for Real-Time Execution Updates

- **Status:** Accepted
- **Date:** 2026-12-05
- **Decision Makers:** Architecture Initialization

## Context
Users monitoring active multi-agent workflows need near-real-time updates for task progress, tool invocations, approval interrupts, and completion without refreshing the page.

## Alternatives Considered
1. **Short Polling Only:** Easy to implement, but creates redundant database queries and 2–5s update lag.
2. **WebSockets:** Full-duplex communication, but requires stateful connection management across Render workers, custom auth handshake, and reconnect synchronization.
3. **Server-Sent Events (SSE) with Persisted Event Replay + TanStack Query Fallback:** Unidirectional HTTP stream backed by `execution_events` sequence numbers.

## Decision
Use **SSE** (`GET /api/v1/executions/{id}/events`) consumed via authenticated `fetch` streaming on the frontend, backed by persisted `execution_events` rows in PostgreSQL, with TanStack Query polling as fallback.

## Rationale
- Execution monitoring is unidirectional (server → client); user actions (cancel, approve) go through standard REST `POST` endpoints.
- Cursor-based replay (`since_sequence` / `Last-Event-ID`) prevents missed events if a connection drops or the user refreshes mid-run.
- Avoids sticky-session or WebSocket broker infrastructure.

## Consequences
- **Positive:** Clean HTTP/HTTPS compatibility through Vercel/Render proxies, automatic catch-up on reconnect, deterministic event history.
- **Negative / Trade-offs:** Standard browser `EventSource` cannot attach `Authorization: Bearer` headers, so frontend must use `fetch` `ReadableStream` or `@microsoft/fetch-event-source`. Long-lived streams hold a FastAPI async handler open (mitigated by async non-blocking waits and heartbeats).
