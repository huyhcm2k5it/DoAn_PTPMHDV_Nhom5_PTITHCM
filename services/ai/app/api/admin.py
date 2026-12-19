"""The Identity adapter is injected by the application. Never trust role headers."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Request, Security
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from httpx import HTTPError
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool

from app.schemas import Error, ErrorDetail, Meta, Models

router = APIRouter()
bearer = HTTPBearer(auto_error=False, scheme_name="bearerAuth")


@dataclass(frozen=True)
class VerifiedActor:
    actor_type: str
    capabilities: frozenset[str]


VerifyActor = Callable[[str], Awaitable[VerifiedActor | None]]


def denied(status: int, meta: Meta):
    code, message = {
        401: ("UNAUTHENTICATED", "Cần đăng nhập lại."),
        403: ("FORBIDDEN", "Không có quyền xem mô hình."),
        503: ("AI_NOT_READY", "Chưa thể xác minh quyền hoặc đọc phiên bản mô hình."),
    }[status]
    error = Error(error=ErrorDetail(code=code, message=message), meta=meta)
    headers = {"WWW-Authenticate": "Bearer"} if status == 401 else {}
    return JSONResponse(
        status_code=status, content=error.model_dump(mode="json"), headers=headers
    )


@router.get(
    "/admin/models",
    operation_id="getModels",
    response_model=Models,
    responses={status: {"model": Error} for status in (401, 403, 503)},
)
async def get_models(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Security(bearer)],
) -> Models | JSONResponse:
    meta = Meta(correlationId=str(uuid4()))
    if not credentials:
        return denied(401, meta)
    verify = request.app.state.verify_actor
    if verify is None:
        return denied(503, meta)
    try:
        actor = await verify(credentials.credentials)
        if actor is None:
            return denied(401, meta)
        if actor.actor_type != "STAFF" or "ADMIN" not in actor.capabilities:
            return denied(403, meta)
        registry = request.app.state.registry
        if registry is None:
            return denied(503, meta)
        items = await run_in_threadpool(registry.list_models)
        return Models(items=items, meta=meta)
    except (OSError, HTTPError, SQLAlchemyError, ValueError):
        return denied(503, meta)
