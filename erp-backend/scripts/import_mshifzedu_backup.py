"""
Import an MSHifzEdu database backup (.sql made by mysqldump) into one school.

    python scripts/import_mshifzedu_backup.py --file "X:\\backup.sql" --school-id 3
        Dry run: does the whole import inside a transaction, writes the report,
        then rolls everything back. Nothing is saved.

    python scripts/import_mshifzedu_backup.py --file "X:\\backup.sql" --school-id 3 --commit
        Real import. It is saved only when every total matches the backup;
        add --allow-differences to save anyway.

Options
    --skip-branch NAME    leave a branch out (repeat for more), e.g. --skip-branch TestBranch
    --user-id N           user recorded as the importer (default: first SuperAdmin)
    --report PATH         where to write the report (default: scripts/import_reports/)

The school must already exist (School Management). Users, audit logs and
uploaded files (photos, documents) are not part of the import.
A dry run uses up id numbers, so ids of rows created later may show gaps; that
is harmless.
"""
from __future__ import annotations

import argparse
import os
import sys
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--file", required=True)
    parser.add_argument("--school-id", required=True, type=int)
    parser.add_argument("--skip-branch", action="append", default=[])
    parser.add_argument("--user-id", type=int)
    parser.add_argument("--commit", action="store_true")
    parser.add_argument("--allow-differences", action="store_true")
    parser.add_argument("--report")
    args = parser.parse_args()

    if not os.path.isfile(args.file):
        print(f"File not found: {args.file}")
        return 2

    from sqlalchemy import text

    from app import create_app
    from extensions import db
    from services.mshifz_backup_import import BackupImporter, ImportBlocked, render_report

    app = create_app()
    with app.app_context():
        conn = db.engine.connect()
        trans = conn.begin()
        try:
            user_id = args.user_id
            if user_id is None:
                found = conn.execute(text(
                    "SELECT u.user_id FROM users u JOIN roles r ON r.id = u.role_id "
                    "WHERE r.name = 'SuperAdmin' ORDER BY u.user_id LIMIT 1")).first()
                if found is None:
                    print("No SuperAdmin user found; pass --user-id.")
                    return 2
                user_id = found[0]
            elif conn.execute(text("SELECT 1 FROM users WHERE user_id = :u"), {"u": user_id}).first() is None:
                print(f"--user-id {user_id}: no such user.")
                return 2

            importer = BackupImporter(conn, school_id=args.school_id, user_id=user_id,
                                      skip_branches=args.skip_branch)
            print(f"Database: {db.engine.url.database}   Mode: {'REAL IMPORT' if args.commit else 'dry run'}")
            try:
                summary = importer.run(args.file)
            except ImportBlocked as blocked:
                trans.rollback()
                print("\nThe import cannot start:")
                for problem in blocked.problems:
                    print(f"  - {problem}")
                return 1

            save = args.commit and (summary["all_checks_ok"] or args.allow_differences)
            if save:
                trans.commit()
            else:
                trans.rollback()
            report = render_report(summary, committed=save)
            path = args.report or os.path.join(
                os.path.dirname(os.path.abspath(__file__)), "import_reports",
                f"mshifzedu_import_school{args.school_id}_{datetime.now():%Y%m%d_%H%M%S}_"
                f"{'imported' if save else 'dryrun'}.md")
            os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
            with open(path, "w", encoding="utf-8") as fh:
                fh.write(report)

            print()
            for check in summary["checks"]:
                print(f"  {'ok  ' if check['ok'] else 'DIFF'} {check['label']:<30} "
                      f"backup {check['backup']!s:>16}   database {check['database']!s:>16}")
            print(f"\nReport: {path}")
            if save:
                print("IMPORTED and saved.")
            elif args.commit:
                print("NOT saved: totals differ from the backup. Read the report; "
                      "use --allow-differences only if the differences are understood.")
            else:
                print("Dry run finished: nothing was saved.")
            return 0 if summary["all_checks_ok"] else 1
        except Exception:
            trans.rollback()
            raise
        finally:
            conn.close()


if __name__ == "__main__":
    sys.exit(main())
