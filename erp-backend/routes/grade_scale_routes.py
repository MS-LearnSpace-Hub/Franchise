from flask import Blueprint, jsonify, request, g
from extensions import db, to_local_time
from models import GradeScale, GradeScaleDetails, ClassMaster, SubjectMaster
from sqlalchemy.exc import IntegrityError
from helpers import token_required

grade_scale_bp = Blueprint("grade_scale", __name__)

VALID_SCALE_FOR = {'SUBJECT', 'ACADEMIC_TOTAL', 'DEENIYATH_TOTAL', 'NON_SCHOLASTIC_TOTAL', 'HIFZ_TOTAL'}


# ---------------------------------------------------------------- helpers
def _validate_details(details, total_marks):
    """Returns an error message, or None when the ranges are valid."""
    try:
        sorted_details = sorted(details, key=lambda x: int(x['min_marks']))
    except (KeyError, TypeError, ValueError):
        return "Invalid details format"

    for i, d in enumerate(sorted_details):
        if "grade" not in d or "min_marks" not in d or "max_marks" not in d:
            return "Invalid details format"
        try:
            min_m = int(d['min_marks'])
            max_m = int(d['max_marks'])
        except (TypeError, ValueError):
            return f"Marks must be whole numbers for grade {d['grade']}"
        if min_m < 0 or max_m < 0:
            return f"Marks cannot be negative for grade {d['grade']}"
        if min_m > max_m:
            return f"Min marks cannot be greater than Max marks for grade {d['grade']}"
        if max_m > total_marks:
            return f"Max marks for grade {d['grade']} cannot exceed Total Marks ({total_marks})"
        if i < len(sorted_details) - 1:
            next_d = sorted_details[i + 1]
            if max_m >= int(next_d['min_marks']):
                return (f"Grade range overlap: {d['grade']} ({min_m}-{max_m}) overlaps "
                        f"with {next_d['grade']} ({next_d['min_marks']}-{next_d.get('max_marks')})")
    return None


def _parse_scope(data):
    """Returns (scale_for, subject_ids, error)."""
    scale_for = data.get("scale_for") or 'SUBJECT'
    if scale_for not in VALID_SCALE_FOR:
        return None, None, f"Invalid scale_for '{scale_for}'"
    raw = data.get("subject_ids")
    if raw is None:
        raw = []
    elif not isinstance(raw, list):
        return None, None, "subject_ids must be a list of numbers"
    try:
        subject_ids = sorted({int(x) for x in raw})
    except (TypeError, ValueError):
        return None, None, "subject_ids must be a list of numbers"
    if scale_for != 'SUBJECT' and subject_ids:
        return None, None, "A group-total scale cannot be limited to subjects"
    return scale_for, subject_ids, None


def _group_query(scale):
    """All rows that make up one scale (one row per class x subject)."""
    return GradeScale.query.filter_by(
        scale_name=scale.scale_name,
        academic_year=scale.academic_year,
        branch=scale.branch,
        total_marks=scale.total_marks,
        scale_for=scale.scale_for,
    )


def _check_clashes(academic_year, branch, total_marks, scale_for, class_ids, subject_ids, ignore_ids):
    """Returns (error_response_or_None). Removes stale inactive rows that would block the unique key."""
    subject_list = subject_ids or [None]
    for cid in class_ids:
        for sid in subject_list:
            existing = GradeScale.query.filter_by(
                academic_year=academic_year, branch=branch, class_id=cid,
                total_marks=total_marks, scale_for=scale_for, subject_id=sid
            ).first()
            if not existing or existing.id in ignore_ids:
                continue
            if not existing.is_active:
                db.session.delete(existing)
                db.session.flush()
                continue
            c = ClassMaster.query.get(cid) if cid else None
            c_name = c.class_name if c else "Global (All Classes)"
            if sid:
                s = SubjectMaster.query.get(sid)
                what = f"subject '{s.subject_name if s else sid}'"
            else:
                what = "all subjects" if scale_for == 'SUBJECT' else scale_for.replace('_', ' ').title()
            return (jsonify({"error": (
                f"'{c_name}' already has a Grade Scale ('{existing.scale_name}') for {what} "
                f"at {total_marks} total marks. Remove it there first.")}), 409)
    return None


def _check_academic_total_clash(academic_year, class_ids, ignore_ids):
    """Only one scale per class and year may be ticked 'Use for Academic Total'."""
    for cid in class_ids:
        if cid is None:
            continue
        q = GradeScale.query.filter_by(
            academic_year=academic_year, class_id=cid,
            use_for_academic_total=True, is_active=True)
        if ignore_ids:
            q = q.filter(~GradeScale.id.in_(list(ignore_ids)))
        other = q.first()
        if other:
            c = ClassMaster.query.get(cid)
            c_name = c.class_name if c else str(cid)
            return (jsonify({"error": (
                f"'{other.scale_name}' is already the Academic Total scale for '{c_name}'. "
                "Untick it there first.")}), 409)
    return None


def _create_rows(scale_name, description, location, branch, academic_year, total_marks,
                 scale_for, class_ids, subject_ids, details, use_for_academic_total=False):
    first_id = None
    for cid in class_ids:
        for sid in (subject_ids or [None]):
            new_scale = GradeScale(
                scale_name=scale_name, scale_description=description, location=location,
                branch=branch, academic_year=academic_year, total_marks=total_marks,
                class_id=cid, subject_id=sid, scale_for=scale_for, is_active=True,
                use_for_academic_total=use_for_academic_total
            )
            db.session.add(new_scale)
            db.session.flush()
            if first_id is None:
                first_id = new_scale.id
            for d in details:
                db.session.add(GradeScaleDetails(
                    grade_scale_id=new_scale.id, grade=d["grade"],
                    min_marks=d["min_marks"], max_marks=d["max_marks"],
                    description=d.get("description", ""), is_active=True
                ))
    return first_id


# ----------------------------------------------------------------- create
@grade_scale_bp.route("/api/grade-scales", methods=["POST"])
@token_required
def create_grade_scale(current_user):
    try:
        data = request.json
        if not data:
            return jsonify({"error": "No data provided"}), 400

        scale_name = (data.get("scale_name") or "").strip()
        location = data.get("location")
        branch = data.get("branch")
        academic_year = data.get("academic_year")
        description = data.get("scale_description")
        details = data.get("details", [])
        class_ids = data.get("class_ids", [])

        if not all([scale_name, location, academic_year, data.get("total_marks")]):
            return jsonify({"error": "Missing required fields (scale_name, location, academic_year, total_marks)"}), 400
        try:
            total_marks = int(data.get("total_marks"))
        except (TypeError, ValueError):
            return jsonify({"error": "total_marks must be an integer"}), 400

        scale_for, subject_ids, err = _parse_scope(data)
        if err:
            return jsonify({"error": err}), 400

        if not class_ids:
            class_ids = [None]

        err = _validate_details(details, total_marks)
        if err:
            return jsonify({"error": err}), 400

        # Same name in the same year + branch is not allowed (the list groups by name)
        dup = GradeScale.query.filter_by(
            scale_name=scale_name, academic_year=academic_year, branch=branch, is_active=True
        ).first()
        if dup:
            return jsonify({"error": f"A scale named '{scale_name}' already exists. Use a different name."}), 409

        clash = _check_clashes(academic_year, branch, total_marks, scale_for, class_ids, subject_ids, set())
        if clash:
            return clash

        use_total = bool(data.get("use_for_academic_total")) and scale_for == 'SUBJECT'
        if use_total:
            total_clash = _check_academic_total_clash(academic_year, class_ids, set())
            if total_clash:
                db.session.rollback()
                return total_clash

        first_id = _create_rows(scale_name, description, location, branch, academic_year,
                                total_marks, scale_for, class_ids, subject_ids, details,
                                use_for_academic_total=use_total)
        db.session.commit()
        return jsonify({"message": "Grade Scale created successfully", "id": first_id}), 201

    except IntegrityError:
        db.session.rollback()
        return jsonify({"error": "Duplicate entry or Invalid Data (Integrity Error)"}), 409
    except Exception as e:
        db.session.rollback()
        return jsonify({"error": str(e)}), 500


# -------------------------------------------------------------------- list
@grade_scale_bp.route("/api/grade-scales", methods=["GET"])
@token_required
def get_grade_scales(current_user):
    from helpers import scope_query
    try:
        academic_year = request.args.get("academic_year")

        query = GradeScale.query.filter_by(is_active=True)
        if academic_year:
            query = query.filter_by(academic_year=academic_year)

        location = request.args.get("location")
        if location:
            query = query.filter_by(location=location)

        s_id = getattr(g, 'school_id', None)
        if s_id is not None:
            query = query.filter((GradeScale.school_id == s_id) | (GradeScale.school_id.is_(None)))

        b_id = getattr(g, 'branch_id', None)
        if b_id is not None:
            query = query.filter((GradeScale.branch_id == b_id) | (GradeScale.branch_id.is_(None)))

        query = scope_query(query, GradeScale)
        scales = query.all()

        class_ids_needed = {s.class_id for s in scales if s.class_id}
        subject_ids_needed = {s.subject_id for s in scales if s.subject_id}
        class_map = {}
        if class_ids_needed:
            class_map = {c.id: c for c in ClassMaster.query.filter(ClassMaster.id.in_(class_ids_needed)).all()}
        subject_map = {}
        if subject_ids_needed:
            subject_map = {s.id: s for s in SubjectMaster.query.filter(SubjectMaster.id.in_(subject_ids_needed)).all()}

        grouped = {}
        for s in scales:
            key = (s.scale_name, s.academic_year, s.branch, s.location, s.total_marks, s.scale_for)
            if key not in grouped:
                grouped[key] = {
                    "id": s.id,
                    "scale_name": s.scale_name,
                    "scale_description": s.scale_description,
                    "academic_year": s.academic_year,
                    "branch": s.branch,
                    "location": s.location,
                    "total_marks": s.total_marks,
                    "scale_for": s.scale_for or 'SUBJECT',
                    "use_for_academic_total": bool(s.use_for_academic_total),
                    "class_ids": [],
                    "classes": [],
                    "subject_ids": [],
                    "subjects": [],
                    "created_at": to_local_time(s.created_at).isoformat() if s.created_at else None,
                    "updated_at": to_local_time(s.updated_at).isoformat() if s.updated_at else None,
                    "created_by": s.created_by,
                    "updated_by": s.updated_by
                }
            grp = grouped[key]
            if s.class_id and s.class_id not in grp["class_ids"]:
                grp["class_ids"].append(s.class_id)
                c = class_map.get(s.class_id)
                if c:
                    grp["classes"].append({"id": c.id, "class_name": c.class_name})
            if s.subject_id and s.subject_id not in grp["subject_ids"]:
                grp["subject_ids"].append(s.subject_id)
                sm = subject_map.get(s.subject_id)
                grp["subjects"].append({"id": s.subject_id, "subject_name": sm.subject_name if sm else str(s.subject_id)})

        return jsonify(list(grouped.values())), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------ one scale
@grade_scale_bp.route("/api/grade-scales/<int:id>", methods=["GET"])
@token_required
def get_grade_scale_details_route(current_user, id):
    try:
        scale = GradeScale.query.get(id)
        if not scale or not scale.is_active:
            return jsonify({"error": "Grade scale not found"}), 404

        related = _group_query(scale).filter_by(is_active=True).all()
        class_ids = sorted({s.class_id for s in related if s.class_id})
        subject_ids = sorted({s.subject_id for s in related if s.subject_id})

        details = GradeScaleDetails.query.filter_by(grade_scale_id=scale.id)\
            .order_by(GradeScaleDetails.min_marks.asc()).all()

        return jsonify({
            "id": scale.id,
            "scale_name": scale.scale_name,
            "scale_description": scale.scale_description,
            "academic_year": scale.academic_year,
            "branch": scale.branch,
            "location": scale.location,
            "total_marks": scale.total_marks,
            "scale_for": scale.scale_for or 'SUBJECT',
            "use_for_academic_total": bool(scale.use_for_academic_total),
            "class_ids": class_ids,
            "subject_ids": subject_ids,
            "details": [{
                "id": d.id, "grade": d.grade, "min_marks": d.min_marks,
                "max_marks": d.max_marks, "description": d.description
            } for d in details]
        }), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------- impact (warning)
@grade_scale_bp.route("/api/grade-scales/<int:id>/impact", methods=["GET"])
@token_required
def grade_scale_impact(current_user, id):
    """How many students have marks that this scale's grades are shown for."""
    try:
        from models import StudentMarks
        scale = GradeScale.query.get(id)
        if not scale or not scale.is_active:
            return jsonify({"error": "Grade scale not found"}), 404

        related = _group_query(scale).filter_by(is_active=True).all()
        class_ids = [s.class_id for s in related if s.class_id]
        subject_ids = [s.subject_id for s in related if s.subject_id]
        if not class_ids:
            return jsonify({"students": 0}), 200

        q = db.session.query(db.func.count(db.distinct(StudentMarks.student_id))).filter(
            StudentMarks.academic_year == scale.academic_year,
            StudentMarks.class_id.in_(class_ids)
        )
        if subject_ids:
            q = q.filter(StudentMarks.subject_id.in_(subject_ids))
        return jsonify({"students": int(q.scalar() or 0)}), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------ coverage
@grade_scale_bp.route("/api/grade-scales/coverage", methods=["GET"])
@token_required
def grade_scale_coverage(current_user):
    """Class / subject / max-marks combinations used in tests that have no grade scale."""
    try:
        from models import ClassTest, ClassTestSubject
        from grading import build_scales, find_scale

        academic_year = request.args.get("academic_year")
        branch = request.args.get("branch")
        if not academic_year or not branch:
            return jsonify({"error": "academic_year and branch are required"}), 400

        used = db.session.query(
            ClassTest.class_id, ClassTestSubject.subject_id, ClassTestSubject.max_marks,
            SubjectMaster.subject_name
        ).join(ClassTestSubject, ClassTestSubject.class_test_id == ClassTest.id)\
         .join(SubjectMaster, SubjectMaster.id == ClassTestSubject.subject_id)\
         .filter(ClassTest.academic_year == academic_year, ClassTest.branch == branch,
                 ClassTest.status == True).distinct().all()

        rows = db.session.query(
            GradeScale.id, GradeScale.class_id, GradeScale.total_marks, GradeScale.subject_id,
            GradeScale.scale_for, GradeScaleDetails.grade, GradeScaleDetails.min_marks,
            GradeScaleDetails.max_marks
        ).join(GradeScaleDetails, GradeScaleDetails.grade_scale_id == GradeScale.id).filter(
            GradeScale.academic_year == academic_year,
            GradeScale.is_active == True,
            GradeScaleDetails.is_active == True,
            GradeScale.class_id.isnot(None)
        ).all()

        by_class = {}
        for r in rows:
            d = r._asdict()
            by_class.setdefault(d['class_id'], []).append(d)
        scales_by_class = {cid: build_scales(lst) for cid, lst in by_class.items()}

        class_names = {c.id: c.class_name for c in ClassMaster.query.all()}
        missing = []
        for class_id, subject_id, max_marks, subject_name in used:
            scale = find_scale(scales_by_class.get(class_id, []), max_marks, subject_id=subject_id)
            if scale is None:
                missing.append({
                    "class_id": class_id,
                    "class_name": class_names.get(class_id, str(class_id)),
                    "subject_id": subject_id,
                    "subject_name": subject_name,
                    "max_marks": max_marks
                })
        missing.sort(key=lambda m: (m["class_name"], m["max_marks"], m["subject_name"]))
        return jsonify({"missing": missing}), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------------ update
@grade_scale_bp.route("/api/grade-scales/<int:id>", methods=["PUT"])
@token_required
def update_grade_scale(current_user, id):
    try:
        scale = GradeScale.query.get(id)
        if not scale or not scale.is_active:
            return jsonify({"error": "Grade scale not found"}), 404

        data = request.json
        if not data:
            return jsonify({"error": "No data"}), 400

        related = _group_query(scale).all()
        related_ids = {r.id for r in related}

        scale_name = (data.get("scale_name") or scale.scale_name).strip()
        description = data.get("scale_description", scale.scale_description)
        try:
            total_marks = int(data.get("total_marks", scale.total_marks))
        except (TypeError, ValueError):
            return jsonify({"error": "total_marks must be an integer"}), 400

        scale_for, subject_ids, err = _parse_scope(data)
        if err:
            return jsonify({"error": err}), 400

        class_ids = data.get("class_ids", []) or [None]

        new_details = data.get("details", [])
        if not new_details:
            return jsonify({"error": "At least one grade range is required"}), 400
        err = _validate_details(new_details, total_marks)
        if err:
            return jsonify({"error": err}), 400

        dup = GradeScale.query.filter(
            GradeScale.scale_name == scale_name,
            GradeScale.academic_year == scale.academic_year,
            GradeScale.branch == scale.branch,
            GradeScale.is_active == True,
            ~GradeScale.id.in_(related_ids)
        ).first()
        if dup:
            return jsonify({"error": f"A scale named '{scale_name}' already exists. Use a different name."}), 409

        clash = _check_clashes(scale.academic_year, scale.branch, total_marks, scale_for,
                               class_ids, subject_ids, related_ids)
        if clash:
            db.session.rollback()
            return clash

        use_total = bool(data.get("use_for_academic_total")) and scale_for == 'SUBJECT'
        if use_total:
            total_clash = _check_academic_total_clash(scale.academic_year, class_ids, related_ids)
            if total_clash:
                db.session.rollback()
                return total_clash

        # All checks passed: replace the whole group
        for rs in related:
            db.session.delete(rs)
        db.session.flush()

        _create_rows(scale_name, description, scale.location, scale.branch, scale.academic_year,
                     total_marks, scale_for, class_ids, subject_ids, new_details,
                     use_for_academic_total=use_total)
        db.session.commit()
        return jsonify({"message": "Updated successfully"}), 200

    except IntegrityError:
        db.session.rollback()
        return jsonify({"error": "Duplicate entry or range conflict"}), 409
    except Exception as e:
        db.session.rollback()
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------------ delete
@grade_scale_bp.route("/api/grade-scales/<int:id>", methods=["DELETE"])
@token_required
def delete_grade_scale(current_user, id):
    try:
        scale = GradeScale.query.get(id)
        if not scale:
            return jsonify({"error": "Grade scale not found"}), 404

        related = _group_query(scale).filter_by(location=scale.location, is_active=True).all()

        if any(rs.class_id is not None for rs in related):
            return jsonify({"error": "Cannot delete a Grade Scale that is currently assigned to classes. Please edit the scale and unassign all classes first."}), 400

        for rs in related:
            rs.is_active = False

        db.session.commit()
        return jsonify({"message": "Grade Scale deleted (soft)"}), 200

    except Exception as e:
        db.session.rollback()
        return jsonify({"error": str(e)}), 500