"""grade_scales: add subject_id, scale_for, subject_key; new unique rule

Revision ID: d7a2f5b8c1e9
Revises: c4e8a1f2d9b3
Create Date: 2026-11-21

Recovery notes (MySQL commits each DDL statement individually):
- upgrade(): `subject_id`, `scale_for`, and `subject_key` are added before the
  single-statement `ALTER TABLE ... DROP INDEX ..., ADD CONSTRAINT ...` swap.
  If the index swap fails/times out, the old `uq_grade_scale_context` stays
  intact, but any already-added columns remain committed; inspect
  `SHOW COLUMNS FROM grade_scales` and drop those columns (or finish the index
  swap + `idx_grade_scales_subject` manually and `alembic stamp d7a2f5b8c1e9`)
  before retrying.
- downgrade(): `idx_grade_scales_subject` is dropped before the single-statement
  index swap, and `subject_key`, `scale_for`, `subject_id` are dropped after.
  If the index swap fails, the new `uq_grade_scale_context` stays intact, but
  `idx_grade_scales_subject` is already gone (recreate it or finish manually).
  If a `drop_column` fails after the index swap, inspect remaining columns and
  drop them manually before stamping `c4e8a1f2d9b3`.
"""
from alembic import context, op
import sqlalchemy as sa

revision = 'd7a2f5b8c1e9'
down_revision = 'c4e8a1f2d9b3'
branch_labels = None
depends_on = None


def upgrade():
    # NULL subject_id = class default scale. No FK on purpose: MySQL does not
    # allow SET NULL/CASCADE FKs on the base column of a stored generated column.
    op.add_column('grade_scales', sa.Column('subject_id', sa.Integer(), nullable=True))
    op.add_column('grade_scales', sa.Column(
        'scale_for', sa.String(30), nullable=False, server_default='SUBJECT'))
    op.add_column('grade_scales', sa.Column(
        'subject_key', sa.Integer(),
        sa.Computed('COALESCE(subject_id, 0)', persisted=True)))

    bind = op.get_bind()
    if bind.dialect.name == 'mysql':
        # Combine DROP + ADD in one ALTER TABLE so MySQL keeps the old index if ADD fails.
        op.execute(sa.text(
            "ALTER TABLE grade_scales "
            "DROP INDEX uq_grade_scale_context, "
            "ADD CONSTRAINT uq_grade_scale_context UNIQUE "
            "(academic_year, branch, class_id, total_marks, scale_for, subject_key)"
        ))
    else:
        op.drop_constraint('uq_grade_scale_context', 'grade_scales', type_='unique')
        op.create_unique_constraint(
            'uq_grade_scale_context', 'grade_scales',
            ['academic_year', 'branch', 'class_id', 'total_marks', 'scale_for', 'subject_key'])
    op.create_index('idx_grade_scales_subject', 'grade_scales', ['subject_id'])


def _targeted_downgrade_revs():
    """Return revision IDs included in the active Alembic downgrade run."""
    ctx = context.get_context()
    if ctx.as_sql or ctx._migrations_fn is None:
        return set()
    return {
        step.revision.revision
        for step in ctx._migrations_fn(ctx.get_current_heads(), ctx)
    }


def downgrade():
    bind = op.get_bind()
    if not context.get_context().as_sql:
        count = bind.execute(sa.text(
            "SELECT COUNT(*) FROM grade_scales "
            "WHERE subject_id IS NOT NULL OR scale_for <> 'SUBJECT'"
        )).scalar()
        if count:
            raise RuntimeError(
                f"{count} subject-specific or group-total grade scale(s) exist. "
                "Delete them in the Grade Scale screen before downgrading."
            )
        if 'c4e8a1f2d9b3' in _targeted_downgrade_revs():
            ns_count = bind.execute(sa.text(
                "SELECT COUNT(*) FROM subjectmaster WHERE subject_type = 'Non-Scholastic'"
            )).scalar()
            if ns_count:
                raise RuntimeError(
                    f"{ns_count} subject(s) are Non-Scholastic. Reclassify or delete them "
                    "in Subject Master before downgrading."
                )
    op.drop_index('idx_grade_scales_subject', table_name='grade_scales')
    if bind.dialect.name == 'mysql':
        # Combine DROP + ADD in one ALTER TABLE so MySQL keeps the current index if ADD fails.
        op.execute(sa.text(
            "ALTER TABLE grade_scales "
            "DROP INDEX uq_grade_scale_context, "
            "ADD CONSTRAINT uq_grade_scale_context UNIQUE "
            "(academic_year, branch, class_id, total_marks)"
        ))
    else:
        op.drop_constraint('uq_grade_scale_context', 'grade_scales', type_='unique')
        op.create_unique_constraint(
            'uq_grade_scale_context', 'grade_scales',
            ['academic_year', 'branch', 'class_id', 'total_marks'])
    op.drop_column('grade_scales', 'subject_key')
    op.drop_column('grade_scales', 'scale_for')
    op.drop_column('grade_scales', 'subject_id')