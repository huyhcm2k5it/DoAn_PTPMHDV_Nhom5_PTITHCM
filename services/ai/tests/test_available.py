import asyncio
from datetime import datetime
from uuid import UUID

import httpx
import pytest

from app.clients.appointment import AppointmentClient
from app.clients.catalog import Doctor, MedicalService
from app.reco.search import search
from app.schemas import Action, Slots


@pytest.mark.parametrize(
    "mode,empty,partial",
    [
        ("full", Action.NO_MATCH, False),
        ("down", Action.DATA_UNAVAILABLE, True),
        ("partial", None, True),
        ("ok", None, False),
        ("bad", Action.DATA_UNAVAILABLE, True),
    ],
)
def test_search(service_item, mode, empty, partial):
    now = datetime.fromisoformat("2027-05-20T12:00:00+07:00")
    service = MedicalService.model_validate(service_item())
    slots = Slots(
        date="2027-05-21", department_id=service.department_id, service_id=service.id
    )

    class Catalog:
        async def doctors(self, dept):
            return [
                Doctor(
                    id=UUID(int=i), departmentId=dept, displayName="A", status="ACTIVE"
                )
                for i in (1, 2)
            ]

        async def services(self, dept, at):
            assert at == now
            return [service]

    def handle(req):
        assert req.method == "GET" and req.url.path == "/api/v1/slots/available"
        assert (
            req.headers["X-Correlation-ID"] == "cid"
            and req.url.params["date"] == "2027-05-21"
        )
        doctor = req.url.params["doctorId"]
        if mode == "down" or (mode == "partial" and doctor.endswith("1")):
            raise httpx.ReadTimeout("test")
        row = {
            "slotId": doctor,
            "doctorId": doctor,
            "serviceId": str(service.id),
            "startAt": "2027-05-21T10:30:00Z",
            "endAt": "2027-05-21T10:45:00Z",
            "available": 0 if mode == "full" else 1,
        }
        if mode == "bad":
            del row["available"]
        return httpx.Response(
            200, json={"data": {"items": [row]}, "meta": {"correlationId": "cid"}}
        )

    async def run():
        async with httpx.AsyncClient(
            base_url="http://appointment.test", transport=httpx.MockTransport(handle)
        ) as http:
            return await search(slots, Catalog(), AppointmentClient(http, "cid"), now)

    result = asyncio.run(run())
    assert result.empty_action == empty and result.incomplete == partial
