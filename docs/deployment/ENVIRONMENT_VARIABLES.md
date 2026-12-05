# Environment Variables Reference — AgentFlow AI

Never commit real `.env` files or secrets to Git. Only `.env.example` templates are tracked.

---

## 1. Backend Environment Variables (`backend/.env` — PRIVATE)

All backend variables are **server-only** and must never be exposed to browser bundles.

| Variable | Required | Visibility | Default / Example | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `APP_NAME` | Yes | Private | `AgentFlow AI` | Service display name in logs/OpenAPI |
| `APP_ENV` | Yes | Private | `development` / `production` | Environment mode (`development`, `staging`, `production`) |
| `DEBUG` | No | Private | `false` | Enables verbose dev diagnostics (must be `false` in prod) |
| `API_HOST` | Yes | Private | `0.0.0.0` | Bind host |
| `API_PORT` | Yes | Private | `8000` | Local port (Render supplies `$PORT`) |
| `API_PREFIX` | Yes | Private | `/api/v1` | Base API router prefix |
| `LOG_LEVEL` | No | Private | `INFO` | Structured log threshold (`DEBUG`, `INFO`, `WARNING`, `ERROR`) |
| `FRONTEND_URL` | Yes | Private | `http://localhost:3000` | Canonical frontend URL for redirects/links |
| `CORS_ORIGINS` | Yes | Private | `http://localhost:3000` | Comma-separated allowed CORS origins |
| `DATABASE_URL` | Yes | **Secret** | `postgresql+asyncpg://...` | Supabase PostgreSQL async connection string |
| `SUPABASE_URL` | Yes | Private | `https://<ref>.supabase.co` | Supabase project URL for JWT/JWKS verification |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | **Secret** | `replace-with-key` | Server-only Supabase admin/service key (never in frontend) |
| `SUPABASE_JWT_AUDIENCE` | No | Private | `authenticated` | Expected JWT `aud` claim |
| `GEMINI_API_KEY` | Yes (runtime) | **Secret** | `replace-with-key` | Google Gemini API key (not needed for mocked unit tests) |
| `GEMINI_MODEL` | No | Private | `gemini-2.5-flash` | Default Gemini model identifier |
| `MAX_WORKFLOW_STEPS` | No | Private | `25` | Hard step limit per execution |
| `MAX_TOOL_CALLS` | No | Private | `40` | Hard tool invocation limit per execution |
| `DEFAULT_AGENT_TIMEOUT` | No | Private | `60` | Per-agent LLM/tool timeout in seconds |
| `MAX_AGENT_RETRIES` | No | Private | `2` | Max bounded retries per transient failure |
| `DEFAULT_WORKFLOW_TOKEN_BUDGET` | No | Private | `100000` | Default per-execution token ceiling |

---

## 2. Frontend Environment Variables (`frontend/.env.local` — PUBLIC)

Every `NEXT_PUBLIC_*` variable is embedded into client-side JavaScript. **Never place secrets here.**

| Variable | Required | Visibility | Example | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_APP_NAME` | Yes | Public | `AgentFlow AI` | Brand/title display |
| `NEXT_PUBLIC_API_BASE_URL` | Yes | Public | `http://localhost:8000/api/v1` | FastAPI `/api/v1` base URL |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Public | `https://<ref>.supabase.co` | Supabase client auth URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Public | `replace-with-anon-key` | Public Supabase publishable/anon key (safe for browser with RLS) |

---

## 3. Environment Separation Rules

- Use distinct Supabase projects, database credentials, and API keys for **development** vs. **production**.
- Validate all required variables at FastAPI startup with Pydantic `BaseSettings` so missing production config fails fast.
- Do not require optional service keys (e.g., Phase 4 web search provider or future OpenTelemetry keys) to boot unrelated services or run mocked tests.
