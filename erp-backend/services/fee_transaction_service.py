from __future__ import annotations

import hashlib
import json
import random
import time
import uuid
from datetime import date, datetime
from decimal import Decimal
from types import SimpleNamespace
from typing import Any, Callable

from flask import g, has_request_context, request
from sqlalchemy import and_, func, or_
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import selectinload

from extensions import db, get_now
from helpers import (
    StudentRecordLockedError,
    assign_fee_to_student,
    auto_enroll_student_fee,
    ensure_student_editable_locked,
    get_effective_role_name,
    get_user_allowed_branches,
    has_global_branch_access,
    has_permission,
    resolve_branch_for_access,
    skip_scoping,
    user_can_access_branch,
)
from models import (
    AuditLog,
    Branch,
    ClassFeeStructure,
    Concession,
    ConcessionRequest,
    FeeInstallment,
    FeePayment,
    FeePaymentReversal,
    FeeReceiptTransaction,
    FeeType,
    ImmutableLedgerError,
    RemittanceMaster,
    RemittanceReceipt,
    Student,
    StudentAcademicRecord,
    StudentDocument,
    StudentFee,
    StudentFeeAdjustment,
    User,
)
from services.fee_calculation_service import (
    ZERO,
    _installment_key,
    quantize_money,
    to_decimal,
)
from services.sequence_service import SequenceService

ONE_CENT = Decimal("0.01")


class FeeTransactionError(Exception):
    """Structured transactional error mapped cleanly to HTTP responses."""

    def __init__(
        self,
        message: str,
        status_code: int = 400,
        error_code: str = "FEE_TRANSACTION_ERROR",
        details: dict[str, Any] | None = None,
    ):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.error_code = error_code
        self.details = details or {}

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "error": self.message,
            "error_code": self.error_code,
        }
        if self.details:
            payload.update(self.details)
        return payload


def _snapshot_actor(current_user: Any) -> tuple[int | None, Any]:
    """Capture actor ID and immutable attributes before entering retryable transactions."""
    if current_user is None:
        return None, None
    actor_id = getattr(current_user, "user_id", None)
    snapshot = SimpleNamespace(
        user_id=actor_id,
        username=getattr(current_user, "username", None),
        role=getattr(current_user, "role", None),
        branch=getattr(current_user, "branch", None),
        branch_id=getattr(current_user, "branch_id", None),
        is_active=getattr(current_user, "is_active", True),
    )
    return int(actor_id) if actor_id is not None else None, snapshot


def _load_actor_for_tx(actor_id: int | None, actor_snapshot: Any) -> Any:
    """Reload User inside the current session, falling back to the immutable snapshot."""
    if actor_id is not None:
        fresh = db.session.get(User, actor_id)
        if fresh is not None:
            return fresh
    return actor_snapshot


def _is_retryable_lock_error(exc: Exception) -> bool:
    if not isinstance(exc, OperationalError):
        return False
    orig = getattr(exc, "orig", None)
    args = getattr(orig, "args", ()) if orig is not None else ()
    if args and isinstance(args[0], int) and args[0] in (1213, 1205):
        return True
    msg = str(exc).lower()
    return "deadlock found" in msg or "lock wait timeout" in msg


def run_in_locked_transaction(fn: Callable[[], Any], *, max_retries: int = 2) -> Any:
    """
    Executes a transactional unit of work with bounded retry on MySQL InnoDB
    deadlocks (1213) and lock wait timeouts (1205). On retryable error, rolls back
    and clears session state so every retry restarts cleanly from Rank 1.
    """
    attempt = 0
    while True:
        try:
            result = fn()
            db.session.commit()
            return result
        except OperationalError as exc:
            db.session.rollback()
            db.session.remove()
            if _is_retryable_lock_error(exc) and attempt < max_retries:
                attempt += 1
                time.sleep(random.uniform(0.025, 0.075))
                continue
            raise
        except Exception:
            db.session.rollback()
            raise


def _record_audit_log_if_needed(
    *,
    table_name: str,
    record_id: str | int | None,
    action: str,
    old_data: dict[str, Any] | None = None,
    new_data: dict[str, Any] | None = None,
    user_id: int | None = None,
    module: str = "FEES",
) -> None:
    """
    When inside an HTTP request context, models.receive_before_flush logs AuditMixin
    changes automatically. Outside request context (CLI/unit tests), persist AuditLog
    explicitly so audit trail parity holds in every execution path.
    """
    if has_request_context():
        return
    ip_address = None
    if user_id is None and has_request_context():
        user_id = getattr(g, "user_id", None)
    db.session.add(
        AuditLog(
            table_name=table_name,
            record_id=str(record_id) if record_id is not None else None,
            module=module,
            action=action,
            old_data=old_data,
            new_data=new_data,
            user_id=user_id,
            ip_address=ip_address,
            timestamp=get_now(),
        )
    )


def _normalize_branch_label(branch_str: str | None) -> str:
    if not branch_str:
        return ""
    # The branch's own text only: no school name is assumed or stripped.
    return branch_str.strip().lower()


def branch_id_for(obj: Any, name_attr: str = "branch") -> int | None:
    """Branch id of a student / payment / request row.

    Uses the row's own branch_id first. Older rows that only carry the branch
    name are looked up inside the row's own school, because two schools may use
    the same branch name.
    """
    b_id = getattr(obj, "branch_id", None)
    if b_id:
        return int(b_id)
    name = getattr(obj, name_attr, None)
    if not name:
        return None
    found = resolve_branch_for_access(name, school_id=getattr(obj, "school_id", None))
    return found.id if found else None


def branch_scope_filter(model: Any, branch_obj: Branch | None, fallback_branch: str | None = None):
    """SQL condition: rows of `model` that belong to this branch.

    Matches on branch_id; rows written before branch_id existed are matched on
    the branch-name snapshot, restricted to the branch's own school.
    """
    aliases = resolve_branch_aliases(branch_obj, fallback_branch)
    if branch_obj is None:
        return model.branch.in_(aliases)
    legacy = and_(model.branch_id.is_(None), model.branch.in_(aliases))
    school_id = getattr(branch_obj, "school_id", None)
    if school_id is not None and hasattr(model, "school_id"):
        legacy = and_(legacy, or_(model.school_id == school_id, model.school_id.is_(None)))
    return or_(model.branch_id == branch_obj.id, legacy)


_ALL_BRANCH_WORDS = ("All", "All Branches", "AllBranches", "All Locations", "all", "all branches")


def visible_branches(current_user: Any, branch_hint: str | None = None) -> tuple[bool, list[Branch]]:
    """Branches whose money this user may see: (unrestricted, branches).

    SuperAdmin with no school and no branch picked is unrestricted; once a
    school is picked (X-School-ID) the view is that school's branches only, so
    one school's money never shows inside another school. Everyone else gets the
    branches they are allowed to work in (a school Admin: that school's
    branches only), narrowed to the branch picked in the header when there is one.
    """
    hinted = None
    if branch_hint and str(branch_hint).strip() not in _ALL_BRANCH_WORDS:
        hinted = resolve_branch_for_access(branch_hint)
        if hinted is None:
            return False, []
    if has_global_branch_access(current_user):
        if hinted is not None:
            return False, [hinted]
        picked_school = getattr(g, "school_id", None) if has_request_context() else None
        if picked_school:
            with skip_scoping():
                return False, Branch.query.filter(Branch.school_id == picked_school).all()
        return True, []
    with skip_scoping():
        allowed = get_user_allowed_branches(current_user)
        ids = set(allowed.get("ids") or set())
        if hinted is not None:
            ids &= {hinted.id}
        if not ids:
            return False, []
        return False, Branch.query.filter(Branch.id.in_(ids)).all()


def branches_scope_filter(model: Any, branch_objs: list[Branch]):
    return or_(*[branch_scope_filter(model, b) for b in branch_objs])


def _branch_key(row: Any) -> Any:
    return getattr(row, "branch_id", None) or _normalize_branch_label(getattr(row, "branch", None))


def resolve_branch_aliases(branch_obj: Branch | None, fallback_branch: str | None = None) -> list[str]:
    aliases: set[str] = set()
    candidates = []
    if branch_obj:
        if branch_obj.branch_name:
            candidates.append(branch_obj.branch_name)
        if branch_obj.branch_code:
            candidates.append(branch_obj.branch_code)
    if fallback_branch:
        candidates.append(fallback_branch)
    for raw in candidates:
        if not raw:
            continue
        aliases.add(raw)
        aliases.add(raw.strip())
    return [a for a in aliases if a]


def get_fy_bounds(ref_date: date | None = None, academic_year: str | None = None) -> tuple[date, date]:
    """
    Indian Financial Year (April 1 -> March 31). Uses payment_date when available,
    falling back to academic_year start year.
    """
    if ref_date is not None:
        start_year = ref_date.year if ref_date.month >= 4 else ref_date.year - 1
        return date(start_year, 4, 1), date(start_year + 1, 3, 31)
    if academic_year and "-" in academic_year:
        try:
            start_year = int(academic_year.split("-")[0].strip())
            return date(start_year, 4, 1), date(start_year + 1, 3, 31)
        except (ValueError, TypeError):
            pass
    today = date.today()
    start_year = today.year if today.month >= 4 else today.year - 1
    return date(start_year, 4, 1), date(start_year + 1, 3, 31)


def compute_branch_fy_cash_summary_locked(
    branch_obj: Branch,
    *,
    fy_start: date,
    fy_end: date,
    academic_year_hint: str | None = None,
) -> dict[str, Decimal]:
    """
    Single authoritative branch FY cash-position computation matching
    calculate_branch_cash_position:
    - opening_balance = max(0, SUM(Cash before fy_start) - SUM(Pending/Approved Remittance before fy_start))
    - net_cash_in_hand = opening_balance + SUM(FY Cash) - SUM(FY Pending/Approved Remittance)
    Must be called under Branch FOR UPDATE in cash-mutating flows.
    """
    cash_filter = and_(
        branch_scope_filter(FeePayment, branch_obj),
        FeePayment.status == "A",
        func.lower(func.trim(FeePayment.payment_mode)) == "cash",
    )

    prior_cash_q = (
        db.session.query(func.coalesce(func.sum(FeePayment.amount_paid), 0))
        .with_for_update(read=True)
        .filter(
            cash_filter,
            FeePayment.payment_date.isnot(None),
            FeePayment.payment_date < fy_start,
        )
    )
    prior_cash = quantize_money(to_decimal(prior_cash_q.scalar()) or ZERO)

    prior_remit_q = (
        db.session.query(func.coalesce(func.sum(RemittanceMaster.deposit_amount), 0))
        .with_for_update(read=True)
        .filter(
            RemittanceMaster.branch_id == branch_obj.id,
            RemittanceMaster.is_active == True,
            RemittanceMaster.status.in_(["Pending", "Approved"]),
            RemittanceMaster.business_date < fy_start,
        )
    )
    prior_remit = quantize_money(to_decimal(prior_remit_q.scalar()) or ZERO)

    opening_balance = max(ZERO, quantize_money(prior_cash - prior_remit))

    fy_date_pred = and_(
        FeePayment.payment_date.isnot(None),
        FeePayment.payment_date >= fy_start,
        FeePayment.payment_date <= fy_end,
    )
    if academic_year_hint:
        fy_date_pred = or_(
            fy_date_pred,
            and_(
                FeePayment.payment_date.is_(None),
                FeePayment.academic_year == academic_year_hint,
            ),
        )

    fy_cash_q = (
        db.session.query(func.coalesce(func.sum(FeePayment.amount_paid), 0))
        .with_for_update(read=True)
        .filter(
            cash_filter,
            fy_date_pred,
        )
    )
    fy_cash = quantize_money(to_decimal(fy_cash_q.scalar()) or ZERO)

    fy_remit_q = (
        db.session.query(func.coalesce(func.sum(RemittanceMaster.deposit_amount), 0))
        .with_for_update(read=True)
        .filter(
            RemittanceMaster.branch_id == branch_obj.id,
            RemittanceMaster.is_active == True,
            RemittanceMaster.status.in_(["Pending", "Approved"]),
            RemittanceMaster.business_date >= fy_start,
            RemittanceMaster.business_date <= fy_end,
        )
    )
    fy_remitted = quantize_money(to_decimal(fy_remit_q.scalar()) or ZERO)

    net_cash_in_hand = quantize_money(opening_balance + fy_cash - fy_remitted)
    return {
        "opening_balance": opening_balance,
        "fy_cash": fy_cash,
        "fy_remitted": fy_remitted,
        "net_cash_in_hand": net_cash_in_hand,
    }


def _student_has_branch_transfer_audit(student_id: int) -> bool:
    logs = (
        AuditLog.query.filter(
            AuditLog.table_name == "students",
            AuditLog.record_id == str(student_id),
            AuditLog.action == "UPDATE",
        )
        .all()
    )
    for log in logs:
        old_d = log.old_data if isinstance(log.old_data, dict) else {}
        new_d = log.new_data if isinstance(log.new_data, dict) else {}
        if "branch" in old_d and "branch" in new_d:
            if _normalize_branch_label(old_d.get("branch")) != _normalize_branch_label(new_d.get("branch")):
                return True
    return False


def classify_legacy_payment_mapping(
    payment: FeePayment,
    student: Student,
    student_fees: list[StudentFee],
    *,
    has_branch_transfer_history: bool | None = None,
) -> dict[str, Any]:
    """
    Classifies a single FeePayment row for legacy 1:1 StudentFee mapping without
    auto-mutating historical rows.
    """
    if getattr(payment, "student_fee_id", None) is not None:
        return {
            "payment_id": payment.id,
            "classification": "DIRECT_FK",
            "matched_student_fee_id": payment.student_fee_id,
            "candidate_student_fee_ids": [payment.student_fee_id],
        }

    if has_branch_transfer_history is None:
        has_branch_transfer_history = _student_has_branch_transfer_audit(student.student_id)

    p_branch_id = branch_id_for(payment)
    s_branch_id = branch_id_for(student)
    branch_mismatch = (
        (p_branch_id is not None and s_branch_id is not None and p_branch_id != s_branch_id)
        or (
            p_branch_id is None
            and s_branch_id is None
            and bool(payment.branch)
            and bool(student.branch)
            and _normalize_branch_label(payment.branch) != _normalize_branch_label(student.branch)
        )
    )
    if has_branch_transfer_history or branch_mismatch:
        return {
            "payment_id": payment.id,
            "classification": "AMBIGUOUS_BRANCH_HISTORY",
            "matched_student_fee_id": None,
            "candidate_student_fee_ids": [],
        }

    p_key = _installment_key(payment.fee_type, payment.installment_name)
    candidates = []
    for sf in student_fees:
        if not sf.is_active:
            continue
        if payment.academic_year and sf.academic_year and payment.academic_year != sf.academic_year:
            continue
        sf_type_name = sf.fee_type.feetype if sf.fee_type else "General"
        if _installment_key(sf_type_name, sf.month) == p_key:
            candidates.append(sf.id)

    if len(candidates) == 1:
        return {
            "payment_id": payment.id,
            "classification": "EXACT_1_TO_1",
            "matched_student_fee_id": candidates[0],
            "candidate_student_fee_ids": candidates,
        }
    if len(candidates) > 1:
        return {
            "payment_id": payment.id,
            "classification": "AMBIGUOUS_MULTI_FEE",
            "matched_student_fee_id": None,
            "candidate_student_fee_ids": candidates,
        }
    return {
        "payment_id": payment.id,
        "classification": "UNMAPPED_ORPHAN",
        "matched_student_fee_id": None,
        "candidate_student_fee_ids": [],
    }


def _approved_adjustments_by_sf(student_fee_ids: list[int]) -> dict[int, tuple[Decimal, Decimal]]:
    if not student_fee_ids:
        return {}
    rows = (
        db.session.query(
            StudentFeeAdjustment.student_fee_id,
            func.coalesce(func.sum(StudentFeeAdjustment.delta_paid_amount), 0),
            func.coalesce(func.sum(StudentFeeAdjustment.delta_concession), 0),
        )
        .filter(
            StudentFeeAdjustment.student_fee_id.in_(student_fee_ids),
            StudentFeeAdjustment.approval_status == "APPROVED",
        )
        .group_by(StudentFeeAdjustment.student_fee_id)
        .all()
    )
    out: dict[int, tuple[Decimal, Decimal]] = {}
    for sf_id, d_paid, d_conc in rows:
        out[int(sf_id)] = (
            quantize_money(to_decimal(d_paid) or ZERO),
            quantize_money(to_decimal(d_conc) or ZERO),
        )
    return out


def compute_sf_reconciliation_diagnostics(
    sf: StudentFee,
    student: Student,
    all_student_fees: list[StudentFee],
    active_payments: list[FeePayment],
    *,
    approved_paid_adjustment: Decimal = ZERO,
    has_branch_transfer_history: bool | None = None,
    preclassified_legacy_mappings: dict[int, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """
    Computes reconciliation status for a single StudentFee row without mutating DB.
    Used by fail-closed Gate 2B payment posting and Gate 2D dry-run audit.
    """
    if has_branch_transfer_history is None:
        has_branch_transfer_history = _student_has_branch_transfer_audit(student.student_id)

    sf_type_name = sf.fee_type.feetype if sf.fee_type else "General"
    sf_key = _installment_key(sf_type_name, sf.month)

    mapped_payments: list[FeePayment] = []
    ambiguous_payment_ids: list[int] = []
    reasons: list[str] = []

    for p in active_payments:
        if p.status != "A":
            continue
        if p.academic_year and sf.academic_year and p.academic_year != sf.academic_year:
            continue
        if preclassified_legacy_mappings is not None and p.id in preclassified_legacy_mappings:
            mapping = preclassified_legacy_mappings[p.id]
        else:
            mapping = classify_legacy_payment_mapping(
                p,
                student,
                all_student_fees,
                has_branch_transfer_history=has_branch_transfer_history,
            )
        cls = mapping["classification"]
        if cls in ("DIRECT_FK", "EXACT_1_TO_1") and mapping["matched_student_fee_id"] == sf.id:
            mapped_payments.append(p)
        elif cls == "AMBIGUOUS_BRANCH_HISTORY":
            p_key = _installment_key(p.fee_type, p.installment_name)
            if p_key == sf_key or not sf_key[0] or p.academic_year in (None, sf.academic_year):
                ambiguous_payment_ids.append(p.id)
                if "AMBIGUOUS_BRANCH_HISTORY" not in reasons:
                    reasons.append("AMBIGUOUS_BRANCH_HISTORY")
        elif cls == "AMBIGUOUS_MULTI_FEE" and sf.id in mapping["candidate_student_fee_ids"]:
            ambiguous_payment_ids.append(p.id)
            if "AMBIGUOUS_MULTI_FEE" not in reasons:
                reasons.append("AMBIGUOUS_MULTI_FEE")
        elif cls == "UNMAPPED_ORPHAN":
            p_key = _installment_key(p.fee_type, p.installment_name)
            if (
                p_key == sf_key
                or (p_key[0] and p_key[0] == sf_key[0])
                or (p_key[1] and p_key[1] == sf_key[1])
            ):
                ambiguous_payment_ids.append(p.id)
                if "UNMAPPED_ORPHAN" not in reasons:
                    reasons.append("UNMAPPED_ORPHAN")

    gross = quantize_money(to_decimal(sf.total_fee) or ZERO)
    conc = quantize_money(to_decimal(sf.concession) or ZERO)
    stored_paid = quantize_money(to_decimal(sf.paid_amount) or ZERO)
    stored_due = quantize_money(to_decimal(sf.due_amount) or ZERO)

    ledger_active_paid = quantize_money(
        sum((quantize_money(to_decimal(p.amount_paid) or ZERO) for p in mapped_payments), ZERO)
    )
    authoritative_paid = quantize_money(ledger_active_paid + quantize_money(approved_paid_adjustment))
    net_payable = max(ZERO, quantize_money(gross - conc))
    calculated_due = max(ZERO, quantize_money(net_payable - authoritative_paid))

    if gross < ZERO or conc < ZERO or stored_paid < ZERO or conc > gross:
        reasons.append("NEGATIVE_OR_OVER_CONCESSION_ANOMALY")
    if authoritative_paid > net_payable + ONE_CENT:
        reasons.append("LEDGER_EXCEEDS_NET_PAYABLE")
    if abs(authoritative_paid - stored_paid) > ONE_CENT:
        reasons.append("BALANCE_DISCREPANCY")
    if abs(stored_due - calculated_due) > ONE_CENT:
        reasons.append("DUE_MISMATCH")

    is_reconciled = len(reasons) == 0 and len(ambiguous_payment_ids) == 0
    return {
        "is_reconciled": is_reconciled,
        "reasons": reasons,
        "student_fee_id": sf.id,
        "mapped_payments": mapped_payments,
        "ambiguous_payment_ids": sorted(set(ambiguous_payment_ids)),
        "gross_fee": float(gross),
        "stored_concession": float(conc),
        "stored_paid_amount": float(stored_paid),
        "ledger_active_paid": float(ledger_active_paid),
        "approved_paid_adjustments": float(quantize_money(approved_paid_adjustment)),
        "authoritative_paid_decimal": authoritative_paid,
        "stored_due_amount": float(stored_due),
        "calculated_due_amount": float(calculated_due),
    }


def _recompute_student_fee_from_active_ledger(
    sf: StudentFee,
    student: Student,
    all_student_fees: list[StudentFee],
    *,
    has_branch_transfer_history: bool,
    extra_paid_offset: Decimal = ZERO,
) -> dict[str, Decimal]:
    """
    Recomputes StudentFee operational balances (paid_amount, due_amount, status)
    strictly from remaining active mapped payments + approved reconciliation adjustments,
    preserving sf.concession as adjusted by caller. Never restores stale snapshots.
    """
    active_payments = (
        FeePayment.query.with_for_update()
        .filter(
            FeePayment.student_id == student.student_id,
            FeePayment.status == "A",
            or_(
                FeePayment.academic_year == sf.academic_year,
                FeePayment.academic_year.is_(None),
            ),
        )
        .order_by(FeePayment.id.asc())
        .all()
    )
    paid_sum = ZERO
    for p in active_payments:
        if p.student_fee_id == sf.id:
            paid_sum += quantize_money(to_decimal(p.amount_paid) or ZERO)
        elif p.student_fee_id is None:
            mapping = classify_legacy_payment_mapping(
                p,
                student,
                all_student_fees,
                has_branch_transfer_history=has_branch_transfer_history,
            )
            if (
                mapping["classification"] == "EXACT_1_TO_1"
                and mapping["matched_student_fee_id"] == sf.id
            ):
                paid_sum += quantize_money(to_decimal(p.amount_paid) or ZERO)

    adj_map = _approved_adjustments_by_sf([sf.id])
    approved_paid_adj, _ = adj_map.get(sf.id, (ZERO, ZERO))
    total_paid = max(ZERO, quantize_money(paid_sum + approved_paid_adj + extra_paid_offset))

    gross = quantize_money(to_decimal(sf.total_fee) or ZERO)
    conc = max(ZERO, quantize_money(to_decimal(sf.concession) or ZERO))
    net_payable = max(ZERO, quantize_money(gross - conc))
    new_due = max(ZERO, quantize_money(net_payable - total_paid))

    sf.paid_amount = total_paid
    sf.concession = conc
    sf.due_amount = new_due
    sf.status = "Paid" if new_due <= ZERO else ("Partial" if total_paid > ZERO else "Pending")
    return {
        "gross": gross,
        "concession": conc,
        "net_payable": net_payable,
        "paid_amount": total_paid,
        "due_amount": new_due,
    }


def _extract_external_payment_fields(data: dict[str, Any]) -> tuple[str, str]:
    ext_ref = data.get("external_transaction_reference")
    if ext_ref is None:
        ext_ref = data.get("transaction_id")
    ext_desc = data.get("external_transaction_description")
    if ext_desc is None:
        ext_desc = data.get("transaction_id_description")
    return (
        str(ext_ref).strip() if ext_ref is not None else "",
        str(ext_desc).strip() if ext_desc is not None else "",
    )


def compute_payment_payload_hash(
    *,
    student_id: int,
    academic_year: str,
    payment_mode: str,
    payment_date: date | None,
    note: str,
    external_transaction_reference: str,
    external_transaction_description: str,
    cheque_no: str | None,
    bank_name: str | None,
    cheque_date: date | None,
    normalized_allocations: list[dict[str, Any]],
) -> str:
    canonical = {
        "student_id": int(student_id),
        "academic_year": str(academic_year),
        "payment_mode": str(payment_mode or "Cash").strip(),
        "payment_date": payment_date.isoformat() if payment_date else "",
        "note": str(note or "").strip(),
        "external_transaction_reference": str(external_transaction_reference or "").strip(),
        "external_transaction_description": str(external_transaction_description or "").strip(),
        "cheque_no": str(cheque_no or "").strip(),
        "bank_name": str(bank_name or "").strip(),
        "cheque_date": cheque_date.isoformat() if cheque_date else "",
        "allocations": sorted(
            [
                {
                    "student_fee_id": int(a["student_fee_id"]),
                    "amount": f"{quantize_money(a['amount']):.2f}",
                    "concession_amount": f"{quantize_money(a['concession_amount']):.2f}",
                }
                for a in normalized_allocations
            ],
            key=lambda x: x["student_fee_id"],
        ),
    }
    encoded = json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def validate_payment_allocation(
    sf: StudentFee,
    amount: Decimal,
    txn_concession: Decimal,
    *,
    authoritative_prior_paid: Decimal,
    collection_cap_prior_paid: Decimal | None = None,
) -> dict[str, Decimal]:
    """
    Pure Decimal validation enforcing one unified accounting contract on every
    FeePayment posting line.
    """
    gross_fee = quantize_money(to_decimal(sf.total_fee) or ZERO)
    pre_applied = quantize_money(to_decimal(sf.concession) or ZERO)
    amount = quantize_money(amount)
    txn_concession = quantize_money(txn_concession)
    authoritative_prior_paid = quantize_money(authoritative_prior_paid)
    cap_prior = (
        max(authoritative_prior_paid, quantize_money(collection_cap_prior_paid))
        if collection_cap_prior_paid is not None
        else authoritative_prior_paid
    )

    if amount < ZERO or txn_concession < ZERO:
        raise FeeTransactionError(
            "Payment amount and concession cannot be negative.",
            status_code=400,
            error_code="NEGATIVE_ALLOCATION_NOT_ALLOWED",
        )

    total_concession = quantize_money(pre_applied + txn_concession)
    if total_concession > gross_fee:
        raise FeeTransactionError(
            f"Concession ({total_concession:.2f}) exceeds gross fee ({gross_fee:.2f}).",
            status_code=400,
            error_code="INVALID_CONCESSION",
            details={
                "student_fee_id": sf.id,
                "gross_fee": float(gross_fee),
                "pre_applied_concession": float(pre_applied),
                "requested_txn_concession": float(txn_concession),
            },
        )

    new_net_payable = max(ZERO, quantize_money(gross_fee - total_concession))
    if new_net_payable < cap_prior:
        raise FeeTransactionError(
            f"Concession reduces net payable ({new_net_payable:.2f}) below collected amount ({cap_prior:.2f}).",
            status_code=409,
            error_code="CANNOT_REDUCE_BELOW_COLLECTED",
            details={
                "student_fee_id": sf.id,
                "collected_amount": float(cap_prior),
                "requested_net_payable": float(new_net_payable),
            },
        )
    max_collectible = max(ZERO, quantize_money(new_net_payable - cap_prior))
    if amount > max_collectible:
        raise FeeTransactionError(
            f"Payment amount ({amount:.2f}) exceeds remaining collectible balance ({max_collectible:.2f}).",
            status_code=409,
            error_code="INSUFFICIENT_FEE_BALANCE",
            details={
                "student_fee_id": sf.id,
                "gross_fee": float(gross_fee),
                "net_payable": float(new_net_payable),
                "prior_paid_amount": float(cap_prior),
                "remaining_balance": float(max_collectible),
                "requested_amount": float(amount),
            },
        )

    new_paid = quantize_money(authoritative_prior_paid + amount)
    new_due = max(ZERO, quantize_money(new_net_payable - new_paid))
    return {
        "gross_fee": gross_fee,
        "pre_applied_concession": pre_applied,
        "txn_concession": txn_concession,
        "total_concession": total_concession,
        "net_payable": new_net_payable,
        "prior_paid_amount": authoritative_prior_paid,
        "amount_paid": amount,
        "new_paid_amount": new_paid,
        "new_due_amount": new_due,
    }


def concession_rules_for_student(
    student: Student,
    academic_year: str | None,
    *,
    title: str | None = None,
    fee_type_id: int | None = None,
    show_in_payment: bool | None = None,
) -> list[Concession]:
    """Concession Master rows that apply to this student: same school (or no
    school), and either the student's branch or "All". Branch-specific rows
    come first so callers can prefer them over "All" rows."""
    q = Concession.query
    if academic_year:
        q = q.filter(Concession.academic_year == academic_year)
    if title is not None:
        q = q.filter(Concession.title == title)
    if fee_type_id is not None:
        q = q.filter(Concession.fee_type_id == fee_type_id)
    if show_in_payment is not None:
        q = q.filter(Concession.show_in_payment == show_in_payment)
    student_school = getattr(student, "school_id", None)
    student_branch_id = branch_id_for(student)
    specific: list[Concession] = []
    general: list[Concession] = []
    for r in q.order_by(Concession.id.asc()).all():
        if student_school is not None and r.school_id is not None and r.school_id != student_school:
            continue
        if r.branch == "All":
            general.append(r)
        elif r.branch_id is not None and student_branch_id is not None:
            if r.branch_id == student_branch_id:
                specific.append(r)
        elif r.branch and r.branch == student.branch:
            specific.append(r)
    return specific + general


def _concession_rule_amount(rule: Concession, gross: Decimal) -> Decimal:
    rule_val = to_decimal(rule.percentage) or ZERO
    if rule.is_percentage:
        return quantize_money(gross * (rule_val / Decimal("100")))
    return min(gross, quantize_money(rule_val))


def payment_time_rebate_cap(
    sf: StudentFee,
    student: Student,
    academic_year: str,
    payment_date: date,
) -> Decimal | None:
    """
    Early-payment rebate that needs no approval.

    Returns the highest total of not-yet-approved concession this fee may carry
    after a payment, or None when no rebate applies. A rebate applies when
    Concession Master has an entry marked "show in payment" for this fee type,
    academic year and branch, and the payment date is on or before the fee's
    rebate date (StudentFee.due_date); a fee with no rebate date is not limited
    by date. The amount is the entry's value worked out on the full fee and
    rounded up to the rupee (the payment screen rounds to whole rupees).
    """
    if sf.due_date is not None and payment_date > sf.due_date:
        return None
    rules = concession_rules_for_student(
        student,
        academic_year,
        fee_type_id=sf.fee_type_id,
        show_in_payment=True,
    )
    if not rules:
        return None
    gross = quantize_money(to_decimal(sf.total_fee) or ZERO)
    best = max(_concession_rule_amount(r, gross) for r in rules)
    return min(gross, quantize_money(best.to_integral_value(rounding="ROUND_CEILING")))


def _approved_request_concession_by_sf(student_fee_ids: list[int]) -> dict[int, Decimal]:
    """Concession already approved through concession requests, per fee row."""
    if not student_fee_ids:
        return {}
    rows = (
        db.session.query(
            ConcessionRequest.student_fee_id,
            func.coalesce(func.sum(ConcessionRequest.approved_amount), 0),
        )
        .filter(
            ConcessionRequest.student_fee_id.in_(student_fee_ids),
            ConcessionRequest.status == "Approved",
        )
        .group_by(ConcessionRequest.student_fee_id)
        .all()
    )
    return {int(sf_id): quantize_money(to_decimal(amt) or ZERO) for sf_id, amt in rows}


def _replay_response_from_header(header: FeeReceiptTransaction) -> dict[str, Any]:
    return {
        "message": (
            "Payment already recorded (idempotent replay)"
            if header.lifecycle_status == "POSTED"
            else "Idempotent replay for previously cancelled receipt"
        ),
        "receipt_no": header.receipt_no,
        "receipt_transaction_id": header.id,
        "lifecycle_status": header.lifecycle_status,
        "allocation_count": header.allocation_count,
        "total_paid": f"{quantize_money(to_decimal(header.total_amount_paid) or ZERO):.2f}",
        "collected_by_name": header.collected_by_name,
        "external_transaction_reference": header.external_transaction_reference or "",
        "transaction_detials": (
            " / ".join(
                p
                for p in (
                    header.external_transaction_reference,
                    header.external_transaction_description,
                )
                if p
            )
        ),
        "idempotent_replay": True,
    }


def create_payment(
    *,
    current_user: Any,
    student_id: int,
    academic_year: str,
    data: dict[str, Any],
    idempotency_key: str | None = None,
) -> tuple[dict[str, Any], int]:
    """
    Phase 2 authoritative atomic payment creation with:
    - Strictly ordered Rank 3->4->6->7->9 locking
    - Fail-closed legacy reconciliation checks
    - Canonical payload idempotency + concurrency conflict recovery
    - Bounded retry on InnoDB 1213/1205
    - Direct lifecycle_status='POSTED' + allocation_count invariant
    """
    raw_allocations = data.get("fee_allocations") or data.get("allocations") or []
    payment_mode = str(data.get("payment_mode") or "Cash").strip()
    raw_payment_date = data.get("payment_date")
    payment_date_provided = raw_payment_date is not None and str(raw_payment_date).strip() != ""
    payment_date_str = raw_payment_date if payment_date_provided else date.today().strftime("%Y-%m-%d")
    note = str(data.get("note") or "")[:25]
    ext_ref, ext_desc = _extract_external_payment_fields(data)
    cheque_no = data.get("cheque_no")
    bank_name = data.get("bank_name")
    cheque_date_str = data.get("cheque_date")

    try:
        payment_date = datetime.strptime(str(payment_date_str), "%Y-%m-%d").date()
    except ValueError as exc:
        raise FeeTransactionError(
            "Invalid date format. Use YYYY-MM-DD",
            status_code=400,
            error_code="INVALID_PAYMENT_DATE",
        ) from exc

    if payment_mode in ("UPI", "CardSwap"):
        if not ext_ref:
            raise FeeTransactionError(
                "UPI/Card Transaction ID is required for UPI and CardSwap payments.",
                status_code=400,
                error_code="EXTERNAL_TRANSACTION_REF_REQUIRED",
            )
        if not ext_desc:
            raise FeeTransactionError(
                "UPI/Card Transaction Description is required for UPI and CardSwap payments.",
                status_code=400,
                error_code="EXTERNAL_TRANSACTION_DESC_REQUIRED",
            )

    cheque_date_val: date | None = None
    if payment_mode == "Cheque":
        if not cheque_no or not str(cheque_no).strip():
            raise FeeTransactionError("Cheque No is required for Cheque payments.", 400, "CHEQUE_NO_REQUIRED")
        if not bank_name or not str(bank_name).strip():
            raise FeeTransactionError("Bank Name is required for Cheque payments.", 400, "BANK_NAME_REQUIRED")
        if not cheque_date_str or not str(cheque_date_str).strip():
            raise FeeTransactionError("Cheque Date is required for Cheque payments.", 400, "CHEQUE_DATE_REQUIRED")
        try:
            cheque_date_val = datetime.strptime(str(cheque_date_str), "%Y-%m-%d").date()
        except ValueError as exc:
            raise FeeTransactionError("Invalid Cheque Date format. Use YYYY-MM-DD", 400, "INVALID_CHEQUE_DATE") from exc

    if not student_id or not raw_allocations:
        raise FeeTransactionError("Student ID and Allocations are required", 400, "MISSING_PAYMENT_ALLOCATIONS")

    seen_sf_ids: set[int] = set()
    normalized_allocations: list[dict[str, Any]] = []
    for raw in raw_allocations:
        sf_id_raw = raw.get("student_fee_id")
        if sf_id_raw is None:
            raise FeeTransactionError("Each allocation requires student_fee_id", 400, "INVALID_ALLOCATION")
        try:
            sf_id = int(sf_id_raw)
        except (ValueError, TypeError) as exc:
            raise FeeTransactionError(
                f"Invalid student_fee_id {sf_id_raw!r} in allocation.",
                400,
                "INVALID_ALLOCATION",
            ) from exc
        if sf_id in seen_sf_ids:
            raise FeeTransactionError(
                f"Duplicate student_fee_id {sf_id} in single receipt allocation list.",
                400,
                "DUPLICATE_STUDENT_FEE_IN_RECEIPT",
            )
        seen_sf_ids.add(sf_id)
        amt = quantize_money(to_decimal(raw.get("amount", 0)) or ZERO)
        conc = quantize_money(to_decimal(raw.get("concession_amount", 0)) or ZERO)
        if amt < ZERO or conc < ZERO:
            raise FeeTransactionError(
                "Payment amount and concession cannot be negative.",
                400,
                "NEGATIVE_ALLOCATION_NOT_ALLOWED",
            )
        if amt > ZERO or conc > ZERO:
            normalized_allocations.append(
                {
                    "student_fee_id": sf_id,
                    "amount": amt,
                    "concession_amount": conc,
                }
            )

    if not normalized_allocations:
        raise FeeTransactionError(
            "At least one allocation must have positive payment or concession amount.",
            400,
            "ZERO_PAYMENT_ALLOCATION",
        )

    effective_key = (str(idempotency_key).strip()[:64] if idempotency_key else str(uuid.uuid4()))
    payload_hash = compute_payment_payload_hash(
        student_id=int(student_id),
        academic_year=academic_year,
        payment_mode=payment_mode,
        payment_date=(payment_date if payment_date_provided else None),
        note=note,
        external_transaction_reference=ext_ref,
        external_transaction_description=ext_desc,
        cheque_no=str(cheque_no).strip() if cheque_no else None,
        bank_name=str(bank_name).strip() if bank_name else None,
        cheque_date=cheque_date_val,
        normalized_allocations=normalized_allocations,
    )

    transaction_details = " / ".join(p for p in (ext_ref, ext_desc) if p)
    if len(transaction_details) > 100:
        raise FeeTransactionError(
            "Combined transaction reference and description must not exceed 100 characters.",
            400,
            "TRANSACTION_DETAILS_TOO_LONG",
        )
    actor_id, actor_snapshot = _snapshot_actor(current_user)

    def _tx() -> tuple[dict[str, Any], int]:
        actor = _load_actor_for_tx(actor_id, actor_snapshot)
        # Rank 3: StudentAcademicRecord lock
        try:
            ensure_student_editable_locked(int(student_id), academic_year)
        except StudentRecordLockedError as exc:
            raise FeeTransactionError(str(exc), 403, "STUDENT_RECORD_LOCKED") from exc
        except ValueError as exc:
            raise FeeTransactionError(str(exc), 400, "ACADEMIC_RECORD_NOT_FOUND") from exc

        # Rank 4: Student lock
        student = (
            db.session.query(Student)
            .with_for_update()
            .filter_by(student_id=int(student_id))
            .first()
        )
        if not student:
            raise FeeTransactionError("Student not found", 404, "STUDENT_NOT_FOUND")

        if not has_global_branch_access(actor) and not user_can_access_branch(
            actor, branch_id_for(student) or student.branch
        ):
            raise FeeTransactionError(
                "Unauthorized: Cannot accept fees for student from another branch",
                403,
                "UNAUTHORIZED",
            )

        ay_id = SequenceService.resolve_academic_year_id(academic_year)
        branch_id = branch_id_for(student)
        if not ay_id:
            raise FeeTransactionError(f"Academic Year {academic_year} not found", 400, "INVALID_ACADEMIC_YEAR")
        if not branch_id:
            raise FeeTransactionError(f"Branch {student.branch} not found", 400, "INVALID_BRANCH")

        # Check committed idempotent transaction
        existing_txn = (
            db.session.query(FeeReceiptTransaction)
            .with_for_update()
            .filter_by(branch_id=branch_id, idempotency_key=effective_key)
            .first()
        )
        if existing_txn is not None:
            if existing_txn.request_payload_hash != payload_hash:
                raise FeeTransactionError(
                    "Idempotency key conflict: request payload differs from original receipt.",
                    409,
                    "IDEMPOTENCY_KEY_CONFLICT",
                )
            return _replay_response_from_header(existing_txn), 200

        # Rank 6: Lock target & active StudentFee rows in ascending ID order
        all_student_fees = (
            db.session.query(StudentFee)
            .options(selectinload(StudentFee.fee_type))
            .with_for_update()
            .filter(
                StudentFee.student_id == student.student_id,
                StudentFee.is_active == True,
                StudentFee.academic_year == academic_year,
            )
            .order_by(StudentFee.id.asc())
            .all()
        )
        sf_by_id = {sf.id: sf for sf in all_student_fees}
        for alloc in normalized_allocations:
            sf_id = alloc["student_fee_id"]
            if sf_id not in sf_by_id:
                raise FeeTransactionError(
                    f"StudentFee {sf_id} not found or inactive for academic year {academic_year}.",
                    404,
                    "STUDENT_FEE_NOT_FOUND",
                )

        # Rank 7: Lock active FeePayment rows for this student/year in ascending payment_id order
        active_payments = (
            db.session.query(FeePayment)
            .with_for_update()
            .filter(
                FeePayment.student_id == student.student_id,
                FeePayment.status == "A",
                or_(
                    FeePayment.academic_year == academic_year,
                    FeePayment.academic_year.is_(None),
                ),
            )
            .order_by(FeePayment.id.asc())
            .all()
        )

        has_branch_transfer = _student_has_branch_transfer_audit(student.student_id)
        adj_map = _approved_adjustments_by_sf(list(sf_by_id.keys()))
        preclassified_legacy_mappings: dict[int, dict[str, Any]] = {
            p.id: classify_legacy_payment_mapping(
                p,
                student,
                all_student_fees,
                has_branch_transfer_history=has_branch_transfer,
            )
            for p in active_payments
            if p.status == "A"
        }

        # Pre-validate balance math and record non-blocking legacy diagnostics BEFORE sequence leaf
        alloc_by_sf = {a["student_fee_id"]: a for a in normalized_allocations}
        validated_plans: list[tuple[StudentFee, dict[str, Decimal]]] = []
        reconciliation_warnings: list[dict[str, Any]] = []
        for sf_id in sorted(alloc_by_sf.keys()):
            sf = sf_by_id[sf_id]
            alloc = alloc_by_sf[sf_id]
            approved_paid_adj, _ = adj_map.get(sf.id, (ZERO, ZERO))
            diag = compute_sf_reconciliation_diagnostics(
                sf,
                student,
                all_student_fees,
                active_payments,
                approved_paid_adjustment=approved_paid_adj,
                has_branch_transfer_history=has_branch_transfer,
                preclassified_legacy_mappings=preclassified_legacy_mappings,
            )
            gross_val = quantize_money(to_decimal(sf.total_fee) or ZERO)
            conc_val = quantize_money(to_decimal(sf.concession) or ZERO)
            stored_paid_val = quantize_money(to_decimal(sf.paid_amount) or ZERO)
            if gross_val < ZERO or conc_val < ZERO or conc_val > gross_val:
                raise FeeTransactionError(
                    f"Invalid fee structure on item {sf.id}: gross/concession bounds violated.",
                    status_code=400,
                    error_code="INVALID_FEE_STRUCTURE",
                    details={"student_fee_id": sf.id, "reasons": diag["reasons"]},
                )

            if not diag["is_reconciled"]:
                # Allow collection to proceed immediately while preventing over-collection above
                # max(stored_paid, ledger_paid), and emit a non-blocking diagnostic warning.
                reconciliation_warnings.append(
                    {
                        "student_fee_id": sf.id,
                        "stored_paid_amount": diag["stored_paid_amount"],
                        "ledger_active_paid": diag["ledger_active_paid"],
                        "approved_paid_adjustments": diag["approved_paid_adjustments"],
                        "stored_due_amount": diag["stored_due_amount"],
                        "calculated_due_amount": diag["calculated_due_amount"],
                        "ambiguous_payment_ids": diag["ambiguous_payment_ids"],
                        "reasons": diag["reasons"],
                    }
                )
                prior_for_posting = stored_paid_val
                cap_prior = max(stored_paid_val, diag["authoritative_paid_decimal"])
            else:
                prior_for_posting = diag["authoritative_paid_decimal"]
                cap_prior = diag["authoritative_paid_decimal"]

            computed = validate_payment_allocation(
                sf,
                alloc["amount"],
                alloc["concession_amount"],
                authoritative_prior_paid=prior_for_posting,
                collection_cap_prior_paid=cap_prior,
            )
            validated_plans.append((sf, computed))

        # A concession sent with a payment is accepted without approval only when it
        # is the early-payment rebate; anything else needs the approval permission.
        lines_with_concession = [(sf, c) for sf, c in validated_plans if c["txn_concession"] > ZERO]
        if lines_with_concession and not user_has_privilege(actor, "give concessions directly"):
            approved_by_sf = _approved_request_concession_by_sf([sf.id for sf, _ in lines_with_concession])
            for sf, comp in lines_with_concession:
                rebate_cap = payment_time_rebate_cap(sf, student, academic_year, payment_date)
                unapproved_after = quantize_money(
                    comp["total_concession"] - approved_by_sf.get(sf.id, ZERO)
                )
                if rebate_cap is None or unapproved_after > rebate_cap:
                    raise FeeTransactionError(
                        (
                            f"Concession of ₹{comp['txn_concession']:.2f} on '{sf.month or 'One-Time'}' is not an "
                            "early-payment rebate allowed for this fee on this payment date. "
                            "Please raise a concession request so it can be approved."
                        ),
                        status_code=403,
                        error_code="CONCESSION_APPROVAL_REQUIRED",
                        details={
                            "student_fee_id": sf.id,
                            "requested_txn_concession": float(comp["txn_concession"]),
                            "rebate_allowed": float(rebate_cap) if rebate_cap is not None else 0.0,
                            "rebate_date": sf.due_date.isoformat() if sf.due_date else None,
                        },
                    )

        # Rank 9 (Leaf): generate atomic receipt number after all validation succeeds
        receipt_no = SequenceService.generate_receipt_number(branch_id, ay_id)

        total_gross = quantize_money(sum((c["gross_fee"] for _, c in validated_plans), ZERO))
        total_txn_conc = quantize_money(sum((c["txn_concession"] for _, c in validated_plans), ZERO))
        total_net = quantize_money(sum((c["net_payable"] for _, c in validated_plans), ZERO))
        total_paid = quantize_money(sum((c["amount_paid"] for _, c in validated_plans), ZERO))

        header = FeeReceiptTransaction(
            receipt_no=receipt_no,
            student_id=student.student_id,
            branch_id=branch_id,
            school_id=getattr(student, "school_id", None),
            academic_year=academic_year,
            idempotency_key=effective_key,
            request_payload_hash=payload_hash,
            lifecycle_status="POSTED",
            allocation_count=len(validated_plans),
            total_gross_amount=total_gross,
            total_txn_concession=total_txn_conc,
            total_net_payable=total_net,
            total_amount_paid=total_paid,
            payment_mode=payment_mode,
            payment_date=payment_date,
            note=note,
            external_transaction_reference=ext_ref or None,
            external_transaction_description=ext_desc or None,
            cheque_no=str(cheque_no).strip() if cheque_no else None,
            bank_name=str(bank_name).strip() if bank_name else None,
            cheque_date=cheque_date_val,
            collected_by=actor.user_id,
            collected_by_name=actor.username,
        )
        try:
            with db.session.begin_nested():
                db.session.add(header)
                db.session.flush()
        except IntegrityError as exc:
            # Handle concurrent idempotency race cleanly under MySQL REPEATABLE READ
            db.session.rollback()
            db.session.remove()
            raced = FeeReceiptTransaction.query.filter_by(
                branch_id=branch_id,
                idempotency_key=effective_key,
            ).first()
            if raced is not None:
                if raced.request_payload_hash != payload_hash:
                    raise FeeTransactionError(
                        "Idempotency key conflict: request payload differs from concurrent receipt.",
                        409,
                        "IDEMPOTENCY_KEY_CONFLICT",
                    ) from exc
                return _replay_response_from_header(raced), 200
            raise

        # Preload installment lookup map once for clean metadata
        inst_rows = FeeInstallment.query.filter_by(academic_year=academic_year).all()
        inst_id_by_title = {row.title: row.id for row in inst_rows if row.title}

        created_payments: list[FeePayment] = []
        for sf, comp in validated_plans:
            old_sf_snapshot = {
                "paid_amount": float(to_decimal(sf.paid_amount) or ZERO),
                "concession": float(to_decimal(sf.concession) or ZERO),
                "due_amount": float(to_decimal(sf.due_amount) or ZERO),
                "status": sf.status,
            }
            sf.concession = comp["total_concession"]
            sf.paid_amount = comp["new_paid_amount"]
            sf.due_amount = comp["new_due_amount"]
            sf.status = (
                "Paid"
                if comp["new_due_amount"] <= ZERO
                else ("Partial" if comp["new_paid_amount"] > ZERO else "Pending")
            )

            inst_name = sf.month or "One-Time"
            inst_id = inst_id_by_title.get(sf.month) if sf.month else None
            fee_type_name = sf.fee_type.feetype if sf.fee_type else "General"

            payment_entry = FeePayment(
                receipt_no=receipt_no,
                branch=student.branch,
                branch_id=branch_id,
                school_id=getattr(student, "school_id", None),
                location=student.location,
                academic_year=sf.academic_year or academic_year,
                student_id=student.student_id,
                student_fee_id=sf.id,
                receipt_transaction_id=header.id,
                class_name=student.clazz,
                section=student.section,
                installment_id=inst_id,
                installment_name=inst_name,
                fee_type=fee_type_name,
                gross_amount=comp["gross_fee"],
                concession_amount=comp["txn_concession"],
                txn_concession_amount=comp["txn_concession"],
                pre_applied_concession_snapshot=comp["pre_applied_concession"],
                net_payable=comp["net_payable"],
                prior_paid_amount=comp["prior_paid_amount"],
                amount_paid=comp["amount_paid"],
                due_amount=comp["new_due_amount"],
                concession_origin_status="EXPLICIT_TXN",
                payment_mode=payment_mode,
                payment_date=payment_date,
                payment_month=payment_date.month,
                payment_year=payment_date.year,
                note=note,
                TransactionDetails=transaction_details,
                transaction_ref=ext_desc or None,
                cheque_no=str(cheque_no).strip() if cheque_no else None,
                bank_name=str(bank_name).strip() if bank_name else None,
                cheque_date=cheque_date_val,
                collected_by=actor.user_id,
                collected_by_name=actor.username,
                status="A",
            )
            db.session.add(payment_entry)
            created_payments.append(payment_entry)

            _record_audit_log_if_needed(
                table_name="studentfees",
                record_id=sf.id,
                action="UPDATE",
                old_data=old_sf_snapshot,
                new_data={
                    "paid_amount": float(sf.paid_amount),
                    "concession": float(sf.concession),
                    "due_amount": float(sf.due_amount),
                    "status": sf.status,
                },
                user_id=actor.user_id,
            )

        db.session.flush()
        _record_audit_log_if_needed(
            table_name="fee_receipt_transactions",
            record_id=header.id,
            action="CREATE",
            old_data=None,
            new_data={
                "receipt_no": header.receipt_no,
                "lifecycle_status": header.lifecycle_status,
                "allocation_count": header.allocation_count,
                "total_amount_paid": float(header.total_amount_paid),
            },
            user_id=actor.user_id,
        )
        for p in created_payments:
            _record_audit_log_if_needed(
                table_name="fee_payments",
                record_id=p.id,
                action="CREATE",
                old_data=None,
                new_data={
                    "receipt_no": p.receipt_no,
                    "student_fee_id": p.student_fee_id,
                    "amount_paid": float(p.amount_paid),
                    "txn_concession_amount": float(p.txn_concession_amount),
                },
                user_id=actor.user_id,
            )

        return (
            {
                "message": "Payment recorded successfully",
                "receipt_no": receipt_no,
                "receipt_transaction_id": header.id,
                "lifecycle_status": header.lifecycle_status,
                "allocation_count": header.allocation_count,
                "total_paid": f"{total_paid:.2f}",
                "collected_by_name": actor.username,
                "external_transaction_reference": ext_ref,
                "transaction_detials": transaction_details,
                "idempotent_replay": False,
                "reconciliation_warning": bool(reconciliation_warnings),
                "reconciliation_warnings": reconciliation_warnings,
            },
            201,
        )

    return run_in_locked_transaction(_tx)


# ----------------------------------------------------------
# GATE 2B2: LOCKED FEE & CONCESSION ADJUSTMENT COMMANDS
# ----------------------------------------------------------

def _authorize_student_branch(current_user: Any, student: Student) -> None:
    if not has_global_branch_access(current_user) and not user_can_access_branch(
        current_user, branch_id_for(student) or student.branch
    ):
        raise FeeTransactionError("Unauthorized", status_code=403, error_code="UNAUTHORIZED")


def _lock_student_context(student_id: int, academic_year: str | None) -> tuple[Student, str]:
    target_year = academic_year
    if target_year:
        try:
            ensure_student_editable_locked(int(student_id), target_year)
        except StudentRecordLockedError as exc:
            raise FeeTransactionError(str(exc), 403, "STUDENT_RECORD_LOCKED") from exc
        except ValueError as exc:
            raise FeeTransactionError(str(exc), 400, "ACADEMIC_RECORD_NOT_FOUND") from exc

    student = (
        db.session.query(Student)
        .with_for_update()
        .filter_by(student_id=int(student_id))
        .first()
    )
    if not student:
        raise FeeTransactionError("Student not found", 404, "STUDENT_NOT_FOUND")

    resolved_year = target_year or student.academic_year
    if not target_year and resolved_year:
        try:
            ensure_student_editable_locked(int(student_id), resolved_year)
        except StudentRecordLockedError as exc:
            raise FeeTransactionError(str(exc), 403, "STUDENT_RECORD_LOCKED") from exc
        except ValueError:
            # Preserve permissive behavior only if caller passed no academic_year and student has no StudentAcademicRecord
            pass

    return student, resolved_year


def update_student_fee_locked(
    *,
    current_user: Any,
    fee_id: int,
    academic_year: str | None,
    total_fee: Any,
    concession: Any,
) -> dict[str, Any]:
    if total_fee is None or concession is None:
        raise FeeTransactionError("Total Fee and Concession are required", 400, "VALIDATION_ERROR")

    new_total = quantize_money(to_decimal(total_fee) if total_fee is not None else ZERO)
    new_concession = quantize_money(to_decimal(concession) if concession is not None else ZERO)
    if new_total < ZERO:
        raise FeeTransactionError("Total fee cannot be negative.", 400, "INVALID_FEE_AMOUNT")
    if new_concession < ZERO or new_concession > new_total:
        raise FeeTransactionError(
            f"Concession ({new_concession:.2f}) must be between 0.00 and total fee ({new_total:.2f}).",
            400,
            "INVALID_CONCESSION",
        )

    actor_id, actor_snapshot = _snapshot_actor(current_user)

    def _tx() -> dict[str, Any]:
        actor = _load_actor_for_tx(actor_id, actor_snapshot)
        sf_peek = db.session.get(StudentFee, int(fee_id))
        if not sf_peek or not sf_peek.is_active:
            raise FeeTransactionError("Fee record not found", 404, "STUDENT_FEE_NOT_FOUND")
        if academic_year and sf_peek.academic_year and sf_peek.academic_year != academic_year:
            raise FeeTransactionError(
                "Fee record does not belong to the specified academic year.",
                400,
                "ACADEMIC_YEAR_MISMATCH",
            )

        target_year = sf_peek.academic_year or academic_year
        try:
            if target_year:
                ensure_student_editable_locked(sf_peek.student_id, target_year)
        except StudentRecordLockedError as exc:
            raise FeeTransactionError(str(exc), 403, "STUDENT_RECORD_LOCKED") from exc
        except ValueError as exc:
            raise FeeTransactionError(str(exc), 403, "ACADEMIC_RECORD_NOT_FOUND") from exc

        student = (
            db.session.query(Student)
            .with_for_update()
            .filter_by(student_id=sf_peek.student_id)
            .first()
        )
        if not student:
            raise FeeTransactionError("Student not found", 404, "STUDENT_NOT_FOUND")
        _authorize_student_branch(actor, student)

        sf = (
            db.session.query(StudentFee)
            .populate_existing()
            .with_for_update()
            .filter(StudentFee.id == int(fee_id))
            .first()
        )
        if not sf or not sf.is_active:
            raise FeeTransactionError("Fee record not found", 404, "STUDENT_FEE_NOT_FOUND")

        if new_concession != quantize_money(to_decimal(sf.concession) or ZERO):
            _require_direct_concession_permission(actor)

        paid = quantize_money(to_decimal(sf.paid_amount) or ZERO)
        new_net_payable = quantize_money(new_total - new_concession)
        if new_net_payable < paid:
            raise FeeTransactionError(
                f"Cannot reduce net payable ({new_net_payable:.2f}) below collected amount ({paid:.2f}).",
                status_code=409,
                error_code="CANNOT_REDUCE_BELOW_COLLECTED",
                details={
                    "student_fee_id": sf.id,
                    "collected_amount": float(paid),
                    "requested_total_fee": float(new_total),
                    "requested_concession": float(new_concession),
                    "requested_net_payable": float(new_net_payable),
                },
            )

        old_snap = {
            "total_fee": float(to_decimal(sf.total_fee) or ZERO),
            "concession": float(to_decimal(sf.concession) or ZERO),
            "due_amount": float(to_decimal(sf.due_amount) or ZERO),
            "status": sf.status,
        }
        new_due = max(ZERO, quantize_money(new_net_payable - paid))
        sf.total_fee = new_total
        sf.concession = new_concession
        sf.due_amount = new_due
        sf.status = "Paid" if new_due <= ZERO else ("Partial" if paid > ZERO else "Pending")

        _record_audit_log_if_needed(
            table_name="studentfees",
            record_id=sf.id,
            action="UPDATE",
            old_data=old_snap,
            new_data={
                "total_fee": float(sf.total_fee),
                "concession": float(sf.concession),
                "due_amount": float(sf.due_amount),
                "status": sf.status,
            },
            user_id=actor.user_id,
        )
        return {"message": "Fee updated successfully"}

    return run_in_locked_transaction(_tx)


def assign_concession_locked(
    *,
    current_user: Any,
    student_id: int,
    concession_title: str,
    academic_year: str,
    installments: list[int | str],
) -> dict[str, Any]:
    _require_direct_concession_permission(current_user)
    if not student_id or not concession_title or not installments:
        raise FeeTransactionError("Missing required fields", 400, "VALIDATION_ERROR")

    target_ids = sorted({int(fid) for fid in installments})

    actor_id, actor_snapshot = _snapshot_actor(current_user)

    def _tx() -> dict[str, Any]:
        actor = _load_actor_for_tx(actor_id, actor_snapshot)
        try:
            ensure_student_editable_locked(int(student_id), academic_year)
        except StudentRecordLockedError as exc:
            raise FeeTransactionError(str(exc), 403, "STUDENT_RECORD_LOCKED") from exc
        except ValueError as exc:
            raise FeeTransactionError(str(exc), 400, "ACADEMIC_RECORD_NOT_FOUND") from exc

        student = (
            db.session.query(Student)
            .with_for_update()
            .filter_by(student_id=int(student_id))
            .first()
        )
        if not student:
            raise FeeTransactionError("Student not found", 404, "STUDENT_NOT_FOUND")
        _authorize_student_branch(actor, student)

        # Branch-specific rules are returned first, so they win over "All" rules.
        rule_map: dict[int, Concession] = {}
        for r in concession_rules_for_student(student, academic_year, title=concession_title):
            rule_map.setdefault(r.fee_type_id, r)

        if not rule_map:
            raise FeeTransactionError(
                "No Concession Rules found for this title/year/branch",
                404,
                "CONCESSION_RULE_NOT_FOUND",
            )

        locked_fees = (
            db.session.query(StudentFee)
            .populate_existing()
            .with_for_update()
            .filter(
                StudentFee.student_id == int(student_id),
                StudentFee.academic_year == academic_year,
                StudentFee.id.in_(target_ids),
                StudentFee.is_active == True,
            )
            .order_by(StudentFee.id.asc())
            .all()
        )
        found_ids = {sf.id for sf in locked_fees}
        missing_ids = [fid for fid in target_ids if fid not in found_ids]
        if missing_ids:
            outside_scope = (
                db.session.query(StudentFee.id)
                .filter(
                    StudentFee.id.in_(missing_ids),
                    StudentFee.is_active == True,
                )
                .first()
            )
            if outside_scope is not None:
                raise FeeTransactionError(
                    "One or more fee installments do not belong to the specified student or academic year.",
                    400,
                    "ACADEMIC_YEAR_MISMATCH",
                )
        updated_count = 0
        for sf in locked_fees:
            paid = quantize_money(to_decimal(sf.paid_amount) or ZERO)
            if paid > ZERO:
                continue
            rule = rule_map.get(sf.fee_type_id)
            if not rule:
                continue
            gross = quantize_money(to_decimal(sf.total_fee) or ZERO)
            rule_val = to_decimal(rule.percentage) or ZERO
            if rule.is_percentage:
                conc_amt = quantize_money(gross * (rule_val / Decimal("100")))
            else:
                conc_amt = min(gross, quantize_money(rule_val))
            if conc_amt < ZERO or conc_amt > gross:
                raise FeeTransactionError(
                    f"Computed concession ({conc_amt:.2f}) out of valid range [0, {gross:.2f}].",
                    400,
                    "INVALID_CONCESSION",
                )
            old_snap = {
                "concession": float(to_decimal(sf.concession) or ZERO),
                "due_amount": float(to_decimal(sf.due_amount) or ZERO),
                "status": sf.status,
            }
            sf.concession = conc_amt
            sf.due_amount = max(ZERO, quantize_money(gross - conc_amt))
            sf.status = "Paid" if sf.due_amount <= ZERO else "Pending"
            updated_count += 1
            _record_audit_log_if_needed(
                table_name="studentfees",
                record_id=sf.id,
                action="UPDATE",
                old_data=old_snap,
                new_data={
                    "concession": float(sf.concession),
                    "due_amount": float(sf.due_amount),
                    "status": sf.status,
                },
                user_id=actor.user_id,
            )

        return {"message": f"Concession assigned to {updated_count} installments", "updated_count": updated_count}

    return run_in_locked_transaction(_tx)


def add_student_fee_locked(
    *,
    current_user: Any,
    student_id: int,
    fee_type_id: int,
    amount: Any,
    month: str = "One-Time",
    academic_year: str | None = None,
) -> dict[str, Any]:
    if not student_id or not fee_type_id or amount is None:
        raise FeeTransactionError("Missing required fields", 400, "VALIDATION_ERROR")
    amt = quantize_money(to_decimal(amount) if amount is not None else ZERO)
    if amt < ZERO:
        raise FeeTransactionError("Fee amount cannot be negative.", 400, "INVALID_FEE_AMOUNT")

    actor_id, actor_snapshot = _snapshot_actor(current_user)

    def _tx() -> dict[str, Any]:
        actor = _load_actor_for_tx(actor_id, actor_snapshot)
        student, target_year = _lock_student_context(int(student_id), academic_year)
        _authorize_student_branch(actor, student)
        new_fee = StudentFee(
            student_id=int(student_id),
            fee_type_id=int(fee_type_id),
            total_fee=amt,
            due_amount=amt,
            paid_amount=ZERO,
            concession=ZERO,
            status="Pending",
            academic_year=target_year,
            month=month or "One-Time",
            school_id=getattr(student, "school_id", None),
            branch_id=branch_id_for(student),
        )
        db.session.add(new_fee)
        db.session.flush()
        _record_audit_log_if_needed(
            table_name="studentfees",
            record_id=new_fee.id,
            action="CREATE",
            old_data=None,
            new_data={"student_id": int(student_id), "total_fee": float(amt), "month": month},
            user_id=actor.user_id,
        )
        return {"message": "Fee added successfully", "student_fee_id": new_fee.id}

    return run_in_locked_transaction(_tx)


def delete_student_fee_locked(
    *,
    current_user: Any,
    fee_id: int,
    academic_year: str | None = None,
) -> dict[str, Any]:
    actor_id, actor_snapshot = _snapshot_actor(current_user)

    def _tx() -> dict[str, Any]:
        actor = _load_actor_for_tx(actor_id, actor_snapshot)
        sf_peek = db.session.get(StudentFee, int(fee_id))
        if not sf_peek:
            raise FeeTransactionError("Fee record not found", 404, "STUDENT_FEE_NOT_FOUND")
        if academic_year and sf_peek.academic_year and sf_peek.academic_year != academic_year:
            raise FeeTransactionError(
                "Fee record does not belong to the specified academic year.",
                400,
                "ACADEMIC_YEAR_MISMATCH",
            )
        target_year = sf_peek.academic_year or academic_year
        try:
            if target_year:
                ensure_student_editable_locked(sf_peek.student_id, target_year)
        except StudentRecordLockedError as exc:
            raise FeeTransactionError(str(exc), 403, "STUDENT_RECORD_LOCKED") from exc
        except ValueError as exc:
            raise FeeTransactionError(str(exc), 403, "ACADEMIC_RECORD_NOT_FOUND") from exc

        student = (
            db.session.query(Student)
            .with_for_update()
            .filter_by(student_id=sf_peek.student_id)
            .first()
        )
        if not student:
            raise FeeTransactionError("Student not found", 404, "STUDENT_NOT_FOUND")
        _authorize_student_branch(actor, student)

        sf = (
            db.session.query(StudentFee)
            .populate_existing()
            .with_for_update()
            .filter(StudentFee.id == int(fee_id))
            .first()
        )
        if not sf:
            raise FeeTransactionError("Fee record not found", 404, "STUDENT_FEE_NOT_FOUND")

        active_fk_payment = (
            db.session.query(FeePayment)
            .with_for_update()
            .filter(FeePayment.student_fee_id == sf.id, FeePayment.status == "A")
            .first()
        )
        paid = quantize_money(to_decimal(sf.paid_amount) or ZERO)
        if paid > ZERO or active_fk_payment is not None:
            raise FeeTransactionError(
                "Cannot delete fee that has payments collected. Please delete payments first.",
                400,
                "CANNOT_DELETE_PAID_FEE",
            )

        sf.is_active = False
        sf.deleted_at = get_now()
        sf.deleted_by = actor.user_id
        _record_audit_log_if_needed(
            table_name="studentfees",
            record_id=sf.id,
            action="SOFT_DELETE",
            old_data={"is_active": True},
            new_data={"is_active": False},
            user_id=actor.user_id,
        )
        return {"message": "Fee deleted successfully"}

    return run_in_locked_transaction(_tx)


def assign_special_fee_locked(
    *,
    current_user: Any,
    student_ids: list[int],
    fee_assignments: list[dict[str, Any]],
) -> dict[str, Any]:
    if not student_ids or not fee_assignments:
        raise FeeTransactionError("Missing students or fee assignments", 400, "VALIDATION_ERROR")

    sorted_student_ids = sorted({int(sid) for sid in student_ids})
    actor_id, actor_snapshot = _snapshot_actor(current_user)

    def _tx() -> dict[str, Any]:
        actor = _load_actor_for_tx(actor_id, actor_snapshot)
        students = (
            db.session.query(Student)
            .with_for_update()
            .filter(Student.student_id.in_(sorted_student_ids))
            .order_by(Student.student_id.asc())
            .all()
        )
        student_map = {s.student_id: s for s in students}
        if not has_global_branch_access(actor):
            if any(not user_can_access_branch(actor, branch_id_for(s) or s.branch) for s in students):
                raise FeeTransactionError("Unauthorized access to some students", 403, "UNAUTHORIZED")

        assigned_count = 0
        skipped_count = 0

        for s_id in sorted_student_ids:
            student = student_map.get(s_id)
            if not student:
                continue
            for fa in fee_assignments:
                fee_type_id = fa.get("fee_type_id")
                amount = fa.get("amount")
                academic_year = fa.get("academic_year")
                if not fee_type_id or amount is None or not academic_year:
                    continue
                amt = quantize_money(to_decimal(amount) or ZERO)
                if amt < ZERO:
                    raise FeeTransactionError("Fee amount cannot be negative.", 400, "INVALID_FEE_AMOUNT")
                try:
                    ensure_student_editable_locked(s_id, academic_year)
                except (StudentRecordLockedError, ValueError):
                    skipped_count += 1
                    continue

                fee_type = FeeType.query.get(fee_type_id)
                if not fee_type:
                    continue

                existing_fee = (
                    db.session.query(StudentFee)
                    .with_for_update()
                    .filter_by(
                        student_id=s_id,
                        fee_type_id=fee_type_id,
                        academic_year=academic_year,
                        is_active=True,
                    )
                    .first()
                )
                if existing_fee:
                    skipped_count += 1
                    continue

                new_fee = StudentFee(
                    student_id=s_id,
                    fee_type_id=fee_type_id,
                    total_fee=amt,
                    due_amount=amt,
                    paid_amount=ZERO,
                    concession=ZERO,
                    status="Pending",
                    academic_year=academic_year,
                    month="One-Time",
                    school_id=getattr(student, "school_id", None),
                    branch_id=branch_id_for(student),
                )
                db.session.add(new_fee)
                assigned_count += 1

        return {
            "message": "Fee assignment process completed",
            "assigned_count": assigned_count,
            "skipped_count": skipped_count,
        }

    return run_in_locked_transaction(_tx)


def nullify_student_fees_locked(
    *,
    current_user: Any,
    student_id: int,
    academic_year: str,
) -> dict[str, Any]:
    actor_id, actor_snapshot = _snapshot_actor(current_user)

    def _tx() -> dict[str, Any]:
        actor = _load_actor_for_tx(actor_id, actor_snapshot)
        try:
            ensure_student_editable_locked(int(student_id), academic_year)
        except StudentRecordLockedError as exc:
            raise FeeTransactionError(str(exc), 403, "STUDENT_RECORD_LOCKED") from exc
        except ValueError as exc:
            raise FeeTransactionError(str(exc), 400, "ACADEMIC_RECORD_NOT_FOUND") from exc

        student = (
            db.session.query(Student)
            .with_for_update()
            .filter_by(student_id=int(student_id))
            .first()
        )
        if not student:
            raise FeeTransactionError("Student not found", 404, "STUDENT_NOT_FOUND")
        _authorize_student_branch(actor, student)

        unpaid_fees = (
            db.session.query(StudentFee)
            .with_for_update()
            .filter(
                StudentFee.student_id == int(student_id),
                StudentFee.academic_year == academic_year,
                StudentFee.is_active == True,
                StudentFee.paid_amount == 0,
            )
            .order_by(StudentFee.id.asc())
            .all()
        )
        if not unpaid_fees:
            return {"message": "No unpaid fee installments found to nullify", "nullified": 0}

        sf_ids = [sf.id for sf in unpaid_fees]
        active_linked_pids = {
            row[0]
            for row in db.session.query(FeePayment.student_fee_id)
            .with_for_update()
            .filter(FeePayment.student_fee_id.in_(sf_ids), FeePayment.status == "A")
            .all()
        }

        now = get_now()
        count = 0
        for sf in unpaid_fees:
            if sf.id in active_linked_pids:
                continue
            sf.is_active = False
            sf.deleted_at = now
            sf.deleted_by = actor.user_id
            count += 1
        return {
            "message": f"Fee structure nullified successfully. {count} installment(s) zeroed out.",
            "nullified": count,
        }

    return run_in_locked_transaction(_tx)


def assign_standard_fees_locked(
    *,
    current_user: Any,
    student_id: int,
    academic_year: str,
) -> dict[str, Any]:
    actor_id, actor_snapshot = _snapshot_actor(current_user)

    def _tx() -> dict[str, Any]:
        actor = _load_actor_for_tx(actor_id, actor_snapshot)
        try:
            ensure_student_editable_locked(int(student_id), academic_year)
        except StudentRecordLockedError as exc:
            raise FeeTransactionError(str(exc), 403, "STUDENT_RECORD_LOCKED") from exc
        except ValueError as exc:
            raise FeeTransactionError(str(exc), 400, "ACADEMIC_RECORD_NOT_FOUND") from exc

        student = (
            db.session.query(Student)
            .with_for_update()
            .filter_by(student_id=int(student_id))
            .first()
        )
        if not student:
            raise FeeTransactionError("Student not found", 404, "STUDENT_NOT_FOUND")
        _authorize_student_branch(actor, student)

        # Lock existing StudentFee rows in ascending order before calling auto_enroll
        db.session.query(StudentFee).with_for_update().filter(
            StudentFee.student_id == int(student_id),
            StudentFee.academic_year == academic_year,
        ).order_by(StudentFee.id.asc()).all()

        auto_enroll_student_fee(int(student_id), student.clazz, academic_year, is_student_new=False)
        return {"message": "Standard fees assigned successfully."}

    return run_in_locked_transaction(_tx)


# ----------------------------------------------------------
# GATE 2C: ATOMIC RECEIPT CANCELLATION, REVERSALS & METADATA
# ----------------------------------------------------------

# Permission behind each privileged ledger action (Role Permissions decides who holds it).
# Each action lists the (permission code, action) pairs that allow it; holding any one is enough.
# Receipt cancel / edit keep every permission the Franchise routes accepted before the ledger port.
_PRIVILEGED_ACTIONS: dict[str, tuple[tuple[str, str], ...]] = {
    "cancel receipts": (
        ("fees.fee.delete-fee-receipt", "delete"),
        ("fees.fee.delete-fee-receipt", "write"),
        ("fees.fee.take-fee", "delete"),
    ),
    "cancel payments": (
        ("fees.fee.delete-fee-receipt", "delete"),
        ("fees.fee.delete-fee-receipt", "write"),
        ("fees.fee.take-fee", "delete"),
    ),
    "edit receipt details": (
        ("fees.fee.delete-fee-receipt", "write"),
        ("fees.fee.take-fee", "delete"),
    ),
    "raise concession requests": (("administration.student.student-concession", "write"),),
    "view concession requests": (
        ("administration.student.student-concession", "read"),
        ("fees.fee.concession-approval", "read"),
    ),
    "approve concession requests": (("fees.fee.concession-approval", "write"),),
    "reject concession requests": (("fees.fee.concession-approval", "write"),),
    "cancel concessions": (("fees.fee.concession-approval", "delete"),),
    "give concessions directly": (("fees.fee.concession-approval", "write"),),
}


def user_has_privilege(current_user: Any, action_desc: str) -> bool:
    return any(
        has_permission(current_user, code, action)
        for code, action in _PRIVILEGED_ACTIONS[action_desc]
    )


def _require_admin_or_director(current_user: Any, action_desc: str = "perform this action") -> None:
    """Privileged ledger actions. MSHifzEdu fixed these to the Admin and Director
    roles; here the matching permission is required instead, so every school
    decides in Role Permissions who may do them."""
    if not user_has_privilege(current_user, action_desc):
        raise FeeTransactionError(
            f"You do not have permission to {action_desc}.",
            status_code=403,
            error_code="UNAUTHORIZED",
        )


def _require_direct_concession_permission(current_user: Any) -> None:
    """A concession that skips the request workflow needs the approval permission."""
    if not user_has_privilege(current_user, "give concessions directly"):
        raise FeeTransactionError(
            "You do not have permission to give a concession directly. "
            "Please raise a concession request so it can be approved.",
            status_code=403,
            error_code="CONCESSION_APPROVAL_REQUIRED",
        )


def _require_request_branch_access(actor: Any, cr: ConcessionRequest) -> None:
    """The approver must be allowed to work in the branch the request belongs to,
    so one school's users can never act on another school's request."""
    if has_global_branch_access(actor):
        return
    cr_branch_id = branch_id_for(cr)
    if not cr_branch_id or not user_can_access_branch(actor, cr_branch_id):
        raise FeeTransactionError(
            "You do not have access to the branch of this concession request.",
            status_code=403,
            error_code="UNAUTHORIZED",
        )


def _check_remittances_and_cash_for_payments_locked(
    *,
    payments: list[FeePayment],
    branch_obj: Branch,
    remittance_by_id: dict[int, RemittanceMaster],
    fy_cash_delta_by_bounds: dict[tuple[date, date], Decimal],
    academic_year_hint: str | None,
    allow_approved_post_remittance_cancel: bool = False,
) -> list[dict[str, Any]]:
    approved_remittances: list[dict[str, Any]] = []
    seen_approved_ids: set[int] = set()
    payment_ids = sorted(p.id for p in payments if p.id is not None)
    if payment_ids:
        remit_links = (
            db.session.query(RemittanceReceipt)
            .with_for_update()
            .filter(RemittanceReceipt.fee_receipt_id.in_(payment_ids))
            .order_by(RemittanceReceipt.id.asc())
            .all()
        )
        for link in remit_links:
            rm = remittance_by_id.get(link.remittance_id) or RemittanceMaster.query.get(link.remittance_id)
            if not rm or not rm.is_active:
                continue
            if rm.status == "Pending":
                raise FeeTransactionError(
                    f"Receipt is linked to Pending remittance {rm.remittance_no} and cannot be modified or cancelled. Reject or cancel the pending remittance first.",
                    status_code=409,
                    error_code="RECEIPT_LINKED_TO_PENDING_REMITTANCE",
                    details={"remittance_id": rm.id, "remittance_no": rm.remittance_no},
                )
            if rm.status == "Approved":
                if not allow_approved_post_remittance_cancel:
                    raise FeeTransactionError(
                        f"Receipt is linked to Approved remittance {rm.remittance_no} and cannot be modified or cancelled.",
                        status_code=409,
                        error_code="RECEIPT_LINKED_TO_APPROVED_REMITTANCE",
                        details={"remittance_id": rm.id, "remittance_no": rm.remittance_no},
                    )
                if rm.id not in seen_approved_ids:
                    seen_approved_ids.add(rm.id)
                    approved_remittances.append(
                        {"remittance_id": rm.id, "remittance_no": rm.remittance_no}
                    )

    if not allow_approved_post_remittance_cancel:
        for (fy_start, fy_end), cash_removed in sorted(fy_cash_delta_by_bounds.items()):
            if cash_removed <= ZERO:
                continue
            summary = compute_branch_fy_cash_summary_locked(
                branch_obj,
                fy_start=fy_start,
                fy_end=fy_end,
                academic_year_hint=academic_year_hint,
            )
            projected = quantize_money(summary["net_cash_in_hand"] - cash_removed)
            if projected < ZERO:
                raise FeeTransactionError(
                    f"Cannot modify or cancel Cash receipt: ₹{cash_removed:.2f} leaves insufficient cash-in-hand after remittances (₹{summary['net_cash_in_hand']:.2f}).",
                    status_code=409,
                    error_code="CASH_POSITION_ALREADY_REMITTED",
                    details={
                        "available_cash_in_hand": float(summary["net_cash_in_hand"]),
                        "required_cash_reduction": float(cash_removed),
                        "fy_start": fy_start.isoformat(),
                        "fy_end": fy_end.isoformat(),
                    },
                )

    return approved_remittances


def _discover_receipt_scope(
    *,
    receipt_no: str,
    student_id: int | None = None,
    branch_hint: str | None = None,
    academic_year: str | None = None,
    actor: Any = None,
) -> dict[str, Any]:
    q = FeePayment.query.filter(FeePayment.receipt_no == receipt_no)
    # Old receipt numbers ("01", "02") repeat across branches and schools, so the
    # search is limited to the branches this user may work in. A receipt of
    # another school is simply "not found".
    actor_branch_ids: list[int] | None = None
    actor_unrestricted, actor_branches = visible_branches(actor) if actor is not None else (True, [])
    if not actor_unrestricted:
        if not actor_branches:
            raise FeeTransactionError("Receipt not found", 404, "RECEIPT_NOT_FOUND")
        actor_branch_ids = [b.id for b in actor_branches]
        q = q.filter(branches_scope_filter(FeePayment, actor_branches))
    if student_id is not None:
        q = q.filter(FeePayment.student_id == int(student_id))
    if academic_year and academic_year not in ("All", "All Years", "all"):
        q = q.filter(or_(FeePayment.academic_year == academic_year, FeePayment.academic_year.is_(None)))
    if branch_hint and branch_hint not in ("All", "All Branches", "AllBranches", "All Locations", "all", "all branches"):
        b_obj = resolve_branch_for_access(branch_hint)
        q = q.filter(branch_scope_filter(FeePayment, b_obj, branch_hint))

    payments = q.order_by(FeePayment.id.asc()).all()
    if not payments:
        hdr_q = FeeReceiptTransaction.query.filter_by(receipt_no=receipt_no)
        if actor_branch_ids is not None:
            hdr_q = hdr_q.filter(FeeReceiptTransaction.branch_id.in_(actor_branch_ids))
        if student_id is not None:
            hdr_q = hdr_q.filter_by(student_id=int(student_id))
        hdr = hdr_q.first()
        if hdr and hdr.lifecycle_status == "CANCELLED":
            raise FeeTransactionError("Receipt is already cancelled.", 409, "ALREADY_CANCELLED")
        raise FeeTransactionError("Receipt not found", 404, "RECEIPT_NOT_FOUND")

    distinct_students = {p.student_id for p in payments}
    distinct_branches = {_branch_key(p) for p in payments}
    if len(distinct_students) > 1 or len(distinct_branches) > 1:
        raise FeeTransactionError(
            f"Ambiguous receipt scope: receipt no '{receipt_no}' exists across multiple students or branches.",
            status_code=400,
            error_code="AMBIGUOUS_RECEIPT_SCOPE",
        )

    sample = payments[0]
    branch_id = branch_id_for(sample)
    if not branch_id:
        raise FeeTransactionError(f"Branch {sample.branch} not found", 400, "INVALID_BRANCH")
    txn_ids = {p.receipt_transaction_id for p in payments if p.receipt_transaction_id is not None}
    return {
        "student_id": sample.student_id,
        "branch_str": sample.branch,
        "branch_id": branch_id,
        "academic_year": sample.academic_year or academic_year,
        "receipt_transaction_id": next(iter(txn_ids)) if len(txn_ids) == 1 else None,
        "payment_ids": [p.id for p in payments],
    }


def _execute_atomic_cancellation_locked(
    *,
    current_user: Any,
    payments: list[FeePayment],
    header: FeeReceiptTransaction | None,
    student: Student,
    branch_obj: Branch,
    remittance_by_id: dict[int, RemittanceMaster],
    all_student_fees: list[StudentFee],
    reason: str,
    target_year: str | None,
) -> dict[str, Any]:
    if not payments:
        raise FeeTransactionError("Receipt not found", 404, "RECEIPT_NOT_FOUND")

    if header is not None:
        if header.lifecycle_status == "CANCELLED":
            raise FeeTransactionError("Receipt is already cancelled.", 409, "ALREADY_CANCELLED")
        if header.lifecycle_status != "POSTED":
            raise FeeTransactionError("Only POSTED receipts can be cancelled.", 409, "INVALID_RECEIPT_STATE")
        if len(payments) != header.allocation_count or any(
            p.receipt_transaction_id != header.id for p in payments
        ):
            raise FeeTransactionError(
                "Receipt allocation set does not match authoritative header allocation_count.",
                409,
                "INCOMPLETE_RECEIPT_ALLOCATIONS",
                details={
                    "expected_allocation_count": header.allocation_count,
                    "found_allocation_count": len(payments),
                },
            )

    if all(p.status == "I" for p in payments):
        raise FeeTransactionError("Receipt is already cancelled.", 409, "ALREADY_CANCELLED")

    payment_ids = [p.id for p in payments]
    existing_reversals = {
        row[0]
        for row in db.session.query(FeePaymentReversal.original_payment_id)
        .filter(FeePaymentReversal.original_payment_id.in_(payment_ids))
        .all()
    }
    if any(p.status != "A" or p.id in existing_reversals for p in payments):
        raise FeeTransactionError(
            "One or more payment lines in this receipt are already cancelled or reversed.",
            409,
            "PARTIAL_RECEIPT_ALREADY_CANCELLED",
        )

    sf_by_id = {sf.id: sf for sf in all_student_fees}
    has_branch_transfer = _student_has_branch_transfer_audit(student.student_id)

    resolved_lines: list[tuple[FeePayment, StudentFee]] = []
    for p in payments:
        target_sf: StudentFee | None = None
        if p.student_fee_id is not None:
            target_sf = sf_by_id.get(p.student_fee_id)
            if target_sf is None:
                target_sf = (
                    db.session.query(StudentFee)
                    .with_for_update()
                    .filter_by(id=p.student_fee_id)
                    .first()
                )
            if target_sf is None:
                raise FeeTransactionError(
                    f"Target StudentFee {p.student_fee_id} missing for payment {p.id}.",
                    409,
                    "INCOMPLETE_RECEIPT_ALLOCATIONS",
                )
        else:
            mapping = classify_legacy_payment_mapping(
                p,
                student,
                all_student_fees,
                has_branch_transfer_history=has_branch_transfer,
            )
            if mapping["classification"] != "EXACT_1_TO_1":
                raise FeeTransactionError(
                    f"Legacy payment {p.id} has ambiguous mapping ({mapping['classification']}) and requires reconciliation before cancellation.",
                    status_code=409,
                    error_code="AMBIGUOUS_LEGACY_RECEIPT_REQUIRES_RECONCILIATION",
                    details={"payment_id": p.id, "classification": mapping["classification"]},
                )
            target_sf = sf_by_id.get(mapping["matched_student_fee_id"])
            if target_sf is None:
                raise FeeTransactionError(
                    "Matched legacy StudentFee could not be locked.",
                    409,
                    "AMBIGUOUS_LEGACY_RECEIPT_REQUIRES_RECONCILIATION",
                )
        resolved_lines.append((p, target_sf))

    # Calculate Cash cash-in-hand impact by FY
    fy_cash_delta: dict[tuple[date, date], Decimal] = {}
    for p, _ in resolved_lines:
        if str(p.payment_mode or "").strip().lower() == "cash":
            bounds = get_fy_bounds(p.payment_date, p.academic_year or target_year)
            fy_cash_delta[bounds] = quantize_money(
                fy_cash_delta.get(bounds, ZERO) + quantize_money(to_decimal(p.amount_paid) or ZERO)
            )

    linked_approved_remittances = _check_remittances_and_cash_for_payments_locked(
        payments=payments,
        branch_obj=branch_obj,
        remittance_by_id=remittance_by_id,
        fy_cash_delta_by_bounds=fy_cash_delta,
        academic_year_hint=target_year,
        allow_approved_post_remittance_cancel=True,
    )

    now = get_now()
    rev_conc_by_sf: dict[int, Decimal] = {}
    affected_sfs: dict[int, StudentFee] = {}

    # Capture any pre-existing unreconciled legacy offset per affected StudentFee BEFORE setting 'I'
    pre_cancel_offsets: dict[int, Decimal] = {}
    distinct_sfs = {sf.id: sf for _, sf in resolved_lines}
    if distinct_sfs:
        adj_map_pre = _approved_adjustments_by_sf(list(distinct_sfs.keys()))
        active_payments_pre = (
            FeePayment.query.with_for_update()
            .filter(
                FeePayment.student_id == student.student_id,
                FeePayment.status == "A",
            )
            .order_by(FeePayment.id.asc())
            .all()
        )
        for sf_id, sf_obj in distinct_sfs.items():
            app_paid_adj, _ = adj_map_pre.get(sf_id, (ZERO, ZERO))
            diag_pre = compute_sf_reconciliation_diagnostics(
                sf_obj,
                student,
                all_student_fees,
                active_payments_pre,
                approved_paid_adjustment=app_paid_adj,
                has_branch_transfer_history=has_branch_transfer,
            )
            stored_pre = quantize_money(to_decimal(sf_obj.paid_amount) or ZERO)
            offset = quantize_money(stored_pre - diag_pre["authoritative_paid_decimal"])
            pre_cancel_offsets[sf_id] = offset if abs(offset) > ONE_CENT else ZERO

    for p, sf in resolved_lines:
        affected_sfs[sf.id] = sf
        rev_paid = quantize_money(to_decimal(p.amount_paid) or ZERO)
        if getattr(p, "concession_origin_status", "PRE_PHASE2_UNKNOWN") == "EXPLICIT_TXN":
            rev_conc = quantize_money(to_decimal(p.txn_concession_amount) or ZERO)
        else:
            rev_conc = ZERO

        sf_conc_current = quantize_money(to_decimal(sf.concession) or ZERO)
        prior_rev_on_sf = rev_conc_by_sf.get(sf.id, ZERO)
        preserved_pre = max(ZERO, quantize_money(sf_conc_current - prior_rev_on_sf - rev_conc))
        rev_conc_by_sf[sf.id] = quantize_money(prior_rev_on_sf + rev_conc)

        p.status = "I"
        p.cancel_reason = reason

        rev = FeePaymentReversal(
            original_payment_id=p.id,
            receipt_transaction_id=p.receipt_transaction_id,
            student_fee_id=sf.id,
            student_id=p.student_id,
            receipt_no=p.receipt_no,
            school_id=getattr(p, "school_id", None),
            reversed_amount_paid=rev_paid,
            reversed_txn_concession=rev_conc,
            preserved_pre_concession=preserved_pre,
            reason=reason,
            reversed_by=current_user.user_id,
            reversed_at=now,
            created_by=current_user.user_id,
            created_at=now,
        )
        db.session.add(rev)

    if header is not None:
        header.lifecycle_status = "CANCELLED"
        header.cancelled_by = current_user.user_id
        header.cancelled_at = now
        header.cancel_reason = reason

    db.session.flush()

    for sf_id in sorted(affected_sfs.keys()):
        sf = affected_sfs[sf_id]
        old_snap = {
            "concession": float(to_decimal(sf.concession) or ZERO),
            "paid_amount": float(to_decimal(sf.paid_amount) or ZERO),
            "due_amount": float(to_decimal(sf.due_amount) or ZERO),
            "status": sf.status,
        }
        total_rev_conc = rev_conc_by_sf.get(sf_id, ZERO)
        sf.concession = max(ZERO, quantize_money((to_decimal(sf.concession) or ZERO) - total_rev_conc))
        _recompute_student_fee_from_active_ledger(
            sf,
            student,
            all_student_fees,
            has_branch_transfer_history=has_branch_transfer,
            extra_paid_offset=pre_cancel_offsets.get(sf_id, ZERO),
        )
        _record_audit_log_if_needed(
            table_name="studentfees",
            record_id=sf.id,
            action="UPDATE",
            old_data=old_snap,
            new_data={
                "concession": float(sf.concession),
                "paid_amount": float(sf.paid_amount),
                "due_amount": float(sf.due_amount),
                "status": sf.status,
            },
            user_id=current_user.user_id,
        )

    for p in payments:
        _record_audit_log_if_needed(
            table_name="fee_payments",
            record_id=p.id,
            action="SOFT_DELETE",
            old_data={"status": "A"},
            new_data={
                "status": "I",
                "cancel_reason": reason,
                "linked_approved_remittances": [r["remittance_no"] for r in linked_approved_remittances],
            },
            user_id=current_user.user_id,
        )
    if header is not None:
        _record_audit_log_if_needed(
            table_name="fee_receipt_transactions",
            record_id=header.id,
            action="UPDATE",
            old_data={"lifecycle_status": "POSTED"},
            new_data={
                "lifecycle_status": "CANCELLED",
                "cancel_reason": reason,
                "linked_approved_remittances": [r["remittance_no"] for r in linked_approved_remittances],
            },
            user_id=current_user.user_id,
        )

    return {
        "message": (
            f"Receipt cancelled successfully and balances recalculated (Post-remittance adjustment recorded against {', '.join(r['remittance_no'] for r in linked_approved_remittances)})"
            if linked_approved_remittances
            else "Receipt cancelled successfully and balances recalculated"
        ),
        "receipt_no": payments[0].receipt_no,
        "receipt_transaction_id": header.id if header is not None else None,
        "lifecycle_status": "CANCELLED",
        "reversed_count": len(payments),
        "reversed_payment_ids": [p.id for p in payments],
        "post_remittance_adjustment": bool(linked_approved_remittances),
        "linked_approved_remittances": linked_approved_remittances,
    }


def _lock_scoped_receipt_payments(
    *,
    header: FeeReceiptTransaction | None,
    receipt_no: str,
    student: Student,
    branch_obj: Branch,
    scope_branch_str: str | None,
    target_year: str | None,
) -> list[FeePayment]:
    """Lock the exact FeePayment lines for a tracked header or scoped legacy receipt."""
    if header is not None:
        return (
            db.session.query(FeePayment)
            .with_for_update()
            .filter(FeePayment.receipt_transaction_id == header.id)
            .order_by(FeePayment.id.asc())
            .all()
        )

    q = (
        db.session.query(FeePayment)
        .with_for_update()
        .filter(
            FeePayment.receipt_no == receipt_no,
            FeePayment.student_id == student.student_id,
            FeePayment.receipt_transaction_id.is_(None),
        )
    )
    q = q.filter(branch_scope_filter(FeePayment, branch_obj, scope_branch_str))
    if target_year:
        q = q.filter(FeePayment.academic_year == target_year)
    else:
        q = q.filter(FeePayment.academic_year.is_(None))
    payments = q.order_by(FeePayment.id.asc()).all()
    if len({p.academic_year for p in payments}) > 1 or len({_branch_key(p) for p in payments}) > 1:
        raise FeeTransactionError(
            f"Ambiguous receipt scope: receipt no '{receipt_no}' exists across multiple branches or academic years.",
            status_code=400,
            error_code="AMBIGUOUS_RECEIPT_SCOPE",
        )
    return payments


def cancel_receipt(
    *,
    current_user: Any,
    receipt_no: str,
    reason: str,
    student_id: int | None = None,
    branch_hint: str | None = None,
    academic_year: str | None = None,
) -> dict[str, Any]:
    _require_admin_or_director(current_user, "cancel receipts")
    if not reason or not str(reason).strip():
        raise FeeTransactionError("Cancellation reason is required", 400, "CANCELLATION_REASON_REQUIRED")
    clean_reason = str(reason).strip()[:255]
    actor_id, actor_snapshot = _snapshot_actor(current_user)

    def _tx() -> dict[str, Any]:
        actor = _load_actor_for_tx(actor_id, actor_snapshot)
        scope = _discover_receipt_scope(
            receipt_no=receipt_no,
            student_id=student_id,
            branch_hint=branch_hint,
            academic_year=academic_year,
            actor=actor,
        )
        if not has_global_branch_access(actor) and not user_can_access_branch(
            actor, scope["branch_id"]
        ):
            raise FeeTransactionError("Unauthorized", 403, "UNAUTHORIZED")

        # Rank 1: Branch FOR UPDATE
        branch_obj = (
            db.session.query(Branch)
            .with_for_update()
            .filter_by(id=scope["branch_id"])
            .first()
        )
        if not branch_obj:
            raise FeeTransactionError("Branch not found", 404, "INVALID_BRANCH")

        # Rank 2: Active RemittanceMaster rows FOR UPDATE
        active_remits = (
            db.session.query(RemittanceMaster)
            .with_for_update()
            .filter(
                RemittanceMaster.branch_id == branch_obj.id,
                RemittanceMaster.is_active == True,
                RemittanceMaster.status.in_(["Pending", "Approved"]),
            )
            .order_by(RemittanceMaster.id.asc())
            .all()
        )
        remittance_by_id = {rm.id: rm for rm in active_remits}

        target_year = scope["academic_year"]
        if target_year:
            try:
                ensure_student_editable_locked(scope["student_id"], target_year)
            except StudentRecordLockedError as exc:
                raise FeeTransactionError(str(exc), 403, "STUDENT_RECORD_LOCKED") from exc
            except ValueError as exc:
                raise FeeTransactionError(str(exc), 400, "ACADEMIC_RECORD_NOT_FOUND") from exc

        # Rank 4: Student FOR UPDATE
        student = (
            db.session.query(Student)
            .with_for_update()
            .filter_by(student_id=scope["student_id"])
            .first()
        )
        if not student:
            raise FeeTransactionError("Student not found", 404, "STUDENT_NOT_FOUND")

        # Rank 5: FeeReceiptTransaction FOR UPDATE
        header: FeeReceiptTransaction | None = None
        if scope["receipt_transaction_id"] is not None:
            header = (
                db.session.query(FeeReceiptTransaction)
                .with_for_update()
                .filter_by(id=scope["receipt_transaction_id"])
                .first()
            )
        else:
            header = (
                db.session.query(FeeReceiptTransaction)
                .with_for_update()
                .filter_by(receipt_no=receipt_no, branch_id=branch_obj.id, student_id=student.student_id)
                .first()
            )

        # Rank 6: StudentFee ASC FOR UPDATE
        sf_query = (
            db.session.query(StudentFee)
            .options(selectinload(StudentFee.fee_type))
            .with_for_update()
            .filter(
                StudentFee.student_id == student.student_id,
                StudentFee.is_active == True,
            )
        )
        if target_year:
            sf_query = sf_query.filter(StudentFee.academic_year == target_year)
        all_student_fees = sf_query.order_by(StudentFee.id.asc()).all()

        # Rank 7: FeePayment ASC FOR UPDATE
        payments = _lock_scoped_receipt_payments(
            header=header,
            receipt_no=receipt_no,
            student=student,
            branch_obj=branch_obj,
            scope_branch_str=scope["branch_str"],
            target_year=target_year,
        )

        return _execute_atomic_cancellation_locked(
            current_user=actor,
            payments=payments,
            header=header,
            student=student,
            branch_obj=branch_obj,
            remittance_by_id=remittance_by_id,
            all_student_fees=all_student_fees,
            reason=clean_reason,
            target_year=target_year,
        )

    return run_in_locked_transaction(_tx)


def cancel_payment(
    *,
    current_user: Any,
    payment_id: int,
    reason: str,
    academic_year: str | None = None,
) -> dict[str, Any]:
    """
    Backwards-compatible single payment delete endpoint hardened for Gate 2C:
    rejects partial cancellation of multi-line header-tracked receipts and routes
    single-line receipts cleanly through the full atomic reversal flow.
    """
    _require_admin_or_director(current_user, "cancel payments")
    if not reason or not str(reason).strip():
        raise FeeTransactionError("Cancellation reason is required", 400, "CANCELLATION_REASON_REQUIRED")
    clean_reason = str(reason).strip()[:255]

    peek = FeePayment.query.get(int(payment_id))
    if peek is not None and not has_global_branch_access(current_user):
        peek_branch_id = branch_id_for(peek)
        if not peek_branch_id or not user_can_access_branch(current_user, peek_branch_id):
            peek = None
    if not peek:
        raise FeeTransactionError("Payment not found", 404, "PAYMENT_NOT_FOUND")
    if peek.status == "I":
        raise FeeTransactionError("Payment is already cancelled", 409, "ALREADY_CANCELLED")

    if peek.receipt_transaction_id is not None:
        hdr = FeeReceiptTransaction.query.get(peek.receipt_transaction_id)
        if hdr and hdr.allocation_count > 1:
            raise FeeTransactionError(
                "Multi-line receipts must be cancelled atomically using the receipt cancellation endpoint.",
                status_code=409,
                error_code="PARTIAL_RECEIPT_CANCELLATION_NOT_ALLOWED",
                details={"receipt_no": peek.receipt_no, "allocation_count": hdr.allocation_count},
            )

    return cancel_receipt(
        current_user=current_user,
        receipt_no=peek.receipt_no,
        reason=clean_reason,
        student_id=peek.student_id,
        branch_hint=str(peek.branch_id) if peek.branch_id else peek.branch,
        academic_year=peek.academic_year or academic_year,
    )


def _parse_flexible_date(raw_str: str | None) -> date | None:
    if not raw_str:
        return None
    parts = str(raw_str).strip().split("-")
    try:
        if len(parts[0]) == 4:
            return datetime.strptime(str(raw_str).strip(), "%Y-%m-%d").date()
        return datetime.strptime(str(raw_str).strip(), "%d-%m-%Y").date()
    except ValueError as exc:
        raise FeeTransactionError(
            "Invalid date format. Use YYYY-MM-DD",
            status_code=400,
            error_code="INVALID_DATE_FORMAT",
        ) from exc


def update_receipt_instrument_metadata(
    *,
    current_user: Any,
    receipt_no: str,
    data: dict[str, Any],
    student_id: int | None = None,
    admission_no: str | None = None,
    branch_hint: str | None = None,
    academic_year: str | None = None,
) -> dict[str, Any]:
    _require_admin_or_director(current_user, "edit receipt details")

    resolved_student_id = student_id
    if resolved_student_id is None and admission_no:
        matched_student = Student.query.filter_by(admission_no=admission_no).first()
        if matched_student:
            resolved_student_id = matched_student.student_id

    new_mode = data.get("mode")
    if not new_mode:
        raise FeeTransactionError("Payment mode is required", 400, "PAYMENT_MODE_REQUIRED")

    new_date = _parse_flexible_date(data.get("date"))
    new_cheque_date = _parse_flexible_date(data.get("cheque_date"))
    new_ext_ref, new_ext_desc = _extract_external_payment_fields(data)
    new_txn_combined = (
        " / ".join(p for p in (new_ext_ref, new_ext_desc) if p)
        if (new_ext_ref or new_ext_desc)
        else ""
    )
    if len(new_txn_combined) > 100:
        raise FeeTransactionError(
            "Combined transaction reference and description must not exceed 100 characters.",
            400,
            "TRANSACTION_DETAILS_TOO_LONG",
        )
    new_cheque_no = str(data.get("cheque_no") or "").strip()
    new_bank_name = str(data.get("bank_name") or "").strip()

    if new_mode == "Cheque":
        if not new_cheque_no or not new_bank_name or not new_cheque_date:
            raise FeeTransactionError(
                "Cheque No, Bank Name, and Cheque Date are required for Cheque mode",
                400,
                "CHEQUE_FIELDS_REQUIRED",
            )
    elif new_mode in ("UPI", "CardSwap", "Card", "Bank Transfer"):
        if not new_ext_ref:
            raise FeeTransactionError(
                f"Transaction ID is required for {new_mode} mode",
                400,
                "EXTERNAL_TRANSACTION_REF_REQUIRED",
            )

    actor_id, actor_snapshot = _snapshot_actor(current_user)

    def _tx() -> dict[str, Any]:
        actor = _load_actor_for_tx(actor_id, actor_snapshot)
        scope = _discover_receipt_scope(
            receipt_no=receipt_no,
            student_id=resolved_student_id,
            branch_hint=branch_hint,
            academic_year=academic_year,
            actor=actor,
        )
        if not has_global_branch_access(actor) and not user_can_access_branch(
            actor, scope["branch_id"]
        ):
            raise FeeTransactionError("Unauthorized", 403, "UNAUTHORIZED")

        branch_obj = (
            db.session.query(Branch)
            .with_for_update()
            .filter_by(id=scope["branch_id"])
            .first()
        )
        if not branch_obj:
            raise FeeTransactionError("Branch not found", 404, "INVALID_BRANCH")

        active_remits = (
            db.session.query(RemittanceMaster)
            .with_for_update()
            .filter(
                RemittanceMaster.branch_id == branch_obj.id,
                RemittanceMaster.is_active == True,
                RemittanceMaster.status.in_(["Pending", "Approved"]),
            )
            .order_by(RemittanceMaster.id.asc())
            .all()
        )
        remittance_by_id = {rm.id: rm for rm in active_remits}

        target_year = scope["academic_year"]
        if target_year:
            try:
                ensure_student_editable_locked(scope["student_id"], target_year)
            except StudentRecordLockedError as exc:
                raise FeeTransactionError(str(exc), 403, "STUDENT_RECORD_LOCKED") from exc
            except ValueError as exc:
                raise FeeTransactionError(str(exc), 400, "ACADEMIC_RECORD_NOT_FOUND") from exc

        student = (
            db.session.query(Student)
            .with_for_update()
            .filter_by(student_id=scope["student_id"])
            .first()
        )
        if not student:
            raise FeeTransactionError("Student not found", 404, "STUDENT_NOT_FOUND")

        header: FeeReceiptTransaction | None = None
        if scope["receipt_transaction_id"] is not None:
            header = (
                db.session.query(FeeReceiptTransaction)
                .with_for_update()
                .filter_by(id=scope["receipt_transaction_id"])
                .first()
            )
        else:
            header = (
                db.session.query(FeeReceiptTransaction)
                .with_for_update()
                .filter_by(receipt_no=receipt_no, branch_id=branch_obj.id, student_id=student.student_id)
                .first()
            )

        payments = _lock_scoped_receipt_payments(
            header=header,
            receipt_no=receipt_no,
            student=student,
            branch_obj=branch_obj,
            scope_branch_str=scope["branch_str"],
            target_year=target_year,
        )
        if not payments or all(p.status == "I" for p in payments):
            raise FeeTransactionError("Receipt is already cancelled or inactive", 409, "ALREADY_CANCELLED")
        if header is not None and header.lifecycle_status == "CANCELLED":
            raise FeeTransactionError("Receipt is already cancelled", 409, "ALREADY_CANCELLED")
        if any(p.status != "A" for p in payments):
            raise FeeTransactionError("Receipt contains cancelled lines", 409, "ALREADY_CANCELLED")

        # Determine Cash reduction in original FYs if switching away from Cash OR shifting payment_date across FY
        new_is_cash = str(new_mode).strip().lower() == "cash"
        fy_cash_removed: dict[tuple[date, date], Decimal] = {}
        for p in payments:
            old_is_cash = str(p.payment_mode or "").strip().lower() == "cash"
            if not old_is_cash:
                continue
            old_bounds = get_fy_bounds(p.payment_date, p.academic_year or target_year)
            new_bounds = (
                get_fy_bounds(new_date, p.academic_year or target_year)
                if new_date is not None
                else old_bounds
            )
            if (not new_is_cash) or (new_bounds != old_bounds):
                fy_cash_removed[old_bounds] = quantize_money(
                    fy_cash_removed.get(old_bounds, ZERO) + quantize_money(to_decimal(p.amount_paid) or ZERO)
                )

        _check_remittances_and_cash_for_payments_locked(
            payments=payments,
            branch_obj=branch_obj,
            remittance_by_id=remittance_by_id,
            fy_cash_delta_by_bounds=fy_cash_removed,
            academic_year_hint=target_year,
        )

        # Synchronize header and child payment rows atomically
        for p in payments:
            old_data = {
                "payment_mode": p.payment_mode,
                "payment_date": p.payment_date.isoformat() if p.payment_date else None,
                "TransactionDetails": p.TransactionDetails,
                "cheque_no": p.cheque_no,
                "bank_name": p.bank_name,
                "cheque_date": p.cheque_date.isoformat() if p.cheque_date else None,
            }
            p.payment_mode = new_mode
            if new_date is not None:
                p.payment_date = new_date
                p.payment_month = new_date.month
                p.payment_year = new_date.year

            if new_mode == "Cheque":
                p.cheque_no = new_cheque_no
                p.bank_name = new_bank_name
                p.cheque_date = new_cheque_date
                p.TransactionDetails = ""
                p.transaction_ref = None
            elif new_mode == "Cash":
                p.TransactionDetails = ""
                p.transaction_ref = None
                p.cheque_no = None
                p.bank_name = None
                p.cheque_date = None
            else:
                p.TransactionDetails = new_txn_combined
                p.transaction_ref = new_ext_desc or None
                p.cheque_no = None
                p.bank_name = None
                p.cheque_date = None

            _record_audit_log_if_needed(
                table_name="fee_payments",
                record_id=p.id,
                action="UPDATE",
                old_data=old_data,
                new_data={
                    "payment_mode": p.payment_mode,
                    "payment_date": p.payment_date.isoformat() if p.payment_date else None,
                    "TransactionDetails": p.TransactionDetails,
                    "cheque_no": p.cheque_no,
                    "bank_name": p.bank_name,
                    "cheque_date": p.cheque_date.isoformat() if p.cheque_date else None,
                },
                user_id=actor.user_id,
            )

        if header is not None:
            old_hdr = {
                "payment_mode": header.payment_mode,
                "payment_date": header.payment_date.isoformat() if header.payment_date else None,
                "external_transaction_reference": header.external_transaction_reference,
                "cheque_no": header.cheque_no,
                "bank_name": header.bank_name,
                "cheque_date": header.cheque_date.isoformat() if header.cheque_date else None,
            }
            header.payment_mode = new_mode
            if new_date is not None:
                header.payment_date = new_date
            if new_mode == "Cheque":
                header.cheque_no = new_cheque_no
                header.bank_name = new_bank_name
                header.cheque_date = new_cheque_date
                header.external_transaction_reference = None
                header.external_transaction_description = None
            elif new_mode == "Cash":
                header.external_transaction_reference = None
                header.external_transaction_description = None
                header.cheque_no = None
                header.bank_name = None
                header.cheque_date = None
            else:
                header.external_transaction_reference = new_ext_ref or None
                header.external_transaction_description = new_ext_desc or None
                header.cheque_no = None
                header.bank_name = None
                header.cheque_date = None

            _record_audit_log_if_needed(
                table_name="fee_receipt_transactions",
                record_id=header.id,
                action="UPDATE",
                old_data=old_hdr,
                new_data={
                    "payment_mode": header.payment_mode,
                    "payment_date": header.payment_date.isoformat() if header.payment_date else None,
                    "external_transaction_reference": header.external_transaction_reference,
                    "cheque_no": header.cheque_no,
                    "bank_name": header.bank_name,
                    "cheque_date": header.cheque_date.isoformat() if header.cheque_date else None,
                },
                user_id=actor.user_id,
            )

        return {
            "message": "Receipt updated successfully",
            "receipt_no": receipt_no,
            "receipt_transaction_id": header.id if header is not None else None,
            "updated_rows": len(payments),
        }

    return run_in_locked_transaction(_tx)


# ----------------------------------------------------------
# CONCESSION REQUEST & APPROVAL WORKFLOW
# ----------------------------------------------------------

def _require_non_teacher_financial_user(current_user: Any) -> None:
    if get_effective_role_name(current_user) == "Teacher":
        raise FeeTransactionError(
            "Teachers cannot create or view concession requests.",
            status_code=403,
            error_code="UNAUTHORIZED",
        )


def _concession_request_to_dict(
    cr: ConcessionRequest,
    *,
    student: Student | None = None,
    sf: StudentFee | None = None,
) -> dict[str, Any]:
    s = student or cr.student
    fee = sf or cr.student_fee
    gross = quantize_money(to_decimal(fee.total_fee) or ZERO) if fee else ZERO
    paid = quantize_money(to_decimal(fee.paid_amount) or ZERO) if fee else ZERO
    curr_conc = quantize_money(to_decimal(fee.concession) or ZERO) if fee else ZERO
    remaining_due = max(ZERO, quantize_money((gross - curr_conc) - paid)) if fee else ZERO
    req_amt = quantize_money(to_decimal(cr.requested_amount) or ZERO)
    after_approval_due = max(ZERO, quantize_money(remaining_due - req_amt))

    student_name = ""
    if s:
        student_name = " ".join(
            part for part in (s.first_name, s.StudentMiddleName, s.last_name) if part
        ).strip()

    fee_type_name = fee.fee_type.feetype if fee and fee.fee_type else "General"
    installment_name = fee.month if fee and fee.month else "One-Time"
    installment_title = (
        fee_type_name
        if installment_name == "One-Time"
        else f"{fee_type_name} - {installment_name}"
    )

    return {
        "id": cr.id,
        "student_id": cr.student_id,
        "student_fee_id": cr.student_fee_id,
        "branch_id": cr.branch_id,
        "branch": cr.branch,
        "academic_year": cr.academic_year,
        "student_name": student_name,
        "admission_no": s.admission_no if s else "",
        "class_name": s.clazz if s else "",
        "section": s.section if s else "",
        "fee_type": fee_type_name,
        "installment_name": installment_name,
        "installment_title": installment_title,
        "concession_title": cr.concession_title,
        "requested_amount": float(req_amt),
        "approved_amount": (
            float(quantize_money(to_decimal(cr.approved_amount) or ZERO))
            if cr.approved_amount is not None
            else None
        ),
        "status": cr.status,
        "remarks": cr.remarks or "",
        "rejection_reason": cr.rejection_reason or "",
        "requested_by": cr.requested_by,
        "requested_by_name": cr.requested_by_name or "",
        "requested_at": cr.requested_at.isoformat() if cr.requested_at else None,
        "approved_by": cr.approved_by,
        "approved_by_name": cr.approved_by_name or "",
        "approved_at": cr.approved_at.isoformat() if cr.approved_at else None,
        "cancelled_by": cr.cancelled_by,
        "cancelled_by_name": cr.cancelled_by_name or "",
        "cancelled_at": cr.cancelled_at.isoformat() if cr.cancelled_at else None,
        "cancel_reason": cr.cancel_reason or "",
        "is_legacy": bool(cr.is_legacy),
        "total_fee": float(gross),
        "paid_amount": float(paid),
        "current_concession": float(curr_conc),
        "remaining_due": float(remaining_due),
        "after_approval_due": float(after_approval_due),
        "sf_status": fee.status if fee else "",
        "student_document_id": getattr(cr, "student_document_id", None),
        "document_type_name": (
            getattr(cr, "document_type_name", None)
            or (
                cr.student_document.document_type.name
                if getattr(cr, "student_document", None) and cr.student_document.document_type
                else ""
            )
        ),
        "document_file_name": (
            getattr(cr, "document_file_name", None)
            or (cr.student_document.file_name if getattr(cr, "student_document", None) else "")
        ),
    }


def create_concession_requests_locked(
    *,
    current_user: Any,
    student_id: int,
    concession_title: str,
    academic_year: str,
    items: list[dict[str, Any]],
    remarks: str = "",
    student_document_id: int | str | None = None,
) -> tuple[dict[str, Any], int]:
    """
    Allows Accountant / User / Admin / Director to raise concession requests for
    Pending or Partial installments. Does NOT modify StudentFee until Admin/Director
    explicitly approves.
    """
    _require_non_teacher_financial_user(current_user)
    _require_admin_or_director(current_user, "raise concession requests")
    clean_title = str(concession_title or "").strip()
    if not student_id or not clean_title or not items:
        raise FeeTransactionError(
            "Student, concession category, and at least one installment amount are required.",
            400,
            "VALIDATION_ERROR",
        )

    seen_sf_ids: set[int] = set()
    normalized_items: list[tuple[int, Decimal]] = []
    for raw in items:
        sf_id_raw = raw.get("student_fee_id")
        if sf_id_raw is None:
            raise FeeTransactionError("Each request item requires student_fee_id.", 400, "VALIDATION_ERROR")
        sf_id = int(sf_id_raw)
        if sf_id in seen_sf_ids:
            raise FeeTransactionError(f"Duplicate installment {sf_id} in request.", 400, "DUPLICATE_INSTALLMENT")
        seen_sf_ids.add(sf_id)
        amt = quantize_money(to_decimal(raw.get("requested_amount", 0)) or ZERO)
        if amt <= ZERO:
            raise FeeTransactionError(
                "Requested concession amount must be greater than zero.",
                400,
                "INVALID_CONCESSION_AMOUNT",
            )
        normalized_items.append((sf_id, amt))

    parsed_doc_id: int | None = None
    if student_document_id is not None and str(student_document_id).strip() != "":
        try:
            parsed_doc_id = int(student_document_id)
        except (ValueError, TypeError) as exc:
            raise FeeTransactionError("Invalid student_document_id.", 400, "INVALID_DOCUMENT_ID") from exc

    sorted_items = sorted(normalized_items, key=lambda x: x[0])
    actor_id, actor_snapshot = _snapshot_actor(current_user)

    def _tx() -> tuple[dict[str, Any], int]:
        actor = _load_actor_for_tx(actor_id, actor_snapshot)
        try:
            ensure_student_editable_locked(int(student_id), academic_year)
        except StudentRecordLockedError as exc:
            raise FeeTransactionError(str(exc), 403, "STUDENT_RECORD_LOCKED") from exc
        except ValueError as exc:
            raise FeeTransactionError(str(exc), 400, "ACADEMIC_RECORD_NOT_FOUND") from exc

        student = (
            db.session.query(Student)
            .with_for_update()
            .filter_by(student_id=int(student_id))
            .first()
        )
        if not student:
            raise FeeTransactionError("Student not found", 404, "STUDENT_NOT_FOUND")
        _authorize_student_branch(actor, student)

        branch_id = branch_id_for(student)
        target_sf_ids = [sf_id for sf_id, _ in sorted_items]

        proof_doc: StudentDocument | None = None
        proof_type_name: str | None = None
        proof_file_name: str | None = None
        if parsed_doc_id is not None:
            proof_doc = db.session.get(StudentDocument, parsed_doc_id)
            if not proof_doc or int(proof_doc.student_id) != int(student.student_id):
                raise FeeTransactionError(
                    "Proof document not found for the selected student.",
                    400,
                    "INVALID_STUDENT_DOCUMENT",
                )
            proof_type_name = (
                proof_doc.document_type.name[:100]
                if proof_doc.document_type and proof_doc.document_type.name
                else None
            )
            proof_file_name = proof_doc.file_name[:255] if proof_doc.file_name else None

        locked_fees = (
            db.session.query(StudentFee)
            .options(selectinload(StudentFee.fee_type))
            .with_for_update()
            .filter(
                StudentFee.student_id == student.student_id,
                StudentFee.academic_year == academic_year,
                StudentFee.id.in_(target_sf_ids),
                StudentFee.is_active == True,
            )
            .order_by(StudentFee.id.asc())
            .all()
        )
        sf_by_id = {sf.id: sf for sf in locked_fees}

        existing_pending_rows = (
            db.session.query(ConcessionRequest)
            .with_for_update()
            .filter(
                ConcessionRequest.student_fee_id.in_(target_sf_ids),
                ConcessionRequest.status == "Pending",
            )
            .order_by(ConcessionRequest.id.asc())
            .all()
        )
        pending_by_sf: dict[int, Decimal] = {}
        for pending_cr in existing_pending_rows:
            sid = int(pending_cr.student_fee_id)
            pending_by_sf[sid] = quantize_money(
                pending_by_sf.get(sid, ZERO) + (to_decimal(pending_cr.requested_amount) or ZERO)
            )

        now = get_now()
        created: list[tuple[ConcessionRequest, StudentFee]] = []
        clean_remarks = str(remarks or "").strip()[:500] or None

        for sf_id, req_amt in sorted_items:
            sf = sf_by_id.get(sf_id)
            if not sf:
                raise FeeTransactionError(f"Installment {sf_id} not found or inactive.", 404, "STUDENT_FEE_NOT_FOUND")

            gross = quantize_money(to_decimal(sf.total_fee) or ZERO)
            paid = quantize_money(to_decimal(sf.paid_amount) or ZERO)
            curr_conc = quantize_money(to_decimal(sf.concession) or ZERO)
            remaining_due = max(ZERO, quantize_money((gross - curr_conc) - paid))
            if remaining_due <= ZERO:
                raise FeeTransactionError(
                    f"Installment '{sf.month or 'One-Time'}' has no remaining due balance for concession.",
                    409,
                    "INSTALLMENT_ALREADY_SETTLED",
                )

            already_pending = pending_by_sf.get(sf_id, ZERO)
            if req_amt + already_pending > remaining_due:
                raise FeeTransactionError(
                    f"Requested concession (₹{req_amt:.2f}) plus pending requests (₹{already_pending:.2f}) exceeds remaining due (₹{remaining_due:.2f}).",
                    409,
                    "CONCESSION_EXCEEDS_REMAINING_DUE",
                    details={
                        "student_fee_id": sf_id,
                        "remaining_due": float(remaining_due),
                        "already_pending": float(already_pending),
                        "requested_amount": float(req_amt),
                    },
                )

            cr = ConcessionRequest(
                student_id=student.student_id,
                student_fee_id=sf.id,
                branch_id=branch_id,
                school_id=getattr(student, "school_id", None),
                branch=student.branch,
                academic_year=sf.academic_year or academic_year,
                concession_title=clean_title[:100],
                requested_amount=req_amt,
                status="Pending",
                remarks=clean_remarks,
                requested_by=actor.user_id,
                requested_by_name=actor.username,
                requested_at=now,
                student_document_id=proof_doc.id if proof_doc else None,
                document_type_name=proof_type_name,
                document_file_name=proof_file_name,
            )
            db.session.add(cr)
            created.append((cr, sf))

        db.session.flush()
        out_items = []
        for cr, sf in created:
            _record_audit_log_if_needed(
                table_name="concession_requests",
                record_id=cr.id,
                action="CREATE",
                old_data=None,
                new_data={
                    "student_id": cr.student_id,
                    "student_fee_id": cr.student_fee_id,
                    "concession_title": cr.concession_title,
                    "requested_amount": float(cr.requested_amount),
                    "status": cr.status,
                },
                user_id=actor.user_id,
            )
            out_items.append(_concession_request_to_dict(cr, student=student, sf=sf))

        return (
            {
                "message": f"Concession request raised for {len(out_items)} installment(s) and sent for Admin/Director approval.",
                "requests": out_items,
            },
            201,
        )

    return run_in_locked_transaction(_tx)


def list_concession_requests(
    *,
    current_user: Any,
    status: str | None = "Pending",
    branch_hint: str | None = None,
    academic_year: str | None = None,
    student_id: int | None = None,
    search: str | None = None,
) -> list[dict[str, Any]]:
    _require_non_teacher_financial_user(current_user)
    _require_admin_or_director(current_user, "view concession requests")
    q = (
        ConcessionRequest.query.options(
            selectinload(ConcessionRequest.student),
            selectinload(ConcessionRequest.student_fee).selectinload(StudentFee.fee_type),
            selectinload(ConcessionRequest.student_document).selectinload(StudentDocument.document_type),
        )
        .join(Student, ConcessionRequest.student_id == Student.student_id)
    )
    if status and status not in ("All", "all"):
        q = q.filter(ConcessionRequest.status == status)
    if academic_year and academic_year not in ("All", "All Years", "all"):
        q = q.filter(ConcessionRequest.academic_year == academic_year)
    if student_id is not None:
        q = q.filter(ConcessionRequest.student_id == int(student_id))

    if has_global_branch_access(current_user):
        effective_branch = branch_hint
        if effective_branch and effective_branch not in (
            "All",
            "All Branches",
            "AllBranches",
            "All Locations",
            "all",
            "all branches",
        ):
            b_obj = resolve_branch_for_access(effective_branch)
            q = q.filter(branch_scope_filter(ConcessionRequest, b_obj, effective_branch))
    else:
        # Everyone except SuperAdmin sees only the branches they are allowed to
        # work in (a school Admin: all branches of that school, never another
        # school). The branch picked in the header narrows it further.
        with skip_scoping():
            allowed = get_user_allowed_branches(current_user)
        allowed_ids = set(allowed.get("ids") or set())
        if branch_hint and branch_hint not in (
            "All",
            "All Branches",
            "AllBranches",
            "All Locations",
            "all",
            "all branches",
        ):
            hinted = resolve_branch_for_access(branch_hint)
            allowed_ids = {hinted.id} & allowed_ids if hinted else set()
        if not allowed_ids:
            return []
        q = q.filter(ConcessionRequest.branch_id.in_(allowed_ids))

    if search and str(search).strip():
        like = f"%{str(search).strip()}%"
        q = q.filter(
            or_(
                Student.first_name.ilike(like),
                Student.last_name.ilike(like),
                Student.admission_no.ilike(like),
                ConcessionRequest.concession_title.ilike(like),
            )
        )

    rows = q.order_by(ConcessionRequest.id.desc()).all()
    return [_concession_request_to_dict(r) for r in rows]


def _set_fee_concession_locked(sf: StudentFee, new_concession: Decimal) -> dict[str, Any]:
    """Put a new concession total on a locked fee row and recompute due + status.
    Used by both approving and cancelling a concession request. Returns the old values."""
    gross = quantize_money(to_decimal(sf.total_fee) or ZERO)
    paid = quantize_money(to_decimal(sf.paid_amount) or ZERO)
    old = {
        "concession": float(quantize_money(to_decimal(sf.concession) or ZERO)),
        "due_amount": float(quantize_money(to_decimal(sf.due_amount) or ZERO)),
        "status": sf.status,
    }
    new_conc = quantize_money(new_concession)
    net_payable = max(ZERO, quantize_money(gross - new_conc))
    new_due = max(ZERO, quantize_money(net_payable - paid))
    sf.concession = new_conc
    sf.due_amount = new_due
    sf.status = "Paid" if new_due <= ZERO else ("Partial" if paid > ZERO else "Pending")
    return old


def approve_concession_request_locked(
    *,
    current_user: Any,
    request_id: int,
    approved_amount: Any = None,
    remarks: str | None = None,
) -> dict[str, Any]:
    """
    Strictly Admin/Director action: approves a Pending ConcessionRequest, adds the
    approved concession to StudentFee under locks, and recalculates due_amount/status.
    """
    _require_admin_or_director(current_user, "approve concession requests")
    actor_id, actor_snapshot = _snapshot_actor(current_user)

    def _tx() -> dict[str, Any]:
        actor = _load_actor_for_tx(actor_id, actor_snapshot)
        cr_peek = db.session.get(ConcessionRequest, int(request_id))
        if not cr_peek:
            raise FeeTransactionError("Concession request not found.", 404, "CONCESSION_REQUEST_NOT_FOUND")
        # Checked first, on the request's own branch: a user of another school gets a
        # plain refusal whatever school / branch headers were sent.
        _require_request_branch_access(actor, cr_peek)

        if cr_peek.academic_year:
            try:
                ensure_student_editable_locked(cr_peek.student_id, cr_peek.academic_year)
            except StudentRecordLockedError as exc:
                raise FeeTransactionError(str(exc), 403, "STUDENT_RECORD_LOCKED") from exc
            except ValueError as exc:
                raise FeeTransactionError(str(exc), 400, "ACADEMIC_RECORD_NOT_FOUND") from exc

        student = (
            db.session.query(Student)
            .with_for_update()
            .filter_by(student_id=cr_peek.student_id)
            .first()
        )
        if not student:
            raise FeeTransactionError("Student not found.", 404, "STUDENT_NOT_FOUND")
        _authorize_student_branch(actor, student)

        sf = (
            db.session.query(StudentFee)
            .options(selectinload(StudentFee.fee_type))
            .populate_existing()
            .with_for_update()
            .filter_by(id=cr_peek.student_fee_id)
            .first()
        )
        if not sf or not sf.is_active:
            raise FeeTransactionError("Target fee installment not found or inactive.", 404, "STUDENT_FEE_NOT_FOUND")

        cr = (
            db.session.query(ConcessionRequest)
            .populate_existing()
            .with_for_update()
            .filter_by(id=int(request_id))
            .first()
        )
        if cr.status != "Pending":
            raise FeeTransactionError(
                f"Concession request is already {cr.status}.",
                409,
                "CONCESSION_REQUEST_ALREADY_FINALIZED",
            )

        approve_amt = (
            quantize_money(to_decimal(approved_amount) or ZERO)
            if approved_amount is not None
            else quantize_money(to_decimal(cr.requested_amount) or ZERO)
        )
        if approve_amt <= ZERO:
            raise FeeTransactionError("Approved concession must be greater than zero.", 400, "INVALID_CONCESSION_AMOUNT")
        requested_amt = quantize_money(to_decimal(cr.requested_amount) or ZERO)
        if approve_amt > requested_amt:
            raise FeeTransactionError(
                f"Approved amount (₹{approve_amt:.2f}) cannot be more than the requested amount (₹{requested_amt:.2f}).",
                400,
                "APPROVED_EXCEEDS_REQUESTED",
                details={
                    "requested_amount": float(requested_amt),
                    "approved_amount": float(approve_amt),
                },
            )

        gross = quantize_money(to_decimal(sf.total_fee) or ZERO)
        old_conc = quantize_money(to_decimal(sf.concession) or ZERO)
        paid = quantize_money(to_decimal(sf.paid_amount) or ZERO)

        remaining_due = max(ZERO, quantize_money((gross - old_conc) - paid))
        if approve_amt > remaining_due:
            raise FeeTransactionError(
                f"Cannot approve ₹{approve_amt:.2f} concession: only ₹{remaining_due:.2f} remaining due on this installment after collections.",
                409,
                "CONCESSION_EXCEEDS_REMAINING_DUE",
                details={
                    "student_fee_id": sf.id,
                    "remaining_due": float(remaining_due),
                    "requested_amount": float(approve_amt),
                },
            )

        old_fee_values = _set_fee_concession_locked(sf, old_conc + approve_amt)

        now = get_now()
        cr.status = "Approved"
        cr.approved_amount = approve_amt
        cr.approved_by = actor.user_id
        cr.approved_by_name = actor.username
        cr.approved_at = now
        if remarks is not None and str(remarks).strip():
            cr.remarks = str(remarks).strip()[:500]

        _record_audit_log_if_needed(
            table_name="studentfees",
            record_id=sf.id,
            action="UPDATE",
            old_data=old_fee_values,
            new_data={
                "concession": float(sf.concession),
                "due_amount": float(sf.due_amount),
                "status": sf.status,
            },
            user_id=actor.user_id,
        )
        _record_audit_log_if_needed(
            table_name="concession_requests",
            record_id=cr.id,
            action="UPDATE",
            old_data={"status": "Pending"},
            new_data={
                "status": cr.status,
                "approved_amount": float(cr.approved_amount),
                "approved_by": cr.approved_by,
            },
            user_id=actor.user_id,
        )

        return {
            "message": f"Concession of ₹{approve_amt:.2f} approved and applied successfully.",
            "request": _concession_request_to_dict(cr, student=student, sf=sf),
        }

    return run_in_locked_transaction(_tx)


def reject_concession_request_locked(
    *,
    current_user: Any,
    request_id: int,
    rejection_reason: str,
) -> dict[str, Any]:
    _require_admin_or_director(current_user, "reject concession requests")
    clean_reason = str(rejection_reason or "").strip()
    if not clean_reason:
        raise FeeTransactionError("Rejection reason is required.", 400, "REJECTION_REASON_REQUIRED")
    actor_id, actor_snapshot = _snapshot_actor(current_user)

    def _tx() -> dict[str, Any]:
        actor = _load_actor_for_tx(actor_id, actor_snapshot)
        cr_peek = db.session.get(ConcessionRequest, int(request_id))
        if not cr_peek:
            raise FeeTransactionError("Concession request not found.", 404, "CONCESSION_REQUEST_NOT_FOUND")
        # Checked first, on the request's own branch: a user of another school gets a
        # plain refusal whatever school / branch headers were sent.
        _require_request_branch_access(actor, cr_peek)

        student = (
            db.session.query(Student)
            .with_for_update()
            .filter_by(student_id=cr_peek.student_id)
            .first()
        )
        if not student:
            raise FeeTransactionError("Student not found.", 404, "STUDENT_NOT_FOUND")
        _authorize_student_branch(actor, student)

        cr = (
            db.session.query(ConcessionRequest)
            .options(selectinload(ConcessionRequest.student_fee).selectinload(StudentFee.fee_type))
            .populate_existing()
            .with_for_update()
            .filter_by(id=int(request_id))
            .first()
        )
        if cr.status != "Pending":
            raise FeeTransactionError(
                f"Concession request is already {cr.status}.",
                409,
                "CONCESSION_REQUEST_ALREADY_FINALIZED",
            )

        cr.status = "Rejected"
        cr.rejection_reason = clean_reason[:500]
        cr.approved_by = actor.user_id
        cr.approved_by_name = actor.username
        cr.approved_at = get_now()

        _record_audit_log_if_needed(
            table_name="concession_requests",
            record_id=cr.id,
            action="UPDATE",
            old_data={"status": "Pending"},
            new_data={
                "status": "Rejected",
                "rejection_reason": cr.rejection_reason,
                "approved_by": cr.approved_by,
            },
            user_id=actor.user_id,
        )

        return {
            "message": "Concession request rejected.",
            "request": _concession_request_to_dict(cr, student=student, sf=cr.student_fee),
        }

    return run_in_locked_transaction(_tx)


def cancel_concession_request_locked(
    *,
    current_user: Any,
    request_id: int,
    cancel_reason: str,
) -> dict[str, Any]:
    """
    Cancel (revoke) an Approved concession request: the approved amount is taken
    back off the fee (concession down, due up, status recomputed), and the request
    becomes "Cancelled". Lock order is the same as approval:
    StudentAcademicRecord -> Student -> StudentFee -> ConcessionRequest.
    """
    _require_admin_or_director(current_user, "cancel concessions")
    clean_reason = str(cancel_reason or "").strip()
    if not clean_reason:
        raise FeeTransactionError("Cancel reason is required.", 400, "CANCEL_REASON_REQUIRED")
    actor_id, actor_snapshot = _snapshot_actor(current_user)

    def _tx() -> dict[str, Any]:
        actor = _load_actor_for_tx(actor_id, actor_snapshot)
        cr_peek = db.session.get(ConcessionRequest, int(request_id))
        if not cr_peek:
            raise FeeTransactionError("Concession request not found.", 404, "CONCESSION_REQUEST_NOT_FOUND")
        # Checked first, on the request's own branch: a user of another school gets a
        # plain refusal whatever school / branch headers were sent.
        _require_request_branch_access(actor, cr_peek)

        if cr_peek.academic_year:
            try:
                ensure_student_editable_locked(cr_peek.student_id, cr_peek.academic_year)
            except StudentRecordLockedError as exc:
                raise FeeTransactionError(str(exc), 403, "STUDENT_RECORD_LOCKED") from exc
            except ValueError as exc:
                raise FeeTransactionError(str(exc), 400, "ACADEMIC_RECORD_NOT_FOUND") from exc

        student = (
            db.session.query(Student)
            .with_for_update()
            .filter_by(student_id=cr_peek.student_id)
            .first()
        )
        if not student:
            raise FeeTransactionError("Student not found.", 404, "STUDENT_NOT_FOUND")
        _authorize_student_branch(actor, student)

        sf = (
            db.session.query(StudentFee)
            .options(selectinload(StudentFee.fee_type))
            .populate_existing()
            .with_for_update()
            .filter_by(id=cr_peek.student_fee_id)
            .first()
        )
        if not sf:
            raise FeeTransactionError("Target fee installment not found.", 404, "STUDENT_FEE_NOT_FOUND")

        cr = (
            db.session.query(ConcessionRequest)
            .populate_existing()
            .with_for_update()
            .filter_by(id=int(request_id))
            .first()
        )
        if cr.status == "Cancelled":
            raise FeeTransactionError(
                "Concession request is already Cancelled.",
                409,
                "CONCESSION_REQUEST_ALREADY_CANCELLED",
            )
        if cr.status != "Approved":
            raise FeeTransactionError(
                f"Only an Approved concession can be cancelled; this request is {cr.status}.",
                409,
                "CONCESSION_REQUEST_NOT_APPROVED",
            )
        if not sf.is_active:
            raise FeeTransactionError(
                "The fee installment of this concession is no longer active.",
                409,
                "STUDENT_FEE_INACTIVE",
            )

        approved_amt = quantize_money(to_decimal(cr.approved_amount) or ZERO)
        old_conc = quantize_money(to_decimal(sf.concession) or ZERO)
        if approved_amt > old_conc:
            raise FeeTransactionError(
                (
                    f"Cannot cancel: the fee now carries only ₹{old_conc:.2f} concession, "
                    f"less than the ₹{approved_amt:.2f} approved by this request."
                ),
                409,
                "CONCESSION_NOT_ON_FEE",
                details={
                    "student_fee_id": sf.id,
                    "current_concession": float(old_conc),
                    "approved_amount": float(approved_amt),
                },
            )

        old_fee_values = _set_fee_concession_locked(sf, old_conc - approved_amt)

        cr.status = "Cancelled"
        cr.cancelled_by = actor.user_id
        cr.cancelled_by_name = actor.username
        cr.cancelled_at = get_now()
        cr.cancel_reason = clean_reason[:500]

        _record_audit_log_if_needed(
            table_name="studentfees",
            record_id=sf.id,
            action="UPDATE",
            old_data=old_fee_values,
            new_data={
                "concession": float(sf.concession),
                "due_amount": float(sf.due_amount),
                "status": sf.status,
            },
            user_id=actor.user_id,
        )
        _record_audit_log_if_needed(
            table_name="concession_requests",
            record_id=cr.id,
            action="UPDATE",
            old_data={"status": "Approved"},
            new_data={
                "status": cr.status,
                "cancelled_amount": float(approved_amt),
                "cancelled_by": cr.cancelled_by,
                "cancel_reason": cr.cancel_reason,
            },
            user_id=actor.user_id,
        )

        return {
            "message": f"Concession of ₹{approved_amt:.2f} cancelled and the fee balance restored.",
            "request": _concession_request_to_dict(cr, student=student, sf=sf),
        }

    return run_in_locked_transaction(_tx)
