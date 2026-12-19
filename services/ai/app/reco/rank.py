from uuid import uuid4

from app.dialogue.fsm import Answer
from app.reco.filters import FilterResult
from app.schemas import Action, SlotCard, Slots


def rank(result: FilterResult, slots: Slots, facility: str) -> Answer:
    if not facility.strip():
        raise ValueError("Facility must be configured")
    detail = getattr(result, "detail", "")
    if result.empty_action and detail:
        return Answer(result.empty_action, detail)
    if result.empty_action:
        return Answer(
            result.empty_action,
            "Chưa đọc đủ dữ liệu lịch. Bạn có thể thử lại."
            if result.incomplete
            else "Không có giờ phù hợp. Bạn muốn đổi điều kiện nào?",
        )
    cheapest = slots.priority == "cheapest"

    def key(c):
        return (
            (c.price, c.start_at, c.slot_id)
            if cheapest
            else (c.start_at, c.price, c.slot_id)
        )

    cards = []
    for c in sorted(result.matches, key=key):
        if any(card.slot_id == c.slot_id for card in cards):
            continue
        cards.append(
            SlotCard(
                suggestion_id=uuid4(),
                slot_id=c.slot_id,
                department_id=c.department_id,
                doctor_id=c.doctor_id,
                service_id=c.service_id,
                doctor_name=c.doctor_name,
                facility=facility,
                start_at=c.start_at,
                price=c.price,
                reason="Ưu tiên phí thấp, sau đó đến giờ khám."
                if cheapest
                else "Ưu tiên giờ sớm, sau đó đến phí.",
                source="CA-003+AP-004",
            )
        )
        if len(cards) == 3:
            break
    note = (
        ((detail or "Mới tra được một phần lịch.") + " ") if result.incomplete else ""
    )
    return Answer(
        Action.PRESENT_OPTIONS,
        note + "Bạn chọn giờ nào? Các lịch này chưa giữ chỗ.",
        tuple(cards),
    )
