"""Opt-in read-only smoke against the isolated gateway and demo model."""

import asyncio
import os
import time
from datetime import date
from pathlib import Path
from uuid import UUID, uuid4

import httpx
import psutil
import pytest

from app.api.chat import ChatService
from app.db.sessions import Sessions
from app.dialogue.runtime import dialogue
from app.main import create_app
from app.nlu.intent import load_intent


@pytest.mark.skipif(
    not os.getenv("AI_LOCAL_SLOT_DATE"), reason="needs isolated demo stack"
)
def test_local_gateway(chat_db):
    day = date.fromisoformat(os.environ["AI_LOCAL_SLOT_DATE"])
    model = load_intent(
        Path(os.getenv("AI_LOCAL_MODEL", "artifacts/demo")), candidate="M2", demo=True
    )

    async def scenario():
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1:18080", trust_env=False
        ) as http:

            async def patient(token):
                session = await http.get(
                    "/api/v1/auth/session", headers={"Authorization": f"Bearer {token}"}
                )
                assert session.status_code == 200
                data = session.json()["data"]
                assert data["actorType"] == "PATIENT"
                return UUID(data["userId"])

            fsm = dialogue(model, "M2-demo", http, http, "Local fixture")
            service = ChatService(Sessions(chat_db), patient, fsm)
            app = create_app(chat_service=service)
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://ai.test",
                headers={
                    "Authorization": "Bearer " + os.environ["AI_LOCAL_PATIENT_TOKEN"]
                },
            ) as web:
                session = await web.post("/chat/sessions", json={"locale": "vi-VN"})
                assert session.status_code == 201
                route = "/chat/sessions/" + session.json()["session_id"] + "/messages"

                async def turn(version, text, status=200, **extras):
                    body = {
                        "locale": "vi-VN",
                        "text": text,
                        "context_version": version,
                        "request_id": str(uuid4()),
                        **extras,
                    }
                    response = await web.post(route, json=body)
                    assert response.status_code == status, response.text
                    if status == 200:
                        assert (
                            await web.post(route, json=body)
                        ).json() == response.json()
                    return response.json()

                initial = await turn(
                    0, f"Tìm lịch khám nội tổng quát ngày {day:%d/%m/%Y}"
                )
                assert initial["action"] == "PRESENT_OPTIONS", initial
                assert len(initial["cards"]) == 3
                updated = await turn(1, "Sau 9h")
                assert updated["cards"][0]["slot_id"] == initial["cards"][1]["slot_id"]
                stale = await turn(
                    2,
                    "Chọn lịch đầu tiên",
                    409,
                    suggestion_id=initial["cards"][0]["suggestion_id"],
                )
                assert stale["error"]["code"] == "STALE_SUGGESTION"
                picked = await turn(2, "Chọn lịch thứ hai")
                assert picked["action"] == "HANDOFF" and picked["cards"] == [
                    updated["cards"][1]
                ]
                assert picked["slots"]["selection_index"] == 2
                assert picked["cards"][0]["price"] == 150000
                again = await turn(
                    3,
                    "Chọn lịch đầu tiên",
                    409,
                    suggestion_id=picked["cards"][0]["suggestion_id"],
                )
                assert again["error"]["code"] == "STALE_SUGGESTION"

                if os.getenv("AI_LOCAL_BENCHMARK") == "1":
                    proc = psutil.Process()
                    elapsed = []
                    peak = 0
                    for i in range(220):
                        body = {
                            "locale": "vi-VN",
                            "text": f"Tìm lịch khám nội tổng quát ngày {day:%d/%m/%Y}",
                            "context_version": 3 + i,
                            "request_id": str(uuid4()),
                        }
                        started = time.perf_counter()
                        result = await web.post(route, json=body)
                        duration = time.perf_counter() - started
                        assert result.status_code == 200, result.text
                        assert result.json()["action"] == "PRESENT_OPTIONS", result.text
                        if i >= 20:
                            elapsed.append(duration)
                        memory = proc.memory_info()
                        peak = max(peak, getattr(memory, "peak_wset", memory.rss))
                    print(
                        f"Local ASGI p95={sorted(elapsed)[189]:.3f}s, RSS peak={peak / 1e6:.1f} MB, sample={len(elapsed)}"
                    )

    asyncio.run(scenario())
