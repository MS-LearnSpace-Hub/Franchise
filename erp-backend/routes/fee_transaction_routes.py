# pyrefly: ignore [missing-import]
from flask import Blueprint, current_app, jsonify, request
from sqlalchemy.orm import selectinload
from extensions import db, get_now, get_today, to_local_time
from models import Student, StudentFee, FeePayment, Branch, FeeInstallment, Concession, ConcessionRequest, ClassFeeStructure, StudentAcademicRecord, FeeType
from helpers import token_required, require_academic_year, normalize_fee_title, assign_fee_to_student, require_editable_student, ensure_student_editable, get_user_allowed_branches, has_permission, has_global_branch_access, user_can_access_branch
from services.sequence_service import SequenceService
from services.fee_transaction_service import (
    FeeTransactionError,
    add_student_fee_locked,
    approve_concession_request_locked,
    assign_concession_locked,
    assign_special_fee_locked,
    assign_standard_fees_locked,
    branch_id_for,
    cancel_concession_request_locked,
    cancel_payment,
    cancel_receipt,
    create_concession_requests_locked,
    create_payment,
    delete_student_fee_locked,
    list_concession_requests,
    nullify_student_fees_locked,
    reject_concession_request_locked,
    update_receipt_instrument_metadata,
    update_student_fee_locked,
)
from services.fee_calculation_service import (
    ZERO,
    aggregate_receipt_with_integrity,
    compute_installment_read_view,
    compute_student_summary_read_view,
    quantize_money,
    to_decimal,
)
from datetime import datetime, date
from decimal import Decimal
from sqlalchemy import func, or_, and_
import traceback
import logging
logger = logging.getLogger(__name__)

bp = Blueprint('fee_transaction_routes', __name__)

_ALL_BRANCH_WORDS = ("All", "All Branches", "AllBranches", "All Locations", "all", "all branches")


def _format_installment_title(value):
    title = str(value or "").strip()
    while title.lower().endswith(" fee fee"):
        title = title[:-4].rstrip()
    if title.lower().endswith(" fee") or not title:
        return title
    return f"{title} Fee"


def _can_access_student(current_user, student):
    """Branch access by branch id (branch names can repeat across schools)."""
    if has_global_branch_access(current_user):
        return True
    return user_can_access_branch(
        current_user,
        branch_id_for(student) or student.branch,
        school_id=getattr(student, "school_id", None),
    )


def _branch_hint_from_request(data=None):
    """Branch picked for this request: body / query "branch", else the X-Branch-ID
    header, else the X-Branch name header. Returns None for "All" or nothing.
    The services still limit every user to the branches they may work in."""
    data = data or {}
    for raw in (
        data.get("branch"),
        request.args.get("branch"),
        request.headers.get("X-Branch-ID"),
        request.headers.get("X-Branch"),
    ):
        if raw is None:
            continue
        hint = str(raw).strip()
        if hint and hint not in _ALL_BRANCH_WORDS:
            return hint
    return None


def _error_response(exc):
    return jsonify(exc.to_dict()), exc.status_code


def _unexpected_error(e):
    db.session.rollback()
    traceback.print_exc()
    return jsonify({"error": str(e)}), 500


def is_backdated_fee_payment_allowed():
    """
    True when the payment screen may accept a payment date in the past.

    MSHifzEdu reads this from its parameter_table (ALLOW_BACKDATED_FEE_PAYMENT).
    This application has no such table, so the switch is the app config /
    environment value ALLOW_BACKDATED_FEE_PAYMENT ("1" = allowed). Default: not allowed.
    """
    import os
    raw = current_app.config.get("ALLOW_BACKDATED_FEE_PAYMENT")
    if raw is None:
        raw = os.environ.get("ALLOW_BACKDATED_FEE_PAYMENT")
    return str(raw).strip().lower() in ("1", "true", "yes") if raw is not None else False


@bp.route("/api/fees/payment-settings", methods=["GET"])
@token_required
def get_fee_payment_settings(current_user):
    return jsonify({
        "allow_backdated_payment": is_backdated_fee_payment_allowed()
    }), 200


@bp.route("/api/fees/students", methods=["GET"])
@token_required
def get_fee_students(current_user):
    """List students with fee summary"""
    class_name = request.args.get("class")
    section = request.args.get("section")
    search = request.args.get("search")
    
    # Header Filtering
    h_branch = request.headers.get("X-Branch")
    
    # MANDATORY: Require Academic Year
    h_year, err, code = require_academic_year()
    if err:
        return err, code
    
    # STRICT BRANCH ENFORCEMENT
    allowed = get_user_allowed_branches(current_user)
    if not allowed['is_unlimited']:
        if h_branch and h_branch != "All" and h_branch in allowed['names']:
            pass
        else:
            h_branch = None
    else:
        if not h_branch:
            h_branch = "All"
    
    # HISTORY-AWARE QUERY
    # query selects: Student, StudentAcademicRecord, total, paid, due, concession
    q = db.session.query(
        Student,
        StudentAcademicRecord,
        func.sum(StudentFee.total_fee).label("total"),
        func.sum(StudentFee.paid_amount).label("paid"),
        func.sum(StudentFee.due_amount).label("due"),
        func.sum(StudentFee.concession).label("concession"),
    ).join(StudentAcademicRecord, Student.student_id == StudentAcademicRecord.student_id)\
     .outerjoin(StudentFee, (Student.student_id == StudentFee.student_id) & (StudentFee.academic_year == h_year) & (StudentFee.is_active == True)) # Filter fees by year in join itself? 
     # Actually StudentFee has academic_year. joining on year ensures we sum fees for THAT year.
     # BUT we used to use WHERE clause for that.
     
    # Let's stick to WHERE for StudentFee filtering for safety, but the join above is crucial for StudentAcademicRecord
    
    # FIX: STRICT CROSS-TABLE YEAR FILTERING
    q = q.filter(
        StudentAcademicRecord.academic_year == h_year, # Filter by Record's year
        Student.status == "Active", # Soft Delete Support
        or_(
            StudentFee.academic_year == h_year,
            StudentFee.academic_year.is_(None) # allow null? usually fees have year.
        )
    )

    # STRICT BRANCH SEGREGATION
    branch_param = request.args.get("branch")
    allowed = get_user_allowed_branches(current_user)
    if not allowed['is_unlimited']:
        if branch_param and branch_param != "All":
            if branch_param in allowed['names']:
                q = q.filter(Student.branch == branch_param)
            else:
                q = q.filter(Student.branch.in_(list(allowed['names'])))
        else:
            if h_branch:
                q = q.filter(Student.branch == h_branch)
            else:
                q = q.filter(Student.branch.in_(list(allowed['names'])))
    else:
        # SuperAdmin
        if branch_param and branch_param != "All":
            q = q.filter(Student.branch == branch_param)
        elif h_branch and h_branch != "All":
            q = q.filter(Student.branch == h_branch)

    if class_name:
        q = q.filter(StudentAcademicRecord.class_name == class_name) # Use Record's class
    if section:
        q = q.filter(StudentAcademicRecord.section == section) # Use Record's section
    
    if search:
        like = f"%{search}%"
        q = q.filter(
            or_(
                Student.first_name.like(like),
                Student.StudentMiddleName.like(like),
                Student.last_name.like(like),
                Student.admission_no.like(like),
                Student.enrollment_no.like(like),
            )
        )
    
    q = q.group_by(Student.student_id, StudentAcademicRecord.id) # Group by record too for safety
    rows = q.all()
    
    student_ids = [s.student_id for s, *_ in rows]
    fees_by_student = {}
    if student_ids:
        sf_rows = StudentFee.query.filter(
            StudentFee.student_id.in_(student_ids),
            StudentFee.academic_year == h_year,
            StudentFee.is_active == True,
        ).all()
        for sf in sf_rows:
            fees_by_student.setdefault(sf.student_id, []).append(sf)

    output = []
    for s, record, total, paid, due, concession in rows:
        inst_views = [
            compute_installment_read_view(
                gross_fee=sf.total_fee,
                concession=sf.concession,
                paid_amount=sf.paid_amount,
                stored_due_amount=sf.due_amount,
                stored_status=sf.status,
            )
            for sf in fees_by_student.get(s.student_id, [])
        ]
        summary = compute_student_summary_read_view(inst_views)
        output.append(
            {
                "student_id": s.student_id,
                "name": f"{s.first_name or ''} {s.last_name or ''}".strip(),
                "fatherName": s.Fatherfirstname,
                "fatherPhone": s.FatherPhone or s.SmsNo or s.phone,
                "admNo": s.admission_no,
                "enrollment_no": s.enrollment_no,
                "branch": s.branch,
                "class": record.class_name,
                "section": record.section,
                "total_fee": float(total or 0),
                "paid_amount": float(paid or 0),
                "due_amount": float(due or 0),
                "concession": float(concession or 0),
                "status": "Paid" if float(due or 0) <= 0 else "Partial" if float(paid or 0) > 0 else "Pending",
                **summary,
            }
        )

    return jsonify(output), 200


@bp.route("/api/fees/student-details/<int:student_id>", methods=["GET"])
@token_required
def get_student_fees_detail(current_user, student_id):
    """Get detailed fee installments for a student with proper sorting"""
    try:
        h_year = request.headers.get("X-Academic-Year")

        # Verify Student belongs to a branch this user may work in
        student = Student.query.get(student_id)
        if not student:
            return jsonify({"error": "Student not found"}), 404
        if not _can_access_student(current_user, student):
            return jsonify({"error": "Unauthorized access to student data"}), 403

        q = StudentFee.query.join(Student).filter(StudentFee.student_id == student_id, StudentFee.is_active == True)

        if h_year:
            q = q.filter(StudentFee.academic_year == h_year)

        student_fees = q.all()

        installments = []
        sr = 1

        current_branch = student.branch or "All"

        relevant_inst = FeeInstallment.query.filter(
             or_(FeeInstallment.branch == current_branch, FeeInstallment.branch == "All"),
             FeeInstallment.academic_year == h_year if h_year else True
        ).all()

        inst_map = {normalize_fee_title(i.title): i.installment_no for i in relevant_inst}

        def _title_of(sf):
            if sf.month == "One-Time" or (sf.fee_type and sf.fee_type.type != "Installment"):
                return sf.fee_type.feetype if sf.fee_type else "Special Fee"
            return _format_installment_title(sf.month)

        def sort_key(sf):
            # Primary Sort: Due Date (Earliest first), then installment number
            date_key = sf.due_date or date(9999, 12, 31)
            inst_num = inst_map.get(normalize_fee_title(_title_of(sf)), 999)
            return (date_key, inst_num, sf.id)

        sorted_fees = sorted(student_fees, key=sort_key)

        # Concession still waiting for approval, per installment
        sf_ids_for_pending = [sf.id for sf in sorted_fees]
        pending_conc_map = {}
        if sf_ids_for_pending:
            p_rows = (
                db.session.query(
                    ConcessionRequest.student_fee_id,
                    func.coalesce(func.sum(ConcessionRequest.requested_amount), 0),
                )
                .filter(
                    ConcessionRequest.student_fee_id.in_(sf_ids_for_pending),
                    ConcessionRequest.status == "Pending",
                )
                .group_by(ConcessionRequest.student_fee_id)
                .all()
            )
            pending_conc_map = {
                int(sf_id): float(quantize_money(to_decimal(amt) or ZERO))
                for sf_id, amt in p_rows
            }

        for sf in sorted_fees:
            title = _title_of(sf)

            payable = float(sf.total_fee or 0)
            paid_amt = float(sf.paid_amount or 0)
            due_amt = float(sf.due_amount or 0)
            concession = float(sf.concession or 0)

            # Recalculate due if needed
            if due_amt == 0 and paid_amt < payable:
                due_amt = payable - paid_amt - concession

            is_paid = sf.status == "Paid" or (payable > 0 and paid_amt >= payable)
            read_view = compute_installment_read_view(
                gross_fee=sf.total_fee,
                concession=sf.concession,
                paid_amount=sf.paid_amount,
                stored_due_amount=sf.due_amount,
                stored_status=sf.status,
                legacy_paid=is_paid,
            )

            installments.append({
                "sr": sr,
                "title": title,
                "payable": payable,
                "paid": is_paid,
                "paidAmount": paid_amt,
                "dueAmount": due_amt,
                "concession": concession,
                "pending_concession_requested": pending_conc_map.get(sf.id, 0.0),
                "fee_type_id": sf.fee_type_id,
                "student_fee_id": sf.id,
                "month": sf.month,
                "status": sf.status,
                "due_date": sf.due_date.isoformat() if sf.due_date else None,
                **read_view.to_api_fields(),
            })
            sr += 1

        return jsonify({"installments": installments}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@bp.route("/api/fees/payment", methods=["POST"])
@token_required
@require_editable_student
def record_fee_payment(current_user):
    """Record a payment atomically through the fee ledger service.

    Safe to retry: send the same Idempotency-Key (header or "idempotency_key"
    in the body) and the first receipt is returned instead of a second one.
    """
    data = request.json or {}
    student_id = data.get("student_id")
    h_year, err, code = require_academic_year()
    if err:
        return err, code

    idempotency_key = (
        request.headers.get("Idempotency-Key")
        or request.headers.get("X-Idempotency-Key")
        or data.get("idempotency_key")
    )

    try:
        payload, status_code = create_payment(
            current_user=current_user,
            student_id=student_id,
            academic_year=h_year,
            data=data,
            idempotency_key=idempotency_key,
        )
        return jsonify(payload), status_code
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


@bp.route("/api/fees/payments/<int:student_id>", methods=["GET"])
@token_required
def get_student_payment_history(current_user, student_id):
    """Fetch all payments for a student"""
    try:
        # Check permissions
        student = Student.query.get(student_id)
        if not student:
            return jsonify({"error": "Student not found"}), 404
        if not _can_access_student(current_user, student):
            return jsonify({"error": "Unauthorized"}), 403

        # Filter by Academic Year (SMART FILTER)
        h_year = request.headers.get("X-Academic-Year")
        show_cancelled = request.args.get("show_cancelled", "false").lower() == "true"

        query = FeePayment.query.options(selectinload(FeePayment.receipt_transaction)).filter_by(student_id=student_id)

        if not show_cancelled:
            query = query.filter(FeePayment.status == 'A')

        if h_year:
            relevant_fees = db.session.query(StudentFee.month, FeeType.feetype)\
                .join(FeeType)\
                .filter(StudentFee.student_id == student_id, StudentFee.academic_year == h_year)\
                .all()

            relevant_keys = [(month or "One-Time", ftype) for month, ftype in relevant_fees]

            conditions = [FeePayment.academic_year == h_year, FeePayment.academic_year.is_(None)]

            if relevant_keys:
                conditions.extend(and_(FeePayment.installment_name == inst, FeePayment.fee_type == ftype) for inst, ftype in relevant_keys)

            query = query.filter(or_(*conditions))

        payments = query.order_by(FeePayment.payment_date.desc(), FeePayment.id.desc()).all()

        output = []
        for p in payments:
            p_gross = quantize_money(to_decimal(p.gross_amount) or ZERO)
            if getattr(p, "concession_origin_status", None) == "EXPLICIT_TXN":
                p_pre_conc = quantize_money(to_decimal(p.pre_applied_concession_snapshot) or ZERO)
                p_txn_conc = quantize_money(
                    to_decimal(
                        p.txn_concession_amount
                        if getattr(p, "txn_concession_amount", None) is not None
                        else p.concession_amount
                    )
                    or ZERO
                )
                calc_net = quantize_money(p_gross - p_pre_conc - p_txn_conc)
            else:
                p_conc = quantize_money(to_decimal(p.concession_amount) or ZERO)
                calc_net = quantize_money(p_gross - p_conc)
            p_net = quantize_money(to_decimal(p.net_payable) or ZERO) if p.net_payable is not None else calc_net
            mismatch = p.net_payable is not None and abs(p_net - calc_net) > Decimal("0.01")
            hdr = getattr(p, "receipt_transaction", None)
            ext_ref = (
                (hdr.external_transaction_reference or "")
                if hdr is not None
                else (p.TransactionDetails or "")
            )
            output.append({
                "payment_id": p.id,
                "receipt_no": p.receipt_no,
                "receipt_transaction_id": getattr(p, "receipt_transaction_id", None),
                "student_fee_id": getattr(p, "student_fee_id", None),
                "academic_year": p.academic_year,
                "payment_date": p.payment_date.isoformat() if p.payment_date else None,
                "created_at": to_local_time(p.created_at).isoformat() if p.created_at else None,
                "created_date": to_local_time(p.created_at).strftime("%Y-%m-%d") if p.created_at else "",
                "created_time": to_local_time(p.created_at).strftime("%I:%M %p") if p.created_at else "",
                "amount_paid": str(p.amount_paid),
                "concession_amount": str(p.concession_amount),
                "txn_concession_amount": (
                    f"{quantize_money(to_decimal(p.txn_concession_amount)):.2f}"
                    if getattr(p, "txn_concession_amount", None) is not None
                    else None
                ),
                "prior_paid_amount": (
                    f"{quantize_money(to_decimal(p.prior_paid_amount)):.2f}"
                    if getattr(p, "prior_paid_amount", None) is not None
                    else None
                ),
                "gross_amount": str(p.gross_amount),
                "net_payable": f"{p_net:.2f}",
                "legacy_snapshot_mismatch": mismatch,
                "due_amount": str(p.due_amount),
                # Franchise screens read this: what was due on the line before this payment
                "previous_due": str((p.amount_paid or Decimal(0)) + (p.due_amount or Decimal(0)) + (p.concession_amount or Decimal(0))),
                "fee_type": p.fee_type,
                "installment": p.installment_name,
                "mode": p.payment_mode,
                "external_transaction_reference": ext_ref,
                "collected_by": p.collected_by_name,
                "status": p.status,
                "cancel_reason": p.cancel_reason
            })

        return jsonify(output), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@bp.route("/api/fees/payment/<int:payment_id>", methods=["DELETE"])
@token_required
def delete_fee_payment(current_user, payment_id):
    """Cancel a single-line payment atomically and recompute the fee balance."""
    data = request.get_json(silent=True) or {}
    reason = data.get("reason") or request.args.get("reason") or ""
    logger.info("User %s is attempting to cancel payment %s. Reason: %s", current_user.username, payment_id, reason)
    try:
        payload = cancel_payment(
            current_user=current_user,
            payment_id=payment_id,
            reason=reason,
            academic_year=request.headers.get("X-Academic-Year"),
        )
        return jsonify(payload), 200
    except FeeTransactionError as exc:
        if exc.status_code == 403:
            logger.warning("User %s was refused cancelling payment %s: %s", current_user.username, payment_id, exc.message)
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


def _cancel_receipt_request(current_user, receipt_no):
    """Shared by both receipt-cancel URLs: cancel the whole receipt atomically and
    write the reversal rows. Nothing is deleted."""
    data = request.get_json(silent=True) or {}
    student_id = data.get("student_id") or request.args.get("student_id")
    if student_id is not None:
        try:
            student_id = int(student_id)
        except (ValueError, TypeError):
            return jsonify({"error": "Invalid student_id"}), 400

    academic_year = (
        data.get("academic_year")
        or request.args.get("academic_year")
        or request.headers.get("X-Academic-Year")
    )
    reason = data.get("reason") or request.args.get("reason") or ""

    try:
        payload = cancel_receipt(
            current_user=current_user,
            receipt_no=receipt_no,
            reason=reason,
            student_id=student_id,
            branch_hint=_branch_hint_from_request(data),
            academic_year=academic_year,
        )
        # Franchise "Delete Fee Receipt" screen reads cancelled_count
        payload["cancelled_count"] = payload.get("reversed_count", 0)
        logger.info("Receipt %s cancelled by user %s. Reason: %s", receipt_no, current_user.username, reason)
        return jsonify(payload), 200
    except FeeTransactionError as exc:
        if exc.status_code == 403:
            logger.warning("User %s was refused cancelling receipt %s: %s", current_user.username, receipt_no, exc.message)
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


@bp.route("/api/fees/receipt/<string:receipt_no>/cancel", methods=["POST", "DELETE"])
@token_required
def cancel_fee_receipt(current_user, receipt_no):
    """Cancel a whole receipt (Franchise URL)."""
    return _cancel_receipt_request(current_user, receipt_no)


@bp.route("/api/fees/receipts/<string:receipt_no>/cancel", methods=["POST"])
@token_required
def cancel_receipt_route(current_user, receipt_no):
    """Cancel a whole receipt (MSHifzEdu URL)."""
    return _cancel_receipt_request(current_user, receipt_no)


@bp.route("/api/fees/receipts/search", methods=["GET"])
@token_required
def search_fee_receipts(current_user):
    """Search and filter fee receipts with consolidated information."""
    try:
        # Check permissions: delete-fee-receipt or read permission
        has_access = (
            has_permission(current_user, "fees.fee.delete-fee-receipt", "read") or
            has_permission(current_user, "fees.fee.delete-fee-receipt", "delete") or
            has_permission(current_user, "fees.fee.take-fee", "read") or
            has_permission(current_user, "fees.fee.fee-reports", "read")
        )
        if not has_access:
            return jsonify({"error": "Forbidden: missing permission"}), 403

        search = request.args.get("search", "").strip()
        receipt_no_param = request.args.get("receipt_no", "").strip()
        class_name = request.args.get("class", "").strip()
        section = request.args.get("section", "").strip()
        start_date = request.args.get("start_date", "").strip()
        end_date = request.args.get("end_date", "").strip()
        status = request.args.get("status", "all").strip()  # 'A', 'I', 'all'
        limit = min(int(request.args.get("limit", 100)), 500)

        h_year = request.headers.get("X-Academic-Year") or request.args.get("academic_year")
        h_branch = request.headers.get("X-Branch") or request.args.get("branch")

        # Base query joining Student and StudentAcademicRecord
        query = db.session.query(FeePayment, Student, StudentAcademicRecord)\
            .join(Student, FeePayment.student_id == Student.student_id)\
            .outerjoin(StudentAcademicRecord, (Student.student_id == StudentAcademicRecord.student_id) & 
                       (StudentAcademicRecord.academic_year == FeePayment.academic_year))

        # Academic Year Filter
        if h_year:
            query = query.filter(or_(FeePayment.academic_year == h_year, FeePayment.academic_year.is_(None)))

        # Branch Filter
        allowed = get_user_allowed_branches(current_user)
        if not allowed['is_unlimited']:
            if h_branch and h_branch != "All" and h_branch in allowed['names']:
                query = query.filter(FeePayment.branch == h_branch)
            else:
                query = query.filter(FeePayment.branch.in_(allowed['names']))
        else:
            if h_branch and h_branch != "All" and h_branch != "All Branches":
                query = query.filter(FeePayment.branch == h_branch)

        # Status Filter
        if status == "A":
            query = query.filter(FeePayment.status == "A")
        elif status == "I":
            query = query.filter(FeePayment.status == "I")

        # Specific Receipt No
        if receipt_no_param:
            query = query.filter(FeePayment.receipt_no == receipt_no_param)

        # General Search (receipt_no, student name, admission_no, enrollment_no)
        if search:
            search_pattern = f"%{search}%"
            query = query.filter(
                or_(
                    FeePayment.receipt_no.ilike(search_pattern),
                    Student.first_name.ilike(search_pattern),
                    Student.last_name.ilike(search_pattern),
                    Student.admission_no.ilike(search_pattern),
                    Student.enrollment_no.ilike(search_pattern)
                )
            )

        # Class / Section Filter
        if class_name:
            query = query.filter(StudentAcademicRecord.class_name == class_name)
        if section:
            query = query.filter(StudentAcademicRecord.section == section)

        # Date range
        if start_date:
            try:
                s_date = datetime.strptime(start_date, "%Y-%m-%d").date()
                query = query.filter(FeePayment.payment_date >= s_date)
            except ValueError:
                pass

        if end_date:
            try:
                e_date = datetime.strptime(end_date, "%Y-%m-%d").date()
                query = query.filter(FeePayment.payment_date <= e_date)
            except ValueError:
                pass

        results = query.order_by(FeePayment.payment_date.desc(), FeePayment.id.desc()).limit(limit * 5).all()

        # Group rows by receipt_no
        receipt_map = {}
        for p, s, sar in results:
            r_no = p.receipt_no
            if not r_no:
                continue

            if r_no not in receipt_map:
                s_name = f"{s.first_name or ''} {s.StudentMiddleName or ''} {s.last_name or ''}".strip()
                f_name = f"{s.Fatherfirstname or ''} {s.FatherLastName or ''}".strip()
                f_phone = s.FatherPhone or s.phone or ""
                c_name = (sar.class_name if sar else s.clazz) or ""
                c_sec = (sar.section if sar else s.section) or ""

                receipt_map[r_no] = {
                    "receipt_no": r_no,
                    "student_id": s.student_id,
                    "student_name": s_name or f"Student #{s.student_id}",
                    "admission_no": s.admission_no or "",
                    "enrollment_no": s.enrollment_no or "",
                    "father_name": f_name,
                    "father_phone": f_phone,
                    "branch": p.branch or s.branch,
                    "academic_year": p.academic_year,
                    "class_name": c_name,
                    "section": c_sec,
                    "payment_date": p.payment_date.isoformat() if p.payment_date else None,
                    "payment_mode": p.payment_mode,
                    "payment_note": p.note or "",
                    "collected_by": p.collected_by_name or "",
                    "status": p.status,  # 'A' or 'I'
                    "cancel_reason": p.cancel_reason or "",
                    "items": [],
                    "total_paid": Decimal(0),
                    "total_concession": Decimal(0),
                    "total_gross": Decimal(0),
                    "total_due": Decimal(0)
                }

            # Add line item
            item_paid = p.amount_paid or Decimal(0)
            item_concession = p.concession_amount or Decimal(0)
            item_gross = p.gross_amount or (item_paid + item_concession)
            item_due = p.due_amount or Decimal(0)

            receipt_map[r_no]["items"].append({
                "payment_id": p.id,
                "fee_type": p.fee_type,
                "installment": p.installment_name,
                "amount_paid": str(item_paid),
                "concession_amount": str(item_concession),
                "gross_amount": str(item_gross),
                "due_amount": str(item_due),
                "status": p.status
            })

            receipt_map[r_no]["total_paid"] += item_paid
            receipt_map[r_no]["total_concession"] += item_concession
            receipt_map[r_no]["total_gross"] += item_gross
            receipt_map[r_no]["total_due"] += item_due

            # If any payment in receipt is active, consider receipt active; if all cancelled, 'I'
            if p.status == 'A':
                receipt_map[r_no]["status"] = 'A'

        receipts_list = []
        for r in receipt_map.values():
            r["total_paid"] = str(r["total_paid"])
            r["total_concession"] = str(r["total_concession"])
            r["total_gross"] = str(r["total_gross"])
            r["total_due"] = str(r["total_due"])
            receipts_list.append(r)

        # Apply limit to distinct receipts
        receipts_list = receipts_list[:limit]

        return jsonify({
            "receipts": receipts_list,
            "total_count": len(receipts_list)
        }), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500

@bp.route("/api/fees/assign-special", methods=["POST"])
@token_required
def assign_special_fee(current_user):
    """Assign special fees to several students under row locks.
    The same fee type is never assigned twice for one academic year."""
    data = request.json or {}
    try:
        payload = assign_special_fee_locked(
            current_user=current_user,
            student_ids=data.get("student_ids", []),
            fee_assignments=data.get("fee_assignments", []),
        )
        return jsonify(payload), 201
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


@bp.route("/api/fees/student-fee/add", methods=["POST"])
@token_required
@require_editable_student
def add_student_fee(current_user):
    """Manually add a fee record to a student."""
    data = request.json or {}
    try:
        payload = add_student_fee_locked(
            current_user=current_user,
            student_id=data.get("student_id"),
            fee_type_id=data.get("fee_type_id"),
            amount=data.get("amount"),
            month=data.get("month", "One-Time"),
            academic_year=request.headers.get("X-Academic-Year") or data.get("academic_year"),
        )
        return jsonify(payload), 201
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


@bp.route("/api/fees/student-fee/<int:fee_id>", methods=["PUT"])
@token_required
def update_student_fee(current_user, fee_id):
    """Update fee amount and concession under row locks.
    Changing the concession here skips the request workflow, so the service asks
    for the Approve Concession permission (403 otherwise)."""
    data = request.json or {}
    try:
        payload = update_student_fee_locked(
            current_user=current_user,
            fee_id=fee_id,
            academic_year=request.headers.get("X-Academic-Year") or data.get("academic_year"),
            total_fee=data.get("total_fee"),
            concession=data.get("concession"),
        )
        return jsonify(payload), 200
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


@bp.route("/api/fees/student-fee/<int:fee_id>", methods=["DELETE"])
@token_required
def delete_student_fee(current_user, fee_id):
    """Soft-delete a student fee record under row locks."""
    try:
        payload = delete_student_fee_locked(
            current_user=current_user,
            fee_id=fee_id,
            academic_year=request.headers.get("X-Academic-Year"),
        )
        return jsonify(payload), 200
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


@bp.route("/api/fees/assign-concession", methods=["POST"])
@token_required
def assign_concession(current_user):
    """Put a Concession Master rule straight on student installments.
    This skips the request workflow, so the service asks for the Approve
    Concession permission (403 telling the user to raise a request otherwise)."""
    data = request.json or {}
    academic_year = data.get("academic_year") or request.headers.get("X-Academic-Year")
    try:
        payload = assign_concession_locked(
            current_user=current_user,
            student_id=data.get("student_id"),
            concession_title=data.get("concession_title"),
            academic_year=academic_year,
            installments=data.get("installments", []),
        )
        return jsonify(payload), 200
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


@bp.route("/api/fees/assign-fee-type", methods=["POST"])
@token_required
def assign_fee_type(current_user):
    """Assign a missing fee type to a student based on Class Fee Structure"""
    data = request.json or {}
    student_id = data.get("student_id")
    fee_type_id = data.get("fee_type_id")
    
    if not student_id or not fee_type_id:
        return jsonify({"error": "Student ID and Fee Type ID are required"}), 400
        
    try:
        student = Student.query.get(student_id)
        if not student:
            return jsonify({"error": "Student not found"}), 404
            
        allowed = get_user_allowed_branches(current_user)
        if not allowed['is_unlimited'] and student.branch not in allowed['names']:
             return jsonify({"error": "Unauthorized"}), 403
             
        # Check if already exists
        exists = StudentFee.query.filter_by(
            student_id=student_id,
            fee_type_id=fee_type_id,
            academic_year=student.academic_year,
            is_active=True
        ).count()
        
        if exists > 0:
             return jsonify({"message": "Fee type already assigned"}), 200
             
        # Lookup Structure
        structs = ClassFeeStructure.query.filter_by(
            clazz=student.clazz,
            feetypeid=fee_type_id,
            academic_year=student.academic_year
        ).all()
        
        selected_struct = None
        
        # Filter for best match
        # 1. Exact Branch Match or 'All' branch
        selected_struct = next((s for s in structs if s.branch == student.branch), None) or next((s for s in structs if s.branch == "All"), None)
        
        if selected_struct:
             # Pass is_student_new=True to bypass the restriction on 'isnewadmission' fees 
             # because the user explicitly requested to assign this fee manually.
             assign_fee_to_student(student.student_id, selected_struct, is_student_new=True)
             db.session.commit()
             return jsonify({"message": "Fee assigned based on structure"}), 201
        else:
             # Manual Fallback
             new_fee = StudentFee(
                student_id=student_id,
                fee_type_id=fee_type_id,
                total_fee=0,
                due_amount=0,
                paid_amount=0,
                concession=0,
                status="Pending",
                academic_year=student.academic_year,
                month="One-Time",
                school_id=student.school_id,
                branch_id=branch_id_for(student),
            )
             db.session.add(new_fee)
             db.session.commit()
             return jsonify({"message": "Fee assigned (No Structure found, Amount 0)"}), 201

    except Exception as e:
        db.session.rollback()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ---------------------------------------------------------------------------
# Nullify Fee Structure for a Student (zero out unpaid installments)
# ---------------------------------------------------------------------------
@bp.route("/api/fees/nullify/<int:student_id>", methods=["POST"])
@token_required
def nullify_student_fees(current_user, student_id):
    """Deactivate all unpaid (paid_amount == 0) fee installments of a student under locks."""
    try:
        h_year, err, code = require_academic_year()
        if err:
            return err, code
        payload = nullify_student_fees_locked(
            current_user=current_user,
            student_id=student_id,
            academic_year=h_year,
        )
        return jsonify(payload), 200
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


@bp.route("/api/fees/student/<int:student_id>/assign-standard", methods=["POST"])
@token_required
def assign_standard_fees(current_user, student_id):
    """Assign standard class fees to a student under locks."""
    try:
        h_year, err, code = require_academic_year()
        if err:
            return err, code
        payload = assign_standard_fees_locked(
            current_user=current_user,
            student_id=student_id,
            academic_year=h_year,
        )
        return jsonify(payload), 200
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


@bp.route("/api/students/search", methods=["GET"])
@token_required
def search_students(current_user):
    """Search students by admission_no or name."""
    try:
        q = request.args.get("q", "").strip()
        search_type = request.args.get("type", "admission").lower()

        if not q:
            return jsonify({"students": []}), 200

        h_year = request.headers.get("X-Academic-Year")
        h_branch = request.headers.get("X-Branch")

        # Base query
        query = db.session.query(Student, StudentAcademicRecord)\
            .outerjoin(StudentAcademicRecord,
                and_(
                    Student.student_id == StudentAcademicRecord.student_id,
                    StudentAcademicRecord.academic_year == h_year if h_year else True
                )
            ).filter(Student.status == "Active")

        # Search Type
        if search_type == "admission":
            query = query.filter(Student.admission_no.ilike(f"%{q}%"))
        else:  # name
            like = f"%{q}%"
            query = query.filter(
                or_(
                    Student.first_name.ilike(like),
                    Student.last_name.ilike(like),
                    func.concat(Student.first_name, ' ', Student.last_name).ilike(like),
                    Student.admission_no.ilike(like),
                )
            )

        # Branch filtering
        allowed = get_user_allowed_branches(current_user)
        if not allowed['is_unlimited']:
            query = query.filter(Student.branch.in_(list(allowed['names'])))
        else:
            if h_branch and h_branch not in ("All", "AllBranches", "All Branches"):
                query = query.filter(Student.branch == h_branch)

        results = query.limit(50).all()

        students = []
        for s, record in results:
            students.append({
                "id": s.student_id,
                "student_id": s.student_id,
                "name": f"{s.first_name or ''} {s.last_name or ''}".strip(),
                "admission_no": s.admission_no,
                "adm_no": s.admission_no,
                "class": record.class_name if record else s.clazz,
                "section": record.section if record else s.section,
                "father_name": s.Fatherfirstname,
                "father": s.Fatherfirstname,
                "father_mobile": s.FatherPhone or s.SmsNo or s.phone,
                "branch": s.branch,
            })

        return jsonify({"students": students}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@bp.route("/api/reports/fees/student-receipts/<int:student_id>", methods=["GET"])
@token_required
def get_student_receipts(current_user, student_id):
    """Fetch all receipts grouped by receipt_no for a specific student."""
    try:
        h_year = request.headers.get("X-Academic-Year")

        # Permission
        student = Student.query.get(student_id)
        if not student:
            return jsonify({"error": "Student not found"}), 404

        if not _can_access_student(current_user, student):
            return jsonify({"error": "Unauthorized"}), 403

        query = FeePayment.query.filter(
            FeePayment.student_id == student_id,
            FeePayment.status == 'A'
        )

        if h_year:
            query = query.filter(
                or_(
                    FeePayment.academic_year == h_year,
                    FeePayment.academic_year.is_(None)
                )
            )

        payments = query.order_by(
            FeePayment.payment_date.desc(),
            FeePayment.id.desc()
        ).all()

        # Group by receipt_no
        grouped = {}
        grouped_rows = {}
        for p in payments:
            rno = p.receipt_no
            grouped_rows.setdefault(rno, []).append(p)
            if rno not in grouped:
                grouped[rno] = {
                    "receipt_no": rno,
                    "student_id": student.student_id,
                    "student_name": f"{student.first_name or ''} {student.last_name or ''}".strip(),
                    "admission_no": student.admission_no,
                    "class": p.class_name,
                    "section": p.section,
                    "branch": p.branch,
                    "academic_year": p.academic_year,
                    "date": p.payment_date.strftime("%d-%m-%Y") if p.payment_date else None,
                    "payment_date": p.payment_date.strftime("%d-%m-%Y") if p.payment_date else None,
                    "time": to_local_time(p.created_at).strftime("%I:%M %p") if p.created_at else "",
                    "created_at": to_local_time(p.created_at).isoformat() if p.created_at else None,
                    "created_date": to_local_time(p.created_at).strftime("%Y-%m-%d") if p.created_at else "",
                    "created_time": to_local_time(p.created_at).strftime("%I:%M %p") if p.created_at else "",
                    "mode": p.payment_mode,
                    "transaction_id": p.TransactionDetails or "",
                    "external_transaction_reference": p.TransactionDetails or "",
                    "receipt_transaction_id": getattr(p, "receipt_transaction_id", None),
                    "cheque_no": p.cheque_no or "",
                    "bank_name": p.bank_name or "",
                    "cheque_date": p.cheque_date.strftime("%d-%m-%Y") if p.cheque_date else "",
                    "note": p.note or "",
                    "collected_by": p.collected_by_name or "",
                    "fee_type_str": "",
                    "amount_paid": 0,
                    "amount": 0,
                    "gross_amount": 0,
                    "concession": 0,
                    "net_payable": 0,
                    "due_amount": 0,
                    "_fee_types": set(),
                }

            # Time field (if model has created_at)
            if hasattr(p, 'created_at') and p.created_at and not grouped[rno]["time"]:
                grouped[rno]["time"] = to_local_time(p.created_at).strftime("%I:%M %p")
                grouped[rno]["created_time"] = to_local_time(p.created_at).strftime("%I:%M %p")
                grouped[rno]["created_date"] = to_local_time(p.created_at).strftime("%Y-%m-%d")
                grouped[rno]["created_at"] = to_local_time(p.created_at).isoformat()

            g = grouped[rno]
            g["amount_paid"] += float(p.amount_paid or 0)
            g["amount"] += float(p.amount_paid or 0)
            g["gross_amount"] += float(p.gross_amount or 0)
            g["concession"] += float(p.concession_amount or 0)
            g["net_payable"] += float(p.net_payable or 0)
            g["due_amount"] += float(p.due_amount or 0)

            label = p.fee_type or "Fee"
            if p.installment_name and p.installment_name != "One-Time":
                label = p.installment_name
            g["_fee_types"].add(label)

        sf_query = StudentFee.query.options(selectinload(StudentFee.fee_type)).filter(
            StudentFee.student_id == student_id,
            StudentFee.is_active == True,
        )
        if h_year:
            sf_query = sf_query.filter(StudentFee.academic_year == h_year)
        student_fees = sf_query.all()

        receipts = []
        for rno, g in grouped.items():
            g["fee_type_str"] = ", ".join(sorted(g["_fee_types"]))
            del g["_fee_types"]
            integrity = aggregate_receipt_with_integrity(
                grouped_rows[rno],
                all_student_active_payments=payments,
                student_fees=student_fees,
            )
            g["consolidated_gross_amount"] = integrity["consolidated_gross_amount"]
            g["consolidated_concession"] = integrity["consolidated_concession"]
            g["consolidated_net_payable"] = integrity["consolidated_net_payable"]
            g["consolidated_due_amount"] = integrity["consolidated_due_amount"]
            g["has_obligation_snapshot_conflict"] = integrity["has_obligation_snapshot_conflict"]
            g["obligation_conflict_reasons"] = integrity["obligation_conflict_reasons"]
            g["previously_paid"] = integrity["previously_paid"]
            g["cumulative_paid"] = integrity["cumulative_paid"]
            g["is_prior_paid_estimated"] = integrity["is_prior_paid_estimated"]
            g["prior_paid_estimation_method"] = integrity["prior_paid_estimation_method"]
            g["has_ambiguous_installment_match"] = integrity["has_ambiguous_installment_match"]
            g["has_duplicate_installment_lines_in_receipt"] = integrity[
                "has_duplicate_installment_lines_in_receipt"
            ]
            g["receipt_transaction_id"] = integrity.get("receipt_transaction_id")
            g["external_transaction_reference"] = integrity.get("external_transaction_reference") or g.get("transaction_id")
            receipts.append(g)

        receipts.sort(key=lambda x: x.get("date") or "", reverse=True)

        return jsonify({"receipts": receipts}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@bp.route("/api/reports/fees/receipt/<string:receipt_no>", methods=["PUT"])
@token_required
def update_receipt_details(current_user, receipt_no):
    """Update the payment mode / date / instrument details of a receipt atomically
    under the remittance and cash locks. Amounts never change here."""
    data = request.json or {}
    raw_student_id = data.get("student_id")
    if raw_student_id is None:
        raw_student_id = request.args.get("student_id")
    if raw_student_id is not None and str(raw_student_id).strip() != "":
        try:
            target_student_id = int(raw_student_id)
        except (ValueError, TypeError):
            return jsonify({"error": "Invalid student_id"}), 400
    else:
        target_student_id = None

    target_adm_no = data.get("admission_no") or request.args.get("admission_no")
    target_year = data.get("academic_year") or request.args.get("academic_year") or request.headers.get("X-Academic-Year")

    try:
        payload = update_receipt_instrument_metadata(
            current_user=current_user,
            receipt_no=receipt_no,
            data=data,
            student_id=target_student_id,
            admission_no=target_adm_no,
            branch_hint=_branch_hint_from_request(data),
            academic_year=target_year,
        )
        return jsonify(payload), 200
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


# ---------------------------------------------------------------------------
# Fee reconciliation adjustments (maker-checker: proposer cannot approve)
# ---------------------------------------------------------------------------
@bp.route("/api/fees/reconciliation/adjustments", methods=["GET"])
@token_required
def get_reconciliation_adjustments(current_user):
    """List reconciliation adjustment records."""
    from services.fee_reconciliation_service import list_student_fee_adjustments

    sf_id_raw = request.args.get("student_fee_id")
    student_id_raw = request.args.get("student_id")
    status = request.args.get("approval_status")
    sf_id = None
    if sf_id_raw is not None and str(sf_id_raw).strip() != "":
        try:
            sf_id = int(sf_id_raw)
        except (ValueError, TypeError):
            return jsonify({"error": "Invalid student_fee_id"}), 400
    student_id = None
    if student_id_raw is not None and str(student_id_raw).strip() != "":
        try:
            student_id = int(student_id_raw)
        except (ValueError, TypeError):
            return jsonify({"error": "Invalid student_id"}), 400
    try:
        items = list_student_fee_adjustments(
            current_user=current_user,
            student_fee_id=sf_id,
            student_id=student_id,
            approval_status=status,
        )
        return jsonify({"adjustments": items}), 200
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@bp.route("/api/fees/reconciliation/adjustments", methods=["POST"])
@token_required
def create_reconciliation_adjustment(current_user):
    """Propose a reconciliation adjustment (PROPOSED only; no balance changes yet)."""
    from services.fee_reconciliation_service import propose_student_fee_adjustment

    data = request.json or {}
    try:
        payload, status_code = propose_student_fee_adjustment(
            current_user=current_user,
            data=data,
        )
        return jsonify(payload), status_code
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


@bp.route("/api/fees/reconciliation/adjustments/<int:adjustment_id>/approve", methods=["POST"])
@token_required
def approve_reconciliation_adjustment(current_user, adjustment_id):
    """Approve a proposed reconciliation adjustment (a different user than the proposer)."""
    from services.fee_reconciliation_service import approve_student_fee_adjustment

    try:
        payload = approve_student_fee_adjustment(
            current_user=current_user,
            adjustment_id=adjustment_id,
        )
        return jsonify(payload), 200
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


@bp.route("/api/fees/reconciliation/adjustments/<int:adjustment_id>/reject", methods=["POST"])
@token_required
def reject_reconciliation_adjustment(current_user, adjustment_id):
    """Reject a proposed reconciliation adjustment."""
    from services.fee_reconciliation_service import reject_student_fee_adjustment

    data = request.get_json(silent=True) or {}
    try:
        payload = reject_student_fee_adjustment(
            current_user=current_user,
            adjustment_id=adjustment_id,
            rejection_reason=data.get("rejection_reason") or data.get("reason") or "",
        )
        return jsonify(payload), 200
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


# ---------------------------------------------------------------------------
# Concession requests: raise -> approve / reject -> (optionally) cancel
# ---------------------------------------------------------------------------
@bp.route("/api/concessions/requests", methods=["GET"])
@token_required
def get_concession_requests(current_user):
    """List concession requests (Pending / Approved / Rejected / Cancelled / All)
    of the branches this user may work in."""
    status = request.args.get("status", "Pending")
    academic_year = request.args.get("academic_year") or request.headers.get("X-Academic-Year")
    student_id_raw = request.args.get("student_id")
    search = request.args.get("search")
    student_id = None
    if student_id_raw:
        try:
            student_id = int(student_id_raw)
        except (ValueError, TypeError):
            return jsonify({"error": "Invalid student_id"}), 400
    try:
        items = list_concession_requests(
            current_user=current_user,
            status=status,
            branch_hint=_branch_hint_from_request(),
            academic_year=academic_year,
            student_id=student_id,
            search=search,
        )
        return jsonify({"requests": items}), 200
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@bp.route("/api/concessions/requests", methods=["POST"])
@token_required
def raise_concession_requests(current_user):
    """Raise one or more concession requests. The fee is not changed until approval.
    Needs write on Student Concession."""
    data = request.json or {}
    h_year = data.get("academic_year") or request.headers.get("X-Academic-Year")
    if not h_year:
        yr_val, err, code = require_academic_year()
        if err:
            return err, code
        h_year = yr_val
    try:
        payload, status_code = create_concession_requests_locked(
            current_user=current_user,
            student_id=data.get("student_id"),
            concession_title=data.get("concession_title", ""),
            academic_year=h_year,
            items=data.get("items", []),
            remarks=data.get("remarks", ""),
            student_document_id=data.get("student_document_id"),
        )
        return jsonify(payload), status_code
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


@bp.route("/api/concessions/requests/<int:request_id>/approve", methods=["POST"])
@token_required
def approve_concession_request_route(current_user, request_id):
    """Approve a pending concession request and put it on the fee.
    Needs write on Approve Concession and access to the request's branch."""
    data = request.get_json(silent=True) or {}
    try:
        payload = approve_concession_request_locked(
            current_user=current_user,
            request_id=request_id,
            approved_amount=data.get("approved_amount"),
            remarks=data.get("remarks"),
        )
        return jsonify(payload), 200
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


@bp.route("/api/concessions/requests/<int:request_id>/reject", methods=["POST"])
@token_required
def reject_concession_request_route(current_user, request_id):
    """Reject a pending concession request. Same permission and branch rule as approve."""
    data = request.get_json(silent=True) or {}
    try:
        payload = reject_concession_request_locked(
            current_user=current_user,
            request_id=request_id,
            rejection_reason=data.get("rejection_reason") or data.get("reason") or "",
        )
        return jsonify(payload), 200
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)


@bp.route("/api/concessions/requests/<int:request_id>/cancel", methods=["POST"])
@token_required
def cancel_concession_request_route(current_user, request_id):
    """Cancel (revoke) an approved concession: the amount goes back on the fee as due.
    Needs delete on Approve Concession, access to the request's branch and a reason."""
    data = request.get_json(silent=True) or {}
    try:
        payload = cancel_concession_request_locked(
            current_user=current_user,
            request_id=request_id,
            cancel_reason=data.get("cancel_reason") or data.get("reason") or "",
        )
        return jsonify(payload), 200
    except FeeTransactionError as exc:
        return _error_response(exc)
    except Exception as e:
        return _unexpected_error(e)
