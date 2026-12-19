from app.clients.catalog import CatalogUnavailable
from app.dialogue.resolution import named
from app.schemas import Action, Intent


async def catalog_answer(catalog, slots, text, intent, now):
    departments = await catalog.departments()
    valid = {d.id for d in departments}
    all_services = [
        s
        for s in await catalog.services(None, at=now)
        if s.department_id in valid and s.status == "ACTIVE"
    ]
    services = named(text, all_services)
    depts = named(text, departments)
    if not services and depts:
        services = [
            s for s in all_services if any(s.department_id == d.id for d in depts)
        ]
    if not services and not depts and slots.service_id:
        services = [s for s in all_services if s.id == slots.service_id]
    if not services:
        return "Bạn muốn tra dịch vụ nào trong danh mục?", Action.ASK_MISSING_SLOT
    names = ", ".join(s.name for s in services)
    if intent == Intent.ASK_SERVICE:
        return f"Dịch vụ đang hoạt động gồm {names}.", Action.RETRIEVE_FAQ
    if len(services) > 1:
        return f"Bạn muốn xem giá dịch vụ nào? {names}", Action.ASK_CLARIFICATION
    item = services[0]
    if not item.price or not item.price.valid_at(now):
        raise CatalogUnavailable
    amount = f"{item.price.amount_vnd:,}".replace(",", ".")
    return (
        f"{item.name} có giá {amount} đồng theo danh mục hiện tại.",
        Action.RETRIEVE_FAQ,
    )


async def information(fsm, state, text, intent, cid, now):
    if intent in {Intent.ASK_PRICE, Intent.ASK_SERVICE}:
        message, action = await catalog_answer(
            fsm.catalog(cid), state.slots, text, intent, now
        )
    else:
        answer = await fsm.faq(text, intent, state.slots, cid) if fsm.faq else None
        message = (
            answer or "Chưa có hướng dẫn đã duyệt. Bạn có thể liên hệ quầy tiếp nhận."
        )
        action = Action.RETRIEVE_FAQ if answer else Action.DATA_UNAVAILABLE
    if state.pending_department:
        dept = next(
            (
                d
                for d in await fsm.catalog(cid).departments()
                if d.id == state.pending_department
            ),
            None,
        )
        if dept:
            message += f" Bạn muốn xem dịch vụ của khoa {dept.name} phải không?"
    elif state.context.doctor:
        message += " Bạn có muốn giữ yêu cầu về bác sĩ vừa nêu không?"
    elif state.cards:
        message += " Bạn có thể tiếp tục chọn trong các thẻ còn hiệu lực."
    elif state.context.resume == "date":
        message += " Bạn muốn khám ngày nào?"
    elif state.context.resume == "service":
        message += " Bạn chọn dịch vụ nào?"
    return message, action
