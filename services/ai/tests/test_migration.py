import pytest
from alembic.config import Config
from sqlalchemy import inspect
from sqlalchemy.exc import IntegrityError

from alembic import command


def test_roundtrip_and_rollback(chat_db):
    with chat_db.begin() as c:
        cfg = Config("alembic.ini")
        cfg.attributes["connection"] = c
        command.downgrade(cfg, "base")
        assert not inspect(c).has_table("chat_sessions")
        command.upgrade(cfg, "001")
        assert set(inspect(c).get_table_names()) == {
            "chat_sessions",
            "chat_messages",
            "chat_session_slots",
            "chat_suggestions",
            "alembic_version",
        }
    with pytest.raises(IntegrityError), chat_db.begin() as c:
        c.exec_driver_sql(
            "INSERT INTO chat_sessions(session_id,owner_id,expires_at) VALUES(gen_random_uuid(),gen_random_uuid(),now()+interval '1 hour')"
        )
        c.exec_driver_sql(
            "INSERT INTO chat_session_slots(session_id) VALUES(gen_random_uuid())"
        )
    with chat_db.begin() as c:
        assert c.exec_driver_sql("SELECT count(*) FROM chat_sessions").scalar() == 0


def test_existing_slots_survive_upgrade_downgrade(chat_db):
    cfg = Config("alembic.ini")
    with chat_db.begin() as c:
        cfg.attributes["connection"] = c
        command.downgrade(cfg, "001")
        c.exec_driver_sql("""WITH new AS (INSERT INTO chat_sessions(session_id,owner_id,expires_at) VALUES(gen_random_uuid(),gen_random_uuid(),now()+interval '1 hour') RETURNING session_id)
        INSERT INTO chat_session_slots(session_id,slots) SELECT session_id,'{"priority":"earliest"}' FROM new""")
        command.upgrade(cfg, "001a")
        assert (
            c.exec_driver_sql(
                "SELECT dialogue_context FROM chat_session_slots"
            ).scalar_one()
            == {}
        )
        command.downgrade(cfg, "001")
        assert c.exec_driver_sql(
            "SELECT slots FROM chat_session_slots"
        ).scalar_one() == {"priority": "earliest"}
        command.upgrade(cfg, "001a")


def test_chat_and_models_share_one_migration_chain(isolated_db):
    cfg = Config("alembic.ini")
    with isolated_db.begin() as c:
        cfg.attributes["connection"] = c
        command.upgrade(cfg, "001a")
        chat_tables = set(inspect(c).get_table_names())
        session = c.exec_driver_sql(
            "INSERT INTO chat_sessions(session_id,owner_id,expires_at) VALUES(gen_random_uuid(),gen_random_uuid(),now()+interval '1 hour') RETURNING session_id"
        ).scalar_one()
        models = {
            "dataset_versions",
            "dataset_samples",
            "model_versions",
            "model_parameters",
            "model_metrics",
        }
        command.upgrade(cfg, "head")
        assert models <= set(inspect(c).get_table_names())
        command.downgrade(cfg, "001a")
        assert set(inspect(c).get_table_names()) == chat_tables
        assert (
            c.exec_driver_sql("SELECT session_id FROM chat_sessions").scalar_one()
            == session
        )
        command.upgrade(cfg, "head")
        command.downgrade(cfg, "base")
        assert set(inspect(c).get_table_names()) == {"alembic_version"}
