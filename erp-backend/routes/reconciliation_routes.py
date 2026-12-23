"""Cash reconciliation dashboard: month-wise cash ledger and day-by-day details.

Both views read the same cash ledger as the remittance screen
(routes.remittance_routes.build_cash_ledger), so the closing balance here always
equals the remittance screen's cash in hand for the same branch and year.

Cancelled receipts stay visible: the receipt remains as cash collected on its
payment date and the cancellation is a separate credit on the day it was
cancelled, with who cancelled it, when and why.
"""
from datetime import date, datetime
from decimal import Decimal

from flask import Blueprint, current_app, jsonify, request

from extensions import to_local_time
from helpers import has_permission, skip_scoping, token_required
from routes.remittance_routes import (
    MONTH_LABELS,
    _effective_payment_date,
    _money,
    build_cash_ledger,
    resolve_requested_branches,
    usernames_for,
)

bp = Blueprint('reconciliation_routes', __name__)

ZERO = Decimal("0")


def _requested_scope(current_user):
    """(branches, academic_year, error) for a dashboard request."""
    academic_year = request.args.get("academic_year") or request.headers.get("X-Academic-Year")
    branch_val = (
        request.args.get("branch_id")
        or request.args.get("branch")
        or request.headers.get("X-Branch")
    )
    branches, error = resolve_requested_branches(current_user, branch_val)
    return branches, academic_year, error


def _student_name(p):
    if p is not None and p.student:
        return f"{p.student.first_name or ''} {p.student.last_name or ''}".strip() or "Unknown"
    return "Unknown"


def _fee_desc(p):
    return f"{p.fee_type or 'Fee'} {p.installment_name or ''}".strip()


def _fy_months(fy_start):
    y = fy_start.year
    return [(y, m) for m in range(4, 13)] + [(y + 1, m) for m in range(1, 4)]


@bp.route("/api/reports/reconciliation/month-wise", methods=["GET"])
@token_required
def month_wise(current_user):
    if not has_permission(current_user, "fees.fee.reconciliation-dashboard", "read"):
        return jsonify({"message": "Permission denied"}), 403

    branches, academic_year, error = _requested_scope(current_user)
    if error:
        return error

    try:
        with skip_scoping():
            ledger = build_cash_ledger(branches, academic_year)

            fy_start, fy_end, ay = ledger["fy_start"], ledger["fy_end"], ledger["academic_year"]
            collected, cancelled, cancelled_count, remitted = {}, {}, {}, {}
            for p in ledger["fy_payments"]:
                d = _effective_payment_date(p, fy_start, fy_end, ay)
                key = (d.year, d.month)
                collected[key] = collected.get(key, ZERO) + Decimal(str(p.amount_paid or 0))
            for c in ledger["fy_cancellations"]:
                key = (c["date"].year, c["date"].month)
                cancelled[key] = cancelled.get(key, ZERO) + c["amount"]
                cancelled_count[key] = cancelled_count.get(key, 0) + 1
            for r in ledger["fy_remittances"]:
                key = (r.business_date.year, r.business_date.month)
                remitted[key] = remitted.get(key, ZERO) + Decimal(str(r.deposit_amount or 0))

        running = ledger["opening_balance"]
        result = [{
            "particulars": "Opening Balance",
            "debit": 0.0,
            "credit": 0.0,
            "remitted_credit": 0.0,
            "cancelled_credit": 0.0,
            "cash_collected": 0.0,
            "cancelled_amount": 0.0,
            "cancelled_count": 0,
            "net_collection": 0.0,
            "remitted_amount": 0.0,
            "cash_in_hand": _money(running),
            "balance": _money(running),
            "is_opening": True,
        }]
        for yr, mn in _fy_months(fy_start):
            debit = collected.get((yr, mn), ZERO)
            cancelled_credit = cancelled.get((yr, mn), ZERO)
            remitted_credit = remitted.get((yr, mn), ZERO)
            running = running + debit - cancelled_credit - remitted_credit
            result.append({
                "particulars": f"{MONTH_LABELS[mn - 1]}-{yr}",
                "debit": _money(debit),
                "credit": _money(remitted_credit + cancelled_credit),
                "remitted_credit": _money(remitted_credit),
                "cancelled_credit": _money(cancelled_credit),
                "cash_collected": _money(debit),
                "cancelled_amount": _money(cancelled_credit),
                "cancelled_count": cancelled_count.get((yr, mn), 0),
                "net_collection": _money(debit - cancelled_credit),
                "remitted_amount": _money(remitted_credit),
                "cash_in_hand": _money(running),
                "balance": _money(running),
                "is_opening": False,
            })
        return jsonify(result), 200
    except Exception:
        current_app.logger.exception("Error in reconciliation month wise")
        return jsonify({"error": "Could not build the month-wise cash ledger. Contact the administrator."}), 500


@bp.route("/api/reports/reconciliation/details", methods=["GET"])
@token_required
def details(current_user):
    if not has_permission(current_user, "fees.fee.reconciliation-dashboard", "read"):
        return jsonify({"message": "Permission denied"}), 403

    branches, academic_year, error = _requested_scope(current_user)
    if error:
        return error
    month_filter = request.args.get("month")

    try:
        with skip_scoping():
            ledger = build_cash_ledger(branches, academic_year)
            fy_start, fy_end, ay = ledger["fy_start"], ledger["fy_end"], ledger["academic_year"]
            opening_balance = ledger["opening_balance"]

            cancel_by_pid = {c["payment"].id: c for c in ledger["cancellations"]}
            users = usernames_for([c["by_id"] for c in ledger["cancellations"]])

            def _cancel_fields(c):
                """Who cancelled, when and why (None values when the row is not cancelled)."""
                if not c:
                    return {
                        "is_cancelled_receipt": False,
                        "cancelled_by": None,
                        "cancelled_by_name": None,
                        "cancelled_at": None,
                        "cancel_reason": None,
                        "cancelled_amount": 0.0,
                        "is_legacy_cancellation": False,
                    }
                by_id = c["by_id"]
                return {
                    "is_cancelled_receipt": True,
                    "cancelled_by": by_id,
                    "cancelled_by_name": users.get(by_id) if by_id else None,
                    "cancelled_at": c["at"].strftime("%Y-%m-%d %H:%M") if c["at"] else None,
                    "cancel_reason": c["reason"] or "No reason provided",
                    "cancelled_amount": _money(c["amount"]),
                    "is_legacy_cancellation": c["is_legacy"],
                }

            def _sort_dt(dt_val, fallback_d):
                if dt_val:
                    local_dt = to_local_time(dt_val)
                    if local_dt:
                        return local_dt.replace(tzinfo=None)
                return datetime.combine(fallback_d, datetime.min.time())

            combined = []
            for p in ledger["fy_payments"]:
                c = cancel_by_pid.get(p.id)
                sort_date = _effective_payment_date(p, fy_start, fy_end, ay)
                cancel_suffix = ""
                if c:
                    cancel_suffix = f" [Cancelled on {c['date'].strftime('%d %b %Y')}]"
                combined.append({
                    "date_obj": sort_date,
                    "created_at": _sort_dt(p.created_at, sort_date),
                    "date": p.payment_date.strftime("%Y-%m-%d") if p.payment_date else "",
                    "date_formatted": p.payment_date.strftime("%d %b %Y") if p.payment_date else "Undated (Legacy)",
                    "is_undated_legacy": p.payment_date is None,
                    "voucher_no": p.receipt_no or f"RCP-{p.id}",
                    "voucher_type": "Fee Receipt",
                    "ledger_type": "Student Fee",
                    "ledger_head": _fee_desc(p) or "Fee Collection",
                    "narration": f"Cash fee received from {_student_name(p)} (Cls: {p.class_name or ''}){cancel_suffix}",
                    "debit": _money(p.amount_paid),
                    "credit": 0.0,
                    "is_opening": False,
                    "is_cancelled_entry": False,
                    "payment_id": p.id,
                    "receipt_no": p.receipt_no,
                    "student_name": _student_name(p),
                    "admission_no": p.student.admission_no if p.student else "",
                    "branch": p.branch,
                    **_cancel_fields(c),
                })

            for c in ledger["fy_cancellations"]:
                p = c["payment"]
                when = c["at"] or datetime.combine(c["date"], datetime.max.time())
                orig_date_str = p.payment_date.strftime("%d %b %Y") if p.payment_date else ""
                combined.append({
                    "date_obj": c["date"],
                    "created_at": when,
                    "date": c["date"].strftime("%Y-%m-%d"),
                    "date_formatted": c["date"].strftime("%d %b %Y"),
                    "is_undated_legacy": False,
                    "voucher_no": p.receipt_no or f"RCP-{p.id}",
                    "voucher_type": "Receipt Cancelled",
                    "ledger_type": "Fee Reversal",
                    "ledger_head": f"{_fee_desc(p) or 'Fee Collection'} (Cancelled)",
                    "narration": (
                        f"Cancelled cash receipt of {_student_name(p)} (Paid: {orig_date_str}) "
                        f"— Reason: {c['reason'] or 'No reason provided'}"
                    ),
                    "debit": 0.0,
                    "credit": _money(c["amount"]),
                    "is_opening": False,
                    "is_cancelled_entry": True,
                    "payment_id": p.id,
                    "receipt_no": p.receipt_no,
                    "student_name": _student_name(p),
                    "admission_no": p.student.admission_no if p.student else "",
                    "branch": p.branch,
                    "original_payment_date": p.payment_date.strftime("%Y-%m-%d") if p.payment_date else "",
                    **_cancel_fields(c),
                })

            for r in ledger["fy_remittances"]:
                is_bank = (r.deposit_type or 'Corporate Office') == 'Bank'
                ref = f"Ref: {r.reference_no}" if r.reference_no else ""
                if is_bank:
                    bank = f"{r.bank_name or ''} {r.account_number or ''}".strip()
                    n_text = f"Bank Deposit ({r.status}) - {bank} {ref}".strip()
                else:
                    n_text = (
                        f"Corporate Office Deposit ({r.status}) {('- ' + ref) if ref else ''} "
                        f"{('- ' + r.remarks) if r.remarks else ''}"
                    ).strip()

                cancelled_linked = sorted({
                    rc.fee_payment.receipt_no
                    for rc in (r.receipts or [])
                    if rc.fee_payment and rc.fee_payment.status == 'I' and rc.fee_payment.receipt_no
                })
                if cancelled_linked:
                    n_text = f"{n_text} [Linked receipt(s) cancelled: {', '.join(cancelled_linked)}]"

                combined.append({
                    "date_obj": r.business_date,
                    "created_at": _sort_dt(r.created_at, r.business_date),
                    "date": r.business_date.strftime("%Y-%m-%d"),
                    "date_formatted": r.business_date.strftime("%d %b %Y"),
                    "is_undated_legacy": False,
                    "voucher_no": r.remittance_no or f"REM-{r.id}",
                    "voucher_type": "Remittance Deposit",
                    "ledger_type": "Bank / Corporate",
                    "ledger_head": "Bank Deposit" if is_bank else "Corporate Office Deposit",
                    "narration": n_text,
                    "debit": 0.0,
                    "credit": _money(r.deposit_amount),
                    "is_opening": False,
                    "is_cancelled_entry": False,
                    "remittance_id": r.id,
                    "remittance_status": r.status,
                    "linked_cancelled_receipts": cancelled_linked,
                    **_cancel_fields(None),
                })

        combined.sort(key=lambda x: (x["date_obj"], x["created_at"]))

        running = opening_balance
        for item in combined:
            running = running + Decimal(str(item["debit"])) - Decimal(str(item["credit"]))
            item["cash_in_hand"] = _money(running)

        def _strip(item):
            return {k: v for k, v in item.items() if k not in ("date_obj", "created_at")}

        if month_filter and month_filter != 'All' and '-' in month_filter:
            m_str, y_str = month_filter.split('-', 1)
            try:
                y_int = int(y_str)
                m_int = datetime.strptime(m_str, "%b").month
            except ValueError:
                y_int, m_int = None, None

            if y_int and m_int:
                month_start = date(y_int, m_int, 1)
                brought_forward = opening_balance
                filtered = []
                for item in combined:
                    d = item["date_obj"]
                    if d < month_start:
                        brought_forward = Decimal(str(item["cash_in_hand"]))
                    elif d.year == y_int and d.month == m_int:
                        filtered.append(_strip(item))
                opening_row = {
                    "date": month_start.strftime("%Y-%m-%d"),
                    "date_formatted": f"01 {m_str} {y_str}",
                    "voucher_no": "-",
                    "voucher_type": "Opening Balance",
                    "ledger_type": "-",
                    "ledger_head": f"Opening Balance ({month_filter})",
                    "narration": f"Brought forward cash balance for {month_filter}",
                    "debit": 0.0,
                    "credit": 0.0,
                    "cash_in_hand": _money(brought_forward),
                    "is_opening": True,
                    "is_cancelled_entry": False,
                }
                return jsonify([opening_row] + filtered), 200

        fy_opening_row = {
            "date": fy_start.strftime("%Y-%m-%d"),
            "date_formatted": fy_start.strftime("%d %b %Y"),
            "voucher_no": "-",
            "voucher_type": "Opening Balance",
            "ledger_type": "-",
            "ledger_head": f"FY Opening Balance ({ay})",
            "narration": "Brought forward balance before fiscal year start",
            "debit": 0.0,
            "credit": 0.0,
            "cash_in_hand": _money(opening_balance),
            "is_opening": True,
            "is_cancelled_entry": False,
        }
        return jsonify([fy_opening_row] + [_strip(i) for i in combined]), 200
    except Exception:
        current_app.logger.exception("Error in reconciliation details")
        return jsonify({"error": "Could not build the cash ledger details. Contact the administrator."}), 500
