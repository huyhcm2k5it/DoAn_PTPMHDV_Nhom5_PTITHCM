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
