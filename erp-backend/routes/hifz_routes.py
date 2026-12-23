"""Hifz Academic: target levels, progress entry and rewards.

Ported from MS Hifz Edu. The reward and progress rules are unchanged; what is
added here is what the franchise app needs:

  * every endpoint requires a login and a permission code
  * everything is scoped to one school that has Hifz switched on
    (reward rules and target levels are one set per school, all branches)
  * rewards are tracked per academic year
  * students are limited to the branches the user may access
"""
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
import logging

from flask import Blueprint, request, jsonify, g
from sqlalchemy import cast, func, or_, and_

from extensions import db
from helpers import token_required, has_permission, get_user_allowed_branches
from models import (
    School,
    Student,
    StudentAcademicRecord,
    TestType,
    HifzProgram,
    StudentHifzProgress,
    HifzReward,
    StudentHifzReward,
)

hifz_bp = Blueprint('hifz_bp', __name__)
logger = logging.getLogger(__name__)

PERM_TARGETS = "academics.hifz.target-settings"
PERM_PROGRESS = "academics.hifz.progress-entry"
PERM_REWARDS = "academics.hifz.rewards"
PERM_REWARD_SETTINGS = "academics.hifz.reward-settings"

MAX_PARAS = Decimal("30")
PERFORMANCE_TYPES = ("Excellent", "Very Good", "Good")


# ---------------------------------------------------------------- scope helpers
class HifzError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.message = message
        self.status = status


def _fail(exc):
    return jsonify({"message": exc.message}), exc.status


def _require(user, codes, action="read"):
    codes = codes if isinstance(codes, (list, tuple)) else [codes]
    if not any(has_permission(user, code, action) for code in codes):
        raise HifzError("You do not have permission for this action.", 403)


def _current_school(user):
    """The single school this request works in. Hifz must be switched on for it."""
    school_id = getattr(g, 'school_id', None) or getattr(user, 'default_school_id', None)
    if not school_id:
        raise HifzError("Select a school first. Hifz data belongs to one school.", 400)
    school = School.query.get(school_id)
    if not school or not school.is_active:
        raise HifzError("School not found.", 404)
    if not school.hifz_enabled:
        raise HifzError("Hifz is not switched on for this school.", 403)
    return school


def _academic_year():
    year = (request.headers.get("X-Academic-Year") or "").strip()
    if not year:
        raise HifzError("Academic year is required.", 400)
    return year


def _branch_ids_for(user):
    """Branch ids to limit student data to. None = no branch limit."""
    selected = getattr(g, 'branch_id', None)
    allowed = get_user_allowed_branches(user)
    if selected is not None:
        if not allowed['is_unlimited'] and selected not in (allowed['ids'] or set()):
            raise HifzError("You do not have access to this branch.", 403)
        return [selected]
    if allowed['is_unlimited']:
        return None
    return list(allowed['ids'] or [])


def _students_in_scope(user, school):
    query = Student.query.filter(Student.school_id == school.id)
    branch_ids = _branch_ids_for(user)
    if branch_ids is not None:
        if not branch_ids:
            return query.filter(db.false())
        query = query.filter(Student.branch_id.in_(branch_ids))
    return query


def _get_student(user, school, student_id):
    try:
        student_id = int(student_id)
    except (TypeError, ValueError):
        raise HifzError("Invalid student.", 400)
    student = _students_in_scope(user, school).filter(Student.student_id == student_id).first()
    if not student:
        raise HifzError("Student not found.", 404)
    return student


def _norm_category(value):
    """'Hifz + Nazira' and 'Hifz+Nazira' are the same category."""
    return "".join((value or "").lower().split())


# ---------------------------------------------------------------- reward rules
def reward_rule_to_dict(rule):
    return {
        "id": rule.id,
        "para_number": rule.para_number,
        "days_limit": rule.days_limit,
        "excellent_amount": float(rule.excellent_amount),
        "very_good_amount": float(rule.very_good_amount),
        "good_amount": float(rule.good_amount),
    }


def validate_reward_rule_data(data):
    required_fields = ["para_number", "days_limit", "excellent_amount", "very_good_amount", "good_amount"]
    missing_fields = [
        field for field in required_fields
        if data.get(field) in (None, "")
        or (isinstance(data.get(field), str) and not data.get(field).strip())
    ]
    if missing_fields:
        return None, f"Missing required fields: {', '.join(missing_fields)}"

    para_number = str(data["para_number"]).strip()
    if len(para_number) > 100:
        return None, "Para name/number must be 100 characters or fewer."

    try:
        cleaned_data = {
            "para_number": para_number,
            "days_limit": int(data["days_limit"]),
            "excellent_amount": Decimal(str(data["excellent_amount"])),
            "very_good_amount": Decimal(str(data["very_good_amount"])),
            "good_amount": Decimal(str(data["good_amount"])),
        }
    except (ValueError, InvalidOperation):
        return None, "Days limit and amounts must be valid numbers."

    if cleaned_data["days_limit"] <= 0:
        return None, "Days limit must be greater than zero."
    if any(cleaned_data[f] < 0 for f in ("excellent_amount", "very_good_amount", "good_amount")):
        return None, "Prize amounts cannot be negative."
    return cleaned_data, None


@hifz_bp.route("/rewards", methods=["GET"])
@token_required
def get_hifz_reward_rules(current_user):
    try:
        _require(current_user, [PERM_REWARDS, PERM_REWARD_SETTINGS], "read")
        school = _current_school(current_user)
        rules = HifzReward.query.filter_by(school_id=school.id).order_by(
            HifzReward.para_number, HifzReward.days_limit, HifzReward.id
        ).all()
        return jsonify({"rewards": [reward_rule_to_dict(rule) for rule in rules]}), 200
    except HifzError as e:
        return _fail(e)
    except Exception:
        logger.exception("Error fetching Hifz reward settings")
        return jsonify({"message": "Error fetching reward settings"}), 500


@hifz_bp.route("/rewards", methods=["POST"])
@token_required
def create_hifz_reward_rule(current_user):
    try:
        _require(current_user, PERM_REWARD_SETTINGS, "write")
        school = _current_school(current_user)
        cleaned_data, error = validate_reward_rule_data(request.get_json(silent=True) or {})
        if error:
            return jsonify({"message": error}), 400

        if HifzReward.query.filter_by(
            school_id=school.id,
            para_number=cleaned_data["para_number"],
            days_limit=cleaned_data["days_limit"],
        ).first():
            return jsonify({"message": (
                f"Settings already exist for Para {cleaned_data['para_number']} "
                f"with a {cleaned_data['days_limit']}-day limit."
            )}), 409

        reward_rule = HifzReward(school_id=school.id, **cleaned_data)
        db.session.add(reward_rule)
        db.session.commit()
        return jsonify({
            "message": "Hifz reward settings created successfully.",
            "reward": reward_rule_to_dict(reward_rule),
        }), 201
    except HifzError as e:
        return _fail(e)
    except Exception:
        db.session.rollback()
        logger.exception("Error creating Hifz reward settings")
        return jsonify({"message": "Unable to create reward settings"}), 500


@hifz_bp.route("/rewards/<int:reward_id>", methods=["PUT"])
@token_required
def update_hifz_reward_rule(current_user, reward_id):
    try:
        _require(current_user, PERM_REWARD_SETTINGS, "write")
        school = _current_school(current_user)
        reward_rule = HifzReward.query.filter_by(id=reward_id, school_id=school.id).first()
        if not reward_rule:
            return jsonify({"message": "Reward setting not found."}), 404

        cleaned_data, error = validate_reward_rule_data(request.get_json(silent=True) or {})
        if error:
            return jsonify({"message": error}), 400

        if HifzReward.query.filter(
            HifzReward.school_id == school.id,
            HifzReward.para_number == cleaned_data["para_number"],
            HifzReward.days_limit == cleaned_data["days_limit"],
            HifzReward.id != reward_id,
        ).first():
            return jsonify({"message": (
                f"Settings already exist for Para {cleaned_data['para_number']} "
                f"with a {cleaned_data['days_limit']}-day limit."
            )}), 409

        # A rule already used by student rewards keeps its para: those rewards
        # point at this rule by para, and would no longer be editable otherwise.
        if cleaned_data["para_number"] != reward_rule.para_number and \
                StudentHifzReward.query.filter_by(reward_rule_id=reward_id).first():
            return jsonify({"message": (
                "This setting is already used in student rewards, so its para cannot be changed. "
                "You can still change the day limit and amounts."
            )}), 400

        reward_rule.para_number = cleaned_data["para_number"]
        reward_rule.days_limit = cleaned_data["days_limit"]
        reward_rule.excellent_amount = cleaned_data["excellent_amount"]
        reward_rule.very_good_amount = cleaned_data["very_good_amount"]
        reward_rule.good_amount = cleaned_data["good_amount"]
        db.session.commit()
        return jsonify({
            "message": "Hifz reward settings updated successfully.",
            "reward": reward_rule_to_dict(reward_rule),
        }), 200
    except HifzError as e:
        return _fail(e)
    except Exception:
        db.session.rollback()
        logger.exception("Error updating Hifz reward settings")
        return jsonify({"message": "Unable to update reward settings"}), 500


@hifz_bp.route("/rewards/<int:reward_id>", methods=["DELETE"])
@token_required
def delete_hifz_reward_rule(current_user, reward_id):
    try:
        _require(current_user, PERM_REWARD_SETTINGS, "delete")
        school = _current_school(current_user)
        reward_rule = HifzReward.query.filter_by(id=reward_id, school_id=school.id).first()
        if not reward_rule:
            return jsonify({"message": "Reward setting not found."}), 404
        if StudentHifzReward.query.filter_by(reward_rule_id=reward_id).first():
            return jsonify({
                "message": "This setting is already used in student rewards and cannot be deleted."
            }), 400
        db.session.delete(reward_rule)
        db.session.commit()
        return jsonify({"message": "Hifz reward settings deleted successfully."}), 200
    except HifzError as e:
        return _fail(e)
    except Exception:
        db.session.rollback()
        logger.exception("Error deleting Hifz reward settings")
        return jsonify({"message": "Unable to delete reward settings"}), 500


# ---------------------------------------------------------------- student rewards
def _parse_and_compute_student_reward(data, school, require_student=True):
    """Validate a student reward payload and compute eligibility and amount.

    Rule (unchanged from MS Hifz Edu): eligible when days taken <= the rule's
    day limit; the amount is the rule's amount for the performance tier, else 0.
    """
    student_id = data.get("student_id")
    para_number = data.get("para_number")
    reward_rule_id = data.get("reward_rule_id")
    no_of_days = data.get("no_of_days")
    performance_type = data.get("performance_type")

    required_fields = [para_number, reward_rule_id, no_of_days, performance_type]
    if require_student:
        required_fields.append(student_id)
    if not all(required_fields):
        raise HifzError("Student, para, reward limit, days taken, and performance are required.")

    para_number = str(para_number).strip()
    if not para_number:
        raise HifzError("Student, para, reward limit, days taken, and performance are required.")
    if len(para_number) > 100:
        raise HifzError("Para name/number must be 100 characters or fewer.")

    try:
        reward_rule_id = int(reward_rule_id)
        no_of_days = int(no_of_days)
    except (TypeError, ValueError):
        raise HifzError("Student, reward limit, and days must be numbers.")

    if no_of_days <= 0:
        raise HifzError("Days must be greater than zero.")
    if performance_type not in PERFORMANCE_TYPES:
        raise HifzError("Invalid performance type.")

    reward_rule = HifzReward.query.filter_by(
        id=reward_rule_id, school_id=school.id, para_number=para_number
    ).first()
    if not reward_rule:
        raise HifzError(f"Reward settings are not available for Para {para_number}.", 404)

    is_eligible = no_of_days <= reward_rule.days_limit
    amount_fields = {
        "Excellent": reward_rule.excellent_amount,
        "Very Good": reward_rule.very_good_amount,
        "Good": reward_rule.good_amount,
    }
    reward_amount = amount_fields[performance_type] if is_eligible else Decimal("0.00")

    completed_date = None
    raw_date = data.get("completed_date")
    if raw_date:
        try:
            completed_date = datetime.strptime(str(raw_date)[:10], "%Y-%m-%d").date()
        except ValueError:
            raise HifzError("Completed date must be in YYYY-MM-DD format.")
        if completed_date > date.today():
            raise HifzError("Completed date cannot be in the future.")

    return {
        "student_id": student_id,
        "para_number": para_number,
        "reward_rule": reward_rule,
        "no_of_days": no_of_days,
        "performance_type": performance_type,
        "is_eligible": is_eligible,
        "reward_amount": reward_amount,
        "completed_date": completed_date,
    }


def _reward_to_dict(reward):
    return {
        "id": reward.id,
        "student_id": reward.student_id,
        "reward_rule_id": reward.reward_rule_id,
        "academic_year": reward.academic_year,
        "para_number": reward.para_number,
        "no_of_days": reward.no_of_days,
        "performance_type": reward.performance_type,
        "days_limit": reward.days_limit_snapshot,
        "is_eligible": reward.is_eligible,
        "reward_amount": float(reward.reward_amount),
        "completed_date": reward.completed_date.isoformat() if reward.completed_date else None,
    }


def _get_reward(user, school, reward_id):
    reward = StudentHifzReward.query.filter_by(id=reward_id, school_id=school.id).first()
    if not reward:
        raise HifzError("Student reward entry not found.", 404)
    _get_student(user, school, reward.student_id)  # branch access check
    return reward


@hifz_bp.route("/student-rewards", methods=["POST"])
@token_required
def create_student_hifz_reward(current_user):
    try:
        _require(current_user, PERM_REWARDS, "write")
        school = _current_school(current_user)
        academic_year = _academic_year()
        parsed = _parse_and_compute_student_reward(request.get_json(silent=True) or {}, school, require_student=True)
        student = _get_student(current_user, school, parsed["student_id"])

        if StudentHifzReward.query.filter_by(
            student_id=student.student_id, academic_year=academic_year, para_number=parsed["para_number"]
        ).first():
            return jsonify({
                "message": "This student already has a reward entry for this para in this academic year."
            }), 409

        reward_rule = parsed["reward_rule"]
        reward = StudentHifzReward(
            student_id=student.student_id,
            reward_rule_id=reward_rule.id,
            academic_year=academic_year,
            para_number=parsed["para_number"],
            no_of_days=parsed["no_of_days"],
            performance_type=parsed["performance_type"],
            days_limit_snapshot=reward_rule.days_limit,
            is_eligible=parsed["is_eligible"],
            reward_amount=parsed["reward_amount"],
            completed_date=parsed["completed_date"] or date.today(),
            school_id=school.id,
            branch_id=student.branch_id,
        )
        db.session.add(reward)
        db.session.commit()
        return jsonify({
            "message": (
                "Reward saved successfully." if parsed["is_eligible"]
                else f"Saved as not eligible. Limit is {reward_rule.days_limit} days."
            ),
            "reward": _reward_to_dict(reward),
        }), 201
    except HifzError as e:
        db.session.rollback()
        return _fail(e)
    except Exception:
        db.session.rollback()
        logger.exception("Error saving student Hifz reward")
        return jsonify({"message": "Unable to save student reward."}), 500


@hifz_bp.route("/student-rewards/<int:reward_id>", methods=["PUT"])
@token_required
def update_student_hifz_reward(current_user, reward_id):
    try:
        _require(current_user, PERM_REWARDS, "write")
        school = _current_school(current_user)
        reward = _get_reward(current_user, school, reward_id)
        parsed = _parse_and_compute_student_reward(request.get_json(silent=True) or {}, school, require_student=False)

        if StudentHifzReward.query.filter(
            StudentHifzReward.student_id == reward.student_id,
            StudentHifzReward.academic_year == reward.academic_year,
            StudentHifzReward.para_number == parsed["para_number"],
            StudentHifzReward.id != reward_id,
        ).first():
            return jsonify({
                "message": "This student already has a reward entry for this para in this academic year."
            }), 409

        reward_rule = parsed["reward_rule"]
        reward.reward_rule_id = reward_rule.id
        reward.para_number = parsed["para_number"]
        reward.no_of_days = parsed["no_of_days"]
        reward.performance_type = parsed["performance_type"]
        reward.days_limit_snapshot = reward_rule.days_limit
        reward.is_eligible = parsed["is_eligible"]
        reward.reward_amount = parsed["reward_amount"]
        if parsed["completed_date"]:
            reward.completed_date = parsed["completed_date"]
        db.session.commit()
        return jsonify({
            "message": (
                "Reward updated successfully." if parsed["is_eligible"]
                else f"Updated as not eligible. Limit is {reward_rule.days_limit} days."
            ),
            "reward": _reward_to_dict(reward),
        }), 200
    except HifzError as e:
        db.session.rollback()
        return _fail(e)
    except Exception:
        db.session.rollback()
        logger.exception("Error updating student Hifz reward")
        return jsonify({"message": "Unable to update student reward."}), 500


@hifz_bp.route("/student-rewards/<int:reward_id>", methods=["DELETE"])
@token_required
def delete_student_hifz_reward(current_user, reward_id):
    try:
        _require(current_user, PERM_REWARDS, "delete")
        school = _current_school(current_user)
        reward = _get_reward(current_user, school, reward_id)
        db.session.delete(reward)
        db.session.commit()
        return jsonify({"message": "Student reward entry deleted successfully."}), 200
    except HifzError as e:
        db.session.rollback()
        return _fail(e)
    except Exception:
        db.session.rollback()
        logger.exception("Error deleting student Hifz reward")
        return jsonify({"message": "Unable to delete student reward."}), 500


@hifz_bp.route("/student-rewards", methods=["GET"])
@token_required
def get_student_hifz_rewards(current_user):
    try:
        _require(current_user, PERM_REWARDS, "read")
        school = _current_school(current_user)
        academic_year = _academic_year()

        query = StudentHifzReward.query.join(Student, Student.student_id == StudentHifzReward.student_id).filter(
            StudentHifzReward.school_id == school.id,
            StudentHifzReward.academic_year == academic_year,
            Student.school_id == school.id,
        )
        branch_ids = _branch_ids_for(current_user)
        if branch_ids is not None:
            if not branch_ids:
                return jsonify({"rewards": []}), 200
            query = query.filter(Student.branch_id.in_(branch_ids))
        if request.args.get("class_name"):
            query = query.filter(Student.clazz == request.args["class_name"])
        if request.args.get("section"):
            query = query.filter(Student.section == request.args["section"])

        rewards = query.order_by(StudentHifzReward.completed_date.desc(), StudentHifzReward.id.desc()).all()

        def serialize(reward):
            row = _reward_to_dict(reward)
            student = reward.student
            row.update({
                "student_name": f"{student.first_name or ''} {student.last_name or ''}".strip(),
                "admission_no": student.admission_no,
                "roll_number": student.Roll_Number,
                "branch": student.branch,
                "class_name": student.clazz,
                "section": student.section,
            })
            return row

        return jsonify({"rewards": [serialize(r) for r in rewards]}), 200
    except HifzError as e:
        return _fail(e)
    except Exception:
        logger.exception("Error fetching student Hifz rewards")
        return jsonify({"message": "Unable to fetch student rewards."}), 500


# ---------------------------------------------------------------- target levels
def _clean_program(data):
    name = str((data or {}).get("program_name") or "").strip()
    if not name:
        raise HifzError("Target level name is required.")
    if len(name) > 100:
        raise HifzError("Target level name must be 100 characters or fewer.")
    try:
        months = int(data.get("total_months"))
        paras = int(data.get("total_paras"))
    except (TypeError, ValueError):
        raise HifzError("Total months and total paras must be whole numbers.")
    if months <= 0 or paras <= 0:
        raise HifzError("Total months and total paras must be greater than zero.")
    if paras > MAX_PARAS:
        raise HifzError("Total paras cannot be more than 30.")
    return name, months, paras


@hifz_bp.route('/programs', methods=['GET'])
@token_required
def get_programs(current_user):
    try:
        _require(current_user, [PERM_TARGETS, PERM_PROGRESS], "read")
        school = _current_school(current_user)
        programs = HifzProgram.query.filter_by(school_id=school.id, is_active=True).order_by(HifzProgram.program_name).all()
        return jsonify([
            {"id": p.id, "program_name": p.program_name, "total_months": p.total_months, "total_paras": p.total_paras}
            for p in programs
        ]), 200
    except HifzError as e:
        return _fail(e)
    except Exception:
        logger.exception("Error getting Hifz programs")
        return jsonify({"message": "Error fetching programs"}), 500


@hifz_bp.route('/programs', methods=['POST'])
@token_required
def create_program(current_user):
    try:
        _require(current_user, PERM_TARGETS, "write")
        school = _current_school(current_user)
        name, months, paras = _clean_program(request.get_json(silent=True))
        existing = HifzProgram.query.filter(
            HifzProgram.school_id == school.id, func.lower(HifzProgram.program_name) == name.lower()
        ).first()
        if existing and existing.is_active:
            return jsonify({"message": f"A target level named '{name}' already exists."}), 409
        if existing:
            # Re-use a previously deleted name instead of blocking it forever.
            existing.program_name, existing.total_months, existing.total_paras, existing.is_active = name, months, paras, True
            program = existing
        else:
            program = HifzProgram(school_id=school.id, program_name=name, total_months=months, total_paras=paras, is_active=True)
            db.session.add(program)
        db.session.commit()
        return jsonify({"message": "Program created", "id": program.id}), 201
    except HifzError as e:
        db.session.rollback()
        return _fail(e)
    except Exception:
        db.session.rollback()
        logger.exception("Error creating Hifz program")
        return jsonify({"message": "Unable to create target level."}), 500


@hifz_bp.route('/programs/<int:prog_id>', methods=['PUT'])
@token_required
def update_program(current_user, prog_id):
    try:
        _require(current_user, PERM_TARGETS, "write")
        school = _current_school(current_user)
        program = HifzProgram.query.filter_by(id=prog_id, school_id=school.id, is_active=True).first()
        if not program:
            return jsonify({"message": "Target level not found."}), 404
        name, months, paras = _clean_program(request.get_json(silent=True))
        if HifzProgram.query.filter(
            HifzProgram.school_id == school.id,
            HifzProgram.is_active == True,  # noqa: E712
            func.lower(HifzProgram.program_name) == name.lower(),
            HifzProgram.id != prog_id,
        ).first():
            return jsonify({"message": f"A target level named '{name}' already exists."}), 409
        program.program_name, program.total_months, program.total_paras = name, months, paras
        db.session.commit()
        return jsonify({"message": "Program updated"}), 200
    except HifzError as e:
        db.session.rollback()
        return _fail(e)
    except Exception:
        db.session.rollback()
        logger.exception("Error updating Hifz program")
        return jsonify({"message": "Unable to update target level."}), 500


@hifz_bp.route('/programs/<int:prog_id>', methods=['DELETE'])
@token_required
def delete_program(current_user, prog_id):
    try:
        _require(current_user, PERM_TARGETS, "delete")
        school = _current_school(current_user)
        program = HifzProgram.query.filter_by(id=prog_id, school_id=school.id).first()
        if not program:
            return jsonify({"message": "Target level not found."}), 404
        program.is_active = False
        db.session.commit()
        return jsonify({"message": "Program deleted"}), 200
    except HifzError as e:
        db.session.rollback()
        return _fail(e)
    except Exception:
        db.session.rollback()
        logger.exception("Error deleting Hifz program")
        return jsonify({"message": "Unable to delete target level."}), 500


# ---------------------------------------------------------------- progress entry
@hifz_bp.route('/students', methods=['GET'])
@token_required
def get_hifz_students(current_user):
    """Students for progress entry or reward entry, in the selected academic year."""
    try:
        _require(current_user, [PERM_PROGRESS, PERM_REWARDS], "read")
        school = _current_school(current_user)
        academic_year = _academic_year()
        class_name = request.args.get('class_name')
        section = request.args.get('section')
        category = request.args.get('category')
        test_id = request.args.get('test_id')
        search = (request.args.get('search') or '').strip()

        # Class/section/roll come from that year's academic record, so past
        # years show the class the student was in then.
        rec = StudentAcademicRecord
        year_class = func.coalesce(rec.class_name, Student.clazz)
        year_section = func.coalesce(rec.section, Student.section)
        year_roll = func.coalesce(rec.roll_number, Student.Roll_Number)

        query = _students_in_scope(current_user, school).outerjoin(
            rec, and_(rec.student_id == Student.student_id, rec.academic_year == academic_year)
        ).filter(
            Student.status == "Active",
            or_(rec.id.isnot(None), Student.academic_year == academic_year),
        )
        if class_name:
            query = query.filter(year_class == class_name)
        if section:
            query = query.filter(year_section == section)
        if category:
            query = query.filter(
                func.replace(func.lower(func.coalesce(Student.AdmissionCategory, "")), " ", "") == _norm_category(category)
            )
        if search:
            like_pattern = f"%{search}%"
            full_name = func.trim(func.concat(
                func.coalesce(Student.first_name, ""), " ", func.coalesce(Student.last_name, "")
            ))
            query = query.filter(or_(
                Student.admission_no.ilike(like_pattern),
                Student.first_name.ilike(like_pattern),
                Student.last_name.ilike(like_pattern),
                full_name.ilike(like_pattern),
                cast(year_roll, db.String(50)).ilike(like_pattern),
            ))

        rows = query.with_entities(Student, year_class, year_section, year_roll).order_by(
            year_class, year_section, year_roll, Student.first_name
        ).limit(2000).all()
        if not rows:
            return jsonify([]), 200
        student_ids = [row[0].student_id for row in rows]

        progress_map = {}
        if test_id:
            try:
                test_id_int = int(test_id)
            except (TypeError, ValueError):
                raise HifzError("Invalid test.")
            for p in StudentHifzProgress.query.filter(
                StudentHifzProgress.student_id.in_(student_ids),
                StudentHifzProgress.academic_year == academic_year,
                StudentHifzProgress.test_id == test_id_int,
            ).all():
                progress_map[p.student_id] = p
        else:
            # Latest entry per student (highest month count) in this year.
            for p in StudentHifzProgress.query.filter(
                StudentHifzProgress.student_id.in_(student_ids),
                StudentHifzProgress.academic_year == academic_year,
            ).order_by(StudentHifzProgress.completed_months).all():
                progress_map[p.student_id] = p

        result = []
        for s, cls, sec, roll in rows:
            latest = progress_map.get(s.student_id)
            result.append({
                "student_id": s.student_id,
                "admission_no": s.admission_no,
                "student_name": f"{s.first_name or ''} {s.last_name or ''}".strip(),
                "class_name": cls,
                "section": sec,
                "roll_number": roll,
                "branch": s.branch,
                "category": s.AdmissionCategory,
                "completed_months": latest.completed_months if latest else "",
                "completed_paras": float(latest.completed_paras) if latest else "",
            })
        return jsonify(result), 200
    except HifzError as e:
        return _fail(e)
    except Exception:
        logger.exception("Error fetching hifz students")
        return jsonify({"message": "Unable to fetch students."}), 500


@hifz_bp.route('/bulk-progress', methods=['POST'])
@token_required
def save_bulk_progress(current_user):
    try:
        _require(current_user, PERM_PROGRESS, "write")
        school = _current_school(current_user)
        academic_year = _academic_year()
        data = request.get_json(silent=True) or {}
        entries = data.get("entries") or []
        if not isinstance(entries, list):
            raise HifzError("Invalid entries.")

        test_id = data.get("test_id") or None
        if test_id is not None:
            try:
                test_id = int(test_id)
            except (TypeError, ValueError):
                raise HifzError("Invalid test.")
            if not TestType.query.get(test_id):
                raise HifzError("Test not found.", 404)

        # Validate everything first, so one bad row never half-saves the batch.
        cleaned = []
        for index, entry in enumerate(entries, start=1):
            months, paras = entry.get("completed_months"), entry.get("completed_paras")
            if months in ("", None) or paras in ("", None):
                continue
            try:
                student_id = int(entry.get("student_id"))
                months = int(months)
                paras = Decimal(str(paras))
            except (TypeError, ValueError, InvalidOperation):
                raise HifzError(f"Row {index}: months and paras must be numbers.")
            if months < 0 or months > 120:
                raise HifzError(f"Row {index}: months must be between 0 and 120.")
            if paras < 0 or paras > MAX_PARAS:
                raise HifzError(f"Row {index}: paras must be between 0 and 30.")
            cleaned.append((student_id, months, paras))

        if not cleaned:
            return jsonify({"message": "Nothing to save."}), 200

        ids = {c[0] for c in cleaned}
        students = {
            s.student_id: s
            for s in _students_in_scope(current_user, school).filter(Student.student_id.in_(ids)).all()
        }
        if len(students) != len(ids):
            raise HifzError("One or more students are not in this school or branch.", 403)

        for student_id, months, paras in cleaned:
            base = StudentHifzProgress.query.filter_by(student_id=student_id, academic_year=academic_year)
            if test_id:
                progress = base.filter_by(test_id=test_id).first()
            else:
                # Without a test, only touch entries that have no test either.
                progress = base.filter(
                    StudentHifzProgress.test_id.is_(None),
                    StudentHifzProgress.completed_months == months,
                ).first()

            if progress:
                progress.completed_paras = paras
                progress.completed_months = months
            else:
                db.session.add(StudentHifzProgress(
                    student_id=student_id,
                    academic_year=academic_year,
                    test_id=test_id,
                    completed_months=months,
                    completed_paras=paras,
                    school_id=school.id,
                    branch_id=students[student_id].branch_id,
                ))

        db.session.commit()
        return jsonify({"message": "Progress saved successfully!"}), 200
    except HifzError as e:
        db.session.rollback()
        return _fail(e)
    except Exception:
        db.session.rollback()
        logger.exception("Error saving bulk progress")
        return jsonify({"message": "Unable to save progress."}), 500


# ---------------------------------------------------------------- graph (report card)
def get_graph_data_for_student(student_id):
    """Returns { expected: [{month, paras}], actual: [{month, paras}] }.

    The expected line is an even pace to the student's target level; the
    actual line is the student's saved progress. Returns empty lists when the
    student's school does not have Hifz switched on.
    """
    student = Student.query.get(student_id)
    if not student or not student.school_id:
        return {"expected": [], "actual": []}
    school = School.query.get(student.school_id)
    if not school or not school.hifz_enabled:
        return {"expected": [], "actual": []}

    category = (student.AdmissionCategory or "").strip()
    wanted = _norm_category(category)
    is_nazira = any(k in wanted for k in ("nazir", "naizr", "+"))

    programs = HifzProgram.query.filter_by(school_id=school.id, is_active=True).all()
    # Exact category match first; a plain "Hifz" student must not pick up
    # "Hifz + Nazira" just because the name starts the same way.
    program = next((p for p in programs if _norm_category(p.program_name) == wanted), None) if wanted else None
    if not program:
        if is_nazira:
            program = next((p for p in programs if "nazir" in _norm_category(p.program_name)
                            or "naizr" in _norm_category(p.program_name)), None)
        else:
            program = next((p for p in programs if _norm_category(p.program_name) == "hifz"), None)

    total_months = program.total_months if (program and program.total_months > 0) else (30 if is_nazira else 24)
    total_paras = program.total_paras if (program and program.total_paras > 0) else 30

    pace = total_paras / total_months
    expected = [{"month": m, "paras": min(round(pace * m, 1), total_paras)} for m in range(0, total_months + 1)]

    # Progress is cumulative across years. Several tests can share a month
    # count, so keep the highest paras for each month.
    by_month = {}
    for p in StudentHifzProgress.query.filter_by(student_id=student_id).all():
        value = float(p.completed_paras)
        if value > by_month.get(p.completed_months, -1):
            by_month[p.completed_months] = value
    actual = []
    if by_month:
        if 0 not in by_month:
            actual.append({"month": 0, "paras": 0})
        actual.extend({"month": m, "paras": by_month[m]} for m in sorted(by_month))

    target_name = program.program_name if program else (category or ("Hifz + Nazira" if is_nazira else "Hifz"))
    return {
        "expected": expected,
        "actual": actual,
        "target_name": target_name,
        "total_months": total_months,
        "total_paras": total_paras,
    }
