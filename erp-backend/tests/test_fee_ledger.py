"""Fee ledger tests for the multi-school application.

Part 1 is ported from MSHifzEdu's tests/test_phase2_transactions.py (every test that
does not need the remittance or report endpoints). Money assertions are unchanged.
Part 2 covers the rules that exist only here: school isolation, concession approval
limits, concession cancel, direct-concession permission and the payment-time rebate.

Runs strictly against an isolated SQLite :memory: database.
"""

from __future__ import annotations

import os
import sys
import unittest
from datetime import date
from decimal import Decimal
from unittest.mock import patch

from sqlalchemy.exc import OperationalError

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from extensions import db  # noqa: E402
from models import (  # noqa: E402
    AuditLog,
    ConcessionRequest,
    FeePayment,
    FeePaymentReversal,
    ImmutableLedgerError,
    Student,
    StudentFee,
    StudentFeeAdjustment,
)
from services.fee_calculation_service import aggregate_receipt_with_integrity  # noqa: E402
from services.fee_transaction_service import (  # noqa: E402
    FeeTransactionError,
    approve_concession_request_locked,
    cancel_concession_request_locked,
    cancel_payment,
    cancel_receipt,
    create_payment,
    run_in_locked_transaction,
    update_student_fee_locked,
)
from tests.fee_test_base import (  # noqa: E402
    ACADEMIC_YEAR,
    BRANCH_NAME,
    FeeLedgerTestCase,
    _DummyPyMySQLError,
)


def _fee(fee_id, fee_type_id, total, *, concession="0.00", paid="0.00", due=None, status="Pending",
         month="June Fee", student_id=101, school_id=1, branch_id=1, due_date=None):
    total_d, conc_d, paid_d = Decimal(total), Decimal(concession), Decimal(paid)
    return StudentFee(
        id=fee_id,
        student_id=student_id,
        fee_type_id=fee_type_id,
        total_fee=total_d,
        concession=conc_d,
        paid_amount=paid_d,
        due_amount=Decimal(due) if due is not None else total_d - conc_d - paid_d,
        status=status,
        academic_year=ACADEMIC_YEAR,
        month=month,
        is_active=True,
        school_id=school_id,
        branch_id=branch_id,
        due_date=due_date,
    )


def _legacy_payment(receipt_no, student_id, *, amount="100.00", gross="1000.00", installment="June Fee",
                    fee_type="Tuition Fee", branch_id=None, school_id=None, student_fee_id=None):
    return FeePayment(
        receipt_no=receipt_no,
        branch=BRANCH_NAME,
        branch_id=branch_id,
        school_id=school_id,
        location="Hyderabad",
        academic_year=ACADEMIC_YEAR,
        student_id=student_id,
        student_fee_id=student_fee_id,
        class_name="Hifz",
        section="A",
        installment_name=installment,
        fee_type=fee_type,
        gross_amount=Decimal(gross),
        concession_amount=Decimal("0.00"),
        net_payable=Decimal(gross),
        amount_paid=Decimal(amount),
        due_amount=Decimal(gross) - Decimal(amount),
        payment_mode="UPI",
        payment_date=date(2026, 6, 1),
        collected_by=1,
        collected_by_name="admin_a",
        status="A",
    )


# =====================================================================================
# PART 1 - ported from MSHifzEdu
# =====================================================================================
class PortedLedgerTests(FeeLedgerTestCase):
    def test_direct_posted_payment_idempotency_and_external_ref_separation(self):
        sf = _fee(10, 1, "5000.00", concession="1000.00")
        db.session.add(sf)
        db.session.commit()
        # Franchise rule: the 1000 already on the fee is approved history, so the
        # 500 sent with the payment is exactly the early-payment rebate (10% of 5000).
        self.add_legacy_concession_history(sf)

        payload = {
            "student_id": 101,
            "payment_mode": "UPI",
            "payment_date": "2026-06-10",
            "external_transaction_reference": "UTR99887766",
            "external_transaction_description": "GPay Father",
            "idempotency_key": "idem-key-001",
            "fee_allocations": [{"student_fee_id": 10, "amount": "1500.00", "concession_amount": "500.00"}],
        }
        r1 = self.client.post("/api/fees/payment", json=payload, headers=self._headers(self.cashier))
        self.assertEqual(r1.status_code, 201, r1.get_json())
        d1 = r1.get_json()
        self.assertEqual(d1["lifecycle_status"], "POSTED")
        self.assertEqual(d1["allocation_count"], 1)
        self.assertEqual(d1["external_transaction_reference"], "UTR99887766")
        self.assertIsNotNone(d1["receipt_transaction_id"])
        self.assertFalse(d1["idempotent_replay"])
        # Franchise receipt number: YY + branch code + running number
        self.assertEqual(d1["receipt_no"], "26TC1")

        # Replay with identical payload + idempotency_key -> HTTP 200 idempotent replay
        r2 = self.client.post("/api/fees/payment", json=payload, headers=self._headers(self.cashier))
        self.assertEqual(r2.status_code, 200)
        d2 = r2.get_json()
        self.assertTrue(d2["idempotent_replay"])
        self.assertEqual(d2["receipt_no"], d1["receipt_no"])
        self.assertEqual(FeePayment.query.filter_by(student_id=101).count(), 1)

        # Mismatched payload with same idempotency_key -> 409 IDEMPOTENCY_KEY_CONFLICT
        bad_payload = dict(payload)
        bad_payload["fee_allocations"] = [{"student_fee_id": 10, "amount": "1000.00", "concession_amount": "0.00"}]
        r3 = self.client.post("/api/fees/payment", json=bad_payload, headers=self._headers(self.cashier))
        self.assertEqual(r3.status_code, 409)
        self.assertEqual(r3.get_json()["error_code"], "IDEMPOTENCY_KEY_CONFLICT")

        # Verify persisted prior_paid_amount on subsequent Receipt B -> is_prior_paid_estimated=False
        payload_b = {
            "student_id": 101,
            "payment_mode": "Cash",
            "payment_date": "2026-06-15",
            "idempotency_key": "idem-key-002",
            "fee_allocations": [{"student_fee_id": 10, "amount": "1000.00", "concession_amount": "0.00"}],
        }
        rb = self.client.post("/api/fees/payment", json=payload_b, headers=self._headers(self.cashier))
        self.assertEqual(rb.status_code, 201)

        payments_b = FeePayment.query.filter_by(receipt_no=rb.get_json()["receipt_no"]).all()
        agg = aggregate_receipt_with_integrity(
            payments_b,
            all_student_active_payments=FeePayment.query.filter_by(student_id=101, status="A").all(),
            student_fees=[sf],
        )
        self.assertFalse(agg["is_prior_paid_estimated"])
        self.assertEqual(agg["prior_paid_estimation_method"], "PERSISTED_SNAPSHOT")
        self.assertEqual(agg["previously_paid"], 1500.0)
        self.assertEqual(agg["cumulative_paid"], 2500.0)

        # Tenancy columns are written on the ledger rows
        pay = FeePayment.query.filter_by(receipt_no=d1["receipt_no"]).first()
        self.assertEqual((pay.school_id, pay.branch_id), (1, 1))
        self.assertEqual(pay.receipt_transaction.school_id, 1)

    def test_cancel_receipt_a_after_receipt_b_worked_example_and_immutability(self):
        sf = _fee(11, 1, "5000.00", concession="1000.00")
        db.session.add(sf)
        db.session.commit()
        self.add_legacy_concession_history(sf)

        # Receipt A: txn_conc=500, paid=1500
        res_a, code_a = create_payment(
            current_user=self.cashier,
            student_id=101,
            academic_year=ACADEMIC_YEAR,
            idempotency_key="work-a",
            data={
                "payment_mode": "Cash",
                "payment_date": "2026-06-05",
                "fee_allocations": [{"student_fee_id": 11, "amount": 1500, "concession_amount": 500}],
            },
        )
        self.assertEqual(code_a, 201)

        # Receipt B: txn_conc=0, paid=1000
        res_b, code_b = create_payment(
            current_user=self.cashier,
            student_id=101,
            academic_year=ACADEMIC_YEAR,
            idempotency_key="work-b",
            data={
                "payment_mode": "Cash",
                "payment_date": "2026-06-06",
                "fee_allocations": [{"student_fee_id": 11, "amount": 1000, "concession_amount": 0}],
            },
        )
        self.assertEqual(code_b, 201)
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.concession)), Decimal("1500.00"))
        self.assertEqual(Decimal(str(sf.paid_amount)), Decimal("2500.00"))
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("1000.00"))

        # The cashier role may not cancel receipts
        rc_cashier = self.client.post(
            f"/api/fees/receipts/{res_a['receipt_no']}/cancel",
            json={"reason": "Parent paid wrong amount", "student_id": 101},
            headers=self._headers(self.cashier),
        )
        self.assertEqual(rc_cashier.status_code, 403, rc_cashier.get_json())

        # Admin cancels Receipt A while Receipt B stays active
        rc = self.client.post(
            f"/api/fees/receipts/{res_a['receipt_no']}/cancel",
            json={"reason": "Parent paid wrong amount", "student_id": 101},
            headers=self._headers(self.admin_a),
        )
        self.assertEqual(rc.status_code, 200, rc.get_json())
        self.assertEqual(rc.get_json()["cancelled_count"], 1)

        db.session.refresh(sf)
        # Pre-applied 1000 preserved, Receipt B (1000) preserved, due = 5000 - 1000 - 1000 = 3000
        self.assertEqual(Decimal(str(sf.concession)), Decimal("1000.00"))
        self.assertEqual(Decimal(str(sf.paid_amount)), Decimal("1000.00"))
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("3000.00"))
        self.assertEqual(sf.status, "Partial")

        pay_a = FeePayment.query.filter_by(receipt_no=res_a["receipt_no"]).first()
        pay_b = FeePayment.query.filter_by(receipt_no=res_b["receipt_no"]).first()
        self.assertEqual(pay_a.status, "I")
        self.assertEqual(pay_b.status, "A")

        rev = FeePaymentReversal.query.filter_by(original_payment_id=pay_a.id).first()
        self.assertIsNotNone(rev)
        self.assertEqual(Decimal(str(rev.reversed_amount_paid)), Decimal("1500.00"))
        self.assertEqual(Decimal(str(rev.reversed_txn_concession)), Decimal("500.00"))
        self.assertEqual(Decimal(str(rev.preserved_pre_concession)), Decimal("1000.00"))
        self.assertEqual(rev.school_id, 1)

        # Test ORM Immutability guards
        with self.assertRaises(ImmutableLedgerError):
            rev.reason = "tampered"
            db.session.flush()
        db.session.rollback()

        with self.assertRaises(ImmutableLedgerError):
            db.session.delete(rev)
            db.session.flush()
        db.session.rollback()

        with self.assertRaises(ImmutableLedgerError):
            pay_b = FeePayment.query.filter_by(receipt_no=res_b["receipt_no"]).first()
            pay_b.amount_paid = Decimal("999.00")
            db.session.flush()
        db.session.rollback()

        with self.assertRaises(ImmutableLedgerError):
            pay_a = FeePayment.query.filter_by(receipt_no=res_a["receipt_no"]).first()
            pay_a.status = "A"
            db.session.flush()
        db.session.rollback()

        # Expired status must still be checked against persisted DB status
        with self.assertRaises(ImmutableLedgerError):
            pay_a = FeePayment.query.filter_by(receipt_no=res_a["receipt_no"]).first()
            db.session.expire(pay_a, ["status"])
            pay_a.status = "A"
            db.session.flush()
        db.session.rollback()

        pay_b = FeePayment.query.filter_by(receipt_no=res_b["receipt_no"]).first()
        db.session.expire(pay_b, ["status"])
        pay_b.status = "I"
        db.session.flush()
        db.session.rollback()

    def test_franchise_cancel_url_accepts_post_and_delete(self):
        sf = _fee(12, 1, "2000.00")
        db.session.add(sf)
        db.session.commit()
        for verb, key in (("post", "url-a"), ("delete", "url-b")):
            res, _ = create_payment(
                current_user=self.cashier,
                student_id=101,
                academic_year=ACADEMIC_YEAR,
                idempotency_key=key,
                data={"payment_mode": "UPI", "payment_date": "2026-06-05",
                      "transaction_id": "UTR1", "transaction_id_description": "GPay",
                      "fee_allocations": [{"student_fee_id": 12, "amount": 500}]},
            )
            # no reason -> 400, nothing cancelled
            r_bad = getattr(self.client, verb)(
                f"/api/fees/receipt/{res['receipt_no']}/cancel", json={}, headers=self._headers(self.admin_a)
            )
            self.assertEqual(r_bad.status_code, 400, r_bad.get_json())
            r_ok = getattr(self.client, verb)(
                f"/api/fees/receipt/{res['receipt_no']}/cancel",
                json={"reason": "Wrong student"},
                headers=self._headers(self.admin_a),
            )
            self.assertEqual(r_ok.status_code, 200, r_ok.get_json())
            self.assertEqual(r_ok.get_json()["cancelled_count"], 1)
            db.session.refresh(sf)
            self.assertEqual(Decimal(str(sf.paid_amount)), Decimal("0.00"))
            self.assertEqual(Decimal(str(sf.due_amount)), Decimal("2000.00"))
            self.assertEqual(sf.status, "Pending")

    def test_fail_closed_legacy_reconciliation_and_gate2d_maker_checker_unblock(self):
        # (a) Stored paid_amount (1000) disagrees with FeePayment ledger sum (500)
        sf_mismatch = _fee(20, 1, "3000.00", paid="1000.00", status="Partial", month="July Fee")
        legacy_p = FeePayment(
            id=501,
            receipt_no="LEG-501",
            branch=BRANCH_NAME,
            location="Hyderabad",
            academic_year=ACADEMIC_YEAR,
            student_id=101,
            class_name="Hifz",
            section="A",
            installment_name="July Fee",
            fee_type="Tuition Fee",
            gross_amount=Decimal("3000.00"),
            concession_amount=Decimal("0.00"),
            net_payable=Decimal("3000.00"),
            amount_paid=Decimal("500.00"),
            due_amount=Decimal("2500.00"),
            payment_mode="Cash",
            payment_date=date(2026, 7, 1),
            collected_by=1,
            collected_by_name="admin_a",
            status="A",
        )
        # (b) Two duplicate StudentFee rows matching unlinked Exam Fee / One-Time -> AMBIGUOUS_MULTI_FEE
        sf_dup1 = _fee(21, 2, "1000.00", paid="200.00", status="Partial", month="One-Time")
        sf_dup2 = _fee(22, 2, "1000.00", month="One-Time")
        legacy_ambig = FeePayment(
            receipt_no="LEG-502",
            branch=BRANCH_NAME,
            location="Hyderabad",
            academic_year=ACADEMIC_YEAR,
            student_id=101,
            class_name="Hifz",
            section="A",
            installment_name="One-Time",
            fee_type="Exam Fee",
            gross_amount=Decimal("1000.00"),
            concession_amount=Decimal("0.00"),
            net_payable=Decimal("1000.00"),
            amount_paid=Decimal("200.00"),
            due_amount=Decimal("800.00"),
            payment_mode="Cash",
            payment_date=date(2026, 7, 2),
            collected_by=1,
            collected_by_name="admin_a",
            status="A",
        )
        db.session.add_all([sf_mismatch, legacy_p, sf_dup1, sf_dup2, legacy_ambig])
        db.session.commit()

        # Non-blocking operational collection: Cashier collects 500 on sf_mismatch AND 200 on sf_dup1
        # immediately without holding up parents, while emitting reconciliation_warning=True.
        r_collect_a = self.client.post(
            "/api/fees/payment",
            json={
                "student_id": 101,
                "payment_mode": "Cash",
                "payment_date": "2026-07-05",
                "fee_allocations": [{"student_fee_id": 20, "amount": "500.00", "concession_amount": "0.00"}],
            },
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_collect_a.status_code, 201, r_collect_a.get_json())
        self.assertTrue(r_collect_a.get_json()["reconciliation_warning"])
        db.session.refresh(sf_mismatch)
        self.assertEqual(Decimal(str(sf_mismatch.paid_amount)), Decimal("1500.00"))
        self.assertEqual(Decimal(str(sf_mismatch.due_amount)), Decimal("1500.00"))

        # Cancelling that new receipt restores pre-existing 1,000 balance (does NOT erase 500 legacy balance)
        r_cancel_c = self.client.post(
            f"/api/fees/receipts/{r_collect_a.get_json()['receipt_no']}/cancel",
            json={"reason": "Parent paid wrong item", "student_id": 101},
            headers=self._headers(self.admin_a),
        )
        self.assertEqual(r_cancel_c.status_code, 200, r_cancel_c.get_json())
        db.session.refresh(sf_mismatch)
        self.assertEqual(Decimal(str(sf_mismatch.paid_amount)), Decimal("1000.00"))
        self.assertEqual(Decimal(str(sf_mismatch.due_amount)), Decimal("2000.00"))

        # Still blocks genuine over-collection (> 3000 - 1000 = 2000) -> 409 INSUFFICIENT_FEE_BALANCE
        r_overpay = self.client.post(
            "/api/fees/payment",
            json={
                "student_id": 101,
                "payment_mode": "Cash",
                "payment_date": "2026-07-05",
                "fee_allocations": [{"student_fee_id": 20, "amount": "2500.00", "concession_amount": "0.00"}],
            },
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_overpay.status_code, 409)
        self.assertEqual(r_overpay.get_json()["error_code"], "INSUFFICIENT_FEE_BALANCE")

        r_collect_b = self.client.post(
            "/api/fees/payment",
            json={
                "student_id": 101,
                "payment_mode": "Cash",
                "payment_date": "2026-07-05",
                "fee_allocations": [{"student_fee_id": 21, "amount": "200.00", "concession_amount": "0.00"}],
            },
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_collect_b.status_code, 201, r_collect_b.get_json())
        self.assertTrue(r_collect_b.get_json()["reconciliation_warning"])

        # (MSHifzEdu calls GET /api/reports/fees/reconciliation-audit here; that report
        # endpoint is covered with the report tests, not in this file.)

        # The cashier role cannot propose an adjustment
        r_prop_cashier = self.client.post(
            "/api/fees/reconciliation/adjustments",
            json={"student_fee_id": 20, "adjustment_scope": "PAID_BALANCE", "delta_paid_amount": "500.00",
                  "reason": "x", "evidence_reference": "y"},
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_prop_cashier.status_code, 403)

        # Admin A proposes adjustment of +500 on sf_mismatch (aligning sf_mismatch=1000 with ledger 500 + adj 500)
        r_prop = self.client.post(
            "/api/fees/reconciliation/adjustments",
            json={
                "student_fee_id": 20,
                "adjustment_scope": "PAID_BALANCE",
                "delta_paid_amount": "500.00",
                "delta_concession": "0.00",
                "reason": "Legacy manual register cash entry",
                "evidence_reference": "REG-PAGE-14",
            },
            headers=self._headers(self.admin_a),
        )
        self.assertEqual(r_prop.status_code, 201, r_prop.get_json())
        adj_id = r_prop.get_json()["adjustment"]["id"]

        r_list = self.client.get(
            "/api/fees/reconciliation/adjustments?student_fee_id=20", headers=self._headers(self.admin_a)
        )
        self.assertEqual(r_list.status_code, 200, r_list.get_json())
        self.assertEqual([a["id"] for a in r_list.get_json()["adjustments"]], [adj_id])

        # Self-approval rejected via Maker-Checker segregation of duties
        r_self = self.client.post(
            f"/api/fees/reconciliation/adjustments/{adj_id}/approve",
            headers=self._headers(self.admin_a),
        )
        self.assertEqual(r_self.status_code, 403)
        self.assertEqual(r_self.get_json()["error_code"], "SEGREGATION_OF_DUTIES_REQUIRED")

        r_appr = self.client.post(
            f"/api/fees/reconciliation/adjustments/{adj_id}/approve",
            headers=self._headers(self.director_b),
        )
        self.assertEqual(r_appr.status_code, 200, r_appr.get_json())
        db.session.refresh(sf_mismatch)
        self.assertEqual(Decimal(str(sf_mismatch.paid_amount)), Decimal("1000.00"))
        self.assertEqual(Decimal(str(sf_mismatch.due_amount)), Decimal("2000.00"))

        # Subsequent payment after reconciliation succeeds with zero reconciliation warning!
        r_ok = self.client.post(
            "/api/fees/payment",
            json={
                "student_id": 101,
                "payment_mode": "Cash",
                "payment_date": "2026-07-06",
                "fee_allocations": [{"student_fee_id": 20, "amount": "500.00", "concession_amount": "0.00"}],
            },
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_ok.status_code, 201, r_ok.get_json())
        self.assertFalse(r_ok.get_json()["reconciliation_warning"])
        db.session.refresh(sf_mismatch)
        self.assertEqual(Decimal(str(sf_mismatch.paid_amount)), Decimal("1500.00"))

        # Finalized adjustment is ORM-immutable
        adj_row = db.session.get(StudentFeeAdjustment, adj_id)
        with self.assertRaises(ImmutableLedgerError):
            adj_row.reason = "altered after approval"
            db.session.flush()
        db.session.rollback()

    def test_gate2b2_cannot_reduce_below_collected_and_multi_line_cancel(self):
        sf1 = _fee(40, 1, "4000.00", month="September Fee")
        sf2 = _fee(41, 1, "4000.00", month="October Fee")
        sf3 = _fee(42, 2, "1000.00", month="One-Time")
        db.session.add_all([sf1, sf2, sf3])
        db.session.commit()

        # Post 3-line receipt R05
        res_m, code_m = create_payment(
            current_user=self.cashier,
            student_id=101,
            academic_year=ACADEMIC_YEAR,
            idempotency_key="multi-05",
            data={
                "payment_mode": "Cash",
                "payment_date": "2026-09-05",
                "fee_allocations": [
                    {"student_fee_id": 40, "amount": 3000, "concession_amount": 0},
                    {"student_fee_id": 41, "amount": 1000, "concession_amount": 0},
                    {"student_fee_id": 42, "amount": 500, "concession_amount": 0},
                ],
            },
        )
        self.assertEqual(code_m, 201)
        self.assertEqual(res_m["allocation_count"], 3)

        # Gate 2B2: trying to reduce sf1 total_fee below collected 3000 -> 409 CANNOT_REDUCE_BELOW_COLLECTED
        with self.assertRaises(FeeTransactionError) as ctx_red:
            update_student_fee_locked(
                current_user=self.admin_a,
                fee_id=40,
                academic_year=ACADEMIC_YEAR,
                total_fee=2000,
                concession=0,
            )
        self.assertEqual(ctx_red.exception.error_code, "CANNOT_REDUCE_BELOW_COLLECTED")

        # Partial DELETE /api/fees/payment/<id> on 3-line receipt rejected -> 409 PARTIAL_RECEIPT_CANCELLATION_NOT_ALLOWED
        first_pid = FeePayment.query.filter_by(receipt_no=res_m["receipt_no"]).first().id
        with self.assertRaises(FeeTransactionError) as ctx_part:
            cancel_payment(current_user=self.admin_a, payment_id=first_pid, reason="Partial attempt")
        self.assertEqual(ctx_part.exception.error_code, "PARTIAL_RECEIPT_CANCELLATION_NOT_ALLOWED")
        r_part = self.client.delete(
            f"/api/fees/payment/{first_pid}", json={"reason": "Partial attempt"}, headers=self._headers(self.admin_a)
        )
        self.assertEqual(r_part.status_code, 409, r_part.get_json())

        # Full atomic cancel_receipt reverts all 3 lines cleanly
        cres = cancel_receipt(
            current_user=self.admin_a,
            receipt_no=res_m["receipt_no"],
            reason="Cancel multi-line receipt",
            student_id=101,
        )
        self.assertEqual(cres["reversed_count"], 3)
        for sf_item in (sf1, sf2, sf3):
            db.session.refresh(sf_item)
            self.assertEqual(Decimal(str(sf_item.paid_amount)), Decimal("0.00"))
            self.assertEqual(sf_item.status, "Pending")

    def test_deadlock_retry_replays_from_start_cleanly(self):
        attempts = {"count": 0}

        def flaky_tx():
            attempts["count"] += 1
            if attempts["count"] == 1:
                raise OperationalError(
                    "UPDATE studentfees",
                    {},
                    _DummyPyMySQLError(1213, "Deadlock found when trying to get lock"),
                )
            return "committed-after-retry"

        with patch("services.fee_transaction_service.time.sleep", return_value=None):
            result = run_in_locked_transaction(flaky_tx, max_retries=2)
        self.assertEqual(result, "committed-after-retry")
        self.assertEqual(attempts["count"], 2)

    def test_concession_request_5000_pay_4500_then_approve_500_becomes_zero(self):
        sf = _fee(50, 1, "5000.00", month="November Fee")
        db.session.add(sf)
        db.session.commit()

        # 1. Accountant raises 500 concession request -> StudentFee stays Pending with Due 5000
        r_req = self.client.post(
            "/api/concessions/requests",
            json={
                "student_id": 101,
                "concession_title": "Sibling Concession",
                "academic_year": ACADEMIC_YEAR,
                "remarks": "Parent hardship request",
                "items": [{"student_fee_id": 50, "requested_amount": "500.00"}],
            },
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_req.status_code, 201, r_req.get_json())
        req_id = r_req.get_json()["requests"][0]["id"]
        self.assertEqual(r_req.get_json()["requests"][0]["branch_id"], 1)
        self.assertEqual(db.session.get(ConcessionRequest, req_id).school_id, 1)
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.concession)), Decimal("0.00"))
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("5000.00"))

        # Accountant cannot approve their own/any concession request
        r_unauth = self.client.post(
            f"/api/concessions/requests/{req_id}/approve",
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_unauth.status_code, 403)

        # 2. Parent pays 4500 before approval -> Paid = 4500, Due = 500, Partial
        r_pay = self.client.post(
            "/api/fees/payment",
            json={
                "student_id": 101,
                "payment_mode": "Cash",
                "payment_date": "2026-11-10",
                "fee_allocations": [{"student_fee_id": 50, "amount": "4500.00", "concession_amount": "0.00"}],
            },
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_pay.status_code, 201, r_pay.get_json())
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.paid_amount)), Decimal("4500.00"))
        self.assertEqual(Decimal(str(sf.concession)), Decimal("0.00"))
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("500.00"))
        self.assertEqual(sf.status, "Partial")

        # 3. Director approves 500 concession -> Concession becomes 500, Due becomes 0, Paid!
        r_app = self.client.post(
            f"/api/concessions/requests/{req_id}/approve",
            headers=self._headers(self.director_b),
        )
        self.assertEqual(r_app.status_code, 200, r_app.get_json())
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.concession)), Decimal("500.00"))
        self.assertEqual(Decimal(str(sf.paid_amount)), Decimal("4500.00"))
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("0.00"))
        self.assertEqual(sf.status, "Paid")

    def test_partial_installment_concession_request_reject_and_remaining_due_cap(self):
        sf_partial = _fee(51, 1, "17330.00", paid="16660.00", status="Partial", month="December Fee")
        sf_reject = _fee(52, 2, "5000.00", paid="4000.00", status="Partial", month="One-Time")
        db.session.add_all([sf_partial, sf_reject])
        db.session.commit()

        # Partial installment can raise request up to remaining due (670)
        r_part = self.client.post(
            "/api/concessions/requests",
            json={
                "student_id": 101,
                "concession_title": "Merit",
                "academic_year": ACADEMIC_YEAR,
                "items": [{"student_fee_id": 51, "requested_amount": "500.00"}],
            },
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_part.status_code, 201, r_part.get_json())
        req_part_id = r_part.get_json()["requests"][0]["id"]

        # Parent pays 300 on sf_partial (remaining due drops to 370 < 500)
        r_p = self.client.post(
            "/api/fees/payment",
            json={
                "student_id": 101,
                "payment_mode": "Cash",
                "payment_date": "2026-12-01",
                "fee_allocations": [{"student_fee_id": 51, "amount": "300.00"}],
            },
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_p.status_code, 201)

        # Approving full 500 now fails cleanly with CONCESSION_EXCEEDS_REMAINING_DUE
        r_too_high = self.client.post(
            f"/api/concessions/requests/{req_part_id}/approve",
            headers=self._headers(self.admin_a),
        )
        self.assertEqual(r_too_high.status_code, 409)
        self.assertEqual(r_too_high.get_json()["error_code"], "CONCESSION_EXCEEDS_REMAINING_DUE")

        # Approving adjusted 370 succeeds cleanly and settles sf_partial
        r_adj = self.client.post(
            f"/api/concessions/requests/{req_part_id}/approve",
            json={"approved_amount": "370.00"},
            headers=self._headers(self.admin_a),
        )
        self.assertEqual(r_adj.status_code, 200)
        db.session.refresh(sf_partial)
        self.assertEqual(Decimal(str(sf_partial.due_amount)), Decimal("0.00"))
        self.assertEqual(sf_partial.status, "Paid")

        # Raise + Reject flow leaves StudentFee untouched
        r_rej_req = self.client.post(
            "/api/concessions/requests",
            json={
                "student_id": 101,
                "concession_title": "Staff Discount",
                "academic_year": ACADEMIC_YEAR,
                "items": [{"student_fee_id": 52, "requested_amount": "500.00"}],
            },
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_rej_req.status_code, 201)
        rej_id = r_rej_req.get_json()["requests"][0]["id"]
        r_rej = self.client.post(
            f"/api/concessions/requests/{rej_id}/reject",
            json={"rejection_reason": "Documents missing"},
            headers=self._headers(self.admin_a),
        )
        self.assertEqual(r_rej.status_code, 200)
        db.session.refresh(sf_reject)
        self.assertEqual(Decimal(str(sf_reject.concession)), Decimal("0.00"))
        self.assertEqual(Decimal(str(sf_reject.due_amount)), Decimal("1000.00"))

    def test_partial_split_across_non_consecutive_installments_single_receipt(self):
        # July Fee (17330), Seat Reservation (30000 - skipped!), Security Deposit (5000)
        sf_july = _fee(60, 1, "17330.00", month="July Fee")
        sf_seat = _fee(61, 2, "30000.00", concession="5000.00", paid="20000.00", status="Partial",
                       month="Seat Reservation")
        sf_sec = _fee(62, 2, "5000.00", month="Security Deposit")
        db.session.add_all([sf_july, sf_seat, sf_sec])
        db.session.commit()

        # Parent pays half of July Fee (8,665) + half of Security Deposit (2,500), skipping sf_seat
        r_split = self.client.post(
            "/api/fees/payment",
            json={
                "student_id": 101,
                "payment_mode": "Cash",
                "payment_date": "2026-12-09",
                "idempotency_key": "split-multi-01",
                "fee_allocations": [
                    {"student_fee_id": 60, "amount": "8665.00", "concession_amount": "0.00"},
                    {"student_fee_id": 62, "amount": "2500.00", "concession_amount": "0.00"},
                ],
            },
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_split.status_code, 201, r_split.get_json())
        d = r_split.get_json()
        self.assertEqual(d["allocation_count"], 2)
        self.assertEqual(d["total_paid"], "11165.00")

        db.session.refresh(sf_july)
        db.session.refresh(sf_seat)
        db.session.refresh(sf_sec)
        self.assertEqual(Decimal(str(sf_july.paid_amount)), Decimal("8665.00"))
        self.assertEqual(Decimal(str(sf_july.due_amount)), Decimal("8665.00"))
        self.assertEqual(sf_july.status, "Partial")
        self.assertEqual(Decimal(str(sf_seat.paid_amount)), Decimal("20000.00"))
        self.assertEqual(Decimal(str(sf_sec.paid_amount)), Decimal("2500.00"))
        self.assertEqual(Decimal(str(sf_sec.due_amount)), Decimal("2500.00"))
        self.assertEqual(sf_sec.status, "Partial")

        # The read endpoints used by the payment screen answer for this student
        r_det = self.client.get("/api/fees/student-details/101", headers=self._headers(self.cashier))
        self.assertEqual(r_det.status_code, 200, r_det.get_json())
        by_id = {i["student_fee_id"]: i for i in r_det.get_json()["installments"]}
        self.assertEqual(by_id[60]["paidAmount"], 8665.0)
        self.assertEqual(by_id[60]["dueAmount"], 8665.0)
        self.assertIn("pending_concession_requested", by_id[60])
        r_hist = self.client.get("/api/fees/payments/101", headers=self._headers(self.cashier))
        self.assertEqual(r_hist.status_code, 200, r_hist.get_json())
        self.assertEqual(len(r_hist.get_json()), 2)
        self.assertIn("previous_due", r_hist.get_json()[0])
        r_rcpt = self.client.get("/api/reports/fees/student-receipts/101", headers=self._headers(self.cashier))
        self.assertEqual(r_rcpt.status_code, 200, r_rcpt.get_json())
        self.assertEqual(r_rcpt.get_json()["receipts"][0]["amount_paid"], 11165.0)

    def test_reconciliation_proposal_baseline_orphan_without_fees_and_unresolved_branch_fail_closed(self):
        """Cover #4, #5, #6 in fee_reconciliation_service."""
        from types import SimpleNamespace
        from services.fee_reconciliation_service import (
            list_student_fee_adjustments,
            propose_student_fee_adjustment,
            run_dry_run_reconciliation,
        )

        # #4: Stored paid=0, active ledger=40 -> proposing -10 must succeed (net 30 >= 0)
        sf = _fee(85, 1, "100.00", month="December Fee")
        db.session.add(sf)
        db.session.add(
            FeePayment(
                receipt_no="LEG-BASE-40",
                branch=BRANCH_NAME,
                location="Hyderabad",
                academic_year=ACADEMIC_YEAR,
                student_id=101,
                student_fee_id=85,
                class_name="Hifz",
                installment_name="December Fee",
                fee_type="Tuition Fee",
                gross_amount=Decimal("100.00"),
                concession_amount=Decimal("0.00"),
                net_payable=Decimal("100.00"),
                amount_paid=Decimal("40.00"),
                due_amount=Decimal("60.00"),
                payment_mode="Cash",
                payment_date=date.today(),
                status="A",
            )
        )
        # #5: Student 103 has no active StudentFee rows, only an unmapped legacy payment
        st103 = Student(
            student_id=103,
            admission_no="HTC2603",
            first_name="Omar",
            last_name="Farooq",
            academic_year=ACADEMIC_YEAR,
            branch=BRANCH_NAME,
            location="Hyderabad",
            clazz="Hifz",
            section="A",
            status="Active",
            school_id=1,
            branch_id=1,
        )
        db.session.add(st103)
        db.session.add(
            FeePayment(
                receipt_no="LEG-ORPHAN-103",
                branch=BRANCH_NAME,
                location="Hyderabad",
                academic_year=ACADEMIC_YEAR,
                student_id=103,
                student_fee_id=None,
                class_name="Hifz",
                installment_name="Unknown Fee",
                fee_type="Tuition Fee",
                gross_amount=Decimal("100.00"),
                concession_amount=Decimal("0.00"),
                net_payable=Decimal("100.00"),
                amount_paid=Decimal("50.00"),
                due_amount=Decimal("50.00"),
                payment_mode="Cash",
                payment_date=date.today(),
                status="A",
            )
        )
        db.session.commit()

        prop, status = propose_student_fee_adjustment(
            current_user=self.admin_a,
            data={
                "student_fee_id": 85,
                "adjustment_scope": "PAID_BALANCE",
                "delta_paid_amount": "-10.00",
                "reason": "Ledger offset test",
                "evidence_reference": "EV-BASE-1",
            },
        )
        self.assertEqual(status, 201, prop)

        dry = run_dry_run_reconciliation(
            current_user=self.admin_a,
            academic_year=ACADEMIC_YEAR,
            student_id=103,
        )
        self.assertEqual(dry["summary"]["ambiguous_orphan_payment_count"], 1)
        self.assertEqual(dry["orphan_payments"][0]["receipt_no"], "LEG-ORPHAN-103")

        # #6: Non-global Admin with unresolvable branch must fail closed (empty results)
        bad_admin = SimpleNamespace(user_id=99, role="Admin", branch="NONEXISTENT_BRANCH")
        self.assertEqual(list_student_fee_adjustments(current_user=bad_admin), [])
        dry_bad = run_dry_run_reconciliation(current_user=bad_admin, academic_year=ACADEMIC_YEAR)
        self.assertEqual(dry_bad["items"], [])
        self.assertEqual(dry_bad["orphan_payments"], [])

    def test_concession_request_proof_document_reuse_and_validation(self):
        """Verify student_document_id links across monthly requests and rejects cross-student docs."""
        from models import DocumentType, StudentDocument

        dt = DocumentType(id=1, code="CONC_PROOF", name="Income Certificate", is_active=True)
        sf_june = _fee(86, 1, "500.00", month="June Fee")
        sf_july = _fee(87, 1, "500.00", month="July Fee")
        st102 = Student(
            student_id=102,
            admission_no="HTC2602",
            first_name="Zaid",
            last_name="Ali",
            academic_year=ACADEMIC_YEAR,
            branch=BRANCH_NAME,
            location="Hyderabad",
            clazz="Hifz",
            section="A",
            status="Active",
            school_id=1,
            branch_id=1,
        )
        doc101 = StudentDocument(
            id=1,
            student_id=101,
            document_type_id=1,
            file_name="income_cert_101.pdf",
            file_path="Media/student_document/101/income_cert_101.pdf",
            mime_type="application/pdf",
        )
        doc102 = StudentDocument(
            id=2,
            student_id=102,
            document_type_id=1,
            file_name="income_cert_102.pdf",
            file_path="Media/student_document/102/income_cert_102.pdf",
            mime_type="application/pdf",
        )
        db.session.add_all([dt, sf_june, sf_july, st102, doc101, doc102])
        db.session.commit()

        # Month 1 & Month 2 reuse the same student_document_id=1
        for sf_id in (86, 87):
            r = self.client.post(
                "/api/concessions/requests",
                json={
                    "student_id": 101,
                    "concession_title": "Orphan",
                    "academic_year": ACADEMIC_YEAR,
                    "student_document_id": 1,
                    "items": [{"student_fee_id": sf_id, "requested_amount": "100.00"}],
                },
                headers=self._headers(self.cashier),
            )
            self.assertEqual(r.status_code, 201, r.get_json())

        # Listing returns document metadata for approver
        r_list = self.client.get(
            "/api/concessions/requests?status=Pending",
            headers=self._headers(self.admin_a),
        )
        self.assertEqual(r_list.status_code, 200, r_list.get_json())
        reqs = [x for x in r_list.get_json()["requests"] if x["student_fee_id"] in (86, 87)]
        self.assertEqual(len(reqs), 2)
        for row in reqs:
            self.assertEqual(row["student_document_id"], 1)
            self.assertEqual(row["document_type_name"], "Income Certificate")
            self.assertEqual(row["document_file_name"], "income_cert_101.pdf")

        # Cross-student document must be rejected
        r_bad_doc = self.client.post(
            "/api/concessions/requests",
            json={
                "student_id": 101,
                "concession_title": "Orphan",
                "academic_year": ACADEMIC_YEAR,
                "student_document_id": 2,
                "items": [{"student_fee_id": 86, "requested_amount": "50.00"}],
            },
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_bad_doc.status_code, 400)
        self.assertEqual(r_bad_doc.get_json().get("error_code"), "INVALID_STUDENT_DOCUMENT")

        # Non-integer document ID must be rejected
        r_nan = self.client.post(
            "/api/concessions/requests",
            json={
                "student_id": 101,
                "concession_title": "Orphan",
                "academic_year": ACADEMIC_YEAR,
                "student_document_id": "abc",
                "items": [{"student_fee_id": 86, "requested_amount": "50.00"}],
            },
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_nan.status_code, 400)
        self.assertEqual(r_nan.get_json().get("error_code"), "INVALID_DOCUMENT_ID")


# =====================================================================================
# PART 2 - rules of the multi-school application
# =====================================================================================
class ConcessionRuleTests(FeeLedgerTestCase):
    def _raise(self, sf_id, amount, user=None, student_id=101):
        r = self.client.post(
            "/api/concessions/requests",
            json={
                "student_id": student_id,
                "concession_title": "Hardship",
                "academic_year": ACADEMIC_YEAR,
                "items": [{"student_fee_id": sf_id, "requested_amount": amount}],
            },
            headers=self._headers(user or self.cashier),
        )
        self.assertEqual(r.status_code, 201, r.get_json())
        return r.get_json()["requests"][0]["id"]

    def test_raising_needs_student_concession_write(self):
        db.session.add(_fee(100, 1, "5000.00"))
        db.session.commit()
        self.grant(self.role_accountant, "administration.student.student-concession", ("read",))
        r = self.client.post(
            "/api/concessions/requests",
            json={"student_id": 101, "concession_title": "Hardship", "academic_year": ACADEMIC_YEAR,
                  "items": [{"student_fee_id": 100, "requested_amount": "100.00"}]},
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r.status_code, 403, r.get_json())
        self.assertEqual(ConcessionRequest.query.count(), 0)

    def test_same_person_may_raise_and_approve(self):
        sf = _fee(101, 1, "5000.00")
        db.session.add(sf)
        db.session.commit()
        req_id = self._raise(101, "400.00", user=self.admin_a)
        r = self.client.post(f"/api/concessions/requests/{req_id}/approve", headers=self._headers(self.admin_a))
        self.assertEqual(r.status_code, 200, r.get_json())
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.concession)), Decimal("400.00"))
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("4600.00"))

    def test_approved_amount_above_requested_is_refused(self):
        sf = _fee(102, 1, "5000.00")
        db.session.add(sf)
        db.session.commit()
        req_id = self._raise(102, "500.00")
        r = self.client.post(
            f"/api/concessions/requests/{req_id}/approve",
            json={"approved_amount": "500.01"},
            headers=self._headers(self.director_b),
        )
        self.assertEqual(r.status_code, 400, r.get_json())
        self.assertEqual(r.get_json()["error_code"], "APPROVED_EXCEEDS_REQUESTED")
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.concession)), Decimal("0.00"))
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("5000.00"))
        self.assertEqual(db.session.get(ConcessionRequest, req_id).status, "Pending")

        # a lower amount is fine
        r_low = self.client.post(
            f"/api/concessions/requests/{req_id}/approve",
            json={"approved_amount": "300.00"},
            headers=self._headers(self.director_b),
        )
        self.assertEqual(r_low.status_code, 200, r_low.get_json())
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.concession)), Decimal("300.00"))
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("4700.00"))

    def test_cancel_approved_concession_restores_the_fee(self):
        sf = _fee(103, 1, "5000.00")
        db.session.add(sf)
        db.session.commit()
        req_id = self._raise(103, "500.00")

        # a Pending request cannot be cancelled
        r_pending = self.client.post(
            f"/api/concessions/requests/{req_id}/cancel", json={"reason": "x"}, headers=self._headers(self.admin_a)
        )
        self.assertEqual(r_pending.status_code, 409, r_pending.get_json())
        self.assertEqual(r_pending.get_json()["error_code"], "CONCESSION_REQUEST_NOT_APPROVED")

        # parent pays 4500, then the 500 concession is approved -> fee is Paid
        r_pay = self.client.post(
            "/api/fees/payment",
            json={"student_id": 101, "payment_mode": "Cash", "payment_date": "2026-06-10",
                  "fee_allocations": [{"student_fee_id": 103, "amount": "4500.00"}]},
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_pay.status_code, 201, r_pay.get_json())
        r_app = self.client.post(f"/api/concessions/requests/{req_id}/approve", headers=self._headers(self.director_b))
        self.assertEqual(r_app.status_code, 200, r_app.get_json())
        db.session.refresh(sf)
        self.assertEqual(sf.status, "Paid")
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("0.00"))

        # reason is required
        r_no_reason = self.client.post(
            f"/api/concessions/requests/{req_id}/cancel", json={}, headers=self._headers(self.director_b)
        )
        self.assertEqual(r_no_reason.status_code, 400, r_no_reason.get_json())
        self.assertEqual(r_no_reason.get_json()["error_code"], "CANCEL_REASON_REQUIRED")

        # the cashier role may not cancel; nor may a role with write but no delete
        r_cashier = self.client.post(
            f"/api/concessions/requests/{req_id}/cancel", json={"reason": "x"}, headers=self._headers(self.cashier)
        )
        self.assertEqual(r_cashier.status_code, 403)
        self.grant(self.role_director, "fees.fee.concession-approval", ("read", "write"))
        r_no_delete = self.client.post(
            f"/api/concessions/requests/{req_id}/cancel", json={"reason": "x"}, headers=self._headers(self.director_b)
        )
        self.assertEqual(r_no_delete.status_code, 403)
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.concession)), Decimal("500.00"))

        logs_before = AuditLog.query.filter_by(table_name="concession_requests").count()
        r_cancel = self.client.post(
            f"/api/concessions/requests/{req_id}/cancel",
            json={"reason": "Approved by mistake"},
            headers=self._headers(self.admin_a),
        )
        self.assertEqual(r_cancel.status_code, 200, r_cancel.get_json())
        body = r_cancel.get_json()["request"]
        self.assertEqual(body["status"], "Cancelled")
        self.assertEqual(body["cancel_reason"], "Approved by mistake")
        self.assertEqual(body["cancelled_by"], self.admin_a.user_id)
        self.assertEqual(body["cancelled_by_name"], "admin_a")
        self.assertIsNotNone(body["cancelled_at"])
        self.assertFalse(body["is_legacy"])
        self.assertEqual(body["approved_amount"], 500.0)

        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.concession)), Decimal("0.00"))
        self.assertEqual(Decimal(str(sf.paid_amount)), Decimal("4500.00"))
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("500.00"))
        self.assertEqual(sf.status, "Partial")
        self.assertGreater(AuditLog.query.filter_by(table_name="concession_requests").count(), logs_before)

        # already cancelled -> refused, fee unchanged
        r_again = self.client.post(
            f"/api/concessions/requests/{req_id}/cancel", json={"reason": "again"}, headers=self._headers(self.admin_a)
        )
        self.assertEqual(r_again.status_code, 409, r_again.get_json())
        self.assertEqual(r_again.get_json()["error_code"], "CONCESSION_REQUEST_ALREADY_CANCELLED")
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("500.00"))

        # list shows the cancel fields
        r_list = self.client.get("/api/concessions/requests?status=Cancelled", headers=self._headers(self.admin_a))
        self.assertEqual(r_list.status_code, 200, r_list.get_json())
        rows = r_list.get_json()["requests"]
        self.assertEqual([x["id"] for x in rows], [req_id])
        self.assertEqual(rows[0]["cancel_reason"], "Approved by mistake")
        self.assertIn("is_legacy", rows[0])

    def test_cancel_unpaid_fee_goes_back_to_pending(self):
        sf = _fee(104, 1, "5000.00")
        db.session.add(sf)
        db.session.commit()
        req_id = self._raise(104, "5000.00")
        approve_concession_request_locked(current_user=self.admin_a, request_id=req_id)
        db.session.refresh(sf)
        self.assertEqual(sf.status, "Paid")
        out = cancel_concession_request_locked(current_user=self.admin_a, request_id=req_id, cancel_reason="Undo")
        self.assertEqual(out["request"]["status"], "Cancelled")
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.concession)), Decimal("0.00"))
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("5000.00"))
        self.assertEqual(sf.status, "Pending")
        # outside a request the service writes the audit rows itself, like approve does
        self.assertTrue(
            AuditLog.query.filter_by(table_name="concession_requests", record_id=str(req_id), action="UPDATE").count() >= 2
        )

    def test_direct_concession_routes_need_approval_permission(self):
        sf = _fee(105, 1, "5000.00")
        db.session.add(sf)
        db.session.commit()

        # assign-concession without the permission -> 403 telling the user to raise a request
        r_assign = self.client.post(
            "/api/fees/assign-concession",
            json={"student_id": 101, "concession_title": "Early Payment Rebate", "academic_year": ACADEMIC_YEAR,
                  "installments": [105]},
            headers=self._headers(self.cashier),
        )
        self.assertEqual(r_assign.status_code, 403, r_assign.get_json())
        self.assertEqual(r_assign.get_json()["error_code"], "CONCESSION_APPROVAL_REQUIRED")
        self.assertIn("concession request", r_assign.get_json()["error"])

        # PUT that changes the concession -> 403; PUT that keeps it -> allowed
        r_put = self.client.put(
            "/api/fees/student-fee/105", json={"total_fee": 5000, "concession": 250}, headers=self._headers(self.cashier)
        )
        self.assertEqual(r_put.status_code, 403, r_put.get_json())
        self.assertEqual(r_put.get_json()["error_code"], "CONCESSION_APPROVAL_REQUIRED")
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.concession)), Decimal("0.00"))
        r_put_same = self.client.put(
            "/api/fees/student-fee/105", json={"total_fee": 6000, "concession": 0}, headers=self._headers(self.cashier)
        )
        self.assertEqual(r_put_same.status_code, 200, r_put_same.get_json())
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.total_fee)), Decimal("6000.00"))
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("6000.00"))

        # with the permission both work
        r_put_admin = self.client.put(
            "/api/fees/student-fee/105", json={"total_fee": 6000, "concession": 250}, headers=self._headers(self.admin_a)
        )
        self.assertEqual(r_put_admin.status_code, 200, r_put_admin.get_json())
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.concession)), Decimal("250.00"))
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("5750.00"))
        r_assign_admin = self.client.post(
            "/api/fees/assign-concession",
            json={"student_id": 101, "concession_title": "Early Payment Rebate", "academic_year": ACADEMIC_YEAR,
                  "installments": [105]},
            headers=self._headers(self.admin_a),
        )
        self.assertEqual(r_assign_admin.status_code, 200, r_assign_admin.get_json())
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.concession)), Decimal("600.00"))  # 10% of 6000
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("5400.00"))


class PaymentTimeRebateTests(FeeLedgerTestCase):
    def _pay(self, sf_id, amount, concession, pay_date="2026-06-10", user=None):
        return self.client.post(
            "/api/fees/payment",
            json={"student_id": 101, "payment_mode": "Cash", "payment_date": pay_date,
                  "fee_allocations": [{"student_fee_id": sf_id, "amount": amount, "concession_amount": concession}]},
            headers=self._headers(user or self.cashier),
        )

    def test_rebate_needs_no_approval_until_the_rebate_date(self):
        on_time = _fee(110, 1, "5000.00", due_date=date(2026, 6, 10))
        late = _fee(111, 1, "5000.00", month="July Fee", due_date=date(2026, 6, 9))
        db.session.add_all([on_time, late])
        db.session.commit()

        r_ok = self._pay(110, "4500.00", "500.00")
        self.assertEqual(r_ok.status_code, 201, r_ok.get_json())
        db.session.refresh(on_time)
        self.assertEqual(Decimal(str(on_time.concession)), Decimal("500.00"))
        self.assertEqual(Decimal(str(on_time.paid_amount)), Decimal("4500.00"))
        self.assertEqual(Decimal(str(on_time.due_amount)), Decimal("0.00"))
        self.assertEqual(on_time.status, "Paid")
        self.assertEqual(ConcessionRequest.query.count(), 0)

        # one day after the rebate date -> approval needed
        r_late = self._pay(111, "4500.00", "500.00")
        self.assertEqual(r_late.status_code, 403, r_late.get_json())
        self.assertEqual(r_late.get_json()["error_code"], "CONCESSION_APPROVAL_REQUIRED")
        db.session.refresh(late)
        self.assertEqual(Decimal(str(late.concession)), Decimal("0.00"))
        self.assertEqual(Decimal(str(late.paid_amount)), Decimal("0.00"))
        self.assertEqual(FeePayment.query.filter_by(student_fee_id=111).count(), 0)

        # a user holding Approve Concession (write) may still give it
        r_admin = self._pay(111, "4500.00", "500.00", user=self.admin_a)
        self.assertEqual(r_admin.status_code, 201, r_admin.get_json())

    def test_rebate_is_capped_and_cannot_be_taken_twice(self):
        sf = _fee(112, 1, "5000.00")  # no rebate date -> not limited by date
        db.session.add(sf)
        db.session.commit()

        r_over = self._pay(112, "1000.00", "501.00")
        self.assertEqual(r_over.status_code, 403, r_over.get_json())
        self.assertEqual(r_over.get_json()["error_code"], "CONCESSION_APPROVAL_REQUIRED")
        self.assertEqual(r_over.get_json()["rebate_allowed"], 500.0)

        r_first = self._pay(112, "1000.00", "500.00")
        self.assertEqual(r_first.status_code, 201, r_first.get_json())
        r_second = self._pay(112, "1000.00", "500.00")
        self.assertEqual(r_second.status_code, 403, r_second.get_json())
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.concession)), Decimal("500.00"))
        self.assertEqual(Decimal(str(sf.paid_amount)), Decimal("1000.00"))
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("3500.00"))

    def test_fee_type_without_payment_rebate_rule_needs_approval(self):
        sf = _fee(113, 2, "1000.00", month="One-Time")  # Exam Fee: no "show in payment" rule
        db.session.add(sf)
        db.session.commit()
        r = self._pay(113, "900.00", "100.00")
        self.assertEqual(r.status_code, 403, r.get_json())
        self.assertEqual(r.get_json()["error_code"], "CONCESSION_APPROVAL_REQUIRED")
        # a rule that is not marked "show in payment" does not count either
        self.rebate_rule.show_in_payment = False
        tuition = _fee(114, 1, "5000.00")
        db.session.add(tuition)
        db.session.commit()
        r2 = self._pay(114, "4500.00", "500.00")
        self.assertEqual(r2.status_code, 403, r2.get_json())


class SchoolIsolationTests(FeeLedgerTestCase):
    def test_other_school_admin_cannot_approve_reject_or_cancel(self):
        self.make_school_b()
        sf = _fee(120, 1, "5000.00")
        db.session.add(sf)
        db.session.commit()
        pending = ConcessionRequest(
            student_id=101, student_fee_id=120, branch_id=1, school_id=1, branch=BRANCH_NAME,
            academic_year=ACADEMIC_YEAR, concession_title="Hardship", requested_amount=Decimal("500.00"),
            status="Pending", requested_by=3, requested_by_name="cashier_tc",
        )
        db.session.add(pending)
        db.session.commit()
        req_id = pending.id

        # School B's admin holds every permission, but only for school B's branches.
        # Tried with their own headers and with school A's ids forged into the headers.
        forged = {"X-School-ID": "1", "X-Branch-ID": "1"}
        for extra in ({}, forged):
            hdr = self._headers(self.admin_school_b, **extra)
            r_app = self.client.post(f"/api/concessions/requests/{req_id}/approve", headers=hdr)
            self.assertEqual(r_app.status_code, 403, r_app.get_json())
            r_rej = self.client.post(
                f"/api/concessions/requests/{req_id}/reject", json={"rejection_reason": "no"}, headers=hdr
            )
            self.assertEqual(r_rej.status_code, 403, r_rej.get_json())
            r_list = self.client.get("/api/concessions/requests?status=All", headers=hdr)
            self.assertEqual(r_list.status_code, 200, r_list.get_json())
            self.assertEqual(r_list.get_json()["requests"], [])
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.concession)), Decimal("0.00"))
        self.assertEqual(db.session.get(ConcessionRequest, req_id).status, "Pending")

        # School A approves; school B still cannot cancel it.
        r_ok = self.client.post(f"/api/concessions/requests/{req_id}/approve", headers=self._headers(self.admin_a))
        self.assertEqual(r_ok.status_code, 200, r_ok.get_json())
        for extra in ({}, forged):
            r_can = self.client.post(
                f"/api/concessions/requests/{req_id}/cancel",
                json={"reason": "not mine"},
                headers=self._headers(self.admin_school_b, **extra),
            )
            self.assertEqual(r_can.status_code, 403, r_can.get_json())
        db.session.refresh(sf)
        self.assertEqual(Decimal(str(sf.concession)), Decimal("500.00"))
        self.assertEqual(Decimal(str(sf.due_amount)), Decimal("4500.00"))
        self.assertEqual(db.session.get(ConcessionRequest, req_id).status, "Approved")

        # School B cannot take a fee or raise a request for school A's student either.
        for extra in ({}, forged):
            hdr = self._headers(self.admin_school_b, **extra)
            r_pay = self.client.post(
                "/api/fees/payment",
                json={"student_id": 101, "payment_mode": "Cash", "payment_date": "2026-06-10",
                      "fee_allocations": [{"student_fee_id": 120, "amount": "100.00"}]},
                headers=hdr,
            )
            self.assertIn(r_pay.status_code, (400, 403, 404), r_pay.get_json())
            r_raise = self.client.post(
                "/api/concessions/requests",
                json={"student_id": 101, "concession_title": "x", "academic_year": ACADEMIC_YEAR,
                      "items": [{"student_fee_id": 120, "requested_amount": "10.00"}]},
                headers=hdr,
            )
            self.assertIn(r_raise.status_code, (400, 403, 404), r_raise.get_json())
        self.assertEqual(FeePayment.query.count(), 0)
        self.assertEqual(ConcessionRequest.query.count(), 1)

    def test_same_branch_name_in_two_schools_receipts_stay_apart_on_cancel(self):
        self.make_school_b()
        sf_a = _fee(130, 1, "1000.00", paid="100.00", status="Partial")
        sf_b = _fee(230, 1, "1000.00", paid="100.00", status="Partial", student_id=201, school_id=2, branch_id=2)
        sf_a_july = _fee(131, 1, "1000.00", paid="100.00", status="Partial", month="July Fee")
        sf_b_july = _fee(231, 1, "1000.00", paid="100.00", status="Partial", month="July Fee",
                         student_id=201, school_id=2, branch_id=2)
        db.session.add_all([sf_a, sf_b, sf_a_july, sf_b_july])
        db.session.flush()
        # Old-style receipt number "01" used by BOTH schools; a second pair ("02") carries
        # only the branch NAME snapshot (no branch_id), as rows written before branch ids do.
        db.session.add_all([
            _legacy_payment("01", 101, branch_id=1, school_id=1, student_fee_id=130),
            _legacy_payment("01", 201, branch_id=2, school_id=2, student_fee_id=230),
            _legacy_payment("02", 101, school_id=1, installment="July Fee"),
            _legacy_payment("02", 201, school_id=2, installment="July Fee"),
        ])
        db.session.commit()

        def statuses(receipt_no):
            return {p.student_id: p.status for p in FeePayment.query.filter_by(receipt_no=receipt_no).all()}

        for receipt_no in ("01", "02"):
            r = self.client.post(
                f"/api/fees/receipt/{receipt_no}/cancel",
                json={"reason": "Entered twice"},
                headers=self._headers(self.admin_school_b),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(r.get_json()["cancelled_count"], 1)
            self.assertEqual(statuses(receipt_no), {101: "A", 201: "I"})

        db.session.refresh(sf_a)
        db.session.refresh(sf_b)
        self.assertEqual(Decimal(str(sf_a.paid_amount)), Decimal("100.00"))
        self.assertEqual(Decimal(str(sf_a.due_amount)), Decimal("900.00"))
        self.assertEqual(Decimal(str(sf_b.paid_amount)), Decimal("0.00"))
        self.assertEqual(Decimal(str(sf_b.due_amount)), Decimal("1000.00"))
        db.session.refresh(sf_a_july)
        db.session.refresh(sf_b_july)
        self.assertEqual(Decimal(str(sf_a_july.paid_amount)), Decimal("100.00"))
        self.assertEqual(Decimal(str(sf_b_july.paid_amount)), Decimal("0.00"))
        reversal_students = {r.student_id for r in FeePaymentReversal.query.all()}
        self.assertEqual(reversal_students, {201})

        # School A's own receipt, named explicitly by school B (also with forged headers): never touched.
        db.session.add(_legacy_payment("A-ONLY-7", 101, branch_id=1, school_id=1, installment="August Fee"))
        db.session.commit()
        for extra in ({}, {"X-School-ID": "1", "X-Branch-ID": "1"}):
            r_x = self.client.post(
                "/api/fees/receipts/A-ONLY-7/cancel",
                json={"reason": "not mine", "student_id": 101},
                headers=self._headers(self.admin_school_b, **extra),
            )
            self.assertIn(r_x.status_code, (403, 404), r_x.get_json())
            pid = FeePayment.query.filter_by(receipt_no="A-ONLY-7").first().id
            r_d = self.client.delete(
                f"/api/fees/payment/{pid}", json={"reason": "not mine"},
                headers=self._headers(self.admin_school_b, **extra),
            )
            self.assertIn(r_d.status_code, (403, 404), r_d.get_json())
        self.assertEqual(statuses("A-ONLY-7"), {101: "A"})

        # Oldest kind of row: only the branch NAME, no branch id and no school id.
        # The name matches school B's branch too, but the student belongs to school A.
        db.session.add(_legacy_payment("OLD-9", 101, installment="July Fee"))
        db.session.commit()
        r_old = self.client.post(
            "/api/fees/receipt/OLD-9/cancel", json={"reason": "not mine"},
            headers=self._headers(self.admin_school_b),
        )
        self.assertIn(r_old.status_code, (400, 403, 404), r_old.get_json())
        self.assertEqual(statuses("OLD-9"), {101: "A"})

        # School A's admin still cancels school A's "01" normally.
        r_a = self.client.post(
            "/api/fees/receipt/01/cancel", json={"reason": "Entered twice"}, headers=self._headers(self.admin_a)
        )
        self.assertEqual(r_a.status_code, 200, r_a.get_json())
        self.assertEqual(statuses("01"), {101: "I", 201: "I"})


class BackfillConcessionHistoryTests(FeeLedgerTestCase):
    def test_backfill_inserts_history_and_changes_no_amount(self):
        from scripts.backfill_concession_history import backfill_concession_history

        with_conc = _fee(140, 1, "5000.00", concession="750.00")
        no_conc = _fee(141, 1, "5000.00", month="July Fee")
        with_conc.created_by = self.cashier.user_id
        unknown_creator = _fee(142, 2, "1000.00", concession="100.00", month="One-Time")
        db.session.add_all([with_conc, no_conc, unknown_creator])
        db.session.commit()
        lines: list[str] = []

        dry = backfill_concession_history(apply=False, log=lines.append)
        self.assertEqual(dry["to_insert"], 1)
        self.assertEqual(dry["skipped_no_user"], 1)
        self.assertEqual(ConcessionRequest.query.count(), 0)

        done = backfill_concession_history(apply=True, fallback_user_id=self.admin_a.user_id, log=lines.append)
        self.assertEqual(done["inserted"], 2)
        rows = {r.student_fee_id: r for r in ConcessionRequest.query.all()}
        self.assertEqual(set(rows), {140, 142})
        self.assertEqual(rows[140].status, "Approved")
        self.assertTrue(rows[140].is_legacy)
        self.assertEqual(Decimal(str(rows[140].requested_amount)), Decimal("750.00"))
        self.assertEqual(Decimal(str(rows[140].approved_amount)), Decimal("750.00"))
        self.assertEqual(rows[140].requested_by, self.cashier.user_id)
        self.assertEqual(rows[142].requested_by, self.admin_a.user_id)
        self.assertEqual((rows[140].school_id, rows[140].branch_id), (1, 1))

        for sf, conc, due in ((with_conc, "750.00", "4250.00"), (no_conc, "0.00", "5000.00"),
                              (unknown_creator, "100.00", "900.00")):
            db.session.refresh(sf)
            self.assertEqual(Decimal(str(sf.concession)), Decimal(conc))
            self.assertEqual(Decimal(str(sf.due_amount)), Decimal(due))
            self.assertEqual(Decimal(str(sf.paid_amount)), Decimal("0.00"))
            self.assertEqual(sf.status, "Pending")

        # running it again adds nothing
        again = backfill_concession_history(apply=True, fallback_user_id=self.admin_a.user_id, log=lines.append)
        self.assertEqual(again["inserted"], 0)
        self.assertEqual(ConcessionRequest.query.count(), 2)

        # a legacy history row can be cancelled like any approved concession
        r = self.client.post(
            f"/api/concessions/requests/{rows[140].id}/cancel",
            json={"reason": "Old concession withdrawn"},
            headers=self._headers(self.admin_a),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertTrue(r.get_json()["request"]["is_legacy"])
        db.session.refresh(with_conc)
        self.assertEqual(Decimal(str(with_conc.concession)), Decimal("0.00"))
        self.assertEqual(Decimal(str(with_conc.due_amount)), Decimal("5000.00"))


class NumericBranchCodeReceiptTests(FeeLedgerTestCase):
    """A branch code made of digits must not be read as part of the counter."""

    def _pay(self, amount, key):
        payload = {
            "student_id": 101,
            "payment_mode": "UPI",
            "external_transaction_reference": "UTR-" + key, "external_transaction_description": "GPay",
            "payment_date": "2026-06-10",
            "idempotency_key": key,
            "fee_allocations": [{"student_fee_id": 10, "amount": amount}],
        }
        return self.client.post("/api/fees/payment", json=payload, headers=self._headers(self.cashier))

    def test_counter_continues_when_branch_code_is_digits(self):
        from models import BranchYearSequence

        db.session.add(_fee(10, 1, "5000.00"))

        self.branch.branch_code = "6129"
        seq = BranchYearSequence.query.filter_by(branch_id=self.branch.id).first()
        seq.last_receipt_no = 7618
        db.session.commit()

        first = self._pay("100.00", "numeric-code-1")
        self.assertEqual(first.status_code, 201, first.get_json())
        self.assertEqual(first.get_json()["receipt_no"], "2661297619")

        # Before the fix the whole of "2661297619" was read as the counter and
        # the next number no longer fitted the column.
        second = self._pay("100.00", "numeric-code-2")
        self.assertEqual(second.status_code, 201, second.get_json())
        self.assertEqual(second.get_json()["receipt_no"], "2661297620")
        db.session.expire_all()
        seq = BranchYearSequence.query.filter_by(branch_id=self.branch.id).first()
        self.assertEqual(seq.last_receipt_no, 7620)


if __name__ == "__main__":
    unittest.main()
