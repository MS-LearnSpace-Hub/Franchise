from models import db, AttendanceStaging, AttendanceHead, StaffMaster
from datetime import datetime
from sqlalchemy.orm import joinedload
from services.attendance.attendance_rules import calculate_attendance_status, calculate_working_minutes

def process_staging_records(batch_limit=5000):
    """
    Reads PENDING or RETRY records from AttendanceStaging and processes them into AttendanceHead.
    Processes newest dates first in bounded batches to avoid HTTP request timeouts.
    """
    records = (
        AttendanceStaging.query
        .filter(AttendanceStaging.status.in_(['PENDING', 'RETRY']))
        .order_by(AttendanceStaging.attendance_date.desc())
        .limit(batch_limit)
        .all()
    )
    if not records:
        return 0, 0

    processed_count = 0
    failed_count = 0

    # 1. Preload all staff + default_shift in a single query to avoid N+1 lazy loads
    all_staff = StaffMaster.query.options(joinedload(StaffMaster.default_shift)).all()
    staff_by_code = {str(s.staff_code).strip(): s for s in all_staff if s.staff_code}
    staff_by_bio = {str(s.biometric_id).strip(): s for s in all_staff if s.biometric_id}
    staff_by_emp_id = {str(s.employee_id).strip(): s for s in all_staff if s.employee_id}

    # 2. Preload existing AttendanceHead records for the relevant dates into an in-memory map
    unique_dates = {p.attendance_date for p in records if p.attendance_date}
    existing_heads = AttendanceHead.query.filter(AttendanceHead.attendance_date.in_(unique_dates)).all() if unique_dates else []
    heads_map = {(h.staff_id, h.attendance_date): h for h in existing_heads}

    # Since the staging data is already aggregated by date and employee, process them directly in memory
    for i, p in enumerate(records):
        try:
            emp_key = str(p.employee_id).strip() if p.employee_id else ''
            staff = staff_by_code.get(emp_key) or staff_by_bio.get(emp_key) or staff_by_emp_id.get(emp_key)

            if not staff:
                p.status = 'FAILED'
                p.error_message = f"Staff not found for code: {p.employee_id}"
                failed_count += 1
                continue

            # Extract First In and Last Out
            first_in = None
            last_out = None
            if p.first_in:
                first_in_time = p.first_in.time() if isinstance(p.first_in, datetime) else p.first_in
                first_in = datetime.combine(p.attendance_date, first_in_time)
            if p.last_out:
                last_out_time = p.last_out.time() if isinstance(p.last_out, datetime) else p.last_out
                last_out = datetime.combine(p.attendance_date, last_out_time)

            # Upsert AttendanceHead from in-memory heads_map
            head = heads_map.get((staff.id, p.attendance_date))

            working_mins = calculate_working_minutes(first_in, last_out) if first_in else 0
            status = calculate_attendance_status(first_in, last_out, staff.default_shift) if first_in else 'ABSENT'

            if not head:
                head = AttendanceHead(
                    staff_id=staff.id,
                    employee_id=p.employee_id,
                    attendance_date=p.attendance_date,
                    first_in=first_in,
                    last_out=last_out if first_in != last_out else None,
                    source='PAYTIME',
                    attendance_status=status,
                    working_minutes=working_mins
                )
                db.session.add(head)
                heads_map[(staff.id, p.attendance_date)] = head
            else:
                if not head.attendance_locked:
                    all_times = []
                    if first_in: all_times.append(first_in)
                    if last_out: all_times.append(last_out)
                    if head.first_in: all_times.append(head.first_in)
                    if head.last_out: all_times.append(head.last_out)

                    if all_times:
                        new_first_in = min(all_times)
                        new_last_out = max(all_times) if min(all_times) != max(all_times) else None
                        new_status = calculate_attendance_status(new_first_in, new_last_out, staff.default_shift)
                        new_working_mins = calculate_working_minutes(new_first_in, new_last_out)

                        if (
                            head.first_in != new_first_in
                            or head.last_out != new_last_out
                            or head.attendance_status != new_status
                            or head.working_minutes != new_working_mins
                            or head.source != 'PAYTIME'
                        ):
                            head.first_in = new_first_in
                            head.last_out = new_last_out
                            head.source = 'PAYTIME'
                            head.attendance_status = new_status
                            head.working_minutes = new_working_mins

                    if not head.employee_id:
                        head.employee_id = p.employee_id

            # Mark staging as PROCESSED
            p.status = 'PROCESSED'
            p.processed_at = datetime.utcnow()
            p.error_message = None
            processed_count += 1

        except Exception as e:
            p.status = 'RETRY'
            p.error_message = str(e)
            failed_count += 1

        # Periodic commit every 1000 records to keep memory and transaction log small
        if (i + 1) % 1000 == 0:
            try:
                db.session.commit()
            except Exception as e:
                db.session.rollback()
                failed_count += 1000
                processed_count -= 1000

    try:
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        
    return processed_count, failed_count
