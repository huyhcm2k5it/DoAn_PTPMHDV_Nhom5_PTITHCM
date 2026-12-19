from fastapi import FastAPI

from .settings import Settings


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    app = FastAPI(
        title="HQH Care AI",
        version="1.2.0",
        openapi_url="/openapi.json" if settings.docs_enabled else None,
    )
    return app


app = create_app()
