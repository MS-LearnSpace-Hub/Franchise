import re
from extensions import db
from models import BranchYearSequence, Branch, OrgMaster
from datetime import datetime

class SequenceService:
    
    @staticmethod
    def resolve_branch_id(branch_identifier):
        """
        Resolves a branch identifier (name or code) to its DB ID.
        Returns ID or None.
        """
        if isinstance(branch_identifier, int):
            return branch_identifier
            
        branch = Branch.query.filter(
            (Branch.branch_code == branch_identifier) | 
            (Branch.branch_name == branch_identifier)
        ).first()
        
        return branch.id if branch else None

    @staticmethod
    def resolve_academic_year_id(year_code):
        """
        Resolves an academic year code (e.g. '2025-2026') to its OrgMaster ID.
        Returns ID or None.
        """
        if isinstance(year_code, int):
            return year_code
            
        ay = OrgMaster.query.filter_by(
            master_type='ACADEMIC_YEAR',
            code=year_code
        ).first()
        
        return ay.id if ay else None

    @staticmethod
    def get_or_create_sequence(branch_id, academic_year_id, user_id=None):
        """
        Ensures a sequence row exists for the given Branch/Year.
        If not, creates it with default prefixes.
        THIS IS NOT LOCKED. Use inside transaction or careful context.
        """
        from helpers import skip_scoping
        from sqlalchemy.exc import IntegrityError

        with skip_scoping():
            seq = db.session.query(BranchYearSequence).with_for_update().filter_by(
                branch_id=branch_id,
                academic_year_id=academic_year_id
            ).first()
            
            if not seq:
                try:
                    with db.session.begin_nested():
                        branch = Branch.query.get(branch_id)
                        adm_prefix = branch.branch_code if branch else "GEN"
                        rec_prefix = branch.branch_code if branch else "REC"
                        
                        seq = BranchYearSequence(
                            branch_id=branch_id,
                            academic_year_id=academic_year_id,
                            admission_prefix=adm_prefix,
                            receipt_prefix=rec_prefix,
                            remittance_prefix="REM",
                            last_admission_no=0,
                            last_receipt_no=0,
                            last_remittance_no=0,
                            created_by=user_id,
                            updated_by=user_id
                        )
                        db.session.add(seq)
                        db.session.flush()
                except IntegrityError:
                    # Catch race conditions where another thread created the sequence simultaneously
                    seq = db.session.query(BranchYearSequence).with_for_update().filter_by(
                        branch_id=branch_id, 
                        academic_year_id=academic_year_id
                    ).first()
                
            return seq

    @staticmethod
    def _get_locked_sequence(branch_id, academic_year_id):
        """
        Fetches the sequence row with ROW-LEVEL LOCKING.
        Must be called inside an active transaction.
        """
        from helpers import skip_scoping
        with skip_scoping():
            return db.session.query(BranchYearSequence).with_for_update().filter_by(
                branch_id=branch_id, 
                academic_year_id=academic_year_id
            ).first()

    @staticmethod
    def generate_admission_number(branch_id, academic_year_id):
        """
        Generates next Admission Number: {Prefix}{0000} (e.g. HATC0152)
        """
        seq = SequenceService._get_locked_sequence(branch_id, academic_year_id)
        
        if not seq:
            # Fallback: Create if not exists (though ideally should exist)
            # CAUTION: get_or_create_sequence does FLUSH. 
            # If we are in existing transaction, this is fine.
            # But we can't lock what doesn't exist.
            # So we create, then lock? Or just use the new one (which is implicitly locked by insert in this txn).
            seq = SequenceService.get_or_create_sequence(branch_id, academic_year_id)
        
        seq.last_admission_no += 1
        return f"{seq.admission_prefix}{seq.last_admission_no:04d}"

    @staticmethod
    def _format_receipt_academic_year(year_code):
        """Format '2026-2027' or '2026-27' as '26' for receipt numbers."""
        parts = [p.strip() for p in str(year_code or "").split("-") if p.strip()]
        if parts and parts[0].isdigit():
            return parts[0][-2:].zfill(2)
        match = re.search(r"(\d{2,4})", str(year_code or ""))
        if match:
            return match.group(1)[-2:].zfill(2)
        return str(year_code or "").strip()

    # Highest value the receipt counter may take (the column is a signed 32-bit integer).
    MAX_RECEIPT_COUNTER = 2_000_000_000

    @staticmethod
    def generate_receipt_number(branch_id, academic_year_id, include_prefix=True):
        """
        Generates the next Fee Receipt Number as
        YY + BranchCode + Sequence (e.g. 26HAVCB20, 26HAVCB101, 27HAVCB1).

        Branch codes are unique across schools, so the number is unique across
        the whole application. Receipts issued before this format ("01", "02")
        keep their numbers; the counter simply continues after the highest
        number already used by this branch in this academic year.
        """
        from helpers import skip_scoping
        from models import FeePayment, FeeReceiptTransaction

        seq = SequenceService._get_locked_sequence(branch_id, academic_year_id)
        if not seq:
            SequenceService.get_or_create_sequence(branch_id, academic_year_id)
            seq = SequenceService._get_locked_sequence(branch_id, academic_year_id)
            if not seq:
                seq = SequenceService.get_or_create_sequence(branch_id, academic_year_id)

        branch = db.session.get(Branch, branch_id)
        ay = db.session.get(OrgMaster, academic_year_id)
        branch_code = branch.branch_code.strip() if branch and branch.branch_code else f"B{branch_id}"
        ay_code = ay.code.strip() if ay and ay.code else ""
        ay_short = SequenceService._format_receipt_academic_year(ay_code) if ay_code else "AY"

        max_existing = 0
        if ay_code:
            with skip_scoping():
                existing_rows = (
                    db.session.query(FeeReceiptTransaction.receipt_no)
                    .filter(
                        FeeReceiptTransaction.branch_id == branch_id,
                        FeeReceiptTransaction.academic_year == ay_code,
                        FeeReceiptTransaction.receipt_no.isnot(None),
                    )
                    .all()
                )
                # Older rows may carry only the branch name snapshot, so match on
                # the branch id first and fall back to the name for this school.
                legacy_filter = FeePayment.branch_id == branch_id
                if branch is not None and branch.branch_name:
                    name_match = (FeePayment.branch_id.is_(None)) & (FeePayment.branch == branch.branch_name)
                    if branch.school_id is not None:
                        name_match = name_match & (
                            (FeePayment.school_id == branch.school_id) | (FeePayment.school_id.is_(None))
                        )
                    legacy_filter = legacy_filter | name_match
                existing_rows.extend(
                    db.session.query(FeePayment.receipt_no)
                    .filter(
                        FeePayment.academic_year == ay_code,
                        legacy_filter,
                        FeePayment.receipt_no.isnot(None),
                    )
                    .distinct()
                    .all()
                )
            prefix = f"{ay_short}{branch_code}"
            for (r_no,) in existing_rows:
                text_no = str(r_no).strip()
                # A receipt already in the new format carries the year and the
                # branch code in front. Take them off first: when the branch code
                # is itself digits ("26" + "6129" + "7"), reading the trailing
                # digits would return the whole number instead of the counter.
                if text_no.startswith(prefix) and text_no[len(prefix):].isdigit():
                    number = int(text_no[len(prefix):])
                else:
                    match = re.search(r"(\d+)$", text_no)
                    if not match:
                        continue
                    number = int(match.group(1))
                # The counter column is a 32-bit integer; a number that cannot be
                # a counter must never be carried into it.
                if number >= SequenceService.MAX_RECEIPT_COUNTER:
                    continue
                max_existing = max(max_existing, number)

        seq.last_receipt_no = max(seq.last_receipt_no or 0, max_existing) + 1
        return f"{ay_short}{branch_code}{seq.last_receipt_no}"

    @staticmethod
    def generate_remittance_number(branch_id, academic_year_id, academic_year_code=None):
        """
        Generates next Remittance Number: {Prefix}/{BranchId}/{AcademicYear}/{0000}
        (e.g. REM/1/2025-2026/0001) so the identifier scope matches the counter scope.
        """
        seq = SequenceService._get_locked_sequence(branch_id, academic_year_id)

        if not seq:
            seq = SequenceService.get_or_create_sequence(branch_id, academic_year_id)
            seq = SequenceService._get_locked_sequence(branch_id, academic_year_id) or seq

        if seq.last_remittance_no is None:
            seq.last_remittance_no = 0

        seq.last_remittance_no += 1
        prefix = seq.remittance_prefix or "REM"
        ay_label = academic_year_code
        if not ay_label:
            ay = OrgMaster.query.get(academic_year_id)
            ay_label = ay.code if ay else str(academic_year_id)
        return f"{prefix}/{branch_id}/{ay_label}/{seq.last_remittance_no:04d}"