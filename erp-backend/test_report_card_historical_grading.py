import os
import sys
import unittest
from unittest.mock import MagicMock, patch

from flask import Flask

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from routes import report_card_routes as rcr  # noqa: E402


class _FakeCursor:
    def __init__(self, grading_rows, marks=85, max_marks=100):
        self.grading_rows = grading_rows
        self.marks = marks
        self.max_marks = max_marks
        self.executed = []
        self._last_result = None

    def execute(self, query, params=None):
        params = params or ()
        self.executed.append((query, params))
        if query.count("%s") != len(params):
            raise AssertionError(
                f"SQL parameter mismatch: {query.count('%s')} placeholders vs {len(params)} params"
            )

        if "FROM students s" in query:
            self._last_result = {
                "student_id": 101,
                "student_name": "Amina Khan",
                "father_name": "Tariq Khan",
                "admission_no": "ADM-101",
                "branch_name": "Murad Nagar",
                "class_name": "5",
                "class_id": 5,
                "section": "A",
                "roll_number": 12,
                "is_promoted": 1,
            }
        elif "FROM grade_scales gs" in query:
            self._last_result = list(self.grading_rows)
        elif "FROM student_marks stm" in query and "DISTINCT" in query:
            self._last_result = [{"class_test_id": 11, "test_id": 1, "test_name": "FA-1"}]
        elif "FROM student_marks stm" in query:
            self._last_result = [{
                "subject_id": 7,
                "subject_name": "Mathematics",
                "subject_name_urdu": "",
                "subject_type": "Academic",
                "max_marks": self.max_marks,
                "marks_obtained": self.marks,
                "is_absent": 0,
            }]
        elif "AVG(marks_obtained)" in query:
            self._last_result = [{"subject_id": 7, "avg": self.marks}]
        elif "FROM attendance" in query:
            self._last_result = []
        else:
            self._last_result = []

    def fetchone(self):
        return self._last_result

    def fetchall(self):
        return self._last_result

    def close(self):
        pass


class _FakeConnection:
    def __init__(self, cursor):
        self._cursor = cursor

    def cursor(self, dictionary=False):
        return self._cursor

    def close(self):
        pass


class HistoricalGradingSelectionTests(unittest.TestCase):
    def setUp(self):
        self.app = Flask(__name__)

    def _call_historical_report(self, grading_rows, marks=85, max_marks=100, academic_year="2024-2025"):
        cursor = _FakeCursor(grading_rows, marks=marks, max_marks=max_marks)
        conn = _FakeConnection(cursor)
        dummy_user = MagicMock()

        with self.app.test_request_context(
            f"/api/report/student/year?student_id=101&academic_year={academic_year}"
        ), patch.object(rcr, "get_db_connection", return_value=conn), patch.object(
            rcr, "ensure_student_branch_access", return_value=True
        ), patch.object(
            rcr, "Branch"
        ), patch.object(
            rcr, "ClassMaster"
        ):
            resp = rcr.get_student_report_by_year.__wrapped__(dummy_user)

        return resp.get_json(), resp.status_code, cursor.executed

    def test_exact_branch_scale_takes_priority_over_global_and_does_not_mix(self):
        # Global scale has a higher gs.id (99) and covers 80-89 as 'B+' while exact
        # branch scale (id 10) intentionally leaves 80-89 unmapped (only 90-100='A+').
        # If scales were mixed, 85 would incorrectly match 'B+'.
        rows = [
            {"id": 99, "branch": "All", "total_marks": 100, "grade": "B+", "min_marks": 80, "max_marks": 89, "class_id": 5},
            {"id": 99, "branch": "All", "total_marks": 100, "grade": "A", "min_marks": 90, "max_marks": 100, "class_id": 5},
            {"id": 10, "branch": "Murad Nagar", "total_marks": 100, "grade": "A+", "min_marks": 90, "max_marks": 100, "class_id": 5},
        ]

        selected = rcr._select_historical_grading_by_total(rows, "Murad Nagar")
        self.assertEqual(len(selected[100]), 1)
        self.assertEqual(selected[100][0]["id"], 10)
        self.assertEqual(selected[100][0]["grade"], "A+")

        payload, status, executed = self._call_historical_report(rows, marks=92, max_marks=100)
        self.assertEqual(status, 200)
        self.assertEqual(payload["tests"][0]["academicPerformance"][0]["grade"], "A+")

        # 85 must NOT match the global scale's 'B+' when an exact branch scale exists.
        payload_unmapped, status_unmapped, _ = self._call_historical_report(rows, marks=85, max_marks=100)
        self.assertEqual(status_unmapped, 200)
        self.assertEqual(payload_unmapped["tests"][0]["academicPerformance"][0]["grade"], "-")

        grading_calls = [q for q in executed if "FROM grade_scales gs" in q[0]]
        self.assertEqual(len(grading_calls), 1)
        sql, params = grading_calls[0]
        self.assertIn("gs.subject_id IS NULL", sql)
        self.assertIn("gs.scale_for = 'SUBJECT'", sql)
        self.assertIn("gs.academic_year = %s", sql)
        self.assertIn("gs.branch IN ('All', 'AllBranches') OR gs.branch IS NULL", sql)
        self.assertEqual(params, ("2024-2025", 5, "Murad Nagar"))

    def test_global_fallback_all_allbranches_and_null_without_mixing(self):
        for fallback_branch in ("All", "AllBranches", None):
            with self.subTest(fallback_branch=fallback_branch):
                rows = [
                    {"id": 5, "branch": fallback_branch, "total_marks": 100, "grade": "A", "min_marks": 80, "max_marks": 100, "class_id": 5},
                    {"id": 5, "branch": fallback_branch, "total_marks": 100, "grade": "B", "min_marks": 60, "max_marks": 79, "class_id": 5},
                ]
                payload, status, _ = self._call_historical_report(rows, marks=85, max_marks=100)
                self.assertEqual(status, 200)
                self.assertEqual(payload["tests"][0]["academicPerformance"][0]["grade"], "A")

        # When both 'All' and NULL exist, only one scale ('All') is chosen; details never mix.
        mixed_fallbacks = [
            {"id": 20, "branch": None, "total_marks": 100, "grade": "NULL-GRADE", "min_marks": 50, "max_marks": 59, "class_id": 5},
            {"id": 12, "branch": "All", "total_marks": 100, "grade": "ALL-GRADE", "min_marks": 80, "max_marks": 100, "class_id": 5},
        ]
        selected = rcr._select_historical_grading_by_total(mixed_fallbacks, "Murad Nagar")
        self.assertEqual([r["grade"] for r in selected[100]], ["ALL-GRADE"])

    def test_no_matching_scale_returns_dash(self):
        # Scale exists only for total_marks=50, while subject max_marks=100.
        rows = [
            {"id": 3, "branch": "All", "total_marks": 50, "grade": "A", "min_marks": 40, "max_marks": 50, "class_id": 5},
        ]
        payload, status, _ = self._call_historical_report(rows, marks=85, max_marks=100)
        self.assertEqual(status, 200)
        self.assertEqual(payload["tests"][0]["academicPerformance"][0]["grade"], "-")

        payload_empty, status_empty, _ = self._call_historical_report([], marks=85, max_marks=100)
        self.assertEqual(status_empty, 200)
        self.assertEqual(payload_empty["tests"][0]["academicPerformance"][0]["grade"], "-")


if __name__ == "__main__":
    unittest.main()
