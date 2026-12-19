"""Join AP-004 availability to Catalog and enforce constraints before ranking."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, time
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StrictInt, model_validator
from pydantic.alias_generators import to_camel

from app.clients.catalog import Doctor, MedicalService
from app.nlu.slots import local_time
from app.schemas import Action, Slots, Timestamp


class AvailableSlot(BaseModel):
    """Required AP-004 fields. Ignore extra fields, including remainingCapacity."""

    model_config = ConfigDict(alias_generator=to_camel, frozen=True)
    slot_id: UUID
    doctor_id: UUID
    service_id: UUID
    start_at: Timestamp
    end_at: Timestamp
    available: StrictInt = Field(ge=0)

    @model_validator(mode="after")
    def check_duration(self):
        if self.end_at <= self.start_at:
            raise ValueError("Invalid slot duration")
        return self


@dataclass(frozen=True)
class Candidate:
    slot_id: UUID
    start_at: datetime
    department_id: UUID
    doctor_id: UUID
    doctor_name: str
    service_id: UUID
    price: int


@dataclass(frozen=True)
class FilterResult:
    matches: tuple[Candidate, ...]
    incomplete: bool

    @property
    def empty_action(self) -> Action | None:
        if self.matches:
            return None
        return Action.DATA_UNAVAILABLE if self.incomplete else Action.NO_MATCH


def matches_time(start: datetime, slots: Slots) -> bool:
    if start.date() != slots.date:
        return False
    bound = slots.time_after
    if not bound:
        return True
    threshold = time.fromisoformat(bound.value)
    return (
        start.time() > threshold if bound.operator == ">" else start.time() >= threshold
    )


def matches_price(price: int, slots: Slots) -> bool:
    bound = slots.max_price
    if not bound:
        return True
    return price < bound.value if bound.operator == "<" else price <= bound.value


def filter_slots(
    slots: Slots,
    available: Iterable[AvailableSlot],
    *,
    doctors: Iterable[Doctor],
    services: Iterable[MedicalService],
    now: datetime,
    source_complete: bool = True,
) -> FilterResult:
    """Preserve input order. The caller supplies only permitted services for this search."""
    if not slots.date or (slots.specialty and not slots.department_id):
        raise ValueError(
            "Resolve the requested day and explicit department before filtering"
        )
    instant = local_time(now)
    by_doctor = {d.id: d for d in doctors if d.status == "ACTIVE"}
    by_service = {s.id: s for s in services if s.status == "ACTIVE"}
    incomplete = not source_complete
    matches = []
    unique = {}
    conflicts = set()
    for item in available:
        if unique.setdefault(item.slot_id, item) != item:
            conflicts.add(item.slot_id)
            incomplete = True

    for item in unique.values():
        if item.slot_id in conflicts or not item.available:
            continue
        start = local_time(item.start_at)
        if start <= instant or not matches_time(start, slots):
            continue
        if slots.doctor_id and item.doctor_id != slots.doctor_id:
            continue
        if slots.service_id and item.service_id != slots.service_id:
            continue
        doctor = by_doctor.get(item.doctor_id)
        service = by_service.get(item.service_id)
        if not doctor or not service or doctor.department_id != service.department_id:
            incomplete = True
            continue
        if slots.department_id and doctor.department_id != slots.department_id:
            continue
        price = service.price
        if not price or not price.valid_at(instant) or price.amount_vnd > 2**53 - 1:
            incomplete = True
            continue
        if matches_price(price.amount_vnd, slots):
            matches.append(
                Candidate(
                    item.slot_id,
                    start,
                    doctor.department_id,
                    doctor.id,
                    doctor.display_name,
                    service.id,
                    price.amount_vnd,
                )
            )
    return FilterResult(tuple(matches), incomplete)
