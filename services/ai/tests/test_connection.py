import pytest
from sqlalchemy.pool import NullPool

from app.db.connection import database


@pytest.mark.parametrize(
    "url",
    [
        "invalid",
        "sqlite:///secret",
        "postgresql://a:secret@remote/db",
        "postgresql://a:secret@x-pooler.example/db?sslmode=require",
    ],
)
def test_invalid_config_does_not_expose_password(url):
    with pytest.raises(ValueError, match="DATABASE_URL_UNPOOLED") as error:
        database(url=url, migration=True)
    assert "secret" not in str(error.value)


def test_separate_urls(monkeypatch):
    for key, host in [
        ("DATABASE_URL", "x-pooler.example"),
        ("DATABASE_URL_UNPOOLED", "x.example"),
    ]:
        monkeypatch.setenv(key, f"postgresql://{host}/db?sslmode=require")
    assert database().url.host == "x-pooler.example"
    assert isinstance(database(migration=True).pool, NullPool)
