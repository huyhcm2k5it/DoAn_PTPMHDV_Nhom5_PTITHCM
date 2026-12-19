import importlib.util
import os
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations

TABLES = {
    "dataset_versions",
    "dataset_samples",
    "model_versions",
    "model_parameters",
    "model_metrics",
}


def revision():
    path = Path(__file__).resolve().parents[1] / "alembic/versions/003_models.py"
    spec = importlib.util.spec_from_file_location("models_revision", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert (module.revision, module.down_revision) == ("003_models", "002_content")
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
        from uuid import uuid4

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


def test_upgrade_downgrade_restores_previous_schema(db_engine):
    with db_engine.begin() as conn:
        conn.execute(sa.text("CREATE TABLE predecessor (id INTEGER PRIMARY KEY)"))
        for _ in range(2):
            migrate(conn, "upgrade")
            assert set(sa.inspect(conn).get_table_names()) == TABLES | {"predecessor"}
            migrate(conn, "downgrade")
            assert sa.inspect(conn).get_table_names() == ["predecessor"]


def test_reject_duplicate_active_models_or_invalid_data(db_engine):
    with db_engine.begin() as conn:
        migrate(conn, "upgrade")
        tables = sa.MetaData()
        tables.reflect(conn)
        datasets, samples, models, metrics = (
            tables.tables[n]
            for n in [
                "dataset_versions",
                "dataset_samples",
                "model_versions",
                "model_metrics",
            ]
        )
        conn.execute(
            datasets.insert(),
            {"version": "d1", "dataset_sha256": "a" * 64, "split_sha256": "b" * 64},
        )
        row = {
            "dataset_version": "d1",
            "classifier": "M2",
            "artifact_sha256": "c" * 64,
            "selection_sha256": "d" * 64,
            "rules_version": "r1",
            "faq_version": "f1",
            "active": True,
        }
        conn.execute(models.insert(), dict(row, version="v1"))
        for statement in (
            models.insert().values(**row, version="v2"),
            metrics.insert().values(
                model_version="v1", evaluation="test", name="macro_f1", value=1.1
            ),
            metrics.insert().values(
                model_version="missing", evaluation="test", name="macro_f1", value=0.9
            ),
            samples.insert().values(
                dataset_version="d1",
                sample_id="1",
                group_id="A",
                intent="ASK_PRICE",
                source="team",
                partition="bad",
            ),
        ):
            with pytest.raises(sa.exc.IntegrityError), conn.begin_nested():
                conn.execute(statement)
        conn.execute(models.insert(), dict(row, version="v2", active=False))
