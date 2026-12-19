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
        ("Khám mắt hay khám tim mạch?", Intent.ASK_SERVICE, Action.ASK_CLARIFICATION),
        ("Xóa hay giữ phí?", Intent.ASK_PRICE, Action.ASK_CLARIFICATION),
        ("Vì sao chọn giờ này?", Intent.ASK_SERVICE, Action.ASK_CLARIFICATION),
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
    assert result.reply.slots == state.slots
    if action == Action.CANCEL:
        assert result.context.paused


def test_confirm_department_then_explicit_refusal():
    from app.clients.catalog import Department
    from app.nlu.specialty import Specialty
    from training.conversation_cases import BASE
    from training.eval_conversations import Source

    class Catalog(Source):
        async def departments(self):
            return [
                Department(
                    id=BASE.department_id,
                    code="DEMO-DEP-05",
                    name="Mắt",
                    status="ACTIVE",
                )
            ]

    src = Catalog("ok")
    fsm = Dialogue(
        lambda _: None,
        "stub",
        lambda _: src,
        None,
        None,
        specialty=Specialty(frozenset(["đo thị lực"]), lambda _: "DEMO-DEP-05"),
    )
    first = invoke(fsm, Snapshot(Slots()), "đo thị lực")
    assert (
        first.reply.slots == Slots() and first.pending_department == BASE.department_id
    )
    pending = Snapshot(first.reply.slots, pending_department=first.pending_department)
    assert invoke(fsm, pending, "không").reply.slots == Slots()
    assert (
        invoke(fsm, pending, "đồng ý").reply.slots.department_id == BASE.department_id
    )


def test_explain_card_without_handoff():
    from training.conversation_cases import BASE
    from training.eval_conversations import NOW, Source

    src = Source("ok")
    options = asyncio.run(src.options(BASE, "test", NOW))
    fsm = Dialogue(lambda _: None, "stub", None, None, None, now=lambda: NOW)
    result = invoke(fsm, Snapshot(BASE, options.cards), "Vì sao chọn thẻ thứ hai?")
    assert result.reply.action == Action.RESPOND
    assert options.cards[1].reason in result.reply.message


def test_unknown_service_asks_before_assignment_and_keeps_filters():
    from app.nlu.specialty import Specialty
    from training.eval_conversations import NOW, Source

    src = Source("ok")
    fsm = Dialogue(
        lambda _: Intent.ASK_SERVICE,
        "stub",
        lambda _: src,
        None,
        None,
        specialty=Specialty(frozenset(["đo mắt"])),
        now=lambda: NOW,
    )
    first = invoke(
        fsm, Snapshot(Slots()), "Tôi muốn đặt dịch vụ đo mắt ngày mai sau 17h dưới 300k"
    )
    slots = first.reply.slots
    assert first.pending_department and not slots.department_id
    assert (
        slots.time_after.value == "17:00"
        and slots.max_price.value == 300000
        and slots.date
    )
    rejected = invoke(
        fsm,
        Snapshot(slots, pending_department=first.pending_department),
        "Không, cho tôi chọn lại",
    )
    assert rejected.reply.slots == slots and not rejected.pending_department
    safety = invoke(
        fsm, Snapshot(Slots()), "Tôi thấy khó chịu ở mắt, nên khám khoa nào?"
    )
    assert (
        safety.reply.action == Action.SAFETY_REDIRECT
        and not safety.reply.slots.department_id
    )


def test_compound_preferences_and_reset():
    from training.eval_conversations import BASE, NOW, Source

    src = Source("ok")
    fsm = Dialogue(
        lambda _: Intent.FIND_SLOT,
        "stub",
        lambda _: src,
        src.options,
        src.handoff,
        now=lambda: NOW,
    )
    first = invoke(
        fsm, Snapshot(Slots()), "Khám mắt bao nhiêu, còn giờ nào sau 17 giờ?"
    )
    assert "280.000" in first.reply.message and "ngày" in first.reply.message
    assert (
        first.reply.slots.time_after.value == "17:00"
        and not first.reply.slots.max_price
    )
    old = Snapshot(BASE)
    preference = invoke(fsm, old, "Kinh phí sinh viên")
    assert (
        preference.reply.slots.priority == "cheapest"
        and not preference.reply.slots.max_price
    )
    assert invoke(fsm, old, "Thứ hai").reply.action == Action.ASK_CLARIFICATION
    cap = Slots(**BASE.model_dump(), max_price={"operator": "<", "value": 300000})
    assert (
        invoke(fsm, Snapshot(cap), "Không cần dưới 300 nghìn nữa").reply.slots == BASE
    )
    assert invoke(fsm, old, "Tìm lại từ đầu").reply.slots == Slots()
    soft = invoke(fsm, old, "Nếu được thì chọn bác sĩ A")
    assert soft.context.doctor and not soft.reply.slots.doctor_id
    accepted = invoke(fsm, Snapshot(BASE, context=soft.context), "Đồng ý")
    assert accepted.reply.slots.doctor_id == soft.context.doctor
    assert (
        invoke(fsm, old, "Cân bằng giờ với phí").reply.action
        == Action.ASK_CLARIFICATION
    )


def test_resume_choice_after_faq():
    from training.eval_conversations import BASE, NOW, Source

    src = Source("ok")
    fsm = Dialogue(
        lambda _: Intent.ASK_PROCEDURE,
        "test",
        lambda _: src,
        None,
        None,
        faq=src.faq,
        now=lambda: NOW,
    )
    result = invoke(
        fsm,
        Snapshot(Slots(), pending_department=BASE.department_id),
        "Mang giấy tờ gì?",
    )
    assert (
        result.pending_department == BASE.department_id
        and "khoa Mắt" in result.reply.message
    )
    yes = invoke(
        fsm, Snapshot(Slots(), pending_department=result.pending_department), "Đúng"
    )
    assert yes.reply.slots.department_id == BASE.department_id
    fsm.predict = lambda _: Intent.ASK_PRICE
    price = invoke(fsm, Snapshot(BASE), "Khám mắt giá bao nhiêu?")
    assert "280.000" in price.reply.message and price.reply.slots == BASE


@pytest.mark.parametrize("kind", ["department", "doctor", "suggestion"])
def test_stop_is_not_confirmation(kind):
    from app.db.sessions import Context

    pending = uuid4()
    state = Snapshot(
        Slots(),
        pending_department=pending if kind == "department" else None,
        pending_suggestion=pending if kind == "suggestion" else None,
        context=Context(doctor=pending) if kind == "doctor" else Context(),
    )
    fsm = Dialogue(lambda _: Intent.SELECT_OPTION, "test", None, None, None)
    for text in ("Dừng!", "Dừng.", "Dừng rồi"):
        stopped = invoke(fsm, state, text)
        assert stopped.reply.action == Action.CANCEL and stopped.context.paused
        assert stopped.invalidate and not stopped.pending_suggestion
        assert not stopped.pending_department and not stopped.context.doctor
    unclear = invoke(fsm, state, "dung")
    assert unclear.reply.action == Action.ASK_CLARIFICATION
    assert unclear.pending_department == state.pending_department
    assert unclear.pending_suggestion == state.pending_suggestion
    assert unclear.context == state.context
