import asyncio
from datetime import datetime
from uuid import UUID

import httpx
import pytest

from app.clients.catalog import CatalogClient, CatalogUnavailable

DEP = UUID(int=5)
AT = datetime.fromisoformat("2027-05-20T00:00:00+07:00")


def response(items, **fields):
    return {"data": {"items": items, **fields}, "meta": {"correlationId": "turn-1"}}


def doctor(number):
    return {
        "id": str(UUID(int=number)),
        "departmentId": str(DEP),
        "displayName": f"BS {number}",
        "status": "ACTIVE",
    }


def run(handler, action):
    async def execute():
        async with httpx.AsyncClient(
            base_url="http://catalog.test", transport=httpx.MockTransport(handler)
        ) as http:
            return await action(CatalogClient(http, "turn-1"))

    return asyncio.run(execute())


def test_read_all_public_catalog_operations(service_item, validate_response):
    def handler(request):
        assert (
            request.method == "GET" and request.headers["X-Correlation-ID"] == "turn-1"
        )
        assert "authorization" not in request.headers
        params = dict(request.url.params)
        if request.url.path == "/api/v1/departments":
            assert not params
            item = {"id": str(DEP), "status": "ACTIVE", "name": "Mắt", "code": "EYE"}
            payload = response(
                [item, {**item, "id": str(UUID(int=99)), "status": "INACTIVE"}]
            )
        elif request.url.path == "/api/v1/doctors":
            page = int(params["page"])
            assert params == {"page": str(page), "limit": "2", "departmentId": str(DEP)}
            payload = response(
                {1: [doctor(1), doctor(2)], 2: [doctor(3)]}[page], total=3
            )
        else:
            assert request.url.path == "/api/v1/medical-services"
            assert params == {"at": AT.isoformat(), "departmentId": str(DEP)}
            payload = response([service_item(0), service_item(None, service=8)])
        validate_response("catalog", request.url.path, payload)
        return httpx.Response(200, json=payload)

    async def action(client):
        assert [d.id for d in await client.departments()] == [DEP]
        assert [d.display_name for d in await client.doctors(DEP, limit=2)] == [
            "BS 1",
            "BS 2",
            "BS 3",
        ]
        free, unpriced = await client.services(DEP, at=AT)
        assert free.price.amount_vnd == 0 and unpriced.price is None

    run(handler, action)


@pytest.mark.parametrize(
    "failure",
    ["timeout", "server", "duplicate", "empty", "changed", "bad_json", "department"],
)
def test_do_not_release_partial_doctor_lists(failure):
    def handler(request):
        if request.url.params["page"] == "1":
            return httpx.Response(200, json=response([doctor(1)], total=2))
        if failure == "timeout":
            raise httpx.ReadTimeout("simulate")
        if failure == "server":
            return httpx.Response(503)
        if failure == "bad_json":
            return httpx.Response(200, content=b"not json")
        item = doctor(1 if failure == "duplicate" else 2)
        if failure == "department":
            item["departmentId"] = str(UUID(int=8))
        return httpx.Response(
            200,
            json=response(
                [] if failure == "empty" else [item],
                total=3 if failure == "changed" else 2,
            ),
        )

    with pytest.raises(CatalogUnavailable):
        run(handler, lambda c: c.doctors(DEP, limit=1))


def test_empty_doctor_list_is_not_an_outage():
    assert (
        run(
            lambda _: httpx.Response(200, json=response([], total=0)),
            lambda c: c.doctors(DEP),
        )
        == []
    )


@pytest.mark.parametrize(
    "key,bad",
    [
        ("itemId", str(UUID(int=8))),
        ("amountVnd", True),
        ("amountVnd", "100"),
        ("amountVnd", -1),
        ("effectiveTo", AT.isoformat()),
        ("itemType", "LAB"),
    ],
)
def test_malformed_or_expired_price_rejected(service_item, key, bad):
    item = service_item()
    item["price"][key] = bad
    with pytest.raises(CatalogUnavailable):
        run(
            lambda _: httpx.Response(200, json=response([item])),
            lambda c: c.services(DEP, at=AT),
        )


def test_requires_pricing_instant_and_valid_page_size():
    with pytest.raises(ValueError):
        run(None, lambda c: c.services(DEP, at=AT.replace(tzinfo=None)))
    with pytest.raises(ValueError):
        run(None, lambda c: c.doctors(DEP, limit=101))
