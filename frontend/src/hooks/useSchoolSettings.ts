import { useEffect, useState } from 'react';
import api from '../api';
import { setNavFeature } from '../navigation';

/**
 * Per-school feature switches, from GET /school-settings.
 *
 *  - hifzEnabled          Hifz Academic + Hifz Rewards are shown only when true
 *  - subjectCategories    the subject categories this school uses
 *  - admissionCategories  the admission categories this school uses
 *
 * The values belong to the school currently selected in the header. Changing
 * school reloads the page, so one fetch per page load (per school id) is enough.
 */
export interface SchoolSettings {
  schoolId: number | null;
  hifzEnabled: boolean;
  subjectCategories: string[];
  admissionCategories: string[];
  loaded: boolean;
}

const DEFAULTS: SchoolSettings = {
  schoolId: null,
  hifzEnabled: false,
  subjectCategories: ['Deeniyath', 'Academic', 'Non-Scholastic'],
  admissionCategories: ['Regular', 'Day-Scholar'],
  loaded: false,
};

let cacheKey: string | null = null;
let cached: SchoolSettings | null = null;
let pending: Promise<SchoolSettings> | null = null;
const listeners = new Set<(s: SchoolSettings) => void>();

const currentKey = () =>
  `${localStorage.getItem('currentSchoolId') || ''}|${localStorage.getItem('token') ? 'in' : 'out'}`;

const load = (): Promise<SchoolSettings> => {
  const key = currentKey();
  if (cached && cacheKey === key) return Promise.resolve(cached);
  if (pending && cacheKey === key) return pending;
  cacheKey = key;
  cached = null;
  pending = api
    .get('/school-settings')
    .then((res) => {
      const d = res.data || {};
      const next: SchoolSettings = {
        schoolId: d.school_id ?? null,
        hifzEnabled: !!d.hifz_enabled,
        subjectCategories: Array.isArray(d.subject_categories) && d.subject_categories.length
          ? d.subject_categories
          : DEFAULTS.subjectCategories,
        admissionCategories: Array.isArray(d.admission_categories) && d.admission_categories.length
          ? d.admission_categories
          : DEFAULTS.admissionCategories,
        loaded: true,
      };
      cached = next;
      setNavFeature('hifz', next.hifzEnabled);
      return next;
    })
    .catch(() => {
      // On failure keep the safe defaults (Hifz hidden) and allow a retry later.
      pending = null;
      return { ...DEFAULTS, loaded: true };
    });
  return pending;
};

/** Forget the cached settings (call after saving a school in School Management). */
export const refreshSchoolSettings = (): void => {
  cached = null;
  pending = null;
  cacheKey = null;
  load().then((s) => listeners.forEach((fn) => fn(s)));
};

export const useSchoolSettings = (): SchoolSettings => {
  const [settings, setSettings] = useState<SchoolSettings>(() =>
    cached && cacheKey === currentKey() ? cached : DEFAULTS
  );

  useEffect(() => {
    let alive = true;
    const apply = (s: SchoolSettings) => { if (alive) setSettings(s); };
    load().then(apply);
    listeners.add(apply);
    return () => {
      alive = false;
      listeners.delete(apply);
    };
  }, []);

  return settings;
};

export default useSchoolSettings;
