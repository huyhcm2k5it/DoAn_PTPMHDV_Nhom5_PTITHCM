import json
import os
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from alembic.config import Config
from jsonschema import Draft202012Validator, FormatChecker
from sqlalchemy import event

from alembic import command
from app.db.connection import database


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


@pytest.fixture
def isolated_db():
    url = os.getenv("AI_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set AI_TEST_DATABASE_URL to run PostgreSQL integration tests")
    schema = "quan_ai_test_" + uuid4().hex
    engine = database(migration=True, url=url)
    with engine.begin() as c:
        c.exec_driver_sql(f'CREATE SCHEMA "{schema}"')

    def isolate(c):
        c.exec_driver_sql(f'SET LOCAL search_path TO "{schema}"')
        if c.exec_driver_sql("SELECT current_schema()").scalar() != schema:
            raise RuntimeError("Test schema unavailable")

    event.listen(engine, "begin", isolate)
    try:
        yield engine
    finally:
        event.remove(engine, "begin", isolate)
        with engine.begin() as c:
            c.exec_driver_sql(f'DROP SCHEMA "{schema}" CASCADE')
        engine.dispose()


@pytest.fixture
def chat_db(isolated_db):
    config = Config("alembic.ini")
    with isolated_db.begin() as c:
        config.attributes["connection"] = c
        command.upgrade(config, "001a")
    return isolated_db
