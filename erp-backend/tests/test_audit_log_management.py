import os
import sys
import unittest
from datetime import date, datetime, time, timedelta

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from extensions import db, get_now  # noqa: E402
from models import (  # noqa: E402
    AttendanceHead,
    AttendanceStaging,
    AuditLog,
    StaffMaster,
    SyncLog,
)
from routes.attendance_sync import attendance_sync_bp  # noqa: E402
from routes.audit_routes import bp as audit_bp  # noqa: E402
from services.attendance.attendance_engine import process_staging_records  # noqa: E402
from tests.fee_test_base import FeeLedgerTestCase  # noqa: E402


class TestAuditLogManagement(FeeLedgerTestCase):
    def setUp(self):
        super().setUp()
        self.app.register_blueprint(audit_bp)
        self.app.register_blueprint(attendance_sync_bp)
        self.app.config["HEAD_OFFICE_API_KEY"] = "test-sync-key"

        with self.app.app_context():
            staff = StaffMaster(
                school_id=self.student.school_id,
                branch_id=self.student.branch_id,
                employee_id="EMP001",
                staff_code="EMP001",
                first_name="Test",
                display_name="Test Staff",
                gender="MALE",
                joining_date=date(2026, 1, 1),
                employment_type="PERMANENT",
            )
            db.session.add(staff)
            db.session.commit()
            self.staff_id = staff.id

    def test_staging_and_sync_log_do_not_create_audit_logs_and_noop_head_skipped(self):
        headers = {"X-API-Key": "test-sync-key"}
        payload = {
            "agent_version": "1.0.0",
            "punches": [
                {
                    "employee_id": "EMP001",
                    "attendance_date": "2026-12-20",
                    "first_in": "09:00:00",
                    "last_out": "18:00:00",
                }
            ],
        }

        with self.app.app_context():
            before_count = AuditLog.query.count()

        res = self.client.post("/api/v1/attendance/sync", json=payload, headers=headers)
        self.assertEqual(res.status_code, 200)

        # Staging + SyncLog must NOT create AuditLog entries
        with self.app.app_context():
            self.assertEqual(AuditLog.query.count(), before_count)
            self.assertEqual(AttendanceStaging.query.count(), 1)
            self.assertEqual(SyncLog.query.count(), 1)

        # Re-sending identical punch must NOT reset staging back to PENDING
        with self.app.app_context():
            process_staging_records()
            st = AttendanceStaging.query.first()
            self.assertEqual(st.status, "PROCESSED")

        res2 = self.client.post("/api/v1/attendance/sync", json=payload, headers=headers)
        self.assertEqual(res2.status_code, 200)
        with self.app.app_context():
            st = AttendanceStaging.query.first()
            self.assertEqual(st.status, "PROCESSED")

        # Inside request context, processing unchanged AttendanceHead must not add UPDATE audit log
        with self.app.test_request_context("/api/attendance/sync/process", method="POST"):
            st = AttendanceStaging.query.first()
            st.status = "PENDING"
            db.session.commit()
            logs_before_noop = AuditLog.query.filter_by(table_name="attendance_head").count()
            process_staging_records()
            logs_after_noop = AuditLog.query.filter_by(table_name="attendance_head").count()
            self.assertEqual(logs_after_noop, logs_before_noop)

    def test_admin_stats_export_purge_and_settings(self):
        now = get_now().replace(tzinfo=None)
        with self.app.app_context():
            old_log = AuditLog(
                id=9001,
                table_name="students",
                record_id="1",
                module="STUDENT",
                action="UPDATE",
                old_data={"name": "Old"},
                new_data={"name": "New"},
                timestamp=now - timedelta(days=45),
            )
            recent_log = AuditLog(
                id=9002,
                table_name="students",
                record_id="2",
                module="STUDENT",
                action="UPDATE",
                old_data={"name": "A"},
                new_data={"name": "B"},
                timestamp=now - timedelta(days=5),
            )
            db.session.add_all([old_log, recent_log])
            db.session.commit()

        headers = self._headers(self.admin_a)

        # Stats
        stats_res = self.client.get("/api/audit-logs/stats?days=30", headers=headers)
        self.assertEqual(stats_res.status_code, 200)
        stats_data = stats_res.get_json()
        self.assertGreaterEqual(stats_data["older_count"], 1)
        self.assertGreaterEqual(stats_data["recent_count"], 1)

        # Export recent CSV
        exp_res = self.client.get("/api/audit-logs/export?scope=recent&days=30", headers=headers)
        self.assertEqual(exp_res.status_code, 200)
        csv_text = exp_res.data.decode("utf-8")
        self.assertIn("9002", csv_text)
        self.assertNotIn("9001", csv_text)

        # Purge older than 30 days
        purge_res = self.client.post(
            "/api/audit-logs/purge",
            json={"days": 30, "optimize": False},
            headers=headers,
        )
        self.assertEqual(purge_res.status_code, 200)
        self.assertGreaterEqual(purge_res.get_json()["deleted_count"], 1)

        with self.app.app_context():
            self.assertIsNone(AuditLog.query.get(9001))
            self.assertIsNotNone(AuditLog.query.get(9002))

        # Auto-cleanup settings
        set_res = self.client.post(
            "/api/audit-logs/settings",
            json={"auto_cleanup_enabled": True, "retention_days": 30},
            headers=headers,
        )
        self.assertEqual(set_res.status_code, 200)
        self.assertTrue(set_res.get_json()["auto_cleanup_enabled"])


if __name__ == "__main__":
    unittest.main()
