from uuid import uuid4

from fastapi.testclient import TestClient

from app.api.chat import ChatService
from app.db.sessions import ChatError, Decision, Sessions
from app.main import create_app
from app.schemas import Action, Error, Reply


def test_auth_and_replay(chat_db):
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
    assert (
        TestClient(create_app()).post(path, json=body, headers=auth).status_code == 503
    )
    with TestClient(
        create_app(chat_service=ChatService(Sessions(chat_db), verify, process))
    ) as client:
        for headers, status in [
            ({"X-User-Id": str(user)}, 401),
            ({"Authorization": "Bearer staff"}, 403),
            ({"Authorization": "Bearer timeout"}, 503),
        ]:
            result = client.post(path, json=body, headers=headers)
            assert result.status_code == status
            Error.model_validate(result.json())
        result = client.post(path, json=body, headers=auth)
        assert result.status_code == 201
        url = path + "/" + result.json()["session_id"] + "/messages"
        assert client.post(url, json=body, headers=auth).status_code == 422
        turn = {
            **body,
            "text": "tìm lịch",
            "context_version": 0,
            "request_id": str(uuid4()),
        }
        first = client.post(url, json=turn, headers=auth)
        assert first.status_code == 200
        assert client.post(url, json=turn, headers=auth).json() == first.json()
        assert (
            client.post(
                url, json=turn, headers={"Authorization": "Bearer other"}
            ).status_code
            == 404
        )
        assert (
            client.post(url, json={**turn, "text": "khác"}, headers=auth).status_code
            == 409
        )
        assert len(calls) == 1
