"""grade_scales: add subject_id, scale_for, subject_key; new unique rule

Revision ID: d7a2f5b8c1e9
Revises: c4e8a1f2d9b3
Create Date: 2026-11-21
"""
from alembic import op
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

    op.drop_constraint('uq_grade_scale_context', 'grade_scales', type_='unique')
    op.create_unique_constraint(
        'uq_grade_scale_context', 'grade_scales',
        ['academic_year', 'branch', 'class_id', 'total_marks', 'scale_for', 'subject_key'])
    op.create_index('idx_grade_scales_subject', 'grade_scales', ['subject_id'])


def downgrade():
    bind = op.get_bind()
    count = bind.execute(sa.text(
        "SELECT COUNT(*) FROM grade_scales "
        "WHERE subject_id IS NOT NULL OR scale_for <> 'SUBJECT'"
    )).scalar()
    if count:
        raise RuntimeError(
            f"{count} subject-specific or group-total grade scale(s) exist. "
            "Delete them in the Grade Scale screen before downgrading."
        )
    op.drop_index('idx_grade_scales_subject', table_name='grade_scales')
    op.drop_constraint('uq_grade_scale_context', 'grade_scales', type_='unique')
    op.create_unique_constraint(
        'uq_grade_scale_context', 'grade_scales',
        ['academic_year', 'branch', 'class_id', 'total_marks'])
    op.drop_column('grade_scales', 'subject_key')
    op.drop_column('grade_scales', 'scale_for')
    op.drop_column('grade_scales', 'subject_id')