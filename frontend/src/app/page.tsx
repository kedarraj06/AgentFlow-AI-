import Link from "next/link";
import { ArrowRight, Bot, CheckCircle2, GitBranch, ShieldCheck, Activity } from "lucide-react";

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-background/95">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-sm bg-primary font-mono text-sm font-bold text-primary-foreground">
              AF
            </div>
            <span className="text-base font-semibold tracking-tight">AgentFlow AI</span>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="rounded-sm px-3 py-1.5 text-sm font-medium text-secondary hover:text-foreground"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
            >
              Get Started
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
        <div className="max-w-3xl space-y-6">
          <div className="inline-flex items-center gap-2 rounded-sm border border-border bg-surface px-3 py-1 font-mono text-xs text-secondary">
            <span>LangGraph</span>
            <span className="text-muted">/</span>
            <span>Gemini API</span>
            <span className="text-muted">/</span>
            <span>Supabase PostgreSQL</span>
          </div>

          <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-5xl">
            Orchestrate specialized AI agents with full execution transparency.
          </h1>

          <p className="text-base leading-relaxed text-secondary sm:text-lg">
            AgentFlow AI turns complex objectives into validated multi-agent workflows. Configure
            specialized Planner, Researcher, Analyst, Writer, and Reviewer agents, enforce tool
            permissions, pause for human approvals, and track token costs in real time.
          </p>

          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-sm bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
            >
              Open Workspace
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-sm border border-border bg-surface px-5 py-2.5 text-sm font-medium text-foreground hover:bg-hover"
            >
              Sign In
            </Link>
          </div>
        </div>

        <section className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              Icon: GitBranch,
              title: "Visual & AI-Planned DAGs",
              body: "Compose multi-step pipelines manually or via AI-assisted planning with deterministic cycle validation.",
            },
            {
              Icon: Bot,
              title: "Configurable Agents",
              body: "Tune system instructions, Gemini models, temperature, retry policies, and strict tool allowlists per agent.",
            },
            {
              Icon: ShieldCheck,
              title: "Human-in-the-Loop Gates",
              body: "Pause execution cleanly before sensitive external operations and resume only after owner approval.",
            },
            {
              Icon: Activity,
              title: "Live Telemetry & Costs",
              body: "Stream real-time execution logs via SSE, inspect per-agent outputs, and monitor estimated token spend.",
            },
          ].map(({ Icon, title, body }) => (
            <div key={title} className="rounded-md border border-border bg-surface p-5">
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-sm bg-primary/15 text-primary">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="text-base font-semibold text-foreground">{title}</h2>
              <p className="mt-1.5 text-sm text-secondary">{body}</p>
            </div>
          ))}
        </section>

        <section className="mt-12 rounded-md border border-border bg-surface p-6">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-secondary">
            Built for Production Reliability
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {[
              "PostgreSQL durable job queue & RLS isolation",
              "SSRF-guarded tool execution & schema validation",
              "Replayable SSE logs & idempotent execution keys",
            ].map((item) => (
              <div key={item} className="flex items-center gap-2 text-sm text-foreground">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
