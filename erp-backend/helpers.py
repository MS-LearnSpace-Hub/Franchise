# pyrefly: ignore [missing-import]
from flask import request, jsonify, current_app, abort
# pyrefly: ignore [missing-import]
import jwt
from functools import wraps
import traceback
from extensions import db, get_now, get_today
from datetime import datetime, date
import os
import hmac
import hashlib
from models import Branch, OrgMaster, Student, FeeInstallment, StudentFee, User, FeeType
# pyrefly: ignore [missing-import]
from werkzeug.security import generate_password_hash, check_password_hash
import smtplib
from email.message import EmailMessage
# pyrefly: ignore [missing-import]
from flask import current_app
import logging

logger = logging.getLogger(__name__)

MONTHS = [
    "May", "June", "July", "August", "September", "October",
    "November", "December", "January", "February", "March", "April"
]


def is_password_hash(stored_password):
    """Return True if the value appears to be a werkzeug-generated hash."""
    if not stored_password:
        return False
    return stored_password.startswith(("pbkdf2:", "scrypt:"))


def verify_user_password(raw_password, stored_password):
    """Verify both modern hashed passwords and legacy plaintext during migration phase."""
    if is_password_hash(stored_password):
        return check_password_hash(stored_password, raw_password or "")
    return hmac.compare_digest(stored_password or "", raw_password or "")


def hash_user_password(raw_password):
    """Create a secure password hash for storage."""
    return generate_password_hash(raw_password or "")


def _mask_email(email: str) -> str:
    """
    Return a privacy-preserving representation of an email address for logging.

    Examples:
        "user@example.com" -> "u***@example.com"
        "a@b.com" -> "a***@b.com"
        "invalid" -> "***"
    """
    if not email:
        return "***"
    try:
        local, domain = email.split("@", 1)
    except ValueError:
        # Not a valid email format, avoid logging raw value
        return "***"

    if not local:
        return f"***@{domain}"

    masked_local = f"{local}***" if len(local) == 1 else f"{local[0]}***"

    return f"{masked_local}@{domain}"


def send_otp_email(to_email, otp):
    """Send an OTP email to the user using SMTP settings from .env"""
    # Load dynamically in case .env was recently modified
    from dotenv import load_dotenv
    load_dotenv(override=True)
    
    masked = _mask_email(to_email)
    
    smtp_server = os.environ.get("MAIL_HOST", "smtp.office365.com").strip()
    smtp_port_raw = os.environ.get("MAIL_PORT")
    try:
        smtp_port = int(smtp_port_raw) if smtp_port_raw else 587
    except (ValueError, TypeError):
        current_app.logger.warning(f"Invalid MAIL_PORT value '{smtp_port_raw}', falling back to 587")
        smtp_port = 587
    smtp_username = os.environ.get("MAIL_USER", "").strip()
    smtp_password = os.environ.get("MAIL_PASS", "").strip()
    mail_from = os.environ.get("MAIL_FROM", smtp_username).strip()
    
    if current_app.debug:
        current_app.logger.debug(f"[EMAIL DEBUG] Server={smtp_server}, Port={smtp_port}, To={masked}")
    
    if not smtp_username or not smtp_password:
        current_app.logger.warning("SMTP credentials missing in .env. Falling back to console logging.")
        if current_app.debug:
            current_app.logger.debug("EMAIL MOCK - OTP email would be sent (credentials not configured)")
        return True

    msg = EmailMessage()
    msg['Subject'] = 'Password Reset OTP'
    msg['From'] = mail_from
    msg['To'] = to_email
    msg.set_content(f"""Hello,

Your OTP for password reset is:

{otp}

This OTP will expire in 10 minutes.

If you did not request this, please ignore this email.
""")

    try:
        if current_app.debug:
            current_app.logger.debug("[EMAIL DEBUG] Connecting to %s:%s", smtp_server, smtp_port)
        with smtplib.SMTP(smtp_server, smtp_port, timeout=15) as server:
            server.ehlo()
            server.starttls()
            server.ehlo()
            server.login(smtp_username, smtp_password)
            server.send_message(msg)
        current_app.logger.info(f"Email sent successfully to {masked}")
        return True
    except Exception as e:
        current_app.logger.error(f"Failed to send email to {masked}: {str(e)}")
        return False


def get_default_location():
    """Fetch the first active location from DB as default"""
    try:
        loc = OrgMaster.query.filter_by(master_type='LOCATION', is_active=True).first()
        return loc.display_name if loc else "Hyderabad" # Fallback only if DB empty
    except Exception:
        return "Hyderabad"


# pyrefly: ignore [missing-import]
from flask import g
from contextlib import contextmanager

@contextmanager
def skip_scoping():
    """
    Context manager to temporarily disable automatic query scoping.
    Useful for cross-branch operations where the user has already
    been explicitly validated for access to target branches, but
    the standard scoping would block queries to those targets.
    """
    was_scoping = getattr(g, '_in_scoping', False)
    g._in_scoping = True
    try:
        yield
    finally:
        g._in_scoping = was_scoping
        
def token_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        token = None
        if 'Authorization' in request.headers:
            auth_header = request.headers['Authorization']
            if auth_header and auth_header.startswith("Bearer "):
                token = auth_header.split(" ")[1]
        
        if not token and request.args.get('token'):
            token = request.args.get('token')
        
        if not token:
            return jsonify({'error': 'Token is missing!'}), 401
        try:
            data = jwt.decode(token, current_app.config['SECRET_KEY'], algorithms=["HS256"])
            current_user = User.query.filter_by(user_id=data['user_id']).first()
            if not current_user:
                 return jsonify({'error': 'User invalid!'}), 401
            if getattr(current_user, 'is_active', True) is False:  
                 return jsonify({'error': 'Account is deactivated'}), 401
                 
            # Store user_id and tenant context in global context
            g.user_id = current_user.user_id
            
            # Support header overrides for active switching, fallback to token data or user default
            header_school_id = request.headers.get('X-School-ID')
            header_branch_id = request.headers.get('X-Branch-ID')
            
            if header_school_id is not None and header_school_id != "":
                if header_school_id.lower() == 'all':
                    g.school_id = None
                else:
                    try:
                        g.school_id = int(header_school_id)
                    except (ValueError, TypeError):
                        abort(400, description="Invalid X-School-ID header. Must be an integer or 'all'.")
            else:
                g.school_id = data.get('school_id') or getattr(current_user, 'default_school_id', None)
                
            if header_branch_id is not None and header_branch_id != "":
                if header_branch_id.lower() == 'all':
                    g.branch_id = None
                else:
                    try:
                        g.branch_id = int(header_branch_id)
                    except (ValueError, TypeError):
                        abort(400, description="Invalid X-Branch-ID header. Must be an integer or 'all'.")
            else:
                g.branch_id = data.get('branch_id') or getattr(current_user, 'default_branch_id', None)
        except jwt.ExpiredSignatureError:
            return jsonify({'error': 'Token has expired!'}), 401
        except Exception as e:
            current_app.logger.exception('Token validation failed')
            return jsonify({'error': 'Token is invalid!'}), 401
            
        return f(current_user, *args, **kwargs)
    
    return decorated


def scope_query(query, model):
    """
    Applies multi-tenant filtering on the query based on the model's attributes
    and the current user context (g.school_id, g.branch_id).
    """
    if not g or not getattr(g, 'user_id', None):
        return query
        
    # Lazy import to avoid circular dependency
    from models import User
    user = User.query.get(g.user_id)
    if not user:
        return query
        
    role = get_effective_role_name(user)
    if role == 'SuperAdmin':
        # SuperAdmin has global platform access, no query scoping required
        return query
        
    # Apply school_id scoping if model has school_id column
    if hasattr(model, 'school_id'):
        s_id = getattr(g, 'school_id', None)
        if s_id is not None:
            query = query.filter((model.school_id == s_id) | (model.school_id.is_(None)))
        else:
            allowed_schools = get_user_allowed_schools(user)
            if not allowed_schools['is_unlimited'] and allowed_schools['ids']:
                query = query.filter((model.school_id.in_(allowed_schools['ids'])) | (model.school_id.is_(None)))
                
    # Apply branch_id scoping if model has branch_id column
    if hasattr(model, 'branch_id'):
        b_id = getattr(g, 'branch_id', None)
        if b_id is not None:
            query = query.filter((model.branch_id == b_id) | (model.branch_id.is_(None)))
        else:
            allowed_branches = get_user_allowed_branches(user)
            if not allowed_branches['is_unlimited'] and allowed_branches['ids']:
                query = query.filter((model.branch_id.in_(allowed_branches['ids'])) | (model.branch_id.is_(None)))
                
    return query


def is_admin_level(user):
    """Returns True for Admin and SuperAdmin — both have cross-branch data access."""
    return get_effective_role_name(user) in ('Admin', 'SuperAdmin')

def get_effective_role_name(user):
    role_obj = getattr(user, "role_obj", None)
    if role_obj and getattr(role_obj, "is_active", True):
        return role_obj.name
    return getattr(user, "role", None)


def get_user_allowed_schools(user):
    """
    Returns a dictionary with:
      - 'names': set of school names the user can access
      - 'ids': set of school IDs the user can access
      - 'is_unlimited': True if SuperAdmin (no restriction)
    """
    from models import School, UserSchoolAccess
    from datetime import date
    
    role = get_effective_role_name(user)
    if role == 'SuperAdmin':
        return {
            'names': None,
            'ids': None,
            'is_unlimited': True
        }
        
    # Check if there are explicit UserSchoolAccess assignments first
    today = date.today()
    access_records = UserSchoolAccess.query.join(School).filter(
        UserSchoolAccess.user_id == user.user_id,
        UserSchoolAccess.is_active == True,
        UserSchoolAccess.start_date <= today,
        (UserSchoolAccess.end_date.is_(None)) | (UserSchoolAccess.end_date >= today),
        School.is_active == True
    ).all()
    
    if access_records:
        names = {r.school.school_name for r in access_records if r.school}
        ids = {r.school_id for r in access_records}
        return {
            'names': names,
            'ids': ids,
            'is_unlimited': False
        }
        
    # Fallback to user.default_school_id or user.school_id
    names = set()
    ids = set()
    s_id = getattr(user, 'default_school_id', getattr(user, 'school_id', None))
    if s_id:
        school_obj = School.query.get(s_id)
        if school_obj and school_obj.is_active:
            ids.add(s_id)
            names.add(school_obj.school_name)
            
    return {
        'names': names,
        'ids': ids,
        'is_unlimited': False
    }


def get_user_allowed_branches(user):
    """
    Returns a dictionary with:
      - 'names': set of branch names the user can access
      - 'ids': set of branch IDs the user can access
      - 'is_unlimited': True if SuperAdmin (no restriction)
    """
    from models import Branch, UserBranchAccess
    from datetime import date
    
    role = get_effective_role_name(user)
    if role == 'SuperAdmin':
        return {
            'names': None,
            'ids': None,
            'is_unlimited': True
        }
        
    # 1. Explicit UserBranchAccess assignments
    today = date.today()
    access_records = UserBranchAccess.query.join(Branch).filter(
        UserBranchAccess.user_id == user.user_id,
        UserBranchAccess.is_active == True,
        UserBranchAccess.start_date <= today,
        (UserBranchAccess.end_date.is_(None)) | (UserBranchAccess.end_date >= today),
        Branch.is_active == True
    ).all()
    
    if access_records:
        names = {r.branch.branch_name for r in access_records if r.branch}
        ids = {r.branch_id for r in access_records}
        return {
            'names': names,
            'ids': ids,
            'is_unlimited': False
        }
        
    # 2. Check if user has explicit UserSchoolAccess. If so, they can access all branches of those schools!
    from models import UserSchoolAccess, School
    school_access_records = UserSchoolAccess.query.join(School).filter(
        UserSchoolAccess.user_id == user.user_id,
        UserSchoolAccess.is_active == True,
        UserSchoolAccess.start_date <= today,
        (UserSchoolAccess.end_date.is_(None)) | (UserSchoolAccess.end_date >= today),
        School.is_active == True
    ).all()

    if school_access_records:
        explicit_school_ids = {r.school_id for r in school_access_records}
        branches = Branch.query.filter(Branch.school_id.in_(explicit_school_ids), Branch.is_active == True).all()
        if branches:
            return {
                'names': {b.branch_name for b in branches},
                'ids': {b.id for b in branches},
                'is_unlimited': False
            }
            
    # 3. Fallback: if role == 'Admin' and user has a school_id / default_school_id, give access to all branches of that school
    s_id = getattr(user, 'default_school_id', getattr(user, 'school_id', None))
    if role == 'Admin' and s_id:
        branches = Branch.query.filter_by(school_id=s_id, is_active=True).all()
        return {
            'names': {b.branch_name for b in branches},
            'ids': {b.id for b in branches},
            'is_unlimited': False
        }
        
    # 4. Final fallback to user's single default branch / branch_id fields
    names = set()
    ids = set()
    b_id = getattr(user, 'default_branch_id', getattr(user, 'branch_id', None))
    if b_id:
        b_by_id = Branch.query.filter_by(id=b_id, is_active=True).first()
        if b_by_id:
            ids.add(b_id)
            names.add(b_by_id.branch_name)
    elif user.branch and user.branch != 'All':
        b_by_name = Branch.query.filter_by(branch_name=user.branch, is_active=True).first()
        if b_by_name:
            names.add(user.branch)
            ids.add(b_by_name.id)
        
    return {
        'names': names,
        'ids': ids,
        'is_unlimited': False
    }


def get_user_permissions(user):
    """Return a compact permission map keyed by permission code."""
    from models import Permission, RolePermission
    from permission_catalog import ACTION_KEYS, LEGACY_PERMISSION_ALIASES

    def with_aliases(permission_map):
        for legacy_code, current_code in LEGACY_PERMISSION_ALIASES.items():
            if current_code in permission_map and legacy_code not in permission_map:
                permission_map[legacy_code] = permission_map[current_code]
        return permission_map

    role_name = get_effective_role_name(user)
    permissions = Permission.query.filter_by(is_active=True).all()

    if role_name == "SuperAdmin":
        return with_aliases({
            p.code: {
                "dashboard": p.dashboard,
                "module": p.module,
                "component": p.component,
                **{f"can_{action}": True for action in ACTION_KEYS},
            }
            for p in permissions
        })

    # Backward compatibility for legacy users that have not been moved to role_id yet.
    if not getattr(user, "role_id", None):
        is_admin_or_super = role_name in ("Admin", "SuperAdmin")
        return with_aliases({
            p.code: {
                "dashboard": p.dashboard,
                "module": p.module,
                "component": p.component,
                "can_read": is_admin_or_super or not (p.code.startswith("fees.") or p.code.startswith("system.") or p.code.startswith("setup.")),
                "can_write": is_admin_or_super,
                "can_append": is_admin_or_super,
                "can_delete": is_admin_or_super,
            }
            for p in permissions
        })

    if not getattr(user, "role_obj", None) or not user.role_obj.is_active:
        return {}

    rows = (
        RolePermission.query
        .join(Permission)
        .filter(
            RolePermission.role_id == user.role_id,
            Permission.is_active == True,
        )
        .all()
    )
    return with_aliases({
        row.permission.code: {
            "dashboard": row.permission.dashboard,
            "module": row.permission.module,
            "component": row.permission.component,
            "can_read": bool(row.can_read),
            "can_write": bool(row.can_write),
            "can_append": bool(row.can_append),
            "can_delete": bool(row.can_delete),
        }
        for row in rows
    })


def has_permission(user, permission_code, action="read"):
    if get_effective_role_name(user) == "SuperAdmin":
        return True
    permission = get_user_permissions(user).get(permission_code)
    if not permission:
        return False
    return bool(permission.get(f"can_{action}", False))


def permission_required(permission_codes, action="read"):
    def decorator(func):
        @wraps(func)
        def wrapper(current_user, *args, **kwargs):
            codes = permission_codes if isinstance(permission_codes, list) else [permission_codes]
            has_perm = any(has_permission(current_user, code, action) for code in codes)
            if not has_perm:
                return jsonify({"error": "Forbidden: missing permission"}), 403
            return func(current_user, *args, **kwargs)
        return wrapper
    return decorator

def validate_cross_branch_access(user, source_branch_id=None, target_branch_ids=None,
                                   source_school_id=None, target_school_ids=None):
    """
    Centralized access validation for cross-branch/cross-school operations.
    Works identically for SuperAdmin and multi-branch users — the permission
    scope is determined by UserBranchAccess / UserSchoolAccess, NOT by role name.

    Returns: (is_valid: bool, error_message: str | None)
    """
    allowed_branches = get_user_allowed_branches(user)
    allowed_schools = get_user_allowed_schools(user)

    # Unlimited users (SuperAdmin or users with full access) pass automatically
    if allowed_branches['is_unlimited']:
        return True, None

    # Validate source branch access
    if source_branch_id:
        source_br = Branch.query.get(source_branch_id)
        if not source_br:
            return False, f"Source branch ID {source_branch_id} not found"
        if source_br.id not in (allowed_branches['ids'] or set()):
            return False, f"Unauthorized: no access to source branch '{source_br.branch_name}'"

    # Validate target branch access
    if target_branch_ids:
        for t_id in target_branch_ids:
            t_br = Branch.query.get(t_id)
            if not t_br:
                return False, f"Target branch ID {t_id} not found"
            if t_br.id not in (allowed_branches['ids'] or set()):
                return False, f"Unauthorized: no access to target branch '{t_br.branch_name}'"

    # Validate school access (if provided)
    if not allowed_schools['is_unlimited']:
        if source_school_id and source_school_id not in (allowed_schools['ids'] or set()):
            return False, "Unauthorized: no access to source school"
        if target_school_ids:
            for s_id in target_school_ids:
                if s_id not in (allowed_schools['ids'] or set()):
                    return False, f"Unauthorized: no access to target school ID {s_id}"

    return True, None


def resolve_user_scope(user):
    """
    Resolve school_id and branch_id for the current user context.
    Replaces all ``if current_user.role != 'SuperAdmin'`` scope resolution blocks.
    Uses header overrides (X-School-ID, X-Branch-ID, X-Branch) with fallbacks
    to user defaults, then validates against allowed scope.

    Returns dict:
        school_id, branch_id          – effective single IDs for this request
        allowed_school_ids, allowed_branch_ids – full sets the user may access
        is_unlimited                   – True when no scoping needed
    """
    allowed_schools = get_user_allowed_schools(user)
    allowed_branches = get_user_allowed_branches(user)

    # Read from request headers
    header_school_id = None
    header_branch_id = None
    header_branch_name = None

    raw_school = request.headers.get('X-School-ID')
    if raw_school and raw_school.isdigit():
        header_school_id = int(raw_school)

    raw_branch = request.headers.get('X-Branch-ID')
    if raw_branch and raw_branch.isdigit():
        header_branch_id = int(raw_branch)

    header_branch_name = request.headers.get('X-Branch')

    # Resolve branch_id from branch name if numeric ID not available
    if header_branch_name and not header_branch_id and header_branch_name != 'All':
        br = Branch.query.filter_by(branch_name=header_branch_name, is_active=True).first()
        if br:
            header_branch_id = br.id

    # Determine effective scope
    school_id = (header_school_id
                 or getattr(user, 'default_school_id', None)
                 or getattr(user, 'school_id', None))
    branch_id = (header_branch_id
                 or getattr(user, 'default_branch_id', None)
                 or getattr(user, 'branch_id', None))

    # Security: ensure resolved IDs are within allowed scope
    if not allowed_schools['is_unlimited'] and school_id:
        if school_id not in (allowed_schools['ids'] or set()):
            school_id = next(iter(allowed_schools['ids'])) if allowed_schools['ids'] else None

    if not allowed_branches['is_unlimited'] and branch_id:
        if branch_id not in (allowed_branches['ids'] or set()):
            branch_id = next(iter(allowed_branches['ids'])) if allowed_branches['ids'] else None

    return {
        'school_id': school_id,
        'branch_id': branch_id,
        'allowed_school_ids': allowed_schools['ids'],
        'allowed_branch_ids': allowed_branches['ids'],
        'is_unlimited': allowed_branches['is_unlimited'],
    }


def can_manage_global(user):
    """
    Returns True if the user may create/modify global ('All'-branch) resources.
    Uses the franchise-management permission so the capability can be assigned
    to any role via RolePermission rather than being hardcoded to SuperAdmin.
    """
    return has_permission(user, "system.franchise.franchise-management", "write")


def cross_branch_required(f):
    """
    Decorator for copy / cross-branch endpoints.
    Reads ``source_branch_id`` and ``target_branch_ids`` from the JSON body,
    validates access via ``validate_cross_branch_access``, then passes through.
    """
    @wraps(f)
    def wrapper(current_user, *args, **kwargs):
        data = request.json or {}
        source_branch_id = data.get('source_branch_id')
        target_branch_ids = data.get('target_branch_ids', [])

        # Parse IDs safely
        try:
            if source_branch_id is not None:
                source_branch_id = int(source_branch_id)
            target_branch_ids = [int(x) for x in target_branch_ids if x is not None]
        except (ValueError, TypeError):
            return jsonify({"error": "Branch IDs must be integers"}), 400

        is_valid, error = validate_cross_branch_access(
            current_user,
            source_branch_id=source_branch_id,
            target_branch_ids=target_branch_ids
        )
        if not is_valid:
            return jsonify({"error": error}), 403

        return f(current_user, *args, **kwargs)
    return wrapper


def require_academic_year():
    """Helper to enforce academic year validation"""
    if not (year := request.headers.get("X-Academic-Year")):
        return None, jsonify({"error": "Academic Year header is required"}), 400
    return year, None, None

def get_branch_query_filter(model_col, val):
    """Helper to generate branch filter allowing ID or Name match"""
    from sqlalchemy import or_
    filters = [model_col == val]
    if val and isinstance(val, str) and val.isdigit():
        if b := Branch.query.get(int(val)):
            filters.append(model_col == b.branch_name)
    return or_(*filters)

def normalize_fee_title(title):
    """Normalize fee title for matching (lowercase, remove 'fee', strip)"""
    if not title:
        return ""
    return title.lower().replace(" fee", "").replace("admisson", "admission").strip()

class StudentRecordLockedError(Exception):
    pass

def ensure_student_editable(student_id, academic_year, lock_for_update=False):
    from models import StudentAcademicRecord
    query = StudentAcademicRecord.query.filter_by(
        student_id=student_id,
        academic_year=academic_year
    )
    if lock_for_update:
        query = query.populate_existing().with_for_update()
    record = query.first()

    if not record:
        raise ValueError("Student academic record not found")

    if record.is_locked:
        raise StudentRecordLockedError("Student record is locked")
    return record


def ensure_student_editable_locked(student_id, academic_year):
    """Same check, holding a row lock until the surrounding transaction ends."""
    return ensure_student_editable(student_id, academic_year, lock_for_update=True)


# ----------------------------------------------------------
# Branch access used by the fee ledger services
# ----------------------------------------------------------
def has_global_branch_access(user):
    """True only for users with no branch restriction at all (SuperAdmin).

    Everyone else, school Admins included, is checked branch by branch through
    user_can_access_branch(), so one school can never reach another school's
    money.
    """
    if not user:
        return False
    return get_effective_role_name(user) == 'SuperAdmin'


def resolve_branch_for_access(branch_identifier, school_id=None):
    """Find a Branch from its id, name or code. Names are looked up inside
    `school_id` (or the school selected in the header) because two schools may
    use the same branch name."""
    from flask import has_request_context
    from sqlalchemy import or_
    from models import Branch
    if branch_identifier is None or str(branch_identifier).strip() == "":
        return None
    if hasattr(branch_identifier, 'branch_code') and hasattr(branch_identifier, 'id'):
        return branch_identifier
    ident = str(branch_identifier).strip()
    with skip_scoping():
        if ident.isdigit():
            found = db.session.get(Branch, int(ident))
            if found:
                return found
        if school_id is None and has_request_context():
            school_id = getattr(g, 'school_id', None)
        query = Branch.query.filter(or_(Branch.branch_name == ident, Branch.branch_code == ident))
        if school_id is not None:
            scoped = query.filter(Branch.school_id == school_id).first()
            if scoped:
                return scoped
        return query.first()


def user_can_access_branch(user, branch_identifier, school_id=None):
    """Whether `user` may work with data of this branch (id, name, code or Branch)."""
    if not user:
        return False
    if has_global_branch_access(user):
        return True
    branch = resolve_branch_for_access(branch_identifier, school_id=school_id)
    if not branch:
        return False
    with skip_scoping():
        allowed = get_user_allowed_branches(user)
    if allowed.get('is_unlimited'):
        return True
    return branch.id in (allowed.get('ids') or set())

def require_editable_student(func):
    @wraps(func)
    def wrapper(*args, **kwargs):
        student_id = kwargs.get("student_id")
        
        # When creating new fees, marks, or editing attendance, sometimes student_id might come from request body
        if not student_id and request.is_json:
            student_id = request.json.get("student_id")
            
        academic_year = request.headers.get("X-Academic-Year") or (request.is_json and request.json.get("academic_year"))
        
        if student_id and academic_year:
            try:
                ensure_student_editable(student_id, academic_year)
            except StudentRecordLockedError as e:
                return jsonify({"error": str(e)}), 403
            except ValueError as e:
                return jsonify({"error": str(e)}), 400
                
        return func(*args, **kwargs)
    return wrapper

def student_to_dict(s):
    # build name safely (no extra spaces if a part is missing)
    name_parts = [s.first_name, s.StudentMiddleName, s.last_name]
    name = " ".join([p for p in name_parts if p])
    
    photo_url = None
    if s.photopath:
        import jwt
        from datetime import datetime, timedelta
        # Generate short-lived token for media access
        try:
            # g.user_id is set by token_required
            user_id = g.user_id
        except AttributeError:
            user_id = None
        
        if user_id:
            token = jwt.encode({'user_id': user_id, 'exp': datetime.utcnow() + timedelta(minutes=15)}, current_app.config['SECRET_KEY'], algorithm="HS256")
            photo_url = f"/api/media/students/{s.student_id}/photo?token={token}"
        else:
            photo_url = f"/api/media/students/{s.student_id}/photo"

    return {
        "student_id": s.student_id,
        "admission_no": s.admission_no, # Explicit key for frontend
        "admNo": s.admission_no,
        "enrollment_no":s.enrollment_no,
        "Roll_Number": s.Roll_Number, # Explicit key for frontend
        "rollNo": s.Roll_Number,
        "name": name,
        "first_name": s.first_name,
        "StudentMiddleName": s.StudentMiddleName,
        "last_name": s.last_name,
        "class": s.clazz,
        "section": s.section,
        "dob": s.dob.isoformat() if s.dob else "", # ISO format for date input
        "father": s.Fatherfirstname,
        "fatherMobile": s.FatherPhone,
        "smsNo": s.SmsNo,
        "status": s.status,
        "photos": {
            "student": photo_url
        },
        "photo": photo_url, # For frontend compatibility (StudentAdministration, StudentAttendance)
        "photopath": s.photopath,
        "gender": s.gender,
        "email": s.email,
        "address": s.address,
        "Category": s.Category,
        "admission_date": s.admission_date.isoformat() if s.admission_date else "", # ISO format for date input
        # Include other fields needed for edit form
        "Doa": s.Doa.isoformat() if s.Doa else None,
        "BloodGroup": s.BloodGroup,
        "Adharcardno": s.Adharcardno,
        "Religion": s.Religion,
        "phone": s.phone,
        "MotherTongue": s.MotherTongue,
        "Caste": s.Caste,
        "StudentType": s.StudentType,
        "House": s.House,
        "AdmissionClass": s.AdmissionClass,
        "Fatherfirstname": s.Fatherfirstname,
        "FatherMiddleName": s.FatherMiddleName,
        "FatherLastName": s.FatherLastName,
        "FatherPhone": s.FatherPhone,
        "SmsNo": s.SmsNo,
        "FatherEmail": s.FatherEmail,
        "PrimaryQualification": s.PrimaryQualification,
        "FatherOccuption": s.FatherOccuption,
        "FatherCompany": s.FatherCompany,
        "FatherDesignation": s.FatherDesignation,
        "FatherAadhar": s.FatherAadhar,
        "FatherOrganizationId": s.FatherOrganizationId,
        "FatherOtherOrganization": s.FatherOtherOrganization,
        "Motherfirstname": s.Motherfirstname,
        "MothermiddleName": s.MothermiddleName,
        "Motherlastname": s.Motherlastname,
        "SecondaryPhone": s.SecondaryPhone,
        "SecondaryEmail": s.SecondaryEmail,
        "SecondaryQualification": s.SecondaryQualification,
        "SecondaryOccupation": s.SecondaryOccupation,
        "SecondaryCompany": s.SecondaryCompany,
        "SecondaryDesignation": s.SecondaryDesignation,
        "MotherAadhar": s.MotherAadhar,
        "MotherOrganizationId": s.MotherOrganizationId,
        "MotherOtherOrganization": s.MotherOtherOrganization,
        "GuardianName": s.GuardianName,
        "GuardianRelation": s.GuardianRelation,
        "GuardianQualification": s.GuardianQualification,
        "GuardianOccupation": s.GuardianOccupation,
        "GuardianDesignation": s.GuardianDesignation,
        "GuardianDepartment": s.GuardianDepartment,
        "GuardianOfficeAddress": s.GuardianOfficeAddress,
        "GuardianContactNo": s.GuardianContactNo,
        "SchoolName": s.SchoolName,
        "AdmissionNumber": s.AdmissionNumber,
        "TCNumber": s.TCNumber,
        "PreviousSchoolClass": s.PreviousSchoolClass,
        "AdmissionCategory": s.AdmissionCategory,
        "AdmissionClass": s.AdmissionClass,
        "StudentHeight": str(s.StudentHeight) if s.StudentHeight else None,
        "StudentWeight": str(s.StudentWeight) if s.StudentWeight else None,
        "SamagraId": s.SamagraId,
        "ChildId": s.ChildId,
        "PEN": s.PEN,
        "permanentCity": s.permanentCity,
        "previousSchoolName": s.previousSchoolName,
        "primaryIncomePerYear": str(s.primaryIncomePerYear) if s.primaryIncomePerYear else None,
        "secondaryIncomePerYear": str(s.secondaryIncomePerYear) if s.secondaryIncomePerYear else None,
        "primaryOfficeAddress": s.primaryOfficeAddress,
        "secondaryOfficeAddress": s.secondaryOfficeAddress,
        "Hobbies": s.Hobbies,
        "SecondLanguage": s.SecondLanguage,
        "ThirdLanguage": s.ThirdLanguage,
        "GroupUniqueId": s.GroupUniqueId,
        "serviceNumber": s.serviceNumber,
        "EmploymentservingStatus": s.EmploymentservingStatus,
        "inactivated_date": s.inactivated_date.isoformat() if s.inactivated_date else None,
        "inactivate_reason": s.inactivate_reason,
        "inactivated_by": s.inactivated_by,
        "ApaarId": s.ApaarId,
        "Stream": s.Stream,
        "EmploymentCategory": s.EmploymentCategory,
        "branch": s.branch,
        "location": s.location,
        "academic_year": s.academic_year,
        "created_at": s.created_at.isoformat() if s.created_at else None,
        "updated_at": s.updated_at.isoformat() if s.updated_at else None,
        "created_by": s.created_by,
        "updated_by": s.updated_by
    }

def fee_type_to_dict(ft):
    return {
        "id": ft.id,
        "fee_type": ft.feetype,
        "category": ft.category,
        "fee_type_group": ft.feetypegroup,
        "type": ft.type,
        "display_name": ft.displayname,
        "is_refundable": bool(ft.isrefundable),
        "description": ft.description,
        "branch": ft.branch,
        "academic_year": ft.academic_year,
        "location": ft.location,
        "created_at": ft.created_at.isoformat() if ft.created_at else None,
        "updated_at": ft.updated_at.isoformat() if ft.updated_at else None,
        "created_by": ft.created_by,
        "updated_by": ft.updated_by
    }


def write_debug_log(message):
    logger.debug(message)

def _is_fee_applicable_to_student(student, fee_structure):
    """Check if the fee structure branch and location match the student."""
    if fee_structure.branch and fee_structure.branch != "All" and fee_structure.branch != student.branch:
        logger.debug("Skipping fee %s because branch %s does not match student branch %s", fee_structure.id, fee_structure.branch, student.branch)
        return False
        
    if fee_structure.branch == "All" and fee_structure.location and fee_structure.location not in ["All", "All Locations"]:
        if s_branch := Branch.query.filter_by(branch_name=student.branch).first():
            s_loc_master = OrgMaster.query.filter_by(code=s_branch.location_code, master_type='LOCATION').first()
            s_loc_name = s_loc_master.display_name if s_loc_master else get_default_location()
            
            if s_loc_name.lower() != fee_structure.location.lower():
                logger.debug("Skipping fee %s because location %s does not match student location %s", fee_structure.id, fee_structure.location, s_loc_name)
                return False
    return True

def _create_linked_installments(student_id, fee_structure, linked_installments):
    write_debug_log(f"Found {len(linked_installments)} linked installments.")
    linked_installments.sort(key=lambda x: x.start_date)
    
    count = len(linked_installments)
    if fee_structure.totalamount is None:
        write_debug_log(f"Error: totalamount is None for FeeStruct {fee_structure.id}, Student {student_id}")
        raise ValueError(f"Fee structure {fee_structure.id} totalamount is None for student {student_id}")
    total_amount = float(fee_structure.totalamount)
    
    if count > 0:
        base_monthly = int((total_amount / count) // 10 * 10)
        first_month_amount = total_amount - (base_monthly * (count - 1))
    else: 
        base_monthly = first_month_amount = total_amount

    for idx, inst in enumerate(linked_installments):
        amount = first_month_amount if idx == 0 else base_monthly
        db.session.add(StudentFee(
            student_id=student_id,
            fee_type_id=fee_structure.feetypeid,
            academic_year=fee_structure.academicyear,
            month=inst.title,
            monthly_amount=amount,
            total_fee=amount,
            due_amount=amount,
            status="Pending",
            due_date=inst.last_pay_date
        ))
    write_debug_log(f"Added {count} installments from definitions.")

def assign_fee_to_student(student_id, fee_structure, is_student_new=False):
    try:
        student = Student.query.get(student_id)
        if not student:
            logger.debug("Student %s not found in assign_fee_to_student", student_id)
            return

        if not _is_fee_applicable_to_student(student, fee_structure):
            return

        logger.debug(f"assign_fee_to_student called for Student {student_id}, FeeStruct {fee_structure.id}")

        try:
            ensure_student_editable(student_id, fee_structure.academicyear)
        except StudentRecordLockedError:
            logger.debug(f"Skipping assignment - Student {student_id} record is locked/promoted for {fee_structure.academicyear}.")
            return
        except ValueError:
            pass

        if fee_structure.isnewadmission and not is_student_new:
            logger.debug("Skipping - Fee is for new admission, student is not new.")
            return

        if StudentFee.query.filter_by(
            student_id=student_id,
            fee_type_id=fee_structure.feetypeid,
            academic_year=fee_structure.academicyear,
        ).first():
            write_debug_log("Skipping fee assignment because the fee already exists for the student.")
            return
        
        from sqlalchemy import or_
        relevant_installments = FeeInstallment.query.filter(
            or_(FeeInstallment.branch == student.branch, FeeInstallment.branch == "All"),
            FeeInstallment.academic_year == fee_structure.academicyear
        ).all()
        installments_map = {normalize_fee_title(i.title): i for i in relevant_installments}
        
        linked_installments = [i for i in relevant_installments if i.fee_type_id == fee_structure.feetypeid]
        
        if not linked_installments and fee_structure.feetype:
             norm_type = normalize_fee_title(fee_structure.feetype.feetype)
             if all(normalize_fee_title(i.title) != norm_type for i in relevant_installments):
                 write_debug_log(f"No matching installment found for fee type {fee_structure.feetype.feetype}. Proceeding to fallback checks.")
        
        if fee_structure.installments_count > 0 and fee_structure.totalamount:
            write_debug_log(f"Creating installments for student {student_id}.")
            
            if not linked_installments and fee_structure.feetype:
                 norm_type = normalize_fee_title(fee_structure.feetype.feetype)
                 if linked_installments := [i for i in relevant_installments if normalize_fee_title(i.title) == norm_type]:
                     write_debug_log(f"Found {len(linked_installments)} installments via title match.")

            if linked_installments:
                _create_linked_installments(student_id, fee_structure, linked_installments)
            else:
                 write_debug_log("No linked or title-matched installments found. Skipping installment creation.")

        elif fee_structure.monthly_amount:
            write_debug_log(f"Creating monthly fee fallback for student {student_id}.")
            for month in MONTHS:
                norm_title = normalize_fee_title(f"{month} Fee")
                db.session.add(StudentFee(
                    student_id=student_id,
                    fee_type_id=fee_structure.feetypeid,
                    academic_year=fee_structure.academicyear,
                    month=month,
                    monthly_amount=fee_structure.monthly_amount,
                    total_fee=fee_structure.monthly_amount,
                    due_amount=fee_structure.monthly_amount,
                    status="Pending",
                    due_date=installments_map[norm_title].last_pay_date if norm_title in installments_map else None
                ))
        else:
            write_debug_log(f"Creating one-time fee for student {student_id}.")
            due_date = None
            if fee_structure.feetype:
                norm_type = normalize_fee_title(fee_structure.feetype.feetype)
                if norm_type in installments_map:
                    due_date = installments_map[norm_type].last_pay_date
                
            db.session.add(StudentFee(
                student_id=student_id,
                fee_type_id=fee_structure.feetypeid,
                academic_year=fee_structure.academicyear,
                month="One-Time",
                monthly_amount=fee_structure.totalamount,
                total_fee=fee_structure.totalamount,
                due_amount=fee_structure.totalamount,
                status="Pending",
                due_date=due_date
            ))
            
        db.session.flush()
    except Exception as e:
        logger.exception("Fee assignment error")
        traceback.print_exc()

def auto_enroll_student_fee(student_id, class_name, year=None, is_student_new=True):
    student = Student.query.get(student_id)
    if not student: 
        return
    
    # Use student's year if not provided
    target_year = year or student.academic_year
    if not target_year:
         # Fix Issue 3: No fallback
         raise ValueError(f"Academic Year missing for auto enrollment of Student {student_id}")

    from models import ClassFeeStructure # Avoid circular import if needed or already imported?
    # It is already imported at top.

    # FIX 3: STRICT AUTO-ENROLLMENT LOGIC
    # User Request: "Refine auto_enroll_student_fee logic"
    # "A structure created for Class A, Branch = All Automatically applies to every student... Result: Frontend looks like fee structure is shared"
    # To fix this, we should only enroll fees that match the student's branch EXACTLY,
    # unless we explicitly decide "All" means global.
    # Given the User's emphasis on STRICT branch control ("North sees only North"), 
    # and the removal of "All" from GET logic, we should also be strict here.
    
    # However, if a school creates "Tuition Fee" for "All Branches", they want it to apply to everyone.
    # But the User complained about "Merging All Branch Data".
    # So I will change this to be strict for now. If "All" is needed, they should create it for "All" and we might need to handle "All" students? No, students always have a branch.
    # If the fee is "All", does it apply to "North"?
    # The user said: "A structure created for Class A, Branch = All... Automatically applies to every student... Frontend looks like reused".
    # This implies they DO NOT want "All" fees to auto-apply if they want strict separation.
    
    structures = ClassFeeStructure.query.filter(
        ClassFeeStructure.clazz == class_name,
        ClassFeeStructure.academic_year == target_year,
        ClassFeeStructure.branch == student.branch # STRICT: Only apply fees created for THIS branch
    ).all()
    
    logger.debug("Auto-enrolling student %s for class %s year %s with %s structures", student_id, class_name, target_year, len(structures))

    for fs in structures:
        assign_fee_to_student(student_id, fs, is_student_new=is_student_new)

def generate_installments(fs):
    """Helper to generate installment list for frontend display"""
    installments = []
    if fs.monthly_amount and fs.installments_count > 0:
        base_monthly = float(fs.monthly_amount)
        total = float(fs.totalamount)
            
        if fs.installments_count == 1:
            first_month_amount = total
            base_monthly = total
        else:
            remainder = total - base_monthly * (fs.installments_count - 1)
            first_month_amount = remainder
            
        from models import FeeInstallment
        from sqlalchemy import or_, and_
        
        # Try to get the actual configured titles for this branch/location
        query = FeeInstallment.query.filter_by(
            fee_type_id=fs.feetypeid,
            academic_year=fs.academicyear
        )
        
        branch = getattr(fs, 'branch', 'All')
        location = getattr(fs, 'location', 'All')
        
        # Filter by branch
        query = query.filter(
            or_(
                FeeInstallment.branch == branch,
                FeeInstallment.branch == 'All'
            )
        )
        
        # Filter by location
        if location and location not in ["All", "All Locations"]:
            query = query.filter(
                or_(
                    FeeInstallment.location == location,
                    FeeInstallment.location == 'All',
                    FeeInstallment.location == 'All Locations',
                    FeeInstallment.location.is_(None)
                )
            )
            
        # Get the configured installments
        configured = query.order_by(FeeInstallment.installment_no).all()
        
        # Sort so that exact branch matches come first, then 'All'
        configured.sort(key=lambda x: (0 if x.branch == branch else 1, 0 if x.location == location else 1))
        
        # Deduplicate by installment_no
        unique_insts = {}
        for c in configured:
            if c.installment_no not in unique_insts:
                unique_insts[c.installment_no] = c
                
        sorted_titles = [unique_insts[k].title for k in sorted(unique_insts.keys())]
        
        for i in range(fs.installments_count):
            if i < len(sorted_titles):
                month = sorted_titles[i]
            elif i < len(MONTHS):
                month = MONTHS[i]
            else:
                month = f"Installment {i+1}"
                
            amount = first_month_amount if i == 0 else base_monthly
            installments.append({
                "month": month,
                "amount": amount,
                "month_order": i + 1
            })
    return installments

def shift_installments(start_no, branch, year, location):
    """Shift all installments >= start_no by 1 for the specific branch, year & location"""
    query = FeeInstallment.query.filter(
        FeeInstallment.installment_no >= start_no,
        FeeInstallment.branch == branch,
        FeeInstallment.academic_year == year
    )
    # If we are shifting "All" branch installments, we must respect location scope
    if branch == "All" and location and location not in ["All", "All Locations"]:
        # Only shift installments that match this location
        query = query.filter_by(location=location)
        # If location is All or None, we might shift everything? 
        # Or only those with location=All/None?
        # Safer to shift compatible ones.
        # If I insert "All/All", I interrupt "All/Mumbai"? Yes.
    
    existing = query.order_by(FeeInstallment.installment_no.desc()).all()
    for inst in existing:
        inst.installment_no += 1
    if existing:
        db.session.flush() # Apply updates before inserting new one

def get_target_school_id(current_user):
    from flask import request, g
    from models import Branch
    branch_id = request.args.get('branch_id', type=int)
    if branch_id:
        branch = Branch.query.get(branch_id)
        if branch:
            return branch.school_id
    if request.headers.get('X-School-ID', '').lower() == 'all':
        return None
    if hasattr(g, 'school_id') and g.school_id is not None:
        return g.school_id
    return current_user.school_id

def update_assigned_student_fees(fs, fee_item):
    """
    Updates the fee amounts for students already assigned to this class fee structure.
    Only strictly UNPAID (paid_amount == 0) installments/fees are updated.
    """
    from models import Student, StudentFee, db
    
    # 1. Find all students in this class/branch/year
    students_query = Student.query.filter_by(clazz=fs.clazz)
    if fs.branch and fs.branch != "All":
        students_query = students_query.filter_by(branch=fs.branch)
    if fs.academic_year:
        students_query = students_query.filter_by(academic_year=fs.academic_year)
    
    students = students_query.all()
    if not students:
        return
        
    student_ids = [s.student_id for s in students]
    
    installments = fee_item.get("installments", [])
    if installments:
        # Sort incoming installments to ensure correct order
        sorted_insts = sorted(installments, key=lambda x: int(x.get("month_order", 0)) if x.get("month_order") else 0)
        
        # Get all active fees for these students to establish the true order of installments
        all_active_fees = StudentFee.query.filter(
            StudentFee.student_id.in_(student_ids),
            StudentFee.fee_type_id == fs.feetypeid,
            StudentFee.academic_year == fs.academic_year,
            StudentFee.is_active == True
        ).all()
        
        from collections import defaultdict
        student_fees_map = defaultdict(list)
        for sf in all_active_fees:
            student_fees_map[sf.student_id].append(sf)
            
        inst_by_month = {inst.get("month"): inst for inst in sorted_insts}
        for sid, s_fees in student_fees_map.items():
            for sf in s_fees:
                inst = inst_by_month.get(sf.month)
                if inst and sf.paid_amount == 0:
                    new_amount = float(inst.get("amount", 0))
                    sf.total_fee = new_amount
                    sf.monthly_amount = new_amount
                    sf.due_amount = new_amount - (float(sf.concession) if sf.concession else 0)    
    else:
        # One-time fee
        new_amount = float(fee_item.get("total_amount", 0))
        student_fees = StudentFee.query.filter(
            StudentFee.student_id.in_(student_ids),
            StudentFee.fee_type_id == fs.feetypeid,
            StudentFee.academic_year == fs.academic_year,
            StudentFee.month == "One-Time",
            StudentFee.is_active == True,
            StudentFee.paid_amount == 0
        ).all()
        
        for sf in student_fees:
            sf.total_fee = new_amount
            sf.monthly_amount = new_amount
            sf.due_amount = new_amount - (float(sf.concession) if sf.concession else 0)
