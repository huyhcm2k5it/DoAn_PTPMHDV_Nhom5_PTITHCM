"""Track reviewed datasets, released intent classifiers and measurements."""

import sqlalchemy as sa

from alembic import op

revision = "003_models"
down_revision = "002_content"
branch_labels = None
depends_on = None


def created_at():
    return sa.Column(
        "created_at",
        sa.DateTime(timezone=True),
        server_default=sa.func.now(),
        nullable=False,
    )


def model_fk():
    return sa.Column(
        "model_version",
        sa.String(64),
        sa.ForeignKey("model_versions.version"),
        primary_key=True,
    )


def upgrade():
    op.create_table(
        "dataset_versions",
        sa.Column("version", sa.String(64), primary_key=True),
        sa.Column("dataset_sha256", sa.String(64), nullable=False),
        sa.Column("split_sha256", sa.String(64), nullable=False),
        created_at(),
        sa.UniqueConstraint("dataset_sha256", "split_sha256", name="uq_dataset_split"),
    )
    op.create_table(
        "dataset_samples",
        sa.Column(
            "dataset_version",
            sa.String(64),
            sa.ForeignKey("dataset_versions.version"),
            primary_key=True,
        ),
        sa.Column("sample_id", sa.String(128), primary_key=True),
        sa.Column("group_id", sa.String(128), nullable=False),
        sa.Column("intent", sa.String(32), nullable=False),
        sa.Column("source", sa.String(128), nullable=False),
        sa.Column("partition", sa.String(16), nullable=False),
        sa.CheckConstraint(
            "partition IN ('train','validation','test')", name="ck_dataset_partition"
        ),
    )
    op.create_table(
        "model_versions",
        sa.Column("version", sa.String(64), primary_key=True),
        sa.Column(
            "dataset_version",
            sa.String(64),
            sa.ForeignKey("dataset_versions.version"),
            nullable=False,
        ),
        sa.Column("classifier", sa.String(2), nullable=False),
        sa.Column("artifact_sha256", sa.String(64), nullable=False),
        sa.Column("selection_sha256", sa.String(64), nullable=False),
        sa.Column("rules_version", sa.String(128), nullable=False),
        sa.Column("faq_version", sa.String(128), nullable=False),
        sa.Column("active", sa.Boolean, nullable=False, server_default=sa.false()),
        created_at(),
        sa.CheckConstraint(
            "classifier IN ('M1','M2','M3')", name="ck_model_classifier"
        ),
    )
    op.create_index(
        "uq_active_intent",
        "model_versions",
        ["active"],
        unique=True,
        postgresql_where=sa.text("active"),
        sqlite_where=sa.text("active"),
    )
    op.create_table(
        "model_parameters",
        model_fk(),
        sa.Column("name", sa.String(64), primary_key=True),
        sa.Column("value_json", sa.Text, nullable=False),
    )
    op.create_table(
        "model_metrics",
        model_fk(),
        sa.Column("evaluation", sa.String(32), primary_key=True),
        sa.Column("name", sa.String(64), primary_key=True),
        sa.Column("value", sa.Float, nullable=False),
        sa.CheckConstraint(
            "name <> 'macro_f1' OR value BETWEEN 0 AND 1", name="ck_macro_f1"
        ),
    )


def downgrade():
    op.drop_table("model_metrics")
    op.drop_table("model_parameters")
    op.drop_index("uq_active_intent", table_name="model_versions")
    op.drop_table("model_versions")
    op.drop_table("dataset_samples")
    op.drop_table("dataset_versions")
