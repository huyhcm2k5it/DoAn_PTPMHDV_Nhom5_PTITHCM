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
    ordered = sorted(result.matches, key=key)
    for c in ordered:
        if any(card.slot_id == c.slot_id for card in cards):
            continue
        position = len(cards) + 1
        criterion = "phí thấp nhất" if cheapest else "giờ sớm nhất"
        reason = f"Hạng {position} theo {criterion} trong các lịch phù hợp đã tra."
        if position == 1:
            other = next((x for x in ordered if x.slot_id != c.slot_id), None)
            if other:
                minutes = int(abs((c.start_at - other.start_at).total_seconds()) // 60)
                if minutes:
                    reason += f" {'Sớm' if c.start_at < other.start_at else 'Muộn'} hơn lựa chọn kế tiếp {minutes} phút."
                if c.price != other.price:
                    cost = f"{abs(c.price - other.price):,}".replace(",", ".")
                    reason += f" Phí {'cao' if c.price > other.price else 'thấp'} hơn {cost} đồng."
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
                reason=reason,
                source="CA-003+AP-004",
            )
        )
        if len(cards) == 3:
            break
    note = (
        ((detail or "Mới tra được một phần lịch.") + " ") if result.incomplete else ""
    )
    if len(cards) > 1 and len({c.doctor_id for c in cards}) == 1:
        note += f"Cả {len(cards)} giờ đều của {cards[0].doctor_name}. "
    return Answer(
        Action.PRESENT_OPTIONS,
        note + "Bạn chọn giờ nào? Các lịch này chưa giữ chỗ.",
        tuple(cards),
    )
