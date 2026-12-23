"""Reading a mysqldump file for the MSHifzEdu backup import."""
import os
import tempfile
import unittest

from services.mshifz_backup_import import academic_year_of, parse_values, read_dump


class ParseValuesTests(unittest.TestCase):
    def test_numbers_nulls_and_strings(self):
        rows = parse_values("(1,'Aamir',NULL,12.50),(2,'',NULL,-3);\n")
        self.assertEqual(rows, [["1", "Aamir", None, "12.50"], ["2", "", None, "-3"]])

    def test_escapes_commas_and_brackets_inside_text(self):
        rows = parse_values(r"(7,'O\'Brien, (Jr)','line1\nline2','back\\slash','it''s');")
        self.assertEqual(rows, [["7", "O'Brien, (Jr)", "line1\nline2", "back\\slash", "it's"]])

    def test_text_that_looks_like_null_stays_text(self):
        self.assertEqual(parse_values("('NULL',NULL);"), [["NULL", None]])


class ReadDumpTests(unittest.TestCase):
    def test_reads_columns_and_rows_and_skips_tables(self):
        sql = (
            "CREATE TABLE `branches` (\n"
            "  `id` int NOT NULL AUTO_INCREMENT,\n"
            "  `branch_name` varchar(50) NOT NULL,\n"
            "  PRIMARY KEY (`id`)\n"
            ") ENGINE=InnoDB;\n"
            "INSERT INTO `branches` VALUES (1,'Tolichowki'),(2,'Santosh Nagar');\n"
            "CREATE TABLE `audit_logs` (\n"
            "  `id` int NOT NULL,\n"
            ") ENGINE=InnoDB;\n"
            "INSERT INTO `audit_logs` VALUES (1);\n"
        )
        with tempfile.NamedTemporaryFile("w", suffix=".sql", delete=False, encoding="utf-8", newline="\n") as fh:
            fh.write(sql)
        try:
            columns, rows = read_dump(fh.name, skip={"audit_logs"})
        finally:
            os.unlink(fh.name)
        self.assertEqual(columns["branches"], ["id", "branch_name"])
        self.assertEqual(rows["branches"], [{"id": "1", "branch_name": "Tolichowki"},
                                            {"id": "2", "branch_name": "Santosh Nagar"}])
        self.assertNotIn("audit_logs", rows)


class AcademicYearTests(unittest.TestCase):
    def test_year_runs_april_to_march(self):
        self.assertEqual(academic_year_of("2026-12-07"), "2026-2027")
        self.assertEqual(academic_year_of("2027-03-31"), "2026-2027")
        self.assertEqual(academic_year_of("2027-04-01"), "2027-2028")
        self.assertIsNone(academic_year_of(None))


if __name__ == "__main__":
    unittest.main()
