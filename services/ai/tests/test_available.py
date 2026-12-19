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


def test_all_pages_concurrency_and_timeout():
    from training.eval_conversations import BASE, NOW, Source

    class Many(Source):
        active = peak = 0

        async def doctors(self, dept):
            return [
                Doctor(
                    id=UUID(int=i), departmentId=dept, displayName="B", status="ACTIVE"
                )
                for i in range(1, 68)
            ]

        async def available(self, doctor, service, day):
            self.active += 1
            self.peak = max(self.active, self.peak)
            try:
                await asyncio.sleep(0)
                if self.mode == "partial" and doctor.int > 1:
                    await asyncio.sleep(5)
                if doctor.int in (1, 67):
                    return (
                        (await super().available(doctor, service, day))[:1]
                        if doctor.int == 1
                        else (await super().available(doctor, service, day))[1:]
                    )
                return []
            finally:
                self.active -= 1

    src = Many("ok")
    r = asyncio.run(search(BASE, src, src, NOW))
    assert r.checked == 67 and not r.incomplete and src.peak == 5
    assert r.matches[-1].doctor_id.int == 67
    src.mode = "partial"
    r = asyncio.run(search(BASE, src, src, NOW, timeout=0.1))
    assert (
        r.incomplete and len(r.matches) == 1 and src.active == 0 and "1/67" in r.detail
    )


def test_explain_empty_results():
    from training.eval_conversations import BASE, NOW, Source

    for mode, values, expected in [
        ("full", {}, "giờ trống"),
        ("ok", {"max_price": {"operator": "<", "value": 200000}}, "ngân sách"),
        ("ok", {"time_after": {"operator": ">", "value": "19:00"}}, "mốc giờ"),
    ]:
        src = Source(mode)
        result = asyncio.run(
            search(Slots(**BASE.model_dump(), **values), src, src, NOW)
        )
        assert result.empty_action == Action.NO_MATCH and expected in result.detail
