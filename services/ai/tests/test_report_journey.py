"""Reproduce the seven turns of table 5.7 using synthetic per-slot prices."""

import asyncio
from uuid import UUID, uuid4

from app.db.sessions import Snapshot
from app.dialogue.fsm import Dialogue
from app.reco.filters import Candidate, FilterResult, matches_price, matches_time
from app.reco.rank import rank
from app.schemas import Action, Intent, Meta, Slots, Turn
from training.eval_conversations import BASE, NOW, TIMES, Source


def test_seven_turns():
    source = Source("ok")

    async def options(slots, cid, now):
        rows = [
            Candidate(
                UUID(int=i),
                start,
                BASE.department_id,
                UUID(int=6),
                "A",
                BASE.service_id,
                price,
            )
            for i, (start, price) in enumerate(
                zip(TIMES, [280000, 300000, 280000, 250000], strict=True), 1
            )
            if matches_time(start, slots) and matches_price(price, slots)
        ]
        return rank(FilterResult(tuple(rows), False), slots, "Demo")

    fsm = Dialogue(
        lambda _: Intent.ASK_PROCEDURE,
        "fixture",
        lambda _: source,
        options,
        None,
        faq=source.faq,
        now=lambda: NOW,
    )
    state = Snapshot(BASE)
    sid = uuid4()
    examples = [
        ("Sau 17 giờ, dưới 300 nghìn, ưu tiên sớm.", [3, 4]),
        ("Đi khám cần giấy tờ gì?", [3, 4]),
        ("Bỏ giới hạn phí đi.", [2, 3, 4]),
        ("Sao giờ 17:15 đứng đầu?", [2, 3, 4]),
        ("Đổi sang sau 17 giờ 15.", [3, 4]),
        ("Từ 17 giờ 15 cũng được.", [2, 3, 4]),
        ("Tìm lại từ đầu.", []),
    ]
    for i, (text, expected) in enumerate(examples):
        turn = Turn(text=text, locale="vi-VN", context_version=i, request_id=uuid4())
        result = asyncio.run(fsm(state, sid, turn, Meta(correlationId="report")))
        r = result.reply
        if i == 1:
            assert r.action == Action.RETRIEVE_FAQ
        if i == 3:
            assert "15 phút" in r.message
        if i in (0, 2, 4, 5):
            assert r.action == Action.PRESENT_OPTIONS
        state = Snapshot(
            r.slots, tuple(r.cards) or (() if result.invalidate else state.cards)
        )
        assert [c.slot_id.int for c in state.cards] == expected
    assert state.slots == Slots()
