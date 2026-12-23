"""
Turn concessions that existed BEFORE the approval workflow into history.

For every active StudentFee row that carries a concession which is not explained
by concession requests, one ConcessionRequest row is inserted:

    status = "Approved", is_legacy = True,
    requested_amount = approved_amount = the part of the fee's concession that
    no Approved request accounts for (for a fee with no request at all, that is
    simply the fee's current concession).

Rebates given on the payment screen AFTER the new fee ledger went live are not
old concessions: the receipt itself records them, so they are left out.

Fee rows that already have a legacy history row are skipped, so the script can
be run again safely. It NEVER changes a StudentFee or a payment amount: it only
inserts concession_requests rows.

Usage (from erp-backend):

    python scripts/backfill_concession_history.py                 # dry run: only prints
    python scripts/backfill_concession_history.py --apply --user-id 1
    python scripts/backfill_concession_history.py --school-id 3 --academic-year 2026-2027

requested_by is the user who created the fee row; when that is unknown (or the
user no longer exists) the --user-id value is used. Rows that have neither are
reported and skipped.
"""
from __future__ import annotations

import argparse
import os
import sys
from decimal import Decimal

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

LEGACY_TITLE = "Existing concession (before approval workflow)"


def backfill_concession_history(
    *,
    apply: bool = False,
    fallback_user_id: int | None = None,
    school_id: int | None = None,
    academic_year: str | None = None,
    log=print,
) -> dict:
    """Run inside a Flask app context. Returns counters; writes only when apply=True."""
    from sqlalchemy import func

    from extensions import db, get_now
    from models import Branch, ConcessionRequest, FeePayment, Student, StudentFee, User

    def money(value) -> Decimal:
        return Decimal(str(value or 0)).quantize(Decimal("0.01"))

    fallback_user = db.session.get(User, int(fallback_user_id)) if fallback_user_id else None
    if fallback_user_id and fallback_user is None:
        raise SystemExit(f"--user-id {fallback_user_id}: no such user.")

    q = (
        db.session.query(StudentFee, Student)
        .join(Student, Student.student_id == StudentFee.student_id)
        .filter(StudentFee.is_active == True, StudentFee.concession > 0)  # noqa: E712
    )
    if school_id is not None:
        q = q.filter(Student.school_id == int(school_id))
    if academic_year:
        q = q.filter(StudentFee.academic_year == academic_year)
    rows = q.order_by(StudentFee.id.asc()).all()

    sf_ids = [sf.id for sf, _ in rows]
    approved_by_sf: dict[int, Decimal] = {}
    has_legacy: set[int] = set()
    rebate_by_sf: dict[int, Decimal] = {}
    for start in range(0, len(sf_ids), 500):
        chunk = sf_ids[start:start + 500]
        for sf_id, total in (
            db.session.query(
                ConcessionRequest.student_fee_id,
                func.coalesce(func.sum(ConcessionRequest.approved_amount), 0),
            )
            .filter(ConcessionRequest.student_fee_id.in_(chunk), ConcessionRequest.status == "Approved")
            .group_by(ConcessionRequest.student_fee_id)
            .all()
        ):
            approved_by_sf[int(sf_id)] = money(total)
        for (sf_id,) in (
            db.session.query(ConcessionRequest.student_fee_id)
            .filter(ConcessionRequest.student_fee_id.in_(chunk), ConcessionRequest.is_legacy == True)  # noqa: E712
            .distinct()
            .all()
        ):
            has_legacy.add(int(sf_id))
        # Payment-time rebates that active receipts of the new ledger already record.
        for sf_id, total in (
            db.session.query(
                FeePayment.student_fee_id,
                func.coalesce(func.sum(FeePayment.txn_concession_amount), 0),
            )
            .filter(
                FeePayment.student_fee_id.in_(chunk),
                FeePayment.status == "A",
                FeePayment.concession_origin_status == "EXPLICIT_TXN",
            )
            .group_by(FeePayment.student_fee_id)
            .all()
        ):
            rebate_by_sf[int(sf_id)] = money(total)

    user_cache: dict[int, User | None] = {}
    branch_cache: dict[tuple, int | None] = {}

    def user_for(user_id):
        if not user_id:
            return None
        if user_id not in user_cache:
            user_cache[user_id] = db.session.get(User, int(user_id))
        return user_cache[user_id]

    def branch_id_of(student) -> int | None:
        if student.branch_id:
            return int(student.branch_id)
        key = (student.school_id, student.branch)
        if key not in branch_cache:
            found = None
            if student.branch:
                bq = Branch.query.filter(Branch.branch_name == student.branch)
                if student.school_id is not None:
                    bq = bq.filter(Branch.school_id == student.school_id)
                matches = bq.limit(2).all()
                # A name that matches more than one branch is not guessed.
                found = matches[0].id if len(matches) == 1 else None
            branch_cache[key] = found
        return branch_cache[key]

    stats = {
        "fees_with_concession": len(rows),
        "already_covered": 0,
        "skipped_no_user": 0,
        "to_insert": 0,
        "inserted": 0,
        "total_amount": Decimal("0.00"),
    }
    now = get_now()

    for sf, student in rows:
        concession = money(sf.concession)
        uncovered = (
            concession
            - approved_by_sf.get(sf.id, Decimal("0.00"))
            - rebate_by_sf.get(sf.id, Decimal("0.00"))
        )
        if sf.id in has_legacy or uncovered <= 0:
            stats["already_covered"] += 1
            continue

        requester = user_for(getattr(sf, "created_by", None)) or fallback_user
        if requester is None:
            stats["skipped_no_user"] += 1
            log(
                f"  SKIP fee {sf.id} (student {sf.student_id}): creator unknown; "
                "run again with --user-id to record it under that user."
            )
            continue

        stats["to_insert"] += 1
        stats["total_amount"] += uncovered
        log(
            f"  fee {sf.id} | student {sf.student_id} | {sf.academic_year} | {sf.month or 'One-Time'} "
            f"| concession {concession} -> history row of {uncovered} (requested_by {requester.username})"
        )
        if not apply:
            continue

        db.session.add(
            ConcessionRequest(
                student_id=sf.student_id,
                student_fee_id=sf.id,
                branch_id=branch_id_of(student),
                school_id=student.school_id,
                branch=(student.branch or "")[:50],
                academic_year=sf.academic_year or student.academic_year or "",
                concession_title=LEGACY_TITLE,
                requested_amount=uncovered,
                approved_amount=uncovered,
                status="Approved",
                is_legacy=True,
                remarks="Created by backfill_concession_history.py from the concession already on the fee.",
                requested_by=requester.user_id,
                requested_by_name=requester.username,
                requested_at=sf.created_at or now,
                approved_by=requester.user_id,
                approved_by_name=requester.username,
                approved_at=sf.created_at or now,
            )
        )
        stats["inserted"] += 1

    if apply:
        db.session.commit()
    else:
        db.session.rollback()
    return stats


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="Only print what would be inserted (default).")
    mode.add_argument("--apply", action="store_true", help="Insert the history rows.")
    parser.add_argument("--user-id", type=int, default=None, help="User recorded when the fee row's creator is unknown.")
    parser.add_argument("--school-id", type=int, default=None, help="Only this school.")
    parser.add_argument("--academic-year", default=None, help="Only this academic year, e.g. 2026-2027.")
    args = parser.parse_args()

    from app import create_app

    app = create_app()
    with app.app_context():
        print("APPLY: history rows will be inserted." if args.apply else "DRY RUN: nothing will be written.")
        stats = backfill_concession_history(
            apply=args.apply,
            fallback_user_id=args.user_id,
            school_id=args.school_id,
            academic_year=args.academic_year,
        )
        print("")
        print(f"Fee rows with a concession : {stats['fees_with_concession']}")
        print(f"Already have history       : {stats['already_covered']}")
        print(f"Skipped (no user)          : {stats['skipped_no_user']}")
        print(f"History rows {'inserted' if args.apply else 'to insert'}     : "
              f"{stats['inserted'] if args.apply else stats['to_insert']}")
        print(f"Total concession amount    : {stats['total_amount']}")
        if not args.apply:
            print("Run again with --apply to write them.")


if __name__ == "__main__":
    main()
