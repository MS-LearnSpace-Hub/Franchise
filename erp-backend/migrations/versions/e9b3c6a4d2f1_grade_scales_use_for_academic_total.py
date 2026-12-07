"""grade_scales: add use_for_academic_total flag

Revision ID: e9b3c6a4d2f1
Revises: d7a2f5b8c1e9
Create Date: 2026-11-30
"""
from alembic import context, op
import sqlalchemy as sa

revision = 'e9b3c6a4d2f1'
down_revision = 'd7a2f5b8c1e9'
branch_labels = None
depends_on = None


def _targeted_downgrade_revs():
    """Return revision IDs included in the active Alembic downgrade run."""
    ctx = context.get_context()
    if ctx.as_sql or ctx._migrations_fn is None:
        return set()
    return {
        step.revision.revision
        for step in ctx._migrations_fn(ctx.get_current_heads(), ctx)
    }


def upgrade():
    # Additive and defaults to 0, so existing scales are untouched and none are ticked.
    op.add_column('grade_scales', sa.Column(
        'use_for_academic_total', sa.Boolean(), nullable=False,
        server_default=sa.text('0')))


def downgrade():
    # Preflight downstream revisions before dropping use_for_academic_total so a
    # multi-revision rollback does not lose ticks and then abort on d7/c4.
    target_revs = _targeted_downgrade_revs()
    bind = op.get_bind()
    if 'd7a2f5b8c1e9' in target_revs:
        count = bind.execute(sa.text(
            "SELECT COUNT(*) FROM grade_scales "
            "WHERE subject_id IS NOT NULL OR scale_for <> 'SUBJECT'"
        )).scalar()
        if count:
            raise RuntimeError(
                f"{count} subject-specific or group-total grade scale(s) exist. "
                "Delete them in the Grade Scale screen before downgrading."
            )
    if 'c4e8a1f2d9b3' in target_revs:
        count = bind.execute(sa.text(
            "SELECT COUNT(*) FROM subjectmaster WHERE subject_type = 'Non-Scholastic'"
        )).scalar()
        if count:
            raise RuntimeError(
                f"{count} subject(s) are Non-Scholastic. Reclassify or delete them "
                "in Subject Master before downgrading."
            )

    # Old code ignores this column, so dropping it only loses the ticks.
    op.drop_column('grade_scales', 'use_for_academic_total')