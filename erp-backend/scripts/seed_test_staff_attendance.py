"""
TEST DATA ONLY: staff and two months of staff attendance for the seeded test
database, so the HR attendance screens have something to show.

    python scripts/seed_test_staff_attendance.py

Safe to run again: it does nothing when the test staff already exist.
One staff member has the code 'hifz_cashier', so that test login sees
"my attendance".
"""
import os
import random
import sys
from datetime import date, datetime, time, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

STAFF = [
    ("hifz_cashier", "Imran", "Qureshi", "Accounts", "Accountant", "MALE"),
    ("MSHA-T001", "Abdul", "Rahman", "Hifz", "Hifz Teacher", "MALE"),
    ("MSHA-T002", "Mohammed", "Yusuf", "Hifz", "Hifz Teacher", "MALE"),
    ("MSHA-T003", "Fatima", "Begum", "Academics", "Teacher", "FEMALE"),
    ("MSHA-T004", "Ayesha", "Siddiqua", "Academics", "Teacher", "FEMALE"),
    ("MSHA-T005", "Syed", "Hameed", "Hifz", "Senior Hifz Teacher", "MALE"),
    ("MSHA-T006", "Zainab", "Khatoon", "Academics", "Teacher", "FEMALE"),
    ("MSHA-A001", "Khalid", "Ansari", "Administration", "Office Assistant", "MALE"),
    ("MSHA-A002", "Rukhsana", "Parveen", "Administration", "Receptionist", "FEMALE"),
    ("MSHA-S001", "Salman", "Shaikh", "Support", "Attender", "MALE"),
    ("MSHA-T007", "Bilal", "Ahmed", "Hifz", "Hifz Teacher", "MALE"),
    ("MSHA-T008", "Nazia", "Tabassum", "Academics", "Teacher", "FEMALE"),
]


def main():
    from app import create_app
    from extensions import db
    from models import (AttendanceHead, Branch, DepartmentMaster, DesignationMaster, School, StaffMaster)

    app = create_app()
    with app.app_context():
        school = School.query.filter_by(school_code="MSHA").first()
        if school is None:
            raise SystemExit("Test school MSHA not found: run seed_test_data.py first.")
        if StaffMaster.query.filter_by(school_id=school.id, staff_code="MSHA-T001").first():
            print("Test staff already exist; nothing to do.")
            return
        branches = Branch.query.filter_by(school_id=school.id).order_by(Branch.id).all()
        rng = random.Random(7)
        departments, designations, staff_rows = {}, {}, []
        for index, (code, first, last, dept, desig, gender) in enumerate(STAFF):
            if dept not in departments:
                d = DepartmentMaster(school_id=school.id, department_code=dept[:6].upper(), department_name=dept)
                db.session.add(d); db.session.flush()
                departments[dept] = d
            if desig not in designations:
                g = DesignationMaster(school_id=school.id, department_id=departments[dept].id,
                                      designation_code=("".join(w[0] for w in desig.split()) + str(len(designations))).upper(),
                                      designation_name=desig)
                db.session.add(g); db.session.flush()
                designations[desig] = g
            s = StaffMaster(school_id=school.id, branch_id=branches[index % len(branches)].id,
                            department_id=departments[dept].id, designation_id=designations[desig].id,
                            staff_code=code, employee_id=code, first_name=first, last_name=last,
                            display_name=f"{first} {last}", gender=gender,
                            joining_date=date(2025, 6, 1), employment_type="PERMANENT")
            db.session.add(s); db.session.flush()
            staff_rows.append(s)

        today = date.today()
        start = date(today.year, today.month, 1) - timedelta(days=1)
        start = date(start.year, start.month, 1)          # first day of last month
        holidays = {date(start.year, start.month, 14)}
        count = 0
        for n, s in enumerate(staff_rows):
            punctual = rng.random()                        # each person has their own habits
            day = start
            while day <= today:
                values = dict(staff_id=s.id, employee_id=s.employee_id, attendance_date=day, source="PAYTIME")
                roll = rng.random()
                if day.weekday() == 4:                     # Friday off
                    values.update(attendance_status="WEEK_OFF")
                elif day in holidays:
                    values.update(attendance_status="HOLIDAY")
                elif roll < 0.05 + 0.06 * (1 - punctual):
                    values.update(attendance_status="ABSENT")
                elif roll < 0.10 + 0.06 * (1 - punctual):
                    values.update(attendance_status="LEAVE")
                else:
                    late = rng.random() < 0.10 + 0.35 * (1 - punctual)
                    minutes_in = 8 * 60 + 30 + (rng.randint(6, 55) if late else rng.randint(-25, 0))
                    half = rng.random() < 0.05
                    minutes_out = minutes_in + (rng.randint(200, 260) if half else rng.randint(465, 540))
                    first_in = datetime.combine(day, time(minutes_in // 60, minutes_in % 60))
                    still_in = day == today and n % 3 == 0
                    values.update(
                        attendance_status="HALF_DAY" if half else "PRESENT", first_in=first_in,
                        last_out=None if still_in else datetime.combine(day, time(minutes_out // 60, minutes_out % 60)),
                        working_minutes=0 if still_in else minutes_out - minutes_in,
                        late_minutes=max(0, minutes_in - (8 * 60 + 30)) if late else 0)
                db.session.execute(AttendanceHead.__table__.insert().values(**values))
                count += 1
                day += timedelta(days=1)
        db.session.commit()
        print(f"Added {len(staff_rows)} test staff and {count} attendance days ({start} to {today}).")


if __name__ == "__main__":
    main()
