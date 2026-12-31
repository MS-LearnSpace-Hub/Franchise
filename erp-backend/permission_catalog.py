ACTION_KEYS = ("read", "write", "append", "delete")


def permission(dashboard: str, module: str, component: str, code: str, description: str | None = None) -> dict[str, str]:
    """
    Create a permission metadata dictionary.
    
    Args:
        dashboard: Dashboard category name
        module: Module name
        component: Component name
        code: Unique permission code (dot-separated)
        description: Human-readable description (defaults to "Access {component}")
    
    Returns:
        Dictionary containing permission metadata
    """
    return {
        "dashboard": dashboard,
        "module": module,
        "component": component,
        "code": code,
        "description": description or f"Access {component}",
    }


PERMISSION_CATALOG = [
    permission("Home", "Dashboard", "Dashboard", "home.dashboard.dashboard", "View dashboard summary"),
    permission("Home", "Dashboard", "Profile", "home.dashboard.profile", "View and update own profile"),
    permission("Home", "Dashboard", "Report Card", "home.dashboard.report-card", "View report card dashboard"),
    permission("Home", "Dashboard", "Student Report Card", "home.dashboard.student-report-card", "View student report cards"),

    permission("Administration", "SMS", "SMS Center", "administration.sms.sms-center", "Access to SMS Center for attendance, fee and announcement SMS"),
    permission("Administration", "SMS", "Send SMS", "administration.sms.send-sms", "Send attendance, fee due and other SMS from SMS Center"),
    permission("Administration", "SMS", "SMS Reports", "administration.sms.reports", "View SMS delivery reports"),
    permission("Administration", "SMS", "SMS Templates", "administration.sms.templates", "View, create, edit and deactivate SMS templates"),
    permission("Administration", "SMS", "SMS Events", "administration.sms.events", "Create and manage SMS events (common or per branch)"),
    permission("Administration", "SMS", "SMS School Account", "administration.sms.provider-settings", "View and manage the school-level SMS account (shared by branches set to 'School account')"),
    permission("Administration", "SMS", "SMS Branch Account", "administration.sms.branch-account", "Manage a branch's own SMS account"),
    permission("Administration", "SMS", "SMS Account Choice", "administration.sms.account-choice", "Choose which SMS account a branch uses (school / own / none)"),
    permission("Administration", "Student", "Student Administration", "administration.student.student-administration", "Access to Student Administration module"),
    permission("Administration", "Student", "Search Student", "administration.student.search-student"),
    permission("Administration", "Student", "Create Student", "administration.student.create-student"),
    permission("Administration", "Student", "Update Student Details", "administration.student.update-student-details"),
    permission("Administration", "Student", "Change Section", "administration.student.change-section"),
    permission("Administration", "Student", "Promote Students", "administration.student.promote-students"),
    permission("Administration", "Student", "Demote Students", "administration.student.demote-students"),
    permission("Administration", "Student", "Make Student Inactive", "administration.student.make-student-inactive"),
    permission("Administration", "Student", "Import Student Data", "administration.student.import-student-data"),
    permission("Administration", "Student", "Student Concession", "administration.student.student-concession"),
    permission("Administration", "Student", "Student Document Management", "administration.student.student-document-management"),

    permission("Fees", "Fee", "Fee Dashboard", "fees.fee.fee-dashboard"),
    permission("Fees", "Fee", "Take Fee", "fees.fee.take-fee"),
    permission("Fees", "Fee", "Fee Receipt", "fees.fee.fee-receipt"),
    permission("Fees", "Fee", "Fee Type", "fees.fee.fee-type"),
    permission("Fees", "Fee", "Class Fee Structure", "fees.fee.class-fee-structure"),
    permission("Fees", "Fee", "Assign Special Fee", "fees.fee.assign-special-fee"),
    permission("Fees", "Fee", "Update Student Fee Structure", "fees.fee.update-student-fee-structure"),
    permission("Fees", "Fee", "Update Rebate Date", "fees.fee.update-rebate-date"),
    permission("Fees", "Fee", "Fee Installments", "fees.fee.fee-installments"),
    permission("Fees", "Fee", "Delete Fee Receipt", "fees.fee.delete-fee-receipt", "Access to cancel or delete fee receipts"),
    permission("Fees", "Fee", "Concession Master", "fees.fee.concession-master"),
    permission("Fees", "Fee", "Approve Concession", "fees.fee.concession-approval", "Approve, reject or cancel student concession requests of the same school"),
    permission("Fees", "Fee", "Fee Reconciliation Audit", "fees.fee.fee-reconciliation-audit", "Check fee balances against the payment ledger and approve corrections"),
    permission("Fees", "Fee", "Fee Reports", "fees.fee.fee-reports"),
    permission("Fees", "Fee", "Standard Due Report", "fees.fee.standard-due-report", "View the Standard Due tab in Fee Reports"),
    permission("Fees", "Fee", "Consolidated Fee Report", "fees.fee.consolidated-fee-report", "View the Consolidated tab in Fee Reports"),
    permission("Fees", "Fee", "Fee Report Components", "fees.fee.fee-report-components"),
    permission("Fees", "Fee", "Deleted Receipts", "fees.fee.deleted-receipts"),
    permission("Fees", "Fee", "Fee Concession Report", "fees.fee.fee-concession-report"),
    permission("Fees", "Fee", "Adjust Fee Report", "fees.fee.adjust-fee-report"),
    permission("Fees", "Cash Management", "Petty Cash Entry", "fees.fee.petty-cash"),
    permission("Fees", "Cash Management", "Fund Allocation", "fees.fee.petty-cash-fund-allocation"),
    permission("Fees", "Cash Management", "Month Wise Ledger", "fees.fee.petty-cash-monthly-expenses"),
    permission("Fees", "Cash Management", "Petty Cash Report", "fees.fee.petty-cash-report"),
    permission("Fees", "Cash Management", "Petty Cash Approval", "fees.fee.petty-cash-approval"),
    permission("Fees", "Cash Management", "Remittance Approvals", "fees.fee.remittance-approvals", "Manage and approve cash remittances"),
    permission("Fees", "Cash Management", "Cash Remittance Deposit", "fees.fee.remittance-deposit", "Create and submit cash remittances"),
    permission("Fees", "Cash Management", "Reconciliation Dashboard", "fees.fee.reconciliation-dashboard", "View cash reconciliation dashboard"),
    permission("Fees", "Fee", "Reports", "fees.fee.reports"),

    permission("Academics", "Academic", "Academic Management", "academics.academic.academic-management"),
    permission("Academics", "Academic", "Academics", "academics.academic.academics"),
    permission("Academics", "Academic", "Subject Master", "academics.academic.subject-master"),
    permission("Academics", "Academic", "Class Subject Assignment", "academics.academic.class-subject-assignment"),
    permission("Academics", "Academic", "Assign Student Subjects", "academics.academic.assign-student-subjects"),
    permission("Academics", "Academic", "Assign Subject Tests", "academics.academic.assign-subject-tests"),
    permission("Academics", "Academic", "Assign Student Tests", "academics.academic.assign-student-tests"),
    permission("Academics", "Academic", "Class Test Assignment", "academics.academic.class-test-assignment"),
    permission("Academics", "Academic", "Test Type Manager", "academics.academic.test-type-manager"),
    permission("Academics", "Academic", "Grade Scale Manager", "academics.academic.grade-scale-manager"),
    permission("Academics", "Academic", "Marks Entry", "academics.academic.marks-entry"),
    permission("Academics", "Academic", "Marks Entry All Subjects", "academics.academic.marks-entry-all-subjects"),
    permission("Academics", "Academic", "Marks Upload", "academics.academic.marks-upload"),
    permission("Academics", "Academic", "Subject Categories", "academics.academic.subject-categories", "Create and remove the school's own subject categories"),
    permission("Academics", "Hifz", "Hifz Academic", "academics.hifz.hifz-academic", "Access the Hifz Academic module (schools with Hifz switched on)"),
    permission("Academics", "Hifz", "Hifz Target Settings", "academics.hifz.target-settings", "Manage Hifz target levels (paras and months)"),
    permission("Academics", "Hifz", "Hifz Progress Entry", "academics.hifz.progress-entry", "Enter student Hifz progress"),
    permission("Academics", "Hifz", "Hifz Rewards", "academics.hifz.rewards", "Enter and view student Hifz rewards"),
    permission("Academics", "Hifz", "Hifz Reward Settings", "academics.hifz.reward-settings", "Manage Hifz reward rules for the school"),
    permission("Academics", "Hifz", "Hifz Report Card", "academics.hifz.report-card", "Print the Hifz report card (Hifz template, separate from the Academics report card)"),
    permission("Academics", "Online Class", "Online Class", "academics.online-class.online-class", "Schedule and manage online classes (Zoom/Google Meet)"),
    permission("Academics", "Online Class", "Zoom Settings", "academics.online-class.zoom-settings", "Configure Zoom credentials for branch/school"),

    permission("Attendance", "Attendance", "Student Attendance", "attendance.attendance.student-attendance"),
    permission("Attendance", "Attendance", "Set Exam Attendance", "attendance.attendance.set-exam-attendance"),

    permission("Setup", "School Setup", "Setup School", "setup.school-setup.setup-school"),
    permission("Setup", "School Setup", "Classes Management", "setup.school-setup.classes-management"),
    permission("Setup", "School Setup", "Class Summary", "setup.school-setup.class-summary"),
    permission("Setup", "School Setup", "Configuration", "setup.school-setup.configuration"),

    permission("Documents", "Documents", "Document Administration", "documents.documents.document-administration"),
    permission("Documents", "Documents", "Document Management", "documents.documents.document-management"),

    permission("System", "Users", "User Management", "system.users.user-management"),
    permission("System", "Roles", "Role Permissions", "system.roles.role-permissions"),
    permission("System", "Franchise", "Franchise Management", "system.franchise.franchise-management"),
    permission("System", "School", "School Management", "system.school.school-management"),
    permission("System", "Audit Logs", "Audit Log Management", "system.audit.audit-logs", "View, export backup, and purge old audit logs"),

    permission("HR", "HR", "HR Management", "hr.hr.hr-management"),
    permission("HR", "HR", "Staff Master", "hr.hr.staff-master", "Create and manage staff profiles and login access"),
    permission("HR", "HR", "Staff Directory", "hr.hr.staff-directory", "View staff directory and search staff"),
    permission("HR", "HR", "Staff Profile", "hr.hr.staff-profile", "View individual staff profile"),
    permission("HR", "HR", "Staff Update", "hr.hr.staff-update", "Update existing staff details"),
    permission("HR", "HR", "Staff Documents", "hr.hr.staff-documents", "Manage staff KYC and documents"),
    permission("HR", "HR", "Staff Document Types", "hr.hr.staff-document-types", "Manage document types for staff"),
    permission("HR", "HR", "Staff Payroll", "hr.hr.staff-payroll", "Manage staff salary and payroll details"),
    permission("HR", "HR", "Staff Bank Details", "hr.hr.staff-bank-details", "Manage staff bank accounts and statutory details"),
    permission("HR", "HR", "Staff Login Access", "hr.hr.staff-login", "Manage staff login roles and passwords"),
    permission("HR", "HR", "Staff Categories", "hr.hr.staff-categories", "Manage staff HR categories (Teaching, Non-Teaching, Menial, etc.)"),
    permission("HR", "HR", "Staff Statuses", "hr.hr.staff-statuses", "Manage employment status master (Active, Probation, etc.)"),
    permission("HR", "HR", "Departments", "hr.hr.departments"),
    permission("HR", "HR", "Designations", "hr.hr.designations"),
    permission("HR", "HR", "Shifts", "hr.hr.shifts"),
    permission("HR", "Biometrics", "Biometric Devices", "hr.biometrics.devices", "Manage biometric device hardware"),
    permission("HR", "Biometrics", "Staff Biometric Mapping", "hr.biometrics.mapping", "Map staff to biometric devices"),
    permission("HR", "Attendance", "Attendance Summary", "hr.attendance.summary", "View staff attendance summary"),
    permission("HR", "Attendance", "Punch Log", "hr.attendance.punch-log", "View raw biometric punch logs"),
]
from timetable_permission_catalog import TIMETABLE_PERMISSIONS
PERMISSION_CATALOG += TIMETABLE_PERMISSIONS

LEGACY_PERMISSION_ALIASES = {
    "system.school.management": "system.school.school-management",
    "home.dashboard.main": "home.dashboard.dashboard",
    "academics.academic.management": "academics.academic.academic-management",
    "academics.attendance.student": "attendance.attendance.student-attendance",
    "fees.setup.masters": "fees.fee.fee-type",
    "fees.collections.receipt-entry": "fees.fee.take-fee",
    "fees.reports.fee-reports": "fees.fee.fee-reports",
    "administration.students.management": "administration.student.student-administration",
    "administration.documents.management": "documents.documents.document-management",
    "setup.school.setup": "setup.school-setup.setup-school",
    "system.users.management": "system.users.user-management",
    "system.roles.permissions": "system.roles.role-permissions",
    "system.franchise.management": "system.franchise.franchise-management",
}


def full_action_permission():
    return {f"can_{action}": True for action in ACTION_KEYS}
