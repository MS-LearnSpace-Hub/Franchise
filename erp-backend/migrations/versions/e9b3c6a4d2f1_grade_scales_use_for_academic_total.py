"""grade_scales: add use_for_academic_total flag

Revision ID: e9b3c6a4d2f1
Revises: d7a2f5b8c1e9
Create Date: 2026-11-30
"""
from alembic import op
import sqlalchemy as sa

revision = 'e9b3c6a4d2f1'
down_revision = 'd7a2f5b8c1e9'
branch_labels = None
depends_on = None


def upgrade():
    # Additive and defaults to 0, so existing scales are untouched and none are ticked.
    op.add_column('grade_scales', sa.Column(
        'use_for_academic_total', sa.Boolean(), nullable=False,
        server_default=sa.text('0')))


def downgrade():
    # Old code ignores this column, so dropping it only loses the ticks.
    op.drop_column('grade_scales', 'use_for_academic_total')