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


def test_failed_write_rolls_back_and_expiry_never_renumbers(chat_db):
    from datetime import UTC, datetime, timedelta

    from sqlalchemy.exc import IntegrityError

    from app.reco.filters import Candidate, FilterResult
    from app.reco.rank import rank

    db = Sessions(chat_db)
    meta = Meta(correlationId="expiry")
    user = uuid4()
    sid = db.create(user, meta).session_id
    turn = Turn(text="Lịch", locale="vi-VN", request_id=uuid4(), context_version=0)
    rows = tuple(
        Candidate(
            uuid4(),
            datetime.now(UTC) + timedelta(hours=i),
            uuid4(),
            uuid4(),
            "Demo",
            uuid4(),
            200000,
        )
        for i in (1, 2)
    )
    cards = rank(FilterResult(rows, False), Slots(), "Demo").cards
    reply = Reply(
        session_id=sid,
        message_id=uuid4(),
        context_version=1,
        intent=None,
        action=Action.PRESENT_OPTIONS,
        message="OK",
        slots=Slots(specialty="Mắt"),
        cards=list(cards),
        model_version="test",
        meta=meta,
    )
    with pytest.raises(IntegrityError):
        db.save(
            user,
            sid,
            turn,
            Decision(reply.model_copy(update={"cards": [cards[0], cards[0]]})),
        )
    assert db.read(user, sid, turn) == Snapshot(Slots())
    db.save(user, sid, turn, Decision(reply))
    next_turn = turn.model_copy(update={"request_id": uuid4(), "context_version": 1})
    assert db.read(user, sid, next_turn).cards == cards
    with chat_db.begin() as c:
        c.exec_driver_sql(
            "UPDATE chat_suggestions SET expires_at=now() WHERE position=1"
        )
    assert not db.read(user, sid, next_turn).cards


def test_pending_round_trip_and_rejection(chat_db):
    import asyncio

    from app.dialogue.fsm import Dialogue
    from app.dialogue.manager import run_turn
    from app.nlu.specialty import Specialty
    from training.eval_conversations import NOW, Source

    db = Sessions(chat_db)
    user = uuid4()
    meta = Meta(correlationId="confirmed")
    sid = db.create(user, meta).session_id
    fsm = Dialogue(
        lambda _: None,
        "test",
        lambda _: Source("ok"),
        None,
        None,
        specialty=Specialty(frozenset(["đo mắt"])),
        now=lambda: NOW,
    )

    def request(n, text):
        return Turn(locale="vi-VN", context_version=n, request_id=uuid4(), text=text)

    for n, text in enumerate(["đo mắt ngày mai", "Không", "đo mắt"]):
        reply = asyncio.run(run_turn(db, fsm, user, sid, request(n, text), meta))
        state = db.read(user, sid, request(n + 1, "check"))
        assert reply.slots.date and not reply.slots.department_id
        if not n:
            assert state.pending_department and state.context.phrase == "đo mắt"
        else:
            assert state.context.rejected and not state.pending_department


def test_late_answer_cannot_restore_state(chat_db):
    db = Sessions(chat_db)
    user = uuid4()
    meta = Meta(correlationId="out-of-order")
    sid = db.create(user, meta).session_id
    old = Turn(text="FAQ", locale="vi-VN", request_id=uuid4(), context_version=0)
    new = old.model_copy(update={"request_id": uuid4(), "text": "Reset"})
    assert db.read(user, sid, old) == db.read(user, sid, new)
    reply = Reply(
        session_id=sid,
        message_id=uuid4(),
        context_version=1,
        intent=None,
        action=Action.CANCEL,
        message="ok",
        slots=Slots(),
        cards=[],
        model_version="test",
        meta=meta,
    )
    db.save(user, sid, new, Decision(reply, invalidate=True))
    with pytest.raises(ChatError, match="STALE_CONTEXT"):
        db.save(user, sid, old, Decision(reply, pending_department=uuid4()))
    assert db.read(user, sid, new) == reply
