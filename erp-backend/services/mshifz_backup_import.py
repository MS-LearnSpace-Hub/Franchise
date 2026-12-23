"""
One-time import of an MSHifzEdu database backup (mysqldump .sql) into ONE school
of this application.

What it does
    * reads the .sql file directly (no staging database is needed),
    * copies masters and transactions into the chosen school, giving every row a
      new id and re-pointing every link (student, fee row, receipt, deposit ...),
    * fills school_id / branch_id on every row,
    * copies money columns exactly as they are - nothing is recalculated,
    * compares the totals in the backup with the totals found in the database
      after the copy.

What it never does
    * it never updates or deletes a row that was already in the database,
    * it does not import users, user access, audit logs or password OTPs,
    * everything runs in one transaction: a dry run rolls it back, and a failed
      real run leaves nothing behind.

Use it through scripts/import_mshifzedu_backup.py.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
from collections import Counter, defaultdict
from datetime import datetime
from decimal import Decimal

from sqlalchemy import MetaData, func, select, text
from sqlalchemy import types as sqltypes

SOURCE = "mshifzedu"

# Tables of the backup that are deliberately left out.
NOT_IMPORTED = {
    "audit_logs": "audit history stays in the old system",
    "users": "users are created fresh in this application",
    "user_branch_access": "belongs to the old users",
    "user_class_access": "belongs to the old users",
    "password_reset_otps": "belongs to the old users",
    "parameter_table": "settings table that this application does not have",
    "alembic_version": "technical table",
}

_ESCAPES = {"n": "\n", "r": "\r", "t": "\t", "0": "\0", "b": "\b", "Z": "\x1a"}
_STR_STOP = re.compile(r"[\\']")
_TOKEN_STOP = re.compile(r"[,)]")


# --------------------------------------------------------------------------- #
# Reading the dump
# --------------------------------------------------------------------------- #
def parse_values(s: str) -> list[list]:
    """Parse the text after 'VALUES ' of a mysqldump INSERT into rows of
    str / None (numbers stay strings; MySQL converts them on insert)."""
    rows, row, i, n = [], None, 0, len(s)
    while i < n:
        ch = s[i]
        if row is None:
            if ch == "(":
                row = []
            i += 1
            continue
        if ch == "'":
            i += 1
            parts = []
            while True:
                m = _STR_STOP.search(s, i)
                if m is None:
                    raise ValueError("Unterminated string in INSERT statement")
                j = m.start()
                parts.append(s[i:j])
                if s[j] == "\\":
                    nxt = s[j + 1]
                    parts.append(_ESCAPES.get(nxt, nxt))
                    i = j + 2
                elif s[j + 1:j + 2] == "'":      # '' inside a string
                    parts.append("'")
                    i = j + 2
                else:
                    i = j + 1
                    break
            row.append("".join(parts))
        elif ch == ",":
            i += 1
        elif ch == ")":
            rows.append(row)
            row = None
            i += 1
        else:
            j = _TOKEN_STOP.search(s, i).start()
            token = s[i:j].strip()
            row.append(None if token == "NULL" else token)
            i = j
    return rows


def read_dump(path: str, skip: set[str] | None = None):
    """Returns (columns, rows): columns[table] = [names], rows[table] = [dict]."""
    skip = skip or set()
    columns: dict[str, list[str]] = {}
    rows: dict[str, list[dict]] = defaultdict(list)
    current = None
    with open(path, encoding="utf-8", errors="replace", newline="\n") as fh:
        for line in fh:
            if current is not None:
                if line.startswith("  `"):
                    columns[current].append(line[3:line.index("`", 3)])
                elif line.startswith(")"):
                    current = None
                continue
            if line.startswith("CREATE TABLE `"):
                current = line[14:line.index("`", 14)]
                columns[current] = []
                continue
            if line.startswith("INSERT INTO `"):
                table = line[13:line.index("`", 13)]
                if table in skip or table not in columns:
                    continue
                cols = columns[table]
                for values in parse_values(line[line.index(" VALUES ") + 8:]):
                    rows[table].append(dict(zip(cols, values)))
    return columns, rows


def file_sha256(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for block in iter(lambda: fh.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def money(value) -> Decimal:
    return Decimal(str(value if value not in (None, "") else 0)).quantize(Decimal("0.01"))


def academic_year_of(date_text: str | None) -> str | None:
    """'2026-12-07' -> '2026-2027' (the year runs April to March)."""
    if not date_text or len(date_text) < 7:
        return None
    year, month = int(date_text[:4]), int(date_text[5:7])
    start = year if month >= 4 else year - 1
    return f"{start}-{start + 1}"


class ImportBlocked(Exception):
    """The import cannot start; .problems lists why."""

    def __init__(self, problems: list[str]):
        super().__init__("\n".join(problems))
        self.problems = problems


class _Skip(Exception):
    pass


# --------------------------------------------------------------------------- #
# Importer
# --------------------------------------------------------------------------- #
class BackupImporter:
    def __init__(self, conn, *, school_id: int, user_id: int, skip_branches=(), log=print):
        self.conn = conn
        self.school_id = int(school_id)
        self.user_id = int(user_id)
        self.skip_names = {b.strip().lower() for b in skip_branches if b and b.strip()}
        self.log = log
        self.meta = MetaData()
        self.columns: dict[str, list[str]] = {}
        self.data: dict[str, list[dict]] = {}
        self.map: dict[str, dict] = defaultdict(dict)          # table -> old id -> new id
        self.skipped: dict[str, set] = defaultdict(set)        # table -> old ids left out
        self.branch_of: dict[str, dict] = defaultdict(dict)    # table -> old id -> new branch id
        self.kept: dict[str, list[dict]] = defaultdict(list)   # source rows that were imported
        self.stats: dict[str, dict] = {}
        self.notes: list[str] = []
        self.truncated: Counter = Counter()
        self.branch_by_name: dict[str, int] = {}
        self.branch_by_code: dict[str, int] = {}   # a few tables store the branch code as text
        self.skip_codes: set[str] = set()
        self.run_id: int | None = None

    # ---- small helpers ---------------------------------------------------- #
    def table(self, name: str):
        if name not in self.meta.tables:
            self.meta.reflect(bind=self.conn, only=[name])
        return self.meta.tables[name]

    def _stat(self, src: str, target: str | None = None) -> dict:
        return self.stats.setdefault(src, {
            "target": target or src, "source": len(self.data.get(src, [])),
            "imported": 0, "reused": 0, "skipped": Counter(), "cleared": Counter(), "dropped": [],
        })

    def _convert(self, table_name: str, col, value):
        if value is None:
            return None
        ctype = col.type
        if isinstance(ctype, sqltypes.JSON):
            try:
                return json.loads(value) if isinstance(value, str) else value
            except ValueError:
                return None
        if isinstance(ctype, sqltypes.Enum):
            return None if (value == "" and "" not in (ctype.enums or [])) else value
        if isinstance(ctype, (sqltypes.String, sqltypes.Text)):
            length = getattr(ctype, "length", None)
            if length and isinstance(value, str) and len(value) > length:
                self.truncated[f"{table_name}.{col.name} (max {length})"] += 1
                return value[:length]
            return value
        return None if value == "" else value

    def _insertable(self, table):
        return [c for c in table.columns if not c.primary_key and c.computed is None]

    def _insert_one(self, table, values: dict) -> int:
        return self.conn.execute(table.insert().values(**values)).inserted_primary_key[0]

    def _insert_many(self, table, rows: list[dict], chunk: int = 2000):
        for start in range(0, len(rows), chunk):
            self.conn.execute(table.insert(), rows[start:start + chunk])

    # ---- generic copy ----------------------------------------------------- #
    def copy(self, src, *, target=None, pk="id", track=False, refs=None, branch=None,
             rename=None, user_null=(), user_set=(), prepare=None, keep=False):
        """Copy one backup table.

        refs    {column: (source table it points to, required)}
        branch  ('name', column)            branch_id from the branch name text
                ('parent', column, table)   branch_id of the row this one hangs from
        """
        target = target or src
        table = self.table(target)
        stat = self._stat(src, target)
        refs = refs or {}
        rename = rename or {}
        cols = self._insertable(table)
        col_names = {c.name for c in cols}
        src_cols = [rename.get(c, c) for c in self.columns.get(src, [])]
        stat["dropped"] = [c for c in src_cols if c not in table.c]
        has_branch_col = "branch_id" in col_names
        bulk: list[dict] = []

        for source_row in self.data.get(src, []):
            row = {rename.get(k, k): v for k, v in source_row.items()}
            old_id = row.get(pk)
            try:
                if prepare is not None:
                    row = prepare(row)
                branch_id = None
                if branch and branch[0] == "name":
                    name = (row.get(branch[1]) or "").strip()
                    if name.lower() in self.skip_names or name.lower() in self.skip_codes:
                        raise _Skip("its branch is not being imported")
                    branch_id = self.branch_by_name.get(name.lower(), self.branch_by_code.get(name.lower()))
                    if name and branch_id is None and name.lower() != "all":
                        stat["cleared"][f"branch text '{name}' is not a branch (kept as text, no branch link)"] += 1
                elif branch and branch[0] == "parent":
                    branch_id = self.branch_of[branch[2]].get(source_row.get(branch[1]))

                for col, (parent, required) in refs.items():
                    old = row.get(col)
                    if old is None:
                        continue
                    new = self.map[parent].get(old)
                    if new is None:
                        left_out = old in self.skipped[parent]
                        if required:
                            raise _Skip("it belongs to a row that is not being imported" if left_out
                                        else f"{col} points to a {parent} row that does not exist in the backup")
                        stat["cleared"][f"{col} pointed to a missing {parent} row (link cleared)"] += 1
                    row[col] = new

                values = {}
                for col in cols:
                    name = col.name
                    if name == "school_id":
                        values[name] = self.school_id
                    elif name in ("created_by", "updated_by") or name in user_null:
                        values[name] = None
                    elif name in user_set:
                        values[name] = self.user_id
                    elif name == "branch_id" and branch and "branch_id" not in refs:
                        values[name] = branch_id
                    elif name in row:
                        values[name] = self._convert(target, col, row[name])
                branch_id = values.get("branch_id") if has_branch_col else None
            except _Skip as why:
                stat["skipped"][str(why)] += 1
                self.skipped[src].add(old_id)
                continue

            if track:
                self.map[src][old_id] = self._insert_one(table, values)
                self.branch_of[src][old_id] = branch_id
            else:
                bulk.append(values)
            stat["imported"] += 1
            if keep:
                self.kept[src].append(source_row)

        if bulk:
            self._insert_many(table, bulk)
        self.log(f"  {src:<32} {stat['imported']:>7} imported"
                 + (f", {sum(stat['skipped'].values())} skipped" if stat["skipped"] else ""))

    # ---- special tables --------------------------------------------------- #
    def _org_master(self):
        table = self.table("org_master")
        stat = self._stat("org_master")
        existing = {}
        # Location codes exactly as this application spells them ('HYD', not the
        # backup's 'Hyd'): branches must carry that spelling to show under the location.
        self.location_code = {}
        for r in self.conn.execute(select(table.c.id, table.c.master_type, table.c.code)):
            existing[(r.master_type, (r.code or "").lower())] = r.id
            if r.master_type == "LOCATION":
                self.location_code[(r.code or "").lower()] = r.code
        for row in self.data.get("org_master", []):
            key = (row["master_type"], (row["code"] or "").lower())
            if row["master_type"] == "LOCATION":
                self.location_code.setdefault(key[1], row["code"])
            if key in existing:
                self.map["org_master"][row["id"]] = existing[key]
                stat["reused"] += 1
                continue
            values = {"master_type": row["master_type"], "code": row["code"],
                      "display_name": row["display_name"], "is_active": row["is_active"],
                      "created_at": row["created_at"], "updated_at": row["updated_at"]}
            new_id = self._insert_one(table, values)
            existing[key] = new_id
            self.map["org_master"][row["id"]] = new_id
            stat["imported"] += 1
            self.notes.append(f"Added {row['master_type']} '{row['code']}' to the shared list (all schools see it).")

    def _branches(self):
        table = self.table("branches")
        stat = self._stat("branches")
        for row in self.data.get("branches", []):
            name = (row["branch_name"] or "").strip()
            if name.lower() in self.skip_names:
                self.skipped["branches"].add(row["id"])
                self.skip_codes.add((row["branch_code"] or "").strip().lower())
                stat["skipped"]["left out on request"] += 1
                continue
            values = {"branch_code": row["branch_code"], "branch_name": row["branch_name"],
                      "location_code": self.location_code.get((row["location_code"] or "").lower(),
                                                              row["location_code"]),
                      "is_active": row["is_active"],
                      "school_id": self.school_id, "created_at": row["created_at"],
                      "updated_at": row["updated_at"]}
            new_id = self._insert_one(table, values)
            self.map["branches"][row["id"]] = new_id
            self.branch_by_name[name.lower()] = new_id
            self.branch_by_code[(row["branch_code"] or "").strip().lower()] = new_id
            self.branch_of["branches"][row["id"]] = new_id
            stat["imported"] += 1

    def _classes(self):
        """Class names are unique for the whole application and looked up by name,
        so a class that already exists is used as it is."""
        table = self.table("classes")
        stat = self._stat("classes")
        existing = {(r.class_name or "").strip().lower(): r.id
                    for r in self.conn.execute(select(table.c.id, table.c.class_name))}
        for row in self.data.get("classes", []):
            key = (row["class_name"] or "").strip().lower()
            if key in existing:
                self.map["classes"][row["id"]] = existing[key]
                stat["reused"] += 1
                continue
            values = {"class_name": row["class_name"], "location": row.get("location"),
                      "branch": row.get("branch"), "school_id": self.school_id,
                      "branch_id": self.branch_by_name.get((row.get("branch") or "").strip().lower()),
                      "created_at": row["created_at"], "updated_at": row["updated_at"]}
            new_id = self._insert_one(table, values)
            existing[key] = new_id
            self.map["classes"][row["id"]] = new_id
            stat["imported"] += 1

    def _document_types(self):
        table = self.table("document_types")
        stat = self._stat("document_types")
        existing = {(r.code or "").lower(): (r.id, r.school_id)
                    for r in self.conn.execute(select(table.c.id, table.c.code, table.c.school_id))}
        for row in self.data.get("document_types", []):
            code = row["code"] or ""
            found = existing.get(code.lower())
            if found and found[1] == self.school_id:
                self.map["document_types"][row["id"]] = found[0]
                stat["reused"] += 1
                continue
            if found:
                new_code = f"{code}-S{self.school_id}"
                self.notes.append(f"Document type code '{code}' is used by another school; imported as '{new_code}'.")
                code = new_code
            values = {"code": code, "name": row["name"], "description": row["description"],
                      "is_active": row["is_active"], "school_id": self.school_id,
                      "created_at": row["created_at"], "updated_at": row["updated_at"]}
            new_id = self._insert_one(table, values)
            existing[code.lower()] = (new_id, self.school_id)
            self.map["document_types"][row["id"]] = new_id
            stat["imported"] += 1

    def _petty_cash_ledger(self):
        """The ledger list has no school column, so a ledger with the same name
        and type that already exists is shared."""
        table = self.table("petty_cash_ledger")
        stat = self._stat("petty_cash_ledger")
        key_of = lambda name, kind: ((name or "").strip().lower(), (kind or "").strip().lower())
        existing = {key_of(r.ledger_name, r.ledger_type): r.id
                    for r in self.conn.execute(select(table.c.id, table.c.ledger_name, table.c.ledger_type))}
        for row in self.data.get("petty_cash_ledger", []):
            key = key_of(row["ledger_name"], row["ledger_type"])
            if key in existing:
                self.map["petty_cash_ledger"][row["id"]] = existing[key]
                stat["reused"] += 1
                continue
            values = {"ledger_name": row["ledger_name"], "ledger_type": row["ledger_type"],
                      "is_active": row["is_active"], "created_at": row["created_at"],
                      "updated_at": row["updated_at"]}
            new_id = self._insert_one(table, values)
            existing[key] = new_id
            self.map["petty_cash_ledger"][row["id"]] = new_id
            stat["imported"] += 1

    # ---- checks before anything is written -------------------------------- #
    def precheck(self):
        problems = []
        schools = self.table("schools")
        school = self.conn.execute(select(schools).where(schools.c.id == self.school_id)).mappings().first()
        if school is None:
            raise ImportBlocked([f"School id {self.school_id} does not exist. Create the school first."])
        self.school = dict(school)

        runs = self.table("legacy_import_runs")
        done = self.conn.execute(select(runs.c.id, runs.c.file_name, runs.c.finished_at).where(
            runs.c.school_id == self.school_id, runs.c.source == SOURCE)).first()
        if done:
            problems.append(f"This school already received an import ({done.file_name}, finished {done.finished_at}). "
                            "A second import would duplicate students and receipts.")

        def clashes(table_name, column, values, label):
            table = self.table(table_name)
            values = [v for v in values if v]
            found = []
            for start in range(0, len(values), 500):
                found += [r[0] for r in self.conn.execute(
                    select(table.c[column]).where(table.c[column].in_(values[start:start + 500])))]
            if found:
                sample = ", ".join(sorted(map(str, found))[:10])
                problems.append(f"{len(found)} {label} already exist in this database (must be unique across "
                                f"all schools): {sample}{' ...' if len(found) > 10 else ''}")

        wanted_branches = [b for b in self.data.get("branches", [])
                           if (b["branch_name"] or "").strip().lower() not in self.skip_names]
        unknown = self.skip_names - {(b["branch_name"] or "").strip().lower() for b in self.data.get("branches", [])}
        if unknown:
            problems.append("Branch(es) to skip not found in the backup: " + ", ".join(sorted(unknown)))
        keep_names = {(b["branch_name"] or "").strip().lower() for b in wanted_branches}
        keep_ids = {b["id"] for b in wanted_branches}
        clashes("branches", "branch_code", [b["branch_code"] for b in wanted_branches], "branch codes")
        clashes("students", "admission_no",
                [s["admission_no"] for s in self.data.get("students", [])
                 if (s["branch"] or "").strip().lower() in keep_names], "admission numbers")
        clashes("remittance_master", "remittance_no",
                [r["remittance_no"] for r in self.data.get("remittance_master", [])
                 if r["branch_id"] in keep_ids], "deposit numbers")
        clashes("fee_receipt_transactions", "receipt_no",
                [r["receipt_no"] for r in self.data.get("fee_receipt_transactions", [])
                 if r["branch_id"] in keep_ids], "receipt numbers (new-format receipts)")
        if problems:
            raise ImportBlocked(problems)

    # ---- totals ----------------------------------------------------------- #
    def target_totals(self) -> dict:
        sid = {"sid": self.school_id}
        one = lambda sql: self.conn.execute(text(sql), sid).first()
        out = {}
        r = one("SELECT COUNT(*), COALESCE(SUM(status='Active'),0) FROM students WHERE school_id=:sid")
        out["Students"], out["Active students"] = int(r[0]), int(r[1])
        r = one("SELECT COUNT(*), COALESCE(SUM(total_fee),0), COALESCE(SUM(paid_amount),0), "
                "COALESCE(SUM(due_amount),0), COALESCE(SUM(concession),0) FROM studentfees WHERE school_id=:sid")
        out["Fee rows"] = int(r[0])
        out["Fee total"], out["Fee paid"], out["Fee due"], out["Fee concession"] = map(money, r[1:])
        r = one("SELECT COALESCE(SUM(total_fee),0), COALESCE(SUM(paid_amount),0), COALESCE(SUM(due_amount),0), "
                "COALESCE(SUM(concession),0) FROM studentfees WHERE school_id=:sid AND is_active=1")
        (out["Active fee total"], out["Active fee paid"], out["Active fee due"],
         out["Active fee concession"]) = map(money, r)
        r = one("SELECT COUNT(*), COALESCE(SUM(CASE WHEN status='A' THEN amount_paid END),0), "
                "COALESCE(SUM(CASE WHEN status<>'A' OR status IS NULL THEN amount_paid END),0), "
                "COALESCE(SUM(CASE WHEN status='A' AND payment_mode='Cash' THEN amount_paid END),0) "
                "FROM fee_payments WHERE school_id=:sid")
        out["Receipt lines"] = int(r[0])
        out["Receipts collected (active)"], out["Receipts cancelled"], out["Cash collected (active)"] = map(money, r[1:])
        r = one("SELECT COUNT(*), COALESCE(SUM(CASE WHEN status='Approved' THEN deposit_amount END),0) "
                "FROM remittance_master WHERE school_id=:sid")
        out["Deposits"], out["Deposited (approved)"] = int(r[0]), money(r[1])
        out["Marks"] = int(one("SELECT COUNT(*) FROM student_marks WHERE school_id=:sid")[0])
        out["Attendance rows"] = int(one("SELECT COUNT(*) FROM attendance WHERE school_id=:sid")[0])
        return out

    def expected_totals(self) -> dict:
        fees, pays = self.kept["studentfees"], self.kept["fee_payments"]
        deposits = self.kept["remittance_master"]
        total = lambda rows, col: sum((money(r[col]) for r in rows), Decimal("0.00"))
        active_fees = [f for f in fees if f["is_active"] == "1"]
        live = [p for p in pays if p["status"] == "A"]
        return {
            "Students": len(self.kept["students"]),
            "Active students": sum(1 for s in self.kept["students"] if s["status"] == "Active"),
            "Fee rows": len(fees),
            "Fee total": total(fees, "total_fee"), "Fee paid": total(fees, "paid_amount"),
            "Fee due": total(fees, "due_amount"), "Fee concession": total(fees, "concession"),
            "Active fee total": total(active_fees, "total_fee"), "Active fee paid": total(active_fees, "paid_amount"),
            "Active fee due": total(active_fees, "due_amount"),
            "Active fee concession": total(active_fees, "concession"),
            "Receipt lines": len(pays),
            "Receipts collected (active)": total(live, "amount_paid"),
            "Receipts cancelled": total([p for p in pays if p["status"] != "A"], "amount_paid"),
            "Cash collected (active)": total([p for p in live if p["payment_mode"] == "Cash"], "amount_paid"),
            "Deposits": len(deposits),
            "Deposited (approved)": total([d for d in deposits if d["status"] == "Approved"], "deposit_amount"),
            "Marks": self.stats["student_marks"]["imported"],
            "Attendance rows": self.stats["attendance"]["imported"],
        }

    # ---- the run ---------------------------------------------------------- #
    def run(self, path: str) -> dict:
        started = datetime.now()
        self.log("Reading the backup file ...")
        self.columns, data = read_dump(path, skip=set(NOT_IMPORTED))
        self.data = dict(data)
        self.source_tables = {t: len(self.data.get(t, [])) for t in self.columns}
        self.precheck()
        before = self.target_totals()

        runs = self.table("legacy_import_runs")
        self.run_id = self._insert_one(runs, {
            "school_id": self.school_id, "source": SOURCE, "file_name": os.path.basename(path)[:255],
            "file_sha256": file_sha256(path), "skipped_branches": ",".join(sorted(self.skip_names))[:500],
            "imported_by": self.user_id, "started_at": started,
        })

        self.log("Copying ...")
        c = self.copy
        self._org_master()
        self._branches()
        self._classes()
        c("class_sections", refs={"class_id": ("classes", True), "branch_id": ("branches", True)})
        c("feetypes", track=True, branch=("name", "branch"))
        c("classfeestructure", track=True, refs={"feetypeid": ("feetypes", True)}, branch=("name", "branch"))
        c("fee_installments", track=True, refs={"fee_type_id": ("feetypes", True)}, branch=("name", "branch"))
        c("concessions", refs={"fee_type_id": ("feetypes", True)}, branch=("name", "branch"))
        self._document_types()

        c("students", pk="student_id", track=True, branch=("name", "branch"),
          user_null=("inactivated_by",), keep=True)
        c("student_academic_records", refs={"student_id": ("students", True)},
          branch=("parent", "student_id", "students"))
        c("student_documents", track=True, user_null=("verified_by",),
          refs={"student_id": ("students", True), "document_type_id": ("document_types", True)},
          branch=("parent", "student_id", "students"))

        def fee_row(row):
            row["fee_id"] = None          # never filled in the old system
            return row
        c("studentfees", track=True, keep=True, user_null=("deleted_by",), prepare=fee_row,
          refs={"student_id": ("students", True), "fee_type_id": ("feetypes", False)},
          branch=("parent", "student_id", "students"))
        c("fee_receipt_transactions", track=True, user_null=("collected_by", "cancelled_by"),
          refs={"student_id": ("students", True), "branch_id": ("branches", True)})
        c("fee_payments", pk="payment_id", track=True, keep=True, user_null=("collected_by",),
          refs={"student_id": ("students", True), "student_fee_id": ("studentfees", False),
                "receipt_transaction_id": ("fee_receipt_transactions", False),
                "installment_id": ("fee_installments", False)},
          branch=("name", "branch"))
        c("fee_payment_reversals", user_null=("reversed_by",),
          refs={"original_payment_id": ("fee_payments", True), "student_id": ("students", True),
                "receipt_transaction_id": ("fee_receipt_transactions", False),
                "student_fee_id": ("studentfees", False)})
        c("student_fee_adjustments", user_set=("proposed_by",), user_null=("approved_by",),
          refs={"student_fee_id": ("studentfees", True), "student_id": ("students", True),
                "branch_id": ("branches", True)})
        c("remittance_master", track=True, keep=True, user_null=("approved_by",),
          refs={"branch_id": ("branches", True)})
        c("remittance_receipts", refs={"remittance_id": ("remittance_master", True),
                                       "fee_receipt_id": ("fee_payments", True)})
        c("remittance_denominations", refs={"remittance_id": ("remittance_master", True)})
        c("concession_requests", user_set=("requested_by",), user_null=("approved_by", "cancelled_by"),
          refs={"student_id": ("students", True), "student_fee_id": ("studentfees", True),
                "branch_id": ("branches", True), "student_document_id": ("student_documents", False)})

        c("subjectmaster", track=True)
        c("classsubjectassignment", rename={"branch_name": "branch"}, branch=("name", "branch"),
          refs={"class_id": ("classes", True), "subject_id": ("subjectmaster", True)})
        c("studentsubjectassignment", branch=("name", "branch"),
          refs={"student_id": ("students", True), "subject_id": ("subjectmaster", True)})
        c("testtype", track=True)
        c("class_test", track=True, branch=("name", "branch"),
          refs={"class_id": ("classes", True), "test_id": ("testtype", True)})
        c("class_test_subjects", branch=("parent", "class_test_id", "class_test"),
          refs={"class_test_id": ("class_test", True), "subject_id": ("subjectmaster", True)})
        c("student_test_assignments", branch=("name", "branch"),
          refs={"student_id": ("students", True), "class_test_id": ("class_test", True)})
        c("student_marks", branch=("name", "branch"),
          refs={"student_id": ("students", True), "class_test_id": ("class_test", True),
                "subject_id": ("subjectmaster", True), "class_id": ("classes", True)})
        c("test_attendance_months", branch=("name", "branch"),
          refs={"test_id": ("testtype", True), "class_id": ("classes", True)})

        # branch 'All' = the scale is for every branch (no branch link)
        c("grade_scales", track=True, branch=("name", "branch"))
        c("grade_scale_details", refs={"grade_scale_id": ("grade_scales", True)})
        c("attendance", branch=("name", "branch"), refs={"student_id": ("students", True)})

        c("hifz_programs")
        c("hifzrewards_master", track=True)
        c("student_hifz_progress", branch=("parent", "student_id", "students"),
          refs={"student_id": ("students", True), "test_id": ("testtype", False)})

        def reward(row):
            row["academic_year"] = academic_year_of(row.get("completed_date"))
            return row
        c("student_hifz_rewards", prepare=reward, branch=("parent", "student_id", "students"),
          refs={"student_id": ("students", True), "reward_rule_id": ("hifzrewards_master", True)})

        self._petty_cash_ledger()
        c("petty_cash", track=True, refs={"branch_id": ("branches", True),
                                          "ledger_id": ("petty_cash_ledger", True)})
        c("petty_cash_voucher_items", refs={"petty_cash_id": ("petty_cash", True)})

        def allocation(row):
            row["approved_by"] = None          # was a name; this column holds a user here
            row["approval_status"] = "Approved"
            return row
        c("petty_cash_fund_allocations", target="petty_cash_fund_allocation", prepare=allocation,
          rename={"remarks": "remark"}, refs={"branch_id": ("branches", True)})
        c("holiday_calendar", refs={"branch_id": ("branches", True), "class_id": ("classes", False)})
        c("weekly_off_rule", refs={"branch_id": ("branches", True), "class_id": ("classes", False)})
        c("enrollment_sequences", refs={"branch_id": ("branches", True),
                                        "academic_year_id": ("org_master", True)})

        # old id -> new id, for every row that other rows point to
        map_table = self.table("legacy_import_map")
        map_rows = [{"run_id": self.run_id, "table_name": name, "old_id": int(old), "new_id": int(new)}
                    for name, pairs in self.map.items() for old, new in pairs.items()
                    if old is not None and new is not None]
        self._insert_many(map_table, map_rows, chunk=5000)

        after = self.target_totals()
        expected = self.expected_totals()
        checks = []
        for label, want in expected.items():
            got = after[label] - before[label]
            checks.append({"label": label, "backup": want, "database": got, "ok": want == got})

        summary = {
            "school": {"id": self.school_id, "name": self.school.get("school_name")},
            "file": os.path.basename(path),
            "skipped_branches": sorted(self.skip_names),
            "started": started, "finished": datetime.now(),
            "tables": self.stats, "checks": checks, "all_checks_ok": all(ch["ok"] for ch in checks),
            "notes": self.notes, "truncated": dict(self.truncated),
            "quality": self.quality(), "branches": self.branch_summary(),
            "not_imported": self.not_imported_tables(),
            "school_before": before, "mapped_rows": len(map_rows),
        }
        self.conn.execute(runs.update().where(runs.c.id == self.run_id).values(
            finished_at=summary["finished"],
            summary=json.dumps({"checks": checks, "tables": {k: v["imported"] for k, v in self.stats.items()}},
                               default=str)))
        return summary

    # ---- report material -------------------------------------------------- #
    def not_imported_tables(self) -> list[tuple]:
        out = []
        for name in sorted(self.columns):
            if name in self.stats:
                continue
            reason = NOT_IMPORTED.get(name, "not a table of this application")
            out.append((name, self.source_tables.get(name, 0) if name not in NOT_IMPORTED else None, reason))
        return out

    def branch_summary(self) -> list[dict]:
        students = self.kept["students"]
        by_student = {s["student_id"]: (s["branch"] or "").strip() for s in students}
        branch_name = {b["id"]: (b["branch_name"] or "").strip() for b in self.data.get("branches", [])}
        rows = defaultdict(lambda: defaultdict(Decimal))
        for s in students:
            rows[by_student[s["student_id"]]]["active" if s["status"] == "Active" else "inactive"] += 1
        for f in self.kept["studentfees"]:
            if f["is_active"] == "1":
                rows[by_student.get(f["student_id"], "?")]["due"] += money(f["due_amount"])
        for p in self.kept["fee_payments"]:
            if p["status"] == "A":
                rows[(p["branch"] or "").strip()]["collected"] += money(p["amount_paid"])
                if p["payment_mode"] == "Cash":
                    rows[(p["branch"] or "").strip()]["cash"] += money(p["amount_paid"])
        for d in self.kept["remittance_master"]:
            if d["status"] == "Approved":
                rows[branch_name.get(d["branch_id"], "?")]["deposited"] += money(d["deposit_amount"])
        return [{"branch": name, **{k: rows[name][k] for k in
                                    ("active", "inactive", "due", "collected", "cash", "deposited")}}
                for name in sorted(rows)]

    def quality(self) -> dict:
        students = {s["student_id"]: s for s in self.kept["students"]}
        receipts, paid_fee = Counter(), Counter()
        for p in self.kept["fee_payments"]:
            if p["status"] == "A":
                receipts[p["student_id"]] += money(p["amount_paid"])
        for f in self.kept["studentfees"]:
            paid_fee[f["student_id"]] += money(f["paid_amount"])
        mismatch = sorted(
            (students[sid]["admission_no"], paid_fee[sid], receipts[sid])
            for sid in set(receipts) | set(paid_fee)
            if sid in students and paid_fee[sid] != receipts[sid])
        reuse = defaultdict(set)
        for p in self.kept["fee_payments"]:
            reuse[((p["branch"] or "").strip(), p["receipt_no"])].add(p["student_id"])
        reused = sorted(key for key, who in reuse.items() if len(who) > 1)
        inactive_due = {f["student_id"] for f in self.kept["studentfees"]
                        if f["is_active"] == "1" and money(f["due_amount"]) > 0
                        and students.get(f["student_id"], {}).get("status") != "Active"}
        scales = Counter(g["total_marks"] for g in self.data.get("grade_scales", []))
        return {
            "paid_mismatch": mismatch,
            "receipt_reused_in_branch": reused,
            "inactive_students_with_dues": len(inactive_due),
            "old_style_receipt_lines": sum(1 for p in self.kept["fee_payments"] if not p["student_fee_id"]),
            "admission_categories": Counter(s["AdmissionCategory"] or "(blank)" for s in students.values()),
            "subject_categories": Counter(s["subject_type"] or "(blank)" for s in self.data.get("subjectmaster", [])),
            "grade_scales_same_marks": {marks: n for marks, n in scales.items() if n > 1},
            "photos": sum(1 for s in students.values() if s.get("photopath")),
            "documents": self.stats.get("student_documents", {}).get("imported", 0),
            "deposit_attachments": sum(1 for d in self.kept["remittance_master"] if d.get("attachment_path")),
        }


# --------------------------------------------------------------------------- #
# Report
# --------------------------------------------------------------------------- #
def _amount(value) -> str:
    if isinstance(value, Decimal):
        return f"{value:,.2f}"
    return f"{value:,}" if isinstance(value, int) else str(value)


def render_report(summary: dict, *, committed: bool) -> str:
    out = []
    w = out.append
    w("# MSHifzEdu backup import - " + ("IMPORTED" if committed else "DRY RUN (nothing was saved)"))
    w("")
    w(f"- Backup file: {summary['file']}")
    w(f"- Into school: {summary['school']['name']} (id {summary['school']['id']})")
    w(f"- Branches left out: {', '.join(summary['skipped_branches']) or 'none'}")
    w(f"- Run: {summary['started']:%Y-%m-%d %H:%M:%S} to {summary['finished']:%H:%M:%S}")
    w(f"- Totals check: {'ALL MATCH' if summary['all_checks_ok'] else 'DIFFERENCES FOUND - see below'}")
    w("")
    w("## Totals: backup against database")
    w("")
    w("| Figure | Backup | Database after import | Result |")
    w("|---|---:|---:|---|")
    for ch in summary["checks"]:
        w(f"| {ch['label']} | {_amount(ch['backup'])} | {_amount(ch['database'])} | {'match' if ch['ok'] else 'DIFFERENT'} |")
    w("")
    w("## By branch")
    w("")
    w("| Branch | Active students | Inactive | Fee due (active rows) | Collected | Cash collected | Deposited (approved) | Cash not yet deposited |")
    w("|---|---:|---:|---:|---:|---:|---:|---:|")
    for b in summary["branches"]:
        w(f"| {b['branch']} | {int(b['active'])} | {int(b['inactive'])} | {_amount(money(b['due']))} | "
          f"{_amount(money(b['collected']))} | {_amount(money(b['cash']))} | {_amount(money(b['deposited']))} | "
          f"{_amount(money(b['cash']) - money(b['deposited']))} |")
    w("")
    w("## Tables")
    w("")
    w("| Backup table | Rows in backup | Imported | Already existed (shared) | Skipped |")
    w("|---|---:|---:|---:|---:|")
    for name, st in summary["tables"].items():
        label = name if st["target"] == name else f"{name} -> {st['target']}"
        w(f"| {label} | {st['source']:,} | {st['imported']:,} | {st['reused'] or ''} | {sum(st['skipped'].values()) or ''} |")
    w("")
    details = [(n, st) for n, st in summary["tables"].items() if st["skipped"] or st["cleared"] or st["dropped"]]
    if details:
        w("### Skipped rows, cleared links and columns without a place")
        w("")
        for name, st in details:
            for reason, count in st["skipped"].items():
                w(f"- {name}: {count:,} row(s) skipped - {reason}")
            for reason, count in st["cleared"].items():
                w(f"- {name}: {count:,} row(s) - {reason}")
            if st["dropped"]:
                w(f"- {name}: column(s) not in this application, not copied: {', '.join(st['dropped'])}")
        w("")
    if summary["truncated"]:
        w("### Text cut to fit")
        w("")
        for where, count in summary["truncated"].items():
            w(f"- {where}: {count:,} value(s)")
        w("")
    w("## Tables not imported")
    w("")
    for name, rows, reason in summary["not_imported"]:
        w(f"- {name}{f' ({rows:,} rows)' if rows is not None else ''}: {reason}")
    w("")
    q = summary["quality"]
    w("## Things to know about the data")
    w("")
    w(f"- Receipt lines in the old style (not tied to one fee row): {q['old_style_receipt_lines']:,}. "
      "They are kept as history.")
    w(f"- Inactive students who still have a fee due: {q['inactive_students_with_dues']:,}.")
    w(f"- Students whose fee rows and receipts disagree on the amount paid: {len(q['paid_mismatch'])}. "
      "Both are imported unchanged.")
    for admission_no, fee_paid, receipt_paid in q["paid_mismatch"]:
        w(f"    - {admission_no}: fee rows say {_amount(fee_paid)}, receipts say {_amount(receipt_paid)}")
    w(f"- Receipt numbers used for more than one student inside one branch: {len(q['receipt_reused_in_branch'])}.")
    for branch, receipt_no in q["receipt_reused_in_branch"][:20]:
        w(f"    - {branch}: receipt {receipt_no}")
    if q["grade_scales_same_marks"]:
        w("- Grade scales with the same total marks: "
          + ", ".join(f"{n} scales of {marks} marks" for marks, n in q["grade_scales_same_marks"].items())
          + ". Check in Grade Scale Manager which one each subject should use.")
    w("- Admission categories used by students: "
      + ", ".join(f"{k} ({v})" for k, v in q["admission_categories"].most_common())
      + ". The school must list these in School Management.")
    w("- Subject categories used: "
      + ", ".join(f"{k} ({v})" for k, v in q["subject_categories"].most_common())
      + ". The school must have these switched on.")
    w(f"- Files that are NOT in the backup and must be copied by hand: {q['photos']:,} student photos, "
      f"{q['documents']:,} student documents, {q['deposit_attachments']:,} deposit slips.")
    w("- Users are not imported: 'collected by' keeps the cashier's name as text, and the user id links "
      "(created by, approved by) are empty.")
    for note in summary["notes"]:
        w(f"- {note}")
    w("")
    return "\n".join(out)
