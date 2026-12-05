---
trigger: model_decision
description: "Apply when configuring Docker, GitHub Actions CI, Vercel, Render, Supabase environments, or .env templates."
---

# Deployment & Environment Rules

Reference: `docs/deployment/DEPLOYMENT_GUIDE.md`, `docs/deployment/ENVIRONMENT_VARIABLES.md`, `docs/deployment/PRODUCTION_CHECKLIST.md`.

1. Target Vercel (`frontend/`), Render Web + Background Worker (`backend/`), and Supabase PostgreSQL.
2. Never rely on ephemeral local filesystem storage or in-process `BackgroundTasks` for durable workflow execution.
3. Keep `NEXT_PUBLIC_*` strictly limited to safe public variables; never hardcode `localhost` URLs in production builds.
4. Keep `.env` files gitignored and `.env.example` templates updated whenever environment variables change.
5. Never deploy to production or modify live production resources without explicit user confirmation.
