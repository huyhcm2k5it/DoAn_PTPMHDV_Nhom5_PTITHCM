"""Exercise Huy's handoff with the shared example and the two upstream contracts."""

import asyncio
import json
from datetime import datetime, timedelta
from pathlib import Path
from uuid import UUID

import httpx

from app.clients.catalog import CatalogClient
from app.dialogue.dst import update_state
from app.nlu.slots import SlotPatch, extract_slots
from app.reco.filters import AvailableSlot, filter_slots
from app.schemas import Intent, Slots


def test_contract_example_through_catalog_and_filter(service_item, validate_response):
    path = (
        Path(__file__).resolve().parents[3]
        / "contracts/http/ai-examples/conversation.json"
    )
    cases = json.loads(path.read_text(encoding="utf-8"))
    find, select = (
        next(c for c in cases if c["response"].get("intent") == intent)
        for intent in [Intent.FIND_SLOT, Intent.SELECT_OPTION]
    )
    now = datetime.fromisoformat("2027-05-20T12:00:00+07:00")
    card = find["response"]["cards"][0]
    department_id = card["department_id"]
    doctor_id = card["doctor_id"]
    service_id = card["service_id"]
    service = service_item()
    service.update(id=service_id, departmentId=department_id)
    service["price"]["itemId"] = service_id
    meta = find["response"]["meta"]

    def catalog_api(request):
        assert request.method == "GET"
        data = {
            "/api/v1/departments": {
                "items": [
                    {
                        "id": department_id,
                        "code": "EYE",
                        "name": "Mắt",
                        "status": "ACTIVE",
                    }
                ]
            },
            "/api/v1/doctors": {
                "items": [
                    {
                        "id": doctor_id,
                        "departmentId": department_id,
                        "displayName": "Bác sĩ mẫu A",
                        "status": "ACTIVE",
                    }
                ],
                "total": 1,
            },
            "/api/v1/medical-services": {"items": [service]},
        }
        payload = {"data": data[request.url.path], "meta": meta}
        validate_response("catalog", request.url.path, payload)
        return httpx.Response(200, json=payload)

    async def read(specialty):
        async with httpx.AsyncClient(
            base_url="http://catalog.test", transport=httpx.MockTransport(catalog_api)
        ) as http:
            client = CatalogClient(http, meta["correlationId"])
            [department] = await client.departments()
            assert department.name == specialty
            return (
                department,
                await client.doctors(department.id),
                await client.services(department.id, at=now),
            )

    patch = extract_slots(find["body"]["text"], now=now)
    state = update_state(Slots(), Intent.FIND_SLOT, patch)
    assert not state.ask_again
    department, doctors, services = asyncio.run(read(state.slots.specialty))
    # The fixture assumes a confirmed service. No automatic specialty suggestion.
    confirmed = SlotPatch(
        Slots(department_id=department.id, service_id=services[0].id),
        clear=frozenset({"specialty"}),
    )
    bound = update_state(state.slots, Intent.FIND_SLOT, confirmed)
    assert bound.slots.model_dump(mode="json") == find["response"]["slots"]

    start = datetime.fromisoformat("2027-05-21T10:30:00+00:00")
    raw = {
        "slotId": card["slot_id"],
        "doctorId": doctor_id,
        "serviceId": service_id,
        "startAt": start.isoformat(),
        "endAt": (start + timedelta(minutes=15)).isoformat(),
        "available": 1,
    }
    validate_response(
        "appointment",
        "/api/v1/slots/available",
        {"data": {"items": [raw]}, "meta": meta},
    )
    result = filter_slots(
        bound.slots,
        [AvailableSlot.model_validate(raw)],
        doctors=doctors,
        services=services,
        now=now,
    )
    assert not result.incomplete
    [candidate] = result.matches
    assert candidate.slot_id == UUID(card["slot_id"])
    assert candidate.start_at.isoformat() == card["start_at"]
    assert (
        candidate.price == card["price"]
        and candidate.doctor_name == card["doctor_name"]
    )
    chosen = update_state(
        bound.slots,
        Intent.SELECT_OPTION,
        extract_slots(select["body"]["text"], now=now, intent=Intent.SELECT_OPTION),
        offered_count=len(result.matches),
    )
    assert not chosen.ask_again
    assert chosen.slots.model_dump(mode="json") == select["response"]["slots"]
