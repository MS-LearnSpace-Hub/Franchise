from datetime import datetime, date, time
from extensions import db, get_now
from decimal import Decimal
from sqlalchemy import or_, event, select
from sqlalchemy.orm import declared_attr
from sqlalchemy import inspect
# pyrefly: ignore [missing-import]
from flask import g, has_request_context, request


class ImmutableLedgerError(Exception):
    """Raised when code attempts to mutate or delete immutable posted ledger records."""
    pass

 

class AuditLog(db.Model):
    __tablename__ = "audit_logs"

    id = db.Column(db.BigInteger, primary_key=True)

    table_name = db.Column(db.String(100), nullable=False)
    record_id = db.Column(db.String(100), nullable=True)

    module = db.Column(db.String(50), nullable=True)

    action = db.Column(db.String(20), nullable=False)

    old_data = db.Column(db.JSON, nullable=True)
    new_data = db.Column(db.JSON, nullable=True)

    user_id = db.Column(db.Integer, db.ForeignKey('users.user_id'), nullable=True)
    ip_address = db.Column(db.String(50), nullable=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)

    timestamp = db.Column(db.DateTime, nullable=False)

    __table_args__ = (
        db.Index("idx_audit_table_record", "table_name", "record_id"),
        db.Index("idx_audit_user", "user_id"),
        db.Index("idx_audit_timestamp", "timestamp"),
    )
    
class AuditMixin(object):
    """
    Mixin to add created_at, updated_at, created_by, updated_by to all tables.
    """
    __audit_module__ = "GENERAL"
    created_at = db.Column(db.DateTime, default=get_now, nullable=False)
    updated_at = db.Column(db.DateTime, default=get_now, onupdate=get_now, nullable=False)

    @declared_attr
    def created_by(cls):
        return db.Column(db.Integer, db.ForeignKey('users.user_id'), nullable=True)

    @declared_attr
    def updated_by(cls):
        return db.Column(db.Integer, db.ForeignKey('users.user_id'), nullable=True)

class ClassMaster(db.Model, AuditMixin):
    __tablename__ = "classes"
    __audit_module__ = "ACADEMICS"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    class_name = db.Column(db.String(50), unique=True, nullable=False)
    location = db.Column(db.String(50), default="Hyderabad")
    branch = db.Column(db.String(50), default="All")
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)


class ClassDisplayOrder(db.Model, AuditMixin):
    __tablename__ = "class_display_orders"
    __audit_module__ = "ACADEMICS"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    class_id = db.Column(db.Integer, db.ForeignKey('classes.id', ondelete='CASCADE'), nullable=False)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='CASCADE'), nullable=False)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='CASCADE'), nullable=True)
    display_order = db.Column(db.Integer, default=0, nullable=False)
    
    class_obj = db.relationship('ClassMaster', backref=db.backref('display_orders', lazy='dynamic', cascade="all, delete-orphan"))
    branch_obj = db.relationship('Branch')
    school_obj = db.relationship('School')

    __table_args__ = (
        db.UniqueConstraint('class_id', 'branch_id', name='uq_class_branch_order'),
    )



class ClassSection(db.Model, AuditMixin):
    __tablename__ = "class_sections"
    __audit_module__ = "ACADEMICS"

    id = db.Column(db.Integer, primary_key=True)

    # FK to ClassMaster
    class_id = db.Column(
        db.Integer,
        db.ForeignKey("classes.id", ondelete="RESTRICT"),
        nullable=False
    )

    # FK to Branch
    branch_id = db.Column(
        db.Integer,
        db.ForeignKey("branches.id", ondelete="RESTRICT"),
        nullable=False
    )
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)

    academic_year = db.Column(db.String(20), nullable=False)

    section_name = db.Column(db.String(10), nullable=False)

    student_strength = db.Column(db.Integer, nullable=False)

    is_active = db.Column(db.Boolean, default=True)

    __table_args__ = (
        db.UniqueConstraint(
            "class_id",
            "branch_id",
            "academic_year",
            "section_name",
            name="uq_class_branch_year_section"
        ),
        # Indexes for frequent lookup
        db.Index("idx_class_section_branch_year", "branch_id", "academic_year"),
        db.Index("idx_class_section_class", "class_id"),
    )


class Role(db.Model, AuditMixin):
    __tablename__ = "roles"
    __audit_module__ = "SYSTEM"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    name = db.Column(db.String(80), unique=True, nullable=False)
    description = db.Column(db.String(255), nullable=True)
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    is_system = db.Column(db.Boolean, nullable=False, default=False)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)

    permissions = db.relationship(
        "RolePermission",
        back_populates="role",
        cascade="all, delete-orphan",
        lazy="dynamic",
    )


class Permission(db.Model, AuditMixin):
    __tablename__ = "permissions"
    __audit_module__ = "SYSTEM"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    dashboard = db.Column(db.String(100), nullable=False)
    module = db.Column(db.String(100), nullable=False)
    component = db.Column(db.String(120), nullable=False)
    code = db.Column(db.String(160), unique=True, nullable=False)
    description = db.Column(db.String(255), nullable=True)
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)

    role_permissions = db.relationship("RolePermission", back_populates="permission", lazy="dynamic")

    __table_args__ = (
        db.UniqueConstraint("dashboard", "module", "component", name="uq_permission_path"),
    )


class RolePermission(db.Model, AuditMixin):
    __tablename__ = "role_permissions"
    __audit_module__ = "SYSTEM"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    role_id = db.Column(db.Integer, db.ForeignKey("roles.id", ondelete="CASCADE"), nullable=False)
    permission_id = db.Column(db.Integer, db.ForeignKey("permissions.id", ondelete="CASCADE"), nullable=False)
    can_read = db.Column(db.Boolean, nullable=False, default=False)
    can_write = db.Column(db.Boolean, nullable=False, default=False)
    can_append = db.Column(db.Boolean, nullable=False, default=False)
    can_delete = db.Column(db.Boolean, nullable=False, default=False)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)

    role = db.relationship("Role", back_populates="permissions")
    permission = db.relationship("Permission", back_populates="role_permissions")

    __table_args__ = (
        db.UniqueConstraint("role_id", "permission_id", name="uq_role_permission"),
        db.Index("idx_role_permissions_role", "role_id"),
        db.Index("idx_role_permissions_permission", "permission_id"),
    )



class User(db.Model, AuditMixin):
    __tablename__ = "users"
    __audit_module__ = "SYSTEM"
    user_id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    username = db.Column(db.String(50), unique=True, nullable=False)
    password = db.Column(db.String(255), nullable=False)
    # Roles: 'SuperAdmin' | 'Admin' | 'User'
    role = db.Column(db.String(20), default="Admin")
    useremail = db.Column(db.String(100), unique=True, nullable=True)
    # Legacy string columns (kept for backward compat)
    branch = db.Column(db.String(50), default="AllBranches")
    location = db.Column(db.String(50), default="Hyderabad")
    # New FK columns (nullable – migrated gradually)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    role_id = db.Column(db.Integer, db.ForeignKey('roles.id', ondelete='SET NULL'), nullable=True)
    default_school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    default_branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    is_active = db.Column(db.Boolean, default=True)
    staff_id = db.Column(db.Integer, db.ForeignKey('staff_master.id', ondelete='SET NULL'), nullable=True)
    # Security / First-login fields
    is_first_login = db.Column(db.Boolean, nullable=False, default=True)
    password_changed_at = db.Column(db.DateTime, nullable=True)
    last_login = db.Column(db.DateTime, nullable=True)
    failed_login_count = db.Column(db.Integer, nullable=False, default=0)

    # Relationships
    school_obj = db.relationship('School', foreign_keys=[school_id])
    branch_obj = db.relationship('Branch', foreign_keys=[branch_id])
    role_obj = db.relationship('Role', foreign_keys=[role_id])
    default_school_obj = db.relationship('School', foreign_keys=[default_school_id])
    default_branch_obj = db.relationship('Branch', foreign_keys=[default_branch_id])
    staff_obj = db.relationship('StaffMaster', foreign_keys=[staff_id])


class PasswordResetOTP(db.Model, AuditMixin):
    __tablename__ = "password_reset_otps"
    __audit_module__ = "SYSTEM"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.user_id'), nullable=False)
    otp_hash = db.Column(db.String(64), nullable=False)
    expires_at = db.Column(db.DateTime, nullable=False)
    used = db.Column(db.Boolean, nullable=False, default=False)
    attempts = db.Column(db.Integer, default=0)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    
    user = db.relationship('User', foreign_keys=[user_id], backref=db.backref('reset_otps', lazy=True))


class Student(db.Model, AuditMixin):
    __tablename__ = "students"
    __audit_module__ = "STUDENT"
    student_id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    
    # Basic Information
    admission_no = db.Column(db.String(50), unique=True)
    enrollment_no = db.Column(db.String(50))
    first_name = db.Column(db.String(100))
    StudentMiddleName = db.Column(db.String(100))
    last_name = db.Column(db.String(100))
    gender = db.Column(db.String(10))
    dob = db.Column(db.Date)
    Doa = db.Column(db.Date)
    BloodGroup = db.Column(db.String(10))
    Adharcardno = db.Column(db.String(50))
    Religion = db.Column(db.String(50))
    phone = db.Column(db.String(20))
    email = db.Column(db.String(100))
    address = db.Column(db.Text)
    Category = db.Column(db.String(50))
    clazz = db.Column("class", db.String(20))
    section = db.Column(db.String(20))
    Roll_Number = db.Column(db.Integer)
    admission_date = db.Column(db.Date)
    status = db.Column(db.Enum("Active", "Inactive"), default="Active")
    MotherTongue = db.Column(db.String(50))
    Caste = db.Column(db.String(50))
    StudentType = db.Column(db.String(50))
    House = db.Column(db.String(50))
    photopath = db.Column(db.String(255))
    
    # Father Information
    Fatherfirstname = db.Column(db.String(100))
    FatherMiddleName = db.Column(db.String(100))
    FatherLastName = db.Column(db.String(100))
    FatherPhone = db.Column(db.String(20))
    SmsNo = db.Column(db.String(20))
    FatherEmail = db.Column(db.String(100))
    PrimaryQualification = db.Column(db.String(100))
    FatherOccuption = db.Column(db.String(100))
    FatherCompany = db.Column(db.String(100))
    FatherDesignation = db.Column(db.String(100))
    FatherAadhar = db.Column(db.String(50))
    FatherOrganizationId = db.Column(db.String(100))
    FatherOtherOrganization = db.Column(db.String(100))
    
    # Mother Information
    Motherfirstname = db.Column(db.String(100))
    MothermiddleName = db.Column(db.String(100))
    Motherlastname = db.Column(db.String(100))
    SecondaryPhone = db.Column(db.String(20))
    SecondaryEmail = db.Column(db.String(100))
    SecondaryQualification = db.Column(db.String(100))
    SecondaryOccupation = db.Column(db.String(100))
    SecondaryCompany = db.Column(db.String(100))
    SecondaryDesignation = db.Column(db.String(100))
    MotherAadhar = db.Column(db.String(50))
    MotherOrganizationId = db.Column(db.String(100))
    MotherOtherOrganization = db.Column(db.String(100))
    
    # Guardian Information
    GuardianName = db.Column(db.String(100))
    GuardianRelation = db.Column(db.String(50))
    GuardianQualification = db.Column(db.String(100))
    GuardianOccupation = db.Column(db.String(100))
    GuardianDesignation = db.Column(db.String(100))
    GuardianDepartment = db.Column(db.String(100))
    GuardianOfficeAddress = db.Column(db.Text)
    GuardianContactNo = db.Column(db.String(20))
    
    # Previous School Information
    SchoolName = db.Column(db.String(100))
    AdmissionNumber = db.Column(db.String(100))
    TCNumber = db.Column(db.String(20))
    PreviousSchoolClass = db.Column(db.String(15))
   
    
    # Additional Information
    AdmissionCategory = db.Column(db.String(50))
    AdmissionClass = db.Column(db.String(20))
    StudentHeight = db.Column(db.Numeric(5, 2))
    StudentWeight = db.Column(db.Numeric(5, 2))
    SamagraId = db.Column(db.String(50))
    ChildId = db.Column(db.String(50))
    PEN = db.Column(db.String(50))
    permanentCity = db.Column(db.String(100))
    previousSchoolName = db.Column(db.String(200))
    primaryIncomePerYear = db.Column(db.Numeric(12, 2))
    secondaryIncomePerYear = db.Column(db.Numeric(12, 2))
    primaryOfficeAddress = db.Column(db.Text)
    secondaryOfficeAddress = db.Column(db.Text)
    Hobbies = db.Column(db.Text)
    SecondLanguage = db.Column(db.String(50))
    ThirdLanguage = db.Column(db.String(50))
    GroupUniqueId = db.Column(db.String(50))
    serviceNumber = db.Column(db.String(50))
    EmploymentservingStatus = db.Column(db.String(50))
    inactivated_date = db.Column(db.DateTime, nullable=True)
    inactivate_reason = db.Column(db.String(255), nullable=True)
    inactivated_by = db.Column(db.Integer, nullable=True)
    ApaarId = db.Column(db.String(50))
    Stream = db.Column(db.String(50))
    EmploymentCategory = db.Column(db.String(50))
    
    # Branch and Year Segregation
    location = db.Column(db.String(50), default="Hyderabad")
    branch = db.Column(db.String(50))
    academic_year = db.Column(db.String(20))
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)

    __table_args__ = (
        db.Index('idx_student_occupancy', 'class', 'section', 'branch', 'academic_year'),
    )


class FeeType(db.Model, AuditMixin):
    __tablename__ = "feetypes"
    __audit_module__ = "FEES"
    __table_args__ = (
        db.UniqueConstraint('feetype', 'branch', 'academic_year', 'school_id', name='uq_feetype_branch_year_school'),
    )
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    feetype = db.Column(db.String(100), nullable=False)
    category = db.Column(db.String(50))
    feetypegroup = db.Column(db.String(50))
    type = db.Column(db.String(50), default="Installment")
    displayname = db.Column(db.String(100))
    isrefundable = db.Column(db.Boolean, default=False)
    description = db.Column(db.String(255))
    
    # Branch and Year Segregation
    branch = db.Column(db.String(50))              # legacy string (keep for compat)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    location = db.Column(db.String(50), default="Hyderabad")
    academic_year = db.Column(db.String(20))
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)


class StudentFee(db.Model, AuditMixin):
    __tablename__ = "studentfees"
    __audit_module__ = "FEES"
    id = db.Column(db.Integer, primary_key=True)
    student_id = db.Column(db.Integer, db.ForeignKey("students.student_id"))
    fee_id = db.Column(db.Integer, nullable=True)  # Added to match DB schema
    fee_type_id = db.Column(db.Integer, db.ForeignKey("feetypes.id"))
    academic_year = db.Column(db.String(20))
    month = db.Column(db.String(20))
    monthly_amount = db.Column(db.Numeric(10, 2)) # Added to match DB schema
    total_fee = db.Column(db.Numeric(10, 2))
    paid_amount = db.Column(db.Numeric(10, 2), default=0)
    due_amount = db.Column(db.Numeric(10, 2), default=0)
    concession = db.Column(db.Numeric(10, 2), default=0)
    status = db.Column(db.Enum("Pending", "Partial", "Paid"), default="Pending")
    due_date = db.Column(db.Date, nullable=True)  # Added to match DB schema
    is_active = db.Column(db.Boolean, nullable=False, default= True)
    deleted_at = db.Column(db.DateTime, nullable = True)
    deleted_by = db.Column(db.Integer,nullable = True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    fee_type = db.relationship("FeeType")
    student = db.relationship("Student")


class ClassFeeStructure(db.Model, AuditMixin):
    __tablename__ = "classfeestructure"
    __audit_module__ = "FEES"
    id = db.Column(db.Integer, primary_key=True)
    clazz = db.Column("class", db.String(50))
    feetypeid = db.Column(db.Integer, db.ForeignKey("feetypes.id"))
    academicyear = db.Column(db.String(20))
    totalamount = db.Column(db.Numeric(10, 2))
    monthly_amount = db.Column(db.Numeric(10, 2))
    installments_count = db.Column(db.Integer, default=0)
    isnewadmission = db.Column(db.Boolean, default=False)
    feegroup = db.Column(db.String(50))
    feetype = db.relationship("FeeType")

    # Branch and Year Segregation
    branch = db.Column(db.String(50))              # legacy string (keep for compat)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    location = db.Column(db.String(50), default="Hyderabad")
    academic_year = db.Column(db.String(20))
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)


class Concession(db.Model, AuditMixin):
    __tablename__ = "concessions"
    __audit_module__ = "FEES"
    __table_args__ = (
        db.UniqueConstraint('title', 'branch', 'academic_year', 'fee_type_id', name='uq_concession_title_branch_year_feetype'),
    )
    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(100)) # e.g., "Sibling Discount"
    description = db.Column(db.String(255))
    location = db.Column(db.String(50), default="Hyderabad")
    branch = db.Column(db.String(50))              # legacy string (keep for compat)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    academic_year = db.Column(db.String(20))
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    fee_type_id = db.Column(db.Integer, db.ForeignKey("feetypes.id"))
    percentage = db.Column(db.Numeric(10, 2)) # The value, e.g., 50.00 or flat amount like 1500
    is_percentage = db.Column(db.Boolean, default=True) # Flag: True=%, False=Flat Amount
    show_in_payment = db.Column(db.Boolean, default=False) # Flag: Show in Fee Payment dropdown
    
    fee_type = db.relationship("FeeType")


class FeeInstallment(db.Model, AuditMixin):
    __tablename__ = "fee_installments"
    __audit_module__ = "FEES"
    id = db.Column(db.Integer, primary_key=True)
    installment_no = db.Column(db.Integer, nullable=False)
    title = db.Column(db.String(100), nullable=False)
    start_date = db.Column(db.Date, nullable=False)
    end_date = db.Column(db.Date, nullable=False)
    last_pay_date = db.Column(db.Date, nullable=False)
    is_admission = db.Column(db.Boolean, default=False)
    description = db.Column(db.Text)
    fee_type_id = db.Column(db.Integer, db.ForeignKey("feetypes.id"), nullable=True)
    location = db.Column(db.String(50), default="Hyderabad")
    branch = db.Column(db.String(50))              # legacy string (keep for compat)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    academic_year = db.Column(db.String(20))
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    
    fee_type = db.relationship("FeeType")


class FeePayment(db.Model, AuditMixin):
    # STEP 2: FINAL fee_payments TABLE
    __tablename__ = "fee_payments"
    __audit_module__ = "FEES"
    id = db.Column("payment_id", db.Integer, primary_key=True, autoincrement=True)

    # Receipt - Not strict unique to allow line items per receipt (One receipt = Multiple Fee Rows)
    receipt_no = db.Column(db.String(50), nullable=False, index=True) 

    # Organization scope - Snapshot
    branch = db.Column(db.String(50), nullable=False)  # snapshot name (intentionally kept for receipts)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    location = db.Column(db.String(50), nullable=False)
    academic_year = db.Column(db.String(20), nullable=False)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)

    # Student snapshot
    student_id = db.Column(db.Integer, db.ForeignKey("students.student_id"), nullable=False)
    class_name = db.Column("class", db.String(50), nullable=False) # Snapshot of class
    section = db.Column(db.String(20)) # Snapshot of section

    # Installment / Fee Type
    installment_id = db.Column(db.Integer) # derived from FeeInstallment if possible
    installment_name = db.Column(db.String(100)) # e.g. "June Fee"
    fee_type = db.Column(db.String(100))   # Tuition, Transport, etc.

    # Amounts (VERY IMPORTANT)
    gross_amount = db.Column(db.Numeric(10, 2))   # total fee for this item
    concession_amount = db.Column(db.Numeric(10, 2))
    net_payable = db.Column(db.Numeric(10, 2)) # gross - concession
    amount_paid = db.Column(db.Numeric(10, 2)) # Amount paying NOW
    due_amount = db.Column(db.Numeric(10, 2)) # Remaining due after this payment

    # Payment info
    payment_mode = db.Column(db.String(50))
    transaction_ref = db.Column(db.String(100))
    payment_date = db.Column(db.Date)
    payment_month = db.Column(db.Integer) # Monthly Collection Report
    payment_year = db.Column(db.Integer) 

    note = db.Column(db.String(25))
    TransactionDetails=db.Column(db.String(100))

    # Cheque Specific Fields
    cheque_no = db.Column(db.String(50))
    bank_name = db.Column(db.String(100))
    cheque_date = db.Column(db.Date)
    
    collected_by = db.Column(db.Integer) # User ID
    collected_by_name = db.Column(db.String(100)) # User Name (Added per request)

    status = db.Column(db.Enum("A", "I"), default="A") # A=Active, I=Inactive (Cancelled)
    cancel_reason = db.Column(db.String(255)) # Reason for cancellation

    # Phase 2 additive linkage & accounting snapshot columns (null-safe for legacy rows)
    student_fee_id = db.Column(db.Integer, db.ForeignKey("studentfees.id"), nullable=True, index=True)
    receipt_transaction_id = db.Column(db.BigInteger, db.ForeignKey("fee_receipt_transactions.id"), nullable=True, index=True)
    txn_concession_amount = db.Column(db.Numeric(10, 2), nullable=True, default=None)
    pre_applied_concession_snapshot = db.Column(db.Numeric(10, 2), nullable=True, default=None)
    prior_paid_amount = db.Column(db.Numeric(10, 2), nullable=True, default=None)
    concession_origin_status = db.Column(
        db.Enum("EXPLICIT_TXN", "PRE_PHASE2_UNKNOWN", name="fee_concession_origin_status"),
        nullable=False,
        default="PRE_PHASE2_UNKNOWN",
        server_default="PRE_PHASE2_UNKNOWN",
    )

    student = db.relationship("Student")
    student_fee = db.relationship("StudentFee", foreign_keys=[student_fee_id])
    receipt_transaction = db.relationship(
        "FeeReceiptTransaction",
        back_populates="payments",
        foreign_keys=[receipt_transaction_id],
    )

    __table_args__ = (
        db.Index("idx_fee_payment_student_year_status", "student_id", "academic_year", "status"),
        db.Index("idx_fee_payment_sf_status", "student_fee_id", "status"),
    )

    @property
    def external_transaction_reference(self):
        return self.TransactionDetails

    @property
    def external_transaction_description(self):
        return self.transaction_ref



# ----------------------------------------------------------
# BRANCH & ORGANIZATION MANAGEMENT (PHASE 1)
# ----------------------------------------------------------



# ----------------------------------------------------------
# BRANCH & ORGANIZATION MANAGEMENT (PHASE 1)
# ----------------------------------------------------------

class OrgMaster(db.Model, AuditMixin):
    __tablename__ = "org_master"
    __audit_module__ = "SYSTEM"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    master_type = db.Column(db.Enum('LOCATION', 'ACADEMIC_YEAR'), nullable=False)
    code = db.Column(db.String(50), nullable=False)
    display_name = db.Column(db.String(100), nullable=False)
    is_active = db.Column(db.Boolean, default=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    __table_args__ = (db.UniqueConstraint('master_type', 'code', name='_master_type_code_uc'),)


# ----------------------------------------------------------
# SCHOOL (TENANT) MODEL
# ----------------------------------------------------------

class School(db.Model, AuditMixin):
    """Top-level tenant entity. One school = one client/franchise brand."""
    __tablename__ = "schools"
    __audit_module__ = "SYSTEM"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    school_name = db.Column(db.String(150), nullable=False)
    school_code = db.Column(db.String(50), unique=True, nullable=True)
    logo_url = db.Column(db.String(500), nullable=True)       # e.g. /static/logos/school_1.png
    address = db.Column(db.Text, nullable=True)
    phone = db.Column(db.String(30), nullable=True)
    email = db.Column(db.String(100), nullable=True)
    theme_color = db.Column(db.String(20), nullable=True)     # e.g. #009746
    domain_name = db.Column(db.String(150), nullable=True)
    subscription_plan = db.Column(db.String(50), nullable=True)
    is_active = db.Column(db.Boolean, default=True)

    # Per-school feature switches (see school_settings.py for defaults)
    # Hifz Academic + Hifz Rewards are shown only when this is on.
    hifz_enabled = db.Column(db.Boolean, nullable=False, default=False, server_default=db.text('0'))
    # Comma-separated subject categories this school uses. NULL = default set.
    subject_categories = db.Column(db.String(500), nullable=True)
    # Comma-separated admission categories this school uses. NULL = default set.
    admission_categories = db.Column(db.String(500), nullable=True)

    # Relationships
    branches = db.relationship('Branch', backref='school', lazy='dynamic')


class Branch(db.Model, AuditMixin):
    __tablename__ = "branches"
    __audit_module__ = "SYSTEM"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    branch_code = db.Column(db.String(50), unique=True, nullable=False)
    branch_name = db.Column(db.String(100), nullable=False)
    location_code = db.Column(db.String(50)) # refers to org_master.code
    is_active = db.Column(db.Boolean, default=True)
    # FK → School (nullable for backward compat with existing data)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)

class UserBranchAccess(db.Model, AuditMixin):
    __tablename__ = "user_branch_access"
    __audit_module__ = "SYSTEM"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)

    user_id = db.Column(db.Integer, db.ForeignKey("users.user_id"), nullable=False)
    branch_id = db.Column(db.Integer, db.ForeignKey("branches.id"), nullable=False)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)

    start_date = db.Column(db.Date, nullable=False)
    end_date = db.Column(db.Date, nullable=True)  # NULL = Permanent
    is_active = db.Column(db.Boolean, default=True)

    __table_args__ = (
        db.UniqueConstraint(
            'user_id', 
            'branch_id', 
            'start_date', 
            name='_user_branch_start_uc'
        ),
    )

    # Relationships
    branch = db.relationship("Branch", foreign_keys=[branch_id])
    school = db.relationship("School", foreign_keys=[school_id])
    user = db.relationship(
        "User",
        foreign_keys=[user_id]
    )

class UserSchoolAccess(db.Model, AuditMixin):
    __tablename__ = "user_school_access"
    __audit_module__ = "SYSTEM"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)

    user_id = db.Column(db.Integer, db.ForeignKey("users.user_id"), nullable=False)
    school_id = db.Column(db.Integer, db.ForeignKey("schools.id"), nullable=False)

    start_date = db.Column(db.Date, nullable=False)
    end_date = db.Column(db.Date, nullable=True)  # NULL = Permanent
    is_active = db.Column(db.Boolean, default=True)

    __table_args__ = (
        db.UniqueConstraint(
            'user_id', 
            'school_id', 
            'start_date', 
            name='_user_school_start_uc'
        ),
    )

    # Relationships
    school = db.relationship("School", foreign_keys=[school_id])
    user = db.relationship(
        "User",
        foreign_keys=[user_id]
    )

class BranchYearSequence(db.Model, AuditMixin):
    __tablename__ = "enrollment_sequences"
    __audit_module__ = "SYSTEM"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    branch_id = db.Column(db.Integer, db.ForeignKey("branches.id"), nullable=False)
    academic_year_id = db.Column(db.Integer, db.ForeignKey("org_master.id"), nullable=False)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    
    admission_prefix = db.Column(db.String(20), nullable=False)
    last_admission_no = db.Column(db.Integer, default=0, nullable=False)
    
    receipt_prefix = db.Column(db.String(20), nullable=False)
    last_receipt_no = db.Column(db.Integer, default=0, nullable=False)
    
    remittance_prefix = db.Column(db.String(20), server_default='REM', nullable=False)
    last_remittance_no = db.Column(db.Integer, server_default='0', nullable=False)

    __table_args__ = (
        db.UniqueConstraint('branch_id', 'academic_year_id', name='uq_branch_year_sequence'),
        db.CheckConstraint('last_admission_no >= 0', name='chk_admission_no_positive'),
        db.CheckConstraint('last_receipt_no >= 0', name='chk_receipt_no_positive'),
        db.CheckConstraint('last_remittance_no >= 0', name='chk_remittance_no_positive'),
    )

# ----------------------------------------------------------
# REMITTANCE MODELS
# ----------------------------------------------------------

class RemittanceMaster(db.Model, AuditMixin):
    __tablename__ = "remittance_master"
    __audit_module__ = "FEES"
    
    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    remittance_no = db.Column(db.String(50), nullable=False, unique=True, index=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id'), nullable=False, index=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    
    business_date = db.Column(db.Date, nullable=False, index=True)
    academic_year = db.Column(db.String(20), nullable=True, index=True)  # tagged academic year (e.g. 2026-2027)
    cash_in_hand = db.Column(db.Numeric(precision=12, scale=2), nullable=False)
    deposit_amount = db.Column(db.Numeric(precision=12, scale=2), nullable=False)
    remaining_cash = db.Column(db.Numeric(precision=12, scale=2), nullable=False)
    
    deposit_type = db.Column(db.String(50), nullable=True)
    bank_name = db.Column(db.String(100), nullable=True)
    account_number = db.Column(db.String(50), nullable=True)
    reference_no = db.Column(db.String(100), nullable=True)
    
    attachment_path = db.Column(db.String(255), nullable=True)
    status = db.Column(db.Enum('Pending', 'Approved', 'Rejected'), server_default='Pending', nullable=False)
    remarks = db.Column(db.Text, nullable=True)
    
    approved_by = db.Column(db.Integer, db.ForeignKey('users.user_id'), nullable=True)
    approved_at = db.Column(db.DateTime, nullable=True)
    is_active = db.Column(db.Boolean, server_default=db.text('1'), nullable=False)

    branch = db.relationship("Branch")
    school = db.relationship("School")
    approver = db.relationship("User", foreign_keys=[approved_by])


class RemittanceDenominations(db.Model, AuditMixin):
    __tablename__ = "remittance_denominations"
    __audit_module__ = "FEES"

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    remittance_id = db.Column(db.BigInteger, db.ForeignKey('remittance_master.id', ondelete='CASCADE'), nullable=False, index=True)
    denomination = db.Column(db.Integer, nullable=False)
    quantity = db.Column(db.Integer, nullable=False)
    amount = db.Column(db.Numeric(precision=12, scale=2), nullable=False)
    
    remittance = db.relationship("RemittanceMaster", backref=db.backref("denominations", cascade="all, delete-orphan", lazy=True))


class RemittanceReceipts(db.Model, AuditMixin):
    __tablename__ = "remittance_receipts"
    __audit_module__ = "FEES"

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    remittance_id = db.Column(db.BigInteger, db.ForeignKey('remittance_master.id', ondelete='CASCADE'), nullable=False, index=True)
    fee_receipt_id = db.Column(db.Integer, db.ForeignKey('fee_payments.payment_id'), nullable=False, index=True)
    receipt_amount = db.Column(db.Numeric(precision=12, scale=2), nullable=False)
    
    remittance = db.relationship("RemittanceMaster", backref=db.backref("receipts", cascade="all, delete-orphan", lazy=True))
    fee_receipt = db.relationship("FeePayment")

    @property
    def fee_payment(self):
        return self.fee_receipt


# Singular names used by the fee ledger services.
RemittanceDenomination = RemittanceDenominations
RemittanceReceipt = RemittanceReceipts



class StaffCodeSequence(db.Model, AuditMixin):
    """
    Generates STAFF CODES scoped per school + branch + department.

    Format: {branch_code}{dept_numeric_code}{seq:04d}
    Example: MSMN510001, MSMN510002, MSTC520001

    Each branch+department gets its own independent counter.
    Locked with FOR UPDATE to prevent race conditions.
    """
    __tablename__ = "staff_code_sequences"
    __audit_module__ = "SYSTEM"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='CASCADE'), nullable=False)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='CASCADE'), nullable=False)
    department_id = db.Column(db.Integer, db.ForeignKey('department_master.id', ondelete='CASCADE'), nullable=False)
    last_sequence = db.Column(db.Integer, default=0, nullable=False)

    __table_args__ = (
        db.UniqueConstraint('school_id', 'branch_id', 'department_id', name='uq_staff_code_seq'),
        db.CheckConstraint('last_sequence >= 0', name='chk_staff_code_seq_positive'),
    )


class EmployeeIdSequence(db.Model, AuditMixin):
    """
    Generates EMPLOYEE IDs scoped per school + department (branch-independent).

    Format: {school_id}{dept_numeric_code}{seq:04d}
    Example: 4510001, 4510002  (same counter regardless of branch within AMS school)

    This makes the biometric ID unique school-wide within a department,
    so a teacher moving branches keeps the same employee ID.
    Locked with FOR UPDATE to prevent race conditions.
    """
    __tablename__ = "employee_id_sequences"
    __audit_module__ = "SYSTEM"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='CASCADE'), nullable=False)
    department_id = db.Column(db.Integer, db.ForeignKey('department_master.id', ondelete='CASCADE'), nullable=False)
    last_sequence = db.Column(db.Integer, default=0, nullable=False)

    __table_args__ = (
        db.UniqueConstraint('school_id', 'department_id', name='uq_employee_id_seq'),
        db.CheckConstraint('last_sequence >= 0', name='chk_employee_id_seq_positive'),
    )



class StudentAcademicRecord(db.Model, AuditMixin):
    __tablename__ = "student_academic_records"
    __audit_module__ = "STUDENT"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    student_id = db.Column(db.Integer, db.ForeignKey("students.student_id"), nullable=False)
    academic_year = db.Column(db.String(20), nullable=False)
    class_name = db.Column("class", db.String(20))
    section = db.Column(db.String(20))
    roll_number = db.Column(db.Integer)
    is_promoted = db.Column(db.Boolean, default=False)
    promoted_date = db.Column(db.DateTime)
    is_locked = db.Column(db.Boolean, default=False)
    locked_at = db.Column(db.DateTime)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    
    student = db.relationship("Student", backref=db.backref("academic_records", lazy=True))

    __table_args__ = (
        db.Index('idx_student_year', 'student_id', 'academic_year'),
        db.UniqueConstraint('student_id', 'academic_year', name='uq_student_academic_year'),
    )



# ----------------------------------------------------------
# ATTENDANCE MODEL
# ----------------------------------------------------------

class Attendance(db.Model, AuditMixin):
    __tablename__ = "attendance"
    __audit_module__ = "ATTENDANCE"
    id = db.Column(db.Integer, primary_key=True)
    student_id = db.Column(db.Integer, db.ForeignKey("students.student_id"), nullable=False)
    date = db.Column(db.Date, nullable=False)
    status = db.Column(db.Enum("Present", "Absent", name="attendance_status"), default="Present")
    remarks = db.Column(db.String(255))
    update_count = db.Column(db.Integer, default=0)
    
    student = db.relationship("Student")
    
    # Branch and Year Segregation
    branch = db.Column(db.String(50))
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    location = db.Column(db.String(50), default="Hyderabad")
    academic_year = db.Column(db.String(20))
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)

    __table_args__ = (db.UniqueConstraint('student_id', 'date', name='_student_date_uc'),)


# ----------------------------------------------------------
# WEEKLY OFF & HOLIDAY CALENDAR
# ----------------------------------------------------------

class WeeklyOffRule(db.Model, AuditMixin):
    __tablename__ = "weekly_off_rule"
    __audit_module__ = "ATTENDANCE"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)

    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='RESTRICT'), nullable=False)
    class_id = db.Column(db.Integer, db.ForeignKey('classes.id', ondelete='RESTRICT'), nullable=True)  # NULL = applies to all classes
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)

    weekday = db.Column(db.Integer, nullable=False)      # 0=Monday … 6=Sunday
    week_number = db.Column(db.Integer, nullable=True)   # NULL=Every, 1-5=specific week of month

    academic_year = db.Column(db.String(20), nullable=False)

    active = db.Column(db.Boolean, default=True)

    __table_args__ = (
        db.UniqueConstraint('branch_id', 'class_id', 'weekday', 'week_number', 'academic_year',
                            name='uq_weekoff_rule'),
        db.CheckConstraint('weekday >= 0 AND weekday <= 6', name='chk_weekoff_weekday'),
        db.CheckConstraint('week_number IS NULL OR (week_number >= 1 AND week_number <= 5)', name='chk_weekoff_week_number'),
    )


class HolidayCalendar(db.Model, AuditMixin):
    __tablename__ = "holiday_calendar"
    __audit_module__ = "ATTENDANCE"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)

    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='RESTRICT'), nullable=False)
    class_id = db.Column(db.Integer, db.ForeignKey('classes.id', ondelete='RESTRICT'), nullable=True)  # NULL = applies to all classes
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)

    title = db.Column(db.String(150), nullable=False)

    start_date = db.Column(db.Date, nullable=False)
    end_date = db.Column(db.Date, nullable=False)

    holiday_for = db.Column(
        db.Enum("StudentOnly", "StaffOnly", "All", name="holiday_scope"),
        nullable=False,
        default="All"
    )

    description = db.Column(db.Text)
    display_order = db.Column(db.Integer)

    academic_year = db.Column(db.String(20), nullable=False)

    active = db.Column(db.Boolean, default=True)

    __table_args__ = (
        db.CheckConstraint('start_date <= end_date', name='chk_holiday_date_range'),
        db.Index('idx_holiday_dates', 'branch_id', 'start_date', 'end_date'),
    )


# ----------------------------------------------------------
#  Subject Master Model
# ----------------------------------------------------------
class SubjectMaster(db.Model, AuditMixin):
    __tablename__ = "subjectmaster"
    __audit_module__ = "ACADEMICS"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    subject_name = db.Column(db.String(100), nullable=False)
    subject_name_urdu = db.Column(db.String(255), nullable=True)  # New field

    # Built-in category or one the school created itself (School.subject_categories)
    subject_type = db.Column(db.String(50), default='Academic')
    academic_year = db.Column(db.String(20)) # New: Scope to year
    is_active = db.Column(db.Boolean, default=True) # New: Active Status

    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)

# ----------------------------------------------------------
#  HIFZ ACADEMIC (only for schools with School.hifz_enabled)
#  Kept in its own tables so it never collides with Academics.
# ----------------------------------------------------------
class HifzProgram(db.Model, AuditMixin):
    """Target level, e.g. "Hifz" = 30 paras in 24 months. One set per school."""
    __tablename__ = "hifz_programs"
    __audit_module__ = "ACADEMICS"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='CASCADE'), nullable=False)
    program_name = db.Column(db.String(100), nullable=False)
    total_months = db.Column(db.Integer, nullable=False)
    total_paras = db.Column(db.Integer, nullable=False)
    is_active = db.Column(db.Boolean, default=True)

    __table_args__ = (
        db.Index('ix_hifz_programs_school', 'school_id', 'is_active'),
    )


class StudentHifzProgress(db.Model, AuditMixin):
    __tablename__ = "student_hifz_progress"
    __audit_module__ = "ACADEMICS"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    student_id = db.Column(db.Integer, db.ForeignKey("students.student_id"), nullable=False)
    academic_year = db.Column(db.String(50), nullable=False)
    test_id = db.Column(db.Integer, db.ForeignKey("testtype.id"), nullable=True)
    completed_months = db.Column(db.Integer, nullable=False)
    completed_paras = db.Column(db.Numeric(5, 2), nullable=False)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)

    student = db.relationship("Student")

    __table_args__ = (
        db.UniqueConstraint('student_id', 'academic_year', 'test_id', 'completed_months', name='uq_student_hifz_progress'),
    )


class HifzReward(db.Model, AuditMixin):
    """Reward rule: prize amounts for finishing a para within a day limit.
    One set per school, shared by all of its branches."""
    __tablename__ = "hifzrewards_master"
    __audit_module__ = "ACADEMICS"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='CASCADE'), nullable=False)
    para_number = db.Column(db.String(100), nullable=False)
    days_limit = db.Column(db.Integer, nullable=False)
    excellent_amount = db.Column(db.Numeric(10, 2), nullable=False)
    very_good_amount = db.Column(db.Numeric(10, 2), nullable=False)
    good_amount = db.Column(db.Numeric(10, 2), nullable=False)

    __table_args__ = (
        db.UniqueConstraint('school_id', 'para_number', 'days_limit', name='uq_hifz_reward_school_para_days'),
    )


class StudentHifzReward(db.Model, AuditMixin):
    __tablename__ = "student_hifz_rewards"
    __audit_module__ = "ACADEMICS"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    student_id = db.Column(db.Integer, db.ForeignKey("students.student_id"), nullable=False)
    reward_rule_id = db.Column(db.Integer, db.ForeignKey("hifzrewards_master.id"), nullable=False)
    academic_year = db.Column(db.String(20), nullable=False)
    para_number = db.Column(db.String(100), nullable=False)
    no_of_days = db.Column(db.Integer, nullable=False)
    performance_type = db.Column(db.Enum('Excellent', 'Very Good', 'Good'), nullable=False)
    days_limit_snapshot = db.Column(db.Integer, nullable=False)
    is_eligible = db.Column(db.Boolean, nullable=False, default=False)
    reward_amount = db.Column(db.Numeric(10, 2), nullable=False, default=0)
    completed_date = db.Column(db.Date, nullable=False)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)

    student = db.relationship("Student")
    reward_rule = db.relationship("HifzReward")

    __table_args__ = (
        db.UniqueConstraint('student_id', 'academic_year', 'para_number', name='uq_student_hifz_reward_year_para'),
        db.Index('ix_student_hifz_rewards_scope', 'school_id', 'academic_year'),
    )


class ClassSubjectAssignment(db.Model, AuditMixin):
    __tablename__ = "classsubjectassignment"
    __audit_module__ = "ACADEMICS"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    class_id = db.Column(db.Integer, nullable=False) # Maps to classid
    subject_id = db.Column(db.Integer, nullable=False) # Maps to subjectid
    academic_year = db.Column(db.String(50), nullable=False) 
    location_name = db.Column(db.String(50), nullable=False)
    branch = db.Column(db.String(50), nullable=True)   # renamed from branch_name for consistency
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)

    __table_args__ = (
        db.UniqueConstraint('class_id', 'subject_id', 'academic_year', 'location_name', 'branch_id', name='uq_classsubject_context'),
    )

class StudentSubjectAssignment(db.Model, AuditMixin):
    __tablename__ = "studentsubjectassignment"
    __audit_module__ = "ACADEMICS"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    student_id = db.Column(db.Integer, db.ForeignKey("students.student_id"), nullable=False)
    subject_id = db.Column(db.Integer, db.ForeignKey("subjectmaster.id"), nullable=False)
    academic_year = db.Column(db.String(50), nullable=False)
    branch = db.Column(db.String(50))              # legacy string (keep for compat)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    status = db.Column(db.Boolean, default=True) # 1=Assigned, 0=Removed

    __table_args__ = (
        db.UniqueConstraint('student_id', 'subject_id', 'academic_year', name='uq_student_subject_assign'),
    )


class TestType(db.Model, AuditMixin):
    __tablename__ = "testtype"
    __audit_module__ = "ACADEMICS"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    test_name = db.Column(db.String(100), nullable=False)
    max_marks = db.Column(db.Integer, nullable=False)

    display_order = db.Column(db.Integer, nullable=False)
    academic_year = db.Column(db.String(20), nullable=False)

    is_active = db.Column(db.Boolean, default=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)



class TestAttendanceMonth(db.Model, AuditMixin):
    __tablename__ = "test_attendance_months"
    __audit_module__ = "ACADEMICS"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    test_id = db.Column(db.Integer, db.ForeignKey("testtype.id"), nullable=False)
    
    # Context
    branch = db.Column(db.String(50), nullable=False)  # legacy string (keep for compat)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    class_id = db.Column(db.Integer, nullable=False)
    academic_year = db.Column(db.String(20), nullable=False)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    
    month = db.Column(db.Integer, nullable=False) # 1-12
    year = db.Column(db.Integer, nullable=False)
    
    # Relationship
    test_type = db.relationship("TestType")

    __table_args__ = (
        db.UniqueConstraint('test_id', 'branch', 'class_id', 'academic_year', 'month', 'year', name='uq_test_context_month'),
    )


class ClassTest(db.Model, AuditMixin):
    __tablename__ = "class_test"
    __audit_module__ = "ACADEMICS"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)

    academic_year = db.Column(db.String(50), nullable=False)
    branch = db.Column(db.String(50), nullable=False)  # legacy string (keep for compat)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    location = db.Column(db.String(50), nullable=False)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    
    class_id = db.Column(db.Integer, nullable=False)
    test_id = db.Column(db.Integer, nullable=False)

    test_order = db.Column(db.Integer, nullable=False)

    status = db.Column(db.Boolean, default=True)

    __table_args__ = (
        db.UniqueConstraint('academic_year', 'branch', 'class_id', 'test_id', name='uniq_class_test'),
        db.UniqueConstraint('academic_year', 'branch', 'class_id', 'test_order', name='uniq_test_order')
    )

class ClassTestSubject(db.Model, AuditMixin):
    __tablename__ = "class_test_subjects"
    __audit_module__ = "ACADEMICS"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    class_test_id = db.Column(db.Integer, db.ForeignKey("class_test.id"), nullable=False)
    subject_id = db.Column(db.Integer, db.ForeignKey("subjectmaster.id"), nullable=False)
    max_marks = db.Column(db.Integer, nullable=False)
    subject_order = db.Column(db.Integer, nullable=False)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)

    __table_args__ = (
        db.UniqueConstraint('class_test_id', 'subject_id', name='uniq_class_test_subject'),
        db.UniqueConstraint('class_test_id', 'subject_order', name='uniq_subject_order_per_test')
    )

class StudentTestAssignment(db.Model, AuditMixin):
    __tablename__ = "student_test_assignments"
    __audit_module__ = "ACADEMICS"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    student_id = db.Column(db.Integer, db.ForeignKey("students.student_id"), nullable=False)
    class_test_id = db.Column(db.Integer, db.ForeignKey("class_test.id"), nullable=False)
    
    academic_year = db.Column(db.String(50), nullable=False)
    branch = db.Column(db.String(50))              # legacy string (keep for compat)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    location = db.Column(db.String(50), default="Hyderabad")
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    
    status = db.Column(db.Boolean, default=True) # True=Assigned, False=Unassigned

    __table_args__ = (
        db.UniqueConstraint('student_id', 'class_test_id', name='uniq_student_test_assign'),
    )


class GradeScale(db.Model, AuditMixin):
    __tablename__ = "grade_scales"
    __audit_module__ = "ACADEMICS"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)

    scale_name = db.Column(db.String(100), nullable=False)
    scale_description = db.Column(db.String(255))

    # Context scope
    location = db.Column(db.String(50), nullable=False)
    branch = db.Column(db.String(50), default="All")  # legacy string (keep for compat)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    academic_year = db.Column(db.String(50), nullable=False)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    class_id = db.Column(db.Integer, db.ForeignKey('classes.id', ondelete='SET NULL'), nullable=True)
    
    total_marks = db.Column(db.Integer, nullable=False, default=100) # Added default for migration safety, though should be explicit

    # NULL subject_id = class default scale; a value = exception for that subject only
    subject_id = db.Column(db.Integer, nullable=True)
    # 'SUBJECT' (normal subject rows) or a group-total scale:
    # 'ACADEMIC_TOTAL' | 'DEENIYATH_TOTAL' | 'NON_SCHOLASTIC_TOTAL'
    scale_for = db.Column(db.String(30), nullable=False, default='SUBJECT', server_default='SUBJECT')
    # Ticked scale grades the Academic Total (rounded percentage looked up in its ranges)
    use_for_academic_total = db.Column(db.Boolean, nullable=False, default=False, server_default=db.text('0'))
    # Database-generated (COALESCE(subject_id, 0)) so the unique rule works with NULLs
    subject_key = db.Column(db.Integer, db.Computed("COALESCE(subject_id, 0)", persisted=True))

    is_active = db.Column(db.Boolean, default=True)

    __table_args__ = (
        db.UniqueConstraint('academic_year', 'branch', 'class_id', 'total_marks', 'scale_for', 'subject_key', name='uq_grade_scale_context'),
    )

class GradeScaleDetails(db.Model, AuditMixin):
    __tablename__ = "grade_scale_details"
    __audit_module__ = "ACADEMICS"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)

    grade_scale_id = db.Column(db.Integer, db.ForeignKey('grade_scales.id', ondelete="CASCADE"), nullable=False)

    grade = db.Column(db.String(5), nullable=False)
    min_marks = db.Column(db.Integer, nullable=False)
    max_marks = db.Column(db.Integer, nullable=False)
    description = db.Column(db.String(255)) # Added per user request

    is_active = db.Column(db.Boolean, default=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    
    grade_scale = db.relationship("GradeScale", backref=db.backref("details", cascade="all, delete-orphan"))


    __table_args__ = (
        db.UniqueConstraint('grade_scale_id', 'min_marks', 'max_marks', name='uq_grade_range'),
    )


class StudentMarks(db.Model, AuditMixin):
    __tablename__ = "student_marks"
    __audit_module__ = "ACADEMICS"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)

    student_id = db.Column(db.Integer, db.ForeignKey("students.student_id"), nullable=False)
    class_test_id = db.Column(db.Integer, db.ForeignKey("class_test.id"), nullable=False)
    subject_id = db.Column(db.Integer, db.ForeignKey("subjectmaster.id"), nullable=False)

    marks_obtained = db.Column(db.Numeric(5, 2), default=None)
    is_absent = db.Column(db.Boolean, nullable=False, default=False)

    # Context snapshot for reporting/history
    academic_year = db.Column(db.String(20), nullable=False)
    branch = db.Column(db.String(100), nullable=False)
    class_id = db.Column(db.Integer, nullable=False)
    section = db.Column(db.String(20))
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)

    # Relationships
    student = db.relationship("Student")
    class_test = db.relationship("ClassTest")
    subject = db.relationship("SubjectMaster")

    __table_args__ = (
        db.UniqueConstraint('student_id', 'class_test_id', 'subject_id', name='uq_student_test_subject'),
        db.Index('idx_student_marks_test', 'class_test_id'),
        db.Index('idx_student_marks_student', 'student_id'),
    )


class DocumentType(db.Model, AuditMixin):
    __tablename__ = "document_types"
    __audit_module__ = "STUDENT"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    code = db.Column(db.String(50), unique=True, nullable=False)
    name = db.Column(db.String(100), nullable=False)
    description = db.Column(db.String(255))
    is_active = db.Column(db.Boolean, default=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)


class StudentDocument(db.Model, AuditMixin):
    __tablename__ = "student_documents"
    __audit_module__ = "STUDENT"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    student_id = db.Column(db.Integer, db.ForeignKey('students.student_id', ondelete='CASCADE'), nullable=False)
    document_type_id = db.Column(db.Integer, db.ForeignKey('document_types.id', ondelete='RESTRICT'), nullable=False)
    document_no = db.Column(db.String(100))
    issued_by = db.Column(db.String(100))
    issue_date = db.Column(db.Date)
    notes = db.Column(db.Text)
    file_name = db.Column(db.String(255))
    file_path = db.Column(db.String(500))
    file_size = db.Column(db.Integer)
    mime_type = db.Column(db.String(100))
    is_verified = db.Column(db.Boolean, default=False)
    verified_by = db.Column(db.Integer)
    verified_at = db.Column(db.DateTime)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    document_type = db.relationship("DocumentType")
    student = db.relationship("Student")

    __table_args__ = (
        db.UniqueConstraint('student_id', 'document_type_id', name='uq_student_doc_type'),
    )

# ----------------------------------------------------------
# PETTY CASH
# ----------------------------------------------------------

class PettyCashLedger(db.Model, AuditMixin):
    __tablename__ = "petty_cash_ledger"
    __audit_module__ = "PETTY_CASH"
    
    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    ledger_name = db.Column(db.String(255), nullable=False)
    ledger_type = db.Column(db.Enum('Direct', 'Indirect'), nullable=False)
    is_active = db.Column(db.Boolean, nullable=False, server_default=db.text('1'))


class PettyCash(db.Model, AuditMixin):
    __tablename__ = "petty_cash"
    __audit_module__ = "PETTY_CASH"
    
    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id'), nullable=False)
    transaction_date = db.Column(db.Date, nullable=False)
    voucher_name = db.Column(db.String(255), nullable=False)
    voucher_type = db.Column(db.Enum('Payment', 'Received'), nullable=False)
    ledger_id = db.Column(db.BigInteger, db.ForeignKey('petty_cash_ledger.id'), nullable=False)
    paid_to = db.Column(db.String(255))
    amount = db.Column(db.Numeric(12, 2), nullable=False)
    payment_mode = db.Column(db.Enum('Cash', 'UPI'), nullable=False)
    academic_year = db.Column(db.String(20), nullable=False)
    description = db.Column(db.Text, nullable=True)
    approval_status = db.Column(db.Enum('Pending', 'Approved', 'Rejected'), server_default='Pending', default='Pending')
    approved_by = db.Column(db.Integer, db.ForeignKey('users.user_id'), nullable=True)
    is_active = db.Column(db.Boolean, nullable=False, server_default=db.text('1'), default=True)

    __table_args__ = (
        db.Index('idx_petty_cash_branch_year', 'branch_id', 'academic_year'),
        db.Index('idx_petty_cash_date', 'transaction_date'),
    )

    # Relationships of branches
    branch = db.relationship("Branch")
    ledger = db.relationship("PettyCashLedger")
    items = db.relationship("PettyCashVoucherItem", backref="petty_cash_voucher", cascade="all, delete-orphan", lazy=True)


class PettyCashVoucherItem(db.Model, AuditMixin):
    __tablename__ = "petty_cash_voucher_items"
    __audit_module__ = "PETTY_CASH"

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    petty_cash_id = db.Column(db.BigInteger, db.ForeignKey('petty_cash.id'), nullable=False)
    item_name = db.Column(db.String(255), nullable=False)
    amount = db.Column(db.Numeric(12, 2), nullable=False)

class PettyCashFundAllocation(db.Model, AuditMixin):
    __tablename__ = "petty_cash_fund_allocation"
    __audit_module__ = "PETTY_CASH" 

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id'), nullable=False)
    allocation_date = db.Column(db.Date, nullable=False)
    amount = db.Column(db.Numeric(12, 2), nullable=False)
    remark = db.Column(db.String(100), nullable=True)
    approval_status = db.Column(db.Enum('Pending', 'Approved', 'Rejected'), server_default='Pending', default='Pending')
    approved_by = db.Column(db.Integer, db.ForeignKey('users.user_id'), nullable=True)
    approved_at = db.Column(db.DateTime, nullable=True)
    academic_year = db.Column(db.String(20), nullable=False)
    is_active = db.Column(db.Boolean, nullable=False, server_default=db.text('1'), default=True)

    branch = db.relationship("Branch")

# ----------------------------------------------------------
# SMS LOG MODEL
# ----------------------------------------------------------

class SmsLog(db.Model, AuditMixin):
    __tablename__ = "sms_logs"
    __audit_module__ = "SMS"
    id         = db.Column(db.Integer, primary_key=True, autoincrement=True)
    sms_type   = db.Column(db.String(50),  nullable=False)   # ATTENDANCE | FEE_RECEIPT | FEE_DUE
    phone      = db.Column(db.String(20),  nullable=False)
    message    = db.Column(db.Text,        nullable=False)
    status     = db.Column(db.String(10),  nullable=False)   # sent | failed | skipped
    reason     = db.Column(db.String(255), nullable=True)
    student_id = db.Column(db.Integer, db.ForeignKey('students.student_id'), nullable=True)
    sent_at    = db.Column(db.DateTime,    nullable=False)
    sent_by    = db.Column(db.Integer, db.ForeignKey('users.user_id'), nullable=True)
    school_id  = db.Column(db.Integer, db.ForeignKey('schools.id',  ondelete='SET NULL'), nullable=True)
    branch_id  = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)

    template_id = db.Column(db.Integer, db.ForeignKey('sms_templates.id', ondelete='SET NULL'), nullable=True)
    event_id    = db.Column(db.Integer, db.ForeignKey('sms_events.id',    ondelete='SET NULL'), nullable=True)

    student = db.relationship('Student', foreign_keys=[student_id])

    __table_args__ = (
        db.Index('idx_sms_log_sent_at',        'sent_at'),
        db.Index('idx_sms_log_type',            'sms_type'),
        db.Index('idx_sms_log_school_branch',   'school_id', 'branch_id'),
    )
class SmsProviderAccount(db.Model, AuditMixin):
    """
    SMS gateway account.
      target_branch_id = NULL  -> the SCHOOL account
      target_branch_id = <id>  -> that BRANCH's own account
    A branch uses an account only if its sms_branch_settings says so (no automatic fallback).
    The token is stored ONLY encrypted and is never returned to the frontend.
    """
    __tablename__ = "sms_provider_accounts"
    __audit_module__ = "SMS"

    id                   = db.Column(db.Integer, primary_key=True, autoincrement=True)
    school_id            = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='CASCADE'), nullable=False)
    target_branch_id     = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='CASCADE'), nullable=True)
    provider             = db.Column(db.String(30),  nullable=False, default='SMSCOUNTRY')
    auth_key             = db.Column(db.String(120), nullable=False)
    auth_token_encrypted = db.Column(db.Text,        nullable=False)
    default_sender_id    = db.Column(db.String(20),  nullable=False)
    route                = db.Column(db.String(20),  nullable=False, default='Trans')
    dlt_entity_id        = db.Column(db.String(50),  nullable=True)    # DLT PE ID
    extra_config         = db.Column(db.JSON,        nullable=True)    # provider-specific, non-secret
    is_active            = db.Column(db.Boolean,     nullable=False, default=True)

    school        = db.relationship('School', foreign_keys=[school_id])
    target_branch = db.relationship('Branch', foreign_keys=[target_branch_id])

    __table_args__ = (
        db.UniqueConstraint('target_branch_id', name='uq_sms_provider_branch'),   # one own account per branch
        db.Index('idx_sms_provider_school', 'school_id'),                         # one school account: enforced in code
    )


class SmsEvent(db.Model, AuditMixin):
    """
    SMS event created on screen.
      event_type     : ABSENT | FEE_DUE | FEE_RECEIPT | GENERAL  (decides recipients + variables)
      target_branch_id = NULL -> common for all branches of the school
      custom_fields  : extra typed fields for GENERAL events, e.g. ["circular_text"]
    Never hard-deleted (is_active = False instead).
    """
    __tablename__ = "sms_events"
    __audit_module__ = "SMS"

    id               = db.Column(db.Integer, primary_key=True, autoincrement=True)
    school_id        = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='CASCADE'), nullable=False)
    target_branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='CASCADE'), nullable=True)
    name             = db.Column(db.String(150), nullable=False)
    event_type       = db.Column(db.String(30),  nullable=False)
    custom_fields    = db.Column(db.JSON,        nullable=True)
    description      = db.Column(db.String(255), nullable=True)
    is_active        = db.Column(db.Boolean,     nullable=False, default=True)

    school        = db.relationship('School', foreign_keys=[school_id])
    target_branch = db.relationship('Branch', foreign_keys=[target_branch_id])

    __table_args__ = (
        db.Index('idx_sms_event_scope', 'school_id', 'target_branch_id', 'is_active'),
        db.Index('idx_sms_event_type', 'event_type'),
    )


class SmsBranchSetting(db.Model, AuditMixin):
    """
    Explicit SMS choices.
      target_branch_id = <id>  -> a branch's settings
            account_source   : SCHOOL | OWN | NONE
            fee_receipt_mode : COMMON | ON | OFF
      target_branch_id = NULL  -> the school's COMMON fee-receipt setting
            fee_receipt_mode : ON | OFF   (used only by branches set to COMMON)
    """
    __tablename__ = "sms_branch_settings"
    __audit_module__ = "SMS"

    id                   = db.Column(db.Integer, primary_key=True, autoincrement=True)
    school_id            = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='CASCADE'), nullable=False)
    target_branch_id     = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='CASCADE'), nullable=True)
    account_source       = db.Column(db.String(10), nullable=False, default='NONE')
    fee_receipt_mode     = db.Column(db.String(10), nullable=False, default='OFF')
    fee_receipt_event_id = db.Column(db.Integer, db.ForeignKey('sms_events.id', ondelete='SET NULL'), nullable=True)

    school            = db.relationship('School', foreign_keys=[school_id])
    target_branch     = db.relationship('Branch', foreign_keys=[target_branch_id])
    fee_receipt_event = db.relationship('SmsEvent', foreign_keys=[fee_receipt_event_id])

    __table_args__ = (
        db.UniqueConstraint('target_branch_id', name='uq_sms_settings_branch'),   # one row per branch
        db.Index('idx_sms_settings_school', 'school_id'),                         # one school row: enforced in code
    )


class SmsTemplate(db.Model, AuditMixin):
    """
    Message text for an SmsEvent.
      target_branch_id = NULL -> common for all branches
      target_branch_id = <id> -> this branch only (wins over common)
    event_code is legacy (kept nullable for old rows).
    """
    __tablename__ = "sms_templates"
    __audit_module__ = "SMS"

    id               = db.Column(db.Integer, primary_key=True, autoincrement=True)
    school_id        = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='CASCADE'), nullable=False)
    event_id         = db.Column(db.Integer, db.ForeignKey('sms_events.id', ondelete='RESTRICT'), nullable=True)
    target_branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='CASCADE'), nullable=True)
    event_code       = db.Column(db.String(50),  nullable=True)     # legacy
    name             = db.Column(db.String(150), nullable=False)
    body             = db.Column(db.Text,        nullable=False)
    dlt_template_id  = db.Column(db.String(50),  nullable=True)
    sender_id        = db.Column(db.String(20),  nullable=True)
    recipient        = db.Column(db.String(20),  nullable=False, default='FATHER')
    is_default       = db.Column(db.Boolean,     nullable=False, default=False)
    is_active        = db.Column(db.Boolean,     nullable=False, default=True)

    school        = db.relationship('School', foreign_keys=[school_id])
    event         = db.relationship('SmsEvent', foreign_keys=[event_id])
    target_branch = db.relationship('Branch', foreign_keys=[target_branch_id])

    __table_args__ = (
        db.Index('idx_sms_tpl_school_event', 'school_id', 'event_code', 'is_active'),
        db.Index('idx_sms_tpl_event_scope', 'event_id', 'target_branch_id', 'is_active'),
    )
# ----------------------------------------------------------
# HR & ATTENDANCE MODELS
# ----------------------------------------------------------

class StaffCategoryMaster(db.Model, AuditMixin):
    """
    HR Classification: Teaching / Non-Teaching / Menial / Administration / Management.
    Deliberately a master table (not enum) so HR can add categories without code changes.
    """
    __tablename__ = "staff_category_master"
    __audit_module__ = "HR"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    category_code = db.Column(db.String(20), nullable=False)   # e.g. TEACH
    category_name = db.Column(db.String(100), nullable=False)               # e.g. Teaching
    description = db.Column(db.Text, nullable=True)
    display_order = db.Column(db.Integer, default=0)
    is_active = db.Column(db.Boolean, nullable=False, default=True)

    __table_args__ = (
        db.UniqueConstraint('school_id', 'category_code', name='uq_school_category_code'),
    )


class StaffStatusMaster(db.Model, AuditMixin):
    """
    Employment status: Active / Probation / Notice Period / Suspended / Resigned / Terminated / Retired.
    Deliberately a master table (not enum) so HR/Payroll can add statuses without code changes.
    """
    __tablename__ = "staff_status_master"
    __audit_module__ = "HR"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    status_code = db.Column(db.String(30), nullable=False)     # e.g. NOTICE_PERIOD
    status_name = db.Column(db.String(100), nullable=False)                 # e.g. Notice Period
    description = db.Column(db.Text, nullable=True)
    display_order = db.Column(db.Integer, default=0)
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    status_type = db.Column(db.Enum('ACTIVE', 'INACTIVE'), default='ACTIVE', nullable=False)

    __table_args__ = (
        db.UniqueConstraint('school_id', 'status_code', name='uq_school_status_code'),
    )


class DepartmentMaster(db.Model, AuditMixin):
    __tablename__ = "department_master"
    __audit_module__ = "HR"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    department_code = db.Column(db.String(50), nullable=False)  # legacy free-form code
    department_name = db.Column(db.String(100), nullable=False)
    description = db.Column(db.Text, nullable=True)
    display_order = db.Column(db.Integer, default=0)
    # Split codes for structured employee code generation
    department_short_code = db.Column(db.String(10), nullable=True)          # e.g. MT (Mathematics)
    department_numeric_code = db.Column(db.String(10), nullable=True)        # e.g. 51
    status = db.Column(db.Enum('ACTIVE', 'INACTIVE'), default='ACTIVE')

    __table_args__ = (
        db.UniqueConstraint('school_id', 'department_code', name='uq_school_dept_code'),
    )

class DesignationMaster(db.Model, AuditMixin):
    __tablename__ = "designation_master"
    __audit_module__ = "HR"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    department_id = db.Column(db.Integer, db.ForeignKey('department_master.id', ondelete='CASCADE'), nullable=False)
    designation_code = db.Column(db.String(50), nullable=False)
    designation_name = db.Column(db.String(100), nullable=False)
    description = db.Column(db.Text, nullable=True)
    display_order = db.Column(db.Integer, default=0)
    status = db.Column(db.Enum('ACTIVE', 'INACTIVE'), default='ACTIVE')

    department = db.relationship('DepartmentMaster', backref=db.backref('designations', lazy=True))

    __table_args__ = (
        db.UniqueConstraint('school_id', 'designation_code', name='uq_school_desig_code'),
    )

class ShiftMaster(db.Model, AuditMixin):
    __tablename__ = "shift_master"
    __audit_module__ = "HR"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    shift_code = db.Column(db.String(50), nullable=False)
    shift_name = db.Column(db.String(100), nullable=False)
    start_time = db.Column(db.Time, nullable=False)
    end_time = db.Column(db.Time, nullable=False)
    grace_in_minutes = db.Column(db.Integer, default=0)
    grace_out_minutes = db.Column(db.Integer, default=0)
    minimum_working_minutes = db.Column(db.Integer, default=0)
    break_minutes = db.Column(db.Integer, default=0)
    is_night_shift = db.Column(db.Boolean, default=False)
    allow_overtime = db.Column(db.Boolean, default=False)
    late_after_grace = db.Column(db.Boolean, default=False)
    status = db.Column(db.Enum('ACTIVE', 'INACTIVE'), default='ACTIVE')

    __table_args__ = (
        db.UniqueConstraint('school_id', 'shift_code', name='uq_school_shift_code'),
    )

class StaffMaster(db.Model, AuditMixin):
    __tablename__ = "staff_master"
    __audit_module__ = "HR"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    # Multi-tenant scope — school_id is denormalized from branch for fast filtering
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='CASCADE'), nullable=False, index=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    department_id = db.Column(db.Integer, db.ForeignKey('department_master.id', ondelete='SET NULL'), nullable=True)
    designation_id = db.Column(db.Integer, db.ForeignKey('designation_master.id', ondelete='SET NULL'), nullable=True)
    default_shift_id = db.Column(db.Integer, db.ForeignKey('shift_master.id', ondelete='SET NULL'), nullable=True)
    reporting_manager_id = db.Column(db.Integer, db.ForeignKey('staff_master.id', ondelete='SET NULL'), nullable=True)
    # HR Classification (what kind of employee) — separate from security role
    staff_category_id = db.Column(db.Integer, db.ForeignKey('staff_category_master.id', ondelete='SET NULL'), nullable=True)
    # Employment status via master table (replaces employment_status enum gradually)
    staff_status_id = db.Column(db.Integer, db.ForeignKey('staff_status_master.id', ondelete='SET NULL'), nullable=True)

    __table_args__ = (
        db.UniqueConstraint('school_id', 'staff_code', name='uq_staff_master_school_staff_code'),
        db.UniqueConstraint('school_id', 'employee_id', name='uq_staff_master_school_employee_id'),
    )

    staff_code = db.Column(db.String(50), nullable=False)
    employee_id = db.Column(db.String(50), nullable=True)
    # Internal running sequence per branch+department — stored so code never needs recomputing
    employee_sequence = db.Column(db.Integer, nullable=True)
    # Numeric suffix of staff_code used as biometric device ID (e.g. MSMN51001 → 51001)
    biometric_id = db.Column(db.String(20), nullable=True, index=True)
    first_name = db.Column(db.String(100), nullable=False)
    middle_name = db.Column(db.String(100), nullable=True)
    last_name = db.Column(db.String(100), nullable=True)
    display_name = db.Column(db.String(200), nullable=True)

    gender = db.Column(db.Enum('MALE', 'FEMALE', 'OTHER'), nullable=False)
    date_of_birth = db.Column(db.Date, nullable=True)
    joining_date = db.Column(db.Date, nullable=False)
    confirmation_date = db.Column(db.Date, nullable=True)
    relieving_date = db.Column(db.Date, nullable=True)

    employment_type = db.Column(db.Enum('PERMANENT', 'CONTRACT', 'TEMPORARY', 'INTERN', 'PART_TIME'), nullable=False)
    # DEPRECATED: kept for backward compat. New code uses staff_status_id FK instead.
    employment_status = db.Column(db.Enum('ACTIVE', 'PROBATION', 'NOTICE_PERIOD', 'RESIGNED', 'TERMINATED', 'RETIRED'), default='ACTIVE')

    email = db.Column(db.String(100), nullable=True)
    mobile = db.Column(db.String(20), nullable=True)
    photo = db.Column(db.String(255), nullable=True)
    address = db.Column(db.Text, nullable=True)
    city = db.Column(db.String(100), nullable=True)
    state = db.Column(db.String(100), nullable=True)
    country = db.Column(db.String(100), nullable=True)
    pincode = db.Column(db.String(20), nullable=True)

    attendance_source = db.Column(db.Enum('BIOMETRIC', 'MOBILE', 'WEB', 'MANUAL'), default='MANUAL')

    weekly_off = db.Column(db.String(50), nullable=True)
    joining_branch = db.Column(db.String(100), nullable=True)
    attendance_required = db.Column(db.Boolean, default=True)
    payroll_enabled = db.Column(db.Boolean, default=True)

    school = db.relationship('School', foreign_keys=[school_id])
    branch = db.relationship('Branch', foreign_keys=[branch_id])
    department = db.relationship('DepartmentMaster', foreign_keys=[department_id])
    designation = db.relationship('DesignationMaster', foreign_keys=[designation_id])
    default_shift = db.relationship('ShiftMaster', foreign_keys=[default_shift_id])
    reporting_manager = db.relationship('StaffMaster', remote_side=[id])
    staff_category = db.relationship('StaffCategoryMaster', foreign_keys=[staff_category_id])
    staff_status = db.relationship('StaffStatusMaster', foreign_keys=[staff_status_id])

class StaffDocumentType(db.Model, AuditMixin):
    __tablename__ = "staff_document_type_master"
    __audit_module__ = "HR"
    
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    code = db.Column(db.String(50), unique=True, nullable=False) # e.g., 'AADHAAR', 'PAN'
    name = db.Column(db.String(100), nullable=False)
    description = db.Column(db.String(255))
    is_required = db.Column(db.Boolean, default=False)
    allowed_extensions = db.Column(db.String(100), default='pdf,jpg,jpeg,png')
    max_file_size = db.Column(db.Integer, default=5242880) # 5MB default
    requires_expiry = db.Column(db.Boolean, default=False)
    requires_document_number = db.Column(db.Boolean, default=False)
    is_active = db.Column(db.Boolean, default=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)

class StaffDocument(db.Model, AuditMixin):
    __tablename__ = "staff_documents"
    __audit_module__ = "HR"
    
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    staff_id = db.Column(db.Integer, db.ForeignKey('staff_master.id', ondelete='CASCADE'), nullable=False)
    document_type_id = db.Column(db.Integer, db.ForeignKey('staff_document_type_master.id', ondelete='RESTRICT'), nullable=False)
    
    document_no = db.Column(db.String(100))
    issue_date = db.Column(db.Date)
    expiry_date = db.Column(db.Date)
    issued_by = db.Column(db.String(100))
    notes = db.Column(db.Text)
    
    file_name = db.Column(db.String(255), nullable=False)
    file_path = db.Column(db.String(500), nullable=False) # OCI Object Key
    file_size = db.Column(db.Integer)
    mime_type = db.Column(db.String(100))
    
    is_verified = db.Column(db.Boolean, default=False)
    verified_by = db.Column(db.Integer, db.ForeignKey('users.user_id'), nullable=True)
    verified_at = db.Column(db.DateTime, nullable=True)
    is_active = db.Column(db.Boolean, default=True)
    
    staff = db.relationship('StaffMaster', backref=db.backref('documents', lazy=True, cascade="all, delete-orphan"))
    document_type = db.relationship('StaffDocumentType')

class StaffAccountDetail(db.Model, AuditMixin):
    __tablename__ = "staff_account_details"
    __audit_module__ = "PAYROLL"
    
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    staff_id = db.Column(db.Integer, db.ForeignKey('staff_master.id', ondelete='CASCADE'), unique=True, nullable=False)
    
    # Bank Details
    account_holder_name = db.Column(db.String(150))
    bank_name = db.Column(db.String(150))
    branch_name = db.Column(db.String(150))
    account_number = db.Column(db.String(50))
    ifsc_code = db.Column(db.String(20))
    account_type = db.Column(db.String(50))
    upi_id = db.Column(db.String(100))
    
    # Statutory Details
    pan_number = db.Column(db.String(20))
    aadhaar_number = db.Column(db.String(20))
    pf_applicable = db.Column(db.Boolean, default=False)
    pf_number = db.Column(db.String(50)) # UAN
    esi_applicable = db.Column(db.Boolean, default=False)
    esi_number = db.Column(db.String(50))
    pt_applicable = db.Column(db.Boolean, default=False)
    tds_applicable = db.Column(db.Boolean, default=False)
    
    staff = db.relationship('StaffMaster', backref=db.backref('account_detail', uselist=False, lazy=True, cascade="all, delete-orphan"))

class StaffSalaryDetail(db.Model, AuditMixin):
    __tablename__ = "staff_salary_details"
    __audit_module__ = "PAYROLL"
    
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    staff_id = db.Column(db.Integer, db.ForeignKey('staff_master.id', ondelete='CASCADE'), unique=True, nullable=False)
    
    salary_type = db.Column(db.String(50)) # Monthly, Daily, Hourly
    basic_salary = db.Column(db.Numeric(10, 2))
    gross_salary = db.Column(db.Numeric(10, 2))
    salary_structure_id = db.Column(db.Integer, nullable=True) # Refers to a future SalaryStructure master
    payment_mode = db.Column(db.String(50)) # Bank Transfer, Cheque, Cash
    effective_from = db.Column(db.Date)
    payroll_status = db.Column(db.String(50), default='ACTIVE')
    
    gratuity_applicable = db.Column(db.Boolean, default=False)
    bonus_applicable = db.Column(db.Boolean, default=False)
    overtime_applicable = db.Column(db.Boolean, default=False)
    notice_period_days = db.Column(db.Integer, default=30)
    payroll_remarks = db.Column(db.Text)
    
    staff = db.relationship('StaffMaster', backref=db.backref('salary_detail', uselist=False, lazy=True, cascade="all, delete-orphan"))

class BiometricDeviceMaster(db.Model, AuditMixin):
    __tablename__ = "biometric_device_master"
    __audit_module__ = "HR"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)
    device_code = db.Column(db.String(50), unique=True, nullable=False)
    device_name = db.Column(db.String(100), nullable=False)
    device_model = db.Column(db.String(100), nullable=True)
    manufacturer = db.Column(db.String(100), nullable=True)
    serial_number = db.Column(db.String(100), nullable=True)
    ip_address = db.Column(db.String(50), nullable=True)
    port = db.Column(db.Integer, nullable=True)
    communication_type = db.Column(db.Enum('TCP', 'HTTP', 'ADMS', 'SDK'), nullable=True)
    communication_password = db.Column(db.String(100), nullable=True)
    sync_mode = db.Column(db.Enum('AUTO', 'MANUAL'), default='AUTO')
    sync_interval_minutes = db.Column(db.Integer, default=5)
    timezone = db.Column(db.String(50), nullable=True)
    
    # Monitoring & Status
    status = db.Column(db.Enum('ACTIVE', 'INACTIVE', 'MAINTENANCE'), default='ACTIVE')
    last_seen = db.Column(db.DateTime, nullable=True)
    last_punch = db.Column(db.DateTime, nullable=True)
    firmware_version = db.Column(db.String(50), nullable=True)
    
    # Sync Status
    sync_status = db.Column(db.Enum('SUCCESS', 'FAILED', 'PENDING'), default='PENDING')
    last_successful_sync = db.Column(db.DateTime, nullable=True)
    pending_punches = db.Column(db.Integer, default=0)
    
    branch = db.relationship('Branch', foreign_keys=[branch_id])


class BiometricPunchLog(db.Model):
    __tablename__ = "biometric_punch_log"
    __table_args__ = (
        db.UniqueConstraint('device_id', 'biometric_id', 'punch_datetime', 'verification_mode', name='uq_biometric_punch'),
    )
    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    device_id = db.Column(db.Integer, db.ForeignKey('biometric_device_master.id', ondelete='SET NULL'), nullable=True)
    staff_id = db.Column(db.Integer, db.ForeignKey('staff_master.id', ondelete='SET NULL'), nullable=True)
    biometric_id = db.Column(db.String(50), nullable=True)
    punch_datetime = db.Column(db.DateTime, nullable=False)
    direction = db.Column(db.Enum('IN', 'OUT', 'UNKNOWN'), default='UNKNOWN')
    verification_mode = db.Column(db.Enum('FINGER', 'FACE', 'CARD', 'PIN', 'PALM'), nullable=True)
    
    # Audit & Troubleshooting Fields
    raw_packet = db.Column(db.Text, nullable=True)
    received_ip = db.Column(db.String(50), nullable=True)
    received_port = db.Column(db.Integer, nullable=True)
    packet_version = db.Column(db.String(50), nullable=True)
    retry_count = db.Column(db.Integer, default=0)
    ack_sent = db.Column(db.Boolean, default=False)
    processing_error = db.Column(db.Text, nullable=True)
    
    processed = db.Column(db.Boolean, default=False)
    created_at = db.Column(db.DateTime, default=db.func.current_timestamp())
    
    device = db.relationship('BiometricDeviceMaster', foreign_keys=[device_id])
    staff = db.relationship('StaffMaster', foreign_keys=[staff_id])

class AttendanceHead(db.Model, AuditMixin):
    __tablename__ = "attendance_head"
    __audit_module__ = "ATTENDANCE"
    __table_args__ = (
        db.UniqueConstraint('staff_id', 'attendance_date', name='uq_attendance_head_staff_date'),
    )
    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    employee_id = db.Column(db.String(50), nullable=True) # Direct map from AttendanceStaging or Paytime
    staff_id = db.Column(db.Integer, db.ForeignKey('staff_master.id', ondelete='CASCADE'), nullable=False)
    shift_id = db.Column(db.Integer, db.ForeignKey('shift_master.id', ondelete='SET NULL'), nullable=True)
    attendance_date = db.Column(db.Date, nullable=False)
    first_in = db.Column(db.DateTime, nullable=True)
    last_out = db.Column(db.DateTime, nullable=True)
    working_minutes = db.Column(db.Integer, default=0)
    late_minutes = db.Column(db.Integer, default=0)
    early_exit_minutes = db.Column(db.Integer, default=0)
    overtime_minutes = db.Column(db.Integer, default=0)
    attendance_status = db.Column(db.Enum('PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE', 'HOLIDAY', 'WEEK_OFF'), default='ABSENT')
    source = db.Column(db.Enum('PAYTIME', 'MANUAL', 'MOBILE_APP', 'IMPORT', 'API'), default='PAYTIME')
    remarks = db.Column(db.Text, nullable=True)
    payroll_locked = db.Column(db.Boolean, default=False)
    attendance_locked = db.Column(db.Boolean, default=False)
    payroll_processed = db.Column(db.Boolean, default=False)
    
    staff = db.relationship('StaffMaster', foreign_keys=[staff_id])
    shift = db.relationship('ShiftMaster', foreign_keys=[shift_id])

class AttendanceDetail(db.Model, AuditMixin):
    __tablename__ = "attendance_detail"
    __audit_module__ = "ATTENDANCE"
    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    attendance_id = db.Column(db.BigInteger, db.ForeignKey('attendance_head.id', ondelete='CASCADE'), nullable=False)
    device_id = db.Column(db.Integer, db.ForeignKey('biometric_device_master.id', ondelete='SET NULL'), nullable=True)
    punch_datetime = db.Column(db.DateTime, nullable=False)
    direction = db.Column(db.Enum('IN', 'OUT'), nullable=False)
    verification_mode = db.Column(db.Enum('FINGER', 'FACE', 'CARD', 'PIN'), nullable=True)
    
    attendance = db.relationship('AttendanceHead', backref=db.backref('details', lazy=True, cascade="all, delete-orphan"))
    device = db.relationship('BiometricDeviceMaster', foreign_keys=[device_id])

class AttendanceStaging(db.Model, AuditMixin):
    __tablename__ = "attendance_staging"
    __audit_module__ = "ATTENDANCE"
    __audit_enabled__ = False

    __table_args__=(
        db.UniqueConstraint(
            "employee_id",
            "attendance_date",
            name = "uq_attendance_stating_employee_date"
        ),
    )
    id = db.Column(db.Integer, primary_key=True)
    employee_id = db.Column(db.String(50), nullable=False)
    attendance_date = db.Column(db.Date, nullable=False)
    first_in = db.Column(db.Time, nullable=True)
    last_out = db.Column(db.Time, nullable=True)
    source = db.Column(db.String(50), nullable=False, default='PAYTIME')
    status = db.Column(db.Enum('PENDING', 'PROCESSED', 'FAILED', 'RETRY'), default='PENDING')
    received_at = db.Column(db.DateTime, default=db.func.current_timestamp())
    processed_at = db.Column(db.DateTime, nullable=True)
    error_message = db.Column(db.Text, nullable=True)

class SyncLog(db.Model, AuditMixin):
    __tablename__ = "sync_log"
    __audit_module__ = "ATTENDANCE"
    __audit_enabled__ = False
    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    sync_id = db.Column(db.String(100), unique=True, nullable=False)
    started_at = db.Column(db.DateTime, default=db.func.current_timestamp())
    completed_at = db.Column(db.DateTime, nullable=True)
    duration = db.Column(db.Integer, nullable=True)
    records_read = db.Column(db.Integer, default=0)
    records_uploaded = db.Column(db.Integer, default=0)
    records_failed = db.Column(db.Integer, default=0)
    errors = db.Column(db.Text, nullable=True)
    agent_version = db.Column(db.String(50), nullable=True)
    status = db.Column(db.Enum('SUCCESS', 'FAILED', 'PARTIAL'), default='SUCCESS')

    # ----------------------------------------------------------
# ONLINE CLASSES MODULE
# ----------------------------------------------------------

class ZoomCredentials(db.Model, AuditMixin):
    """
    Zoom Server-to-Server OAuth app credentials.
    branch_id = NULL  -> shared, school-wide credentials (fallback for every branch)
    branch_id = <id>  -> that specific branch's own Zoom account (takes priority)
    """
    __tablename__ = "zoom_credentials"
    __audit_module__ = "ONLINE_CLASSES"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='CASCADE'), nullable=False)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='CASCADE'), nullable=True)

    account_id = db.Column(db.String(120), nullable=False)
    client_id = db.Column(db.String(120), nullable=False)
    client_secret_encrypted = db.Column(db.Text, nullable=False)
    default_host_email = db.Column(db.String(200), nullable=False)

    is_active = db.Column(db.Boolean, default=True, nullable=False)

    __table_args__ = (
        db.UniqueConstraint('school_id', 'branch_id', name='uq_zoom_credentials_school_branch'),
    )


class GoogleOAuthToken(db.Model, AuditMixin):
    """Per-teacher Google OAuth token — each teacher's Meet links are created under their own Google account."""
    __tablename__ = "google_oauth_tokens"
    __audit_module__ = "ONLINE_CLASSES"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    staff_id = db.Column(db.Integer, db.ForeignKey('staff_master.id', ondelete='CASCADE'), nullable=False, unique=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)

    refresh_token_encrypted = db.Column(db.Text, nullable=False)
    access_token_encrypted = db.Column(db.Text, nullable=True)
    token_expiry = db.Column(db.DateTime, nullable=True)
    scope = db.Column(db.String(300), nullable=True)
    google_email = db.Column(db.String(200), nullable=True)

    staff = db.relationship('StaffMaster', foreign_keys=[staff_id])


class OnlineClass(db.Model, AuditMixin):
    __tablename__ = "online_classes"
    __audit_module__ = "ONLINE_CLASSES"

    PLATFORM_ZOOM = "zoom"
    PLATFORM_GOOGLE_MEET = "google_meet"

    STATUS_SCHEDULED = "SCHEDULED"
    STATUS_CANCELLED = "CANCELLED"
    STATUS_COMPLETED = "COMPLETED"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)

    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True)
    branch_id = db.Column(db.Integer, db.ForeignKey('branches.id', ondelete='SET NULL'), nullable=True)

    title = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, nullable=True)
    subject_id = db.Column(db.Integer, db.ForeignKey('subjectmaster.id', ondelete='SET NULL'), nullable=True)

    class_id = db.Column(db.Integer, db.ForeignKey('classes.id', ondelete='SET NULL'), nullable=True)
    section_id = db.Column(db.Integer, db.ForeignKey('class_sections.id', ondelete='SET NULL'), nullable=True)

    teacher_id = db.Column(db.Integer, db.ForeignKey('staff_master.id', ondelete='RESTRICT'), nullable=False)

    platform = db.Column(db.String(20), nullable=False)  # "zoom" | "google_meet"
    external_meeting_id = db.Column(db.String(120), nullable=True)
    join_url = db.Column(db.String(500), nullable=True)
    start_url = db.Column(db.String(500), nullable=True)
    meeting_password = db.Column(db.String(50), nullable=True)

    timezone = db.Column(db.String(60), default="Asia/Kolkata", nullable=False)
    start_datetime = db.Column(db.DateTime, nullable=False)
    duration_minutes = db.Column(db.Integer, nullable=False, default=45)

    is_recurring = db.Column(db.Boolean, default=False, nullable=False)
    recurrence_days = db.Column(db.String(30), nullable=True)  # e.g. "MO,WE,FR"
    recurrence_end_date = db.Column(db.Date, nullable=True)

    academic_year = db.Column(db.String(20), nullable=True)
    target_section_ids = db.Column(db.String(300), nullable=True)  # comma-separated ClassSection ids

    status = db.Column(db.String(20), default=STATUS_SCHEDULED, nullable=False)
    cancel_reason = db.Column(db.String(255), nullable=True)

    # --- Zoom/Meet webhook sync fields ---
    actual_start_time = db.Column(db.DateTime, nullable=True)
    actual_end_time = db.Column(db.DateTime, nullable=True)
    zoom_uuid = db.Column(db.String(120), nullable=True)
    sync_source = db.Column(db.String(20), nullable=True)  # "webhook" | "auto_expiry" | None

    teacher = db.relationship('StaffMaster', foreign_keys=[teacher_id])
    class_obj = db.relationship('ClassMaster', foreign_keys=[class_id])
    section = db.relationship('ClassSection', foreign_keys=[section_id])
    subject = db.relationship('SubjectMaster', foreign_keys=[subject_id])

    __table_args__ = (
        db.Index('idx_online_class_teacher_time', 'teacher_id', 'start_datetime'),
        db.Index('idx_online_class_branch_year', 'branch_id', 'academic_year'),
        db.Index('idx_online_class_external_meeting', 'external_meeting_id'),
        db.Index('idx_online_class_status', 'status'),
    )

# ----------------------------------------------------------
# PHASE 2 UNIFIED FEE ACCOUNTING & RECONCILIATION MODELS
# ----------------------------------------------------------

class FeeReceiptTransaction(db.Model, AuditMixin):
    __tablename__ = "fee_receipt_transactions"
    __audit_module__ = "FEES"

    id = db.Column(db.BigInteger().with_variant(db.Integer, "sqlite"), primary_key=True, autoincrement=True)
    receipt_no = db.Column(db.String(50), unique=True, nullable=True, index=True)

    student_id = db.Column(db.Integer, db.ForeignKey("students.student_id"), nullable=False, index=True)
    branch_id = db.Column(db.Integer, db.ForeignKey("branches.id"), nullable=False, index=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True, index=True)
    academic_year = db.Column(db.String(20), nullable=False)

    idempotency_key = db.Column(db.String(64), nullable=False)
    request_payload_hash = db.Column(db.String(64), nullable=False)
    lifecycle_status = db.Column(
        db.Enum("PENDING", "POSTED", "CANCELLED", name="fee_receipt_lifecycle_status"),
        nullable=False,
        default="POSTED",
        server_default="POSTED",
    )
    allocation_count = db.Column(db.Integer, nullable=False)

    total_gross_amount = db.Column(db.Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    total_txn_concession = db.Column(db.Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    total_net_payable = db.Column(db.Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    total_amount_paid = db.Column(db.Numeric(10, 2), nullable=False, default=Decimal("0.00"))

    payment_mode = db.Column(db.String(50), nullable=True)
    payment_date = db.Column(db.Date, nullable=True)
    note = db.Column(db.String(100), nullable=True)
    external_transaction_reference = db.Column(db.String(100), nullable=True)
    external_transaction_description = db.Column(db.String(255), nullable=True)

    cheque_no = db.Column(db.String(50), nullable=True)
    bank_name = db.Column(db.String(100), nullable=True)
    cheque_date = db.Column(db.Date, nullable=True)

    collected_by = db.Column(db.Integer, db.ForeignKey("users.user_id"), nullable=True)
    collected_by_name = db.Column(db.String(100), nullable=True)

    cancelled_by = db.Column(db.Integer, db.ForeignKey("users.user_id"), nullable=True)
    cancelled_at = db.Column(db.DateTime, nullable=True)
    cancel_reason = db.Column(db.String(255), nullable=True)

    student = db.relationship("Student")
    branch_obj = db.relationship("Branch")
    payments = db.relationship(
        "FeePayment",
        back_populates="receipt_transaction",
        foreign_keys="FeePayment.receipt_transaction_id",
        lazy=True,
    )
    reversals = db.relationship(
        "FeePaymentReversal",
        back_populates="receipt_transaction",
        foreign_keys="FeePaymentReversal.receipt_transaction_id",
        lazy=True,
    )

    __table_args__ = (
        db.UniqueConstraint("branch_id", "idempotency_key", name="uq_fee_receipt_branch_idempotency"),
        db.CheckConstraint("allocation_count >= 1", name="chk_fee_receipt_allocation_count"),
        db.Index("idx_fee_receipt_student_year", "student_id", "academic_year"),
        db.Index("idx_fee_receipt_branch_status", "branch_id", "lifecycle_status"),
    )


class FeePaymentReversal(db.Model):
    """Append-only immutable reversal ledger (strictly NO AuditMixin / NO updated_* columns)."""
    __tablename__ = "fee_payment_reversals"
    __audit_module__ = "FEES"

    id = db.Column(db.BigInteger().with_variant(db.Integer, "sqlite"), primary_key=True, autoincrement=True)
    original_payment_id = db.Column(
        db.Integer,
        db.ForeignKey("fee_payments.payment_id"),
        nullable=False,
        unique=True,
    )
    receipt_transaction_id = db.Column(
        db.BigInteger,
        db.ForeignKey("fee_receipt_transactions.id"),
        nullable=True,
        index=True,
    )
    student_fee_id = db.Column(db.Integer, db.ForeignKey("studentfees.id"), nullable=True, index=True)
    student_id = db.Column(db.Integer, db.ForeignKey("students.student_id"), nullable=False, index=True)
    receipt_no = db.Column(db.String(50), nullable=False, index=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True, index=True)

    reversed_amount_paid = db.Column(db.Numeric(10, 2), nullable=False)
    reversed_txn_concession = db.Column(db.Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    preserved_pre_concession = db.Column(db.Numeric(10, 2), nullable=False, default=Decimal("0.00"))

    reason = db.Column(db.String(255), nullable=False)
    reversed_by = db.Column(db.Integer, db.ForeignKey("users.user_id"), nullable=True)
    reversed_at = db.Column(db.DateTime, nullable=False, default=get_now)
    created_by = db.Column(db.Integer, db.ForeignKey("users.user_id"), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=get_now)

    original_payment = db.relationship("FeePayment", foreign_keys=[original_payment_id])
    receipt_transaction = db.relationship(
        "FeeReceiptTransaction",
        back_populates="reversals",
        foreign_keys=[receipt_transaction_id],
    )
    student_fee = db.relationship("StudentFee", foreign_keys=[student_fee_id])
    student = db.relationship("Student", foreign_keys=[student_id])

    __table_args__ = (
        db.UniqueConstraint("original_payment_id", name="uq_fee_payment_reversal_original"),
    )

    def __init__(self, **kwargs):
        super().__init__()
        for k, v in kwargs.items():
            if not hasattr(type(self), k):
                raise TypeError(f"{k!r} is an invalid keyword argument for {type(self).__name__}")
            setattr(self, k, v)


class StudentFeeAdjustment(db.Model):
    """Gate 2D maker-checker ledger for resolving legacy StudentFee discrepancies."""
    __tablename__ = "student_fee_adjustments"
    __audit_module__ = "FEES"

    id = db.Column(db.BigInteger().with_variant(db.Integer, "sqlite"), primary_key=True, autoincrement=True)
    student_fee_id = db.Column(db.Integer, db.ForeignKey("studentfees.id"), nullable=False, index=True)
    student_id = db.Column(db.Integer, db.ForeignKey("students.student_id"), nullable=False, index=True)
    branch_id = db.Column(db.Integer, db.ForeignKey("branches.id"), nullable=False, index=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True, index=True)
    academic_year = db.Column(db.String(20), nullable=False)

    adjustment_scope = db.Column(
        db.Enum("PAID_BALANCE", "CONCESSION", "BOTH", name="student_fee_adjustment_scope"),
        nullable=False,
    )
    delta_paid_amount = db.Column(db.Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    delta_concession = db.Column(db.Numeric(10, 2), nullable=False, default=Decimal("0.00"))

    old_paid_amount = db.Column(db.Numeric(10, 2), nullable=True)
    new_paid_amount = db.Column(db.Numeric(10, 2), nullable=True)
    old_concession = db.Column(db.Numeric(10, 2), nullable=True)
    new_concession = db.Column(db.Numeric(10, 2), nullable=True)
    old_due_amount = db.Column(db.Numeric(10, 2), nullable=True)
    new_due_amount = db.Column(db.Numeric(10, 2), nullable=True)

    reason = db.Column(db.String(500), nullable=False)
    evidence_reference = db.Column(db.String(255), nullable=False)

    approval_status = db.Column(
        db.Enum("PROPOSED", "APPROVED", "REJECTED", name="student_fee_adjustment_status"),
        nullable=False,
        default="PROPOSED",
        server_default="PROPOSED",
    )
    proposed_by = db.Column(db.Integer, db.ForeignKey("users.user_id"), nullable=False)
    proposed_at = db.Column(db.DateTime, nullable=False, default=get_now)
    approved_by = db.Column(db.Integer, db.ForeignKey("users.user_id"), nullable=True)
    approved_at = db.Column(db.DateTime, nullable=True)
    rejection_reason = db.Column(db.String(500), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=get_now)

    student_fee = db.relationship("StudentFee", foreign_keys=[student_fee_id])
    student = db.relationship("Student", foreign_keys=[student_id])
    branch_obj = db.relationship("Branch", foreign_keys=[branch_id])

    __table_args__ = (
        db.CheckConstraint(
            "approved_by IS NULL OR approved_by <> proposed_by",
            name="chk_sfa_maker_checker_distinct",
        ),
        db.Index("idx_sfa_sf_status", "student_fee_id", "approval_status"),
    )

    def __init__(self, **kwargs):
        super().__init__()
        for k, v in kwargs.items():
            if not hasattr(type(self), k):
                raise TypeError(f"{k!r} is an invalid keyword argument for {type(self).__name__}")
            setattr(self, k, v)


class ConcessionRequest(db.Model, AuditMixin):
    """Student-level concession request workflow: Accountant requests, Admin/Director approves."""
    __tablename__ = "concession_requests"
    __audit_module__ = "FEES"

    id = db.Column(db.BigInteger().with_variant(db.Integer, "sqlite"), primary_key=True, autoincrement=True)
    student_id = db.Column(db.Integer, db.ForeignKey("students.student_id"), nullable=False, index=True)
    student_fee_id = db.Column(db.Integer, db.ForeignKey("studentfees.id"), nullable=False, index=True)
    branch_id = db.Column(db.Integer, db.ForeignKey("branches.id"), nullable=True, index=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='SET NULL'), nullable=True, index=True)
    branch = db.Column(db.String(50), nullable=False)
    academic_year = db.Column(db.String(20), nullable=False, index=True)

    concession_title = db.Column(db.String(100), nullable=False)
    requested_amount = db.Column(db.Numeric(10, 2), nullable=False)
    approved_amount = db.Column(db.Numeric(10, 2), nullable=True)

    status = db.Column(
        db.Enum("Pending", "Approved", "Rejected", "Cancelled", name="concession_request_status"),
        nullable=False,
        default="Pending",
        server_default="Pending",
    )
    remarks = db.Column(db.String(500), nullable=True)
    rejection_reason = db.Column(db.String(500), nullable=True)

    requested_by = db.Column(db.Integer, db.ForeignKey("users.user_id"), nullable=False)
    requested_by_name = db.Column(db.String(100), nullable=True)
    requested_at = db.Column(db.DateTime, nullable=False, default=get_now)

    approved_by = db.Column(db.Integer, db.ForeignKey("users.user_id"), nullable=True)
    approved_by_name = db.Column(db.String(100), nullable=True)
    approved_at = db.Column(db.DateTime, nullable=True)

    # Cancel (revoke) of an approved concession: the fee goes back to what it was.
    cancelled_by = db.Column(db.Integer, db.ForeignKey("users.user_id"), nullable=True)
    cancelled_by_name = db.Column(db.String(100), nullable=True)
    cancelled_at = db.Column(db.DateTime, nullable=True)
    cancel_reason = db.Column(db.String(500), nullable=True)
    # True for history rows created from concessions that existed before the approval workflow.
    is_legacy = db.Column(db.Boolean, nullable=False, default=False, server_default=db.text("0"))

    student_document_id = db.Column(
        db.Integer,
        db.ForeignKey("student_documents.id"),
        nullable=True,
        index=True,
    )
    document_type_name = db.Column(db.String(100), nullable=True)
    document_file_name = db.Column(db.String(255), nullable=True)

    student = db.relationship("Student", foreign_keys=[student_id])
    student_fee = db.relationship("StudentFee", foreign_keys=[student_fee_id])
    branch_obj = db.relationship("Branch", foreign_keys=[branch_id])
    student_document = db.relationship("StudentDocument", foreign_keys=[student_document_id])

    __table_args__ = (
        db.CheckConstraint("requested_amount > 0", name="chk_cr_requested_positive"),
        db.Index("idx_cr_status_branch_year", "status", "branch_id", "academic_year"),
        db.Index("idx_cr_sf_status", "student_fee_id", "status"),
    )


# ----------------------------------------------------------
# PHASE 2 ORM IMMUTABILITY LISTENERS
# ----------------------------------------------------------

_FROZEN_FEE_PAYMENT_FIELDS = (
    "gross_amount",
    "concession_amount",
    "txn_concession_amount",
    "pre_applied_concession_snapshot",
    "net_payable",
    "prior_paid_amount",
    "amount_paid",
    "due_amount",
    "student_id",
    "student_fee_id",
    "receipt_no",
    "receipt_transaction_id",
    "concession_origin_status",
)

_FROZEN_FEE_RECEIPT_FIELDS = (
    "receipt_no",
    "student_id",
    "branch_id",
    "academic_year",
    "idempotency_key",
    "request_payload_hash",
    "allocation_count",
    "total_gross_amount",
    "total_txn_concession",
    "total_net_payable",
    "total_amount_paid",
)

_FROZEN_ADJUSTMENT_PROPOSAL_FIELDS = (
    "student_fee_id",
    "student_id",
    "branch_id",
    "academic_year",
    "adjustment_scope",
    "delta_paid_amount",
    "delta_concession",
    "reason",
    "evidence_reference",
    "proposed_by",
    "proposed_at",
    "created_at",
)


def _attr_value_changed(state, field_name):
    if field_name not in state.attrs:
        return False
    history = state.attrs[field_name].history
    if not history.has_changes():
        return False
    old_vals = history.deleted
    new_vals = history.added
    if old_vals and new_vals and old_vals[0] == new_vals[0]:
        return False
    return True


def _get_status_transition(state, connection, pk_col, status_col, field_name):
    """Return (old_status, new_status), falling back to DB when history.deleted is empty."""
    history = state.attrs[field_name].history
    old_status = history.deleted[0] if history.deleted else None
    new_status = history.added[0] if history.added else getattr(state.object, field_name)
    if not history.deleted:
        pk_val = getattr(state.object, pk_col.key)
        if pk_val is not None:
            old_status = connection.execute(
                select(status_col).where(pk_col == pk_val)
            ).scalar_one_or_none()
    return old_status, new_status


@event.listens_for(FeePaymentReversal, "before_update")
def _prevent_reversal_update(mapper, connection, target):
    raise ImmutableLedgerError("fee_payment_reversals is append-only and cannot be updated.")


@event.listens_for(FeePaymentReversal, "before_delete")
def _prevent_reversal_delete(mapper, connection, target):
    raise ImmutableLedgerError("fee_payment_reversals is append-only and cannot be deleted.")


@event.listens_for(FeePayment, "before_delete")
def _prevent_fee_payment_delete(mapper, connection, target):
    raise ImmutableLedgerError("fee_payments rows cannot be deleted; use controlled cancellation.")


@event.listens_for(FeePayment, "before_update")
def _enforce_fee_payment_immutability(mapper, connection, target):
    state = inspect(target)
    for field_name in _FROZEN_FEE_PAYMENT_FIELDS:
        if _attr_value_changed(state, field_name):
            raise ImmutableLedgerError(
                f"FeePayment.{field_name} is immutable after creation."
            )
    if _attr_value_changed(state, "status"):
        old_status, new_status = _get_status_transition(
            state, connection, FeePayment.id, FeePayment.status, "status"
        )
        if old_status == "I" and new_status != "I":
            raise ImmutableLedgerError(
                "Cancelled FeePayment (status='I') cannot be re-activated."
            )


@event.listens_for(FeeReceiptTransaction, "before_delete")
def _prevent_fee_receipt_delete(mapper, connection, target):
    raise ImmutableLedgerError("fee_receipt_transactions rows cannot be deleted.")


@event.listens_for(FeeReceiptTransaction, "before_update")
def _enforce_fee_receipt_immutability(mapper, connection, target):
    state = inspect(target)
    for field_name in _FROZEN_FEE_RECEIPT_FIELDS:
        if _attr_value_changed(state, field_name):
            raise ImmutableLedgerError(
                f"FeeReceiptTransaction.{field_name} is immutable after creation."
            )
    if _attr_value_changed(state, "lifecycle_status"):
        old_status, new_status = _get_status_transition(
            state,
            connection,
            FeeReceiptTransaction.id,
            FeeReceiptTransaction.lifecycle_status,
            "lifecycle_status",
        )
        if old_status == "CANCELLED" and new_status != "CANCELLED":
            raise ImmutableLedgerError(
                "Cancelled FeeReceiptTransaction cannot transition back to POSTED or PENDING."
            )
        if old_status == "POSTED" and new_status == "PENDING":
            raise ImmutableLedgerError(
                "Posted FeeReceiptTransaction cannot transition back to PENDING."
            )


@event.listens_for(StudentFeeAdjustment, "before_delete")
def _prevent_adjustment_delete(mapper, connection, target):
    raise ImmutableLedgerError("student_fee_adjustments rows cannot be deleted.")


@event.listens_for(StudentFeeAdjustment, "before_update")
def _enforce_adjustment_immutability(mapper, connection, target):
    state = inspect(target)
    status_hist = state.attrs["approval_status"].history
    prior_status = (
        status_hist.deleted[0]
        if status_hist.has_changes() and status_hist.deleted
        else target.approval_status
    )
    if prior_status in ("APPROVED", "REJECTED"):
        raise ImmutableLedgerError(
            f"Finalized StudentFeeAdjustment ({prior_status}) is permanently immutable."
        )
    for field_name in _FROZEN_ADJUSTMENT_PROPOSAL_FIELDS:
        if _attr_value_changed(state, field_name):
            raise ImmutableLedgerError(
                f"StudentFeeAdjustment.{field_name} is immutable once proposed."
            )


# ----------------------------------------------------------
# GLOBAL AUDIT EVENT LISTENERS
# ----------------------------------------------------------

def _audit_safe(col_name, value):
    """Never copy secrets (encrypted columns) into audit_logs."""
    if col_name.endswith("_encrypted"):
        return "***" if value is not None else None
    return value


VALID_AUDIT_ACTIONS = {
    "CREATE",
    "UPDATE",
    "DELETE",
    "SOFT_DELETE",
    "LOGIN",
    "LOGOUT"
}

@event.listens_for(db.session, "before_flush")
def receive_before_flush(session, flush_context, instances):

    # Only run inside request context
    if not has_request_context():
        return

    user_id = getattr(g, "user_id", None)

    # Nginx-safe IP detection
    ip_address = request.headers.get(
        "X-Forwarded-For",
        request.remote_addr
    )

    # -------------------------
    # HELPER: Get Primary Key
    # -------------------------
    def get_record_id(obj):
        state = inspect(obj)
        pk = state.identity
        return str(pk[0]) if pk else None

    # -------------------------
    # HELPER: Make JSON-safe
    # -------------------------
    def _make_serializable(val):
        if isinstance(val, datetime):
            return val.isoformat()
        if isinstance(val, date):
            return val.isoformat()
        if isinstance(val, time):
            return val.isoformat()
        if isinstance(val, Decimal):
            return float(val)
        return val

    # =========================================================
    # AUTO-FILL created_by / updated_by / school_id / branch_id on NEW objects
    # =========================================================
    for obj in session.new:
        if isinstance(obj, AuditMixin) and not isinstance(obj, AuditLog):
            if user_id is not None:
                if obj.created_by is None:
                    obj.created_by = user_id
                obj.updated_by = user_id
            now = get_now()
            if obj.created_at is None:
                obj.created_at = now
            obj.updated_at = now

            # Auto-fill tenant context if not explicitly set
            if hasattr(obj, 'school_id'):
                school_state = inspect(obj).attrs.school_id.history
                if not school_state.added and getattr(obj, 'school_id', None) is None:
                    s_id = getattr(g, 'school_id', None)
                    if s_id is not None:
                        obj.school_id = s_id

            if hasattr(obj, 'branch_id'):
                branch_state = inspect(obj).attrs.branch_id.history
                if not branch_state.added and getattr(obj, 'branch_id', None) is None:
                    b_id = getattr(g, 'branch_id', None)
                    if b_id is not None:
                        obj.branch_id = b_id

    # =========================================================
    # AUTO-FILL updated_by on DIRTY objects
    # =========================================================
    for obj in session.dirty:
        if isinstance(obj, AuditMixin) and not isinstance(obj, AuditLog):
            if not session.is_modified(obj, include_collections=False):
                continue
            if user_id is not None:
                obj.updated_by = user_id
            obj.updated_at = get_now()

    # =========================================================
    # INSERT
    # =========================================================
    for obj in session.new:

        if not isinstance(obj, AuditMixin) or isinstance(obj, AuditLog):
            continue

        if obj.__tablename__ == "audit_logs" or not getattr(obj, "__audit_enabled__", True):
            continue

        new_data = {}
        for col in obj.__table__.columns:
            try:
                value = getattr(obj, col.name)
                new_data[col.name] = _audit_safe(col.name, _make_serializable(value))
            except Exception:
                new_data[col.name] = None
        
        module = getattr(obj, "__audit_module__", "GENERAL")
        action = "CREATE"
        if action not in VALID_AUDIT_ACTIONS:
            continue

        log = AuditLog(
            table_name=obj.__tablename__,
            record_id=None,  # PK may not exist yet (before flush)
            module=module,
            action=action,
            old_data=None,
            new_data=new_data,
            user_id=user_id,
            ip_address=ip_address,
            timestamp=get_now(),
            school_id=getattr(g, 'school_id', getattr(obj, 'school_id', None)),
            branch_id=getattr(g, 'branch_id', getattr(obj, 'branch_id', None))
        )

        session.add(log)

    # =========================================================
    # UPDATE
    # =========================================================
    for obj in session.dirty:

        if not isinstance(obj, AuditMixin) or isinstance(obj, AuditLog):
            continue

        if obj.__tablename__ == "audit_logs" or not getattr(obj, "__audit_enabled__", True):
            continue

        if not session.is_modified(obj, include_collections=False):
            continue

        state = inspect(obj)

        old_data = {}
        new_data = {}

        for col in obj.__table__.columns:
            attr = state.attrs.get(col.key)
            if not attr:
                continue

            hist = attr.history

            if not hist.has_changes():
                continue

            old_value = hist.deleted[0] if hist.deleted else None
            new_value = hist.added[0] if hist.added else None

            old_data[col.key] = _audit_safe(col.key, _make_serializable(old_value))
            new_data[col.key] = _audit_safe(col.key, _make_serializable(new_value))

        if old_data:
            module = getattr(obj, "__audit_module__", "GENERAL")
            action = "UPDATE"
            if action not in VALID_AUDIT_ACTIONS:
                continue

            log = AuditLog(
                table_name=obj.__tablename__,
                record_id=get_record_id(obj),
                module=module,
                action=action,
                old_data=old_data,
                new_data=new_data,
                user_id=user_id,
                ip_address=ip_address,
                timestamp=get_now(),
                school_id=getattr(g, 'school_id', getattr(obj, 'school_id', None)),
                branch_id=getattr(g, 'branch_id', getattr(obj, 'branch_id', None))
            )

            session.add(log)

    # =========================================================
    # DELETE
    # =========================================================
    for obj in session.deleted:

        if not isinstance(obj, AuditMixin) or isinstance(obj, AuditLog):
            continue

        if obj.__tablename__ == "audit_logs" or not getattr(obj, "__audit_enabled__", True):
            continue

        old_data = {}
        for col in obj.__table__.columns:
            try:
                old_data[col.name] = _audit_safe(col.name, _make_serializable(getattr(obj, col.name)))
            except Exception:
                old_data[col.name] = None
                
        module = getattr(obj, "__audit_module__", "GENERAL")
        action = "DELETE"
        if action not in VALID_AUDIT_ACTIONS:
            continue

        log = AuditLog(
            table_name=obj.__tablename__,
            record_id=get_record_id(obj),
            module=module,
            action=action,
            old_data=old_data,
            new_data=None,
            user_id=user_id,
            ip_address=ip_address,
            timestamp=get_now(),
            school_id=getattr(g, 'school_id', getattr(obj, 'school_id', None)),
            branch_id=getattr(g, 'branch_id', getattr(obj, 'branch_id', None))
        )

        session.add(log)


# ----------------------------------------------------------
# AUTOMATIC MULTI-TENANT QUERY SCOPING
# ----------------------------------------------------------
from sqlalchemy.orm import Query

@event.listens_for(Query, "before_compile", retval=True)
def before_compile_scoping(query):
    # Only run inside request context
    if not has_request_context():
        return query

    # If g is not populated or user_id is missing, do nothing
    if not g or not getattr(g, 'user_id', None):
        return query
        
    # Prevent infinite recursion/re-entry
    if getattr(g, '_in_scoping', False):
        return query
        
    g._in_scoping = True
    try:
        from models import User
        user = User.query.get(g.user_id)
        if not user:
            return query
            
        from helpers import get_effective_role_name, get_user_allowed_schools, get_user_allowed_branches
        role = get_effective_role_name(user)
        if role == 'SuperAdmin':
            return query
            
        # Capture numeric values of limit and offset before stripping
        limit_val = None
        offset_val = None
        
        limit_clause = getattr(query, '_limit_clause', None)
        offset_clause = getattr(query, '_offset_clause', None)
        
        if limit_clause is not None:
            if hasattr(limit_clause, 'value'):
                limit_val = limit_clause.value
            else:
                try:
                    limit_val = int(limit_clause)
                except (ValueError, TypeError):
                    pass
                    
        if offset_clause is not None:
            if hasattr(offset_clause, 'value'):
                offset_val = offset_clause.value
            else:
                try:
                    offset_val = int(offset_clause)
                except (ValueError, TypeError):
                    pass

        has_pagination = (limit_val is not None or offset_val is not None)
        
        # Create non-paginated clone for scoping
        clone_query = query.limit(None).offset(None)

        # Inspect query's entities to see if we should apply scoping
        for desc in clone_query.column_descriptions:
            model = desc.get('type')
            if not model or not isinstance(model, type) or not hasattr(model, '__name__'):
                continue
                
            # Skip core models to keep system functioning smoothly without cycles
            if model.__name__ in ('User', 'School', 'Branch', 'OrgMaster', 'Role', 'Permission', 'RolePermission', 'UserBranchAccess', 'UserSchoolAccess', 'AuditLog', 'ClassMaster'):
                continue
                
            # Apply school_id scoping if model has school_id column
            if hasattr(model, 'school_id'):
                s_id = getattr(g, 'school_id', None)
                if s_id is not None:
                    clone_query = clone_query.filter((model.school_id == s_id) | (model.school_id.is_(None)))
                else:
                    allowed_schools = get_user_allowed_schools(user)
                    if not allowed_schools['is_unlimited'] and allowed_schools['ids']:
                        clone_query = clone_query.filter((model.school_id.in_(allowed_schools['ids'])) | (model.school_id.is_(None)))
                        
            # Apply branch_id scoping if model has branch_id column
            if hasattr(model, 'branch_id'):
                b_id = getattr(g, 'branch_id', None)
                if b_id is not None:
                    clone_query = clone_query.filter((model.branch_id == b_id) | (model.branch_id.is_(None)))
                else:
                    allowed_branches = get_user_allowed_branches(user)
                    if not allowed_branches['is_unlimited'] and allowed_branches['ids']:
                        clone_query = clone_query.filter((model.branch_id.in_(allowed_branches['ids'])) | (model.branch_id.is_(None)))
        # Restore original limit and offset if they were present
        if has_pagination:
            if limit_val is not None:
                clone_query = clone_query.limit(limit_val)
            if offset_val is not None:
                clone_query = clone_query.offset(offset_val)
        query = clone_query
    finally:
        g._in_scoping = False
       
    return query

class LegacyImportRun(db.Model):
    """One finished import of an older system's backup into one school."""
    __tablename__ = "legacy_import_runs"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    school_id = db.Column(db.Integer, db.ForeignKey('schools.id', ondelete='CASCADE'), nullable=False)
    source = db.Column(db.String(50), nullable=False)
    file_name = db.Column(db.String(255))
    file_sha256 = db.Column(db.String(64))
    skipped_branches = db.Column(db.String(500))
    summary = db.Column(db.Text)
    imported_by = db.Column(db.Integer)
    started_at = db.Column(db.DateTime)
    finished_at = db.Column(db.DateTime)
    __table_args__ = (
        db.UniqueConstraint('school_id', 'source', name='uq_legacy_import_run_school_source'),
    )


class LegacyImportMap(db.Model):
    """Old id -> new id of an imported row (masters and transactions)."""
    __tablename__ = "legacy_import_map"
    id = db.Column(db.BigInteger().with_variant(db.Integer, "sqlite"), primary_key=True, autoincrement=True)
    run_id = db.Column(db.Integer, db.ForeignKey('legacy_import_runs.id', ondelete='CASCADE'), nullable=False)
    table_name = db.Column(db.String(64), nullable=False)
    old_id = db.Column(db.BigInteger, nullable=False)
    new_id = db.Column(db.BigInteger, nullable=False)
    __table_args__ = (
        db.UniqueConstraint('run_id', 'table_name', 'old_id', name='uq_legacy_import_map_old'),
        db.Index('ix_legacy_import_map_new', 'table_name', 'new_id'),
    )
