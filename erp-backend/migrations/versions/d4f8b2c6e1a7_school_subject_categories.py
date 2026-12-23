"""Schools can create their own subject categories

- subjectmaster.subject_type: fixed list (ENUM) -> text, so a subject can use a
  category its school created. Existing values are kept as they are.
- schools.subject_categories: room for more names.
- New permission "Subject Categories" (SuperAdmin and Admin get it).

Revision ID: d4f8b2c6e1a7
Revises: c3e7a9b1d4f6
Create Date: 2026-12-22
"""
from alembic import op
import sqlalchemy as sa

revision = "d4f8b2c6e1a7"
down_revision = "c3e7a9b1d4f6"
branch_labels = None
depends_on = None

PERMISSION = ("Academics", "Academic", "Subject Categories", "academics.academic.subject-categories",
              "Create and remove the school's own subject categories")
OLD_ENUM = sa.Enum('Deeniyath', 'Academic', 'Non-Scholastic', 'Hifz')


def upgrade():
    op.alter_column("subjectmaster", "subject_type", existing_type=OLD_ENUM,
                    type_=sa.String(50), existing_nullable=True)
    op.alter_column("schools", "subject_categories", existing_type=sa.String(255),
                    type_=sa.String(500), existing_nullable=True)

    bind = op.get_bind()
    dashboard, module, component, code, description = PERMISSION
    exists = bind.execute(
        sa.text("SELECT id FROM permissions WHERE code = :code "
                "OR (dashboard = :d AND module = :m AND component = :c)"),
        {"code": code, "d": dashboard, "m": module, "c": component},
    ).first()
    if exists is None:
        bind.execute(
            sa.text("INSERT INTO permissions (dashboard, module, component, code, description, is_active, "
                    "created_at, updated_at) VALUES (:d, :m, :c, :code, :descr, 1, "
                    "CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"),
            {"d": dashboard, "m": module, "c": component, "code": code, "descr": description},
        )
    bind.execute(
        sa.text("INSERT INTO role_permissions (role_id, permission_id, can_read, can_write, can_append, "
                "can_delete, created_at, updated_at) "
                "SELECT r.id, p.id, 1, 1, 1, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP "
                "FROM roles r CROSS JOIN permissions p "
                "WHERE r.name IN ('SuperAdmin', 'Admin') AND p.code = :code "
                "AND NOT EXISTS (SELECT 1 FROM role_permissions rp "
                "WHERE rp.role_id = r.id AND rp.permission_id = p.id)"),
        {"code": code},
    )


def downgrade():
    bind = op.get_bind()
    code = PERMISSION[3]
    bind.execute(sa.text("DELETE FROM role_permissions WHERE permission_id IN "
                         "(SELECT id FROM (SELECT id FROM permissions WHERE code = :code) AS t)"), {"code": code})
    bind.execute(sa.text("DELETE FROM permissions WHERE code = :code"), {"code": code})
    # Subjects in a school-created category go back to Academic so the fixed list fits again.
    bind.execute(sa.text("UPDATE subjectmaster SET subject_type = 'Academic' WHERE subject_type NOT IN "
                         "('Deeniyath', 'Academic', 'Non-Scholastic', 'Hifz')"))
    op.alter_column("schools", "subject_categories", existing_type=sa.String(500),
                    type_=sa.String(255), existing_nullable=True)
    op.alter_column("subjectmaster", "subject_type", existing_type=sa.String(50),
                    type_=OLD_ENUM, existing_nullable=True)
