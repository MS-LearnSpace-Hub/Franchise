"""Hifz Academic tables, Hifz subject category and per-school switches

Revision ID: a1c5e7h9z2k4
Revises: e9b3c6a4d2f1
Create Date: 2026-12-21

Additive only: new nullable/defaulted columns on schools, one extra enum
value on subjectmaster.subject_type, and four new hifz tables.
"""
from alembic import op
import sqlalchemy as sa

revision = 'a1c5e7h9z2k4'
down_revision = 'e9b3c6a4d2f1'
branch_labels = None
depends_on = None


def _audit_cols():
    return [
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.Column('created_by', sa.Integer(), sa.ForeignKey('users.user_id'), nullable=True),
        sa.Column('updated_by', sa.Integer(), sa.ForeignKey('users.user_id'), nullable=True),
    ]


def upgrade():
    with op.batch_alter_table('schools') as batch:
        batch.add_column(sa.Column('hifz_enabled', sa.Boolean(), nullable=False, server_default=sa.text('0')))
        batch.add_column(sa.Column('subject_categories', sa.String(length=255), nullable=True))
        batch.add_column(sa.Column('admission_categories', sa.String(length=500), nullable=True))

    op.alter_column(
        'subjectmaster', 'subject_type',
        existing_type=sa.Enum('Deeniyath', 'Academic', 'Non-Scholastic'),
        type_=sa.Enum('Deeniyath', 'Academic', 'Non-Scholastic', 'Hifz'),
        existing_nullable=True,
    )

    op.create_table(
        'hifz_programs',
        sa.Column('id', sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column('school_id', sa.Integer(), sa.ForeignKey('schools.id', ondelete='CASCADE'), nullable=False),
        sa.Column('program_name', sa.String(length=100), nullable=False),
        sa.Column('total_months', sa.Integer(), nullable=False),
        sa.Column('total_paras', sa.Integer(), nullable=False),
        sa.Column('is_active', sa.Boolean(), nullable=True),
        *_audit_cols(),
    )
    op.create_index('ix_hifz_programs_school', 'hifz_programs', ['school_id', 'is_active'])

    op.create_table(
        'student_hifz_progress',
        sa.Column('id', sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column('student_id', sa.Integer(), sa.ForeignKey('students.student_id'), nullable=False),
        sa.Column('academic_year', sa.String(length=50), nullable=False),
        sa.Column('test_id', sa.Integer(), sa.ForeignKey('testtype.id'), nullable=True),
        sa.Column('completed_months', sa.Integer(), nullable=False),
        sa.Column('completed_paras', sa.Numeric(5, 2), nullable=False),
        sa.Column('school_id', sa.Integer(), sa.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True),
        sa.Column('branch_id', sa.Integer(), sa.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True),
        *_audit_cols(),
        sa.UniqueConstraint('student_id', 'academic_year', 'test_id', 'completed_months', name='uq_student_hifz_progress'),
    )

    op.create_table(
        'hifzrewards_master',
        sa.Column('id', sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column('school_id', sa.Integer(), sa.ForeignKey('schools.id', ondelete='CASCADE'), nullable=False),
        sa.Column('para_number', sa.String(length=100), nullable=False),
        sa.Column('days_limit', sa.Integer(), nullable=False),
        sa.Column('excellent_amount', sa.Numeric(10, 2), nullable=False),
        sa.Column('very_good_amount', sa.Numeric(10, 2), nullable=False),
        sa.Column('good_amount', sa.Numeric(10, 2), nullable=False),
        *_audit_cols(),
        sa.UniqueConstraint('school_id', 'para_number', 'days_limit', name='uq_hifz_reward_school_para_days'),
    )

    op.create_table(
        'student_hifz_rewards',
        sa.Column('id', sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column('student_id', sa.Integer(), sa.ForeignKey('students.student_id'), nullable=False),
        sa.Column('reward_rule_id', sa.Integer(), sa.ForeignKey('hifzrewards_master.id'), nullable=False),
        sa.Column('academic_year', sa.String(length=20), nullable=False),
        sa.Column('para_number', sa.String(length=100), nullable=False),
        sa.Column('no_of_days', sa.Integer(), nullable=False),
        sa.Column('performance_type', sa.Enum('Excellent', 'Very Good', 'Good'), nullable=False),
        sa.Column('days_limit_snapshot', sa.Integer(), nullable=False),
        sa.Column('is_eligible', sa.Boolean(), nullable=False),
        sa.Column('reward_amount', sa.Numeric(10, 2), nullable=False),
        sa.Column('completed_date', sa.Date(), nullable=False),
        sa.Column('school_id', sa.Integer(), sa.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True),
        sa.Column('branch_id', sa.Integer(), sa.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True),
        *_audit_cols(),
        sa.UniqueConstraint('student_id', 'academic_year', 'para_number', name='uq_student_hifz_reward_year_para'),
    )
    op.create_index('ix_student_hifz_rewards_scope', 'student_hifz_rewards', ['school_id', 'academic_year'])


def downgrade():
    bind = op.get_bind()
    count = bind.execute(sa.text(
        "SELECT COUNT(*) FROM subjectmaster WHERE subject_type = 'Hifz'"
    )).scalar()
    if count:
        raise RuntimeError(
            f"{count} subject(s) are in the Hifz category. Reclassify or delete "
            "them in Subject Master before downgrading."
        )
    op.drop_index('ix_student_hifz_rewards_scope', table_name='student_hifz_rewards')
    op.drop_table('student_hifz_rewards')
    op.drop_table('hifzrewards_master')
    op.drop_table('student_hifz_progress')
    op.drop_index('ix_hifz_programs_school', table_name='hifz_programs')
    op.drop_table('hifz_programs')
    op.alter_column(
        'subjectmaster', 'subject_type',
        existing_type=sa.Enum('Deeniyath', 'Academic', 'Non-Scholastic', 'Hifz'),
        type_=sa.Enum('Deeniyath', 'Academic', 'Non-Scholastic'),
        existing_nullable=True,
    )
    with op.batch_alter_table('schools') as batch:
        batch.drop_column('admission_categories')
        batch.drop_column('subject_categories')
        batch.drop_column('hifz_enabled')
