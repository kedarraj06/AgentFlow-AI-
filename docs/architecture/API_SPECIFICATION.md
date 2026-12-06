# API Specification — AgentFlow AI

**Base Path:** `/api/v1`  
**Protocol:** HTTPS + JSON (REST) and `text/event-stream` (SSE)  
**Authentication:** `Authorization: Bearer <supabase_access_token>` on all protected routes  
**OpenAPI:** Generated automatically by FastAPI at `/api/v1/openapi.json` (disabled or auth-gated in production if desired; enabled in dev)

---

## 1. API Conventions

### 1.1 Standard Success & Pagination Envelopes
Single-resource endpoints return the resource object directly (or `{ "data": ... }` consistently—we standardize on **direct typed resource schemas for single items** and `{ "items": [...], "total": int, "limit": int, "offset": int }` for paginated lists).

### 1.2 Standard Error Envelope
Every 4xx/5xx error returned by FastAPI exception handlers conforms to:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Workflow graph contains a circular dependency.",
    "request_id": "req_01J...",
    "details": [
      {
        "field": "edges",
        "reason": "Cycle detected: node_a -> node_b -> node_a"
      }
    ]
  }
}
```

Standard HTTP status codes:
- `200 OK`, `201 Created`, `202 Accepted` (async execution queued), `204 No Content`
- `400 Bad Request` / `422 Unprocessable Entity` (validation / DAG cycle errors)
- `401 Unauthorized` (missing/invalid/expired JWT)
- `403 Forbidden` (authenticated user lacks ownership)
- `404 Not Found` (also returned when preventing cross-user existence leakage where appropriate)
- `409 Conflict` (invalid state transition, duplicate idempotency key mismatch)
- `429 Too Many Requests` (rate limit exceeded)
- `500 Internal Server Error` (sanitized message + `request_id`; never expose stack traces)

### 1.3 Correlation & Idempotency Headers
- `X-Request-ID`: Accepted from caller (validated) or generated per request and echoed in response headers and structured logs.
- `Idempotency-Key`: Supported on `POST /executions` and `POST /approvals/{id}/decision`.

---

## 2. Proposed Endpoints

### 2.1 Health & Diagnostics (Public)
| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Liveness check (`{ "status": "ok", "version": "..." }`) |
| `GET` | `/api/v1/ready` | Readiness check verifying PostgreSQL connectivity |

### 2.2 User Profile & Settings
| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/me` | Fetch current user profile & preferences (bootstraps profile if first login) |
| `PATCH` | `/api/v1/me` | Update display name, default token budget, monthly cost alert, UI preferences |

### 2.3 Agents
| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/agents` | Paginated list of user's agents (filter: `is_active`, `search`) |
| `GET` | `/api/v1/agents/templates` | List platform starter agent templates |
| `POST` | `/api/v1/agents` | Create a new agent with tool permissions |
| `GET` | `/api/v1/agents/{agent_id}` | Get agent detail + assigned tools |
| `PATCH` | `/api/v1/agents/{agent_id}` | Update agent configuration, toggle active status, update tool allowlist |
| `DELETE` | `/api/v1/agents/{agent_id}` | Delete or archive agent |

### 2.4 Tools
| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/tools` | List available system tools, schemas, and risk classifications |

### 2.5 Workflows & Planning
| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/workflows` | Paginated list of user's workflows |
| `POST` | `/api/v1/workflows` | Create workflow + initial version (validated DAG) |
| `POST` | `/api/v1/workflows/plan-preview` | AI Planner generates a validated candidate DAG for an objective without running it |
| `GET` | `/api/v1/workflows/{workflow_id}` | Get workflow metadata + latest version nodes/edges |
| `PATCH` | `/api/v1/workflows/{workflow_id}` | Update metadata or publish a new immutable `workflow_version` |
| `DELETE` | `/api/v1/workflows/{workflow_id}` | Archive/delete workflow |
| `GET` | `/api/v1/workflows/{workflow_id}/versions` | List workflow version history |

### 2.6 Workflow Executions & Live Events
| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/executions` | Paginated execution history (filter: `status`, `workflow_id`, date range) |
| `POST` | `/api/v1/executions` | Queue a new workflow or objective execution (`202 Accepted`) |
| `GET` | `/api/v1/executions/{execution_id}` | Full execution state, canonical `rich_report` (`RichResponse` v1.0), task outputs, tool calls, and token/cost summary |
| `GET` | `/api/v1/executions/{execution_id}/export?format=pdf\|docx\|xlsx\|csv\|md\|json` | Authenticated canonical report export (`application/pdf`, OOXML `.docx`, `.xlsx`, CSV, Markdown, or JSON) without re-running LLMs |
| `GET` | `/api/v1/executions/{execution_id}/events` | **SSE** stream (`text/event-stream`) with `since_sequence` / `Last-Event-ID` replay |
| `POST` | `/api/v1/executions/{execution_id}/cancel` | Request cancellation of queued/running/waiting execution |
| `POST` | `/api/v1/executions/{execution_id}/retry` | Retry a failed or interrupted execution from checkpoint or restart |

### 2.7 Human-in-the-Loop Approvals
| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/approvals` | List approval requests (filter: `status=pending|approved|rejected`) |
| `GET` | `/api/v1/approvals/{approval_id}` | Inspect proposed action, tool arguments, and consequences |
| `POST` | `/api/v1/approvals/{approval_id}/decision` | Submit `{ "decision": "approve" | "reject", "note": "...", "edited_payload": {...} }` and resume run |

### 2.8 Analytics & Cost Usage
| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/analytics/overview` | Aggregated workflow counts, success rate, avg duration, total tokens & estimated cost |
| `GET` | `/api/v1/analytics/usage` | Time-series token/cost breakdown by day, model, and agent (date-range filtered) |

### 2.9 Universal Studio, Integrations, Triggers, Templates, Leads & Artifacts
| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/workflows/nodes` | Universal node catalog (Triggers, AI Agents, Logic, Code, Integrations, HITL, Outputs) |
| `POST` | `/api/v1/workflows/test-node` | Dry-run any single node with sample JSON input in isolation |
| `POST` | `/api/v1/workflows/test-expression` | Evaluate `{{step.output.field \| 'default'}}` mappings without `eval()` |
| `POST` | `/api/v1/workflows/ai-generate` | Generate a validated 3-mode workflow from English (`explanation` + `missing_integrations`) |
| `POST` | `/api/v1/workflows/{id}/ai-edit` | Propose natural-language edits to an existing workflow DAG |
| `POST` | `/api/v1/workflows/{id}/duplicate` | Clone an owned workflow definition |
| `GET` / `POST` | `/api/v1/workflows/{id}/export`, `/api/v1/workflows/import` | Portable JSON workflow blueprint export & import |
| `GET` / `POST` / `DELETE` | `/api/v1/integrations/catalog`, `/integrations/connect`, `/integrations/{id}` | Encrypted API keys, BYOK keys, connection testing, & Google OAuth (`oauth/start`, `oauth/callback`) |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/v1/triggers`, `/api/v1/hooks/{trigger_id}/{webhook_token}` | Webhook, Cron schedule, & Google Form triggers with `webhook_receipts` deduplication |
| `GET` / `POST` | `/api/v1/templates`, `/api/v1/templates/{slug}/use` | Verified workflow templates library |
| `GET` / `PATCH` | `/api/v1/leads`, `/api/v1/leads/stats`, `/api/v1/leads/{id}`, `/api/v1/leads/export` | Lead CRM table, real DB KPI stats, & CSV/XLSX export |
| `GET` / `DELETE` | `/api/v1/artifacts`, `/api/v1/artifacts/{id}` | Generated report & document export history |

---

## 3. SSE Execution Event Contract

`GET /api/v1/executions/{execution_id}/events?since_sequence=0`

Each SSE frame carries:

```text
id: 14
event: task_completed
data: {"execution_id":"...","sequence_no":14,"event_type":"task_completed","actor_type":"agent","actor_id":"researcher_1","message":"Research Agent completed web synthesis","payload":{"node_key":"research_1","duration_ms":4120,"input_tokens":1450,"output_tokens":620},"created_at":"2026-12-05T10:22:11Z"}
```

Supported event types:
- `execution_queued`, `execution_started`, `execution_completed`, `execution_failed`, `execution_cancelled`
- `plan_validated`, `task_started`, `task_completed`, `task_failed`, `task_retrying`
- `tool_called`, `tool_completed`, `tool_failed`
- `approval_required`, `approval_resolved`
- `heartbeat` (periodic keep-alive comment/event every 15s while stream is open)

Because browser `EventSource` does not support custom `Authorization` headers, the frontend consumes this endpoint via authenticated `fetch` streaming (`ReadableStream`) or `@microsoft/fetch-event-source`.
