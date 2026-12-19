import asyncio
from uuid import uuid4

from httpx import ASGITransport, AsyncClient

from app.api.chat import ChatService
from app.db.sessions import ChatError, Decision, Sessions
from app.main import create_app
from app.schemas import Action, Error, Reply


def test_auth_and_replay(chat_db):
    asyncio.run(exercise(chat_db))


def client_for(app):
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://ai.test")


async def exercise(chat_db):
    user = uuid4()

    async def verify(token):
        if token == "staff":
            raise ChatError(403, "FORBIDDEN")
        if token == "timeout":
            raise TimeoutError("private")
        return user if token == "patient" else uuid4()

    calls = []

    async def process(state, sid, turn, meta):
        calls.append(turn)
        return Decision(
            Reply(
                session_id=sid,
                message_id=uuid4(),
                context_version=1,
                intent=None,
                action=Action.RESPOND,
                message="ok",
                slots=state.slots,
                cards=[],
                model_version="test",
                meta=meta,
            )
        )

    path = "/chat/sessions"
    auth = {"Authorization": "Bearer patient"}
    body = {"locale": "vi-VN"}
    async with client_for(create_app()) as client:
        assert (await client.post(path, json=body, headers=auth)).status_code == 503
        malformed = await client.post(
            path, content=b"{", headers={**auth, "content-type": "application/json"}
        )
        assert malformed.status_code == 400
        assert Error.model_validate(malformed.json()).error.code == "INVALID_JSON"
    async with client_for(
        create_app(chat_service=ChatService(Sessions(chat_db), verify, process))
    ) as client:
        for headers, status in [
            ({"X-User-Id": str(user)}, 401),
            ({"Authorization": "Bearer staff"}, 403),
            ({"Authorization": "Bearer timeout"}, 503),
        ]:
            result = await client.post(path, json=body, headers=headers)
            assert result.status_code == status
            Error.model_validate(result.json())
        result = await client.post(path, json=body, headers=auth)
        assert result.status_code == 201
        url = path + "/" + result.json()["session_id"] + "/messages"
        assert (await client.post(url, json=body, headers=auth)).status_code == 422
        turn = {
            **body,
            "text": "tìm lịch",
            "context_version": 0,
            "request_id": str(uuid4()),
        }
        first = await client.post(url, json=turn, headers=auth)
        assert first.status_code == 200
        assert (await client.post(url, json=turn, headers=auth)).json() == first.json()
        assert (
            await client.post(url, json=turn, headers={"Authorization": "Bearer other"})
        ).status_code == 404
        assert (
            await client.post(url, json={**turn, "text": "khác"}, headers=auth)
        ).status_code == 409
        assert len(calls) == 1


def test_chat_openapi_matches_operations():
    paths = create_app().openapi()["paths"]
    for path, name in [
        ("/chat/sessions", "createChatSession"),
        ("/chat/sessions/{id}/messages", "sendTurn"),
    ]:
        op = paths[path]["post"]
        assert op["operationId"] == name
        assert op["security"] == [{"bearerAuth": []}]
        assert {"400", "401", "403", "422", "429", "503"} <= op["responses"].keys()
