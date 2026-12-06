"""FastAPI application entrypoint for AgentFlow AI (Supabase-only persistence)."""

from __future__ import annotations

import asyncio
import contextlib
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.routers import (
    agents,
    analytics,
    approvals,
    artifacts,
    executions,
    health,
    integrations,
    leads,
    me,
    templates,
    tools,
    triggers,
    workflows,
)
from app.core.config import get_settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging, get_logger
from app.core.supabase_client import check_supabase_readiness, reset_supabase_client
from app.middleware.request_context import RequestContextMiddleware
from app.worker import run_worker_until

logger = get_logger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    configure_logging(settings.log_level)
    readiness = await check_supabase_readiness(settings)
    logger.info(
        "Starting AgentFlow AI API",
        extra={
            "extra_fields": {
                "env": settings.app_env,
                "supabase": readiness.get("supabase"),
                "schema": readiness.get("schema", "unknown"),
                "missing_vars": readiness.get("missing_vars", []),
                "embedded_worker": settings.enable_embedded_worker,
            }
        },
    )
    worker_stop = asyncio.Event()
    worker_task: asyncio.Task[None] | None = None
    if settings.enable_embedded_worker:
        worker_task = asyncio.create_task(run_worker_until(worker_stop, install_signals=False))
    yield
    if worker_task is not None:
        worker_stop.set()
        with contextlib.suppress(asyncio.CancelledError):
            await worker_task
    reset_supabase_client()
    logger.info("AgentFlow AI API shut down cleanly")


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        openapi_url=f"{settings.api_prefix}/openapi.json",
        docs_url=f"{settings.api_prefix}/docs" if settings.app_env != "production" else None,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID", "Idempotency-Key"],
        expose_headers=["Content-Disposition", "X-Request-ID"],
    )
    app.add_middleware(RequestContextMiddleware)
    register_exception_handlers(app)

    v1 = APIRouter(prefix=settings.api_prefix)
    v1.include_router(health.router)
    v1.include_router(me.router)
    v1.include_router(agents.router)
    v1.include_router(tools.router)
    v1.include_router(workflows.router)
    v1.include_router(executions.router)
    v1.include_router(approvals.router)
    v1.include_router(analytics.router)
    v1.include_router(integrations.router)
    v1.include_router(triggers.router)
    v1.include_router(leads.router)
    v1.include_router(templates.router)
    v1.include_router(artifacts.router)
    app.include_router(v1)

    return app


app = create_app()
