"""Keep tentative dialogue data outside confirmed public Slots."""

from alembic import op

revision = "001a"
down_revision = "001"


def upgrade():
    op.execute(
        """ALTER TABLE chat_session_slots ADD COLUMN dialogue_context jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(dialogue_context)='object')"""
    )


def downgrade():
    op.drop_column("chat_session_slots", "dialogue_context")
