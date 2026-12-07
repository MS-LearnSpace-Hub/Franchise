"""add Non-Scholastic to subjectmaster.subject_type

Revision ID: c4e8a1f2d9b3
Revises: b7023a69ca45
Create Date: 2026-11-21
"""
from alembic import op
import sqlalchemy as sa

revision = 'c4e8a1f2d9b3'
down_revision = 'b7023a69ca45'
branch_labels = None
depends_on = None


def upgrade():
    op.alter_column(
        'subjectmaster', 'subject_type',
        existing_type=sa.Enum('Deeniyath', 'Academic'),
        type_=sa.Enum('Deeniyath', 'Academic', 'Non-Scholastic'),
        existing_nullable=True,
    )


def downgrade():
    bind = op.get_bind()
    count = bind.execute(sa.text(
        "SELECT COUNT(*) FROM subjectmaster WHERE subject_type = 'Non-Scholastic'"
    )).scalar()
    if count:
        raise RuntimeError(
            f"{count} subject(s) are Non-Scholastic. Reclassify or delete them "
            "in Subject Master before downgrading."
        )
    op.alter_column(
        'subjectmaster', 'subject_type',
        existing_type=sa.Enum('Deeniyath', 'Academic', 'Non-Scholastic'),
        type_=sa.Enum('Deeniyath', 'Academic'),
        existing_nullable=True,
    )