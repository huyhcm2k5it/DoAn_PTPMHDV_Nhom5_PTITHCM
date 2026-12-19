import logging
from collections.abc import Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool

from .api import admin, chat, system
from .ml.registry import Dependencies, Registry
from .ml.release import from_environment
from .settings import Settings


def create_app(
    settings: Settings | None = None,
    *,
    chat_service: chat.ChatService | None = None,
    readiness: Callable[[], bool] | None = None,
    verify_actor: admin.VerifyActor | None = None,
    registry: Registry | None = None,
) -> FastAPI:
    settings = settings or Settings()
    configured = bool(settings.rules_version and settings.faq_version)

    @asynccontextmanager
    async def lifespan(service: FastAPI):
        owned = None
        if configured:
            try:
                if registry is None:
                    owned = from_environment()
                    service.state.registry = owned
                deps = Dependencies(
                    settings.rules_version,
                    settings.faq_version,
                    settings.encoder_version or None,
                )
                service.state.intent_model = await run_in_threadpool(
                    service.state.registry.load, deps
                )
            except (
                OSError,
                ValueError,
                LookupError,
                ImportError,
                SQLAlchemyError,
            ) as exc:
                logging.getLogger(__name__).warning(
                    "Intent model unavailable (%s)", type(exc).__name__
                )
        try:
            yield
        finally:
            service.state.intent_model = None
            if owned is not None:
                owned.engine.dispose()
                service.state.registry = None

    app = FastAPI(
        lifespan=lifespan,
        title="HQH Care AI",
        version="1.2.0",
        openapi_url="/openapi.json" if settings.docs_enabled else None,
    )
    app.state.intent_model = None
    app.state.readiness = lambda: (
        (not configured or app.state.intent_model is not None)
        and readiness is not None
        and readiness() is True
    )
    app.state.verify_actor = verify_actor
    app.state.registry = registry
    app.include_router(system.router)
    app.include_router(admin.router)
    chat.install(app, chat_service)
    return app


app = create_app()
