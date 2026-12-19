from uuid import uuid4

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from ..schemas import Error, ErrorDetail, Health, Meta

router = APIRouter()


@router.get(
    "/ai/health",
    operation_id="healthAI",
    response_model=Health,
    responses={503: {"model": Error, "description": "AI dependencies not ready"}},
)
def health(request: Request) -> Health | JSONResponse:
    """Internal readiness. No model or database is loaded at import time."""
    probe = request.app.state.readiness
    try:
        if probe is not None and probe() is True:
            return Health(status="READY")
    except (ConnectionError, TimeoutError):
        # An unavailable dependency cannot make this process ready.
        pass

    error = Error(
        error=ErrorDetail(
            code="AI_NOT_READY",
            message="Trợ lý chưa sẵn sàng. Vui lòng dùng bộ lọc tìm lịch.",
        ),
        meta=Meta(correlationId=str(uuid4())),
    )
    return JSONResponse(status_code=503, content=error.model_dump(mode="json"))
