from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from fastapi.security import HTTPBearer
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool

from app.db.sessions import ChatError, Sessions
from app.dialogue.manager import Processor, run_turn
from app.schemas import CreateSession, Error, ErrorDetail, Meta, Reply, Session, Turn


@dataclass(frozen=True)
class ChatService:
    db: Sessions
    verify_patient: Callable[[str], Awaitable[UUID]]
    process: Processor


def error(status, code, meta):
    messages = {
        400: "Yêu cầu sai cú pháp.",
        429: "Bạn gửi quá nhiều yêu cầu. Vui lòng thử lại sau.",
        401: "Vui lòng đăng nhập.",
        403: "Tài khoản không có quyền.",
        404: "Không tìm thấy phiên.",
        409: "Dữ liệu đã thay đổi. Vui lòng kiểm tra lại.",
        422: "Yêu cầu không hợp lệ.",
        503: "Trợ lý tạm gián đoạn. Bạn có thể tìm lịch thủ công.",
    }
    body = Error(error=ErrorDetail(code=code, message=messages[status]), meta=meta)
    return JSONResponse(body.model_dump(mode="json"), status_code=status)


class ChatRoute(APIRoute):
    def get_route_handler(self):
        handle = super().get_route_handler()

        async def wrapped(request: Request):
            meta = Meta(correlationId=str(uuid4()))
            request.state.meta = meta
            try:
                return await handle(request)
            except RequestValidationError as exc:
                if any(issue["type"] == "json_invalid" for issue in exc.errors()):
                    return error(400, "INVALID_JSON", meta)
                return error(422, "INVALID_REQUEST", meta)
            except ChatError as exc:
                return error(exc.status, exc.code, meta)
            except (SQLAlchemyError, httpx.HTTPError, ConnectionError, TimeoutError):
                return error(503, "AI_NOT_READY", meta)

        return wrapped


async def authorize(request: Request):
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.casefold() != "bearer" or not token.strip():
        raise ChatError(401, "UNAUTHORIZED")
    service = request.app.state.chat
    if service is None:
        raise ChatError(503, "AI_NOT_READY")
    user = await service.verify_patient(token)
    if not isinstance(user, UUID):
        raise ChatError(403, "FORBIDDEN")
    return service, user


router = APIRouter(
    prefix="/chat/sessions",
    route_class=ChatRoute,
    dependencies=[
        Depends(
            HTTPBearer(scheme_name="bearerAuth", bearerFormat="JWT", auto_error=False)
        )
    ],
    responses={i: {"model": Error} for i in (400, 401, 403, 422, 429, 503)},
)


@router.post("", status_code=201, operation_id="createChatSession")
async def create_session(body: CreateSession, request: Request) -> Session:
    service, user = await authorize(request)
    return await run_in_threadpool(service.db.create, user, request.state.meta)


@router.post(
    "/{id}/messages",
    operation_id="sendTurn",
    responses={404: {"model": Error}, 409: {"model": Error}},
)
async def send_message(id: UUID, body: Turn, request: Request) -> Reply:
    service, user = await authorize(request)
    return await run_turn(
        service.db, service.process, user, id, body, request.state.meta
    )


def install(app: FastAPI, service: ChatService | None):
    app.state.chat = service
    app.include_router(router)
