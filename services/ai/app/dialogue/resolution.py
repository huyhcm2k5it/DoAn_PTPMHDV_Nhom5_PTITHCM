"""Only explicit Catalog choices can populate IDs without confirmation."""

from dataclasses import dataclass

from starlette.concurrency import run_in_threadpool

from app.clients.catalog import Department, MedicalService
from app.nlu.departments import canonical, fold
from app.nlu.service_phrase import service_phrases


@dataclass(frozen=True)
class Resolution:
    department: Department | None = None
    service: MedicalService | None = None
    proposal: Department | None = None
    phrase: str | None = None
    question: str | None = None


def named(text, items, attribute="name"):
    names = service_phrases(
        text, [getattr(i, attribute) for i in items if i.status == "ACTIVE"]
    )
    return [i for i in items if i.status == "ACTIVE" and getattr(i, attribute) in names]


async def resolve(text, slots, catalog, departments, specialty, now):
    explicit = [
        d
        for d in named(text, departments)
        if canonical(text) == canonical(d.name)
        or " khoa " + fold(d.name) + " " in " " + fold(text) + " "
    ]
    if len(explicit) > 1:
        return Resolution(question="Bạn muốn khám khoa nào?")
    by_id = {d.id: d for d in departments}
    items = await catalog.services(None, at=now)
    services = [s for s in items if s.department_id in by_id and s.status == "ACTIVE"]
    chosen = named(text, services)
    if len(chosen) > 1:
        return Resolution(
            question="Bạn muốn chọn dịch vụ nào? "
            + ", ".join(f"{s.name} ({by_id[s.department_id].name})" for s in chosen)
        )
    service = chosen[0] if chosen else None
    dept = explicit[0] if explicit else None
    if service and dept and service.department_id != dept.id:
        return Resolution(
            question="Dịch vụ và khoa chưa khớp. Bạn muốn giữ lựa chọn nào?"
        )
    if service:
        dept = by_id[service.department_id]
    if (
        dept
        and slots.department_id
        and dept.id != slots.department_id
        and not fold(text).startswith(("doi sang", "chuyen sang", "doi khoa"))
    ):
        return Resolution(
            question=f"Bạn muốn đổi sang khoa {dept.name}? Hãy nhập “Đổi sang khoa {dept.name}” để xác nhận."
        )
    if dept:
        return Resolution(dept, service)
    phrases = service_phrases(text, specialty.phrases)
    if len(phrases) > 1:
        return Resolution(question="Bạn muốn tìm một dịch vụ nào trước?")
    if phrases:
        phrase = phrases[0]
        proposed = await run_in_threadpool(
            specialty.suggest, phrase, slots, departments
        )
        return Resolution(proposal=proposed, phrase=phrase)
    return Resolution()
