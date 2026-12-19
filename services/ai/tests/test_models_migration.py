import pytest
import sqlalchemy as sa
from conftest import migrate

TABLES = {
    "dataset_versions",
    "dataset_samples",
    "model_versions",
    "model_parameters",
    "model_metrics",
}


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
