"""Permissions for the screens added with the Hifz / fee ledger merge

Adds the Roles & Permissions entries for every new screen and gives them to the
SuperAdmin and Admin system roles (the same rule the first RBAC migration used).
Every other role gets them only when someone ticks them in Role Permissions.

Safe to run on a database that already has some or all of these rows.

Revision ID: c3e7a9b1d4f6
Revises: b2d6f8a0c3e5
Create Date: 2026-12-21
"""
from alembic import op
import sqlalchemy as sa

revision = "c3e7a9b1d4f6"
down_revision = "b2d6f8a0c3e5"
branch_labels = None
depends_on = None

# dashboard, module, component, code, description
NEW_PERMISSIONS = [
    ("Fees", "Fee", "Approve Concession", "fees.fee.concession-approval",
     "Approve, reject or cancel student concession requests of the same school"),
    ("Fees", "Fee", "Fee Reconciliation Audit", "fees.fee.fee-reconciliation-audit",
     "Check fee balances against the payment ledger and approve corrections"),
    ("Fees", "Fee", "Standard Due Report", "fees.fee.standard-due-report",
     "View the Standard Due tab in Fee Reports"),
    ("Fees", "Fee", "Consolidated Fee Report", "fees.fee.consolidated-fee-report",
     "View the Consolidated tab in Fee Reports"),
    ("Academics", "Hifz", "Hifz Academic", "academics.hifz.hifz-academic",
     "Access the Hifz Academic module (schools with Hifz switched on)"),
    ("Academics", "Hifz", "Hifz Target Settings", "academics.hifz.target-settings",
     "Manage Hifz target levels (paras and months)"),
    ("Academics", "Hifz", "Hifz Progress Entry", "academics.hifz.progress-entry",
     "Enter student Hifz progress"),
    ("Academics", "Hifz", "Hifz Rewards", "academics.hifz.rewards",
     "Enter and view student Hifz rewards"),
    ("Academics", "Hifz", "Hifz Reward Settings", "academics.hifz.reward-settings",
     "Manage Hifz reward rules for the school"),
    ("Academics", "Hifz", "Hifz Report Card", "academics.hifz.report-card",
     "Print the Hifz report card (Hifz template, separate from the Academics report card)"),
]


def upgrade():
    bind = op.get_bind()
    for dashboard, module, component, code, description in NEW_PERMISSIONS:
        exists = bind.execute(
            sa.text(
                "SELECT id FROM permissions WHERE code = :code "
                "OR (dashboard = :dashboard AND module = :module AND component = :component)"
            ),
            {"code": code, "dashboard": dashboard, "module": module, "component": component},
        ).first()
        if exists is None:
            bind.execute(
                sa.text(
                    "INSERT INTO permissions "
                    "(dashboard, module, component, code, description, is_active, created_at, updated_at) "
                    "VALUES (:dashboard, :module, :component, :code, :description, 1, "
                    "CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
                ),
                {"dashboard": dashboard, "module": module, "component": component,
                 "code": code, "description": description},
            )

    codes = [p[3] for p in NEW_PERMISSIONS]
    grant = sa.text(
        "INSERT INTO role_permissions "
        "(role_id, permission_id, can_read, can_write, can_append, can_delete, created_at, updated_at) "
        "SELECT r.id, p.id, 1, 1, 1, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP "
        "FROM roles r CROSS JOIN permissions p "
        "WHERE r.name IN ('SuperAdmin', 'Admin') AND p.code IN :codes "
        "AND NOT EXISTS (SELECT 1 FROM role_permissions rp "
        "                WHERE rp.role_id = r.id AND rp.permission_id = p.id)"
    ).bindparams(sa.bindparam("codes", expanding=True))
    bind.execute(grant, {"codes": codes})


def downgrade():
    bind = op.get_bind()
    codes = [p[3] for p in NEW_PERMISSIONS]
    bind.execute(
        sa.text(
            "DELETE FROM role_permissions WHERE permission_id IN "
            "(SELECT id FROM (SELECT id FROM permissions WHERE code IN :codes) AS t)"
        ).bindparams(sa.bindparam("codes", expanding=True)),
        {"codes": codes},
    )
    bind.execute(
        sa.text("DELETE FROM permissions WHERE code IN :codes").bindparams(sa.bindparam("codes", expanding=True)),
        {"codes": codes},
    )
