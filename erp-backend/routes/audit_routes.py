import csv
import io
import json
import os
import threading
import time
from datetime import datetime, timedelta

from flask import Blueprint, Response, current_app, jsonify, request, stream_with_context
from sqlalchemy import func, text

from extensions import db, get_now
from helpers import permission_required, token_required
from models import AuditLog

bp = Blueprint("audit_routes", __name__)

_SETTINGS_LOCK = threading.Lock()
_CLEANUP_LOCK = threading.Lock()
_SCHEDULER_STARTED = False


def _settings_path(app=None):
    target_app = app or current_app
    os.makedirs(target_app.instance_path, exist_ok=True)
    return os.path.join(target_app.instance_path, "audit_cleanup_settings.json")


def _load_settings(app=None):
    defaults = {
        "auto_cleanup_enabled": False,
        "retention_days": 30,
        "last_auto_cleanup_at": None,
        "last_auto_deleted_count": 0,
    }
    path = _settings_path(app)
    with _SETTINGS_LOCK:
        if not os.path.exists(path):
            return defaults
        try:
            with open(path, "r", encoding="utf-8") as fh:
                data = json.load(fh)
            if isinstance(data, dict):
                defaults.update(data)
        except Exception:
            pass
    return defaults


def _save_settings(updates, app=None):
    path = _settings_path(app)
    with _SETTINGS_LOCK:
        current = {
            "auto_cleanup_enabled": False,
            "retention_days": 30,
            "last_auto_cleanup_at": None,
            "last_auto_deleted_count": 0,
        }
        if os.path.exists(path):
            try:
                with open(path, "r", encoding="utf-8") as fh:
                    data = json.load(fh)
                if isinstance(data, dict):
                    current.update(data)
            except Exception:
                pass
        current.update(updates)
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(current, fh, indent=2)
    return current


def _cutoff_utc_naive(days):
    days = max(1, int(days))
    return (get_now() - timedelta(days=days)).replace(tzinfo=None)


def purge_audit_logs_older_than(days=30, optimize=False, batch_size=5000):
    """
    Delete audit_logs rows older than `days` in bounded batches to avoid long table locks.
    Returns (deleted_count, cutoff_dt, optimized).
    """
    cutoff = _cutoff_utc_naive(days)
    deleted_total = 0

    with _CLEANUP_LOCK:
        while True:
            id_rows = (
                db.session.query(AuditLog.id)
                .filter(AuditLog.timestamp < cutoff)
                .order_by(AuditLog.id.asc())
                .limit(batch_size)
                .all()
            )
            if not id_rows:
                break
            ids = [r[0] for r in id_rows]
            deleted = (
                db.session.query(AuditLog)
                .filter(AuditLog.id.in_(ids))
                .delete(synchronize_session=False)
            )
            db.session.commit()
            deleted_total += deleted or 0
            if len(ids) < batch_size:
                break

        optimized = False
        if optimize and db.engine.dialect.name == "mysql":
            try:
                db.session.execute(text("OPTIMIZE TABLE audit_logs"))
                db.session.commit()
                optimized = True
            except Exception as exc:
                db.session.rollback()
                current_app.logger.warning(f"OPTIMIZE TABLE audit_logs failed: {exc}")

    return deleted_total, cutoff, optimized


def _get_mysql_table_size_mb():
    if db.engine.dialect.name != "mysql":
        return None
    try:
        row = db.session.execute(
            text(
                """
                SELECT
                    ROUND(DATA_LENGTH / 1024 / 1024, 2) AS data_mb,
                    ROUND(INDEX_LENGTH / 1024 / 1024, 2) AS index_mb,
                    ROUND((DATA_LENGTH + INDEX_LENGTH) / 1024 / 1024, 2) AS total_mb
                FROM information_schema.TABLES
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = 'audit_logs'
                """
            )
        ).fetchone()
        if row:
            return {
                "data_mb": float(row[0] or 0),
                "index_mb": float(row[1] or 0),
                "total_mb": float(row[2] or 0),
            }
    except Exception:
        pass
    return None


@bp.route("/api/audit-logs/stats", methods=["GET"])
@token_required
@permission_required("system.audit.audit-logs", "read")
def get_audit_log_stats(current_user):
    try:
        days = max(1, min(3650, request.args.get("days", 30, type=int)))
        cutoff = _cutoff_utc_naive(days)

        total_count = db.session.query(func.count(AuditLog.id)).scalar() or 0
        older_count = (
            db.session.query(func.count(AuditLog.id))
            .filter(AuditLog.timestamp < cutoff)
            .scalar()
            or 0
        )
        recent_count = total_count - older_count
        oldest_ts, newest_ts = db.session.query(
            func.min(AuditLog.timestamp), func.max(AuditLog.timestamp)
        ).first() or (None, None)

        settings = _load_settings()
        size_info = _get_mysql_table_size_mb()

        return jsonify({
            "days": days,
            "cutoff_date": cutoff.strftime("%Y-%m-%d %H:%M:%S UTC"),
            "total_count": total_count,
            "older_count": older_count,
            "recent_count": recent_count,
            "oldest_timestamp": oldest_ts.isoformat() if oldest_ts else None,
            "newest_timestamp": newest_ts.isoformat() if newest_ts else None,
            "storage": size_info,
            "auto_cleanup_enabled": bool(settings.get("auto_cleanup_enabled", False)),
            "retention_days": int(settings.get("retention_days", 30)),
            "last_auto_cleanup_at": settings.get("last_auto_cleanup_at"),
            "last_auto_deleted_count": int(settings.get("last_auto_deleted_count", 0)),
        }), 200
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500


@bp.route("/api/audit-logs/export", methods=["GET"])
@token_required
@permission_required("system.audit.audit-logs", "read")
def export_audit_logs(current_user):
    scope = (request.args.get("scope") or "recent").lower()
    if scope not in ("recent", "older", "all"):
        return jsonify({"error": "Invalid scope. Use 'recent', 'older', or 'all'."}), 400

    days = max(1, min(3650, request.args.get("days", 30, type=int)))
    cutoff = _cutoff_utc_naive(days)
    today_str = get_now().strftime("%Y-%m-%d")
    filename = f"audit_logs_{scope}_{days}d_{today_str}.csv"

    def generate():
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([
            "id",
            "timestamp",
            "table_name",
            "record_id",
            "module",
            "action",
            "user_id",
            "ip_address",
            "school_id",
            "branch_id",
            "old_data",
            "new_data",
        ])
        yield buf.getvalue()
        buf.seek(0)
        buf.truncate(0)

        last_id = 0
        chunk_size = 1000
        while True:
            query = AuditLog.query.filter(AuditLog.id > last_id)
            if scope == "recent":
                query = query.filter(AuditLog.timestamp >= cutoff)
            elif scope == "older":
                query = query.filter(AuditLog.timestamp < cutoff)

            rows = query.order_by(AuditLog.id.asc()).limit(chunk_size).all()
            if not rows:
                break

            for r in rows:
                writer.writerow([
                    r.id,
                    r.timestamp.isoformat() if r.timestamp else "",
                    r.table_name or "",
                    r.record_id or "",
                    r.module or "",
                    r.action or "",
                    r.user_id if r.user_id is not None else "",
                    r.ip_address or "",
                    r.school_id if r.school_id is not None else "",
                    r.branch_id if r.branch_id is not None else "",
                    json.dumps(r.old_data, ensure_ascii=False) if r.old_data is not None else "",
                    json.dumps(r.new_data, ensure_ascii=False) if r.new_data is not None else "",
                ])
                last_id = r.id

            yield buf.getvalue()
            buf.seek(0)
            buf.truncate(0)

            if len(rows) < chunk_size:
                break

    return Response(
        stream_with_context(generate()),
        mimetype="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@bp.route("/api/audit-logs/purge", methods=["POST"])
@token_required
@permission_required("system.audit.audit-logs", "delete")
def purge_audit_logs(current_user):
    try:
        data = request.get_json(silent=True) or {}
        days = int(data.get("days", 30))
        if days < 1 or days > 3650:
            return jsonify({"error": "days must be between 1 and 3650"}), 400
        optimize = bool(data.get("optimize", True))

        deleted_count, cutoff, optimized = purge_audit_logs_older_than(
            days=days, optimize=optimize
        )
        remaining_count = db.session.query(func.count(AuditLog.id)).scalar() or 0

        return jsonify({
            "message": f"Deleted {deleted_count} audit log record(s) older than {days} day(s).",
            "deleted_count": deleted_count,
            "remaining_count": remaining_count,
            "cutoff_date": cutoff.strftime("%Y-%m-%d %H:%M:%S UTC"),
            "optimized": optimized,
            "storage": _get_mysql_table_size_mb(),
        }), 200
    except Exception as exc:
        db.session.rollback()
        return jsonify({"error": str(exc)}), 500


@bp.route("/api/audit-logs/settings", methods=["POST"])
@token_required
@permission_required("system.audit.audit-logs", "write")
def update_audit_cleanup_settings(current_user):
    try:
        data = request.get_json(silent=True) or {}
        enabled = bool(data.get("auto_cleanup_enabled", False))
        retention_days = int(data.get("retention_days", 30))
        if retention_days < 1 or retention_days > 3650:
            return jsonify({"error": "retention_days must be between 1 and 3650"}), 400

        updated = _save_settings({
            "auto_cleanup_enabled": enabled,
            "retention_days": retention_days,
        })
        return jsonify({
            "message": "Audit auto-cleanup settings saved.",
            "auto_cleanup_enabled": updated["auto_cleanup_enabled"],
            "retention_days": updated["retention_days"],
        }), 200
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500


def start_audit_cleanup_scheduler(app):
    """Run daily background cleanup when auto_cleanup_enabled is turned on."""
    global _SCHEDULER_STARTED
    if _SCHEDULER_STARTED or app.config.get("TESTING"):
        return
    # Avoid duplicate thread in Werkzeug debug reloader parent process
    if app.debug and os.environ.get("WERKZEUG_RUN_MAIN") != "true":
        return
    _SCHEDULER_STARTED = True

    def _worker():
        while True:
            try:
                settings = _load_settings(app)
                if settings.get("auto_cleanup_enabled"):
                    last_run_str = settings.get("last_auto_cleanup_at")
                    due = True
                    if last_run_str:
                        try:
                            last_run = datetime.fromisoformat(last_run_str)
                            if (get_now().replace(tzinfo=None) - last_run) < timedelta(hours=24):
                                due = False
                        except Exception:
                            due = True
                    if due:
                        days = max(1, int(settings.get("retention_days", 30)))
                        with app.app_context():
                            deleted, _, _ = purge_audit_logs_older_than(
                                days=days, optimize=False
                            )
                        _save_settings(
                            {
                                "last_auto_cleanup_at": get_now().replace(tzinfo=None).isoformat(),
                                "last_auto_deleted_count": deleted,
                            },
                            app=app,
                        )
            except Exception as exc:
                try:
                    app.logger.warning(f"Audit auto-cleanup error: {exc}")
                except Exception:
                    pass
            time.sleep(3600)

    t = threading.Thread(target=_worker, name="audit-log-cleanup", daemon=True)
    t.start()
