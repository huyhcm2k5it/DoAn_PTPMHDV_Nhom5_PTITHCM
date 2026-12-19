from alembic import context
from app.db.connection import database


def migrate(connection):
    context.configure(connection=connection)
    with context.begin_transaction():
        context.run_migrations()


external = context.config.attributes.get("connection")
if external is not None:
    migrate(external)
else:
    with database(migration=True).begin() as connection:
        migrate(connection)
