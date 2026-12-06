"""Universal modular node registry covering Triggers, AI Agents, Logic, Code, Integrations, HITL, and Outputs."""

from __future__ import annotations

from dataclasses import dataclass, field
from functools import lru_cache
from typing import Any


@dataclass(frozen=True, slots=True)
class NodeTypeSpec:
    """Metadata, schemas, permissions, and execution behavior contract for a workflow node type."""

    node_type: str
    name: str
    description: str
    category: str  # trigger | ai_agent | logic | code | integration | approval | output
    icon: str
    uses_ai: bool = False
    side_effect_level: str = "read_only"  # read_only | standard | sensitive
    requires_approval_default: bool = False
    required_credential_provider: str | None = None
    output_ports: tuple[str, ...] = ("default",)
    default_timeout_seconds: int = 60
    default_max_retries: int = 2
    version: str = "1.0"
    config_schema: dict[str, Any] = field(default_factory=dict)
    output_schema: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "node_type": self.node_type,
            "name": self.name,
            "description": self.description,
            "category": self.category,
            "icon": self.icon,
            "uses_ai": self.uses_ai,
            "side_effect_level": self.side_effect_level,
            "requires_approval_default": self.requires_approval_default,
            "required_credential_provider": self.required_credential_provider,
            "output_ports": list(self.output_ports),
            "default_timeout_seconds": self.default_timeout_seconds,
            "default_max_retries": self.default_max_retries,
            "version": self.version,
            "config_schema": self.config_schema,
            "output_schema": self.output_schema,
        }


class UniversalNodeRegistry:
    """In-process registry mapping node_type identifiers to validated capabilities."""

    def __init__(self) -> None:
        self._specs: dict[str, NodeTypeSpec] = {}

    def register(self, spec: NodeTypeSpec) -> None:
        self._specs[spec.node_type] = spec

    def get(self, node_type: str) -> NodeTypeSpec | None:
        return self._specs.get(node_type)

    def exists(self, node_type: str) -> bool:
        return node_type in self._specs

    def list_all(self) -> list[NodeTypeSpec]:
        return list(self._specs.values())

    def list_by_category(self, category: str) -> list[NodeTypeSpec]:
        return [s for s in self._specs.values() if s.category == category]


@lru_cache(maxsize=1)
def get_node_registry() -> UniversalNodeRegistry:
    reg = UniversalNodeRegistry()

    # ---------------- 1. TRIGGER NODES ----------------
    triggers = [
        (
            "trigger.manual",
            "Manual Trigger",
            "Starts workflow manually with a form objective or JSON input.",
            "Play",
            None,
            {"mechanism": "On-demand button / dashboard launch", "fields": {"objective": "string"}},
        ),
        (
            "trigger.webhook",
            "Webhook Trigger",
            "Starts automatically when an authenticated HTTPS POST arrives.",
            "Webhook",
            None,
            {
                "mechanism": "Instant HTTPS push with token & deduplication",
                "fields": {"dedup_key_path": "string"},
            },
        ),
        (
            "trigger.cron",
            "Cron / Schedule Trigger",
            "Runs automatically on a recurring cron expression (evaluated by worker).",
            "Clock",
            None,
            {
                "mechanism": "Worker polling schedule (UTC cron)",
                "fields": {"cron_expression": "string"},
            },
        ),
        (
            "trigger.google_form",
            "Google Form Submission",
            "Ingests new Google Form enquiries via Apps Script webhook or Google Forms API polling.",
            "ClipboardList",
            "google",
            {
                "mechanism": "Instant Apps Script webhook or Forms API poll",
                "fields": {"form_id": "string"},
            },
        ),
        (
            "trigger.google_sheets_row",
            "Google Sheets New Row",
            "Polls a spreadsheet range for newly appended rows.",
            "Table2",
            "google",
            {
                "mechanism": "Periodic Sheets API polling",
                "fields": {"spreadsheet_id": "string", "range": "string"},
            },
        ),
        (
            "trigger.gmail_new_email",
            "Gmail New Email",
            "Polls Gmail inbox matching a search query for new messages.",
            "Mail",
            "google",
            {"mechanism": "Periodic Gmail API polling", "fields": {"query": "string"}},
        ),
        (
            "trigger.api",
            "API Execution Trigger",
            "Invoked programmatically via Bearer JWT or trigger endpoint.",
            "Terminal",
            None,
            {"mechanism": "REST POST /api/v1/executions", "fields": {"input_schema": "object"}},
        ),
        (
            "trigger.file_upload",
            "File Upload Trigger",
            "Starts with uploaded CSV, JSON, Markdown, or text payload.",
            "Upload",
            None,
            {"mechanism": "Structured upload payload", "fields": {"accepted_types": "array"}},
        ),
    ]
    for nt, name, desc, icon, cred, cfg in triggers:
        reg.register(
            NodeTypeSpec(
                node_type=nt,
                name=name,
                description=desc,
                category="trigger",
                icon=icon,
                uses_ai=False,
                side_effect_level="read_only",
                required_credential_provider=cred,
                config_schema=cfg,
                output_schema={"type": "object", "description": "Normalized trigger payload"},
            )
        )

    # ---------------- 2. AI AGENT NODES ----------------
    ai_nodes = [
        (
            "ai.agent",
            "Custom AI Agent",
            "Executes a configured Workspace Agent with tool permissions and structured output.",
            "Bot",
        ),
        (
            "ai.planner",
            "Planner Agent",
            "Decomposes complex goals into clear step criteria and sub-tasks.",
            "Compass",
        ),
        (
            "ai.researcher",
            "Research Agent",
            "Gathers factual evidence using approved web search & URL tools.",
            "Search",
        ),
        (
            "ai.analyst",
            "Data Analysis Agent",
            "Compares findings, evaluates trade-offs, and interprets metrics.",
            "BarChart3",
        ),
        (
            "ai.lead_qualifier",
            "Lead Qualification Agent",
            "Assesses unstructured customer requirements, intent, and product fit.",
            "UserCheck",
        ),
        (
            "ai.classifier",
            "Classification Agent",
            "Categorizes tickets, enquiries, or documents into strict labels.",
            "Tags",
        ),
        (
            "ai.writer",
            "Content Writer Agent",
            "Produces structured executive Markdown reports and deliverables.",
            "FileText",
        ),
        (
            "ai.email_writer",
            "Email Writer Agent",
            "Drafts personalized customer or sales follow-up emails from workflow context.",
            "MailPlus",
        ),
        (
            "ai.extractor",
            "Document Extraction Agent",
            "Extracts structured JSON fields from unstructured text or documents.",
            "FileSearch",
        ),
        (
            "ai.summarizer",
            "Summarization Agent",
            "Condenses long inputs into concise takeaways and action items.",
            "AlignLeft",
        ),
        (
            "ai.reviewer",
            "Reviewer & Verifier Agent",
            "Audits upstream outputs for completeness, grounding, and quality score.",
            "ShieldCheck",
        ),
    ]
    for nt, name, desc, icon in ai_nodes:
        reg.register(
            NodeTypeSpec(
                node_type=nt,
                name=name,
                description=desc,
                category="ai_agent",
                icon=icon,
                uses_ai=True,
                side_effect_level="standard",
                config_schema={
                    "fields": {
                        "agent_id": "uuid",
                        "instructions_override": "string",
                        "input_mappings": "object",
                        "provider_override": "string",
                        "model_override": "string",
                    }
                },
                output_schema={
                    "summary": "string",
                    "deliverable": "string",
                    "key_findings": "array",
                },
            )
        )

    # ---------------- 3. LOGIC & DATA NODES (NO LLM TOKENS) ----------------
    logic_nodes: list[tuple[str, str, str, str, tuple[str, ...], dict[str, Any]]] = [
        (
            "logic.if_else",
            "If / Else Condition",
            "Routes workflow down 'true' or 'false' branch based on visual comparison rules.",
            "GitFork",
            ("true", "false"),
            {"fields": {"combinator": "AND|OR", "conditions": "array"}},
        ),
        (
            "logic.switch",
            "Switch Router",
            "Routes execution to named branches matching field values.",
            "Route",
            ("case_0", "case_1", "default"),
            {"fields": {"field": "string", "cases": "array"}},
        ),
        (
            "logic.filter",
            "Filter Items",
            "Filters an input array using field comparison criteria.",
            "Filter",
            ("default",),
            {"fields": {"items_path": "string", "conditions": "array"}},
        ),
        (
            "logic.merge",
            "Merge Branches",
            "Combines outputs from parallel or conditional branches without blocking on skipped paths.",
            "GitMerge",
            ("default",),
            {"fields": {"mode": "combine|first_available"}},
        ),
        (
            "logic.split",
            "Split / Fan-Out",
            "Splits an array field into discrete batch items for processing.",
            "Split",
            ("default",),
            {"fields": {"items_path": "string", "max_items": "integer"}},
        ),
        (
            "logic.sort",
            "Sort Items",
            "Sorts an array deterministically by field and direction.",
            "ArrowUpDown",
            ("default",),
            {"fields": {"items_path": "string", "sort_by": "string", "descending": "boolean"}},
        ),
        (
            "logic.deduplicate",
            "Deduplicate",
            "Removes duplicate records or flags repeated submissions deterministically.",
            "CopyCheck",
            ("default",),
            {"fields": {"items_path": "string", "key_field": "string"}},
        ),
        (
            "logic.wait",
            "Wait / Delay",
            "Pauses workflow cleanly for a bounded duration (1-60 seconds).",
            "Timer",
            ("default",),
            {"fields": {"seconds": "integer"}},
        ),
        (
            "logic.loop",
            "Bounded Loop",
            "Iterates deterministically over at most 50 items with a safe JSON transform.",
            "Repeat",
            ("default",),
            {
                "fields": {
                    "items_path": "string",
                    "max_iterations": "integer",
                    "item_template": "object",
                }
            },
        ),
        (
            "logic.set_variables",
            "Set Variables",
            "Defines or overrides named workflow variables using safe expressions.",
            "Variable",
            ("default",),
            {"fields": {"variables": "object"}},
        ),
        (
            "logic.data_mapping",
            "Data Mapping & Clean",
            "Normalizes fields and maps upstream outputs into clean target keys.",
            "ArrowLeftRight",
            ("default",),
            {"fields": {"mappings": "object", "normalize_lead": "boolean"}},
        ),
        (
            "logic.validate_data",
            "Validate Required Fields",
            "Checks required fields and email/numeric formats before downstream work.",
            "CheckCircle2",
            ("valid", "invalid"),
            {"fields": {"required_fields": "array", "email_fields": "array"}},
        ),
        (
            "logic.lead_score",
            "Deterministic Lead Scorer",
            "Scores customer enquiries (0-100) using editable budget, quantity, urgency, and fit rules.",
            "Gauge",
            ("hot", "warm", "cold"),
            {
                "fields": {
                    "hot_threshold": "integer",
                    "warm_threshold": "integer",
                    "target_budget": "number",
                    "target_quantity": "number",
                }
            },
        ),
        (
            "logic.error_handler",
            "Error Fallback Handler",
            "Captures fallback values cleanly when an upstream node reports recoverable error.",
            "ShieldAlert",
            ("default",),
            {"fields": {"fallback_output": "object"}},
        ),
    ]
    for nt, name, desc, icon, ports, cfg in logic_nodes:
        reg.register(
            NodeTypeSpec(
                node_type=nt,
                name=name,
                description=desc,
                category="logic",
                icon=icon,
                uses_ai=False,
                side_effect_level="read_only",
                output_ports=ports,
                config_schema=cfg,
            )
        )

    # ---------------- 4. CODE EXECUTION NODES (SANDBOXED) ----------------
    for nt, name, desc, rt in [
        (
            "code.python",
            "Python Code Node",
            "Executes isolated Python business logic over input_data with stripped env and timeout.",
            "python",
        ),
        (
            "code.javascript",
            "JavaScript Code Node",
            "Executes isolated Node.js logic over input_data with stripped env and timeout.",
            "javascript",
        ),
        (
            "code.json_transform",
            "JSON Transform",
            "Maps nested JSON structures safely using expression templates.",
            "json_transform",
        ),
    ]:
        reg.register(
            NodeTypeSpec(
                node_type=nt,
                name=name,
                description=desc,
                category="code",
                icon="Code2",
                uses_ai=False,
                side_effect_level="read_only",
                default_timeout_seconds=15,
                config_schema={
                    "fields": {"runtime": rt, "code": "string", "timeout_seconds": "integer"}
                },
            )
        )

    # ---------------- 5. INTEGRATION & ACTION NODES ----------------
    integrations = [
        (
            "action.http_request",
            "HTTP Request",
            "Calls any external public HTTP(S) REST API with SSRF guards, headers, query, and JSON body.",
            "Globe",
            None,
            "standard",
            False,
            {
                "fields": {
                    "method": "GET|POST|PUT|PATCH|DELETE",
                    "url": "string",
                    "headers": "object",
                    "query": "object",
                    "body": "object",
                }
            },
        ),
        (
            "integration.google_sheets",
            "Google Sheets",
            "Read, append, update, find rows, or create spreadsheets via Google Sheets v4 API.",
            "Sheet",
            "google",
            "standard",
            False,
            {
                "fields": {
                    "operation": "read_rows|append_row|update_row|find_rows|create_spreadsheet",
                    "spreadsheet_id": "string",
                    "range": "string",
                    "values": "array",
                }
            },
        ),
        (
            "integration.google_forms",
            "Google Forms",
            "Retrieve form metadata or submitted responses via Google Forms v1 API.",
            "ClipboardCheck",
            "google",
            "read_only",
            False,
            {"fields": {"operation": "get_form|list_responses", "form_id": "string"}},
        ),
        (
            "integration.gmail",
            "Gmail",
            "List, search, read, draft, send, or reply to emails via Gmail REST API.",
            "Mail",
            "google",
            "sensitive",
            True,
            {
                "fields": {
                    "operation": "list_messages|read_message|create_draft|send_message|reply_message",
                    "to": "string",
                    "subject": "string",
                    "body": "string",
                }
            },
        ),
        (
            "integration.google_drive",
            "Google Drive",
            "List files, create folders, upload documents, or fetch metadata via Drive v3 API.",
            "HardDrive",
            "google",
            "standard",
            False,
            {
                "fields": {
                    "operation": "list_files|create_folder|upload_file|get_metadata",
                    "folder_id": "string",
                    "file_name": "string",
                }
            },
        ),
        (
            "integration.google_calendar",
            "Google Calendar",
            "Retrieve, create, or update calendar events and sales follow-ups.",
            "Calendar",
            "google",
            "standard",
            False,
            {
                "fields": {
                    "operation": "list_events|create_event|update_event",
                    "summary": "string",
                    "start_iso": "string",
                    "end_iso": "string",
                }
            },
        ),
        (
            "integration.slack",
            "Slack",
            "Post formatted alerts or summaries via Slack Webhook or Bot Web API.",
            "MessageSquare",
            "slack",
            "standard",
            False,
            {"fields": {"operation": "post_message", "channel": "string", "text": "string"}},
        ),
        (
            "integration.telegram",
            "Telegram Bot",
            "Send messages via Telegram Bot API.",
            "Send",
            "telegram",
            "standard",
            False,
            {"fields": {"operation": "send_message", "chat_id": "string", "text": "string"}},
        ),
        (
            "integration.notion",
            "Notion",
            "Query databases or create pages via Notion REST API.",
            "BookOpen",
            "notion",
            "standard",
            False,
            {
                "fields": {
                    "operation": "query_database|create_page",
                    "database_id": "string",
                    "properties": "object",
                }
            },
        ),
        (
            "integration.github",
            "GitHub",
            "Read issues/PRs or create comments/issues via GitHub REST API.",
            "Github",
            "github",
            "standard",
            False,
            {
                "fields": {
                    "operation": "list_issues|create_issue|comment_pr",
                    "repo": "string",
                    "title": "string",
                    "body": "string",
                }
            },
        ),
    ]
    for nt, name, desc, icon, cred, risk, req_app, cfg in integrations:
        reg.register(
            NodeTypeSpec(
                node_type=nt,
                name=name,
                description=desc,
                category="integration",
                icon=icon,
                uses_ai=False,
                side_effect_level=risk,
                requires_approval_default=req_app,
                required_credential_provider=cred,
                config_schema=cfg,
            )
        )

    # ---------------- 6. HUMAN APPROVAL NODE ----------------
    reg.register(
        NodeTypeSpec(
            node_type="hitl.approval",
            name="Human Approval Gate",
            description="Pauses workflow execution until owner approves, edits & approves, or rejects the payload.",
            category="approval",
            icon="ShieldCheck",
            uses_ai=False,
            side_effect_level="sensitive",
            requires_approval_default=True,
            config_schema={
                "fields": {
                    "action_summary": "string",
                    "recipient": "string",
                    "destination": "string",
                    "payload_template": "object",
                    "expires_hours": "integer",
                }
            },
        )
    )

    # ---------------- 7. OUTPUT & ARTIFACT NODES ----------------
    outputs = [
        (
            "output.deliverable",
            "Final Report Deliverable",
            "Assembles structured rich report output for UI and downloads.",
            "FileCheck2",
        ),
        (
            "output.pdf",
            "Generate PDF Artifact",
            "Builds a canonical multi-page PDF artifact saved to Reports & Artifacts.",
            "FileDown",
        ),
        (
            "output.docx",
            "Generate Word (.docx)",
            "Builds an editable Microsoft Word document artifact.",
            "FileText",
        ),
        (
            "output.xlsx",
            "Generate Excel (.xlsx)",
            "Exports tabular records into a multi-column Excel spreadsheet.",
            "FileSpreadsheet",
        ),
        ("output.csv", "Generate CSV File", "Exports structured rows as clean UTF-8 CSV.", "Table"),
        ("output.json", "Structured JSON Output", "Emits clean structured JSON payload.", "Braces"),
        (
            "output.webhook",
            "Webhook Callback Output",
            "Sends final summary to an outbound HTTPS webhook (HITL gated).",
            "Send",
        ),
    ]
    for nt, name, desc, icon in outputs:
        reg.register(
            NodeTypeSpec(
                node_type=nt,
                name=name,
                description=desc,
                category="output",
                icon=icon,
                uses_ai=False,
                side_effect_level="sensitive" if nt == "output.webhook" else "read_only",
                requires_approval_default=(nt == "output.webhook"),
                config_schema={
                    "fields": {"title": "string", "source_path": "string", "target_url": "string"}
                },
            )
        )

    return reg
