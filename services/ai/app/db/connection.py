"""Lazy chat database connections. Use the direct URL for DDL only."""

import os

from sqlalchemy import Engine, create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError
from sqlalchemy.pool import NullPool


def database(*, migration: bool = False, url: str | None = None) -> Engine:
    key = "DATABASE_URL_UNPOOLED" if migration else "DATABASE_URL"
    try:
        target = make_url(url or os.environ.get(key, ""))
        if (
            target.get_backend_name() not in ("postgres", "postgresql")
            or not target.host
            or not target.database
        ):
            raise ValueError
        if target.host not in {"127.0.0.1", "localhost", "::1"} and target.query.get(
            "sslmode"
        ) not in {"require", "verify-ca", "verify-full"}:
            raise ValueError
        if migration and "-pooler." in target.host:
            raise ValueError
    except (ValueError, ArgumentError):
        raise ValueError(
            f"Missing or invalid PostgreSQL configuration: {key}"
        ) from None

    pool = (
        {"poolclass": NullPool}
        if migration
        else {
            "pool_size": 4,
            "max_overflow": 0,
            "pool_timeout": 5,
            "pool_pre_ping": True,
        }
    )
    return create_engine(
        target.set(drivername="postgresql+psycopg"),
        hide_parameters=True,
        connect_args={"connect_timeout": 5, "prepare_threshold": None},
        **pool,
    )
