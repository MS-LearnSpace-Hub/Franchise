"""Shared setup for the fee ledger tests (multi-school "Franchise" version).

Runs only against an isolated SQLite :memory: database; never touches .env or a real DB.

What every test gets:
  * School A (id 1) with branch "Test Branch Tolichowki" (id 1, code TC)
  * student 101 of that branch, academic year 2026-2027, receipt sequence
  * every permission from permission_catalog as a row
  * three users whose ROLES really hold the permissions the tests rely on:
      admin_a    - role "Admin"      : everything
      director_b - role "Director"   : every Fees + Student Concession permission
      cashier    - role "Accountant" : take fee, raise concession requests;
                                       NOT approve concessions, NOT cancel receipts
  * an early-payment rebate rule (10% of Tuition Fee, "show in payment")

`make_school_b()` adds a second school whose branch has the SAME NAME, for the
tests that prove one school can never reach another school's money.
"""

from __future__ import annotations

import os
import sys
import unittest
from datetime import date
from decimal import Decimal

import jwt
from flask import Flask

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from extensions import db  # noqa: E402
from models import (  # noqa: E402
    Branch,
    BranchYearSequence,
    Concession,
    ConcessionRequest,
    FeeType,
    OrgMaster,
    Permission,
    Role,
    RolePermission,
    School,
    Student,
    StudentAcademicRecord,
    StudentFee,
    User,
    UserSchoolAccess,
)
from permission_catalog import PERMISSION_CATALOG  # noqa: E402
from routes.fee_transaction_routes import bp as fee_tx_bp  # noqa: E402

from sqlalchemy import BigInteger  # noqa: E402
from sqlalchemy.ext.compiler import compiles  # noqa: E402


@compiles(BigInteger, "sqlite")
def _sqlite_bigint_as_integer(type_, compiler, **kw):
    """SQLite only auto-numbers a primary key declared INTEGER. The real database
    (MySQL) auto-numbers BIGINT keys such as audit_logs.id; this makes the in-memory
    test database behave the same. Test-only: nothing outside the tests imports this."""
    return "INTEGER"


ACADEMIC_YEAR = "2026-2027"
BRANCH_NAME = "Test Branch Tolichowki"

ALL_ACTIONS = ("read", "write", "append", "delete")

# code -> actions held by the "Accountant" (cashier) role
ACCOUNTANT_PERMISSIONS = {
    "fees.fee.fee-dashboard": ("read",),
    "fees.fee.take-fee": ("read", "write"),
    "fees.fee.fee-receipt": ("read",),
    "fees.fee.fee-reports": ("read",),
    "administration.student.student-concession": ("read", "write"),
    "fees.fee.remittance-deposit": ("read", "write"),
}


class _DummyPyMySQLError(Exception):
    def __init__(self, code: int, msg: str):
        super().__init__(msg)
        self.args = (code, msg)


class FeeLedgerTestCase(unittest.TestCase):
    """Base TestCase. Subclasses may list more blueprints in EXTRA_BLUEPRINTS as
    (blueprint, url_prefix or None) pairs."""

    EXTRA_BLUEPRINTS: tuple = ()

    def setUp(self):
        self.app = Flask("fee_ledger_unit_test")
        self.app.config["TESTING"] = True
        self.app.config["SECRET_KEY"] = "test-secret-key-phase2-unit-0123456789"
        self.app.config["SQLALCHEMY_DATABASE_URI"] = "sqlite:///:memory:"
        self.app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False

        db.init_app(self.app)
        self.app.register_blueprint(fee_tx_bp)
        for bp_obj, prefix in self.EXTRA_BLUEPRINTS:
            if bp_obj.name not in self.app.blueprints:
                if prefix:
                    self.app.register_blueprint(bp_obj, url_prefix=prefix)
                else:
                    self.app.register_blueprint(bp_obj)

        self.ctx = self.app.app_context()
        self.ctx.push()
        db.create_all()

        self.school = School(id=1, school_name="School A", school_code="SCHA", is_active=True)
        self.ay = OrgMaster(
            id=1,
            master_type="ACADEMIC_YEAR",
            code=ACADEMIC_YEAR,
            display_name=ACADEMIC_YEAR,
            is_active=True,
        )
        self.branch = Branch(
            id=1,
            branch_name=BRANCH_NAME,
            branch_code="TC",
            location_code="HYD",
            is_active=True,
            school_id=1,
        )
        db.session.add_all([self.school, self.ay, self.branch])
        db.session.flush()

        self._seed_permissions_and_roles()

        self.admin_a = User(
            user_id=1,
            username="admin_a",
            password="hashed",
            role="Admin",
            role_id=self.role_admin.id,
            branch="AllBranches",
            location="Hyderabad",
            school_id=1,
            default_school_id=1,
        )
        self.director_b = User(
            user_id=2,
            username="director_b",
            password="hashed",
            role="Director",
            role_id=self.role_director.id,
            branch="AllBranches",
            location="Hyderabad",
            school_id=1,
            default_school_id=1,
        )
        self.cashier = User(
            user_id=3,
            username="cashier_tc",
            password="hashed",
            role="Accountant",
            role_id=self.role_accountant.id,
            branch=BRANCH_NAME,
            location="Hyderabad",
            school_id=1,
            default_school_id=1,
            branch_id=1,
            default_branch_id=1,
        )
        self.ft_tuition = FeeType(
            id=1,
            feetype="Tuition Fee",
            displayname="Tuition Fee",
            category="Fee",
            branch="All",
            type="Monthly",
            school_id=1,
        )
        self.ft_exam = FeeType(
            id=2,
            feetype="Exam Fee",
            displayname="Exam Fee",
            category="Fee",
            branch="All",
            type="Annual",
            school_id=1,
        )
        self.student = Student(
            student_id=101,
            admission_no="HTC2601",
            first_name="Amaan",
            last_name="Khan",
            academic_year=ACADEMIC_YEAR,
            branch=BRANCH_NAME,
            location="Hyderabad",
            clazz="Hifz",
            section="A",
            status="Active",
            school_id=1,
            branch_id=1,
        )
        self.sar = StudentAcademicRecord(
            id=1,
            student_id=101,
            academic_year=ACADEMIC_YEAR,
            class_name="Hifz",
            section="A",
            is_locked=False,
            school_id=1,
            branch_id=1,
        )
        self.seq = BranchYearSequence(
            id=1,
            branch_id=1,
            academic_year_id=1,
            school_id=1,
            admission_prefix="HTC",
            last_admission_no=10,
            receipt_prefix="TC",
            last_receipt_no=0,
            remittance_prefix="REM-TC",
            last_remittance_no=0,
        )
        # Early-payment rebate shown on the payment screen: 10% of Tuition Fee.
        self.rebate_rule = Concession(
            id=1,
            title="Early Payment Rebate",
            branch="All",
            academic_year=ACADEMIC_YEAR,
            fee_type_id=1,
            percentage=Decimal("10.00"),
            is_percentage=True,
            show_in_payment=True,
            school_id=1,
        )
        db.session.add_all(
            [
                self.admin_a,
                self.director_b,
                self.cashier,
                self.ft_tuition,
                self.ft_exam,
                self.student,
                self.sar,
                self.seq,
                self.rebate_rule,
            ]
        )
        db.session.flush()
        # A non-Admin role reaches a whole school through UserSchoolAccess.
        db.session.add(
            UserSchoolAccess(user_id=2, school_id=1, start_date=date(2020, 1, 1), is_active=True)
        )
        db.session.commit()
        self.client = self.app.test_client()

    def tearDown(self):
        db.session.rollback()
        db.session.remove()
        db.drop_all()
        self.ctx.pop()

    # ------------------------------------------------------------------ helpers
    def _seed_permissions_and_roles(self):
        perms = []
        seen = set()
        for meta in PERMISSION_CATALOG:
            if meta["code"] in seen:
                continue
            seen.add(meta["code"])
            perms.append(
                Permission(
                    dashboard=meta["dashboard"],
                    module=meta["module"],
                    component=meta["component"],
                    code=meta["code"],
                    description=meta["description"],
                    is_active=True,
                )
            )
        db.session.add_all(perms)
        self.role_admin = Role(name="Admin", is_active=True, is_system=True)
        self.role_director = Role(name="Director", is_active=True)
        self.role_accountant = Role(name="Accountant", is_active=True)
        db.session.add_all([self.role_admin, self.role_director, self.role_accountant])
        db.session.flush()
        self.perm_by_code = {p.code: p for p in perms}

        for p in perms:
            self.grant(self.role_admin, p.code, ALL_ACTIONS, commit=False)
            if p.code.startswith("fees.") or p.code == "administration.student.student-concession":
                self.grant(self.role_director, p.code, ALL_ACTIONS, commit=False)
        for code, actions in ACCOUNTANT_PERMISSIONS.items():
            self.grant(self.role_accountant, code, actions, commit=False)

    def grant(self, role: Role, code: str, actions=ALL_ACTIONS, commit: bool = True):
        """Give `role` the listed actions on permission `code` (replaces what it had)."""
        perm = self.perm_by_code[code]
        row = RolePermission.query.filter_by(role_id=role.id, permission_id=perm.id).first()
        if row is None:
            row = RolePermission(role_id=role.id, permission_id=perm.id)
            db.session.add(row)
        for action in ALL_ACTIONS:
            setattr(row, f"can_{action}", action in actions)
        if commit:
            db.session.commit()
        return row

    def _headers(self, user: User, **extra: str) -> dict[str, str]:
        token = jwt.encode(
            {"user_id": user.user_id},
            self.app.config["SECRET_KEY"],
            algorithm="HS256",
        )
        headers = {
            "Authorization": f"Bearer {token}",
            "X-Academic-Year": ACADEMIC_YEAR,
            "X-Branch": BRANCH_NAME,
            "Content-Type": "application/json",
        }
        headers.update(extra)
        return headers

    def add_legacy_concession_history(self, sf: StudentFee, user: User | None = None) -> ConcessionRequest:
        """What scripts/backfill_concession_history.py writes for a fee row that
        already carries a concession: one Approved, is_legacy request."""
        actor = user or self.admin_a
        cr = ConcessionRequest(
            student_id=sf.student_id,
            student_fee_id=sf.id,
            branch_id=self.student.branch_id if sf.student_id == self.student.student_id else None,
            school_id=self.student.school_id if sf.student_id == self.student.student_id else None,
            branch=BRANCH_NAME,
            academic_year=sf.academic_year,
            concession_title="Existing concession",
            requested_amount=sf.concession,
            approved_amount=sf.concession,
            status="Approved",
            is_legacy=True,
            requested_by=actor.user_id,
            requested_by_name=actor.username,
            approved_by=actor.user_id,
            approved_by_name=actor.username,
        )
        db.session.add(cr)
        db.session.commit()
        return cr

    def make_school_b(self):
        """Second school with a branch of the SAME NAME, its own admin, student and fee."""
        self.school_b = School(id=2, school_name="School B", school_code="SCHB", is_active=True)
        self.branch_b = Branch(
            id=2,
            branch_name=BRANCH_NAME,
            branch_code="TCB",
            location_code="HYD",
            is_active=True,
            school_id=2,
        )
        db.session.add_all([self.school_b, self.branch_b])
        db.session.flush()
        self.admin_school_b = User(
            user_id=20,
            username="admin_school_b",
            password="hashed",
            role="Admin",
            role_id=self.role_admin.id,
            branch="AllBranches",
            location="Hyderabad",
            school_id=2,
            default_school_id=2,
        )
        self.student_b = Student(
            student_id=201,
            admission_no="BTC2601",
            first_name="Bilal",
            last_name="Ahmed",
            academic_year=ACADEMIC_YEAR,
            branch=BRANCH_NAME,
            location="Hyderabad",
            clazz="Hifz",
            section="A",
            status="Active",
            school_id=2,
            branch_id=2,
        )
        self.sar_b = StudentAcademicRecord(
            id=2,
            student_id=201,
            academic_year=ACADEMIC_YEAR,
            class_name="Hifz",
            section="A",
            is_locked=False,
            school_id=2,
            branch_id=2,
        )
        self.seq_b = BranchYearSequence(
            id=2,
            branch_id=2,
            academic_year_id=1,
            school_id=2,
            admission_prefix="BTC",
            last_admission_no=0,
            receipt_prefix="TCB",
            last_receipt_no=0,
            remittance_prefix="REM-TCB",
            last_remittance_no=0,
        )
        db.session.add_all([self.admin_school_b, self.student_b, self.sar_b, self.seq_b])
        db.session.commit()
        return self.school_b
