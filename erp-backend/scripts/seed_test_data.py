"""Load walk-through test data into a TEST database.

    python scripts/seed_test_data.py

Safety:
  * refuses to run unless the configured database name contains "test"
  * safe to run again: every part is skipped when its data is already there

Everything except the first bootstrap (schools, year, users) is created through the
application's own API, so the rows look exactly like rows made from the screens.

Logins are written to scripts/seed_test_logins.txt (git-ignored), never printed.
"""
from __future__ import annotations

import json
import os
import secrets
import sys
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import jwt  # noqa: E402

from app import create_app  # noqa: E402
from extensions import db  # noqa: E402
from helpers import hash_user_password  # noqa: E402
from models import (  # noqa: E402
    Branch, ClassFeeStructure, ClassMaster, ClassSection, Concession, ConcessionRequest, FeeInstallment,
    Attendance, ClassTest, ClassTestSubject, FeeReceiptTransaction, FeeType, GradeScale,
    HifzProgram, HifzReward, OrgMaster, Permission, StudentMarks, TestAttendanceMonth,
    RemittanceMaster, Role, RolePermission, School, Student, StudentFee, StudentHifzProgress,
    StudentHifzReward, SubjectMaster, TestType, User,
)

AY = "2026-2027"
LOCATION = "Hyderabad"
TODAY = date.today()
LOGIN_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "seed_test_logins.txt")

# Cashier role: can take fees, raise concession requests and deposit cash.
# It can NOT approve concessions, cancel receipts or approve remittances.
ACCOUNTANT_PERMISSIONS = {
    "fees.fee.fee-dashboard": ("read",),
    "fees.fee.take-fee": ("read", "write"),
    "fees.fee.fee-receipt": ("read",),
    "fees.fee.fee-reports": ("read",),
    "fees.fee.fee-concession-report": ("read",),
    "fees.fee.reconciliation-dashboard": ("read",),
    "fees.fee.remittance-deposit": ("read", "write"),
    "administration.student.student-concession": ("read", "write"),
    "administration.student.student-list": ("read",),
}

MONTHS = [  # title, start, end, last pay date
    ("October Fee", "2026-10-01", "2026-10-31", "2026-10-10"),
    ("November Fee", "2026-11-01", "2026-11-30", "2026-11-10"),
    ("December Fee", "2026-12-01", "2026-12-31", "2026-12-31"),
    ("January Fee", "2027-01-01", "2027-01-31", "2027-01-10"),
    ("February Fee", "2027-02-01", "2027-02-28", "2027-02-10"),
    ("March Fee", "2027-03-01", "2027-03-31", "2027-03-10"),
]

app = create_app()
client = app.test_client()


class SeedError(RuntimeError):
    pass


def headers(user: User, school_id: int, branch: Branch | None = None, **extra) -> dict:
    token = jwt.encode({"user_id": user.user_id}, app.config["SECRET_KEY"], algorithm="HS256")
    if isinstance(token, bytes):
        token = token.decode()
    h = {
        "Authorization": f"Bearer {token}",
        "X-Academic-Year": AY,
        "X-School-ID": str(school_id),
        "X-Branch-ID": str(branch.id) if branch else "All",
        "X-Branch": branch.branch_name if branch else "All",
    }
    h.update(extra)
    return h


def call(method: str, url: str, user: User, school_id: int, branch: Branch | None = None,
         body=None, ok=(200, 201), **extra):
    resp = getattr(client, method)(url, json=body, headers=headers(user, school_id, branch, **extra))
    data = resp.get_json(silent=True)
    if resp.status_code not in ok:
        raise SeedError(f"{method.upper()} {url} -> {resp.status_code}: {data}")
    db.session.expire_all()  # next ORM read must see what the request committed
    return data


def note(msg: str) -> None:
    print(f"  - {msg}")


# --------------------------------------------------------------------------- bootstrap
def bootstrap():
    """Things no screen can create on an empty database: year, schools, first users."""
    if not OrgMaster.query.filter_by(master_type="LOCATION", code="HYD").first():
        db.session.add(OrgMaster(master_type="LOCATION", code="HYD", display_name=LOCATION, is_active=True))
    if not OrgMaster.query.filter_by(master_type="ACADEMIC_YEAR", code=AY).first():
        db.session.add(OrgMaster(master_type="ACADEMIC_YEAR", code=AY, display_name=AY, is_active=True))

    hifz = db.session.get(School, 1)
    if hifz is None:
        hifz = School(id=1, is_active=True)
        db.session.add(hifz)
    hifz.school_name = "MS Hifz Academy"
    hifz.school_code = "MSHA"
    hifz.theme_color = "#0f766e"
    hifz.hifz_enabled = True
    hifz.subject_categories = "Deeniyath,Academic,Non-Scholastic,Hifz"
    hifz.admission_categories = "Hifz,Hifz+Nazira"

    regular = School.query.filter_by(school_code="CHS").first()
    if regular is None:
        regular = School(school_name="Chaitanya School", school_code="CHS", is_active=True,
                         theme_color="#1d4ed8", hifz_enabled=False,
                         subject_categories="Academic,Non-Scholastic",
                         admission_categories="Regular,Day-Scholar")
        db.session.add(regular)

    # Permissions added to the catalog after the database was migrated: bring them in
    # and give them to the Admin role, which holds everything in this test database.
    from routes.rbac_routes import _sync_permission_catalog
    _sync_permission_catalog()
    admin_role = Role.query.filter_by(name="Admin").first()
    if admin_role is not None:
        held = {rp.permission_id for rp in RolePermission.query.filter_by(role_id=admin_role.id).all()}
        for perm in Permission.query.filter_by(is_active=True).all():
            if perm.id not in held:
                db.session.add(RolePermission(role_id=admin_role.id, permission_id=perm.id, can_read=True,
                                              can_write=True, can_append=True, can_delete=True))

    role = Role.query.filter_by(name="Accountant").first()
    if role is None:
        role = Role(name="Accountant", description="Cashier: takes fees, cannot approve", is_active=True)
        db.session.add(role)
        db.session.flush()
        for code, actions in ACCOUNTANT_PERMISSIONS.items():
            perm = Permission.query.filter_by(code=code).first()
            if perm is None:
                continue
            db.session.add(RolePermission(
                role_id=role.id, permission_id=perm.id,
                can_read="read" in actions, can_write="write" in actions,
                can_append="append" in actions, can_delete="delete" in actions,
            ))
    db.session.commit()
    return hifz, regular


def ensure_users(hifz: School, regular: School, tc: Branch, chm: Branch) -> dict[str, User]:
    roles = {r.name: r for r in Role.query.all()}
    wanted = [
        # username, role, school, branch (None = all branches of the school)
        ("superadmin", "SuperAdmin", hifz, None),
        ("hifz_admin", "Admin", hifz, None),
        ("hifz_cashier", "Accountant", hifz, tc),
        ("chaitanya_admin", "Admin", regular, None),
        ("chaitanya_cashier", "Accountant", regular, chm),
    ]
    created = False
    password = None
    for username, role_name, school, branch in wanted:
        if User.query.filter_by(username=username).first():
            continue
        if password is None:
            password = "Test-" + secrets.token_urlsafe(6)
        db.session.add(User(
            username=username, password=hash_user_password(password), role=role_name,
            role_id=roles[role_name].id, branch=branch.branch_name if branch else "AllBranches",
            location=LOCATION, school_id=school.id, default_school_id=school.id,
            branch_id=branch.id if branch else None, default_branch_id=branch.id if branch else None,
            is_active=True, is_first_login=False,
        ))
        created = True
    if created:
        # the bootstrap SuperAdmin was made with a throw-away password; give it the shared one
        sa = User.query.filter_by(username="superadmin").first()
        if sa is not None:
            sa.password = hash_user_password(password)
    db.session.commit()
    if created:
        with open(LOGIN_FILE, "w", encoding="utf-8") as fh:
            fh.write("Test logins for the seeded test database (all share one password)\n\n")
            fh.write(f"password: {password}\n\n")
            for username, role_name, school, branch in wanted:
                where = branch.branch_name if branch else "all branches"
                fh.write(f"{username:18} {role_name:11} {school.school_name} - {where}\n")
        note(f"logins written to {LOGIN_FILE}")
    return {u.username: u for u in User.query.all()}


def bootstrap_admin() -> User:
    """A SuperAdmin is needed before the first API call (to create branches)."""
    user = User.query.filter_by(username="superadmin").first()
    return user


# --------------------------------------------------------------------------- masters
def ensure_branch(actor: User, school: School, code: str, name: str) -> Branch:
    branch = Branch.query.filter_by(branch_code=code).first()
    if branch is None:
        call("post", "/api/branches", actor, school.id, None,
             {"branch_code": code, "branch_name": name, "school_id": school.id, "location_code": "HYD"})
        branch = Branch.query.filter_by(branch_code=code).first()
    return branch


def ensure_classes(admin: User, school: School, branch: Branch, class_names: list[str]):
    for name in class_names:
        exists = (
            ClassSection.query.join(ClassMaster, ClassSection.class_id == ClassMaster.id)
            .filter(ClassSection.branch_id == branch.id, ClassSection.academic_year == AY,
                    ClassMaster.class_name == name)
            .first()
        )
        if exists:
            continue
        call("post", "/api/classes/create_with_sections", admin, school.id, branch, {
            "class_name": name, "branch_id": branch.id, "academic_year": AY,
            "sections": [{"name": "A", "strength": 30}, {"name": "B", "strength": 30}],
        })


def ensure_fee_setup(admin: User, school: School, branch: Branch, class_fees: dict[str, int]):
    """Tuition (6 monthly installments) + Admission Fee (one-time) + concession rules."""
    b = branch.branch_name

    def fee_type(name: str, kind: str) -> FeeType:
        ft = FeeType.query.filter_by(feetype=name, branch=b, academic_year=AY, school_id=school.id).first()
        if ft is None:
            call("post", "/api/fee-types", admin, school.id, branch, {
                "fee_type": name, "display_name": name, "category": "Fee", "fee_type_group": "Standard",
                "type": kind, "branch": b, "academic_year": AY, "is_refundable": False,
            })
            ft = FeeType.query.filter_by(feetype=name, branch=b, academic_year=AY, school_id=school.id).first()
        return ft

    tuition = fee_type("Tuition Fee", "Installment")
    admission = fee_type("Admission Fee", "One-Time")

    if not FeeInstallment.query.filter_by(fee_type_id=tuition.id, branch=b, academic_year=AY).first():
        call("post", "/api/installment-schedule", admin, school.id, branch, [
            {"installment_no": i, "title": title, "start_date": start, "end_date": end,
             "last_pay_date": last, "fee_type_id": tuition.id, "branch": b, "location": LOCATION,
             "academic_year": AY, "is_admission": False}
            for i, (title, start, end, last) in enumerate(MONTHS, start=1)
        ])

    for class_name, monthly in class_fees.items():
        if ClassFeeStructure.query.filter_by(clazz=class_name, branch=b, academic_year=AY).first():
            continue
        call("post", "/api/class-fee-structure", admin, school.id, branch, {
            "class": class_name, "academic_year": AY, "fee_group": "Standard", "branch": b,
            "fees": [
                {"fee_type_id": tuition.id, "total_amount": monthly * len(MONTHS), "monthly_amount": monthly,
                 "installments": [{"month": m[0], "amount": monthly} for m in MONTHS],
                 "is_new_admission": False, "location": LOCATION},
                {"fee_type_id": admission.id, "total_amount": 1000, "monthly_amount": 0,
                 "installments": [], "is_new_admission": True, "location": LOCATION},
            ],
        })

    rules = [
        # title, percentage?, value, shown on the payment screen (= rebate, no approval)
        ("Early Payment Rebate", True, 5, True),
        ("Sibling Concession", True, 10, False),
        ("Staff Ward Concession", False, 500, False),
    ]
    for title, is_pct, value, in_payment in rules:
        if Concession.query.filter_by(title=title, branch=b, academic_year=AY).first():
            continue
        call("post", "/api/concessions", admin, school.id, branch, {
            "title": title, "description": title, "academic_year": AY, "branch": b,
            "is_percentage": is_pct, "show_in_payment": in_payment,
            "items": [{"fee_type_id": tuition.id, "percentage": value}],
        })
    return tuition, admission


def ensure_students(admin: User, school: School, branch: Branch, rows: list[tuple]) -> dict[str, Student]:
    """rows: (first, last, gender, class, section, admission category, father)"""
    for i, (first, last, gender, clazz, section, category, father) in enumerate(rows, start=1):
        if Student.query.filter_by(first_name=first, last_name=last, branch_id=branch.id).first():
            continue
        call("post", "/api/students", admin, school.id, branch, {
            "first_name": first, "last_name": last, "gender": gender,
            "dob": f"{2012 + i % 4}-0{1 + i % 9}-15", "class": clazz, "section": section,
            "Roll_Number": i, "admission_date": "2026-10-01", "Doa": "2026-10-01",
            "status": "Active", "branch": branch.branch_name, "location": LOCATION,
            "AdmissionCategory": category, "AdmissionClass": clazz, "Religion": "Islam",
            "Fatherfirstname": father, "FatherLastName": last,
            "FatherPhone": f"90000{branch.id:02d}{i:03d}", "SmsNo": f"90000{branch.id:02d}{i:03d}",
            "address": f"{i} Test Street, Hyderabad",
        })
    found = Student.query.filter_by(branch_id=branch.id).all()
    return {s.first_name: s for s in found}


def fee_row(student: Student, month: str) -> StudentFee:
    row = StudentFee.query.filter_by(student_id=student.student_id, academic_year=AY, month=month).first()
    if row is None:
        raise SeedError(f"{student.first_name} has no '{month}' fee row; fee auto-enrolment did not run")
    return row


# --------------------------------------------------------------------------- fee activity
def pay(cashier: User, school: School, branch: Branch, student: Student, key: str, when: str,
        lines: list[tuple], mode: str = "Cash", **more) -> str:
    """lines: (month, amount, rebate). Returns the receipt number."""
    body = {
        "student_id": student.student_id, "payment_mode": mode, "payment_date": when,
        "fee_allocations": [
            {"student_fee_id": fee_row(student, m).id, "amount": amt, "concession_amount": reb}
            for m, amt, reb in lines
        ],
    }
    body.update(more)
    res = call("post", "/api/fees/payment", cashier, school.id, branch, body,
               **{"Idempotency-Key": f"seed-{branch.branch_code}-{key}"})
    return res["receipt_no"]


def raise_request(user: User, school: School, branch: Branch, student: Student, title: str,
                  items: list[tuple], remarks: str) -> list[int]:
    res = call("post", "/api/concessions/requests", user, school.id, branch, {
        "student_id": student.student_id, "concession_title": title, "academic_year": AY,
        "remarks": remarks,
        "items": [{"student_fee_id": fee_row(student, m).id, "requested_amount": amt} for m, amt in items],
    })
    return [r["id"] for r in res["requests"]]


def hifz_fee_activity(admin: User, cashier: User, school: School, tc: Branch, s: dict[str, Student]):
    if FeeReceiptTransaction.query.filter_by(branch_id=tc.id).first():
        note("Tolichowki fee activity already there, skipped")
        return
    today = TODAY.isoformat()

    pay(cashier, school, tc, s["Ayaan"], "ayaan-oct", "2026-10-05", [("October Fee", 2000, 0)])
    pay(cashier, school, tc, s["Ayaan"], "ayaan-nov", "2026-11-06", [("November Fee", 2000, 0)])
    pay(cashier, school, tc, s["Bilal"], "bilal-oct", "2026-10-08", [("October Fee", 1200, 0)])
    # December is still inside its last pay date -> early payment rebate, no approval needed
    pay(cashier, school, tc, s["Danish"], "danish-dec", today, [("December Fee", 1900, 100)])
    pay(cashier, school, tc, s["Faizan"], "faizan-upi", "2026-11-12",
        [("One-Time", 1000, 0), ("October Fee", 2000, 0), ("November Fee", 2000, 0)],
        mode="UPI", transaction_id="UTR-TEST-0001", transaction_id_description="GPay")
    wrong = pay(cashier, school, tc, s["Hamza"], "hamza-oct", "2026-11-20", [("October Fee", 2000, 0)])
    call("post", f"/api/fees/receipt/{wrong}/cancel", admin, school.id, tc,
         {"reason": "Test data: receipt entered for the wrong student"})

    # Concession requests in every state
    raise_request(cashier, school, tc, s["Ibrahim"], "Sibling Concession",
                  [("January Fee", "200.00"), ("February Fee", "200.00")], "Elder brother studies here")
    approved = raise_request(cashier, school, tc, s["Junaid"], "Staff Ward Concession",
                             [("November Fee", "500.00")], "Father is a teacher")
    call("post", f"/api/concessions/requests/{approved[0]}/approve", admin, school.id, tc,
         {"approved_amount": "400.00", "remarks": "Approved 400 of 500"})
    rejected = raise_request(cashier, school, tc, s["Kareem"], "Sibling Concession",
                             [("December Fee", "200.00")], "No proof attached")
    call("post", f"/api/concessions/requests/{rejected[0]}/reject", admin, school.id, tc,
         {"rejection_reason": "No sibling found in the school"})

    # A concession from "before the approval policy": set straight on the fee, no history row.
    # scripts/backfill_concession_history.py should find exactly this one.
    legacy = fee_row(s["Luqman"], "October Fee")
    legacy.concession = 300
    legacy.due_amount = float(legacy.total_fee) - 300 - float(legacy.paid_amount or 0)
    db.session.commit()

    # One cash deposit waiting for approval
    form = {k: v for k, v in headers(cashier, school.id, tc).items()}
    resp = client.post("/api/fees/remittance", headers=form, content_type="multipart/form-data", data={
        "branch_id": str(tc.id), "business_date": today, "deposit_amount": "3000",
        "deposit_type": "Bank", "bank_name": "HDFC Bank", "reference_no": "DEP-TEST-001",
        "remarks": "Test deposit waiting for approval",
        "denominations": json.dumps([{"denomination": 500, "quantity": 5}, {"denomination": 100, "quantity": 5}]),
    })
    if resp.status_code != 201:
        raise SeedError(f"remittance -> {resp.status_code}: {resp.get_json(silent=True)}")
    db.session.expire_all()


def simple_fee_activity(admin: User, cashier: User, school: School, branch: Branch,
                        s: dict[str, Student], names: list[str], monthly: int):
    if FeeReceiptTransaction.query.filter_by(branch_id=branch.id).first():
        note(f"{branch.branch_name} fee activity already there, skipped")
        return
    pay(cashier, school, branch, s[names[0]], "p1", "2026-10-07", [("October Fee", monthly, 0)])
    pay(cashier, school, branch, s[names[1]], "p2", "2026-11-09",
        [("October Fee", monthly, 0), ("November Fee", monthly // 2, 0)])
    raise_request(cashier, school, branch, s[names[2]], "Sibling Concession",
                  [("January Fee", str(monthly // 10))], "Waiting for this school's admin")


# --------------------------------------------------------------------------- academics / hifz
def ensure_subjects(admin: User, school: School, branch: Branch, subjects: list[tuple[str, str]]):
    for name, kind in subjects:
        if SubjectMaster.query.filter_by(subject_name=name, school_id=school.id, branch_id=branch.id,
                                         academic_year=AY).first():
            continue
        call("post", "/api/academic/subjects", admin, school.id, branch, {
            "subject_name": name, "subject_type": kind, "academic_year": AY,
            "school_id": school.id, "branch_id": branch.id, "is_active": True,
        })


def ensure_hifz(admin: User, school: School, tc: Branch, s: dict[str, Student]):
    for name, months, paras in (("Hifz", 36, 30), ("Hifz+Nazira", 48, 30)):
        if not HifzProgram.query.filter_by(school_id=school.id, program_name=name).first():
            call("post", "/api/hifz/programs", admin, school.id, None,
                 {"program_name": name, "total_months": months, "total_paras": paras})
    for para in range(1, 6):
        if not HifzReward.query.filter_by(school_id=school.id, para_number=str(para)).first():
            call("post", "/api/hifz/rewards", admin, school.id, None, {
                "para_number": str(para), "days_limit": 30,
                "excellent_amount": 500, "very_good_amount": 300, "good_amount": 200,
            })

    test = TestType.query.filter_by(test_name="Monthly Test - November", academic_year=AY).first()
    if test is None:
        call("post", "/api/test-types/", admin, school.id, tc,
             {"test_name": "Monthly Test - November", "max_marks": 100, "academic_year": AY})
        test = TestType.query.filter_by(test_name="Monthly Test - November", academic_year=AY).first()

    if not StudentHifzProgress.query.filter_by(school_id=school.id).first():
        progress = [("Ayaan", 2, 2.5), ("Bilal", 2, 1.5), ("Danish", 2, 3), ("Faizan", 2, 1), ("Hamza", 2, 2)]
        call("post", "/api/hifz/bulk-progress", admin, school.id, tc, {
            "test_id": test.id,
            "entries": [{"student_id": s[n].student_id, "completed_months": m, "completed_paras": p}
                        for n, m, p in progress],
        })

    if not StudentHifzReward.query.filter_by(school_id=school.id).first():
        rules = {r.para_number: r for r in HifzReward.query.filter_by(school_id=school.id).all()}
        done = (TODAY - timedelta(days=5)).isoformat()
        for name, para, days, grade in (("Ayaan", "1", 24, "Excellent"), ("Danish", "1", 28, "Very Good"),
                                        ("Bilal", "1", 41, "Good")):  # 41 days -> saved as not eligible
            call("post", "/api/hifz/student-rewards", admin, school.id, tc, {
                "student_id": s[name].student_id, "para_number": para, "reward_rule_id": rules[para].id,
                "no_of_days": days, "performance_type": grade, "completed_date": done,
            })


# --------------------------------------------------------------------------- tests, marks, report cards
GRADE_BANDS = [("A+", 90, 100), ("A", 75, 89), ("B", 60, 74), ("C", 45, 59), ("D", 35, 44), ("E", 0, 34)]


def ensure_report_cards(admin: User, school: School, branch: Branch, test_name: str,
                        classes: list[str], students: dict[str, Student]):
    """Everything a report card needs, saved through the same screens' APIs:
    test type -> class test -> test subjects -> grade scales -> marks -> exam attendance months."""
    subjects = (SubjectMaster.query.filter_by(school_id=school.id, branch_id=branch.id, academic_year=AY)
                .order_by(SubjectMaster.id).all())
    if not subjects:
        return
    test = TestType.query.filter_by(test_name=test_name, academic_year=AY).first()
    if test is None:
        call("post", "/api/test-types/", admin, school.id, branch,
             {"test_name": test_name, "max_marks": 100 * len(subjects), "academic_year": AY})
        test = TestType.query.filter_by(test_name=test_name, academic_year=AY).first()

    class_ids = [ClassMaster.query.filter_by(class_name=c).first().id for c in classes]

    # Grade scales: one for every 100-mark subject (also grades the Academic Total),
    # and one for each group total the school's categories can produce.
    kinds = {s.subject_type for s in subjects}
    wanted = [("Subject Grades (100)", "SUBJECT", True)]
    for kind, scale_for, label in (("Deeniyath", "DEENIYATH_TOTAL", "Deeniyath Total"),
                                   ("Non-Scholastic", "NON_SCHOLASTIC_TOTAL", "Non-Scholastic Total"),
                                   ("Hifz", "HIFZ_TOTAL", "Hifz Total")):
        count = sum(1 for s in subjects if s.subject_type == kind)
        if kind in kinds and count > 1:  # a single 100-mark subject is the same scale
            wanted.append((f"{label} ({100 * count})", scale_for, False))
    for name, scale_for, academic_total in wanted:
        full = f"{branch.branch_code} {name}"
        if GradeScale.query.filter_by(scale_name=full, academic_year=AY).first():
            continue
        total = int(name.rsplit("(", 1)[1].rstrip(")"))
        call("post", "/api/grade-scales", admin, school.id, branch, {
            "scale_name": full, "location": LOCATION, "branch": branch.branch_name, "academic_year": AY,
            "total_marks": total, "scale_for": scale_for, "class_ids": class_ids,
            "use_for_academic_total": academic_total,
            "details": [{"grade": g, "min_marks": lo * total // 100,
                         "max_marks": (hi * total // 100) if hi < 100 else total} for g, lo, hi in GRADE_BANDS],
        })
    # Group totals of exactly 100 marks need their own scale row too (the report looks them up by kind).
    for kind, scale_for, label in (("Deeniyath", "DEENIYATH_TOTAL", "Deeniyath Total"),
                                   ("Non-Scholastic", "NON_SCHOLASTIC_TOTAL", "Non-Scholastic Total"),
                                   ("Hifz", "HIFZ_TOTAL", "Hifz Total")):
        if sum(1 for s in subjects if s.subject_type == kind) != 1:
            continue
        full = f"{branch.branch_code} {label} (100)"
        if GradeScale.query.filter_by(scale_name=full, academic_year=AY).first():
            continue
        call("post", "/api/grade-scales", admin, school.id, branch, {
            "scale_name": full, "location": LOCATION, "branch": branch.branch_name, "academic_year": AY,
            "total_marks": 100, "scale_for": scale_for, "class_ids": class_ids,
            "details": [{"grade": g, "min_marks": lo, "max_marks": hi} for g, lo, hi in GRADE_BANDS],
        })

    for order, (class_name, class_id) in enumerate(zip(classes, class_ids), start=1):
        ct = ClassTest.query.filter_by(academic_year=AY, branch=branch.branch_name, class_id=class_id,
                                       test_id=test.id).first()
        if ct is None:
            taken = db.session.query(db.func.max(ClassTest.test_order)).filter_by(
                academic_year=AY, branch=branch.branch_name, class_id=class_id).scalar() or 0
            call("post", "/api/class-tests/assign", admin, school.id, branch, {
                "academic_year": AY, "branch": branch.branch_name, "class_id": class_id,
                "test_id": test.id, "test_order": taken + 1, "status": True,
            })
            ct = ClassTest.query.filter_by(academic_year=AY, branch=branch.branch_name, class_id=class_id,
                                           test_id=test.id).first()
        if not ClassTestSubject.query.filter_by(class_test_id=ct.id).first():
            call("post", "/api/class-test-subjects/", admin, school.id, branch, {
                "class_test_id": ct.id,
                "subjects": [{"subject_id": s.id, "max_marks": 100, "subject_order": i}
                             for i, s in enumerate(subjects, start=1)],
            })
        call("post", "/api/academic/manage-subject-assignment/bulk", admin, school.id, branch, {
            "academic_year_id": AY, "branch_id": branch.id,
            "updates": [{"action": "assign", "class_id": class_id, "subject_id": s.id} for s in subjects],
        })

        in_class = [st for st in students.values() if st.clazz == class_name]
        by_section: dict[str, list[Student]] = {}
        for st in in_class:
            by_section.setdefault(st.section or "A", []).append(st)
        if not StudentMarks.query.filter_by(class_test_id=ct.id).first():
            for si, subject in enumerate(subjects):
                for section, group in by_section.items():
                    marks = []
                    for st in group:
                        # Spread of marks so the grades differ; one absentee to show "AB".
                        value = 52 + (st.student_id * 11 + si * 17) % 46
                        absent = si == len(subjects) - 1 and st.student_id % 7 == 0
                        marks.append({"student_id": st.student_id, "value": "AB" if absent else str(value)})
                    call("post", "/api/marks/entry/subject", admin, school.id, branch, {
                        "class_test_id": ct.id, "subject_id": subject.id, "marks": marks,
                        "academic_year": AY, "branch": branch.branch_name, "class_id": class_id,
                        "section": section,
                    })
        if in_class:
            call("post", "/api/student-test-assignments", admin, school.id, branch, {
                "academic_year_id": AY, "branch_id": branch.branch_name,
                "updates": [{"student_id": st.student_id, "class_test_id": ct.id, "status": True}
                            for st in in_class],
            })
        if not TestAttendanceMonth.query.filter_by(test_id=test.id, class_id=class_id, academic_year=AY).first():
            call("post", "/api/test-attendance", admin, school.id, branch, {
                "test_id": test.id, "academic_year": AY, "branch": branch.branch_code, "class_id": class_id,
                "months": [{"month": 11, "year": 2026}],
            })

    # November attendance (weekdays), with a few absences, for the attendance block.
    ids = [st.student_id for st in students.values() if st.clazz in classes]
    if ids and not Attendance.query.filter(Attendance.student_id.in_(ids)).first():
        rows = []
        for st_id in ids:
            for day in range(2, 29):
                d = date(2026, 11, day)
                if d.weekday() == 6:
                    continue
                rows.append({"student_id": st_id, "date": d.isoformat(),
                             "status": "Absent" if (st_id + day) % 9 == 0 else "Present"})
        call("post", "/api/attendance", admin, school.id, branch, {"attendance": rows})


# --------------------------------------------------------------------------- main
def main():
    with app.app_context():
        db_name = db.engine.url.database or ""
        if "test" not in db_name.lower():
            raise SystemExit(f"Refusing to seed '{db_name}': the database name must contain 'test'.")
        print(f"Seeding test data into '{db_name}' ({AY})")

        hifz, regular = bootstrap()
        # First SuperAdmin without a branch, so branches can be created through the API.
        if bootstrap_admin() is None:
            ensure_users_first(hifz)
        sa = bootstrap_admin()

        tc = ensure_branch(sa, hifz, "TC", "MSHA Tolichowki")
        mp = ensure_branch(sa, hifz, "MP", "MSHA Mehdipatnam")
        chm = ensure_branch(sa, regular, "CHM", "Chaitanya Main")
        users = ensure_users(hifz, regular, tc, chm)
        hifz_admin, hifz_cashier = users["hifz_admin"], users["hifz_cashier"]
        ch_admin, ch_cashier = users["chaitanya_admin"], users["chaitanya_cashier"]
        note("schools, branches, users ready")

        ensure_classes(hifz_admin, hifz, tc, ["Hifz Level 1", "Hifz Level 2"])
        ensure_classes(hifz_admin, hifz, mp, ["Hifz Level 1"])
        ensure_classes(ch_admin, regular, chm, ["Class 1", "Class 2"])
        ensure_fee_setup(hifz_admin, hifz, tc, {"Hifz Level 1": 2000, "Hifz Level 2": 2500})
        ensure_fee_setup(hifz_admin, hifz, mp, {"Hifz Level 1": 1800})
        ensure_fee_setup(ch_admin, regular, chm, {"Class 1": 1500, "Class 2": 1600})
        note("classes, fee types, installments, fee structures, concession rules ready")

        tc_students = ensure_students(hifz_admin, hifz, tc, [
            ("Ayaan", "Khan", "Male", "Hifz Level 1", "A", "Hifz", "Imran"),
            ("Bilal", "Ahmed", "Male", "Hifz Level 1", "A", "Hifz", "Saleem"),
            ("Danish", "Ali", "Male", "Hifz Level 1", "A", "Hifz+Nazira", "Rashid"),
            ("Faizan", "Sheikh", "Male", "Hifz Level 1", "A", "Hifz", "Yusuf"),
            ("Hamza", "Qureshi", "Male", "Hifz Level 1", "A", "Hifz+Nazira", "Tariq"),
            ("Ibrahim", "Syed", "Male", "Hifz Level 1", "B", "Hifz", "Nadeem"),
            ("Junaid", "Mirza", "Male", "Hifz Level 1", "B", "Hifz", "Aslam"),
            ("Kareem", "Baig", "Male", "Hifz Level 2", "A", "Hifz", "Javed"),
            ("Luqman", "Pasha", "Male", "Hifz Level 2", "A", "Hifz+Nazira", "Waseem"),
            ("Musa", "Farooqui", "Male", "Hifz Level 2", "A", "Hifz", "Zaheer"),
        ])
        mp_students = ensure_students(hifz_admin, hifz, mp, [
            ("Nabeel", "Hussain", "Male", "Hifz Level 1", "A", "Hifz", "Arif"),
            ("Omar", "Siddiqui", "Male", "Hifz Level 1", "A", "Hifz", "Khalid"),
            ("Rayyan", "Ansari", "Male", "Hifz Level 1", "A", "Hifz+Nazira", "Sajid"),
            ("Saad", "Jaffer", "Male", "Hifz Level 1", "A", "Hifz", "Moin"),
        ])
        ch_students = ensure_students(ch_admin, regular, chm, [
            ("Aarav", "Reddy", "Male", "Class 1", "A", "Regular", "Suresh"),
            ("Bhavya", "Rao", "Female", "Class 1", "A", "Day-Scholar", "Ramesh"),
            ("Charan", "Naidu", "Male", "Class 1", "A", "Regular", "Mahesh"),
            ("Divya", "Sharma", "Female", "Class 2", "A", "Regular", "Rajesh"),
            ("Eshan", "Varma", "Male", "Class 2", "A", "Day-Scholar", "Naresh"),
            ("Farah", "Begum", "Female", "Class 2", "A", "Regular", "Anwar"),
        ])
        note(f"students ready: {len(tc_students)} + {len(mp_students)} + {len(ch_students)}")

        hifz_fee_activity(hifz_admin, hifz_cashier, hifz, tc, tc_students)
        simple_fee_activity(hifz_admin, hifz_admin, hifz, mp, mp_students, ["Nabeel", "Omar", "Rayyan"], 1800)
        simple_fee_activity(ch_admin, ch_cashier, regular, chm, ch_students, ["Aarav", "Bhavya", "Charan"], 1500)
        note("payments, a cancelled receipt, concession requests, a pending deposit ready")

        ensure_subjects(hifz_admin, hifz, tc, [("Quran Hifz", "Hifz"), ("Tajweed", "Deeniyath"),
                                               ("English", "Academic"), ("Mathematics", "Academic")])
        ensure_subjects(ch_admin, regular, chm, [("English", "Academic"), ("Mathematics", "Academic"),
                                                 ("Science", "Academic"), ("Drawing", "Non-Scholastic")])
        ensure_hifz(hifz_admin, hifz, tc, tc_students)
        note("subjects and Hifz targets, reward rules, progress, rewards ready")

        ensure_subjects(hifz_admin, hifz, tc, [("Nazira", "Hifz"), ("Fiqh", "Deeniyath"),
                                               ("Physical Education", "Non-Scholastic")])
        ensure_subjects(ch_admin, regular, chm, [("Sports", "Non-Scholastic")])
        ensure_report_cards(hifz_admin, hifz, tc, "Term 1 Exam", ["Hifz Level 1", "Hifz Level 2"], tc_students)
        ensure_report_cards(ch_admin, regular, chm, "Unit Test 1", ["Class 1", "Class 2"], ch_students)
        note("tests, grade scales, marks and attendance ready for report cards")

        print("Done.")
        print(f"  students={Student.query.count()} fee rows={StudentFee.query.count()} "
              f"receipts={FeeReceiptTransaction.query.count()} "
              f"concession requests={ConcessionRequest.query.count()} "
              f"remittances={RemittanceMaster.query.count()}")


def ensure_users_first(hifz: School):
    """Create only the SuperAdmin; the rest need branch ids."""
    role = Role.query.filter_by(name="SuperAdmin").first()
    db.session.add(User(
        username="superadmin", password=hash_user_password(secrets.token_urlsafe(12)), role="SuperAdmin",
        role_id=role.id, branch="AllBranches", location=LOCATION, school_id=hifz.id,
        default_school_id=hifz.id, is_active=True, is_first_login=False,
    ))
    db.session.commit()


if __name__ == "__main__":
    try:
        main()
    except SeedError as exc:
        print(f"\nSEED FAILED: {exc}")
        sys.exit(1)
