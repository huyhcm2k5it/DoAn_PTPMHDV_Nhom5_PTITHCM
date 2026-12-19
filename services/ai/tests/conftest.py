import importlib.util
import json
import os
import sys
from pathlib import Path
from types import ModuleType
from uuid import UUID, uuid4

import numpy as np
import pytest
import sqlalchemy as sa
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.operations import Operations
from jsonschema import Draft202012Validator, FormatChecker
from sqlalchemy import event

from alembic import command
from app.db.connection import database
from training.lock_intent import MODELS
from training.prepare import LABELS, digest, write_csv
from training.split import create_split
from training.train_intent import train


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


@pytest.fixture
def team_run(monkeypatch, tmp_path):
    # A small vocabulary repeated with distinct indices exercises real file I/O.
    rows = [
        {
            "id": f"{label}-{i}",
            "text": f"{label} {i}",
            "intent": label,
            "group_id": f"{label}-{i // 2}",
            "source": "test_fixture",
        }
        for label in LABELS
        for i in range(120)
    ]
    write_csv(tmp_path / "intents.csv", sorted(rows, key=lambda row: row["id"]))
    create_split(tmp_path, demo=False)
    (tmp_path / "test.csv").rename(tmp_path / "sealed.csv")
    encoder = ModuleType("app.ml.encoder")
    calls = []

    def encode(texts):
        calls.append(len(texts))
        return np.eye(8, 384)[[len(t) % 8 for t in texts]]

    encoder.encode = encode
    monkeypatch.setitem(sys.modules, "app.ml.encoder", encoder)
    train(tmp_path, demo=False, tune=True, encoder_version="fixture")
    assert calls == [672, 156]  # No additional calls for the other C values.
    dest = tmp_path / "tuned"
    report = dest / "validation.json"
    evidence = {
        "validation_sha256": digest(report),
        "models": {
            m: {
                "safety_passed": m == "M3",
                "api_p95_ms": 1000,
                "peak_ram_bytes": 100_000_000,
            }
            for m in MODELS
        },
    }
    return tmp_path, evidence, calls


def revision():
    path = Path(__file__).resolve().parents[1] / "alembic/versions/003_models.py"
    spec = importlib.util.spec_from_file_location("models_revision", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert (module.revision, module.down_revision) == ("003_models", "001a")
    return module


@pytest.fixture
def db_engine():
    # Never fall back to a team URL. Each PG test gets its own temporary schema.
    url = sa.engine.make_url(os.environ.get("AI_TEST_POSTGRES_URL", "sqlite://"))
    if url.get_backend_name() != "sqlite" and (
        url.drivername != "postgresql+psycopg"
        or url.host != "127.0.0.1"
        or url.database != "hqh_ai_test"
        or url.query
    ):
        pytest.fail("Use only a disposable local hqh_ai_test database")
    engine = sa.create_engine(url)
    if engine.dialect.name == "sqlite":

        @sa.event.listens_for(engine, "connect")
        def enable_fk(dbapi, _):
            dbapi.execute("PRAGMA foreign_keys=ON")
    else:
        schema = "pr5_" + uuid4().hex
        with engine.begin() as conn:
            conn.execute(sa.text(f'CREATE SCHEMA "{schema}"'))
            conn.execute(sa.text(f'SET search_path TO "{schema}"'))
    try:
        yield engine
    finally:
        if engine.dialect.name == "postgresql":
            with engine.begin() as conn:
                conn.execute(sa.text(f'DROP SCHEMA "{schema}" CASCADE'))
        engine.dispose()


def migrate(conn, operation):
    with Operations.context(MigrationContext.configure(conn)):
        getattr(revision(), operation)()


@pytest.fixture
def migrated(db_engine):
    with db_engine.begin() as conn:
        migrate(conn, "upgrade")
    return db_engine
