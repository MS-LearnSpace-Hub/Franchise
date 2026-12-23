# pyrefly: ignore [missing-import]
"""Cash remittance (branch cash deposit) routes.

The cash-in-hand figure follows the financial year (1 April - 31 March):

    cash in hand = opening balance brought forward
                 + cash collected in the year
                 - cash receipts cancelled in the year
                 - Pending/Approved remittances of the year

It is allowed to go negative (a receipt cancelled after its cash was already
remitted); a new deposit may never exceed it.
"""
import json
import os
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation

from flask import Blueprint, current_app, g, jsonify, request, send_file
from sqlalchemy import and_, func, or_
from sqlalchemy.orm import selectinload
from werkzeug.utils import secure_filename

from extensions import db, get_now, to_local_time
from helpers import (
    get_user_allowed_branches,
    has_global_branch_access,
    has_permission,
    resolve_branch_for_access,
    skip_scoping,
    token_required,
    user_can_access_branch,
)
from models import (
    Branch,
    FeePayment,
    FeePaymentReversal,
    OrgMaster,
    RemittanceDenominations,
    RemittanceMaster,
    RemittanceReceipts,
    User,
)
from services.sequence_service import SequenceService

bp = Blueprint('remittance_routes', __name__)

UPLOAD_FOLDER = os.path.join('uploads', 'remittances')
if not os.path.exists(UPLOAD_FOLDER):
    os.makedirs(UPLOAD_FOLDER)

ALLOWED_EXTENSIONS = {'pdf', 'png', 'jpg', 'jpeg'}
ALLOWED_MIMETYPES = {'application/pdf', 'image/png', 'image/jpeg', 'image/pjpeg'}
MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024  # 5 MB

ZERO = Decimal("0")
ALL_BRANCH_WORDS = ("All", "AllBranches", "All Branches", "All Locations", "all", "all branches")
COUNTED_REMITTANCE_STATUSES = ("Approved", "Pending")
MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


# ----------------------------------------------------------
# Small helpers
# ----------------------------------------------------------

def _dec(value):
    try:
        return Decimal(str(value if value is not None else 0))
    except (InvalidOperation, ValueError, TypeError):
        return ZERO


def _money(value):
    return float(_dec(value).quantize(Decimal("0.01")))


def local_today():
    """Today's date in the application time zone (same clock as cancellation dates)."""
    return to_local_time(get_now()).date()


def allowed_file(file_obj_or_filename):
    if hasattr(file_obj_or_filename, 'filename'):
        filename = file_obj_or_filename.filename
        mimetype = getattr(file_obj_or_filename, 'mimetype', None)
        if mimetype and mimetype.lower() not in ALLOWED_MIMETYPES:
            return False
    else:
        filename = str(file_obj_or_filename)
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS


def usernames_for(user_ids):
    ids = {int(u) for u in user_ids if u is not None and str(u).isdigit()}
    if not ids:
        return {}
    with skip_scoping():
        rows = db.session.query(User.user_id, User.username).filter(User.user_id.in_(ids)).all()
    return {uid: name for uid, name in rows}


def fy_for(academic_year=None):
    """(fy_start, fy_end, label) of an academic/financial year such as '2026-2027'.

    Without a usable label the financial year that contains today is used.
    """
    start_year = None
    if academic_year and str(academic_year).strip() not in ALL_BRANCH_WORDS + ("AllYears",):
        try:
            start_year = int(str(academic_year).split("-")[0].strip())
        except (ValueError, IndexError, AttributeError):
            start_year = None
    if start_year is None:
        today = local_today()
        start_year = today.year if today.month >= 4 else today.year - 1
        academic_year = f"{start_year}-{start_year + 1}"
    return date(start_year, 4, 1), date(start_year + 1, 3, 31), str(academic_year).strip()


def requested_academic_year():
    return request.args.get("academic_year") or request.headers.get("X-Academic-Year")


def payment_branch_filter(branches):
    """SQL condition: fee payments of these branches (id first; old rows by name inside the school)."""
    from services.fee_transaction_service import branches_scope_filter
    return branches_scope_filter(FeePayment, branches)


def resolve_requested_branches(current_user, branch_val):
    """Branches a money screen should cover for this request.

    Returns (branches, error). `branches` is None when a SuperAdmin asked for
    every branch of every school, otherwise a list of Branch rows. A named
    branch is looked up inside the selected school; "All" means every branch
    the user may see, kept to the selected school when one is selected.
    """
    wants_all = branch_val is None or str(branch_val).strip() == "" or str(branch_val).strip() in ALL_BRANCH_WORDS
    if not wants_all:
        branch = resolve_branch_for_access(branch_val)
        if not branch:
            return None, (jsonify({"error": "Branch not found"}), 404)
        if not user_can_access_branch(current_user, branch):
            return None, (jsonify({"message": "Permission denied for this branch", "error": "Permission denied for this branch"}), 403)
        return [branch], None

    school_id = getattr(g, "school_id", None)
    with skip_scoping():
        if has_global_branch_access(current_user):
            if school_id is None:
                return None, None
            return Branch.query.filter(Branch.school_id == school_id).all(), None
        ids = set(get_user_allowed_branches(current_user).get("ids") or set())
        if not ids:
            return [], None
        q = Branch.query.filter(Branch.id.in_(ids))
        if school_id is not None:
            q = q.filter(Branch.school_id == school_id)
        return q.all(), None


# ----------------------------------------------------------
# Cash ledger (shared with the reconciliation dashboard)
# ----------------------------------------------------------

def _is_cash():
    return func.lower(func.trim(FeePayment.payment_mode)) == "cash"


def _effective_payment_date(p, fy_start, fy_end, academic_year):
    """Ledger date of a cash receipt. Old receipts without a payment date are
    placed by their academic year: on 1 April of the year asked for, or just
    outside it."""
    if p.payment_date:
        return p.payment_date
    p_year = p.academic_year or ""
    if p_year == academic_year:
        return fy_start
    if p_year < academic_year:
        return fy_start - timedelta(days=1)
    return fy_end + timedelta(days=1)


def load_cash_cancellations(branches, fy_start, fy_end, academic_year):
    """Every cancelled cash receipt line of the branches, newest ledger first.

    Two sources: the reversal ledger (fee_payment_reversals, written by the
    current cancel flow) and old cancellations that only set
    fee_payments.status = 'I'. Each item says who cancelled, when and why.
    """
    branch_cond = payment_branch_filter(branches) if branches is not None else None
    events = []

    rev_q = (
        db.session.query(FeePaymentReversal, FeePayment)
        .join(FeePayment, FeePaymentReversal.original_payment_id == FeePayment.id)
        .options(selectinload(FeePayment.student), selectinload(FeePaymentReversal.receipt_transaction))
        .filter(_is_cash())
    )
    if branch_cond is not None:
        rev_q = rev_q.filter(branch_cond)
    for rv, p in rev_q.all():
        header = rv.receipt_transaction
        at_local = to_local_time(rv.reversed_at) if rv.reversed_at else None
        events.append({
            "payment": p,
            "amount": _dec(rv.reversed_amount_paid),
            "at": at_local.replace(tzinfo=None) if at_local else None,
            "date": at_local.date() if at_local else _effective_payment_date(p, fy_start, fy_end, academic_year),
            "reason": rv.reason or p.cancel_reason or (header.cancel_reason if header else None),
            "by_id": rv.reversed_by or (header.cancelled_by if header else None) or rv.created_by,
            "is_legacy": False,
            "reversal_id": rv.id,
        })

    has_reversal = (
        db.session.query(FeePaymentReversal.id)
        .filter(FeePaymentReversal.original_payment_id == FeePayment.id)
        .exists()
    )
    legacy_q = (
        FeePayment.query.options(selectinload(FeePayment.student))
        .filter(_is_cash(), FeePayment.status == "I", ~has_reversal)
    )
    if branch_cond is not None:
        legacy_q = legacy_q.filter(branch_cond)
    for p in legacy_q.all():
        at_local = to_local_time(p.updated_at) if p.updated_at else None
        events.append({
            "payment": p,
            "amount": _dec(p.amount_paid),
            "at": at_local.replace(tzinfo=None) if at_local else None,
            "date": at_local.date() if at_local else _effective_payment_date(p, fy_start, fy_end, academic_year),
            "reason": p.cancel_reason,
            "by_id": p.updated_by,
            "is_legacy": True,
            "reversal_id": None,
        })
    return events


def build_cash_ledger(branches, academic_year=None):
    """Cash movements of the branches for one financial year.

    `branches` is a list of Branch rows, or None for every branch (SuperAdmin).
    Every cash receipt counts as cash collected on its payment date, including
    receipts cancelled later; each cancellation then takes the cash out again
    on the day it was cancelled. Remittances count while Pending or Approved.
    """
    fy_start, fy_end, academic_year = fy_for(academic_year)
    branch_ids = [b.id for b in branches] if branches is not None else None

    if branches is not None and not branches:
        return {
            "fy_start": fy_start, "fy_end": fy_end, "academic_year": academic_year,
            "opening_debit": ZERO, "opening_remitted": ZERO, "opening_cancelled": ZERO,
            "opening_balance": ZERO, "fy_payments": [], "fy_remittances": [],
            "cancellations": [], "fy_cancellations": [],
            "fy_collected": ZERO, "fy_cancelled": ZERO, "fy_remitted": ZERO, "cash_in_hand": ZERO,
        }

    pay_filters = [_is_cash()]
    if branches is not None:
        pay_filters.append(payment_branch_filter(branches))

    opening_debit = _dec(
        db.session.query(func.coalesce(func.sum(FeePayment.amount_paid), 0)).filter(
            *pay_filters,
            or_(
                FeePayment.payment_date < fy_start,
                and_(FeePayment.payment_date.is_(None), FeePayment.academic_year < academic_year),
            ),
        ).scalar()
    )

    fy_payments = (
        FeePayment.query.options(selectinload(FeePayment.student))
        .filter(
            *pay_filters,
            or_(
                and_(FeePayment.payment_date >= fy_start, FeePayment.payment_date <= fy_end),
                and_(FeePayment.payment_date.is_(None), FeePayment.academic_year == academic_year),
            ),
        )
        .all()
    )

    rem_filters = [
        RemittanceMaster.is_active == True,  # noqa: E712
        RemittanceMaster.status.in_(COUNTED_REMITTANCE_STATUSES),
    ]
    if branch_ids is not None:
        rem_filters.append(RemittanceMaster.branch_id.in_(branch_ids))

    opening_remitted = _dec(
        db.session.query(func.coalesce(func.sum(RemittanceMaster.deposit_amount), 0)).filter(
            *rem_filters, RemittanceMaster.business_date < fy_start
        ).scalar()
    )
    fy_remittances = (
        RemittanceMaster.query.options(
            selectinload(RemittanceMaster.receipts).selectinload(RemittanceReceipts.fee_receipt)
        )
        .filter(*rem_filters, RemittanceMaster.business_date >= fy_start, RemittanceMaster.business_date <= fy_end)
        .all()
    )

    cancellations = load_cash_cancellations(branches, fy_start, fy_end, academic_year)
    opening_cancelled = sum((c["amount"] for c in cancellations if c["date"] < fy_start), ZERO)
    fy_cancellations = [c for c in cancellations if fy_start <= c["date"] <= fy_end]

    opening_balance = opening_debit - opening_cancelled - opening_remitted
    fy_collected = sum((_dec(p.amount_paid) for p in fy_payments), ZERO)
    fy_cancelled = sum((c["amount"] for c in fy_cancellations), ZERO)
    fy_remitted = sum((_dec(r.deposit_amount) for r in fy_remittances), ZERO)

    return {
        "fy_start": fy_start,
        "fy_end": fy_end,
        "academic_year": academic_year,
        "opening_debit": opening_debit,
        "opening_remitted": opening_remitted,
        "opening_cancelled": opening_cancelled,
        "opening_balance": opening_balance,
        "fy_payments": fy_payments,
        "fy_remittances": fy_remittances,
        "cancellations": cancellations,
        "fy_cancellations": fy_cancellations,
        "fy_collected": fy_collected,
        "fy_cancelled": fy_cancelled,
        "fy_remitted": fy_remitted,
        "cash_in_hand": opening_balance + fy_collected - fy_cancelled - fy_remitted,
    }


def unremitted_cash_receipts(branch, fy_end, academic_year):
    """Active cash receipt lines of the branch not yet fully covered by a
    Pending/Approved remittance, oldest first (the order deposits are matched in)."""
    remitted = (
        db.session.query(
            RemittanceReceipts.fee_receipt_id.label("pid"),
            func.sum(RemittanceReceipts.receipt_amount).label("remitted"),
        )
        .join(RemittanceMaster, RemittanceReceipts.remittance_id == RemittanceMaster.id)
        .filter(
            RemittanceMaster.is_active == True,  # noqa: E712
            RemittanceMaster.status.in_(COUNTED_REMITTANCE_STATUSES),
        )
        .group_by(RemittanceReceipts.fee_receipt_id)
        .subquery()
    )
    rows = (
        db.session.query(FeePayment, func.coalesce(remitted.c.remitted, 0))
        .outerjoin(remitted, remitted.c.pid == FeePayment.id)
        .options(selectinload(FeePayment.student))
        .filter(
            _is_cash(),
            FeePayment.status == "A",
            payment_branch_filter([branch]),
            or_(
                FeePayment.payment_date <= fy_end,
                and_(FeePayment.payment_date.is_(None), FeePayment.academic_year <= academic_year),
            ),
            func.coalesce(FeePayment.amount_paid, 0) > func.coalesce(remitted.c.remitted, 0),
        )
        .all()
    )
    rows.sort(key=lambda row: (str(row[0].payment_date or ""), row[0].id))

    out = []
    for p, remitted_amt in rows:
        left = _dec(p.amount_paid) - _dec(remitted_amt)
        if left <= ZERO:
            continue
        student_name = "Unknown"
        if p.student:
            student_name = f"{p.student.first_name or ''} {p.student.last_name or ''}".strip()
        out.append({
            "payment_id": p.id,
            "receipt_no": p.receipt_no,
            "student_name": student_name or str(p.student_id),
            "class_name": p.class_name,
            "payment_mode": p.payment_mode,
            "payment_date": p.payment_date.strftime("%Y-%m-%d") if p.payment_date else "",
            "amount": _money(left),
        })
    return out


def calculate_branch_cash_position(branch, academic_year=None):
    """Cash collected, remitted and in hand for one branch in a financial year."""
    ledger = build_cash_ledger([branch], academic_year)
    fy_start, fy_end = ledger["fy_start"], ledger["fy_end"]
    today = local_today()
    in_fy = fy_start <= today <= fy_end

    today_collection = sum(
        (_dec(p.amount_paid) for p in ledger["fy_payments"] if p.payment_date == today), ZERO
    )
    today_cancelled = (
        sum((c["amount"] for c in ledger["fy_cancellations"] if c["date"] == today), ZERO) if in_fy else ZERO
    )
    today_remitted = sum(
        (_dec(r.deposit_amount) for r in ledger["fy_remittances"] if r.business_date == today), ZERO
    )
    cash_in_hand = ledger["cash_in_hand"]
    net_collected = ledger["fy_collected"] - ledger["fy_cancelled"]

    return {
        "cash_in_hand": _money(cash_in_hand),
        # balance at the start of today
        "opening_balance": _money(cash_in_hand - today_collection + today_cancelled + today_remitted),
        "fy_opening_balance": _money(ledger["opening_balance"]),
        "today_collection": _money(today_collection),
        "today_cancelled": _money(today_cancelled),
        "today_remitted": _money(today_remitted),
        # opening balance + cash collected - cash cancelled (before remittances)
        "total_cash_collected": _money(ledger["opening_balance"] + net_collected),
        "total_cash_cancelled": _money(ledger["fy_cancelled"]),
        "total_remitted": _money(ledger["fy_remitted"]),
        "fy_cash_collected": _money(ledger["fy_collected"]),
        "fy_cash_cancelled": _money(ledger["fy_cancelled"]),
        "fy_net_cash_collected": _money(net_collected),
        "fy_remitted": _money(ledger["fy_remitted"]),
        "academic_year": ledger["academic_year"],
        "fy_start": fy_start.isoformat(),
        "fy_end": fy_end.isoformat(),
        "unremitted_receipts": unremitted_cash_receipts(branch, fy_end, ledger["academic_year"]),
    }


# ----------------------------------------------------------
# Serialisation
# ----------------------------------------------------------

def _remittance_to_dict(r, branch_name, users, reversals_by_pid):
    receipts = []
    cancelled_linked = ZERO
    for rc in r.receipts:
        fp = rc.fee_payment
        st = (fp.status if fp else "A") or "A"
        rv = reversals_by_pid.get(rc.fee_receipt_id)
        if st == "I":
            cancelled_linked += _dec(rc.receipt_amount)
        cancelled_at = None
        if rv and rv.reversed_at:
            cancelled_at = to_local_time(rv.reversed_at).strftime('%Y-%m-%d %H:%M')
        elif st == "I" and fp is not None and fp.updated_at:
            cancelled_at = to_local_time(fp.updated_at).strftime('%Y-%m-%d %H:%M')
        receipts.append({
            "fee_receipt_id": rc.fee_receipt_id,
            "receipt_no": fp.receipt_no if fp else str(rc.fee_receipt_id),
            "amount": _money(rc.receipt_amount),
            "status": st,
            "cancel_reason": (rv.reason if rv else (fp.cancel_reason if fp else None)),
            "cancelled_at": cancelled_at,
        })
    return {
        "id": r.id,
        "remittance_no": r.remittance_no,
        "business_date": r.business_date.isoformat() if r.business_date else "",
        "academic_year": r.academic_year,
        "cash_in_hand": _money(r.cash_in_hand),
        "deposit_amount": _money(r.deposit_amount),
        "remaining_cash": _money(r.remaining_cash),
        "status": r.status,
        "branch_id": r.branch_id,
        "branch_name": branch_name,
        "school_id": r.school_id,
        "attachment_path": r.attachment_path,
        "deposit_type": r.deposit_type or "Corporate Office",
        "bank_name": r.bank_name,
        "account_number": r.account_number,
        "reference_no": r.reference_no,
        "remarks": r.remarks,
        "created_by": r.created_by,
        "created_by_name": users.get(r.created_by, "") if r.created_by else "",
        "approved_by": r.approved_by,
        "approved_by_name": users.get(r.approved_by, "") if r.approved_by else "",
        "approved_at": r.approved_at.isoformat() if r.approved_at else None,
        "created_at": r.created_at.isoformat() if r.created_at else None,
        "denominations": [{
            "denomination": d.denomination,
            "quantity": d.quantity,
            "amount": _money(d.amount) if d.amount is not None else float(d.denomination * d.quantity),
        } for d in r.denominations],
        "receipts": receipts,
        "cancelled_linked_amount": _money(cancelled_linked),
        "has_cancelled_receipts": cancelled_linked > ZERO,
    }


def _reversals_for(remittances):
    linked = [rc.fee_receipt_id for r in remittances for rc in r.receipts if rc.fee_receipt_id]
    if not linked:
        return {}
    with skip_scoping():
        rows = FeePaymentReversal.query.filter(FeePaymentReversal.original_payment_id.in_(linked)).all()
    return {rv.original_payment_id: rv for rv in rows}


# ----------------------------------------------------------
# Routes
# ----------------------------------------------------------

@bp.route("/api/fees/remittance", methods=["GET"])
@token_required
def get_remittances(current_user):
    if not has_permission(current_user, "fees.fee.remittance-approvals", "read") and \
       not has_permission(current_user, "fees.fee.remittance-deposit", "read"):
        return jsonify({"message": "Permission denied"}), 403

    try:
        branch_id = request.args.get('branch_id')
        status = request.args.get('status')
        start_date = request.args.get('start_date')
        end_date = request.args.get('end_date')

        allowed = get_user_allowed_branches(current_user)

        q = (
            db.session.query(RemittanceMaster, Branch.branch_name)
            .join(Branch, RemittanceMaster.branch_id == Branch.id)
            .options(
                selectinload(RemittanceMaster.denominations),
                selectinload(RemittanceMaster.receipts).selectinload(RemittanceReceipts.fee_receipt),
            )
            .filter(RemittanceMaster.is_active == True)  # noqa: E712
        )
        if not allowed['is_unlimited']:
            q = q.filter(RemittanceMaster.branch_id.in_(allowed['ids'] or [-1]))

        if branch_id and branch_id not in ALL_BRANCH_WORDS:
            branch = resolve_branch_for_access(branch_id)
            q = q.filter(RemittanceMaster.branch_id == (branch.id if branch else -1))
        if status and status != 'All':
            q = q.filter(RemittanceMaster.status == status)
        for raw, is_start in ((start_date, True), (end_date, False)):
            if not raw:
                continue
            try:
                parsed = datetime.strptime(raw, '%Y-%m-%d').date()
            except ValueError:
                continue
            q = q.filter(RemittanceMaster.business_date >= parsed if is_start else RemittanceMaster.business_date <= parsed)

        rows = q.order_by(RemittanceMaster.created_at.desc(), RemittanceMaster.id.desc()).all()
        remittances = [row[0] for row in rows]
        users = usernames_for([r.created_by for r in remittances] + [r.approved_by for r in remittances])
        reversals_by_pid = _reversals_for(remittances)

        return jsonify([
            _remittance_to_dict(rem, branch_name, users, reversals_by_pid) for rem, branch_name in rows
        ]), 200
    except Exception:
        current_app.logger.exception("Error listing remittances")
        return jsonify({"error": "Could not retrieve remittances. Contact the administrator."}), 500


@bp.route("/api/fees/remittance/cash-position", methods=["GET"])
@token_required
def get_cash_position(current_user):
    if not has_permission(current_user, "fees.fee.remittance-deposit", "read") and \
       not has_permission(current_user, "fees.fee.remittance-approvals", "read") and \
       not has_permission(current_user, "fees.fee.reconciliation-dashboard", "read"):
        return jsonify({"message": "Permission denied"}), 403

    branch_val = request.args.get('branch_id') or request.args.get('branch')
    if not branch_val or branch_val in ALL_BRANCH_WORDS:
        return jsonify({"error": "branch_id is required"}), 400

    branch = resolve_branch_for_access(branch_val)
    if not branch:
        return jsonify({"error": "Branch not found"}), 404
    if not user_can_access_branch(current_user, branch):
        return jsonify({"message": "Permission denied for this branch"}), 403

    try:
        with skip_scoping():
            position = calculate_branch_cash_position(branch, requested_academic_year())
        position["branch_id"] = branch.id
        position["branch_name"] = branch.branch_name
        return jsonify(position), 200
    except Exception:
        current_app.logger.exception("Error getting cash position")
        return jsonify({"error": "Could not retrieve cash position. Contact the administrator."}), 500


@bp.route("/api/fees/remittance", methods=["POST"])
@token_required
def create_remittance(current_user):
    if not has_permission(current_user, "fees.fee.remittance-deposit", "write"):
        return jsonify({"message": "Permission denied"}), 403

    is_multipart = bool(request.content_type and request.content_type.startswith('multipart/form-data'))
    data = request.form if (is_multipart or request.form) else (request.get_json(silent=True) or {})

    branch_val = data.get('branch_id')
    if not branch_val:
        return jsonify({"error": "branch_id is required"}), 400
    branch = resolve_branch_for_access(branch_val) if str(branch_val).strip().isdigit() else None
    if not branch:
        return jsonify({"error": "Invalid branch_id"}), 400
    if not user_can_access_branch(current_user, branch):
        return jsonify({"message": "Permission denied for this branch"}), 403
    branch_id = branch.id

    business_date_str = data.get('business_date')
    if not business_date_str:
        return jsonify({"error": "business_date is required"}), 400
    try:
        business_date = datetime.strptime(str(business_date_str), '%Y-%m-%d').date()
    except ValueError:
        return jsonify({"error": "Invalid business_date format. Use YYYY-MM-DD"}), 400

    try:
        deposit_amount = Decimal(str(data.get('deposit_amount', 0)))
    except (ValueError, TypeError, InvalidOperation):
        return jsonify({"error": "Invalid deposit_amount"}), 400
    if not deposit_amount.is_finite() or deposit_amount <= ZERO:
        return jsonify({"error": "deposit_amount must be greater than zero"}), 400
    deposit_amount = deposit_amount.quantize(Decimal("0.01"))

    # Denominations: when given, their total must equal the deposit
    raw_denoms = data.get('denominations') or '[]'
    if isinstance(raw_denoms, str):
        try:
            denoms = json.loads(raw_denoms)
        except json.JSONDecodeError:
            return jsonify({"error": "Invalid JSON format in denominations"}), 400
    else:
        denoms = raw_denoms
    if not isinstance(denoms, list):
        return jsonify({"error": "Denominations must be a list"}), 400

    clean_denoms = []
    if denoms:
        denom_total = ZERO
        for d in denoms:
            if not isinstance(d, dict):
                return jsonify({"error": "Each denomination entry must be an object"}), 400
            try:
                val = Decimal(str(d.get('denomination', 0)))
                qty = int(d.get('quantity') or 0)
            except (ValueError, TypeError, InvalidOperation):
                return jsonify({"error": "Invalid denomination or quantity value"}), 400
            if val <= 0 or qty < 0 or val != val.to_integral_value():
                return jsonify({"error": "Denomination must be a positive whole number and quantity must not be negative"}), 400
            denom_total += val * qty
            if qty > 0:
                clean_denoms.append((int(val), qty))
        if abs(denom_total - deposit_amount) > Decimal('0.01'):
            return jsonify({
                "error": f"Denomination mismatch: Sum of denominations (₹{denom_total:,.2f}) does not equal Deposit Amount (₹{deposit_amount:,.2f})."
            }), 400

    # Academic year: header first, else the active year
    academic_year = request.headers.get("X-Academic-Year") or data.get("academic_year")
    ay_id = SequenceService.resolve_academic_year_id(academic_year) if academic_year else None
    ay_code = academic_year if ay_id and isinstance(academic_year, str) else None
    if not ay_id:
        active_ay = OrgMaster.query.filter_by(master_type='ACADEMIC_YEAR', is_active=True).order_by(OrgMaster.code.desc()).first()
        if active_ay:
            ay_id = active_ay.id
            ay_code = active_ay.code
    if not ay_id:
        return jsonify({"error": "Active academic year not found"}), 400

    # Attachment checks (the file is written only once everything else is accepted)
    pending_file = None
    attachment_path = None
    if 'attachment' in request.files:
        file = request.files['attachment']
        if file and file.filename:
            if not allowed_file(file):
                return jsonify({"error": "Invalid attachment format or content type. Only PDF, PNG, and JPEG are allowed."}), 400
            file.seek(0, os.SEEK_END)
            file_size = file.tell()
            file.seek(0)
            if file_size > MAX_ATTACHMENT_SIZE:
                return jsonify({"error": "Attachment size exceeds maximum allowed limit of 5 MB."}), 400
            filename = secure_filename(f"{uuid.uuid4().hex}_{file.filename}")
            attachment_path = os.path.join(UPLOAD_FOLDER, filename)
            pending_file = file

    deposit_type = data.get('deposit_type') or 'Corporate Office'
    bank_name = data.get('bank_name') or None
    account_number = data.get('account_number') or None
    reference_no = data.get('reference_no') or None
    remarks = data.get('remarks') or None

    file_saved = False
    try:
        with skip_scoping():
            # One deposit at a time per branch: the cash position is read under this lock
            db.session.query(Branch).with_for_update().filter_by(id=branch_id).first()

            position = calculate_branch_cash_position(branch, ay_code)
            system_cash = _dec(position["cash_in_hand"])
            if deposit_amount > system_cash:
                db.session.rollback()
                return jsonify({
                    "error": f"Fraud Prevention Check Failed: Deposit amount (₹{deposit_amount:,.2f}) exceeds currently available system Cash in Hand (₹{system_cash:,.2f}).",
                    "error_code": "DEPOSIT_EXCEEDS_CASH_IN_HAND",
                    "cash_in_hand": _money(system_cash),
                }), 400
            remaining_cash = system_cash - deposit_amount

            remittance_no = SequenceService.generate_remittance_number(branch_id, ay_id, academic_year_code=ay_code)

            rem = RemittanceMaster(
                remittance_no=remittance_no,
                branch_id=branch_id,
                school_id=branch.school_id,
                business_date=business_date,
                academic_year=ay_code,
                cash_in_hand=system_cash,
                deposit_amount=deposit_amount,
                remaining_cash=remaining_cash,
                deposit_type=deposit_type,
                bank_name=bank_name,
                account_number=account_number,
                reference_no=reference_no,
                status='Pending',
                remarks=remarks,
                attachment_path=attachment_path,
                created_by=current_user.user_id,
                updated_by=current_user.user_id,
                is_active=True,
            )
            db.session.add(rem)
            db.session.flush()

            for val, qty in clean_denoms:
                db.session.add(RemittanceDenominations(
                    remittance_id=rem.id,
                    denomination=val,
                    quantity=qty,
                    amount=Decimal(val) * Decimal(qty),
                    created_by=current_user.user_id,
                    updated_by=current_user.user_id,
                ))

            # Match the deposit to the oldest unremitted cash receipts first
            to_allocate = deposit_amount
            for rec in position["unremitted_receipts"]:
                if to_allocate <= ZERO:
                    break
                available = _dec(rec.get("amount"))
                if available <= ZERO or not rec.get("payment_id"):
                    continue
                alloc = min(to_allocate, available)
                db.session.add(RemittanceReceipts(
                    remittance_id=rem.id,
                    fee_receipt_id=int(rec["payment_id"]),
                    receipt_amount=alloc,
                    created_by=current_user.user_id,
                    updated_by=current_user.user_id,
                ))
                to_allocate -= alloc

            if pending_file is not None:
                pending_file.save(attachment_path)
                file_saved = True

            db.session.commit()

            denoms_out = [{
                "denomination": val,
                "quantity": qty,
                "amount": float(val * qty),
            } for val, qty in clean_denoms]

            return jsonify({
                "status": "success",
                "message": f"Remittance deposit ({deposit_type}) submitted successfully and pending Head Office approval.",
                "remittance_id": rem.id,
                "remittance_no": rem.remittance_no,
                "cash_in_hand": _money(system_cash),
                "deposit_amount": _money(deposit_amount),
                "remaining_cash": _money(remaining_cash),
                "remittance_status": "Pending",
                "remittance": {
                    "id": rem.id,
                    "remittance_no": rem.remittance_no,
                    "branch_id": branch_id,
                    "branch_name": branch.branch_name,
                    "business_date": business_date.strftime('%Y-%m-%d'),
                    "academic_year": ay_code,
                    "deposit_type": deposit_type,
                    "bank_name": bank_name or "",
                    "account_number": account_number or "",
                    "reference_no": reference_no or "",
                    "cash_in_hand": _money(system_cash),
                    "deposit_amount": _money(deposit_amount),
                    "remaining_cash": _money(remaining_cash),
                    "status": "Pending",
                    "remarks": remarks or "",
                    "created_by": current_user.username,
                    "created_at": to_local_time(get_now()).strftime('%Y-%m-%d %H:%M:%S'),
                    "denominations": denoms_out,
                },
            }), 201
    except Exception:
        db.session.rollback()
        if file_saved and attachment_path:
            try:
                os.remove(attachment_path)
            except OSError:
                pass
        current_app.logger.exception("Error creating remittance")
        return jsonify({"error": "Could not create the remittance. Contact the administrator."}), 500


@bp.route("/api/fees/remittance/<int:id>/status", methods=["PUT", "PATCH", "POST"])
@token_required
def update_status(current_user, id):
    """Head office review: approve or reject a Pending remittance."""
    from services.fee_transaction_service import FeeTransactionError, run_in_locked_transaction

    if not has_permission(current_user, "fees.fee.remittance-approvals", "write"):
        return jsonify({
            "message": "Permission denied",
            "error": "You do not have permission to approve or reject remittances.",
        }), 403

    data = request.get_json(silent=True) or {}
    new_status = data.get('status')
    if new_status not in ('Approved', 'Rejected'):
        return jsonify({"error": "Invalid status. Must be 'Approved' or 'Rejected'"}), 400
    remarks = (data.get('remarks') or '').strip()
    actor_id = current_user.user_id

    with skip_scoping():
        allowed = get_user_allowed_branches(current_user)
    allowed_ids = None if allowed['is_unlimited'] else set(allowed['ids'] or set())

    def _tx():
        with skip_scoping():
            peek = db.session.get(RemittanceMaster, id)
            if not peek or not peek.is_active or (allowed_ids is not None and peek.branch_id not in allowed_ids):
                raise FeeTransactionError(
                    "Not found or permission denied for this branch", 404, "REMITTANCE_NOT_FOUND"
                )

            # Lock order: branch first, then the remittance (same order as receipt cancellation)
            db.session.query(Branch).with_for_update().filter_by(id=peek.branch_id).first()
            rem = (
                db.session.query(RemittanceMaster)
                .populate_existing()
                .with_for_update()
                .filter_by(id=id)
                .first()
            )
            if not rem or not rem.is_active:
                raise FeeTransactionError(
                    "Not found or permission denied for this branch", 404, "REMITTANCE_NOT_FOUND"
                )

            if rem.status != 'Pending':
                if new_status == rem.status:
                    return {
                        "status": "success",
                        "message": f"Remittance is already {rem.status}",
                        "id": rem.id,
                        "remittance_status": rem.status,
                    }
                raise FeeTransactionError(
                    f"Remittance is already {rem.status} and cannot be changed to {new_status}.",
                    status_code=409,
                    error_code="REMITTANCE_ALREADY_FINALIZED",
                )

            rem.status = new_status
            if remarks:
                rem.remarks = f"{rem.remarks}\nAudit Note: {remarks}" if rem.remarks else remarks
            rem.approved_by = actor_id
            rem.approved_at = get_now()
            rem.updated_by = actor_id

            return {
                "status": "success",
                "message": f"Remittance {rem.remittance_no} marked as {new_status} successfully.",
                "id": rem.id,
                "remittance_status": rem.status,
            }

    try:
        return jsonify(run_in_locked_transaction(_tx)), 200
    except FeeTransactionError as exc:
        return jsonify(exc.to_dict()), exc.status_code
    except Exception:
        db.session.rollback()
        current_app.logger.exception("Error updating remittance status")
        return jsonify({"error": "Could not update remittance status. Contact the administrator."}), 500


@bp.route("/api/fees/remittance/<int:id>/attachment", methods=["GET"])
@token_required
def get_attachment(current_user, id):
    if not has_permission(current_user, "fees.fee.remittance-approvals", "read") and \
       not has_permission(current_user, "fees.fee.remittance-deposit", "read"):
        return jsonify({"message": "Permission denied"}), 403

    allowed = get_user_allowed_branches(current_user)
    q = db.session.query(RemittanceMaster).filter_by(id=id)
    if not allowed['is_unlimited']:
        q = q.filter(RemittanceMaster.branch_id.in_(allowed['ids'] or [-1]))

    rem = q.first()
    if not rem or not rem.attachment_path:
        return jsonify({"error": "Attachment not found or permission denied"}), 404

    # Security check: ensure path is within UPLOAD_FOLDER using commonpath
    abs_path = os.path.abspath(rem.attachment_path)
    abs_upload = os.path.abspath(UPLOAD_FOLDER)
    try:
        inside = os.path.commonpath([abs_path, abs_upload]) == abs_upload
    except ValueError:
        inside = False
    if not inside:
        return jsonify({"error": "Invalid path"}), 403
    if not os.path.exists(abs_path):
        return jsonify({"error": "Attachment file not found on server storage"}), 404

    return send_file(abs_path)
