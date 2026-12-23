"""Shared grade lookup: subject exception first, then class default."""

TOTAL_LABELS = {
    'ACADEMIC_TOTAL': 'Academic Total',
    'DEENIYATH_TOTAL': 'Deeniyath Total',
    'NON_SCHOLASTIC_TOTAL': 'Non-Scholastic Total',
    'HIFZ_TOTAL': 'Hifz Total',
}


def build_scales(rows):
    """rows: dicts with id, total_marks, subject_id, scale_for, grade,
    min_marks, max_marks (and optionally scale_subject_name)."""
    scales = {}
    for r in rows:
        sc = scales.setdefault(r['id'], {
            'id': r['id'],
            'total_marks': r['total_marks'],
            'subject_id': r.get('subject_id'),
            'scale_for': r.get('scale_for') or 'SUBJECT',
            'subject_name': r.get('scale_subject_name'),
            'details': [],
        })
        sc['details'].append({'grade': r['grade'], 'min': r['min_marks'], 'max': r['max_marks']})
    for sc in scales.values():
        sc['details'].sort(key=lambda d: d['min'])
    return list(scales.values())


def find_scale(scales, max_marks, subject_id=None, scale_for='SUBJECT'):
    if max_marks is None:
        return None
    max_marks = int(round(float(max_marks)))

    if scale_for != 'SUBJECT':
        for sc in scales:
            if sc['scale_for'] == scale_for and sc['total_marks'] == max_marks:
                return sc
        subject_id = None  # no group-total scale: fall back to the class default

    if subject_id is not None:
        for sc in scales:
            if (sc['scale_for'] == 'SUBJECT' and sc['subject_id'] == int(subject_id)
                    and sc['total_marks'] == max_marks):
                return sc

    for sc in scales:
        if (sc['scale_for'] == 'SUBJECT' and sc['subject_id'] is None
                and sc['total_marks'] == max_marks):
            return sc
    return None


def grade_for(scale, marks):
    if not scale or marks is None:
        return '-'
    marks = float(marks)
    for d in scale['details']:
        if d['min'] <= marks <= d['max']:
            return d['grade']
    return '-'