# pyrefly: ignore [missing-import]
from flask import Blueprint, request, jsonify
from datetime import datetime
# pyrefly: ignore [missing-import]
import mysql.connector
# pyrefly: ignore [missing-import]
from mysql.connector import Error 
import os
import logging
from helpers import token_required, get_user_allowed_branches
from models import Branch, UserBranchAccess, ClassMaster
from grading import build_scales, find_scale, grade_for, TOTAL_LABELS

report_bp = Blueprint('report', __name__)
logger = logging.getLogger(__name__)


def _build_hifz_graph_for_report(student_id):
    """Hifz progress graph: expected vs actual paras by month (3-month steps
    up to 30 months). Empty list when the student's school has Hifz off or
    there is nothing to draw."""
    try:
        from routes.hifz_routes import get_graph_data_for_student
        graph = get_graph_data_for_student(student_id)
        expected = graph.get("expected", [])
        actual = graph.get("actual", [])
        if not expected and not actual:
            return [], None

        month_map = {m: {"month": m} for m in range(0, 31, 3)}
        for p in expected:
            month_map.setdefault(p["month"], {"month": p["month"]})["targetParas"] = p["paras"]
        for p in actual:
            month_map.setdefault(p["month"], {"month": p["month"]})["actualParas"] = p["paras"]
        target = {
            "name": graph.get("target_name") or "Hifz",
            "totalMonths": graph.get("total_months"),
            "totalParas": graph.get("total_paras"),
        }
        return sorted(month_map.values(), key=lambda x: x["month"]), target
    except Exception as e:
        logger.warning(f"Could not build Hifz graph for student_id={student_id}: {e}")
        return [], None


def resolve_branch_scope(current_user, requested_branch=None):
    """
    Returns (branch_filter, is_list)
    """
    allowed = get_user_allowed_branches(current_user)
    if allowed['is_unlimited']:
        if requested_branch in ("All", "All Branches", None):
            return None, False
        return requested_branch, False
    else:
        if requested_branch and requested_branch not in ("All", "All Branches") and requested_branch in allowed['names']:
            return requested_branch, False
        return list(allowed['names']), True


def ensure_student_branch_access(current_user, student_branch):
    if not student_branch:
        return False
    allowed = get_user_allowed_branches(current_user)
    if allowed['is_unlimited']:
        return True

    branch_obj = Branch.query.filter(
        (Branch.branch_code == student_branch) | (Branch.branch_name == student_branch)
    ).first()
    if branch_obj:
        return branch_obj.branch_name in allowed['names']
    return student_branch in allowed['names']

def get_db_connection():
    """Create database connection"""
    return mysql.connector.connect(
        host=os.getenv('DB_HOST', 'localhost'),
        database=os.getenv('DB_NAME'),
        user=os.getenv('DB_USER'),
        password=os.getenv('DB_PASSWORD'),
        port=int(os.getenv('DB_PORT', 3306))
    )
# ============== GET STUDENTS FOR DROPDOWN ==============
@report_bp.route('/api/students', methods=['GET'])
@token_required
def get_students(current_user):
    """Get students by branch, class, section for dropdown"""
    branch_filter, is_list = resolve_branch_scope(current_user, request.args.get('branch'))
    class_name = request.args.get('class')
    section = request.args.get('section')
    academic_year = request.args.get('academic_year')
    
    conn = None
    cursor = None
    
    try:
        conn = get_db_connection()
        cursor = conn.cursor(dictionary=True)
        
        query = """
            SELECT DISTINCT
                s.student_id as id,
                s.student_id,
                CONCAT(COALESCE(s.first_name, ''), ' ', COALESCE(s.last_name, '')) as name,
                CONCAT(COALESCE(s.first_name, ''), ' ', COALESCE(s.last_name, '')) as student_name,
                s.Fatherfirstname as father_name,
                COALESCE(sar.roll_number, s.Roll_Number) as roll_number,
                s.admission_no
            FROM students s
            LEFT JOIN student_academic_records sar 
                ON s.student_id = sar.student_id AND sar.academic_year = %s
            WHERE s.status = 'Active'
        """
        params = [academic_year]
        
        if branch_filter is not None:
            if is_list:
                placeholders = ", ".join(["%s"] * len(branch_filter))
                query += f" AND s.branch IN ({placeholders})"
                params.extend(branch_filter)
            else:
                query += " AND s.branch = %s"
                params.append(branch_filter)
        
        if class_name:
            query += " AND (sar.class = %s OR s.class = %s)"
            params.extend([class_name, class_name])
        
        if section:
            query += " AND (sar.section = %s OR s.section = %s)"
            params.extend([section, section])
        
        query += " ORDER BY COALESCE(sar.roll_number, s.Roll_Number)"
        
        cursor.execute(query, params)
        students = cursor.fetchall()
        
        return jsonify({'students': students})
        
    except Error as e:
        return jsonify({'error': str(e)}), 500
    finally:
        if cursor:
            cursor.close()
        if conn:
            conn.close()


# ============== GET COMPLETE STUDENT REPORT ==============
@report_bp.route('/api/report/student', methods=['GET'])
@token_required
def get_student_report(current_user):
    """Get complete student report data"""
    student_id = request.args.get('student_id')
    test_id = request.args.get('test_id')
    academic_year = request.args.get('academic_year')
    branch = request.args.get('branch')
    class_id = request.args.get('class_id')
    section = request.args.get('section')
    
    if not student_id or not test_id:
        return jsonify({'error': 'student_id and test_id are required'}), 400
    
    conn = None
    cursor = None
    
    try:
        conn = get_db_connection()
        cursor = conn.cursor(dictionary=True)
        
        # ========== 1. Get Student Details ==========
        student_query = """
            SELECT 
                s.student_id,
                CONCAT(COALESCE(s.first_name, ''), ' ', COALESCE(s.last_name, '')) as student_name,
                s.Fatherfirstname as father_name,
                s.branch as raw_branch,
                COALESCE(b.branch_code, s.branch) as branch_code,
                COALESCE(b.branch_name, s.branch) as branch_name,
                COALESCE(sar.class, s.class) as class_name,
                COALESCE(sar.section, s.section) as section,
                COALESCE(sar.roll_number, s.Roll_Number) as roll_number,
                s.admission_no,
                s.location
            FROM students s
            LEFT JOIN student_academic_records sar 
                ON s.student_id = sar.student_id AND sar.academic_year = %s
            LEFT JOIN branches b ON (s.branch = b.branch_code OR s.branch = b.branch_name)
            WHERE s.student_id = %s
        """
        cursor.execute(student_query, (academic_year, student_id))
        student = cursor.fetchone()
        
        if not student:
            return jsonify({'error': 'Student not found'}), 404
        if not ensure_student_branch_access(current_user, student.get('raw_branch') or student.get('branch_name')):
            return jsonify({'error': 'Unauthorized'}), 403
        
        # ========== 2. Get Test Details and class_test_id ==========
        # Input test_id is expected to be the test_type_id (e.g. 1 for FA-1, 2 for FA-2)
        test_query = """
            SELECT ct.id as class_test_id, tt.test_name, tt.id as test_type_id
            FROM class_test ct
            JOIN testtype tt ON ct.test_id = tt.id
            WHERE ct.test_id = %s 
              AND ct.class_id = %s 
              AND ct.academic_year = %s 
              AND ct.branch = %s
        """
        # ClassTest uses Branch Name (e.g. "Murad Nagar") typically.
        # We use the raw branch or resolved name.
        query_branch = student['branch_name'] if student else branch
        
        cursor.execute(test_query, (test_id, class_id, academic_year, query_branch))
        test = cursor.fetchone()
        
        if not test:
            # Try without branch restriction
            test_query_alt = """
                SELECT ct.id as class_test_id, tt.test_name, tt.id as test_type_id
                FROM class_test ct
                JOIN testtype tt ON ct.test_id = tt.id
                WHERE ct.test_id = %s 
                  AND ct.class_id = %s 
                  AND ct.academic_year = %s
                LIMIT 1
            """
            cursor.execute(test_query_alt, (test_id, class_id, academic_year))
            test = cursor.fetchone()
            
            if not test:
                logger.warning(
                    "Report lookup failed for test_id=%s class_id=%s academic_year=%s branch=%s",
                    test_id, class_id, academic_year, query_branch
                )
                return jsonify({'error': 'Test not found for this class'}), 404

        class_test_id = test['class_test_id']
        current_test_name = test['test_name']
        
        # ========== 3. Get All Grading Scales ==========
        grading_query = """
            SELECT gs.id, gs.scale_name, gs.total_marks, gsd.grade, gsd.min_marks, gsd.max_marks, gs.class_id,
                   gs.subject_id, gs.scale_for, gs.use_for_academic_total,
                   sm_s.subject_name AS scale_subject_name
            FROM grade_scales gs
            JOIN grade_scale_details gsd ON gs.id = gsd.grade_scale_id
            LEFT JOIN subjectmaster sm_s ON sm_s.id = gs.subject_id
            WHERE gs.academic_year = %s 
              AND gs.is_active = 1 
              AND gsd.is_active = 1
              AND gs.class_id = %s
            ORDER BY gs.total_marks, gsd.min_marks
        """
        cursor.execute(grading_query, (academic_year, class_id))
        grading_rows = cursor.fetchall()
        
        scales_list = build_scales(grading_rows)
        # Printed table uses class-default scales only; exceptions are added later
        grading_by_total = {}
        for row in grading_rows:
            if row.get('subject_id') is not None or (row.get('scale_for') or 'SUBJECT') != 'SUBJECT':
                continue
            total = row['total_marks']
            if total not in grading_by_total:
                grading_by_total[total] = []
            grading_by_total[total].append(row)
        
        # ========== 4. Get all subjects for this test with marks ==========
        subjects_query = """
            SELECT 
                sm.id as subject_id,
                sm.subject_name,
                sm.subject_name_urdu,
                sm.subject_type,
                cts.max_marks,
                cts.subject_order,
                stm.marks_obtained as secured_marks,
                COALESCE(stm.is_absent, 0) as is_absent
            FROM class_test_subjects cts
            JOIN subjectmaster sm ON cts.subject_id = sm.id
            LEFT JOIN student_marks stm ON stm.class_test_id = cts.class_test_id 
                AND stm.subject_id = sm.id 
                AND stm.student_id = %s
            LEFT JOIN studentsubjectassignment ssa ON ssa.student_id = %s 
                AND ssa.subject_id = sm.id 
                AND ssa.academic_year = %s
            WHERE cts.class_test_id = %s
              AND (ssa.status IS NULL OR ssa.status = 1)
            ORDER BY cts.subject_order
        """
        cursor.execute(subjects_query, (student_id, student_id, academic_year, class_test_id))
        subjects = cursor.fetchall()

        avg_query = """
            SELECT subject_id, AVG(marks_obtained) as class_avg
            FROM student_marks
            WHERE class_test_id = %s AND is_absent = 0
            GROUP BY subject_id
        """
        cursor.execute(avg_query, (class_test_id,))
        avg_rows = cursor.fetchall()
        avg_map = {row['subject_id']: round(float(row['class_avg'] or 0), 1) for row in avg_rows}
        for subject in subjects:
            subject['class_average'] = avg_map.get(subject['subject_id'], 0)
        
        # ========== Helper function to get grade ==========
        def get_grade(marks, max_marks, require_exact_scale=False, subject_id=None, scale_for='SUBJECT'):
            if require_exact_scale:
                if marks is None or max_marks is None or max_marks == 0:
                    return '-'
                return grade_for(find_scale(scales_list, max_marks, subject_id, scale_for), marks)
            if marks is None or max_marks is None or max_marks == 0:
                return '-'
            
            marks = float(marks)
            
            # Find the grading scale for this max_marks
            scale = grading_by_total.get(max_marks, [])
            
            if not scale:
                # If require_exact_scale is True, return '-' if no exact match
                if require_exact_scale:
                    return '-'
                    
                # Try to find closest scale
                closest_total = None
                for total in sorted(grading_by_total.keys()):
                    if total >= max_marks:
                        closest_total = total
                        break
                
                if closest_total:
                    scale = grading_by_total[closest_total]
                    # Proportionally adjust marks
                    marks = (marks / max_marks) * closest_total
                elif grading_by_total:
                    # We do not fallback anymore. User requested no grades if no scale.
                    return '-'
                else:
                    return '-'
            
            for grade_info in scale:
                if grade_info['min_marks'] <= marks <= grade_info['max_marks']:
                    return grade_info['grade']
            
            return '-'
        
        # ========== Separate Deeniyath and Academic subjects ==========
        Deeniyath_data = []
        academic_data = []
        colors = ['#4ade80', '#38bdf8', '#f472b6', '#facc15', '#a78bfa', '#fb923c', '#f87171', '#34d399']
        
        hifz_data = []
        hifz_total_marks = 0
        hifz_secured_marks = 0
        Deeniyath_total_marks = 0
        non_scholastic_data = []
        custom_sections = {}  # school's own categories: name -> rows (insertion order kept)
        ns_total_marks = 0
        ns_secured_marks = 0
        Deeniyath_secured_marks = 0
        academic_total_marks = 0
        academic_secured_marks = 0
        
        color_idx = 0
        for subject in subjects:
            is_absent = subject['is_absent'] == 1
            secured = 0 if is_absent else float(subject['secured_marks'] or 0)
            max_marks = subject['max_marks']
            # Use require_exact_scale=True to only show grades when exact scale exists
            # For absent students, grade should be '-', not 'AB'
            grade = '-' if is_absent else get_grade(secured, max_marks, require_exact_scale=True, subject_id=subject['subject_id'])
            percentage = 0 if max_marks == 0 else round((secured / max_marks) * 100)
            
            if subject['subject_type'] == 'Deeniyath':
                Deeniyath_total_marks += max_marks
                Deeniyath_secured_marks += secured
                Deeniyath_data.append({
        'subject': subject['subject_name'],
        'urduSubject': subject['subject_name_urdu'] or '',
        'totalMarks': max_marks,
        'securedMarks': 'AB' if is_absent else int(secured),
        'classMarks': int(subject['class_average']),
        'grade': grade,
        'subject_order': subject['subject_order'] or 0,   # ← ADD THIS LINE
    })
            elif subject['subject_type'] == 'Hifz':
                hifz_total_marks += max_marks
                hifz_secured_marks += secured
                hifz_data.append({
                    'subject': subject['subject_name'],
                    'urduSubject': subject['subject_name_urdu'] or '',
                    'totalMarks': max_marks,
                    'securedMarks': 'AB' if is_absent else int(secured),
                    'classMarks': int(subject['class_average']),
                    'grade': grade,
                    'subject_order': subject['subject_order'] or 0,
                })
            elif subject['subject_type'] == 'Non-Scholastic':
                ns_total_marks += max_marks
                ns_secured_marks += secured
                non_scholastic_data.append({
                    'subject': subject['subject_name'],
                    'urduSubject': subject['subject_name_urdu'] or '',
                    'totalMarks': max_marks,
                    'securedMarks': 'AB' if is_absent else int(secured),
                    'grade': grade,
                    'subject_order': subject['subject_order'] or 0,
                })
            elif subject['subject_type'] and subject['subject_type'] != 'Academic':
                # A category the school created itself: printed as its own section.
                custom_sections.setdefault(subject['subject_type'], []).append({
                    'subject': subject['subject_name'],
                    'urduSubject': subject['subject_name_urdu'] or '',
                    'totalMarks': max_marks,
                    'securedMarks': 'AB' if is_absent else int(secured),
                    '_secured': secured,
                    'grade': grade,
                    'subject_order': subject['subject_order'] or 0,
                })
            else:
                academic_total_marks += max_marks
                academic_secured_marks += secured
                academic_data.append({
                    'subject': subject['subject_name'],
                    'urduSubject': subject['subject_name_urdu'] or '',
                    'totalMarks': max_marks,
                    'securedMarks': 'AB' if is_absent else int(secured),  # Show 'AB' in marks column
                    'percentage': percentage,
                    'grade': grade,
                    'color': colors[color_idx % len(colors)],
                    'subject_order': subject['subject_order'] or 0,
                    
                })
                color_idx += 1
        
        # Add totals to Deeniyath data
        if Deeniyath_data:
            Deeniyath_grade = get_grade(Deeniyath_secured_marks, Deeniyath_total_marks, require_exact_scale=True, scale_for='DEENIYATH_TOTAL') if Deeniyath_total_marks > 0 else '-'
            Deeniyath_data.append({
                'subject': 'Total/Grade',
                'urduSubject': 'کل/گریڈ',
                'totalMarks': Deeniyath_total_marks,
                'securedMarks': int(Deeniyath_secured_marks),
                'classMarks': 0,
                'grade': Deeniyath_grade
            })
        
        # Add totals to Hifz data (own total scale: HIFZ_TOTAL)
        if hifz_data:
            hifz_grade = get_grade(hifz_secured_marks, hifz_total_marks, require_exact_scale=True, scale_for='HIFZ_TOTAL') if hifz_total_marks > 0 else '-'
            hifz_data.append({
                'subject': 'Total/Grade',
                'urduSubject': 'کل/گریڈ',
                'totalMarks': hifz_total_marks,
                'securedMarks': int(hifz_secured_marks),
                'classMarks': 0,
                'grade': hifz_grade
            })

        # Add totals to Non-Scholastic data (grade only, no percentage)
        if non_scholastic_data:
            ns_grade = get_grade(ns_secured_marks, ns_total_marks, require_exact_scale=True, scale_for='NON_SCHOLASTIC_TOTAL') if ns_total_marks > 0 else '-'
            non_scholastic_data.append({
                'subject': 'Total/Grade',
                'urduSubject': 'کل/گریڈ',
                'totalMarks': ns_total_marks,
                'securedMarks': int(ns_secured_marks),
                'grade': ns_grade,
                'percentage': round((ns_secured_marks / ns_total_marks) * 100) if ns_total_marks > 0 else 0
            })

        # School-created categories: one section each, with marks total and percentage
        custom_category_data = []
        for category_name, rows in custom_sections.items():
            c_total = sum(r['totalMarks'] or 0 for r in rows)
            c_secured = sum(r.pop('_secured') for r in rows)
            rows.append({
                'subject': 'Total/Grade',
                'urduSubject': 'کل/گریڈ',
                'totalMarks': c_total,
                'securedMarks': int(c_secured),
                'grade': '-',
                'percentage': round((c_secured / c_total) * 100) if c_total > 0 else 0,
            })
            custom_category_data.append({'category': category_name, 'rows': rows})

        # Add totals to academic data
        if academic_data:
            academic_percentage = round((academic_secured_marks / academic_total_marks) * 100) if academic_total_marks > 0 else 0
            # Grade comes from the scale ticked "Use for Academic Total".
            # The rounded percentage is looked up directly in its ranges (no conversion).
            academic_grade = '-'
            if academic_total_marks > 0:
                for row in grading_rows:
                    if row.get('use_for_academic_total') and row['min_marks'] <= academic_percentage <= row['max_marks']:
                        academic_grade = row['grade']
                        break
            academic_data.append({
                'subject': 'Total/Grade',
                'urduSubject': 'کل/گریڈ',
                'totalMarks': academic_total_marks,
                'securedMarks': int(academic_secured_marks),
                'percentage': academic_percentage,
                'grade': academic_grade,
                'color': '#6b7280'  # Gray color for total
            })
        
        # ========== 5. Get Attendance Data ==========
        # Check for mapped months first
        # We need the class_id from the student record or the input params. Using 'class_id' from earlier query logic.
        # But wait, class_id passed as arg might be empty if we rely on student's current class?
        # The 'class_id' arg to this function is used for filtering. If student is in class 6, we use '6'.
        # However, we resolved 'class_id' for the test earlier. Let's use that or the student's class.
        
        # In get_report_card: 
        # class_id variable comes from request.args. 
        # student variable has class_name (e.g. "6"). 
        # But we need integer ID for mapping? 
        # Looking at models, TestAttendanceMonth.class_id is Integer.
        # ClassMaster has id and class_name.
        # We need to resolve class_name to class_id if we don't have it.
        
        # Let's quickly fetch class_id if we only have class name
        resolved_class_id = class_id
        if not resolved_class_id and student:
             # Try to find class_id from student's class name
             # This requires a query. Or we can just use the input 'class_id' if guaranteed to be present.
             pass
             
        # Actually simplest is: the UI passes class_id. The report request has class_id.
        # If class_id is missing (searching by admission no?), we might have issues.
        # But standard flow has class_id.
        
        mapping_query = """
            SELECT month, year 
            FROM test_attendance_months 
            WHERE test_id = %s 
              AND academic_year = %s
              AND branch = %s
              AND class_id = %s
        """
        # Ensure we use the correct branch code from the student record
        # This avoids issues if the request param was Branch Name or mismatched
        mapping_branch = student['branch_code'] if student and 'branch_code' in student else branch
        
        cursor.execute(mapping_query, (test_id, academic_year, mapping_branch, class_id))
        mapped_months = cursor.fetchall()
        if not mapped_months:  
            # Return empty attendance data when no months are mapped  
            monthly_attendance = []  
            total_present = 0  
            total_absent = 0  
            total_days = 0  
        else:  
            # Sort mapped months chronologically
            mapped_months = sorted(mapped_months, key=lambda m: (int(m['year']), int(m['month'])))

            # Fetch all attendance records for the student across mapped months
            attendance_query = """  
                SELECT   
                    date,
                    status
                FROM attendance  
                WHERE student_id = %s AND academic_year = %s  
            """  
            att_params = [student_id, academic_year]  
          
            conditions = []  
            for m in mapped_months:  
                conditions.append(f"(MONTH(date) = {m['month']} AND YEAR(date) = {m['year']})")  
          
            if conditions:  
                attendance_query += " AND (" + " OR ".join(conditions) + ")"  
      
            cursor.execute(attendance_query, tuple(att_params))  
            attendance_records = cursor.fetchall()  

            # Resolve branch_id for holiday/weekoff check (matching Attendance Register calculation)
            branch_id = None
            try:
                b_code = student.get('branch_code') or student.get('raw_branch')
                b_name = student.get('branch_name')
                b_obj = Branch.query.filter(
                    (Branch.branch_code == b_code) | (Branch.branch_name == b_name) | (Branch.branch_name == b_code)
                ).first()
                if b_obj:
                    branch_id = b_obj.id
            except Exception as e:
                logger.warning(f"Could not resolve branch_id for working days: {e}")

            # Resolve class_id for holiday/weekoff check
            resolved_class_id = class_id
            try:
                if not resolved_class_id and student.get('class_name'):
                    cls = ClassMaster.query.filter_by(class_name=student.get('class_name')).first()
                    if cls:
                        resolved_class_id = cls.id
                elif resolved_class_id:
                    resolved_class_id = int(resolved_class_id)
            except Exception as e:
                logger.warning(f"Could not resolve class_id for working days: {e}")

            import calendar
            from datetime import date as dt_date
            from routes.config_routes import is_weekoff_or_holiday

            # Filter student records: SKIP ANY RECORD ON A DECLARED HOLIDAY OR WEEKOFF DATE
            valid_student_records = []
            for rec in attendance_records:
                rec_d = rec['date']
                if isinstance(rec_d, str):
                    rec_d = datetime.strptime(rec_d, '%Y-%m-%d').date()
                
                res = is_weekoff_or_holiday(rec_d, branch_id, academic_year, class_id=resolved_class_id)
                if res.get("is_weekoff") or res.get("is_holiday"):
                    continue
                valid_student_records.append({
                    'date': rec_d,
                    'status': rec['status'],
                    'month': rec_d.month,
                    'year': rec_d.year
                })

            monthly_attendance = []  
            total_present = 0  
            total_absent = 0  
            total_days = 0  

            # Standard month abbreviation map
            std_month_abbr = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

            for m in mapped_months:
                m_num = int(m['month'])
                y_num = int(m['year'])

                month_recs = [r for r in valid_student_records if r['month'] == m_num and r['year'] == y_num]
                valid_records_in_month = [r for r in month_recs if r['status'] in ('Present', 'Absent', 'Leave')]
                month_abbr = std_month_abbr[m_num] if 1 <= m_num <= 12 else f"M{m_num}"

                # If student has NO attendance records for this month (e.g. joined later, all days are '-'):
                if len(valid_records_in_month) == 0:
                    monthly_attendance.append({
                        'month': month_abbr,
                        'total': '-',
                        'present': '-',
                        'absent': '-'
                    })
                    continue

                present = sum(1 for r in valid_records_in_month if r['status'] == 'Present')
                recorded_absent = sum(1 for r in valid_records_in_month if r['status'] in ('Absent', 'Leave'))

                # Calendar Working Days: days in month minus holidays & weekly-offs (matching Attendance Register)
                calendar_working_days = 0
                try:
                    days_in_month = calendar.monthrange(y_num, m_num)[1]
                    blocked_count = 0
                    for day_num in range(1, days_in_month + 1):
                        d_obj = dt_date(y_num, m_num, day_num)
                        res = is_weekoff_or_holiday(d_obj, branch_id, academic_year, class_id=resolved_class_id)
                        if res.get("is_weekoff") or res.get("is_holiday"):
                            blocked_count += 1
                    calendar_working_days = days_in_month - blocked_count
                except Exception as e:
                    logger.warning(f"Error calculating calendar working days for {m_num}/{y_num}: {e}")

                month_total = calendar_working_days if calendar_working_days > 0 else (present + recorded_absent)
                month_total = max(month_total, present + recorded_absent)
                # Absent is month_total - present (ensures Present + Absent == Total Working Days)
                month_absent = max(recorded_absent, month_total - present) if month_total >= present else recorded_absent

                monthly_attendance.append({  
                    'month': month_abbr,  
                    'total': month_total,  
                    'present': present,  
                    'absent': month_absent  
                })  
                total_present += present  
                total_absent += month_absent  
                total_days += month_total
        
        # ========== 6. Get Student's Academic History ==========
        history_query = """
            SELECT 
                sar.academic_year,
                sar.class,
                sar.section,
                sar.roll_number,
                sar.is_promoted,
                DATE_FORMAT(sar.promoted_date, '%%Y-%%m-%%d') as promoted_date,
                DATE_FORMAT(sar.created_at, '%%Y-%%m-%%d') as enrolled_date
            FROM student_academic_records sar
            WHERE sar.student_id = %s
            ORDER BY sar.academic_year DESC
        """
        cursor.execute(history_query, (student_id,))
        academic_history = cursor.fetchall()
        
        # ========== 7. Get Historical Marks (Previous Years) ==========
        historical_performance = []
        for history in academic_history:
            hist_year = history['academic_year']
            hist_class = history['class']
            
            # Get marks for this academic year
            hist_marks_query = """
                SELECT 
                    tt.test_name,
                    sm.subject_name,
                    sm.subject_type,
                    cts.max_marks,
                    stm.marks_obtained,
                    stm.is_absent
                FROM student_marks stm
                JOIN class_test ct ON stm.class_test_id = ct.id
                JOIN testtype tt ON ct.test_id = tt.id
                JOIN subjectmaster sm ON stm.subject_id = sm.id
                JOIN class_test_subjects cts ON cts.class_test_id = ct.id AND cts.subject_id = sm.id
                WHERE stm.student_id = %s AND stm.academic_year = %s
                ORDER BY tt.display_order, cts.subject_order
            """
            cursor.execute(hist_marks_query, (student_id, hist_year))
            hist_marks = cursor.fetchall()
            
            if hist_marks:
                # Group by test
                tests_data = {}
                for mark in hist_marks:
                    test_name = mark['test_name']
                    if test_name not in tests_data:
                        tests_data[test_name] = {
                            'testName': test_name,
                            'subjects': [],
                            'totalMarks': 0,
                            'securedMarks': 0
                        }
                    
                    secured = 0 if mark['is_absent'] else float(mark['marks_obtained'] or 0)
                    max_marks = mark['max_marks']
                    
                    tests_data[test_name]['subjects'].append({
                        'subject': mark['subject_name'],
                        'type': mark['subject_type'],
                        'maxMarks': max_marks,
                        'securedMarks': int(secured),
                        'isAbsent': mark['is_absent'] == 1
                    })
                    tests_data[test_name]['totalMarks'] += max_marks
                    tests_data[test_name]['securedMarks'] += secured
                
                historical_performance.append({
                    'academicYear': hist_year,
                    'class': hist_class,
                    'section': history['section'],
                    'tests': list(tests_data.values())
                })
        
        # ========== Build Grading Scales for Display (one block per scale) ==========
        grading_scales = []
        scale_blocks = {}
        for row in grading_rows:
            # Group-total scales are not printed
            if (row.get('scale_for') or 'SUBJECT') != 'SUBJECT':
                continue
            key = (row['scale_name'], row['total_marks'])
            blk = scale_blocks.get(key)
            if blk is None:
                blk = {
                    'label': f"{row['scale_name']} ({row['total_marks']} marks)",
                    'grades': [],
                    'seen': set()
                }
                scale_blocks[key] = blk
                grading_scales.append(blk)
            if row.get('use_for_academic_total') and 'Academic Total' not in blk['label']:
                blk['label'] += ' (Academic Total)'
            gkey = (row['grade'], row['min_marks'], row['max_marks'])
            if gkey not in blk['seen']:
                blk['seen'].add(gkey)
                blk['grades'].append({
                    'grade': row['grade'],
                    'min': row['min_marks'],
                    'max': row['max_marks']
                })
        for blk in grading_scales:
            blk.pop('seen')
            blk['grades'].sort(key=lambda g: g['min'])
        # ========== Build Final Response ==========
        hifz_graph_points, hifz_graph_target = _build_hifz_graph_for_report(student_id)
        response = {
            'reportTitle': f"Performance Dashboard OF {current_test_name.upper()}",
            'student': {
                'studentName': student['student_name'].strip(),
                'fathersName': student['father_name'] or '',
                'classSection': f"{student['class_name']} {student['section'] or ''}".strip(),
                'groupRollNo': str(student['roll_number'] or ''),
                'branchName': student['branch_name'] or '',
                'academicYear': academic_year
            },
            'gradingScales': grading_scales,
            'DeeniyathData': Deeniyath_data,
            'hifzData': hifz_data,
            'academicPerformance': academic_data,
            'nonScholasticData': non_scholastic_data,
            'customCategoryData': custom_category_data,
            'attendance': {
                'monthly': monthly_attendance,
                'summary': {
                    'presentCount': total_present,
                    'presentPercentage': round((total_present / total_days) * 100, 1) if total_days > 0 else 0,
                    'absentCount': total_absent,
                    'absentPercentage': round((total_absent / total_days) * 100, 1) if total_days > 0 else 0,
                    'totalCount': total_days
                }
            },
            'DeeniyathTargetLevel': [],  # Keep empty as per requirement
            'hifzTargetLevel': hifz_graph_points,
            'hifzTarget': hifz_graph_target,
            'teacherRemark': '',     # Keep empty as per requirement
            'academicHistory': academic_history,
            'historicalPerformance': historical_performance
        }
        
        return jsonify(response)
        
    except Error as e:
        logger.exception("Database error while building student report")
        return jsonify({'error': str(e)}), 500
    except Exception as e:
        logger.exception("Unexpected error while building student report")
        return jsonify({'error': str(e)}), 500
    finally:
        if cursor:
            cursor.close()
        if conn:
            conn.close()


# ============== GET STUDENT HISTORY ACROSS YEARS ==============
@report_bp.route('/api/report/student/history', methods=['GET'])
@token_required
def get_student_history(current_user):
    """Get student's complete academic history across all years"""
    student_id = request.args.get('student_id')
    
    if not student_id:
        return jsonify({'error': 'student_id is required'}), 400
    
    conn = None
    cursor = None
    
    try:
        conn = get_db_connection()
        cursor = conn.cursor(dictionary=True)
        
        # Get student basic info
        student_query = """
            SELECT 
                s.student_id,
                CONCAT(COALESCE(s.first_name, ''), ' ', COALESCE(s.last_name, '')) as student_name,
                s.Fatherfirstname as father_name,
                s.admission_no,
                s.branch,
                s.location
            FROM students s
            WHERE s.student_id = %s
        """
        cursor.execute(student_query, (student_id,))
        student = cursor.fetchone()
        
        if not student:
            return jsonify({'error': 'Student not found'}), 404
        if not ensure_student_branch_access(current_user, student.get('branch')):
            return jsonify({'error': 'Unauthorized'}), 403
        
        # Get all academic records
        records_query = """
            SELECT 
                sar.academic_year,
                sar.class,
                sar.section,
                sar.roll_number,
                sar.is_promoted,
                DATE_FORMAT(sar.promoted_date, '%%Y-%%m-%%d') as promoted_date,
                DATE_FORMAT(sar.created_at, '%%Y-%%m-%%d') as enrolled_date
            FROM student_academic_records sar
            WHERE sar.student_id = %s
            ORDER BY sar.academic_year
        """
        cursor.execute(records_query, (student_id,))
        records = cursor.fetchall()
        
        # Get all marks grouped by year
        all_years_data = []
        
        for record in records:
            year = record['academic_year']
            
            # Get all tests for this year
            tests_query = """
                SELECT DISTINCT
                    ct.id as class_test_id,
                    tt.test_name,
                    tt.display_order
                FROM student_marks stm
                JOIN class_test ct ON stm.class_test_id = ct.id
                JOIN testtype tt ON ct.test_id = tt.id
                WHERE stm.student_id = %s AND stm.academic_year = %s
                ORDER BY tt.display_order
            """
            cursor.execute(tests_query, (student_id, year))
            tests = cursor.fetchall()
            
            year_tests = []
            for test in tests:
                # Get subjects and marks for this test
                marks_query = """
                    SELECT 
                        sm.subject_name,
                        sm.subject_type,
                        sm.subject_name_urdu,
                        cts.max_marks,
                        stm.marks_obtained,
                        stm.is_absent
                    FROM student_marks stm
                    JOIN subjectmaster sm ON stm.subject_id = sm.id
                    JOIN class_test_subjects cts ON cts.class_test_id = stm.class_test_id 
                        AND cts.subject_id = sm.id
                    WHERE stm.student_id = %s 
                      AND stm.class_test_id = %s
                    ORDER BY cts.subject_order
                """
                cursor.execute(marks_query, (student_id, test['class_test_id']))
                subjects = cursor.fetchall()
                
                total_max = 0
                total_secured = 0
                subject_list = []
                
                for subj in subjects:
                    max_m = subj['max_marks']
                    secured = 0 if subj['is_absent'] else float(subj['marks_obtained'] or 0)
                    total_max += max_m
                    total_secured += secured
                    
                    subject_list.append({
                        'subject': subj['subject_name'],
                        'subjectUrdu': subj['subject_name_urdu'],
                        'type': subj['subject_type'],
                        'maxMarks': max_m,
                        'securedMarks': int(secured),
                        'percentage': round((secured / max_m) * 100) if max_m > 0 else 0,
                        'isAbsent': subj['is_absent'] == 1
                    })
                
                year_tests.append({
                    'testName': test['test_name'],
                    'subjects': subject_list,
                    'totalMaxMarks': total_max,
                    'totalSecuredMarks': int(total_secured),
                    'overallPercentage': round((total_secured / total_max) * 100) if total_max > 0 else 0
                })
            
            # Get attendance for this year
            att_query = """
                SELECT 
                    COUNT(*) as total,
                    SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) as present,
                    SUM(CASE WHEN status IN ('Absent', 'Leave') THEN 1 ELSE 0 END) as absent
                FROM attendance
                WHERE student_id = %s AND academic_year = %s
            """
            cursor.execute(att_query, (student_id, year))
            att = cursor.fetchone()
            
            all_years_data.append({
                'academicYear': year,
                'class': record['class'],
                'section': record['section'],
                'rollNumber': record['roll_number'],
                'isPromoted': record['is_promoted'] == 1,
                'promotedDate': record['promoted_date'],
                'enrolledDate': record['enrolled_date'],
                'tests': year_tests,
                'attendance': {
                    'total': int(att['total'] or 0),
                    'present': int(att['present'] or 0),
                    'absent': int(att['absent'] or 0),
                    'percentage': round((int(att['present'] or 0) / int(att['total'] or 1)) * 100, 1)
                }
            })
        
        response = {
            'student': {
                'id': student['student_id'],
                'name': student['student_name'].strip(),
                'fatherName': student['father_name'],
                'admissionNo': student['admission_no'],
                'branch': student['branch'],
                'location': student['location']
            },
            'academicJourney': all_years_data
        }
        
        return jsonify(response)
        
    except Error as e:
        return jsonify({'error': str(e)}), 500
    finally:
        if cursor:
            cursor.close()
        if conn:
            conn.close()


def _select_historical_grading_by_total(grading_rows, student_branch):
    """Select one scale per total_marks (exact branch first, then All/AllBranches/NULL)."""
    candidates_by_total = {}
    for idx, row in enumerate(grading_rows):
        branch = row.get('branch')
        if branch is not None and branch not in ('All', 'AllBranches') and branch != student_branch:
            continue

        total = row['total_marks']
        scale_id = row.get('id')
        scale_key = ('id', scale_id) if scale_id is not None else ('branch', branch)
        per_total = candidates_by_total.setdefault(total, {})
        bucket = per_total.get(scale_key)
        if bucket is None:
            if student_branch and branch == student_branch:
                priority = 0
            elif branch in ('All', 'AllBranches'):
                priority = 1
            else:
                priority = 2
            bucket = {
                'priority': priority,
                'scale_id': scale_id,
                'first_idx': idx,
                'rows': [],
            }
            per_total[scale_key] = bucket
        bucket['rows'].append(row)

    grading_by_total = {}
    for total, per_total in candidates_by_total.items():
        winner = min(
            per_total.values(),
            key=lambda b: (
                b['priority'],
                -(b['scale_id']) if b['scale_id'] is not None else 0,
                b['first_idx'],
            ),
        )
        grading_by_total[total] = sorted(winner['rows'], key=lambda r: r['min_marks'])
    return grading_by_total


# ============== GET REPORT WITH SPECIFIC ACADEMIC YEAR (For Historical Reports) ==============
@report_bp.route('/api/report/student/year', methods=['GET'])
@token_required
def get_student_report_by_year(current_user):
    """Get student report for a specific academic year (for historical data)"""
    student_id = request.args.get('student_id')
    academic_year = request.args.get('academic_year')
    test_id = request.args.get('test_id')  # Optional, if not provided returns all tests
    
    if not student_id or not academic_year:
        return jsonify({'error': 'student_id and academic_year are required'}), 400
    
    conn = None
    cursor = None
    
    try:
        conn = get_db_connection()
        cursor = conn.cursor(dictionary=True)
        
        # Get student's record for that year
        record_query = """
            SELECT 
                s.student_id,
                CONCAT(COALESCE(s.first_name, ''), ' ', COALESCE(s.last_name, '')) as student_name,
                s.Fatherfirstname as father_name,
                s.admission_no,
                COALESCE(b.branch_name, s.branch) as branch_name,
                sar.class as class_name,
                cm.id as class_id,
                sar.section,
                sar.roll_number,
                sar.is_promoted
            FROM students s
            JOIN student_academic_records sar ON s.student_id = sar.student_id
            LEFT JOIN class_master cm ON cm.class_name = sar.class
            LEFT JOIN branches b ON s.branch = b.branch_code
            WHERE s.student_id = %s AND sar.academic_year = %s
        """
        cursor.execute(record_query, (student_id, academic_year))
        student = cursor.fetchone()
        
        if not student:
            return jsonify({'error': 'No record found for this student in the specified academic year'}), 404
        if not ensure_student_branch_access(current_user, student.get('branch_name')):
            return jsonify({'error': 'Unauthorized'}), 403
        
        # Get grading scales
        student_branch = student.get('branch_name')
        grading_query = """
            SELECT gs.id, gs.branch, gs.total_marks, gsd.grade, gsd.min_marks, gsd.max_marks, gs.class_id
            FROM grade_scales gs
            JOIN grade_scale_details gsd ON gs.id = gsd.grade_scale_id
            WHERE gs.academic_year = %s AND gs.is_active = 1 AND gs.class_id = %s
              AND (gs.branch = %s OR gs.branch IN ('All', 'AllBranches') OR gs.branch IS NULL)
              AND gs.subject_id IS NULL AND gs.scale_for = 'SUBJECT'
              AND gsd.is_active = 1
            ORDER BY gs.total_marks, gs.id DESC, gsd.min_marks
        """
        cursor.execute(grading_query, (academic_year, student.get('class_id'), student_branch))
        grading_rows = cursor.fetchall()

        grading_by_total = _select_historical_grading_by_total(grading_rows, student_branch)
        
        def get_grade(marks, max_marks):
            if marks is None or max_marks is None or max_marks == 0:
                return '-'
            marks = float(marks)
            scale = grading_by_total.get(max_marks, [])
            if not scale:
                return '-'
            for g in scale:
                if g['min_marks'] <= marks <= g['max_marks']:
                    return g['grade']
            return '-'
        
        # Get tests taken in this year
        tests_query = """
            SELECT DISTINCT
                ct.id as class_test_id,
                ct.test_id,
                tt.test_name,
                tt.display_order
            FROM student_marks stm
            JOIN class_test ct ON stm.class_test_id = ct.id
            JOIN testtype tt ON ct.test_id = tt.id
            WHERE stm.student_id = %s AND stm.academic_year = %s
        """
        params = [student_id, academic_year]
        
        if test_id:
            tests_query += " AND ct.test_id = %s"
            params.append(test_id)
        
        tests_query += " ORDER BY tt.display_order"
        
        cursor.execute(tests_query, params)
        tests = cursor.fetchall()
        
        all_tests_data = []
        
        for test in tests:
            # Get subjects and marks
            marks_query = """
                SELECT 
                    sm.id as subject_id,
                    sm.subject_name,
                    sm.subject_name_urdu,
                    sm.subject_type,
                    cts.max_marks,
                    stm.marks_obtained,
                    stm.is_absent
                FROM student_marks stm
                JOIN subjectmaster sm ON stm.subject_id = sm.id
                JOIN class_test_subjects cts ON cts.class_test_id = stm.class_test_id 
                    AND cts.subject_id = sm.id
                WHERE stm.student_id = %s AND stm.class_test_id = %s
                ORDER BY cts.subject_order
            """
            cursor.execute(marks_query, (student_id, test['class_test_id']))
            subjects = cursor.fetchall()

            avg_query = """
                SELECT subject_id, AVG(marks_obtained) as avg
                FROM student_marks
                WHERE class_test_id = %s AND is_absent = 0
                GROUP BY subject_id
            """
            cursor.execute(avg_query, (test['class_test_id'],))
            avg_rows = cursor.fetchall()
            avg_map = {row['subject_id']: round(float(row['avg'] or 0), 1) for row in avg_rows}
            
            Deeniyath_data = []
            hifz_data = []
            academic_data = []
            colors = ['#4ade80', '#38bdf8', '#f472b6', '#facc15', '#a78bfa', '#fb923c']
            non_scholastic_data = []
            
            for idx, subj in enumerate(subjects):
                is_absent = subj['is_absent'] == 1
                secured = 0 if is_absent else float(subj['marks_obtained'] or 0)
                max_marks = subj['max_marks']
                grade = 'AB' if is_absent else get_grade(secured, max_marks)
                percentage = 0 if max_marks == 0 else round((secured / max_marks) * 100)
                class_avg = avg_map.get(subj['subject_id'], 0)
                
                entry = {
                    'subject': subj['subject_name'],
                    'urduSubject': subj['subject_name_urdu'] or '',
                    'totalMarks': max_marks,
                    'securedMarks': int(secured),
                    'grade': grade
                }
                
                if subj['subject_type'] == 'Deeniyath':
                    entry['classMarks'] = int(class_avg)
                    Deeniyath_data.append(entry)
                elif subj['subject_type'] == 'Hifz':
                    entry['classMarks'] = int(class_avg)
                    hifz_data.append(entry)
                elif subj['subject_type'] == 'Non-Scholastic':
                    non_scholastic_data.append(entry)
                else:
                    entry['percentage'] = percentage
                    entry['color'] = colors[idx % len(colors)]
                    academic_data.append(entry)
            
            all_tests_data.append({
                'testId': test['test_id'],
                'testName': test['test_name'],
                'classTestId': test['class_test_id'],
                'DeeniyathData': Deeniyath_data,
                'hifzData': hifz_data,
                'academicPerformance': academic_data,
                'nonScholasticData': non_scholastic_data
            })
        
        # Get attendance for this year
        att_query = """
            SELECT date, status
            FROM attendance
            WHERE student_id = %s AND academic_year = %s
            ORDER BY date
        """
        cursor.execute(att_query, (student_id, academic_year))
        raw_att_records = cursor.fetchall()

        branch_id = None
        try:
            b_name = student.get('branch_name')
            b_obj = Branch.query.filter(
                (Branch.branch_code == b_name) | (Branch.branch_name == b_name)
            ).first()
            if b_obj:
                branch_id = b_obj.id
        except Exception as e:
            logger.warning(f"Could not resolve branch_id for historical attendance: {e}")

        resolved_class_id = None
        try:
            if student.get('class_name'):
                cls = ClassMaster.query.filter_by(class_name=student.get('class_name')).first()
                if cls:
                    resolved_class_id = cls.id
        except Exception as e:
            logger.warning(f"Could not resolve class_id for historical attendance: {e}")

        import calendar
        from datetime import date as dt_date
        from routes.config_routes import is_weekoff_or_holiday

        # Filter out records on holidays/weekoffs
        valid_att_records = []
        for rec in raw_att_records:
            rec_d = rec['date']
            if isinstance(rec_d, str):
                rec_d = datetime.strptime(rec_d, '%Y-%m-%d').date()
            res = is_weekoff_or_holiday(rec_d, branch_id, academic_year, class_id=resolved_class_id)
            if res.get("is_weekoff") or res.get("is_holiday"):
                continue
            valid_att_records.append({
                'date': rec_d,
                'status': rec['status'],
                'month': rec_d.month,
                'year': rec_d.year
            })

        # Group by (year, month)
        distinct_ym = sorted(list(set((r['year'], r['month']) for r in valid_att_records)))
        monthly_att = []
        total_present = 0
        total_absent = 0
        total_days = 0
        std_month_abbr = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

        for y_num, m_num in distinct_ym:
            month_recs = [r for r in valid_att_records if r['month'] == m_num and r['year'] == y_num]
            valid_records_in_month = [r for r in month_recs if r['status'] in ('Present', 'Absent', 'Leave')]
            month_abbr = std_month_abbr[m_num] if 1 <= m_num <= 12 else f"M{m_num}"

            present = sum(1 for r in valid_records_in_month if r['status'] == 'Present')
            recorded_absent = sum(1 for r in valid_records_in_month if r['status'] in ('Absent', 'Leave'))

            calendar_working_days = 0
            try:
                days_in_month = calendar.monthrange(y_num, m_num)[1]
                blocked_count = 0
                for day_num in range(1, days_in_month + 1):
                    d_obj = dt_date(y_num, m_num, day_num)
                    res = is_weekoff_or_holiday(d_obj, branch_id, academic_year, class_id=resolved_class_id)
                    if res.get("is_weekoff") or res.get("is_holiday"):
                        blocked_count += 1
                calendar_working_days = days_in_month - blocked_count
            except Exception as e:
                logger.warning(f"Error calculating calendar working days for {m_num}/{y_num}: {e}")

            month_total = calendar_working_days if calendar_working_days > 0 else (present + recorded_absent)
            month_total = max(month_total, present + recorded_absent)
            month_absent = max(recorded_absent, month_total - present) if month_total >= present else recorded_absent

            monthly_att.append({
                'month': month_abbr,
                'total': month_total,
                'present': present,
                'absent': month_absent
            })
            total_present += present
            total_absent += month_absent
            total_days += month_total
        
        response = {
            'academicYear': academic_year,
            'student': {
                'studentName': student['student_name'].strip(),
                'fathersName': student['father_name'] or '',
                'classSection': f"{student['class_name']} {student['section'] or ''}".strip(),
                'rollNumber': str(student['roll_number'] or ''),
                'branchName': student['branch_name'] or '',
                'wasPromoted': student['is_promoted'] == 1
            },
            'tests': all_tests_data,
            'attendance': {
                'monthly': monthly_att,
                'summary': {
                    'presentCount': total_present,
                    'presentPercentage': round((total_present / total_days) * 100, 1) if total_days > 0 else 0,
                    'absentCount': total_absent,
                    'absentPercentage': round((total_absent / total_days) * 100, 1) if total_days > 0 else 0,
                    'totalCount': total_days
                }
            }
        }
        
        return jsonify(response)
        
    except Error as e:
        return jsonify({'error': str(e)}), 500
    finally:
        if cursor:
            cursor.close()
        if conn:
            conn.close()
