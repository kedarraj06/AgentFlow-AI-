# Environment Variables Reference — AgentFlow AI

Never commit real `.env` files or secrets to Git. Only `.env.example` templates are tracked.

---

## 1. Backend Environment Variables (`backend/.env` — PRIVATE)

All backend variables are **server-only** and must never be exposed to browser bundles.  
**Direct PostgreSQL `DATABASE_URL` is NOT required.** The backend connects exclusively via `supabase-py` using `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (or legacy `SUPABASE_SERVICE_ROLE_KEY`).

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
| `SUPABASE_URL` | Yes | Private | `https://<ref>.supabase.co` | Supabase project URL (app auto-normalizes if `/rest/v1/` is appended) |
| `SUPABASE_SECRET_KEY` | Yes* | **Secret** | `replace-with-supabase-secret-key` | Preferred modern server-side Supabase key (`sb_secret_...`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Optional* | **Secret** | `replace-with-service-role-key` | Legacy server-side key fallback if `SUPABASE_SECRET_KEY` is not set |
| `SUPABASE_JWT_AUDIENCE` | No | Private | `authenticated` | Expected JWT `aud` claim for Supabase Auth verification |
| `GEMINI_API_KEY` | Yes (runtime) | **Secret** | `replace-with-gemini-api-key` | Google Gemini API key (not needed for mocked unit tests) |
| `GEMINI_MODEL` | No | Private | `gemini-3.5-flash-lite` | Default Gemini model identifier (falls back to `gemini-3.5-flash-lite` if unavailable) |
| `OPENAI_API_KEY` | No | **Secret** | `sk-...` | Optional platform fallback key for OpenAI agents (users can also store BYOK in `/integrations`) |
| `ANTHROPIC_API_KEY` | No | **Secret** | `sk-ant-...` | Optional platform fallback key for Anthropic Claude agents |
| `CREDENTIAL_ENCRYPTION_KEY` | Yes (prod) | **Secret** | Fernet base64 key | Encrypts stored OAuth tokens, API keys, and webhook credentials in `integration_connections` |
| `GOOGLE_CLIENT_ID` | No | Private | `...apps.googleusercontent.com` | Optional Google OAuth 2.0 Web Client ID for Sheets, Forms, Gmail, Drive & Calendar |
| `GOOGLE_CLIENT_SECRET` | No | **Secret** | `GOCSPX-...` | Optional Google OAuth 2.0 Web Client Secret |
| `GOOGLE_OAUTH_REDIRECT_URI` | No | Private | `http://localhost:8000/api/v1/integrations/google/oauth/callback` | Google OAuth 2.0 callback URL registered in Google Cloud Console |
| `MAX_WORKFLOW_STEPS` | No | Private | `25` | Hard step limit per execution |
| `MAX_TOOL_CALLS` | No | Private | `40` | Hard tool invocation limit per execution |
| `DEFAULT_AGENT_TIMEOUT` | No | Private | `60` | Per-agent LLM/tool timeout in seconds |
| `MAX_AGENT_RETRIES` | No | Private | `2` | Max bounded retries per transient failure |
| `DEFAULT_WORKFLOW_TOKEN_BUDGET` | No | Private | `100000` | Default per-execution token ceiling |
| `ENABLE_EMBEDDED_WORKER` | No | Private | `false` | Runs the Supabase queue worker inside FastAPI lifespan (`true` for single-service web deploys without a separate worker service) |

> **Why `SECRET_KEY` is not needed:** User sessions and JWT signatures are issued and verified via **Supabase Auth** (`ES256` JWKS / Supabase Auth API), so no custom backend `SECRET_KEY` is required.

---

## 2. Frontend Environment Variables (`frontend/.env` or `frontend/.env.local` — PUBLIC)

Every `NEXT_PUBLIC_*` variable is embedded into client-side JavaScript. **Never place secrets here.**

| Variable | Required | Visibility | Example | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_APP_NAME` | Yes | Public | `AgentFlow AI` | Brand/title display |
| `NEXT_PUBLIC_API_BASE_URL` | Yes | Public | `http://localhost:8000/api/v1` | FastAPI `/api/v1` base URL |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Public | `https://<ref>.supabase.co` | Supabase client auth URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Public | `replace-with-anon-key` | Public Supabase publishable/anon key (safe for browser with RLS) |
