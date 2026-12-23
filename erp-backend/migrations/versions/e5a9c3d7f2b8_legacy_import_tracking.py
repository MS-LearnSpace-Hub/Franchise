"""Tracking tables for one-time imports from an older system's backup.

legacy_import_runs : one row per finished import (which file, which school, totals)
legacy_import_map  : old id -> new id for every imported master/transaction row

Revision ID: e5a9c3d7f2b8
Revises: d4f8b2c6e1a7
"""
from alembic import op
import sqlalchemy as sa

revision = 'e5a9c3d7f2b8'
down_revision = 'd4f8b2c6e1a7'
branch_labels = None
depends_on = None


def _has_table(name):
    return name in sa.inspect(op.get_bind()).get_table_names()


def upgrade():
    if not _has_table('legacy_import_runs'):
        op.create_table(
            'legacy_import_runs',
            sa.Column('id', sa.Integer, primary_key=True, autoincrement=True),
            sa.Column('school_id', sa.Integer, sa.ForeignKey('schools.id', ondelete='CASCADE'), nullable=False),
            sa.Column('source', sa.String(50), nullable=False),
            sa.Column('file_name', sa.String(255)),
            sa.Column('file_sha256', sa.String(64)),
            sa.Column('skipped_branches', sa.String(500)),
            sa.Column('summary', sa.Text),
            sa.Column('imported_by', sa.Integer),
            sa.Column('started_at', sa.DateTime),
            sa.Column('finished_at', sa.DateTime),
            sa.UniqueConstraint('school_id', 'source', name='uq_legacy_import_run_school_source'),
        )
    if not _has_table('legacy_import_map'):
        op.create_table(
            'legacy_import_map',
            sa.Column('id', sa.BigInteger, primary_key=True, autoincrement=True),
            sa.Column('run_id', sa.Integer, sa.ForeignKey('legacy_import_runs.id', ondelete='CASCADE'), nullable=False),
            sa.Column('table_name', sa.String(64), nullable=False),
            sa.Column('old_id', sa.BigInteger, nullable=False),
            sa.Column('new_id', sa.BigInteger, nullable=False),
            sa.UniqueConstraint('run_id', 'table_name', 'old_id', name='uq_legacy_import_map_old'),
            sa.Index('ix_legacy_import_map_new', 'table_name', 'new_id'),
        )


def downgrade():
    if _has_table('legacy_import_map'):
        op.drop_table('legacy_import_map')
    if _has_table('legacy_import_runs'):
        op.drop_table('legacy_import_runs')
