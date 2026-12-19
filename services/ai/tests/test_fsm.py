import asyncio
from uuid import uuid4

import pytest

from app.db.sessions import Snapshot
from app.dialogue.fsm import Dialogue
from app.schemas import Action, Intent, Meta, Slots, Turn


def invoke(fsm, state, text):
    return asyncio.run(
        fsm(
            state,
            uuid4(),
            Turn(text=text, locale="vi-VN", request_id=uuid4(), context_version=0),
            Meta(correlationId="test"),
        )
    )


@pytest.mark.parametrize(
    "text,intent,action",
    [
        ("thời tiết", None, Action.OUT_OF_SCOPE),
        ("khó thở", None, Action.SAFETY_REDIRECT),
        ("khám mặt", None, Action.ASK_CLARIFICATION),
        ("sau 8 giờ rưỡi", Intent.FIND_SLOT, Action.ASK_CLARIFICATION),
        ("Địa chỉ?", Intent.ASK_LOCATION, Action.RETRIEVE_FAQ),
        ("chọn lịch thứ hai", Intent.SELECT_OPTION, Action.ASK_CLARIFICATION),
        ("dừng", Intent.STOP_OR_RESET, Action.CANCEL),
    ],
)
def test_interrupt(text, intent, action):
    async def faq(*args):
        return "FAQ"

    fsm = Dialogue(lambda _: intent, "stub", None, None, None, faq=faq)
    state = Snapshot(Slots(specialty="Mắt"))
    result = invoke(fsm, state, text)
    assert result.reply.action == action
    assert result.reply.slots == (Slots() if action == Action.CANCEL else state.slots)
