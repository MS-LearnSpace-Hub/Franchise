"""add staff_master missing columns

Revision ID: 55a35c104ecd
Revises: 11794112ea81
Create Date: 2026-07-22 10:25:57.243270

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = '55a35c104ecd'
down_revision = '11794112ea81'
branch_labels = None
depends_on = None


def _staff_master_state():
    inspector = sa.inspect(op.get_bind())
    columns = {c['name'] for c in inspector.get_columns('staff_master')}
    indexes = {i['name'] for i in inspector.get_indexes('staff_master')}
    foreign_keys = {f['name'] for f in inspector.get_foreign_keys('staff_master')}
    return columns, indexes, foreign_keys


def upgrade():
    # Older databases got these columns by hand (scripts/alter_staff_schema.py),
    # so this revision only created the index and foreign keys and failed on a
    # database built from scratch. Each step now runs only when it is missing,
    # which makes it correct for both kinds of database.
    columns, indexes, foreign_keys = _staff_master_state()

    if 'staff_category_id' not in columns:
        op.add_column('staff_master', sa.Column('staff_category_id', sa.Integer(), nullable=True))
    if 'staff_status_id' not in columns:
        op.add_column('staff_master', sa.Column('staff_status_id', sa.Integer(), nullable=True))
    if 'employee_sequence' not in columns:
        op.add_column('staff_master', sa.Column('employee_sequence', sa.Integer(), nullable=True))
    if 'biometric_id' not in columns:
        op.add_column('staff_master', sa.Column('biometric_id', sa.String(length=20), nullable=True))

    if 'ix_staff_master_biometric_id' not in indexes:
        op.create_index('ix_staff_master_biometric_id', 'staff_master', ['biometric_id'], unique=False)

    if 'fk_staff_master_staff_category_id' not in foreign_keys:
        op.create_foreign_key(
            'fk_staff_master_staff_category_id', 'staff_master', 'staff_category_master',
            ['staff_category_id'], ['id'], ondelete='SET NULL'
        )
    if 'fk_staff_master_staff_status_id' not in foreign_keys:
        op.create_foreign_key(
            'fk_staff_master_staff_status_id', 'staff_master', 'staff_status_master',
            ['staff_status_id'], ['id'], ondelete='SET NULL'
        )


def downgrade():
    op.drop_constraint('fk_staff_master_staff_status_id', 'staff_master', type_='foreignkey')
    op.drop_constraint('fk_staff_master_staff_category_id', 'staff_master', type_='foreignkey')
    op.drop_index('ix_staff_master_biometric_id', table_name='staff_master')
