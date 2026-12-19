"""Chat sessions and immutable turn receipts."""

from alembic import op

revision = "001"
down_revision = None


def upgrade():
    op.execute("""
    CREATE TABLE chat_sessions (
        session_id uuid PRIMARY KEY,
        owner_id uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL CHECK(expires_at > created_at),
        context_version bigint NOT NULL DEFAULT 0 CHECK(context_version >= 0)
    )""")
    op.create_index("ix_chat_expiry", "chat_sessions", ["expires_at"])
    op.create_index("ix_chat_owner", "chat_sessions", ["owner_id"])
    op.execute("""
    CREATE TABLE chat_session_slots (
        session_id uuid PRIMARY KEY REFERENCES chat_sessions ON DELETE CASCADE,
        slots jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(slots)='object'),
        pending_department uuid,
        pending_suggestion uuid
    )""")
    op.execute("""
    CREATE TABLE chat_messages (
        message_id uuid PRIMARY KEY,
        session_id uuid NOT NULL REFERENCES chat_sessions ON DELETE CASCADE,
        request_id uuid NOT NULL,
        context_version bigint NOT NULL CHECK(context_version>0),
        request jsonb NOT NULL,
        response jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(session_id, request_id),
        UNIQUE(session_id, context_version),
        UNIQUE(session_id, message_id)
    )""")
    op.execute("""
    CREATE TABLE chat_suggestions (
        suggestion_id uuid PRIMARY KEY,
        session_id uuid NOT NULL,
        message_id uuid NOT NULL,
        position smallint NOT NULL CHECK(position BETWEEN 1 AND 3),
        slot_id uuid NOT NULL,
        price bigint NOT NULL CHECK(price>=0),
        card jsonb NOT NULL,
        expires_at timestamptz NOT NULL,
        active boolean NOT NULL DEFAULT true,
        FOREIGN KEY(session_id,message_id) REFERENCES chat_messages(session_id,message_id) ON DELETE CASCADE,
        UNIQUE(message_id,position),
        UNIQUE(message_id,slot_id)
    )""")
    op.execute(
        "CREATE INDEX ix_chat_active ON chat_suggestions(session_id) WHERE active"
    )


def downgrade():
    for table in (
        "chat_suggestions",
        "chat_messages",
        "chat_session_slots",
        "chat_sessions",
    ):
        op.drop_table(table)
