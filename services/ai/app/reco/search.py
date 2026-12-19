import asyncio
from dataclasses import dataclass
from datetime import datetime

from app.clients.appointment import AppointmentClient, AppointmentUnavailable
from app.clients.catalog import CatalogClient, CatalogUnavailable
from app.nlu.slots import local_time
from app.reco.filters import FilterResult, filter_slots, matches_price, matches_time
from app.schemas import Slots


@dataclass(frozen=True)
class SearchResult(FilterResult):
    checked: int = 0
    total: int = 0
    detail: str = ""


async def search(
    slots: Slots,
    catalog: CatalogClient,
    appointments: AppointmentClient,
    now: datetime,
    *,
    timeout: float = 10,
) -> SearchResult:
    if not slots.date or not slots.department_id or not slots.service_id:
        raise ValueError("Choose department, service and date first")
    items = []
    checked = 0
    doctors = []
    services = []

    async def worker(queue):
        nonlocal checked
        for doctor in queue:
            try:
                batch = await appointments.available(
                    doctor.id, slots.service_id, slots.date
                )
            except (AppointmentUnavailable, TimeoutError):
                continue
            items.extend(batch)
            checked += 1

    try:
        async with asyncio.timeout(timeout):
            doctors = [
                d
                for d in await catalog.doctors(slots.department_id)
                if not slots.doctor_id or d.id == slots.doctor_id
            ]
            services = [
                s
                for s in await catalog.services(slots.department_id, at=now)
                if s.id == slots.service_id
            ]
            if (
                not services
                or not services[0].price
                or not services[0].price.valid_at(now)
            ):
                return SearchResult((), True, detail="Chưa xác minh được giá dịch vụ.")
            queue = iter(doctors)
            async with asyncio.TaskGroup() as group:
                for _ in range(min(5, len(doctors))):
                    group.create_task(worker(queue))
    except (TimeoutError, CatalogUnavailable):
        if not checked:
            return SearchResult(
                (), True, detail="Chưa tra được lịch. Bạn có thể thử lại."
            )
    result = filter_slots(
        slots,
        items,
        doctors=doctors,
        services=services,
        now=now,
        source_complete=checked == len(doctors),
    )
    detail = ""
    if result.incomplete:
        detail = (
            f"Mới tra được một phần lịch ({checked}/{len(doctors)} bác sĩ phản hồi)."
        )
    elif not result.matches:
        opened = [
            s
            for s in items
            if s.available
            and s.start_at > now
            and local_time(s.start_at).date() == slots.date
        ]
        if not opened:
            detail = "Không còn giờ trống trong phạm vi đã tra. Bạn muốn chọn ngày khác không?"
        elif not any(matches_time(local_time(s.start_at), slots) for s in opened):
            detail = "Còn lịch nhưng ngoài mốc giờ bạn chọn. Bạn muốn đổi giờ không?"
        elif not matches_price(services[0].price.amount_vnd, slots):
            detail = "Phí dịch vụ vượt điều kiện ngân sách. Bạn muốn đổi mức phí không?"
    return SearchResult(
        result.matches, result.incomplete, checked, len(doctors), detail
    )
