# pyrefly: ignore [missing-import]
from flask import Blueprint, jsonify, request, current_app, g
from extensions import db, to_local_time
from models import (
    Branch,
    ConcessionRequest,
    FeePayment,
    FeePaymentReversal,
    Student,
    StudentFee,
    User,
)
from helpers import (
    token_required,
    require_academic_year,
    get_user_allowed_branches,
    has_permission,
    resolve_branch_for_access,
    skip_scoping,
)
from services.fee_calculation_service import (
    ZERO,
    aggregate_receipt_with_integrity,
    compute_installment_read_view,
    compute_student_summary_read_view,
    quantize_money,
    to_decimal,
)
from datetime import date, datetime, time
from decimal import Decimal
from sqlalchemy import func, or_, and_, false
from sqlalchemy.orm import selectinload

_ALL_BRANCH_WORDS = (None, "", "All", "AllBranches", "All Branches", "All Locations")


def get_report_allowed_branches(current_user, req_branch):
    """
    Returns (branch_filter_value, allowed_names_set, is_unlimited)
    If branch_filter_value is None, it means the user should see all their allowed branches.
    """
    allowed = get_user_allowed_branches(current_user)
    if allowed['is_unlimited']:
        if req_branch in ("All", "AllBranches", None):
            return "All", None, True
        return req_branch, None, True
    else:
        if req_branch in ("All", "AllBranches", None) or req_branch not in allowed['names']:
            return "AllowedOnly", allowed['names'], False
        return req_branch, allowed['names'], False


def report_branch_scope(current_user):
    """Branches a fee report covers for this request.

    Returns None when there is no branch restriction (SuperAdmin asking for all
    branches), otherwise a list of Branch rows (possibly empty):
    - a user limited to some branches gets the branch picked in X-Branch /
      ?branch= when it is one of theirs, else all of their branches;
    - a SuperAdmin gets the picked branch, or everything.
    Branches are matched by id, so two schools using the same branch name never
    mix; a name is looked up inside the selected school.
    """
    req_branch = request.headers.get("X-Branch") or request.args.get("branch")
    wants_all = req_branch in _ALL_BRANCH_WORDS

    picked = None
    if not wants_all:
        header_branch_id = getattr(g, "branch_id", None)
        if header_branch_id:
            with skip_scoping():
                by_header = db.session.get(Branch, header_branch_id)
            if by_header and req_branch in (by_header.branch_name, by_header.branch_code, str(by_header.id)):
                picked = by_header
        if picked is None:
            picked = resolve_branch_for_access(req_branch)

    allowed = get_user_allowed_branches(current_user)
    if allowed['is_unlimited']:
        if wants_all:
            return None
        return [picked] if picked else []

    ids = set(allowed['ids'] or set())
    if not ids:
        return []
    if picked is not None and picked.id in ids:
        return [picked]
    with skip_scoping():
        return Branch.query.filter(Branch.id.in_(ids)).all()


def branch_scope_condition(model, branch_scope):
    """SQL condition for `model` (needs branch_id + branch columns), or None for no restriction."""
    if branch_scope is None:
        return None
    if not branch_scope:
        return false()
    from services.fee_transaction_service import branches_scope_filter
    return branches_scope_filter(model, branch_scope)


def apply_branch_scope(query, model, branch_scope):
    cond = branch_scope_condition(model, branch_scope)
    return query if cond is None else query.filter(cond)


def _student_in_scope(student, branch_scope):
    if branch_scope is None:
        return True
    if not branch_scope:
        return False
    from services.fee_transaction_service import branch_id_for
    return branch_id_for(student) in {b.id for b in branch_scope}


def _apply_payment_date_filter(query, start_d, end_d):
    """?date_type=payment_date (default) | created_at | either."""
    date_type = request.args.get('date_type', 'payment_date')
    start_dt = datetime.combine(start_d, time.min)
    end_dt = datetime.combine(end_d, time.max)
    by_payment = and_(FeePayment.payment_date >= start_d, FeePayment.payment_date <= end_d)
    by_created = and_(FeePayment.created_at >= start_dt, FeePayment.created_at <= end_dt)
    if date_type == 'created_at':
        return query.filter(by_created)
    if date_type == 'either':
        return query.filter(or_(by_payment, by_created))
    return query.filter(by_payment)


def _apply_status_filter(query):
    """?status=A (default, active receipts) | I (cancelled) | All."""
    status_filter = request.args.get('status', 'A')
    if status_filter != 'All':
        query = query.filter(FeePayment.status == status_filter)
    return query


def _sum_paid(payments):
    return float(quantize_money(sum((to_decimal(p.amount_paid) or ZERO for p in payments), ZERO)))


def _build_installment_views(sf_rows):
    return [
        compute_installment_read_view(
            gross_fee=sf.total_fee,
            concession=sf.concession,
            paid_amount=sf.paid_amount,
            stored_due_amount=sf.due_amount,
            stored_status=sf.status,
        )
        for sf in sf_rows
    ]


def _student_full_name(s):
    return f"{s.first_name or ''} {s.StudentMiddleName or ''} {s.last_name or ''}".strip()


def consolidate_receipts(payments, *, active_payments_by_student=None, student_fees_by_student=None):
    """
    Consolidates multiple payment rows (line items) into single receipt entries.
    Returns a list of receipt dicts suitable for frontend display, preserving
    numeric legacy fields while adding canonical consolidated_* fields.
    """
    receipt_map = {}
    receipt_rows = {}

    for p in payments:
        # Group by branch and receipt_no so receipts of different branches never merge
        key = f"{p.branch_id or p.branch}_{p.receipt_no}"
        receipt_rows.setdefault(key, []).append(p)

        if key not in receipt_map:
            p_created_local = to_local_time(p.created_at) if p.created_at else None
            receipt_map[key] = {
                "receipt_no": p.receipt_no,
                "student_name": (p.student.first_name if p.student else "Unknown") + " " + (p.student.last_name if p.student and p.student.last_name else ""),
                "admission_no": p.student.admission_no if p.student else "",
                "student_id": p.student_id,
                "academic_year": p.academic_year,
                "class": p.class_name,
                "section": p.section,
                "branch": p.branch,
                "branch_id": p.branch_id,
                "status": p.status or "A",
                "gross_amount": 0.0,
                "concession": 0.0,
                "net_payable": 0.0,
                "amount_paid": 0.0,
                "due_amount": 0.0,
                "date": p.payment_date.isoformat() if p.payment_date else "",
                "payment_date": p.payment_date.isoformat() if p.payment_date else "",
                "time": p_created_local.strftime("%I:%M %p") if p_created_local else "",
                "created_at": p_created_local.isoformat() if p_created_local else None,
                "created_date": p_created_local.strftime("%Y-%m-%d") if p_created_local else "",
                "created_time": p_created_local.strftime("%I:%M %p") if p_created_local else "",
                "mode": p.payment_mode,
                "note": p.note,
                "transaction_id": p.TransactionDetails,
                "external_transaction_reference": p.TransactionDetails,
                "receipt_transaction_id": getattr(p, "receipt_transaction_id", None),
                "cheque_no": p.cheque_no,
                "bank_name": p.bank_name,
                "cheque_date": p.cheque_date.isoformat() if p.cheque_date else None,
                "collected_by": p.collected_by_name,
                "fee_types": [],
                "line_items": []
            }

        item = receipt_map[key]
        item["gross_amount"] += float(p.gross_amount or 0)
        item["concession"] += float(p.concession_amount or 0)
        item["net_payable"] += float(p.net_payable or 0)
        item["amount_paid"] += float(p.amount_paid or 0)
        item["amount"] = item["amount_paid"]  # Frontend expects 'amount'
        item["due_amount"] += float(p.due_amount or 0)

        # Avoid duplicate fee type strings
        f_name = f"{p.fee_type or ''} {p.installment_name or ''}".strip()
        if f_name and f_name not in item["fee_types"]:
            item["fee_types"].append(f_name)
        p_line_created_local = to_local_time(p.created_at) if p.created_at else None
        p_gross = quantize_money(to_decimal(p.gross_amount) or ZERO)
        p_conc = quantize_money(to_decimal(p.concession_amount) or ZERO)
        calc_net = quantize_money(p_gross - p_conc)
        p_net = quantize_money(to_decimal(p.net_payable) or ZERO) if p.net_payable is not None else calc_net
        mismatch = p.net_payable is not None and abs(p_net - calc_net) > Decimal("0.01")
        item["line_items"].append({
            "payment_id": getattr(p, "id", None),
            "fee_type": p.fee_type,
            "installment_name": p.installment_name,
            "fee_type_str": f_name,
            "gross_amount": float(p.gross_amount or 0),
            "concession": float(p.concession_amount or 0),
            "net_payable": float(p_net),
            "legacy_snapshot_mismatch": mismatch,
            "amount_paid": float(p.amount_paid or 0),
            "due_amount": float(p.due_amount or 0),
            "date": p.payment_date.isoformat() if p.payment_date else "",
            "payment_date": p.payment_date.isoformat() if p.payment_date else "",
            "created_at": p_line_created_local.isoformat() if p_line_created_local else None,
            "created_date": p_line_created_local.strftime("%Y-%m-%d") if p_line_created_local else "",
            "created_time": p_line_created_local.strftime("%I:%M %p") if p_line_created_local else "",
        })

    final_receipts = []
    # The input 'payments' should be sorted; dicts keep insertion order.
    for key, r in receipt_map.items():
        sid = r.get("student_id")
        s_active = active_payments_by_student.get(sid) if active_payments_by_student is not None else None
        s_fees = student_fees_by_student.get(sid) if student_fees_by_student is not None else None
        integrity = aggregate_receipt_with_integrity(
            receipt_rows[key],
            all_student_active_payments=s_active,
            student_fees=s_fees,
        )
        final_receipts.append({
            **r,
            "fee_type_str": ", ".join(r["fee_types"]),
            "receipt_transaction_id": integrity.get("receipt_transaction_id") or r.get("receipt_transaction_id"),
            "external_transaction_reference": integrity.get("external_transaction_reference") or r.get("transaction_id"),
            "consolidated_gross_amount": integrity["consolidated_gross_amount"],
            "consolidated_concession": integrity["consolidated_concession"],
            "consolidated_net_payable": integrity["consolidated_net_payable"],
            "consolidated_due_amount": integrity["consolidated_due_amount"],
            "has_obligation_snapshot_conflict": integrity["has_obligation_snapshot_conflict"],
            "obligation_conflict_reasons": integrity["obligation_conflict_reasons"],
            "previously_paid": integrity["previously_paid"],
            "cumulative_paid": integrity["cumulative_paid"],
            "is_prior_paid_estimated": integrity["is_prior_paid_estimated"],
            "prior_paid_estimation_method": integrity["prior_paid_estimation_method"],
            "has_ambiguous_installment_match": integrity["has_ambiguous_installment_match"],
            "has_duplicate_installment_lines_in_receipt": integrity[
                "has_duplicate_installment_lines_in_receipt"
            ],
        })

    return final_receipts


bp = Blueprint('report_routes', __name__)


@bp.route("/api/reports/fees/today", methods=["GET"])
@token_required
def report_fee_today(current_user):
    h_year, err, code = require_academic_year()
    if err: return err, code

    branch_scope = report_branch_scope(current_user)
    today = date.today()

    try:
        query = FeePayment.query.options(selectinload(FeePayment.student))
        query = _apply_payment_date_filter(query, today, today)
        query = query.filter(FeePayment.academic_year == h_year)
        query = apply_branch_scope(query, FeePayment, branch_scope)
        query = _apply_status_filter(query)
        if request.args.get('has_concession') == 'true':
            query = query.filter(FeePayment.concession_amount > 0)

        payments = query.order_by(FeePayment.created_at.desc()).all()
        receipts_list = consolidate_receipts(payments)

        return jsonify({
            "date": today.isoformat(),
            "total_collection": _sum_paid(payments),
            "receipts_count": len(receipts_list),
            "receipts": receipts_list
        }), 200
    except Exception as e:
        current_app.logger.exception("today fee report failed")
        return jsonify({"error": str(e)}), 500


@bp.route("/api/reports/fees/daily", methods=["GET"])
@token_required
def report_fee_daily(current_user):
    """Get fee collection for specific date or date range"""
    h_year, err, code = require_academic_year()
    if err: return err, code

    branch_scope = report_branch_scope(current_user)

    date_str = request.args.get('date')
    start_date_str = request.args.get('start_date')
    end_date_str = request.args.get('end_date')

    # Filters
    class_filter = request.args.get('class')
    section_filter = request.args.get('section')

    try:
        if start_date_str and end_date_str:
            target_start = datetime.strptime(start_date_str, '%Y-%m-%d').date()
            target_end = datetime.strptime(end_date_str, '%Y-%m-%d').date()
        elif date_str:
            target_start = datetime.strptime(date_str, '%Y-%m-%d').date()
            target_end = target_start
        else:
            return jsonify({"error": "Date range (start_date, end_date) or specific date required"}), 400

        query = FeePayment.query.options(selectinload(FeePayment.student))
        query = _apply_payment_date_filter(query, target_start, target_end)
        query = query.filter(FeePayment.academic_year == h_year)
        query = apply_branch_scope(query, FeePayment, branch_scope)

        if class_filter and class_filter != 'All':
            query = query.filter(FeePayment.class_name == class_filter)

        if section_filter and section_filter != 'All':
            query = query.filter(FeePayment.section == section_filter)

        fee_type_filter = request.args.get('fee_type')
        if fee_type_filter and fee_type_filter != 'All':
            query = query.filter(FeePayment.fee_type == fee_type_filter)

        query = _apply_status_filter(query)
        if request.args.get('has_concession') == 'true':
            query = query.filter(FeePayment.concession_amount > 0)

        payments = query.order_by(FeePayment.created_at.desc()).all()

        # Consolidate Receipts
        final_receipts = consolidate_receipts(payments)

        # Summaries
        mode_summary = {}
        collected_details = {}  # Key: (name, branch) -> {amount, count}

        for p in payments:
            mode = p.payment_mode or "Unknown"
            mode_summary[mode] = mode_summary.get(mode, 0) + float(p.amount_paid or 0)

        total_amount = 0.0

        # Collected By Summary (Count RECEIPTS, not line items)
        for r in final_receipts:
            total_amount += r["amount_paid"]

            key = (r["collected_by"] or "Unknown", r["branch"] or "Unknown")
            if key not in collected_details:
                collected_details[key] = {"amount": 0.0, "count": 0}

            collected_details[key]["amount"] += r["amount_paid"]
            collected_details[key]["count"] += 1

        collected_list = []
        for (name, branch), data in collected_details.items():
            collected_list.append({
                "user": name,
                "branch": branch,
                "count": data["count"],
                "amount": data["amount"]
            })

        return jsonify({
            "start_date": target_start.isoformat(),
            "end_date": target_end.isoformat(),
            "total_collection": total_amount,
            "receipts_count": len(final_receipts),
            "mode_summary": mode_summary,
            "collected_by_summary": collected_list,
            "receipts": final_receipts
        }), 200
    except ValueError:
        return jsonify({"error": "Invalid date format. Use YYYY-MM-DD"}), 400
    except Exception as e:
        current_app.logger.exception("daily fee report failed")
        return jsonify({"error": str(e)}), 500


@bp.route("/api/reports/fees/consolidated", methods=["GET"])
@token_required
def report_fee_consolidated(current_user):
    """
    Consolidated Fee Report:
    Returns one row per fee line item (NOT grouped by receipt) plus the receipts.
    Supports:
      - Date range filtering (start_date, end_date)
      - Multiple academic years (academic_years=2025-2026,2026-2027 OR academic_years=All)
      - Branch, class, section, fee_type, mode, status filters
    Needs read on "Consolidated Fee Report".
    """
    if not has_permission(current_user, "fees.fee.consolidated-fee-report", "read"):
        return jsonify({"error": "You do not have permission to view the Consolidated report."}), 403
    try:
        branch_scope = report_branch_scope(current_user)

        start_date_str = request.args.get('start_date')
        end_date_str = request.args.get('end_date')

        if not start_date_str or not end_date_str:
            return jsonify({"error": "start_date and end_date are required"}), 400

        target_start = datetime.strptime(start_date_str, '%Y-%m-%d').date()
        target_end = datetime.strptime(end_date_str, '%Y-%m-%d').date()

        # Academic years filter (comma-separated list or "All")
        academic_years_param = request.args.get('academic_years', 'All')
        selected_years = []
        if academic_years_param and academic_years_param != 'All':
            selected_years = [y.strip() for y in academic_years_param.split(',') if y.strip()]

        class_filter = request.args.get('class', 'All')
        section_filter = request.args.get('section', 'All')
        fee_type_filter = request.args.get('fee_type', 'All')
        mode_filter = request.args.get('mode', 'All')

        query = FeePayment.query.options(selectinload(FeePayment.student))
        query = _apply_payment_date_filter(query, target_start, target_end)

        if selected_years:
            query = query.filter(FeePayment.academic_year.in_(selected_years))

        query = apply_branch_scope(query, FeePayment, branch_scope)

        if class_filter and class_filter != 'All':
            query = query.filter(FeePayment.class_name == class_filter)
        if section_filter and section_filter != 'All':
            query = query.filter(FeePayment.section == section_filter)
        if fee_type_filter and fee_type_filter != 'All':
            query = query.filter(FeePayment.fee_type == fee_type_filter)
        if mode_filter and mode_filter != 'All':
            query = query.filter(FeePayment.payment_mode == mode_filter)
        query = _apply_status_filter(query)

        payments = query.order_by(FeePayment.payment_date.desc(), FeePayment.created_at.desc(), FeePayment.receipt_no.desc()).all()

        # Receipts grouped by receipt_no & branch for single-row screen display
        receipts_list = consolidate_receipts(payments)

        # Build line-level rows (one per payment record)
        line_items = []
        for idx, p in enumerate(payments):
            student_name = ""
            if p.student:
                parts = [p.student.first_name, getattr(p.student, 'StudentMiddleName', None), p.student.last_name]
                student_name = " ".join([pt for pt in parts if pt]).strip()

            fee_label = ""
            if p.fee_type and p.installment_name:
                fee_label = f"{p.fee_type} - {p.installment_name}"
            elif p.fee_type:
                fee_label = p.fee_type
            elif p.installment_name:
                fee_label = p.installment_name

            if p.payment_mode == 'Cheque':
                trans_id = f"Chq: {p.cheque_no or '-'} | {p.bank_name or '-'} | {p.cheque_date.isoformat() if p.cheque_date else '-'}"
            else:
                trans_id = p.TransactionDetails or ""

            p_line_created_local = to_local_time(p.created_at) if p.created_at else None
            line_items.append({
                "sno": idx + 1,
                "student_name": student_name,
                "admission_no": p.student.admission_no if p.student else "",
                "student_id": p.student_id,
                "class": p.class_name,
                "section": p.section or "",
                "branch": p.branch,
                "branch_id": p.branch_id,
                "academic_year": p.academic_year,
                "receipt_no": p.receipt_no,
                "fee_type": p.fee_type or "",
                "installment_name": p.installment_name or "",
                "fee_label": fee_label,
                "gross_amount": float(p.gross_amount or 0),
                "concession": float(p.concession_amount or 0),
                "net_payable": float(p.net_payable or 0),
                "amount_paid": float(p.amount_paid or 0),
                "due_amount": float(p.due_amount or 0),
                "mode": p.payment_mode or "",
                "note": p.note or "",
                "transaction_id": trans_id,
                "date": p.payment_date.isoformat() if p.payment_date else "",
                "payment_date": p.payment_date.isoformat() if p.payment_date else "",
                "time": p_line_created_local.strftime("%I:%M %p") if p_line_created_local else "",
                "created_at": p_line_created_local.isoformat() if p_line_created_local else None,
                "created_date": p_line_created_local.strftime("%Y-%m-%d") if p_line_created_local else "",
                "created_time": p_line_created_local.strftime("%I:%M %p") if p_line_created_local else "",
                "collected_by": p.collected_by_name or "",
                "status": p.status or "A"
            })

        total_concession = float(
            quantize_money(sum((to_decimal(p.concession_amount) or ZERO for p in payments), ZERO))
        )
        total_due = float(
            quantize_money(sum((to_decimal(p.due_amount) or ZERO for p in payments), ZERO))
        )

        return jsonify({
            "start_date": target_start.isoformat(),
            "end_date": target_end.isoformat(),
            "total_records": len(receipts_list),
            "total_line_items": len(line_items),
            "total_paid": _sum_paid(payments),
            "total_concession": total_concession,
            "total_due": total_due,
            "receipts": receipts_list,
            "line_items": line_items
        }), 200

    except ValueError:
        return jsonify({"error": "Invalid date format. Use YYYY-MM-DD"}), 400
    except Exception as e:
        current_app.logger.exception("Consolidated fee report failed")
        return jsonify({"error": str(e)}), 500


@bp.route("/api/reports/fees/monthly", methods=["GET"])
@token_required
def report_fee_monthly(current_user):
    """Get fee collection for month"""
    try:
        h_year, err, code = require_academic_year()
        if err: return err, code

        branch_scope = report_branch_scope(current_user)

        month = request.args.get('month')  # 1-12
        year = request.args.get('year')    # 2025

        if not month or not year:
            return jsonify({"error": "Month and Year required"}), 400

        m_int = int(month)
        y_int = int(year)
        by_month = and_(FeePayment.payment_month == m_int, FeePayment.payment_year == y_int)

        date_type = request.args.get('date_type', 'payment_date')
        query = FeePayment.query.options(selectinload(FeePayment.student))
        if date_type in ('created_at', 'either'):
            import calendar
            _, last_day = calendar.monthrange(y_int, m_int)
            by_created = and_(
                FeePayment.created_at >= datetime.combine(date(y_int, m_int, 1), time.min),
                FeePayment.created_at <= datetime.combine(date(y_int, m_int, last_day), time.max),
            )
            query = query.filter(by_created if date_type == 'created_at' else or_(by_month, by_created))
        else:
            query = query.filter(by_month)
        query = query.filter(FeePayment.academic_year == h_year)
        query = apply_branch_scope(query, FeePayment, branch_scope)
        query = _apply_status_filter(query)

        payments = query.all()

        class_totals_dec = {}
        for p in payments:
            cls = p.class_name or "Unknown"
            class_totals_dec[cls] = class_totals_dec.get(cls, ZERO) + (to_decimal(p.amount_paid) or ZERO)
        class_totals = {k: float(quantize_money(v)) for k, v in class_totals_dec.items()}

        receipts_list = consolidate_receipts(payments)

        return jsonify({
            "period": f"{month}-{year}",
            "total_collection": _sum_paid(payments),
            "class_wise": class_totals,
            "receipts_count": len(receipts_list),
            "receipts": receipts_list
        }), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@bp.route("/api/reports/fees/class-wise", methods=["GET"])
@token_required
def report_fee_class_wise(current_user):
    """Get fee stats by class"""
    try:
        h_year, err, code = require_academic_year()
        if err: return err, code

        branch_scope = report_branch_scope(current_user)

        class_name = request.args.get('class')

        if not class_name:
            return jsonify({"error": "Class required"}), 400

        # 1. Total Collected (from FeePayment)
        p_query = FeePayment.query.options(selectinload(FeePayment.student)).filter_by(class_name=class_name, academic_year=h_year)
        p_query = apply_branch_scope(p_query, FeePayment, branch_scope)
        p_query = _apply_status_filter(p_query)

        payments = p_query.all()
        collected = _sum_paid(payments)

        # 2. Total Demand (from StudentFee)
        s_query = Student.query.filter_by(clazz=class_name, academic_year=h_year)
        s_query = apply_branch_scope(s_query, Student, branch_scope)
        student_ids = [s.student_id for s in s_query.all()]

        sf_rows = []
        if student_ids:
            sf_rows = StudentFee.query.filter(
                StudentFee.student_id.in_(student_ids),
                StudentFee.academic_year == h_year,
                StudentFee.is_active == True
            ).all()
        summary = compute_student_summary_read_view(_build_installment_views(sf_rows))
        total_fee = summary["gross_fee"] if sf_rows else 0
        total_due = summary["stored_due_amount"] if sf_rows else 0

        receipts_list = consolidate_receipts(payments)

        return jsonify({
            "class": class_name,
            "total_fee": total_fee,
            "collected": collected,  # From Payments Table (Reality)
            "due": total_due,        # From StudentFee Table (Plan)
            "gross_fee": summary["gross_fee"],
            "concession": summary["concession"],
            "net_payable": summary["net_payable"],
            "stored_paid": summary["paid_amount"],
            "stored_due_amount": summary["stored_due_amount"],
            "calculated_due_amount": summary["calculated_due_amount"],
            "balance_discrepancy": summary["balance_discrepancy"],
            "has_balance_discrepancy": summary["has_balance_discrepancy"],
            "has_any_anomaly": summary["has_any_anomaly"],
            "receipts": receipts_list
        }), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@bp.route("/api/reports/fees/installment-wise", methods=["GET"])
@token_required
def report_fee_installment_wise(current_user):
    try:
        h_year, err, code = require_academic_year()
        if err: return err, code

        branch_scope = report_branch_scope(current_user)

        installment = request.args.get('installment')  # e.g. "June Fee" or title

        if not installment:
            return jsonify({"error": "Installment name required"}), 400

        # 1. Payments for this installment (by installment_name or fee type)
        p_query = FeePayment.query.options(selectinload(FeePayment.student)).filter(
            (FeePayment.installment_name == installment) | (FeePayment.fee_type == installment)
        ).filter(FeePayment.academic_year == h_year)
        p_query = apply_branch_scope(p_query, FeePayment, branch_scope)
        p_query = _apply_status_filter(p_query)

        payments = p_query.all()
        collected = _sum_paid(payments)

        # 2. Demand for this installment (StudentFee where month == installment)
        sf_query = StudentFee.query.join(Student, StudentFee.student_id == Student.student_id).filter(
            StudentFee.month == installment,
            StudentFee.academic_year == h_year,
            StudentFee.is_active == True
        )
        sf_query = apply_branch_scope(sf_query, Student, branch_scope)

        sf_rows = sf_query.all()
        inst_views = _build_installment_views(sf_rows)
        summary = compute_student_summary_read_view(inst_views)
        student_count = len(sf_rows)
        paid_count = sum(1 for sf in sf_rows if sf.status == 'Paid')

        receipts_list = consolidate_receipts(payments)

        return jsonify({
            "installment": installment,
            "total_demand": summary["gross_fee"],
            "collected": collected,
            "due": summary["stored_due_amount"],
            "total_students": student_count,
            "paid_students": paid_count,
            "pending_students": student_count - paid_count,
            "gross_fee": summary["gross_fee"],
            "concession": summary["concession"],
            "net_payable": summary["net_payable"],
            "stored_due_amount": summary["stored_due_amount"],
            "calculated_due_amount": summary["calculated_due_amount"],
            "balance_discrepancy": summary["balance_discrepancy"],
            "has_balance_discrepancy": summary["has_balance_discrepancy"],
            "settled_students": sum(1 for v in inst_views if v.is_settled),
            "cash_paid_students": sum(1 for v in inst_views if v.is_paid_in_cash),
            "concession_settled_students": sum(1 for v in inst_views if v.is_settled and not v.is_paid_in_cash),
            "discrepancy_students": sum(1 for v in inst_views if v.has_balance_discrepancy),
            "receipts": receipts_list
        }), 200

    except Exception as e:
        return jsonify({"error": str(e)}), 500


@bp.route("/api/reports/fees/due-by-cutoff", methods=["GET"])
@token_required
def report_fee_due_by_cutoff(current_user):
    """
    Get students with overdue installments AS OF a cutoff date.
    Only sums installments whose due_date <= cutoff_date and are still unpaid.
    Query params: cutoff_date (YYYY-MM-DD, required), branch (optional)
    """
    try:
        h_year, err, code = require_academic_year()
        if err: return err, code

        cutoff_str = request.args.get("cutoff_date")
        if not cutoff_str:
            return jsonify({"error": "cutoff_date is required"}), 400

        try:
            cutoff_date = datetime.strptime(cutoff_str, "%Y-%m-%d").date()
        except ValueError:
            return jsonify({"error": "Invalid cutoff_date format. Use YYYY-MM-DD"}), 400

        branch_scope = report_branch_scope(current_user)

        # Pull all active installments due on/before cutoff, for this academic year
        query = db.session.query(StudentFee, Student).join(
            Student, StudentFee.student_id == Student.student_id
        ).filter(
            StudentFee.academic_year == h_year,
            Student.academic_year == h_year,
            StudentFee.is_active == True,
            StudentFee.due_date != None,
            StudentFee.due_date <= cutoff_date,
            StudentFee.due_amount > 0
        )
        query = apply_branch_scope(query, Student, branch_scope)

        rows = query.all()

        # Aggregate per student: sum only the qualifying (overdue-as-of-cutoff) installments
        student_map = {}
        for sf, s in rows:
            if s.student_id not in student_map:
                student_map[s.student_id] = {
                    "student_id": s.student_id,
                    "name": f"{s.first_name} {s.StudentMiddleName or ''} {s.last_name}".strip(),
                    "admission_no": s.admission_no,
                    "class": s.clazz,
                    "section": s.section,
                    "father_name": s.Fatherfirstname,
                    "father_mobile": s.FatherPhone,
                    "branch": s.branch,
                    "overdue_amount": 0.0,
                    "overdue_installments": []
                }
            student_map[s.student_id]["overdue_amount"] += float(sf.due_amount or 0)
            title = f"{sf.month} Fee" if sf.month and sf.month != "One-Time" else (sf.fee_type.feetype if sf.fee_type else "Fee")
            student_map[s.student_id]["overdue_installments"].append({
                "title": title,
                "due_date": sf.due_date.isoformat(),
                "due_amount": float(sf.due_amount or 0)
            })

        output = [v for v in student_map.values() if v["overdue_amount"] > 0]
        output.sort(key=lambda x: -x["overdue_amount"])

        return jsonify(output), 200

    except Exception as e:
        current_app.logger.exception("due-by-cutoff report failed")
        return jsonify({"error": str(e)}), 500


def _due_rows(current_user, h_year, extra_filters=()):
    """Students with fee still due. The due is worked out per installment from
    fee - concession - paid, so a wrong stored due_amount cannot hide a student."""
    branch_scope = report_branch_scope(current_user)
    sf_query = StudentFee.query.options(selectinload(StudentFee.student)).join(
        Student, StudentFee.student_id == Student.student_id
    ).filter(
        StudentFee.academic_year == h_year,
        Student.academic_year == h_year,
        StudentFee.is_active == True,
        *extra_filters,
    )
    sf_query = apply_branch_scope(sf_query, Student, branch_scope)

    fees_by_student = {}
    students_by_id = {}
    for sf in sf_query.all():
        fees_by_student.setdefault(sf.student_id, []).append(sf)
        if sf.student_id not in students_by_id and sf.student:
            students_by_id[sf.student_id] = sf.student

    output = []
    for sid, s in students_by_id.items():
        summary = compute_student_summary_read_view(_build_installment_views(fees_by_student.get(sid, [])))
        if summary["calculated_due_amount"] <= 0 and summary["stored_due_amount"] <= 0:
            continue
        output.append({
            "student_id": s.student_id,
            "name": _student_full_name(s),
            "admission_no": s.admission_no,
            "class": s.clazz,
            "section": s.section,
            "branch": s.branch,
            "father_name": s.Fatherfirstname,
            "total_fee": summary["gross_fee"],
            "due_amount": summary["stored_due_amount"],
            "father_mobile": s.FatherPhone,
            **summary,
        })
    return output


@bp.route("/api/reports/fees/due", methods=["GET"])
@token_required
def report_fee_due(current_user):
    """Get students with due amount"""
    try:
        h_year, err, code = require_academic_year()
        if err: return err, code
        return jsonify(_due_rows(current_user, h_year)), 200
    except Exception as e:
        current_app.logger.exception("fee due report failed")
        return jsonify({"error": str(e)}), 500


@bp.route("/api/reports/fees/standard-due", methods=["GET"])
@token_required
def report_standard_fee_due(current_user):
    """Students with due amount, filtered by due-date range, fee type and installment.
    Needs read on "Standard Due Report"."""
    if not has_permission(current_user, "fees.fee.standard-due-report", "read"):
        return jsonify({"error": "You do not have permission to view the Standard Due report."}), 403
    try:
        h_year, err, code = require_academic_year()
        if err: return err, code

        branch_scope = report_branch_scope(current_user)

        start_date_str = request.args.get('start_date')
        end_date_str = request.args.get('end_date')
        fee_type_filter = request.args.get('fee_type', 'All')
        installment_filter = request.args.get('installment', 'All')

        from models import FeeType

        query = db.session.query(StudentFee, Student, FeeType.feetype).join(
            Student, Student.student_id == StudentFee.student_id
        ).outerjoin(FeeType, FeeType.id == StudentFee.fee_type_id).filter(
            StudentFee.academic_year == h_year,
            Student.academic_year == h_year,
            StudentFee.is_active == True,
        )
        query = apply_branch_scope(query, Student, branch_scope)

        # The date range applies when no single installment is picked. Fees without
        # a due date (Annual Fee, Admission Fee ...) are always included.
        if start_date_str and end_date_str and installment_filter == 'All':
            try:
                target_start = datetime.strptime(start_date_str, '%Y-%m-%d').date()
                target_end = datetime.strptime(end_date_str, '%Y-%m-%d').date()
            except ValueError:
                return jsonify({"error": "Invalid date format. Use YYYY-MM-DD"}), 400
            query = query.filter(
                or_(
                    StudentFee.due_date.between(target_start, target_end),
                    StudentFee.due_date.is_(None)
                )
            )

        if fee_type_filter != 'All':
            norm_filter = fee_type_filter.strip().lower()
            if norm_filter in ['tuition fee', 'tution fee']:
                query = query.filter(FeeType.feetype.in_(['Tuition Fee', 'Tution Fee']))
            else:
                query = query.filter(func.lower(func.trim(FeeType.feetype)) == norm_filter)

        if installment_filter != 'All':
            if installment_filter in ['One-Time', 'One-Time / Non-Installment']:
                query = query.filter(or_(StudentFee.month == 'One-Time', StudentFee.month.is_(None)))
            else:
                query = query.filter(func.lower(func.trim(StudentFee.month)) == installment_filter.strip().lower())

        grouped = {}
        for sf, st, ft_name in query.all():
            entry = grouped.setdefault(st.student_id, {"student": st, "items": []})
            entry["items"].append((sf, ft_name))

        output = []
        for sid, entry in grouped.items():
            s = entry["student"]
            due_items = []
            for sf, ft_name in entry["items"]:
                v = compute_installment_read_view(
                    gross_fee=sf.total_fee,
                    concession=sf.concession,
                    paid_amount=sf.paid_amount,
                    stored_due_amount=sf.due_amount,
                    stored_status=sf.status,
                )
                if v.calculated_due_amount > ZERO or v.calc_stored_due > ZERO:
                    due_items.append((sf, ft_name, v))
            if not due_items:
                continue

            summary = compute_student_summary_read_view([v for _, _, v in due_items])
            inst_str = ",".join(sorted({sf.month for sf, _, _ in due_items if sf.month}))
            ft_str = ",".join(sorted({ft_name for _, ft_name, _ in due_items if ft_name}))
            output.append({
                "student_id": s.student_id,
                "name": _student_full_name(s),
                "admission_no": s.admission_no,
                "class": s.clazz,
                "section": s.section,
                "branch": s.branch,
                "father_name": f"{s.Fatherfirstname or ''} {getattr(s, 'FatherMiddleName', None) or ''} {getattr(s, 'FatherLastName', None) or ''}".strip(),
                "father_mobile": s.FatherPhone,
                "total_fee": summary["gross_fee"],
                "due_amount": summary["stored_due_amount"],
                "paid_amount": summary["paid_amount"],
                "gross_fee": summary["gross_fee"],
                "concession": summary["concession"],
                "net_payable": summary["net_payable"],
                "stored_due_amount": summary["stored_due_amount"],
                "calculated_due_amount": summary["calculated_due_amount"],
                "balance_discrepancy": summary["balance_discrepancy"],
                "has_balance_discrepancy": summary["has_balance_discrepancy"],
                "has_any_anomaly": summary["has_any_anomaly"],
                "no_of_due_installments": len(due_items),
                "installments": inst_str,
                "installment": inst_str,
                "fee_type": ft_str or "Unknown",
            })

        return jsonify(output), 200
    except Exception as e:
        current_app.logger.exception("standard fee due report failed")
        return jsonify({"error": str(e)}), 500


@bp.route("/api/reports/fees/late-due", methods=["GET"])
@token_required
def report_fee_late_due(current_user):
    """Get students with late due amount (due date passed or no due date)"""
    try:
        h_year, err, code = require_academic_year()
        if err: return err, code
        rows = _due_rows(
            current_user,
            h_year,
            extra_filters=(or_(StudentFee.due_date == None, StudentFee.due_date < date.today()),),
        )
        return jsonify(rows), 200
    except Exception as e:
        current_app.logger.exception("late due report failed")
        return jsonify({"error": str(e)}), 500


@bp.route("/api/reports/fees/receipt/<string:receipt_no>", methods=["GET"])
@token_required
def get_receipt_data(current_user, receipt_no):
    """Get Receipt Details (Immutable Read-Only)"""
    try:
        h_year, err, code = require_academic_year()
        if err: return err, code

        # Receipts are fetched by receipt_no + branch + academic_year (+ student when given)
        query = FeePayment.query.options(selectinload(FeePayment.student)).filter_by(receipt_no=receipt_no)
        query = query.filter(or_(FeePayment.academic_year == h_year, FeePayment.academic_year.is_(None)))

        branch_scope = report_branch_scope(current_user)
        query = apply_branch_scope(query, FeePayment, branch_scope)

        target_student_id = request.args.get("student_id")
        if target_student_id:
            try:
                query = query.filter(FeePayment.student_id == int(target_student_id))
            except (ValueError, TypeError):
                pass

        payments = query.order_by(FeePayment.id.asc()).all()

        if not payments:
            return jsonify({"error": "Receipt not found"}), 404

        # One receipt = Multiple payment rows
        first = payments[0]
        student = first.student

        sf_query = StudentFee.query.options(selectinload(StudentFee.fee_type)).filter(
            StudentFee.student_id == first.student_id,
            StudentFee.is_active == True,
        )
        if first.academic_year:
            sf_query = sf_query.filter(StudentFee.academic_year == first.academic_year)
        student_fees = sf_query.all()

        all_active_query = FeePayment.query.filter(
            FeePayment.student_id == first.student_id,
            FeePayment.status == 'A',
        )
        if first.academic_year:
            all_active_query = all_active_query.filter(
                or_(
                    FeePayment.academic_year == first.academic_year,
                    FeePayment.academic_year.is_(None),
                )
            )
        all_active_payments = all_active_query.all()

        integrity = aggregate_receipt_with_integrity(
            payments,
            all_student_active_payments=all_active_payments,
            student_fees=student_fees,
        )
        meta_by_pid = {m["payment_id"]: m for m in integrity["items_meta"]}

        items = []
        total_paid = 0
        total_concession = 0
        total_gross = 0
        total_due = 0

        for idx, p in enumerate(payments):
            item_meta = meta_by_pid.get(getattr(p, "id", None), integrity["items_meta"][idx])
            items.append({
                "payment_id": getattr(p, "id", None),
                "title": f"{p.fee_type or ''} {p.installment_name or ''}".strip(),
                "installment": p.installment_name,
                "fee_type": p.fee_type,
                "amount_paid": str(p.amount_paid),
                "concession_amount": str(p.concession_amount),
                "gross_amount": str(p.gross_amount),
                "net_payable": item_meta["net_payable"],
                "due_amount": str(p.due_amount),
                "previous_due": str((float(p.amount_paid or 0)) + (float(p.due_amount or 0)) + (float(p.concession_amount or 0))),
                "legacy_snapshot_mismatch": item_meta["legacy_snapshot_mismatch"],
                "student_id": p.student_id,
                "branch": p.branch
            })
            total_paid += float(p.amount_paid or 0)
            total_concession += float(p.concession_amount or 0)
            total_gross += float(p.gross_amount or 0)
            total_due += float(p.due_amount or 0)

        created_local = to_local_time(first.created_at) if first.created_at else None
        return jsonify({
            "receiptNo": first.receipt_no,
            "status": first.status or "A",
            "cancelReason": first.cancel_reason if first.status == 'I' else None,
            "studentName": _student_full_name(student),
            "fatherName": student.Fatherfirstname,
            "fatherPhone": student.FatherPhone or student.SmsNo or student.phone,
            "admissionNo": student.admission_no,
            "branch": student.branch,
            "className": first.class_name,  # Snapshot class from payment
            "paymentDate": first.payment_date.isoformat() if first.payment_date else "",
            "payment_date": first.payment_date.isoformat() if first.payment_date else "",
            "created_at": created_local.isoformat() if created_local else None,
            "created_date": created_local.strftime("%Y-%m-%d") if created_local else "",
            "created_time": created_local.strftime("%I:%M %p") if created_local else "",
            "paymentMode": first.payment_mode,
            "paymentNote": first.note,
            "transactionId": first.TransactionDetails or "",
            "transaction_id": first.TransactionDetails or "",
            "external_transaction_reference": first.TransactionDetails or "",
            "external_transaction_description": first.transaction_ref or "",
            "receipt_transaction_id": integrity.get("receipt_transaction_id"),
            "chequeNo": first.cheque_no or "",
            "bankName": first.bank_name or "",
            "chequeDate": first.cheque_date.isoformat() if first.cheque_date else None,
            "items": items,
            "amount": total_gross,  # Gross
            "concession": total_concession,
            "payable": total_gross - total_concession,  # Net Payable
            "paid": total_paid,
            "due": total_due,
            "consolidated_gross_amount": integrity["consolidated_gross_amount"],
            "consolidated_concession": integrity["consolidated_concession"],
            "consolidated_net_payable": integrity["consolidated_net_payable"],
            "consolidated_due_amount": integrity["consolidated_due_amount"],
            "has_obligation_snapshot_conflict": integrity["has_obligation_snapshot_conflict"],
            "obligation_conflict_reasons": integrity["obligation_conflict_reasons"],
            "previously_paid": integrity["previously_paid"],
            "cumulative_paid": integrity["cumulative_paid"],
            "is_prior_paid_estimated": integrity["is_prior_paid_estimated"],
            "prior_paid_estimation_method": integrity["prior_paid_estimation_method"],
            "has_ambiguous_installment_match": integrity["has_ambiguous_installment_match"],
            "has_duplicate_installment_lines_in_receipt": integrity[
                "has_duplicate_installment_lines_in_receipt"
            ],
        }), 200

    except Exception as e:
        current_app.logger.exception("receipt read failed")
        return jsonify({"error": str(e)}), 500


@bp.route("/api/reports/fees/deleted-receipts", methods=["GET"])
@token_required
def report_deleted_receipts(current_user):
    h_year, err, code = require_academic_year()
    if err:
        return err, code

    branch_scope = report_branch_scope(current_user)

    try:
        query = FeePayment.query.options(
            selectinload(FeePayment.student)
        ).filter(
            FeePayment.status == 'I',
            FeePayment.academic_year == h_year
        )
        query = apply_branch_scope(query, FeePayment, branch_scope)

        payments = query.order_by(FeePayment.updated_at.desc()).all()

        # The reversal ledger says exactly who cancelled, when and why; older
        # cancellations only have the payment row's last update.
        reversals = {}
        pids = [p.id for p in payments]
        if pids:
            with skip_scoping():
                for rv in FeePaymentReversal.query.filter(FeePaymentReversal.original_payment_id.in_(pids)).all():
                    reversals[rv.original_payment_id] = rv
        user_ids = {p.updated_by for p in payments if p.updated_by} | {rv.reversed_by for rv in reversals.values() if rv.reversed_by}
        users = {}
        if user_ids:
            with skip_scoping():
                users = dict(db.session.query(User.user_id, User.username).filter(User.user_id.in_(user_ids)).all())

        receipt_map = {}
        for p in payments:
            key = f"{p.branch_id or p.branch}_{p.receipt_no}"
            if key not in receipt_map:
                rv = reversals.get(p.id)
                created_local = to_local_time(p.created_at) if p.created_at else None
                deleted_by_id = (rv.reversed_by if rv and rv.reversed_by else p.updated_by)
                deleted_at = (rv.reversed_at if rv and rv.reversed_at else p.updated_at)
                receipt_map[key] = {
                    "receipt_no": p.receipt_no,
                    "student_name": (p.student.first_name if p.student else "Unknown") + " " + (p.student.last_name if p.student and p.student.last_name else ""),
                    "admission_no": p.student.admission_no if p.student else "",
                    "class": p.class_name,
                    "section": p.section,
                    "branch": p.branch,
                    "amount_paid": 0.0,
                    "gross_amount": 0.0,
                    "date": p.payment_date.isoformat() if p.payment_date else "",
                    "payment_date": p.payment_date.isoformat() if p.payment_date else "",
                    "time": created_local.strftime("%I:%M %p") if created_local else "",
                    "created_at": created_local.isoformat() if created_local else None,
                    "created_date": created_local.strftime("%Y-%m-%d") if created_local else "",
                    "created_time": created_local.strftime("%I:%M %p") if created_local else "",
                    "mode": p.payment_mode,
                    "collected_by": p.collected_by_name,
                    "deleted_by": users.get(deleted_by_id, "Unknown"),
                    "deleted_at": to_local_time(deleted_at).strftime("%d-%m-%Y %I:%M %p") if deleted_at else "",
                    "cancel_reason": (rv.reason if rv and rv.reason else p.cancel_reason) or "No reason provided",
                    "fee_types": []
                }
            item = receipt_map[key]
            item["amount_paid"] += float(p.amount_paid or 0)
            item["gross_amount"] += float(p.gross_amount or 0)
            f_name = f"{p.fee_type or ''} {p.installment_name or ''}".strip()
            if f_name and f_name not in item["fee_types"]:
                item["fee_types"].append(f_name)

        final_receipts = []
        for r in receipt_map.values():
            final_receipts.append({
                **r,
                "fee_type_str": ", ".join(r["fee_types"])
            })

        return jsonify({"receipts": final_receipts}), 200
    except Exception as e:
        current_app.logger.exception("deleted receipts report failed")
        return jsonify({"error": str(e)}), 500


def _concession_request_row(cr):
    s = cr.student
    sf = cr.student_fee
    fee_type_name = sf.fee_type.feetype if sf is not None and sf.fee_type else "General"
    return {
        "id": cr.id,
        "student_id": cr.student_id,
        "student_name": _student_full_name(s) if s else "",
        "admission_no": s.admission_no if s else "",
        "class": s.clazz if s else "",
        "section": s.section if s else "",
        "branch": cr.branch,
        "branch_id": cr.branch_id,
        "student_fee_id": cr.student_fee_id,
        "fee_type_name": fee_type_name,
        "installment": (sf.month if sf is not None and sf.month else "One-Time"),
        "academic_year": cr.academic_year,
        "concession_title": cr.concession_title,
        "requested_amount": float(cr.requested_amount or 0),
        "approved_amount": float(cr.approved_amount) if cr.approved_amount is not None else None,
        "status": cr.status,
        "remarks": cr.remarks,
        "rejection_reason": cr.rejection_reason,
        "requested_by_name": cr.requested_by_name,
        "requested_at": to_local_time(cr.requested_at).isoformat() if cr.requested_at else None,
        "approved_by_name": cr.approved_by_name,
        "approved_at": to_local_time(cr.approved_at).isoformat() if cr.approved_at else None,
        "cancelled_by_name": cr.cancelled_by_name,
        "cancelled_at": to_local_time(cr.cancelled_at).isoformat() if cr.cancelled_at else None,
        "cancel_reason": cr.cancel_reason,
        "is_legacy": bool(cr.is_legacy),
    }


@bp.route("/api/reports/fees/concession-report", methods=["GET"])
@token_required
def report_concession(current_user):
    """Concessions given in the year, one row per student, with the concession
    requests (pending, approved, rejected, cancelled) raised for those fees."""
    try:
        h_year, err, code = require_academic_year()
        if err: return err, code

        branch_scope = report_branch_scope(current_user)

        from models import FeeType
        sf_query = db.session.query(StudentFee, Student, FeeType.feetype).join(
            Student, Student.student_id == StudentFee.student_id
        ).outerjoin(FeeType, FeeType.id == StudentFee.fee_type_id).filter(
            StudentFee.concession > 0,
            StudentFee.is_active == True,
            StudentFee.academic_year == h_year,
            Student.academic_year == h_year,
        )
        sf_query = apply_branch_scope(sf_query, Student, branch_scope)

        grouped = {}
        for sf, st, ft_name in sf_query.all():
            entry = grouped.setdefault(st.student_id, {"student": st, "items": []})
            entry["items"].append((sf, ft_name))

        # Concession requests of the year, in the same branch scope
        cr_query = ConcessionRequest.query.options(
            selectinload(ConcessionRequest.student),
            selectinload(ConcessionRequest.student_fee).selectinload(StudentFee.fee_type),
        ).filter(ConcessionRequest.academic_year == h_year)
        cr_query = apply_branch_scope(cr_query, ConcessionRequest, branch_scope)
        status_filter = request.args.get("request_status")
        if status_filter and status_filter != "All":
            cr_query = cr_query.filter(ConcessionRequest.status == status_filter)
        request_rows = [_concession_request_row(cr) for cr in cr_query.order_by(ConcessionRequest.id.desc()).all()]
        requests_by_student = {}
        for row in request_rows:
            requests_by_student.setdefault(row["student_id"], []).append(row)

        assigned_ids = {sf.updated_by for entry in grouped.values() for sf, _ in entry["items"] if sf.updated_by}
        users = {}
        if assigned_ids:
            with skip_scoping():
                users = dict(db.session.query(User.user_id, User.username).filter(User.user_id.in_(assigned_ids)).all())

        results = []
        for sid, entry in grouped.items():
            s = entry["student"]
            sfs = [sf for sf, _ in entry["items"]]
            inst_views = _build_installment_views(sfs)
            summary = compute_student_summary_read_view(inst_views)
            latest = max((sf for sf in sfs if sf.updated_by), key=lambda sf: sf.updated_at or datetime.min, default=None)
            ft_names = sorted({ft for _, ft in entry["items"] if ft})
            s_requests = requests_by_student.get(sid, [])
            results.append({
                "student_id": s.student_id,
                "student_name": _student_full_name(s),
                "admission_no": s.admission_no,
                "class": s.clazz,
                "section": s.section,
                "branch": s.branch,
                "contact": s.FatherPhone or s.phone or s.SmsNo or "-",
                "total_gross": summary["gross_fee"],
                "total_concession": summary["concession"],
                "total_paid": summary["paid_amount"],
                "net_payable": summary["net_payable"],
                "stored_due_amount": summary["stored_due_amount"],
                "calculated_due_amount": summary["calculated_due_amount"],
                "has_balance_discrepancy": summary["has_balance_discrepancy"],
                "has_concession_overflow": any(v.has_concession_overflow for v in inst_views),
                "father_name": s.Fatherfirstname,
                "phone": s.FatherPhone or s.phone,
                "assigned_by": users.get(latest.updated_by, "Unknown") if latest else "Unknown",
                "fee_type_name": ", ".join(ft_names) if ft_names else "Unknown",
                "request_count": len(s_requests),
                "pending_request_count": sum(1 for r in s_requests if r["status"] == "Pending"),
                "pending_request_amount": float(sum(Decimal(str(r["requested_amount"])) for r in s_requests if r["status"] == "Pending")),
                "approved_request_amount": float(sum(Decimal(str(r["approved_amount"] or 0)) for r in s_requests if r["status"] == "Approved")),
                "concession_requests": s_requests,
            })

        def _total(status, field):
            return float(sum(Decimal(str(r[field] or 0)) for r in request_rows if r["status"] == status))

        return jsonify({
            "concessions": results,
            "concession_requests": request_rows,
            "request_summary": {
                "total": len(request_rows),
                "pending_count": sum(1 for r in request_rows if r["status"] == "Pending"),
                "approved_count": sum(1 for r in request_rows if r["status"] == "Approved"),
                "rejected_count": sum(1 for r in request_rows if r["status"] == "Rejected"),
                "cancelled_count": sum(1 for r in request_rows if r["status"] == "Cancelled"),
                "pending_amount": _total("Pending", "requested_amount"),
                "approved_amount": _total("Approved", "approved_amount"),
            },
        }), 200
    except Exception as e:
        current_app.logger.exception("concession report failed")
        return jsonify({"error": str(e)}), 500


@bp.route("/api/reports/fees/concession-details/<int:student_id>", methods=["GET"])
@token_required
def report_concession_details(current_user, student_id):
    try:
        h_year, err, code = require_academic_year()
        if err: return err, code

        student = Student.query.filter_by(student_id=student_id).first()
        if not student:
            return jsonify({"error": "Student not found"}), 404
        if not _student_in_scope(student, report_branch_scope(current_user)):
            return jsonify({"error": "Student does not belong to accessible branch"}), 403

        from models import FeeType, FeeInstallment

        fees = db.session.query(
            StudentFee, FeeType.feetype.label('fee_type_name'), FeeInstallment.title.label('installment_name')
        ).outerjoin(FeeType, FeeType.id == StudentFee.fee_type_id)\
         .outerjoin(FeeInstallment, FeeInstallment.id == StudentFee.fee_id)\
         .filter(
            StudentFee.student_id == student_id,
            StudentFee.concession > 0,
            StudentFee.academic_year == h_year,
            StudentFee.is_active == True,
        ).all()

        details = []
        for sf, fee_type_name, installment_name in fees:
            view = compute_installment_read_view(
                gross_fee=sf.total_fee,
                concession=sf.concession,
                paid_amount=sf.paid_amount,
                stored_due_amount=sf.due_amount,
                stored_status=sf.status,
            )
            details.append({
                "student_fee_id": sf.id,
                "installment": sf.month or installment_name or fee_type_name or "Unknown",
                "fee_type": fee_type_name or "",
                "total_fee": float(sf.total_fee or 0),
                "paid": float(sf.paid_amount or 0),
                "concession": float(sf.concession or 0),
                "status": sf.status,
                **view.to_api_fields(),
            })

        cr_rows = ConcessionRequest.query.options(
            selectinload(ConcessionRequest.student),
            selectinload(ConcessionRequest.student_fee).selectinload(StudentFee.fee_type),
        ).filter(
            ConcessionRequest.student_id == student_id,
            ConcessionRequest.academic_year == h_year,
        ).order_by(ConcessionRequest.id.desc()).all()

        return jsonify({
            "details": details,
            "concession_requests": [_concession_request_row(cr) for cr in cr_rows],
        }), 200
    except Exception as e:
        current_app.logger.exception("concession details failed")
        return jsonify({"error": str(e)}), 500


@bp.route("/api/reports/fees/reconciliation-audit", methods=["GET"])
@token_required
def get_fee_reconciliation_audit(current_user):
    """Read-only check of every fee balance against the payment ledger. Changes nothing."""
    from services.fee_reconciliation_service import run_dry_run_reconciliation
    from services.fee_transaction_service import FeeTransactionError

    if not has_permission(current_user, "fees.fee.fee-reconciliation-audit", "read"):
        return jsonify({
            "error": "You do not have permission to access fee reconciliation controls.",
            "error_code": "UNAUTHORIZED",
        }), 403

    academic_year = request.args.get("academic_year") or request.headers.get("X-Academic-Year")
    branch_hint = request.args.get("branch") or request.headers.get("X-Branch")
    student_id_raw = request.args.get("student_id")
    student_id = None
    if student_id_raw:
        try:
            student_id = int(student_id_raw)
        except (ValueError, TypeError):
            return jsonify({"error": "Invalid student_id"}), 400
    only_disc = request.args.get("only_discrepancies", "true").lower() != "false"

    try:
        report = run_dry_run_reconciliation(
            current_user=current_user,
            academic_year=academic_year,
            branch_hint=branch_hint,
            student_id=student_id,
            only_discrepancies=only_disc,
        )
        return jsonify(report), 200
    except FeeTransactionError as exc:
        return jsonify(exc.to_dict()), exc.status_code
    except Exception as e:
        current_app.logger.exception("fee reconciliation audit failed")
        return jsonify({"error": str(e)}), 500
