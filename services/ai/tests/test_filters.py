import json
import logging
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from pydantic import ValidationError

from app.clients.catalog import Doctor, MedicalService
from app.dialogue.dst import update_state
from app.nlu.slots import extract_slots
from app.reco.filters import AvailableSlot, filter_slots
from app.schemas import Action, Intent, Slots

NOW = datetime.fromisoformat("2027-05-20T12:00:00+07:00")
DAY = "2027-05-21"
DEP, DOC = UUID(int=5), UUID(int=6)
DOCTOR = Doctor(id=DOC, departmentId=DEP, status="ACTIVE", displayName="Bác sĩ A")


def appointment(index=1, minute=0, available=1):
    start = datetime(2027, 5, 21, 10, tzinfo=UTC) + timedelta(minutes=minute)
    return {
        "slotId": str(UUID(int=index)),
        "doctorId": str(DOC),
        "serviceId": str(UUID(int=6 + index)),
        "available": available,
        "startAt": start.isoformat(),
        "endAt": (start + timedelta(minutes=15)).isoformat(),
    }


def run(items, services, slots=None, *, doctors=(DOCTOR,), now=NOW, complete=True):
    return filter_slots(
        slots or Slots(date=DAY),
        [AvailableSlot.model_validate(i) for i in items],
        doctors=doctors,
        services=[MedicalService.model_validate(s) for s in services],
        now=now,
        source_complete=complete,
    )


def ids(result):
    return [item.slot_id.int for item in result.matches]


def test_replay_boundary_demo_with_real_wire_shapes(service_item, validate_response):
    items = [
        appointment(i, minute) for i, minute in enumerate([0, 15, 30, 60], start=1)
    ]
    validate_response(
        "appointment",
        "/api/v1/slots/available",
        {"data": {"items": items}, "meta": {"correlationId": "demo"}},
    )
    # Separate service IDs for the four mock prices. This is not doctor-based pricing.
    services = [
        service_item(p, service=i)
        for i, p in enumerate([280000, 300000, 280000, 250000], start=7)
    ]
    state = Slots(department_id=DEP, date=DAY)
    for intent, text, expected, invalidate in [
        (Intent.FIND_SLOT, "Sau 17 giờ, dưới 300 nghìn, ưu tiên sớm", [3, 4], True),
        (Intent.ASK_PROCEDURE, "Cần mang giấy tờ gì?", [3, 4], False),
        (Intent.UPDATE_REQUEST, "Bỏ giới hạn phí đi", [2, 3, 4], True),
        (Intent.UPDATE_REQUEST, "Từ 17h cũng được", [1, 2, 3, 4], True),
        (Intent.UPDATE_REQUEST, "Phí dưới 300k", [1, 3, 4], True),
        (Intent.UPDATE_REQUEST, "Lấy cả đúng 300 nghìn", [1, 2, 3, 4], True),
        (Intent.UPDATE_REQUEST, "Ưu tiên rẻ nhất", [1, 2, 3, 4], True),
        (Intent.UPDATE_REQUEST, "Bỏ cái đó đi", [1, 2, 3, 4], False),
        (Intent.UPDATE_REQUEST, "Hạ xuống dưới 280 nghìn", [4], True),
    ]:
        result = update_state(
            state, intent, extract_slots(text, now=NOW, intent=intent)
        )
        assert result.invalidate_cards is invalidate
        assert result.ask_again == (text == "Bỏ cái đó đi")
        filtered = run(items, services, result.slots)
        # Record only these synthetic turns, never runtime conversation data.
        logging.getLogger(__name__).info(
            json.dumps(
                {
                    "text": text,
                    "fixture_intent": intent,
                    "before": state.model_dump(mode="json"),
                    "after": result.slots.model_dump(mode="json"),
                    "ask_again": result.ask_again,
                    "invalidate_cards": result.invalidate_cards,
                    "eligible": ["ABCD"[i - 1] for i in ids(filtered)],
                },
                ensure_ascii=False,
            )
        )
        state = result.slots
        assert ids(filtered) == expected and not filtered.incomplete
        assert all(
            x.start_at.utcoffset() == timedelta(hours=7) for x in filtered.matches
        )


@pytest.mark.parametrize("available", [-1, "1", True, None])
def test_ap004_available_is_required_integer(available):
    with pytest.raises(ValidationError):
        AvailableSlot.model_validate(
            {**appointment(available=available), "remainingCapacity": 4}
        )


def test_slot_timestamps_require_offset_and_positive_interval():
    for key, invalid in (
        ("startAt", "2027-05-21T17:00:00"),
        ("endAt", appointment()["startAt"]),
    ):
        with pytest.raises(ValidationError):
            AvailableSlot.model_validate({**appointment(), key: invalid})


def test_full_past_wrong_day_or_wrong_binding_is_no_match(service_item):
    services = [service_item()]
    cases = [
        ({**appointment(available=0), "remainingCapacity": 1}, Slots(date=DAY), NOW),
        (appointment(), Slots(date=DAY), datetime(2027, 5, 21, 10, tzinfo=UTC)),
        (
            appointment(minute=420),
            Slots(date=DAY),
            NOW,
        ),  # local midnight of the next day
        (appointment(), Slots(date=DAY, department_id=UUID(int=22)), NOW),
        (appointment(), Slots(date=DAY, doctor_id=UUID(int=22)), NOW),
        (appointment(), Slots(date=DAY, service_id=UUID(int=22)), NOW),
    ]
    for item, slots, now in cases:
        assert run([item], services, slots, now=now).empty_action == Action.NO_MATCH


def test_free_missing_expired_or_unrepresentable_prices(service_item):
    free = run([appointment()], [service_item(0)])
    assert free.matches[0].price == 0 and free.empty_action is None
    expired = service_item()
    expired["price"]["effectiveTo"] = NOW.isoformat()
    for item in (
        service_item(None),
        expired,
        service_item(2**53),
        service_item(department=10),
    ):
        result = run([appointment()], [item])
        assert not result.matches and result.empty_action == Action.DATA_UNAVAILABLE
    assert run([], [], complete=False).empty_action == Action.DATA_UNAVAILABLE
    assert run([], []).empty_action == Action.NO_MATCH


def test_partial_data_order_and_duplicate_slots(service_item):
    data = [service_item(), service_item(None, service=8), service_item(0, service=9)]
    first, second, third = appointment(), appointment(2), appointment(3)
    result = run([third, first, second, first], data)
    assert ids(result) == [3, 1] and result.incomplete and result.empty_action is None
    conflict = run([first, appointment(available=0)], data)
    assert conflict.empty_action == Action.DATA_UNAVAILABLE
    assert run([first], data, complete=False).incomplete
    assert run([first], data, doctors=[]).empty_action == Action.DATA_UNAVAILABLE


def test_unresolved_filters_cannot_silently_expand_search():
    for slots in [Slots(), Slots(date=DAY, specialty="Mắt")]:
        with pytest.raises(ValueError):
            run([], [], slots)
