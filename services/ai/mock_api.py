"""Local fixture replay for Web development. Never mounted by app.main."""

import json
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

EXAMPLES = Path(__file__).resolve().parents[2] / "contracts/http/ai-examples"
CASES = [
    case
    for filename in ("conversation.json", "edge-cases.json")
    for case in json.loads((EXAMPLES / filename).read_text(encoding="utf-8"))
]

app = FastAPI(title="HQH Care AI · Local fixture replay", openapi_url=None)


@app.post("/api/v1/chat/sessions")
@app.post("/api/v1/chat/sessions/{id}/messages")
@app.post("/api/v1/chat/feedback")
async def replay(request: Request) -> JSONResponse:
    path = request.url.path.removeprefix("/api/v1")
    try:
        body = await request.json()
    except (ValueError, UnicodeError):
        body = None

    for case in CASES:
        if path == case["path"] and body == case["body"]:
            return JSONResponse(case["response"], status_code=case["status"])

    return JSONResponse(
        {
            "error": {
                "code": "MOCK_CASE_NOT_FOUND",
                "message": "Use the exact path and body from the example files.",
            },
            "meta": {"correlationId": "local-fixture"},
        },
        status_code=422,
    )
