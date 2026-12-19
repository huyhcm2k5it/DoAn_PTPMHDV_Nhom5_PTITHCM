from collections.abc import Callable

from fastapi import FastAPI

from .api import chat, system
from .settings import Settings


def create_app(
    settings: Settings | None = None,
    *,
    chat_service: chat.ChatService | None = None,
    readiness: Callable[[], bool] | None = None,
) -> FastAPI:
    settings = settings or Settings()
    app = FastAPI(
        title="HQH Care AI",
        version="1.2.0",
        openapi_url="/openapi.json" if settings.docs_enabled else None,
    )
    app.state.readiness = readiness
    app.include_router(system.router)
    chat.install(app, chat_service)
    return app


app = create_app()
