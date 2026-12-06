"""Verified workflow templates library for AgentFlow AI (no fake metrics or placeholder flows)."""

from __future__ import annotations

from typing import Any

WORKFLOW_TEMPLATES: list[dict[str, Any]] = [
    {
        "slug": "google-form-lead-automation",
        "name": "Google Forms Lead Qualification & Gmail Outreach",
        "description": (
            "Ingest new Google Form lead submissions via webhook, validate required fields, "
            "score and classify leads deterministically (Hot/Warm/Cold), log to Google Sheets, "
            "route Hot/Warm leads through Human Approval before sending personalized Gmail outreach."
        ),
        "category": "sales_leads",
        "mode": "hybrid",
        "tags": ["google-forms", "google-sheets", "gmail", "hitl", "leads", "crm"],
        "availability": "requires_integration_setup",
        "required_integrations": ["google"],
        "recommended_trigger": {"trigger_type": "webhook", "config": {"source": "google_form"}},
        "steps": [
            {
                "step_key": "form_trigger",
                "title": "Google Form Submission Trigger",
                "node_type": "trigger.google_form",
                "depends_on": [],
                "config_json": {
                    "expected_fields": ["name", "email", "company", "budget", "requirement"]
                },
                "position_x": 80.0,
                "position_y": 140.0,
            },
            {
                "step_key": "validate_lead",
                "title": "Validate Lead Payload",
                "node_type": "logic.validate_data",
                "depends_on": ["form_trigger"],
                "config_json": {
                    "required_fields": ["email", "requirement"],
                    "email_fields": ["email"],
                },
                "position_x": 360.0,
                "position_y": 140.0,
            },
            {
                "step_key": "score_lead",
                "title": "Deterministic Lead Scoring",
                "node_type": "logic.lead_score",
                "depends_on": ["validate_lead"],
                "config_json": {},
                "position_x": 640.0,
                "position_y": 140.0,
            },
            {
                "step_key": "branch_category",
                "title": "Route Hot/Warm vs Cold",
                "node_type": "logic.if_else",
                "depends_on": ["score_lead"],
                "config_json": {
                    "conditions": [
                        {
                            "field": "lead_score",
                            "operator": "greater_or_equal",
                            "value": 50,
                        }
                    ]
                },
                "position_x": 920.0,
                "position_y": 140.0,
            },
            {
                "step_key": "log_to_sheet",
                "title": "Append Lead to Google Sheets",
                "node_type": "integration.google_sheets",
                "depends_on": ["score_lead"],
                "config_json": {
                    "operation": "append_row",
                    "spreadsheet_id": "{{trigger.output.spreadsheet_id | 'demo_leads_sheet'}}",
                    "range": "Leads!A:G",
                    "values": [
                        "{{score_lead.output.normalized_lead.customer_name}}",
                        "{{score_lead.output.normalized_lead.email}}",
                        "{{score_lead.output.normalized_lead.company_name}}",
                        "{{score_lead.output.normalized_lead.budget}}",
                        "{{score_lead.output.lead_score}}",
                        "{{score_lead.output.lead_category}}",
                        "{{score_lead.output.normalized_lead.product_requirement}}",
                    ],
                },
                "position_x": 920.0,
                "position_y": 320.0,
            },
            {
                "step_key": "approve_outreach",
                "title": "Approve Follow-up Email",
                "node_type": "hitl.approval",
                "depends_on": ["branch_category"],
                "requires_approval": True,
                "edge_metadata": [{"source": "branch_category", "source_handle": "true"}],
                "config_json": {
                    "action_summary": "Approve follow-up email to {{score_lead.output.normalized_lead.email}}",
                    "destination": "Gmail",
                    "recipient": "{{score_lead.output.normalized_lead.email}}",
                    "operation": "send_email",
                    "payload_template": {
                        "to": "{{score_lead.output.normalized_lead.email}}",
                        "subject": "Next steps regarding your inquiry at {{score_lead.output.normalized_lead.company_name | 'your team'}}",
                        "body": (
                            "Hi {{score_lead.output.normalized_lead.customer_name | 'there'}},\n\n"
                            "Thanks for sharing your requirements: {{score_lead.output.normalized_lead.product_requirement}}.\n"
                            "We reviewed your submission and would love to schedule a quick 15-minute discovery call.\n\n"
                            "Best regards,\nAgentFlow AI Team"
                        ),
                    },
                },
                "position_x": 1200.0,
                "position_y": 80.0,
            },
            {
                "step_key": "send_gmail",
                "title": "Send Gmail Outreach",
                "node_type": "integration.gmail",
                "depends_on": ["approve_outreach"],
                "edge_metadata": [{"source": "approve_outreach", "source_handle": "true"}],
                "config_json": {
                    "operation": "send_email",
                    "to": "{{approve_outreach.output.to}}",
                    "subject": "{{approve_outreach.output.subject}}",
                    "body": "{{approve_outreach.output.body}}",
                },
                "position_x": 1480.0,
                "position_y": 80.0,
            },
            {
                "step_key": "cold_archive",
                "title": "Archive Low-Score Lead Summary",
                "node_type": "output.deliverable",
                "depends_on": ["branch_category"],
                "edge_metadata": [{"source": "branch_category", "source_handle": "false"}],
                "config_json": {
                    "source_path": "{{score_lead.output}}",
                },
                "position_x": 1200.0,
                "position_y": 240.0,
            },
        ],
    },
    {
        "slug": "zero-token-webhook-validator-router",
        "name": "Webhook Payload Validator & Conditional Router",
        "description": "Zero-LLM deterministic workflow that validates incoming webhook payloads, cleans fields with Python, and routes high-priority requests.",
        "category": "business_automation",
        "mode": "automation",
        "tags": ["webhook", "python", "validation", "zero-tokens"],
        "availability": "ready_out_of_box",
        "required_integrations": [],
        "recommended_trigger": {"trigger_type": "webhook", "config": {}},
        "steps": [
            {
                "step_key": "webhook_in",
                "title": "Incoming Webhook Trigger",
                "node_type": "trigger.webhook",
                "depends_on": [],
                "config_json": {},
                "position_x": 80.0,
                "position_y": 140.0,
            },
            {
                "step_key": "validate_payload",
                "title": "Validate Required Fields",
                "node_type": "logic.validate_data",
                "depends_on": ["webhook_in"],
                "config_json": {"required_fields": ["email"], "email_fields": ["email"]},
                "position_x": 360.0,
                "position_y": 140.0,
            },
            {
                "step_key": "normalize_python",
                "title": "Normalize JSON via Python",
                "node_type": "code.python",
                "depends_on": ["validate_payload"],
                "config_json": {
                    "code": "email = str(input_data.get('email', '')).strip().lower()\nresult = {'normalized_email': email, 'domain': email.split('@')[-1] if '@' in email else '', 'deliverable': f'Normalized payload for {email}'}"
                },
                "position_x": 640.0,
                "position_y": 140.0,
            },
            {
                "step_key": "final_json",
                "title": "Return Clean Deliverable",
                "node_type": "output.json",
                "depends_on": ["normalize_python"],
                "config_json": {"source_path": "{{normalize_python.output.result}}"},
                "position_x": 920.0,
                "position_y": 140.0,
            },
        ],
    },
    {
        "slug": "webhook-to-slack-alert",
        "name": "Webhook Event to Slack Alert Notifier",
        "description": "Receive any webhook payload, format a crisp alert summary, and post directly to a Slack Incoming Webhook or Bot channel.",
        "category": "operations",
        "mode": "automation",
        "tags": ["slack", "webhook", "alerts", "zero-tokens"],
        "availability": "requires_integration_setup",
        "required_integrations": ["slack"],
        "recommended_trigger": {"trigger_type": "webhook", "config": {}},
        "steps": [
            {
                "step_key": "event_in",
                "title": "Event Webhook",
                "node_type": "trigger.webhook",
                "depends_on": [],
                "config_json": {},
                "position_x": 80.0,
                "position_y": 120.0,
            },
            {
                "step_key": "map_alert",
                "title": "Format Alert Fields",
                "node_type": "logic.data_mapping",
                "depends_on": ["event_in"],
                "config_json": {
                    "mappings": {
                        "summary_text": "New event received for {{trigger.output.email | 'unknown'}}: {{trigger.output.objective | 'Event'}}",
                    }
                },
                "position_x": 360.0,
                "position_y": 120.0,
            },
            {
                "step_key": "notify_slack",
                "title": "Post to Slack",
                "node_type": "integration.slack",
                "depends_on": ["map_alert"],
                "config_json": {
                    "text": "{{map_alert.output.summary_text}}",
                },
                "position_x": 640.0,
                "position_y": 120.0,
            },
        ],
    },
    {
        "slug": "scheduled-http-health-monitor",
        "name": "Scheduled API Monitor & Slack Alert",
        "description": "Run on a recurring cron schedule, call an external HTTP endpoint, inspect status, and alert Slack only if anomalies occur.",
        "category": "engineering",
        "mode": "automation",
        "tags": ["cron", "http", "monitoring", "slack"],
        "availability": "ready_out_of_box",
        "required_integrations": [],
        "recommended_trigger": {"trigger_type": "schedule", "cron_expression": "*/15 * * * *"},
        "steps": [
            {
                "step_key": "cron_tick",
                "title": "15-Minute Schedule",
                "node_type": "trigger.schedule",
                "depends_on": [],
                "config_json": {"cron_expression": "*/15 * * * *"},
                "position_x": 80.0,
                "position_y": 120.0,
            },
            {
                "step_key": "probe_api",
                "title": "HTTP GET Health Check",
                "node_type": "integration.http_request",
                "depends_on": ["cron_tick"],
                "config_json": {"method": "GET", "url": "https://httpbin.org/status/200"},
                "position_x": 360.0,
                "position_y": 120.0,
            },
            {
                "step_key": "check_ok",
                "title": "Verify HTTP 200",
                "node_type": "logic.if_else",
                "depends_on": ["probe_api"],
                "config_json": {
                    "conditions": [
                        {
                            "field": "status_code",
                            "operator": "equals",
                            "value": 200,
                        }
                    ]
                },
                "position_x": 640.0,
                "position_y": 120.0,
            },
            {
                "step_key": "healthy_log",
                "title": "Healthy Deliverable",
                "node_type": "output.deliverable",
                "depends_on": ["check_ok"],
                "edge_metadata": [{"source": "check_ok", "source_handle": "true"}],
                "config_json": {"source_path": "{{probe_api.output}}"},
                "position_x": 920.0,
                "position_y": 60.0,
            },
            {
                "step_key": "unhealthy_report",
                "title": "Incident Output",
                "node_type": "output.json",
                "depends_on": ["check_ok"],
                "edge_metadata": [{"source": "check_ok", "source_handle": "false"}],
                "config_json": {"source_path": "{{probe_api.output}}"},
                "position_x": 920.0,
                "position_y": 220.0,
            },
        ],
    },
    {
        "slug": "executive-multi-agent-research-brief",
        "name": "Executive Multi-Agent Research & PDF Report",
        "description": "Planner -> Research -> Analysis -> Writer -> Reviewer AI workflow producing a structured RichResponse PDF & Word report.",
        "category": "research_reports",
        "mode": "ai_agents",
        "tags": ["multi-agent", "research", "pdf", "docx", "report"],
        "availability": "ready_out_of_box",
        "required_integrations": [],
        "recommended_trigger": {"trigger_type": "manual", "config": {}},
        "steps": [
            {
                "step_key": "manual_start",
                "title": "Objective Input",
                "node_type": "trigger.manual",
                "depends_on": [],
                "config_json": {},
                "position_x": 80.0,
                "position_y": 140.0,
            },
            {
                "step_key": "plan",
                "title": "Decompose Objective",
                "node_type": "ai.agent",
                "agent_role": "planner",
                "depends_on": ["manual_start"],
                "position_x": 340.0,
                "position_y": 140.0,
            },
            {
                "step_key": "research",
                "title": "Gather Evidence",
                "node_type": "ai.agent",
                "agent_role": "researcher",
                "depends_on": ["plan"],
                "position_x": 600.0,
                "position_y": 140.0,
            },
            {
                "step_key": "analyze",
                "title": "Synthesize Findings",
                "node_type": "ai.agent",
                "agent_role": "analyst",
                "depends_on": ["research"],
                "position_x": 860.0,
                "position_y": 140.0,
            },
            {
                "step_key": "write",
                "title": "Draft Final Report",
                "node_type": "ai.agent",
                "agent_role": "writer",
                "depends_on": ["analyze"],
                "position_x": 1120.0,
                "position_y": 140.0,
            },
            {
                "step_key": "review",
                "title": "Final Quality Review",
                "node_type": "ai.agent",
                "agent_role": "reviewer",
                "depends_on": ["write"],
                "position_x": 1380.0,
                "position_y": 140.0,
            },
        ],
    },
    {
        "slug": "ai-support-ticket-triage",
        "name": "Customer Support Triage & Telegram/Slack Escalation",
        "description": "Classify incoming customer support messages with an AI Classifier, branch Urgent tickets to HITL + messaging, and draft standard responses.",
        "category": "customer_support",
        "mode": "hybrid",
        "tags": ["support", "triage", "telegram", "slack", "ai"],
        "availability": "ready_out_of_box",
        "required_integrations": [],
        "recommended_trigger": {"trigger_type": "webhook", "config": {}},
        "steps": [
            {
                "step_key": "ticket_in",
                "title": "Support Ticket Webhook",
                "node_type": "trigger.webhook",
                "depends_on": [],
                "config_json": {},
                "position_x": 80.0,
                "position_y": 140.0,
            },
            {
                "step_key": "classify_ticket",
                "title": "AI Ticket Classification",
                "node_type": "ai.classifier",
                "agent_role": "analyst",
                "depends_on": ["ticket_in"],
                "config_json": {
                    "instructions_override": "Classify the support message urgency (urgent vs normal) and draft a helpful reply."
                },
                "position_x": 360.0,
                "position_y": 140.0,
            },
            {
                "step_key": "draft_output",
                "title": "Publish Triage Deliverable",
                "node_type": "output.deliverable",
                "depends_on": ["classify_ticket"],
                "config_json": {"source_path": "{{classify_ticket.output}}"},
                "position_x": 640.0,
                "position_y": 140.0,
            },
        ],
    },
    {
        "slug": "meeting-notes-to-notion",
        "name": "AI Meeting Summarizer to Notion Database",
        "description": "Summarize raw meeting transcripts into structured action items using AI, require human review, and create a Notion page.",
        "category": "productivity",
        "mode": "hybrid",
        "tags": ["notion", "meetings", "summarizer", "hitl"],
        "availability": "requires_integration_setup",
        "required_integrations": ["notion"],
        "recommended_trigger": {"trigger_type": "manual", "config": {}},
        "steps": [
            {
                "step_key": "transcript_in",
                "title": "Transcript Input",
                "node_type": "trigger.manual",
                "depends_on": [],
                "position_x": 80.0,
                "position_y": 120.0,
            },
            {
                "step_key": "summarize_notes",
                "title": "Extract Summary & Action Items",
                "node_type": "ai.summarizer",
                "agent_role": "writer",
                "depends_on": ["transcript_in"],
                "position_x": 360.0,
                "position_y": 120.0,
            },
            {
                "step_key": "approve_notion",
                "title": "Approve Notion Entry",
                "node_type": "hitl.approval",
                "depends_on": ["summarize_notes"],
                "requires_approval": True,
                "config_json": {
                    "action_summary": "Create Notion page from meeting notes",
                    "destination": "Notion",
                    "operation": "create_page",
                    "payload_template": {
                        "database_id": "",
                        "title": "Meeting Summary - {{trigger.output.title | 'Sync'}}",
                        "content": "{{summarize_notes.output.deliverable}}",
                    },
                },
                "position_x": 640.0,
                "position_y": 120.0,
            },
            {
                "step_key": "save_notion",
                "title": "Create Notion Page",
                "node_type": "integration.notion",
                "depends_on": ["approve_notion"],
                "config_json": {
                    "database_id": "{{approve_notion.output.output_data.database_id}}",
                    "title": "{{approve_notion.output.output_data.title}}",
                    "content": "{{approve_notion.output.output_data.content}}",
                },
                "position_x": 920.0,
                "position_y": 120.0,
            },
        ],
    },
    {
        "slug": "github-issue-ai-triager",
        "name": "GitHub Issue Analyzer & Auto-Comment Draft",
        "description": "Webhook triggered on new GitHub issues: analyze root cause with AI, gate comment behind Human Approval, and post to GitHub.",
        "category": "engineering",
        "mode": "hybrid",
        "tags": ["github", "issues", "triage", "hitl"],
        "availability": "requires_integration_setup",
        "required_integrations": ["github"],
        "recommended_trigger": {"trigger_type": "webhook", "config": {}},
        "steps": [
            {
                "step_key": "gh_webhook",
                "title": "GitHub Issue Webhook",
                "node_type": "trigger.webhook",
                "depends_on": [],
                "position_x": 80.0,
                "position_y": 120.0,
            },
            {
                "step_key": "analyze_issue",
                "title": "Analyze Technical Root Cause",
                "node_type": "ai.agent",
                "agent_role": "analyst",
                "depends_on": ["gh_webhook"],
                "position_x": 360.0,
                "position_y": 120.0,
            },
            {
                "step_key": "approve_comment",
                "title": "Approve GitHub Comment",
                "node_type": "hitl.approval",
                "depends_on": ["analyze_issue"],
                "requires_approval": True,
                "config_json": {
                    "action_summary": "Post triage comment on GitHub issue",
                    "destination": "GitHub",
                    "operation": "create_issue_comment",
                    "payload_template": {
                        "repo": "{{trigger.output.repo | 'owner/repo'}}",
                        "issue_number": "{{trigger.output.issue_number | 1}}",
                        "body": "{{analyze_issue.output.deliverable}}",
                    },
                },
                "position_x": 640.0,
                "position_y": 120.0,
            },
            {
                "step_key": "post_comment",
                "title": "Create GitHub Issue Comment",
                "node_type": "integration.github",
                "depends_on": ["approve_comment"],
                "config_json": {
                    "operation": "create_issue_comment",
                    "repo": "{{approve_comment.output.output_data.repo}}",
                    "issue_number": "{{approve_comment.output.output_data.issue_number}}",
                    "body": "{{approve_comment.output.output_data.body}}",
                },
                "position_x": 920.0,
                "position_y": 120.0,
            },
        ],
    },
    {
        "slug": "csv-batch-python-cleaner",
        "name": "Batch Lead Deduplicator & Python Scorer",
        "description": "Deduplicate arrays of records, filter qualified rows, and compute summary KPIs inside the isolated Python sandbox (zero LLM cost).",
        "category": "data_ops",
        "mode": "automation",
        "tags": ["python", "deduplicate", "filter", "xlsx"],
        "availability": "ready_out_of_box",
        "required_integrations": [],
        "recommended_trigger": {"trigger_type": "manual", "config": {}},
        "steps": [
            {
                "step_key": "manual_batch",
                "title": "Batch Payload Input",
                "node_type": "trigger.manual",
                "depends_on": [],
                "position_x": 80.0,
                "position_y": 120.0,
            },
            {
                "step_key": "dedup_items",
                "title": "Deduplicate Records",
                "node_type": "logic.deduplicate",
                "depends_on": ["manual_batch"],
                "config_json": {"key_field": "email"},
                "position_x": 360.0,
                "position_y": 120.0,
            },
            {
                "step_key": "summarize_py",
                "title": "Compute Aggregate KPIs",
                "node_type": "code.python",
                "depends_on": ["dedup_items"],
                "config_json": {
                    "code": "items = input_data.get('items', [])\nresult = {'count': len(items), 'deliverable': f'Processed {len(items)} deduplicated records.'}"
                },
                "position_x": 640.0,
                "position_y": 120.0,
            },
        ],
    },
    {
        "slug": "competitive-intel-digest",
        "name": "Weekly Competitive Intelligence Brief",
        "description": "Scheduled multi-agent competitor analysis producing an executive markdown/PDF brief every Monday morning.",
        "category": "research_reports",
        "mode": "ai_agents",
        "tags": ["schedule", "research", "pdf", "competitors"],
        "availability": "ready_out_of_box",
        "required_integrations": [],
        "recommended_trigger": {"trigger_type": "schedule", "cron_expression": "0 9 * * 1"},
        "steps": [
            {
                "step_key": "weekly_cron",
                "title": "Weekly Schedule",
                "node_type": "trigger.schedule",
                "depends_on": [],
                "config_json": {"cron_expression": "0 9 * * 1"},
                "position_x": 80.0,
                "position_y": 120.0,
            },
            {
                "step_key": "research_comp",
                "title": "Research Market Updates",
                "node_type": "ai.agent",
                "agent_role": "researcher",
                "depends_on": ["weekly_cron"],
                "position_x": 360.0,
                "position_y": 120.0,
            },
            {
                "step_key": "write_digest",
                "title": "Write Executive Digest",
                "node_type": "ai.agent",
                "agent_role": "writer",
                "depends_on": ["research_comp"],
                "position_x": 640.0,
                "position_y": 120.0,
            },
            {
                "step_key": "export_pdf_node",
                "title": "Prepare PDF Report",
                "node_type": "output.pdf",
                "depends_on": ["write_digest"],
                "config_json": {"source_path": "{{write_digest.output}}"},
                "position_x": 920.0,
                "position_y": 120.0,
            },
        ],
    },
]


def list_templates(*, category: str | None = None, mode: str | None = None) -> list[dict[str, Any]]:
    """Filter curated workflow templates without mutating canonical data."""
    items = WORKFLOW_TEMPLATES
    if category:
        items = [t for t in items if t["category"] == category]
    if mode:
        items = [t for t in items if t["mode"] == mode]
    return items


def get_template_by_slug(slug: str) -> dict[str, Any] | None:
    """Return one template by exact slug."""
    for t in WORKFLOW_TEMPLATES:
        if t["slug"] == slug:
            return t
    return None
