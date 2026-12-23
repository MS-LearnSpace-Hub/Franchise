"""Cash remittance, reconciliation dashboard and fee report tests.

Ported from the MSHifzEdu Phase 2 tests (tests/test_phase2_transactions.py) and
adapted to this application's URLs, role permissions and school/branch tenancy.
Runs against an isolated SQLite :memory: database; never touches .env or a real DB.
"""

from __future__ import annotations

import json
import os
import sys
import unittest
from datetime import date
from decimal import Decimal

import jwt

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from sqlalchemy import BigInteger, Integer  # noqa: E402
from sqlalchemy.exc import ArgumentError  # noqa: E402

from extensions import db, get_now, to_local_time  # noqa: E402
from models import (  # noqa: E402
    FeePayment,
    FeePaymentReversal,
    RemittanceMaster,
    RemittanceReceipt,
    RolePermission,
    Student,
    StudentFee,
    User,
)
from routes.fee_master_routes import bp as fee_master_bp  # noqa: E402
from routes.reconciliation_routes import bp as reconciliation_bp  # noqa: E402
from routes.remittance_routes import bp as remittance_bp  # noqa: E402
from routes.report_routes import bp as report_bp  # noqa: E402
from services.fee_transaction_service import (  # noqa: E402
    FeeTransactionError,
    cancel_receipt,
    compute_branch_fy_cash_summary_locked,
    create_payment,
    update_receipt_instrument_metadata,
)
from tests.fee_test_base import ACADEMIC_YEAR as AY, BRANCH_NAME, FeeLedgerTestCase  # noqa: E402

# SQLite only auto-numbers INTEGER primary keys; the BIGINT ones (audit_logs,
# remittance tables ...) are created as INTEGER for this in-memory database only.
for _table in db.metadata.tables.values():
    for _col in _table.primary_key.columns:
        if isinstance(_col.type, BigInteger):
            try:
                _col.type = _col.type.with_variant(Integer(), "sqlite")
            except ArgumentError:
                pass  # the model already declares its own SQLite type


def local_today() -> date:
    return to_local_time(get_now()).date()


class FeeRemittanceReportsTestCase(FeeLedgerTestCase):
    EXTRA_BLUEPRINTS = (
        (remittance_bp, None),
        (reconciliation_bp, None),
        (report_bp, None),
        (fee_master_bp, None),
    )

    def setUp(self):
        super().setUp()
        # School B: another school whose branch has the very same name
        self.make_school_b()
        self.admin_s2 = self.admin_school_b
        self.super_admin = User(
            user_id=5, username="root", password="hashed", role="SuperAdmin",
            branch="AllBranches", location="Hyderabad",
        )
        db.session.add(self.super_admin)
        db.session.commit()
        # The cashier may also look at the reconciliation dashboard
        self.grant(self.role_accountant, "fees.fee.reconciliation-dashboard", ("read",))

    # ------------------------------------------------------------------ helpers

    def _headers(self, user: User, *, year: str = AY, school_id: int | None = None) -> dict[str, str]:
        token = jwt.encode({"user_id": user.user_id}, self.app.config["SECRET_KEY"], algorithm="HS256")
        headers = {
            "Authorization": f"Bearer {token}",
            "X-Academic-Year": year,
            "X-Branch": BRANCH_NAME,
            "Content-Type": "application/json",
        }
        sid = school_id if school_id is not None else (user.default_school_id or None)
        if sid and sid != "all":
            headers["X-School-ID"] = str(sid)
        return headers

    def _fee(self, fee_id, student_id=101, total="10000.00", month="One-Time", fee_type_id=1, **extra):
        total_d = Decimal(total)
        values = dict(
            id=fee_id, student_id=student_id, fee_type_id=fee_type_id, total_fee=total_d,
            concession=Decimal("0.00"), paid_amount=Decimal("0.00"), due_amount=total_d,
            status="Pending", academic_year=AY, month=month, is_active=True,
        )
        values.update(extra)
        sf = StudentFee(**values)
        db.session.add(sf)
        db.session.commit()
        return sf

    def _pay(self, user, student_id, student_fee_id, amount, *, payment_date=None, key=None, mode="Cash"):
        data = {
            "student_id": student_id,
            "payment_mode": mode,
            "fee_allocations": [
                {"student_fee_id": student_fee_id, "amount": amount, "concession_amount": "0.00"}
            ],
        }
        if payment_date is not None:
            data["payment_date"] = payment_date.isoformat()
        payload, status = create_payment(
            current_user=user, student_id=student_id, academic_year=AY, data=data, idempotency_key=key
        )
        self.assertEqual(status, 201, payload)
        return payload["receipt_no"]

    def _legacy_payment(self, **overrides):
        values = dict(
            branch=BRANCH_NAME, branch_id=1, school_id=1, location="Hyderabad", academic_year=AY,
            student_id=101, class_name="Hifz", section="A", installment_name="One-Time",
            fee_type="Tuition Fee", gross_amount=Decimal("10000.00"), concession_amount=Decimal("0.00"),
            net_payable=Decimal("10000.00"), due_amount=Decimal("0.00"), payment_mode="Cash", status="A",
        )
        values.update(overrides)
        p = FeePayment(**values)
        db.session.add(p)
        return p

    def _remittance(self, **overrides):
        values = dict(
            branch_id=1, school_id=1, academic_year=AY, status="Pending", is_active=True,
            cash_in_hand=Decimal("0.00"), remaining_cash=Decimal("0.00"),
        )
        values.update(overrides)
        rm = RemittanceMaster(**values)
        db.session.add(rm)
        return rm

    def _cash_position(self, user, branch_id=1, **header_kw):
        r = self.client.get(
            f"/api/fees/remittance/cash-position?branch_id={branch_id}", headers=self._headers(user, **header_kw)
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        return r.get_json()

    def _set_status(self, user, rem_id, status, method="put"):
        return getattr(self.client, method)(
            f"/api/fees/remittance/{rem_id}/status", json={"status": status}, headers=self._headers(user)
        )

    def _month_wise(self, user=None, branch=BRANCH_NAME, **header_kw):
        r = self.client.get(
            f"/api/reports/reconciliation/month-wise?academic_year={AY}&branch={branch}",
            headers=self._headers(user or self.admin_a, **header_kw),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        return r.get_json()

    def _details(self, user=None, month=None, **header_kw):
        url = f"/api/reports/reconciliation/details?academic_year={AY}&branch={BRANCH_NAME}"
        if month:
            url += f"&month={month}"
        r = self.client.get(url, headers=self._headers(user or self.admin_a, **header_kw))
        self.assertEqual(r.status_code, 200, r.get_json())
        return r.get_json()

    # ------------------------------------------------------------------ ported tests

    def test_independent_hardcoded_fy_remittance_cash_position_and_metadata_edits(self):
        # Prior FY (before 2026-04-01): Cash 10000 (2026-03-31) minus Approved Remittance 6500 -> Opening 3500.00
        # Current FY: Cash 2000 (2026-04-01) + Cash 500 (2027-03-31) = 2500.00
        # Next FY (2027-04-01): Cash 900 (excluded from FY 2026-2027)
        self._fee(30, total="20000.00")
        common = dict(student_fee_id=30)
        self._legacy_payment(
            id=601, receipt_no="FY-P1", academic_year="2025-2026", amount_paid=Decimal("10000.00"),
            due_amount=Decimal("10000.00"), payment_date=date(2026, 3, 31), **common,
        )
        self._remittance(
            id=1, remittance_no="REM-PRIOR-1", business_date=date(2026, 3, 31), academic_year="2025-2026",
            cash_in_hand=Decimal("10000.00"), deposit_amount=Decimal("6500.00"),
            remaining_cash=Decimal("3500.00"), status="Approved",
        )
        self._legacy_payment(
            id=602, receipt_no="R04", amount_paid=Decimal("2000.00"), due_amount=Decimal("8000.00"),
            payment_date=date(2026, 4, 1), **common,
        )
        self._legacy_payment(
            id=603, receipt_no="R07", amount_paid=Decimal("500.00"), due_amount=Decimal("7500.00"),
            payment_date=date(2027, 3, 31), **common,
        )
        self._legacy_payment(
            id=604, receipt_no="R-NEXT", academic_year="2027-2028", amount_paid=Decimal("900.00"),
            due_amount=Decimal("6600.00"), payment_date=date(2027, 4, 1), **common,
        )
        db.session.commit()

        fy = dict(fy_start=date(2026, 4, 1), fy_end=date(2027, 3, 31), academic_year_hint=AY)
        summary = compute_branch_fy_cash_summary_locked(self.branch, **fy)
        self.assertEqual(summary["opening_balance"], Decimal("3500.00"))
        self.assertEqual(summary["fy_cash"], Decimal("2500.00"))
        self.assertEqual(summary["net_cash_in_hand"], Decimal("6000.00"))

        # The remittance screen reads the same figures
        pos = self._cash_position(self.cashier)
        self.assertEqual(pos["fy_opening_balance"], 3500.0)
        self.assertEqual(pos["fy_cash_collected"], 2500.0)
        self.assertEqual(pos["cash_in_hand"], 6000.0)
        self.assertEqual(pos["total_remitted"], 0.0)

        # Add Approved (5500), Pending (300), Rejected (1000) -> net cash = 6000 - 5800 = 200.00
        rm_app = self._remittance(
            id=2, remittance_no="REM-2", business_date=date(2026, 4, 5), cash_in_hand=Decimal("6000.00"),
            deposit_amount=Decimal("5500.00"), remaining_cash=Decimal("500.00"), status="Approved",
        )
        rm_pend = self._remittance(
            id=3, remittance_no="REM-3", business_date=date(2026, 4, 6), cash_in_hand=Decimal("500.00"),
            deposit_amount=Decimal("300.00"), remaining_cash=Decimal("200.00"), status="Pending",
        )
        self._remittance(
            id=4, remittance_no="REM-4", business_date=date(2026, 4, 7), cash_in_hand=Decimal("200.00"),
            deposit_amount=Decimal("1000.00"), remaining_cash=Decimal("200.00"), status="Rejected",
        )
        # Link R07 to Pending REM-3
        db.session.add(RemittanceReceipt(id=10, remittance_id=3, fee_receipt_id=603, receipt_amount=Decimal("500.00")))
        db.session.commit()

        summary2 = compute_branch_fy_cash_summary_locked(self.branch, **fy)
        self.assertEqual(summary2["fy_remitted"], Decimal("5800.00"))
        self.assertEqual(summary2["net_cash_in_hand"], Decimal("200.00"))
        pos2 = self._cash_position(self.cashier)
        self.assertEqual(pos2["total_remitted"], 5800.0)
        self.assertEqual(pos2["cash_in_hand"], 200.0)
        self.assertEqual(self._month_wise()[-1]["cash_in_hand"], 200.0)

        # (a) Switching unlinked R04 (2000 Cash) -> UPI drops cash 200 - 2000 < 0 -> CASH_POSITION_ALREADY_REMITTED
        with self.assertRaises(FeeTransactionError) as ctx_cash:
            update_receipt_instrument_metadata(
                current_user=self.admin_a, receipt_no="R04",
                data={"mode": "UPI", "transaction_id": "UPI-01"}, student_id=101, academic_year=AY,
            )
        self.assertEqual(ctx_cash.exception.error_code, "CASH_POSITION_ALREADY_REMITTED")

        # (b) Editing R07 linked to Pending remittance -> RECEIPT_LINKED_TO_PENDING_REMITTANCE
        with self.assertRaises(FeeTransactionError) as ctx_pend:
            update_receipt_instrument_metadata(
                current_user=self.admin_a, receipt_no="R07",
                data={"mode": "UPI", "transaction_id": "UPI-02"}, student_id=101, academic_year=AY,
            )
        self.assertEqual(ctx_pend.exception.status_code, 409)
        self.assertEqual(ctx_pend.exception.error_code, "RECEIPT_LINKED_TO_PENDING_REMITTANCE")

        # Approve REM-3 through the status endpoint, then the edit reports the Approved link
        r_stat = self._set_status(self.director_b, 3, "Approved", method="patch")
        self.assertEqual(r_stat.status_code, 200, r_stat.get_json())
        with self.assertRaises(FeeTransactionError) as ctx_app:
            update_receipt_instrument_metadata(
                current_user=self.admin_a, receipt_no="R07",
                data={"mode": "UPI", "transaction_id": "UPI-02"}, student_id=101, academic_year=AY,
            )
        self.assertEqual(ctx_app.exception.status_code, 409)
        self.assertEqual(ctx_app.exception.error_code, "RECEIPT_LINKED_TO_APPROVED_REMITTANCE")

        # Reject both so R04 (2000) is unremitted; Cash -> UPI then succeeds and net cash drops by 2000
        db.session.refresh(rm_pend)
        rm_app.status = "Rejected"
        rm_pend.status = "Rejected"
        db.session.commit()

        update_receipt_instrument_metadata(
            current_user=self.admin_a, receipt_no="R04",
            data={"mode": "UPI", "external_transaction_reference": "UPI-UNREMITTED-99"},
            student_id=101, academic_year=AY,
        )
        summary3 = compute_branch_fy_cash_summary_locked(self.branch, **fy)
        self.assertEqual(summary3["net_cash_in_hand"], Decimal("4000.00"))
        self.assertEqual(self._cash_position(self.cashier)["cash_in_hand"], 4000.0)

    def test_post_approved_remittance_cancellation_reflects_in_cash_ledger_and_remittance(self):
        today = local_today()
        fy_start_year = int(AY.split("-")[0])
        orig_date = date(fy_start_year, 9, 6)
        if orig_date > today:
            self.skipTest("needs a date after 6 September of the academic year")

        sf = self._fee(70, month="September Fee")

        # 1. Collect 5000 cash on 6th Sep
        rcp_no = self._pay(self.cashier, 101, 70, "5000.00", payment_date=orig_date, key="remit-cancel-01")
        self.assertEqual(self._cash_position(self.cashier)["cash_in_hand"], 5000.0)
        pid = db.session.query(FeePayment.id).filter_by(receipt_no=rcp_no).scalar()

        # 2. Pending remittance of 5000 linked to the receipt -> cancel is BLOCKED while Pending
        self._remittance(
            id=101, remittance_no="REM-TC-2026-0101", business_date=orig_date, deposit_type="Bank",
            bank_name="HDFC", cash_in_hand=Decimal("5000.00"), deposit_amount=Decimal("5000.00"),
        )
        db.session.add(RemittanceReceipt(id=101, remittance_id=101, fee_receipt_id=pid, receipt_amount=Decimal("5000.00")))
        db.session.commit()

        with self.assertRaises(FeeTransactionError) as ctx_pend:
            cancel_receipt(
                current_user=self.admin_a, receipt_no=rcp_no, reason="Should fail while pending", student_id=101
            )
        self.assertEqual(ctx_pend.exception.status_code, 409)
        self.assertEqual(ctx_pend.exception.error_code, "RECEIPT_LINKED_TO_PENDING_REMITTANCE")
        db.session.rollback()

        # 3. Approve the remittance -> Admin cancels the receipt later (today)
        r_app = self._set_status(self.director_b, 101, "Approved", method="patch")
        self.assertEqual(r_app.status_code, 200, r_app.get_json())

        c_data = cancel_receipt(
            current_user=self.admin_a, receipt_no=rcp_no, reason="Parent refund requested on 9th", student_id=101
        )
        self.assertTrue(c_data["post_remittance_adjustment"])
        self.assertEqual(len(c_data["linked_approved_remittances"]), 1)

        # Student balance restored
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.paid_amount)), Decimal("0.00"))
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("10000.00"))

        # 4. Month-wise & detailed ledger show the collection, the remittance and the cancellation
        mw = self._month_wise()
        sep_row = next(x for x in mw if x["particulars"] == f"Sep-{fy_start_year}")
        self.assertEqual(sep_row["debit"], 5000.0)
        self.assertEqual(sep_row["remitted_credit"], 5000.0)

        today_row = next(x for x in mw if x["particulars"] == today.strftime("%b-%Y"))
        self.assertEqual(today_row["cancelled_credit"], 5000.0)
        self.assertEqual(today_row["cash_in_hand"], -5000.0)

        det_rows = self._details()
        vtypes = [row["voucher_type"] for row in det_rows]
        self.assertIn("Fee Receipt", vtypes)
        self.assertIn("Remittance Deposit", vtypes)
        self.assertIn("Receipt Cancelled", vtypes)
        self.assertEqual(det_rows[-1]["cash_in_hand"], -5000.0)

        # 5. Cash position: 5000 cancelled today, cash in hand -5000 (allowed), nothing left to remit
        pos = self._cash_position(self.cashier)
        self.assertEqual(pos["today_cancelled"], 5000.0)
        self.assertEqual(pos["cash_in_hand"], -5000.0)
        self.assertEqual(pos["unremitted_receipts"], [])

        r_list = self.client.get(
            "/api/fees/remittance?branch_id=1&status=Approved", headers=self._headers(self.admin_a)
        )
        self.assertEqual(r_list.status_code, 200, r_list.get_json())
        self.assertTrue(r_list.get_json()[0]["has_cancelled_receipts"])
        self.assertEqual(r_list.get_json()[0]["cancelled_linked_amount"], 5000.0)
        self.assertEqual(r_list.get_json()[0]["receipts"][0]["cancel_reason"], "Parent refund requested on 9th")

        # 6. A later 8000 cash collection offsets the -5000 carry-forward to +3000
        self._pay(self.cashier, 101, 70, "8000.00", payment_date=today, key="remit-cancel-02")
        self.assertEqual(self._cash_position(self.cashier)["cash_in_hand"], 3000.0)

    def test_remittance_approval_permissions_conflict_and_stale_refresh(self):
        rem = self._remittance(
            id=201, remittance_no="REM-HYD-TEST-001", business_date=date.today(),
            cash_in_hand=Decimal("1000.00"), deposit_amount=Decimal("1000.00"),
        )
        db.session.commit()
        rem_id = rem.id

        # Cashier has no remittance-approvals permission
        r_denied = self._set_status(self.cashier, rem_id, "Approved")
        self.assertEqual(r_denied.status_code, 403, r_denied.get_json())
        db.session.refresh(rem)
        self.assertEqual(rem.status, "Pending")

        # An admin of ANOTHER school has the permission but not the branch
        r_other = self._set_status(self.admin_s2, rem_id, "Approved")
        self.assertEqual(r_other.status_code, 404, r_other.get_json())
        db.session.refresh(rem)
        self.assertEqual(rem.status, "Pending")

        r_bad = self._set_status(self.admin_a, rem_id, "Cancelled")
        self.assertEqual(r_bad.status_code, 400)

        # Admin approves
        r_app = self._set_status(self.admin_a, rem_id, "Approved")
        self.assertEqual(r_app.status_code, 200, r_app.get_json())
        self.assertEqual(r_app.get_json()["remittance_status"], "Approved")
        db.session.refresh(rem)
        self.assertEqual(rem.status, "Approved")
        first_approver = rem.approved_by
        self.assertEqual(first_approver, self.admin_a.user_id)

        # Same-status retry is idempotent 200 and keeps the first approver
        r_same = self._set_status(self.director_b, rem_id, "Approved", method="patch")
        self.assertEqual(r_same.status_code, 200, r_same.get_json())
        db.session.refresh(rem)
        self.assertEqual(rem.approved_by, first_approver)

        # Opposite decision returns 409 conflict
        r_opp = self._set_status(self.director_b, rem_id, "Rejected")
        self.assertEqual(r_opp.status_code, 409, r_opp.get_json())
        self.assertEqual(r_opp.get_json().get("error_code"), "REMITTANCE_ALREADY_FINALIZED")
        db.session.refresh(rem)
        self.assertEqual(rem.status, "Approved")

    def test_fy_reversal_scoping_and_undated_legacy_reconciliation(self):
        self._fee(
            80, total="500.00", month="May Fee", paid_amount=Decimal("100.00"),
            due_amount=Decimal("400.00"), status="Partial",
        )
        self._legacy_payment(
            receipt_no="LEG-UNDATED-01", installment_name="May Fee", gross_amount=Decimal("500.00"),
            net_payable=Decimal("500.00"), amount_paid=Decimal("100.00"), due_amount=Decimal("400.00"),
            payment_date=None,
        )
        db.session.commit()

        cancel_receipt(
            current_user=self.admin_a, receipt_no="LEG-UNDATED-01",
            reason="Test undated legacy cancel", student_id=101,
        )

        # Prior FY (2025-2026) must NOT include today's reversal in today_cancelled
        self.assertEqual(self._cash_position(self.cashier, year="2025-2026")["today_cancelled"], 0.0)

        today = local_today()
        in_fy = date(2026, 4, 1) <= today <= date(2027, 3, 31)
        r_curr = self.client.get(
            f"/api/fees/remittance/cash-position?branch_id=1&academic_year={AY}", headers=self._headers(self.cashier)
        )
        self.assertEqual(r_curr.status_code, 200, r_curr.get_json())
        if in_fy:
            # Current FY includes today's cancellation and the undated debit -> net 0.0
            self.assertEqual(r_curr.get_json()["today_cancelled"], 100.0)
            self.assertEqual(r_curr.get_json()["cash_in_hand"], 0.0)
            self.assertEqual(self._month_wise()[-1]["cash_in_hand"], 0.0)

        det = self._details()
        self.assertTrue(any(row.get("date_formatted") == "Undated (Legacy)" for row in det))
        if in_fy:
            self.assertEqual(det[-1]["cash_in_hand"], 0.0)

    def test_per_installment_due_canonical_membership_and_receipt_integrity(self):
        # #1 overpaid by 20 (100 gross, 10 conc, 110 paid -> 0 due); #2 underpaid (100, 10 conc, 20 paid -> 70 due)
        self._fee(
            81, total="100.00", month="July Fee", concession=Decimal("10.00"), paid_amount=Decimal("110.00"),
            due_amount=Decimal("0.00"), status="Paid", due_date=date(2026, 4, 1),
        )
        self._fee(
            82, total="100.00", month="August Fee", concession=Decimal("10.00"), paid_amount=Decimal("20.00"),
            due_amount=Decimal("70.00"), status="Partial", due_date=date(2026, 4, 1),
        )
        # Student 102: canonical due 60 (100 gross, 40 paid) even though the stored due_amount is 0
        db.session.add(Student(
            student_id=102, admission_no="HTC2602", first_name="Zaid", last_name="Ali", academic_year=AY,
            branch=BRANCH_NAME, branch_id=1, school_id=1, location="Hyderabad", clazz="Hifz", section="A",
            status="Active",
        ))
        db.session.commit()
        self._fee(
            83, student_id=102, total="100.00", month="June Fee", paid_amount=Decimal("40.00"),
            due_amount=Decimal("0.00"), status="Paid", due_date=date(2026, 4, 1),
        )
        # Another school's student must never appear in this school's reports
        self._fee(
            90, student_id=201, total="900.00", month="June Fee", concession=Decimal("50.00"),
            due_amount=Decimal("850.00"), due_date=date(2026, 4, 1),
        )

        r_std = self.client.get("/api/reports/fees/standard-due", headers=self._headers(self.admin_a))
        self.assertEqual(r_std.status_code, 200, r_std.get_json())
        by_sid = {row["student_id"]: row for row in r_std.get_json()}
        self.assertEqual(by_sid[101]["calculated_due_amount"], 70.0)
        self.assertIn(102, by_sid)
        self.assertEqual(by_sid[102]["calculated_due_amount"], 60.0)
        self.assertNotIn(201, by_sid)

        r_conc = self.client.get("/api/reports/fees/concession-report", headers=self._headers(self.admin_a))
        self.assertEqual(r_conc.status_code, 200, r_conc.get_json())
        conc_by_sid = {row["student_id"]: row for row in r_conc.get_json()["concessions"]}
        self.assertEqual(conc_by_sid[101]["calculated_due_amount"], 70.0)
        self.assertNotIn(201, conc_by_sid)
        self.assertIn("concession_requests", r_conc.get_json())

        r_due = self.client.get("/api/reports/fees/due", headers=self._headers(self.admin_a))
        self.assertEqual(r_due.status_code, 200, r_due.get_json())
        due_by_sid = {row["student_id"]: row for row in r_due.get_json()}
        self.assertIn(102, due_by_sid)
        self.assertEqual(due_by_sid[102]["calculated_due_amount"], 60.0)
        self.assertNotIn(201, due_by_sid)

        r_late = self.client.get("/api/reports/fees/late-due", headers=self._headers(self.admin_a))
        self.assertEqual(r_late.status_code, 200, r_late.get_json())
        self.assertIn(102, {row["student_id"] for row in r_late.get_json()})

        # The other school's admin sees only their own student
        r_due2 = self.client.get("/api/reports/fees/due", headers=self._headers(self.admin_s2))
        self.assertEqual({row["student_id"] for row in r_due2.get_json()}, {201})

        # R1 and R2 on a clean installment; cancelling R1 must not change R2's printed amounts
        self._fee(84, total="500.00", month="November Fee")
        r1 = self._pay(self.cashier, 101, 84, "100.00", key="r1-integrity")
        r2 = self._pay(self.cashier, 101, 84, "150.00", key="r2-integrity")

        def _receipt(no):
            r = self.client.get(f"/api/reports/fees/receipt/{no}?student_id=101", headers=self._headers(self.admin_a))
            self.assertEqual(r.status_code, 200, r.get_json())
            return r.get_json()

        r2_before = _receipt(r2)
        self.assertEqual(r2_before["paid"], 150.0)
        cancel_receipt(current_user=self.admin_a, receipt_no=r1, reason="Cancel R1", student_id=101)
        r2_after = _receipt(r2)
        for key in ("paid", "amount", "due", "consolidated_net_payable", "previously_paid", "cumulative_paid"):
            self.assertEqual(r2_before[key], r2_after[key])

        # Consolidated report lists both receipts when cancelled ones are asked for
        today = date.today().isoformat()
        r_cons = self.client.get(
            f"/api/reports/fees/consolidated?start_date={today}&end_date={today}&status=All",
            headers=self._headers(self.admin_a),
        )
        self.assertEqual(r_cons.status_code, 200, r_cons.get_json())
        self.assertEqual({row["receipt_no"] for row in r_cons.get_json()["line_items"]}, {r1, r2})
        r_cons_a = self.client.get(
            f"/api/reports/fees/consolidated?start_date={today}&end_date={today}",
            headers=self._headers(self.admin_a),
        )
        self.assertEqual(r_cons_a.get_json()["total_paid"], 150.0)

    def test_reconciliation_audit_reports_legacy_discrepancies(self):
        # (a) Stored paid_amount (1000) disagrees with the payment ledger (500)
        self._fee(
            20, total="3000.00", month="July Fee", paid_amount=Decimal("1000.00"),
            due_amount=Decimal("2000.00"), status="Partial",
        )
        self._legacy_payment(
            id=501, receipt_no="LEG-501", installment_name="July Fee", gross_amount=Decimal("3000.00"),
            net_payable=Decimal("3000.00"), amount_paid=Decimal("500.00"), due_amount=Decimal("2500.00"),
            payment_date=date(2026, 7, 1), collected_by=1, collected_by_name="admin_a",
        )
        # (b) Two duplicate fee rows matching one unlinked Exam Fee payment -> ambiguous
        self._fee(
            21, total="1000.00", fee_type_id=2, paid_amount=Decimal("200.00"),
            due_amount=Decimal("800.00"), status="Partial",
        )
        self._fee(22, total="1000.00", fee_type_id=2)
        self._legacy_payment(
            receipt_no="LEG-502", fee_type="Exam Fee", gross_amount=Decimal("1000.00"),
            net_payable=Decimal("1000.00"), amount_paid=Decimal("200.00"), due_amount=Decimal("800.00"),
            payment_date=date(2026, 7, 2), collected_by=1, collected_by_name="admin_a",
        )
        db.session.commit()

        r_audit = self.client.get(
            "/api/reports/fees/reconciliation-audit?student_id=101", headers=self._headers(self.admin_a)
        )
        self.assertEqual(r_audit.status_code, 200, r_audit.get_json())
        audit_data = r_audit.get_json()
        self.assertTrue(audit_data["dry_run"])
        self.assertGreaterEqual(audit_data["summary"]["discrepancy_count"], 2)

        # The cashier role has no fee-reconciliation-audit permission
        r_denied = self.client.get(
            "/api/reports/fees/reconciliation-audit?student_id=101", headers=self._headers(self.cashier)
        )
        self.assertEqual(r_denied.status_code, 403)

        # Another school's admin gets nothing about this student
        r_other = self.client.get(
            "/api/reports/fees/reconciliation-audit?student_id=101", headers=self._headers(self.admin_s2)
        )
        self.assertEqual(r_other.status_code, 200, r_other.get_json())
        self.assertEqual(r_other.get_json()["items"], [])

    # ------------------------------------------------------------------ new tests

    def test_two_schools_with_same_named_branch_do_not_mix_cash_positions(self):
        today = local_today()
        self._fee(40, student_id=101)
        self._fee(41, student_id=201)
        self._pay(self.admin_a, 101, 40, "1000.00", payment_date=today, key="s1-cash")
        self._pay(self.admin_s2, 201, 41, "700.00", payment_date=today, key="s2-cash")
        # An old row of school 2 that only carries the branch NAME (no branch_id)
        self._legacy_payment(
            receipt_no="S2-OLD", branch_id=None, school_id=2, student_id=201,
            amount_paid=Decimal("50.00"), payment_date=today,
        )
        db.session.commit()

        self.assertEqual(self._cash_position(self.admin_a, 1)["cash_in_hand"], 1000.0)
        self.assertEqual(self._cash_position(self.admin_s2, 2)["cash_in_hand"], 750.0)

        # Neither school can read the other's branch
        for user, other_branch in ((self.admin_a, 2), (self.admin_s2, 1), (self.cashier, 2)):
            r = self.client.get(
                f"/api/fees/remittance/cash-position?branch_id={other_branch}", headers=self._headers(user)
            )
            self.assertEqual(r.status_code, 403, r.get_json())

        # The dashboard resolves the shared name inside the caller's own school
        self.assertEqual(self._month_wise(self.admin_a)[-1]["cash_in_hand"], 1000.0)
        self.assertEqual(self._month_wise(self.admin_s2)[-1]["cash_in_hand"], 750.0)
        self.assertEqual(self._month_wise(self.admin_a, branch="All")[-1]["cash_in_hand"], 1000.0)
        # SuperAdmin: per selected school, or everything when no school is selected
        self.assertEqual(self._month_wise(self.super_admin, school_id=2)[-1]["cash_in_hand"], 750.0)
        self.assertEqual(self._month_wise(self.super_admin, branch="All")[-1]["cash_in_hand"], 1750.0)

        # A deposit of school 1 is checked against school 1's cash only, and linked to its own receipts
        r_over = self.client.post(
            "/api/fees/remittance",
            json={"branch_id": 1, "business_date": today.isoformat(), "deposit_amount": "1200"},
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_over.status_code, 400, r_over.get_json())
        self.assertEqual(r_over.get_json()["error_code"], "DEPOSIT_EXCEEDS_CASH_IN_HAND")

        r_other = self.client.post(
            "/api/fees/remittance",
            json={"branch_id": 2, "business_date": today.isoformat(), "deposit_amount": "100"},
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_other.status_code, 403, r_other.get_json())

        r_mismatch = self.client.post(
            "/api/fees/remittance",
            json={
                "branch_id": 1, "business_date": today.isoformat(), "deposit_amount": "600",
                "denominations": [{"denomination": 500, "quantity": 1}],
            },
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_mismatch.status_code, 400, r_mismatch.get_json())
        self.assertIn("Denomination mismatch", r_mismatch.get_json()["error"])

        form_headers = {k: v for k, v in self._headers(self.cashier).items() if k != "Content-Type"}
        r_ok = self.client.post(
            "/api/fees/remittance",
            data={
                "branch_id": "1", "business_date": today.isoformat(), "deposit_amount": "600",
                "deposit_type": "Bank", "bank_name": "HDFC",
                "denominations": json.dumps([{"denomination": 500, "quantity": 1}, {"denomination": 100, "quantity": 1}]),
            },
            headers=form_headers,
            content_type="multipart/form-data",
        )
        self.assertEqual(r_ok.status_code, 201, r_ok.get_json())
        body = r_ok.get_json()
        self.assertEqual(body["cash_in_hand"], 1000.0)
        self.assertEqual(body["remaining_cash"], 400.0)
        rem = db.session.get(RemittanceMaster, body["remittance_id"])
        self.assertEqual(rem.academic_year, AY)
        self.assertEqual(rem.school_id, 1)
        self.assertEqual(rem.status, "Pending")
        self.assertEqual(len(rem.denominations), 2)
        links = RemittanceReceipt.query.filter_by(remittance_id=rem.id).all()
        self.assertEqual([Decimal(str(link.receipt_amount)) for link in links], [Decimal("600.00")])
        self.assertEqual(db.session.get(FeePayment, links[0].fee_receipt_id).school_id, 1)

        pos = self._cash_position(self.cashier)
        self.assertEqual(pos["cash_in_hand"], 400.0)
        self.assertEqual([r["amount"] for r in pos["unremitted_receipts"]], [400.0])
        self.assertEqual(self._cash_position(self.admin_s2, 2)["cash_in_hand"], 750.0)

        # Rejecting the deposit gives the cash (and the receipt) back
        r_rej = self._set_status(self.admin_a, rem.id, "Rejected")
        self.assertEqual(r_rej.status_code, 200, r_rej.get_json())
        pos2 = self._cash_position(self.cashier)
        self.assertEqual(pos2["cash_in_hand"], 1000.0)
        self.assertEqual([r["amount"] for r in pos2["unremitted_receipts"]], [1000.0])

        # School 2 never sees school 1's remittance
        r_list2 = self.client.get("/api/fees/remittance", headers=self._headers(self.admin_s2))
        self.assertEqual(r_list2.get_json(), [])
        r_list1 = self.client.get("/api/fees/remittance", headers=self._headers(self.admin_a))
        self.assertEqual([r["id"] for r in r_list1.get_json()], [rem.id])

    def test_cancelled_cash_receipt_is_visible_on_reconciliation_dashboard(self):
        today = local_today()
        month_label = today.strftime("%b-%Y")
        self._fee(50)
        kept = self._pay(self.cashier, 101, 50, "1200.00", payment_date=today, key="keep-1")
        gone = self._pay(self.cashier, 101, 50, "800.00", payment_date=today, key="cancel-1")
        cancel_receipt(current_user=self.admin_a, receipt_no=gone, reason="Wrong student", student_id=101)

        # An old-style cancellation: only status 'I' on the payment row, no reversal row
        legacy = self._legacy_payment(
            receipt_no="OLD-CANCEL-1", amount_paid=Decimal("300.00"), payment_date=today,
            status="I", cancel_reason="Duplicate entry", updated_by=self.director_b.user_id,
        )
        db.session.commit()
        self.assertEqual(FeePaymentReversal.query.filter_by(original_payment_id=legacy.id).count(), 0)

        row = next(x for x in self._month_wise() if x["particulars"] == month_label)
        self.assertEqual(row["cash_collected"], 2300.0)
        self.assertEqual(row["debit"], 2300.0)
        self.assertEqual(row["cancelled_amount"], 1100.0)
        self.assertEqual(row["cancelled_credit"], 1100.0)
        self.assertEqual(row["cancelled_count"], 2)
        self.assertEqual(row["net_collection"], 1200.0)
        self.assertEqual(row["remitted_amount"], 0.0)
        self.assertEqual(row["balance"], 1200.0)
        self.assertEqual(row["cash_in_hand"], 1200.0)

        det = self._details(month=month_label)
        self.assertTrue(det[0]["is_opening"])
        cancelled = {r["receipt_no"]: r for r in det if r.get("is_cancelled_entry")}
        self.assertEqual(set(cancelled), {gone, "OLD-CANCEL-1"})

        c_new = cancelled[gone]
        self.assertEqual(c_new["voucher_type"], "Receipt Cancelled")
        self.assertEqual(c_new["credit"], 800.0)
        self.assertEqual(c_new["cancelled_by"], self.admin_a.user_id)
        self.assertEqual(c_new["cancelled_by_name"], "admin_a")
        self.assertEqual(c_new["cancel_reason"], "Wrong student")
        self.assertTrue(c_new["cancelled_at"].startswith(today.isoformat()))
        self.assertFalse(c_new["is_legacy_cancellation"])

        c_old = cancelled["OLD-CANCEL-1"]
        self.assertEqual(c_old["credit"], 300.0)
        self.assertEqual(c_old["cancelled_by_name"], "director_b")
        self.assertEqual(c_old["cancel_reason"], "Duplicate entry")
        self.assertTrue(c_old["is_legacy_cancellation"])

        # The receipts themselves stay listed as collected, flagged as cancelled
        receipts = {r["receipt_no"]: r for r in det if r.get("voucher_type") == "Fee Receipt"}
        self.assertEqual(set(receipts), {kept, gone, "OLD-CANCEL-1"})
        self.assertTrue(receipts[gone]["is_cancelled_receipt"])
        self.assertFalse(receipts[kept]["is_cancelled_receipt"])
        self.assertEqual(det[-1]["cash_in_hand"], 1200.0)

        # Same closing balance on the remittance screen; cancelled receipts cannot be remitted
        pos = self._cash_position(self.cashier)
        self.assertEqual(pos["cash_in_hand"], 1200.0)
        self.assertEqual(pos["total_cash_cancelled"], 1100.0)
        self.assertEqual([r["receipt_no"] for r in pos["unremitted_receipts"]], [kept])

        # The cashier role (dashboard read only) may view it; a user without the permission may not
        self.assertEqual(self._month_wise(self.cashier)[-1]["cash_in_hand"], 1200.0)
        RolePermission.query.filter_by(role_id=self.role_accountant.id).delete()
        db.session.commit()
        r_denied = self.client.get(
            f"/api/reports/reconciliation/month-wise?academic_year={AY}&branch={BRANCH_NAME}",
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_denied.status_code, 403)

    def test_rebate_date_update_is_branch_scoped(self):
        self._fee(60, student_id=101, month="June Fee", due_date=date(2026, 6, 10))
        self._fee(61, student_id=201, month="June Fee", due_date=date(2026, 6, 10))
        payload = {
            "installment_title": "June Fee", "academic_year": AY, "branch": BRANCH_NAME,
            "new_due_date": "2026-06-25",
        }

        r_denied = self.client.put("/api/update-rebate-date", json=payload, headers=self._headers(self.cashier))
        self.assertEqual(r_denied.status_code, 403)

        r_bad = self.client.put(
            "/api/update-rebate-date", json={**payload, "new_due_date": "25/06/2026"},
            headers=self._headers(self.admin_a),
        )
        self.assertEqual(r_bad.status_code, 400)

        r_ok = self.client.put("/api/update-rebate-date", json=payload, headers=self._headers(self.admin_a))
        self.assertEqual(r_ok.status_code, 200, r_ok.get_json())
        self.assertEqual(r_ok.get_json()["updated_count"], 1)
        self.assertEqual(db.session.get(StudentFee, 60).due_date, date(2026, 6, 25))
        # The other school's same-named branch is untouched
        self.assertEqual(db.session.get(StudentFee, 61).due_date, date(2026, 6, 10))

        r_dates = self.client.get(
            f"/api/current-rebate-dates?branch={BRANCH_NAME}", headers=self._headers(self.admin_a)
        )
        self.assertEqual(r_dates.status_code, 200, r_dates.get_json())
        self.assertEqual(
            r_dates.get_json()["rebate_dates"],
            [{"installment_title": "June Fee", "current_due_date": "2026-06-25",
              "has_mixed_dates": False, "student_count": 1}],
        )
        r_dates2 = self.client.get(
            f"/api/current-rebate-dates?branch={BRANCH_NAME}", headers=self._headers(self.admin_s2)
        )
        self.assertEqual(r_dates2.get_json()["rebate_dates"][0]["current_due_date"], "2026-06-10")


if __name__ == "__main__":
    unittest.main()
