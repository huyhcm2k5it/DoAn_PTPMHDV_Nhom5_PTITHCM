import asyncio
from datetime import datetime

from app.clients.appointment import AppointmentClient, AppointmentUnavailable
from app.clients.catalog import CatalogClient, CatalogUnavailable
from app.reco.filters import FilterResult, filter_slots
from app.schemas import Slots


async def search(
    slots: Slots, catalog: CatalogClient, appointments: AppointmentClient, now: datetime
) -> FilterResult:
    if not slots.date or not slots.department_id or not slots.service_id:
        raise ValueError("Choose department, service and date first")
    try:
        async with asyncio.timeout(10):
            doctors = await catalog.doctors(slots.department_id)
            services = await catalog.services(slots.department_id, at=now)
            services = [s for s in services if s.id == slots.service_id]
            doctors = [
                d for d in doctors if not slots.doctor_id or d.id == slots.doctor_id
            ]
            if not services or services[0].price is None:
                return FilterResult((), True)
            complete = len(doctors) <= 60
            items = []
            for i in range(0, min(60, len(doctors)), 5):
                batch = await asyncio.gather(
                    *(
                        appointments.available(d.id, slots.service_id, slots.date)
                        for d in doctors[i : i + 5]
                    ),
                    return_exceptions=True,
                )
                for result in batch:
                    if isinstance(result, AppointmentUnavailable):
                        complete = False
                    elif isinstance(result, BaseException):
                        raise result
                    else:
                        items.extend(result)
    except (TimeoutError, CatalogUnavailable):
        return FilterResult((), True)
    return filter_slots(
        slots,
        items,
        doctors=doctors,
        services=services,
        now=now,
        source_complete=complete,
    )
