# Project Context — AgentFlow AI

## 1. Vision & Problem Statement

**AgentFlow AI** is an AI-powered **multi-agent workflow orchestration platform** designed to break complex user objectives into structured, inspectable, and governable multi-agent workflows.

Modern LLM applications face two common failure modes:
1. **Single-model overload:** Relying on one prompt/model to plan, research, analyze, write, and review complex objectives leads to hallucinations, missed constraints, and unverified outputs.
2. **Opaque ad-hoc scripts:** Custom agent scripts often lack persistent state, dependency validation, permissioned tool access, human approval gates, error recovery, and token/cost visibility.

AgentFlow AI solves both by providing a **reusable orchestration platform** where users configure specialized agents, compose workflows visually or via AI-assisted planning, execute tasks sequentially or in parallel through LangGraph, monitor real-time progress, approve sensitive operations, and audit costs and outcomes.

---

## 2. Core Objectives

- **General-Purpose Orchestration:** Support arbitrary user objectives, reusable workflow templates, and configurable agents—never hardcode a single vertical like "research-only".
- **Deterministic Guardrails Around Non-Deterministic AI:** Validate AI-generated plans (schema + DAG acyclicity), tool arguments, output schemas, step limits, timeouts, and token budgets using deterministic backend logic.
- **Full Execution Transparency:** Surface workflow graphs, task states, intermediate outputs, tool execution logs, latencies, and estimated API costs without exposing private model chain-of-thought.
- **Human-in-the-Loop Governance:** Pause execution cleanly at persistent checkpoints before sensitive tool calls, allowing authenticated owners to inspect consequences and approve or reject continuation.
- **Production Durability & Multi-Tenant Isolation:** Persist workflow definitions separately from execution snapshots, run long-lived jobs asynchronously in a durable worker, and enforce strict user ownership and Row Level Security (RLS).

---

## 3. Target Users

- **AI / Software Engineers:** Building, testing, and operating reliable multi-agent automations with tool constraints and cost observability.
- **Technical Operators & Analysts:** Running repeatable multi-step research, synthesis, triage, and reporting workflows with human sign-off on external actions.
- **Product & Platform Teams:** Standardizing reusable agent personas and controlled tool integrations across workflows.

---

## 4. Reference Use Case (Illustrative Only)

**User Objective:**
> "Research the top five AI companies, compare their technologies, analyse their market positions, and prepare a detailed report."

**Orchestrated Execution:**
1. **Planner Agent** decomposes the objective into a validated task DAG with dependencies.
2. **Research Agent(s)** gather data via permissioned web search / retrieval tools (parallelized where independent).
3. **Analysis Agent** synthesizes and compares findings using structured schemas.
4. **Writer Agent** drafts the structured report from verified task outputs.
5. **Reviewer Agent** validates completeness, factual grounding against collected sources, and formatting constraints.
6. If any step proposes a sensitive external side effect (e.g., outbound webhook or external write), execution pauses (`waiting_for_approval`) until the user approves.

---

## 5. Scope & Boundaries

### In Scope
- User authentication, profile management, and per-user data isolation (Supabase Auth + RLS).
- Agent registry (CRUD, model settings, system prompts, retry/timeout policies, tool allowlists).
- Visual and AI-assisted workflow builder with versioning and DAG validation.
- LangGraph orchestration engine with sequential, parallel, and conditional routing.
- Controlled tool registry with input/output validation and approval classification.
- Durable PostgreSQL-backed execution, checkpointing, HITL interrupts, and cancellation.
- Token tracking, configurable pricing estimates, budget caps, and real-data analytics.

### Out of Scope (Initial Platform Baseline)
- Unbounded autonomous OS shell execution or arbitrary code execution on host infrastructure.
- Cross-tenant shared workspaces / RBAC organizations (single-owner multi-tenant model in v1; see [PRODUCT_REQUIREMENTS.md](PRODUCT_REQUIREMENTS.md)).
- Direct billing/invoicing integration with LLM providers (platform tracks **estimated** costs clearly separated from provider invoices).
- Exposing hidden model chain-of-thought / private reasoning tokens.

---

## 6. Known Limitations & Operational Constraints

- **LLM Non-Determinism:** Structured outputs and schema validation reduce—but cannot eliminate—upstream model errors or external search inaccuracies.
- **Estimated Cost Accuracy:** Token cost calculations rely on configurable pricing tables (`model_pricing_configs`) and API usage metadata; actual provider billing remains authoritative.
- **Background Worker Requirement:** Long-running workflows require an active worker process separate from the HTTP web server so runs survive request timeouts and web restarts.
