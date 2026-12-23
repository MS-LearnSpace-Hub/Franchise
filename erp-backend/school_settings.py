"""Per-school feature settings: Hifz switch, subject categories, admission categories.

A school only sees the categories it has chosen. NULL in the database means
"not chosen yet", which resolves to the defaults below so existing schools
behave exactly as before.

Besides the built-in categories a school may create its own (for example
"Languages" or "Co-Curricular"). Those belong to that school only.
"""

# Built-in categories. Each has its own section on the report cards.
ALL_SUBJECT_CATEGORIES = ['Academic', 'Deeniyath', 'Non-Scholastic', 'Hifz']
MAX_SUBJECT_CATEGORIES = 15
MAX_CATEGORY_NAME_LENGTH = 30
_BUILTIN_BY_LOWER = {c.lower(): c for c in ALL_SUBJECT_CATEGORIES}


def canonical_category(name):
    """Built-in names keep their exact spelling whatever case was typed."""
    text = ' '.join(str(name or '').split())
    return _BUILTIN_BY_LOWER.get(text.lower(), text)


def is_custom_category(name):
    text = canonical_category(name)
    return bool(text) and text not in ALL_SUBJECT_CATEGORIES


def category_name_error(name):
    if not name:
        return "Category name is required."
    if len(name) > MAX_CATEGORY_NAME_LENGTH:
        return f"Category name '{name}' is too long (maximum {MAX_CATEGORY_NAME_LENGTH} characters)."
    if not name[0].isalnum() or not all(ch.isalnum() or ch in " &+-/.()" for ch in name):
        return f"Category name '{name}' may only have letters, numbers, spaces and & + - / . ( )"
    return None
DEFAULT_SUBJECT_CATEGORIES = ['Deeniyath', 'Academic', 'Non-Scholastic']
DEFAULT_ADMISSION_CATEGORIES = ['Regular', 'Day-Scholar']
HIFZ_ADMISSION_CATEGORIES = ['Hifz', 'Hifz+Nazira']


def _split(value):
    seen, out = set(), []
    for part in (value or '').split(','):
        item = part.strip()
        if item and item.lower() not in seen:
            seen.add(item.lower())
            out.append(item)
    return out


def subject_categories_for(school):
    chosen = [canonical_category(c) for c in _split(getattr(school, 'subject_categories', None))]
    chosen = [c for c in chosen if category_name_error(c) is None]
    if not chosen:
        chosen = list(DEFAULT_SUBJECT_CATEGORIES)
    # The Hifz category belongs to the Hifz switch, whatever was typed.
    hifz_on = bool(getattr(school, 'hifz_enabled', False))
    chosen = [c for c in chosen if c != 'Hifz']
    if hifz_on:
        chosen.append('Hifz')
    return chosen


def admission_categories_for(school):
    chosen = _split(getattr(school, 'admission_categories', None))
    if not chosen:
        chosen = list(HIFZ_ADMISSION_CATEGORIES if getattr(school, 'hifz_enabled', False) else DEFAULT_ADMISSION_CATEGORIES)
    return chosen


def school_settings_dict(school):
    if school is None:
        return {
            'school_id': None,
            'hifz_enabled': False,
            'subject_categories': list(DEFAULT_SUBJECT_CATEGORIES),
            'admission_categories': list(DEFAULT_ADMISSION_CATEGORIES),
        }
    return {
        'school_id': school.id,
        'hifz_enabled': bool(school.hifz_enabled),
        'subject_categories': subject_categories_for(school),
        'admission_categories': admission_categories_for(school),
    }


def clean_subject_categories(value):
    """Validate input from School Management. Returns (stored_string_or_None, error)."""
    items = value if isinstance(value, list) else _split(value)
    items = _split(','.join(canonical_category(i) for i in items if str(i).strip()))
    for item in items:
        error = category_name_error(item)
        if error:
            return None, error
    if len(items) > MAX_SUBJECT_CATEGORIES:
        return None, f"A school can have at most {MAX_SUBJECT_CATEGORIES} subject categories."
    stored = ','.join(items) or None
    if stored and len(stored) > 500:
        return None, "Too many subject categories."
    return stored, None


def subject_type_allowed(school, value):
    """A subject may use a built-in category or one of its own school's categories."""
    name = canonical_category(value)
    if name in ALL_SUBJECT_CATEGORIES:
        return True
    return school is not None and name in subject_categories_for(school)


def clean_admission_categories(value):
    items = value if isinstance(value, list) else _split(value)
    items = _split(','.join(str(i) for i in items))
    if any(len(i) > 50 for i in items):
        return None, "Admission category names must be 50 characters or fewer."
    stored = ','.join(items) or None
    if stored and len(stored) > 500:
        return None, "Too many admission categories."
    return stored, None
