import json
from pathlib import Path
from uuid import UUID

import pytest
from jsonschema import Draft202012Validator, FormatChecker


@pytest.fixture(scope="session")
def validate_response():
    http = Path(__file__).resolve().parents[3] / "contracts/http"

    def check(service, path, payload):
        spec = json.loads(
            (http / f"{service}.openapi.json").read_text(encoding="utf-8-sig")
        )
        op = spec["paths"][path]["get"]
        schema = op["responses"]["200"]["content"]["application/json"]["schema"]
        Draft202012Validator(
            {**schema, "components": spec["components"]}, format_checker=FormatChecker()
        ).validate(payload)

    return check


@pytest.fixture
def service_item():
    def build(price=280000, *, service=7, department=5):
        item_id = str(UUID(int=service))
        return {
            "id": item_id,
            "departmentId": str(UUID(int=department)),
            "code": "EYE",
            "name": "Khám mắt",
            "status": "ACTIVE",
            "price": None
            if price is None
            else {
                "priceVersionId": str(UUID(int=42)),
                "revision": 1,
                "itemId": item_id,
                "itemType": "EXAM",
                "amountVnd": price,
                "effectiveFrom": "2027-05-20T00:00:00+07:00",
                "effectiveTo": "2027-06-01T00:00:00+07:00",
            },
        }

    return build
