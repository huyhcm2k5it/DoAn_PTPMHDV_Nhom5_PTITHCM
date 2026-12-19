"""Operator commands for trusted model bundles. Application credentials come from the environment."""

import argparse
import os
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError

from app.ml.registry import Dependencies, Registry


def from_environment() -> Registry:
    url = make_url(os.environ["DATABASE_URL"])
    if url.get_backend_name() != "postgresql" or url.database != "ai_db":
        raise ValueError("Expected AI PostgreSQL database")
    if url.query.get("sslmode") not in {"require", "verify-ca", "verify-full"}:
        raise ValueError("Missing PostgreSQL TLS mode")
    engine = create_engine(
        url.set(drivername="postgresql+psycopg"),
        hide_parameters=True,
        connect_args={"connect_timeout": 5, "prepare_threshold": None},
        pool_pre_ping=True,
    )
    return Registry(engine, Path(os.getenv("AI_RELEASE_DIR", "artifacts/releases")))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["publish", "activate", "rollback"])
    parser.add_argument("version")
    parser.add_argument("--dataset")
    parser.add_argument("--source", type=Path, default=Path("artifacts/team"))
    parser.add_argument("--rules", required=True)
    parser.add_argument("--faq", required=True)
    parser.add_argument("--encoder")
    args = parser.parse_args()
    deps = Dependencies(args.rules, args.faq, args.encoder)
    if args.command == "publish" and not args.dataset:
        parser.error("Provide --dataset for a new release")
    try:
        registry = from_environment()
        if args.command == "publish":
            registry.publish(args.source, args.version, args.dataset, deps)
        else:
            registry.activate(args.version, deps)
    except (LookupError, ValueError, OSError, SQLAlchemyError) as exc:
        parser.error(
            f"{type(exc).__name__}: check database, release integrity and dependency versions"
        )
    print(f"{args.command} {args.version} OK")


if __name__ == "__main__":
    main()
