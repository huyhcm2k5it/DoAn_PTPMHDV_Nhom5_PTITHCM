from datetime import datetime

from app.db.sessions import ChatError
from app.dialogue.fsm import UNAVAILABLE, Answer
from app.reco.search import search
from app.schemas import Action, SlotCard, Slots


async def recheck(
    slots: Slots, card: SlotCard, catalog, appointments, now: datetime, facility: str
) -> Answer:
    if (
        card.department_id != slots.department_id
        or card.service_id != slots.service_id
        or card.facility != facility
        or (slots.doctor_id and slots.doctor_id != card.doctor_id)
        or card.start_at <= now
    ):
        raise ChatError(409, "STALE_SUGGESTION")
    if not any(d.id == card.department_id for d in await catalog.departments()):
        raise ChatError(409, "STALE_SUGGESTION")
    result = await search(
        slots.model_copy(update={"doctor_id": card.doctor_id}),
        catalog,
        appointments,
        now,
    )
    if result.incomplete:
        return UNAVAILABLE
    for c in result.matches:
        if (
            c.slot_id,
            c.start_at,
            c.price,
            c.doctor_id,
            c.service_id,
            c.department_id,
            c.doctor_name,
        ) == (
            card.slot_id,
            card.start_at,
            card.price,
            card.doctor_id,
            card.service_id,
            card.department_id,
            card.doctor_name,
        ):
            return Answer(
                Action.HANDOFF,
                "Giờ khám còn trống. Tiếp tục chọn hồ sơ trên Web. Chưa giữ chỗ.",
                (card,),
            )
    raise ChatError(409, "STALE_SUGGESTION")
