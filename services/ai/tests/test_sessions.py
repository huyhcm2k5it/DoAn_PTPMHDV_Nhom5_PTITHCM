from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest

from app.db.sessions import ChatError, Decision, Sessions, Snapshot
from app.schemas import Action, Meta, Reply, Slots, Turn


def test_replay_concurrency_and_owner(chat_db):
    db = Sessions(chat_db)
    meta = Meta(correlationId="retry")
    user = uuid4()
    sid = db.create(user, meta).session_id
    turn = Turn(text="Mắt", locale="vi-VN", request_id=uuid4(), context_version=0)
    assert db.read(user, sid, turn) == Snapshot(Slots())

    def save(t):
        r = Reply(
            session_id=sid,
            message_id=uuid4(),
            context_version=1,
            intent=None,
            action=Action.RESPOND,
            message="OK",
            slots=Slots(specialty="Mắt"),
            cards=[],
            model_version="test",
            meta=meta,
        )
        try:
            return db.save(user, sid, t, Decision(r))
        except ChatError as e:
            return e.code

    with ThreadPoolExecutor(3) as pool:
        a, b = pool.map(save, [turn, turn])
    assert a == b == db.read(user, sid, turn)
    assert save(turn.model_copy(update={"text": "Đổi"})) == "REQUEST_ID_CONFLICT"
    assert save(turn.model_copy(update={"request_id": uuid4()})) == "STALE_CONTEXT"
    with pytest.raises(ChatError, match="SESSION_NOT_FOUND"):
        db.read(uuid4(), sid, turn)
    with chat_db.begin() as c:
        assert c.exec_driver_sql("SELECT count(*) FROM chat_messages").scalar() == 1
        c.exec_driver_sql(
            "UPDATE chat_sessions SET created_at=now()-interval '1 hour', expires_at=now()-interval '1 second'"
        )
    with pytest.raises(ChatError, match="SESSION_NOT_FOUND"):
        db.read(user, sid, turn)
