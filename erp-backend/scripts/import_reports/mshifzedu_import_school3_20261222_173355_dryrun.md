# MSHifzEdu backup import - DRY RUN (nothing was saved)

- Backup file: erp_school_daily_20261221_183001.sql
- Into school: Hifz Academy (Imported) (id 3)
- Branches left out: testbranch
- Run: 2026-12-22 17:32:46 to 17:33:47
- Totals check: ALL MATCH

## Totals: backup against database

| Figure | Backup | Database after import | Result |
|---|---:|---:|---|
| Students | 1,321 | 1,321 | match |
| Active students | 1,120 | 1,120 | match |
| Fee rows | 16,729 | 16,729 | match |
| Fee total | 77,034,498.00 | 77,034,498.00 | match |
| Fee paid | 32,169,367.00 | 32,169,367.00 | match |
| Fee due | 41,591,992.00 | 41,591,992.00 | match |
| Fee concession | 3,255,289.00 | 3,255,289.00 | match |
| Active fee total | 64,114,198.00 | 64,114,198.00 | match |
| Active fee paid | 32,169,367.00 | 32,169,367.00 | match |
| Active fee due | 28,726,942.00 | 28,726,942.00 | match |
| Active fee concession | 3,200,039.00 | 3,200,039.00 | match |
| Receipt lines | 8,377 | 8,377 | match |
| Receipts collected (active) | 32,151,867.00 | 32,151,867.00 | match |
| Receipts cancelled | 546,100.00 | 546,100.00 | match |
| Cash collected (active) | 16,521,180.00 | 16,521,180.00 | match |
| Deposits | 674 | 674 | match |
| Deposited (approved) | 15,933,655.00 | 15,933,655.00 | match |
| Marks | 8,976 | 8,976 | match |
| Attendance rows | 106,834 | 106,834 | match |

## By branch

| Branch | Active students | Inactive | Fee due (active rows) | Collected | Cash collected | Deposited (approved) | Cash not yet deposited |
|---|---:|---:|---:|---:|---:|---:|---:|
| Charminar | 119 | 17 | 3,269,250.00 | 3,884,400.00 | 2,974,850.00 | 2,963,600.00 | 11,250.00 |
| Mojpur | 12 | 0 | 514,750.00 | 247,850.00 | 244,100.00 | 71,000.00 | 173,100.00 |
| Murad Nagar | 143 | 22 | 3,536,754.00 | 3,670,400.00 | 1,259,750.00 | 1,259,750.00 | 0.00 |
| Musheerabad | 27 | 0 | 731,650.00 | 860,050.00 | 747,050.00 | 739,800.00 | 7,250.00 |
| Old Delhi | 32 | 5 | 960,500.00 | 312,300.00 | 312,300.00 | 158,000.00 | 154,300.00 |
| Rajendra Nagar | 139 | 15 | 3,901,350.00 | 4,271,400.00 | 1,673,250.00 | 1,673,250.00 | 0.00 |
| Santosh Nagar | 328 | 86 | 8,058,588.00 | 9,103,142.00 | 4,865,055.00 | 4,861,530.00 | 3,525.00 |
| Suncity | 39 | 0 | 967,900.00 | 1,333,950.00 | 888,700.00 | 888,700.00 | 0.00 |
| Tolichowki | 132 | 11 | 3,232,750.00 | 3,856,800.00 | 1,535,275.00 | 1,535,275.00 | 0.00 |
| Vijay Nagar Colony | 131 | 45 | 2,819,750.00 | 4,373,475.00 | 1,782,750.00 | 1,782,750.00 | 0.00 |
| Zakir Nagar | 18 | 0 | 733,700.00 | 238,100.00 | 238,100.00 | 0.00 | 238,100.00 |

## Tables

| Backup table | Rows in backup | Imported | Already existed (shared) | Skipped |
|---|---:|---:|---:|---:|
| org_master | 5 | 3 | 2 |  |
| branches | 12 | 11 |  | 1 |
| classes | 9 | 9 |  |  |
| class_sections | 526 | 519 |  | 7 |
| feetypes | 74 | 68 |  | 6 |
| classfeestructure | 195 | 186 |  | 9 |
| fee_installments | 144 | 132 |  | 12 |
| concessions | 360 | 330 |  | 30 |
| document_types | 1 | 1 |  |  |
| students | 1,328 | 1,321 |  | 7 |
| student_academic_records | 1,938 | 1,930 |  | 8 |
| student_documents | 4 | 2 |  | 2 |
| studentfees | 16,827 | 16,729 |  | 98 |
| fee_receipt_transactions | 48 | 47 |  | 1 |
| fee_payments | 8,414 | 8,377 |  | 37 |
| fee_payment_reversals | 0 | 0 |  |  |
| student_fee_adjustments | 0 | 0 |  |  |
| remittance_master | 681 | 674 |  | 7 |
| remittance_receipts | 4,982 | 4,959 |  | 23 |
| remittance_denominations | 1,448 | 1,438 |  | 10 |
| concession_requests | 4 | 2 |  | 2 |
| subjectmaster | 14 | 14 |  |  |
| classsubjectassignment | 1,007 | 917 |  | 90 |
| studentsubjectassignment | 9,613 | 9,522 |  | 91 |
| testtype | 4 | 4 |  |  |
| class_test | 98 | 88 |  | 10 |
| class_test_subjects | 679 | 619 |  | 60 |
| student_test_assignments | 1,129 | 1,108 |  | 21 |
| student_marks | 9,076 | 8,976 |  | 100 |
| test_attendance_months | 189 | 186 |  | 3 |
| grade_scales | 8 | 8 |  |  |
| grade_scale_details | 56 | 56 |  |  |
| attendance | 106,847 | 106,834 |  | 13 |
| hifz_programs | 2 | 2 |  |  |
| hifzrewards_master | 59 | 59 |  |  |
| student_hifz_progress | 896 | 889 |  | 7 |
| student_hifz_rewards | 55 | 51 |  | 4 |
| petty_cash_ledger | 26 | 26 |  |  |
| petty_cash | 707 | 699 |  | 8 |
| petty_cash_voucher_items | 721 | 709 |  | 12 |
| petty_cash_fund_allocations -> petty_cash_fund_allocation | 63 | 60 |  | 3 |
| holiday_calendar | 88 | 88 |  |  |
| weekly_off_rule | 9 | 8 |  | 1 |
| enrollment_sequences | 14 | 13 |  | 1 |

### Skipped rows, cleared links and columns without a place

- branches: 1 row(s) skipped - left out on request
- class_sections: 7 row(s) skipped - it belongs to a row that is not being imported
- feetypes: 6 row(s) skipped - its branch is not being imported
- feetypes: 4 row(s) - branch text 'Old Delh' is not a branch (kept as text, no branch link)
- feetypes: 4 row(s) - branch text 'Mojpu' is not a branch (kept as text, no branch link)
- classfeestructure: 9 row(s) skipped - its branch is not being imported
- fee_installments: 12 row(s) skipped - its branch is not being imported
- concessions: 30 row(s) skipped - its branch is not being imported
- students: 7 row(s) skipped - its branch is not being imported
- student_academic_records: 8 row(s) skipped - it belongs to a row that is not being imported
- student_documents: 2 row(s) skipped - it belongs to a row that is not being imported
- studentfees: 98 row(s) skipped - it belongs to a row that is not being imported
- fee_receipt_transactions: 1 row(s) skipped - it belongs to a row that is not being imported
- fee_payments: 37 row(s) skipped - its branch is not being imported
- remittance_master: 7 row(s) skipped - it belongs to a row that is not being imported
- remittance_receipts: 23 row(s) skipped - it belongs to a row that is not being imported
- remittance_denominations: 10 row(s) skipped - it belongs to a row that is not being imported
- concession_requests: 2 row(s) skipped - it belongs to a row that is not being imported
- classsubjectassignment: 90 row(s) skipped - its branch is not being imported
- studentsubjectassignment: 91 row(s) skipped - its branch is not being imported
- class_test: 10 row(s) skipped - its branch is not being imported
- class_test_subjects: 60 row(s) skipped - it belongs to a row that is not being imported
- student_test_assignments: 21 row(s) skipped - its branch is not being imported
- student_marks: 100 row(s) skipped - its branch is not being imported
- test_attendance_months: 3 row(s) skipped - its branch is not being imported
- test_attendance_months: 2 row(s) - branch text 'HATTB' is not a branch (kept as text, no branch link)
- test_attendance_months: 32 row(s) - branch text 'HAVCB' is not a branch (kept as text, no branch link)
- test_attendance_months: 24 row(s) - branch text 'HASN' is not a branch (kept as text, no branch link)
- test_attendance_months: 24 row(s) - branch text 'HAMNG' is not a branch (kept as text, no branch link)
- test_attendance_months: 20 row(s) - branch text 'HATK' is not a branch (kept as text, no branch link)
- test_attendance_months: 24 row(s) - branch text 'HACM' is not a branch (kept as text, no branch link)
- test_attendance_months: 24 row(s) - branch text 'HARG' is not a branch (kept as text, no branch link)
- test_attendance_months: 16 row(s) - branch text 'HASNC' is not a branch (kept as text, no branch link)
- test_attendance_months: 16 row(s) - branch text 'HAMBB' is not a branch (kept as text, no branch link)
- attendance: 13 row(s) skipped - its branch is not being imported
- student_hifz_progress: 7 row(s) skipped - it belongs to a row that is not being imported
- student_hifz_rewards: 4 row(s) skipped - it belongs to a row that is not being imported
- petty_cash: 8 row(s) skipped - it belongs to a row that is not being imported
- petty_cash: column(s) not in this application, not copied: approved_at
- petty_cash_voucher_items: 12 row(s) skipped - it belongs to a row that is not being imported
- petty_cash_fund_allocations: 3 row(s) skipped - it belongs to a row that is not being imported
- weekly_off_rule: 1 row(s) skipped - it belongs to a row that is not being imported
- enrollment_sequences: 1 row(s) skipped - it belongs to a row that is not being imported

## Tables not imported

- alembic_version: technical table
- audit_logs: audit history stays in the old system
- fee_payments_concession_backup_20261110 (158 rows): not a table of this application
- parameter_table: settings table that this application does not have
- password_reset_otps: belongs to the old users
- user_branch_access: belongs to the old users
- user_class_access: belongs to the old users
- users: users are created fresh in this application

## Things to know about the data

- Receipt lines in the old style (not tied to one fee row): 8,279. They are kept as history.
- Inactive students who still have a fee due: 99.
- Students whose fee rows and receipts disagree on the amount paid: 4. Both are imported unchanged.
    - HAOD016: fee rows say 15,750.00, receipts say 6,000.00
    - HASN0692: fee rows say 38,450.00, receipts say 39,450.00
    - HASN368: fee rows say 20,000.00, receipts say 16,000.00
    - HATK0027: fee rows say 49,700.00, receipts say 44,950.00
- Receipt numbers used for more than one student inside one branch: 1.
    - Old Delhi: receipt 01
- Grade scales with the same total marks: 3 scales of 100 marks. Check in Grade Scale Manager which one each subject should use.
- Admission categories used by students: Hifz (798), Hifz+Nazira (379), (blank) (142), Nazira (2). The school must list these in School Management.
- Subject categories used: Academic (9), Hifz (5). The school must have these switched on.
- Files that are NOT in the backup and must be copied by hand: 798 student photos, 2 student documents, 406 deposit slips.
- Users are not imported: 'collected by' keeps the cashier's name as text, and the user id links (created by, approved by) are empty.
- Added LOCATION 'Del' to the shared list (all schools see it).
- Added ACADEMIC_YEAR '2027-2028' to the shared list (all schools see it).
- Added ACADEMIC_YEAR '2025-2026' to the shared list (all schools see it).
