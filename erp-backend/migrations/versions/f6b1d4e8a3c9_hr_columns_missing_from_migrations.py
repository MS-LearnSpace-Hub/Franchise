"""HR columns that the models use but no migration ever created.

department_master.department_short_code / department_numeric_code were only added
by scripts/apply_hr_schema.py, and attendance_head.source by no script at all, so
a database built from migrations alone could not save a department or read the
staff attendance summary. Each column is added only when it is missing.

Revision ID: f6b1d4e8a3c9
Revises: e5a9c3d7f2b8
"""
from alembic import op
import sqlalchemy as sa

revision = 'f6b1d4e8a3c9'
down_revision = 'e5a9c3d7f2b8'
branch_labels = None
depends_on = None


def _missing(table, column):
    insp = sa.inspect(op.get_bind())
    if table not in insp.get_table_names():
        return False
    return column not in {c['name'] for c in insp.get_columns(table)}


def upgrade():
    if _missing('department_master', 'department_short_code'):
        op.add_column('department_master', sa.Column('department_short_code', sa.String(10), nullable=True))
    if _missing('department_master', 'department_numeric_code'):
        op.add_column('department_master', sa.Column('department_numeric_code', sa.String(10), nullable=True))
    if _missing('attendance_head', 'source'):
        op.add_column('attendance_head', sa.Column(
            'source', sa.Enum('PAYTIME', 'MANUAL', 'MOBILE_APP', 'IMPORT', 'API'),
            nullable=True, server_default='PAYTIME'))


def downgrade():
    # Columns may have existed before this revision (added by hand); they are kept.
    pass
