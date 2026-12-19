import pytest
from httpx import ASGITransport, AsyncClient

import mock_api
from app.main import app, create_app
from app.schemas import Error, Health
from app.settings import Settings

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


def client(asgi):
    return AsyncClient(transport=ASGITransport(app=asgi), base_url="http://test")


async def test_no_model_and_no_mock_routes_in_real_app():
    async with client(app) as http:
        result = await http.get("/ai/health")
        assert result.status_code == 503
        assert Error.model_validate(result.json()).error.code == "AI_NOT_READY"
        assert (await http.post("/api/v1/chat/sessions")).status_code == 404
        assert (await http.post("/chat/sessions")).status_code == 404
        assert (await http.get("/admin/models")).status_code == 404


async def test_health_tracks_readiness_and_docs_can_be_disabled():
    ready = False
    service = create_app(Settings(docs_enabled=False), readiness=lambda: ready)
    async with client(service) as http:
        assert (await http.get("/docs")).status_code == 404
        assert (await http.get("/openapi.json")).status_code == 404
        assert (await http.get("/ai/health")).status_code == 503
        ready = True
        result = await http.get("/ai/health")
        assert result.status_code == 200
        assert Health.model_validate(result.json()).status == "READY"
        ready = False
        assert (await http.get("/ai/health")).status_code == 503


async def test_dependency_timeout_is_not_exposed():
    def probe():
        raise TimeoutError("private service location")

    async with client(create_app(readiness=probe)) as http:
        response = await http.get("/ai/health")
        assert response.status_code == 503
        assert "private service location" not in response.text
        assert Error.model_validate(response.json()).error.code == "AI_NOT_READY"


@pytest.mark.parametrize("case", mock_api.CASES, ids=lambda case: case["name"])
async def test_mock_replays_exact_examples(case):
    async with client(mock_api.app) as http:
        for _ in range(2):
            response = await http.post("/api/v1" + case["path"], json=case["body"])
            assert response.status_code == case["status"]
            assert response.json() == case["response"]


async def test_mock_rejects_unknown_input():
    async with client(mock_api.app) as http:
        response = await http.post("/api/v1/chat/sessions", json={"unexpected": True})
        assert response.status_code == 422
        assert Error.model_validate(response.json()).error.code == "MOCK_CASE_NOT_FOUND"
        assert (await http.get("/admin/models")).status_code == 404
