import React, { useEffect, useState, useCallback } from "react";
import { CalendarClock, Trash2, Plus, Copy, Check, X, Printer } from "lucide-react";
import api from "../api";
import { useAuth } from "../contexts/AuthContext";
import { Alert, EmptyState, LoadingState } from "../ui";

/* =========================================================================
   Timetable Module — single-file implementation
   Sub-views (all in this file, per request):
     - Subject Teacher Assignment  (master: subject -> teacher per section)
     - Timetable Builder           (day-wise periods/breaks per section)
     - View Timetable              (read-only weekly grid)
     - My Timetable                (teacher's own schedule)
   ========================================================================= */

const DAYS: { code: string; label: string }[] = [
  { code: "MON", label: "Monday" },
  { code: "TUE", label: "Tuesday" },
  { code: "WED", label: "Wednesday" },
  { code: "THU", label: "Thursday" },
  { code: "FRI", label: "Friday" },
  { code: "SAT", label: "Saturday" },
];

const SLOT_TYPES = ["PERIOD", "BREAK", "LUNCH", "ASSEMBLY"] as const;
type SlotType = typeof SLOT_TYPES[number];

function formatTime12h(t: string): string {
  if (!t) return "";
  const [hStr, mStr] = t.split(":");
  let h = parseInt(hStr, 10);
  const m = mStr || "00";
  const suffix = h >= 12 ? "PM" : "AM";
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${m} ${suffix}`;
}

interface Option { id: number | string; name: string; }
interface BranchOption extends Option { branch_name: string; }
interface SubjectOption { id: number; subject_name: string; }
interface TeacherOption { id: number; name: string; designation?: string | null; }

interface SlotRow {
  id?: number;
  slot_order: number;
  slot_type: SlotType;
  label: string;
  start_time: string; // "HH:MM"
  end_time: string;
  subject_id: number | null;
  teacher_id: number | null;
  room: string;
}

/* -------------------------------------------------------------------------
   Small shared UI bits
   ------------------------------------------------------------------------- */

/** Branch / Class / Section / Academic Year selector shared across sub-views */
const ContextBar: React.FC<{
  branches: BranchOption[]; classes: Option[]; sections: Option[]; academicYears: Option[];
  branchId: string; classId: string; sectionId: string; yearId: string;
  onBranch: (v: string) => void; onClass: (v: string) => void; onSection: (v: string) => void; onYear: (v: string) => void;
  showSection?: boolean;
}> = ({ branches, classes, sections, academicYears, branchId, classId, sectionId, yearId, onBranch, onClass, onSection, onYear, showSection = true }) => {
  const cls = "select";
  return (
    <div className={`card mb-4 grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 ${showSection ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
      <div>
        <label htmlFor="tt-ctx-branch" className="label">Branch</label>
        <select id="tt-ctx-branch" className={cls} value={branchId} onChange={(e) => onBranch(e.target.value)}>
          <option value="">Select Branch</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.branch_name}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="tt-ctx-class" className="label">Class</label>
        <select id="tt-ctx-class" className={cls} value={classId} onChange={(e) => onClass(e.target.value)}>
          <option value="">Select Class</option>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      {showSection && (
        <div>
          <label htmlFor="tt-ctx-section" className="label">Section</label>
          <select id="tt-ctx-section" className={cls} value={sectionId} onChange={(e) => onSection(e.target.value)} disabled={!classId}>
            <option value="">Select Section</option>
            {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      )}
      <div>
        <label htmlFor="tt-ctx-year" className="label">Academic Year</label>
        <select id="tt-ctx-year" className={cls} value={yearId} onChange={(e) => onYear(e.target.value)}>
          <option value="">Select Year</option>
          {academicYears.map((y) => <option key={y.id} value={y.name}>{y.name}</option>)}
        </select>
      </div>
    </div>
  );
};

/** Shared hook: loads Branches / Classes / Academic Years, and Sections/Subjects/Teachers dependently */
function useTimetableContext() {
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [classes, setClasses] = useState<Option[]>([]);
  const [academicYears, setAcademicYears] = useState<Option[]>([]);
  const [sections, setSections] = useState<Option[]>([]);
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [teachers, setTeachers] = useState<TeacherOption[]>([]);

  const [branchId, setBranchId] = useState("");
  const [classId, setClassId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [yearName, setYearName] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const storedBranch = localStorage.getItem("currentBranchId") || "";
        const storedYear = localStorage.getItem("academicYear") || "";

        const [resBranches, resClasses, resYears] = await Promise.all([
          api.get("/branches"),
          api.get("/classes"),
          api.get("/org/academic-years"),
        ]);

        const branchList = (resBranches.data.branches || []).map((b: any) => ({
          id: b.id, name: b.branch_name, branch_name: b.branch_name,
        }));
        setBranches(branchList);

        const classList = resClasses.data.classes || resClasses.data || [];
        setClasses(classList.map((c: any) => ({ id: c.id, name: c.class_name })));

        const yearList = resYears.data.academic_years || resYears.data || [];
        setAcademicYears(yearList.map((y: any) => ({ id: y.id, name: y.name })));

        if (storedBranch && branchList.some((b: any) => String(b.id) === String(storedBranch))) {
          setBranchId(String(storedBranch));
        } else if (branchList.length) {
          setBranchId(String(branchList[0].id));
        }

        if (storedYear && yearList.some((y: any) => y.name === storedYear)) {
          setYearName(storedYear);
        } else if (yearList.length) {
          setYearName(yearList[0].name);
        }
      } catch (e) {
        console.error("Timetable: failed to load base context", e);
      }
    })();
  }, []);

  // Sections depend on class + branch + year
  useEffect(() => {
    setSectionId("");
    setSections([]);
    if (!classId || !branchId || !yearName) return;
    api.get("/timetable/lookups/sections", { params: { class_id: classId, branch_id: branchId, academic_year: yearName } })
      .then((res) => setSections((res.data.sections || []).map((s: any) => ({ id: s.id, name: s.section_name }))))
      .catch((e) => console.error(e));
  }, [classId, branchId, yearName]);

  // Subjects depend on class + branch + year
  useEffect(() => {
    setSubjects([]);
    if (!classId || !branchId || !yearName) return;
    api.get("/timetable/lookups/subjects", { params: { class_id: classId, branch_id: branchId, academic_year: yearName } })
      .then((res) => setSubjects(res.data.subjects || []))
      .catch((e) => console.error(e));
  }, [classId, branchId, yearName]);

  // Teachers depend on branch only
  useEffect(() => {
    setTeachers([]);
    if (!branchId) return;
    api.get("/timetable/lookups/teachers", { params: { branch_id: branchId } })
      .then((res) => setTeachers(res.data.teachers || []))
      .catch((e) => console.error(e));
  }, [branchId]);

  return {
    branches, classes, academicYears, sections, subjects, teachers,
    branchId, setBranchId, classId, setClassId, sectionId, setSectionId, yearName, setYearName,
  };
}

/* -------------------------------------------------------------------------
   Sub-view: Subject -> Teacher Assignment
   ------------------------------------------------------------------------- */

const SubjectTeacherAssignmentView: React.FC<{ canWrite: boolean }> = ({ canWrite }) => {
  const ctx = useTimetableContext();
  const [rows, setRows] = useState<{ subject_id: number; subject_name: string; teacher_id: number | null }[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const ready = ctx.branchId && ctx.classId && ctx.sectionId && ctx.yearName;

  const load = useCallback(async () => {
    if (!ready) { setRows([]); return; }
    setLoading(true);
    try {
      const res = await api.get("/timetable/subject-teacher", {
        params: { class_id: ctx.classId, section_id: ctx.sectionId, branch_id: ctx.branchId, academic_year: ctx.yearName },
      });
      setRows(res.data.assignments || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [ready, ctx.classId, ctx.sectionId, ctx.branchId, ctx.yearName]);

  useEffect(() => { load(); }, [load]);

  const updateTeacher = (subjectId: number, teacherId: number | null) => {
    setRows((prev) => prev.map((r) => (r.subject_id === subjectId ? { ...r, teacher_id: teacherId } : r)));
  };

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      await api.post("/timetable/subject-teacher", {
        class_id: ctx.classId, section_id: ctx.sectionId, branch_id: ctx.branchId, academic_year: ctx.yearName,
        assignments: rows.map((r) => ({ subject_id: r.subject_id, teacher_id: r.teacher_id })),
      });
      setMessage("Saved.");
      load();
    } catch (e: any) {
      setMessage(e?.response?.data?.error || "Failed to save.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <ContextBar
        branches={ctx.branches} classes={ctx.classes} sections={ctx.sections} academicYears={ctx.academicYears}
        branchId={ctx.branchId} classId={ctx.classId} sectionId={ctx.sectionId} yearId={ctx.yearName}
        onBranch={ctx.setBranchId} onClass={ctx.setClassId} onSection={ctx.setSectionId} onYear={ctx.setYearName}
      />

      {!ready && (
        <div className="card">
          <EmptyState title="Select Branch, Class, Section and Academic Year to continue." icon={<CalendarClock className="h-6 w-6" />} />
        </div>
      )}

      {ready && (
        <div className="space-y-3">
          <div className="table-wrap">
          <table className="data-table table-stack">
            <thead>
              <tr>
                <th>Subject</th>
                <th>Teacher</th>
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={2}><LoadingState className="w-full py-6" /></td></tr>}
              {!loading && rows.length === 0 && (
                <tr><td colSpan={2}><EmptyState className="w-full py-8" title="No subjects assigned to this class yet." /></td></tr>
              )}
              {rows.map((r) => (
                <tr key={r.subject_id}>
                  <td data-label="Subject" data-primary className="font-medium">{r.subject_name}</td>
                  <td data-label="Teacher">
                    <select
                      className="select w-full sm:max-w-xs"
                      aria-label={`Teacher for ${r.subject_name}`}
                      value={r.teacher_id ?? ""}
                      disabled={!canWrite}
                      onChange={(e) => updateTeacher(r.subject_id, e.target.value ? Number(e.target.value) : null)}
                    >
                      <option value="">-- Unassigned --</option>
                      {ctx.teachers.map((t) => <option key={t.id} value={t.id}>{t.name}{t.designation ? ` (${t.designation})` : ""}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>

          {canWrite && rows.length > 0 && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
              <button type="button" onClick={save} disabled={saving} className="btn btn-primary w-full sm:w-auto">
                {saving ? "Saving..." : "Save Assignments"}
              </button>
              {message && <span role="status" className="text-sm text-neutral-600">{message}</span>}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------
   Sub-view: Timetable Builder (day-wise periods & breaks)
   ------------------------------------------------------------------------- */

const emptySlot = (order: number): SlotRow => ({
  slot_order: order, slot_type: "PERIOD", label: "", start_time: "", end_time: "",
  subject_id: null, teacher_id: null, room: "",
});

const TimetableBuilderView: React.FC<{ canWrite: boolean }> = ({ canWrite }) => {
  const ctx = useTimetableContext();
  const [day, setDay] = useState("MON");
  const [isWorkingDay, setIsWorkingDay] = useState(true);
  const [slots, setSlots] = useState<SlotRow[]>([]);
  const [subjectTeacherMap, setSubjectTeacherMap] = useState<Record<number, number | null>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [copyTargets, setCopyTargets] = useState<Set<string>>(new Set());
  const [coverage, setCoverage] = useState<{class_id:number; class_name:string; section_id:number; section_name:string; has_structure:boolean}[]>([]);
  const [copySectionTargets, setCopySectionTargets] = useState<Set<string>>(new Set());
  const [showDaysPanel, setShowDaysPanel] = useState(false);
  const [showSectionsPanel, setShowSectionsPanel] = useState(false);

  const ready = ctx.branchId && ctx.classId && ctx.sectionId && ctx.yearName;

  const loadDay = useCallback(async () => {
    if (!ready) { setSlots([]); return; }
    setLoading(true);
    setConflicts([]);
    try {
      const res = await api.get("/timetable/day-structure", {
        params: { class_id: ctx.classId, section_id: ctx.sectionId, branch_id: ctx.branchId, academic_year: ctx.yearName, day_of_week: day },
      });
      setIsWorkingDay(res.data.is_working_day ?? true);
      setSlots((res.data.slots || []).map((s: any) => ({
        id: s.id, slot_order: s.slot_order, slot_type: s.slot_type, label: s.label || "",
        start_time: s.start_time || "", end_time: s.end_time || "",
        subject_id: s.subject_id, teacher_id: s.teacher_id, room: s.room || "",
      })));
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [ready, ctx.classId, ctx.sectionId, ctx.branchId, ctx.yearName, day]);

  useEffect(() => { loadDay(); }, [loadDay]);

  // Load the subject->teacher master so period rows can auto-fill the teacher
  useEffect(() => {
    if (!ready) { setSubjectTeacherMap({}); return; }
    api.get("/timetable/subject-teacher", {
      params: { class_id: ctx.classId, section_id: ctx.sectionId, branch_id: ctx.branchId, academic_year: ctx.yearName },
    }).then((res) => {
      const map: Record<number, number | null> = {};
      (res.data.assignments || []).forEach((a: any) => { map[a.subject_id] = a.teacher_id; });
      setSubjectTeacherMap(map);
    }).catch((e) => console.error(e));
  }, [ready, ctx.classId, ctx.sectionId, ctx.branchId, ctx.yearName]);

  const addSlot = () => setSlots((prev) => [...prev, emptySlot(prev.length + 1)]);

  const removeSlot = (idx: number) =>
    setSlots((prev) => prev.filter((_, i) => i !== idx).map((s, i) => ({ ...s, slot_order: i + 1 })));

  const updateSlot = (idx: number, patch: Partial<SlotRow>) =>
    setSlots((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));

  const onSubjectChange = (idx: number, subjectId: number | null) => {
    const autoTeacher = subjectId ? (subjectTeacherMap[subjectId] ?? null) : null;
    updateSlot(idx, { subject_id: subjectId, teacher_id: autoTeacher });
  };

  const save = async (force = false) => {
    setSaving(true);
    setMessage(null);
    setConflicts([]);
    try {
      await api.post("/timetable/day-structure", {
        class_id: ctx.classId, section_id: ctx.sectionId, branch_id: ctx.branchId, academic_year: ctx.yearName,
        day_of_week: day, is_working_day: isWorkingDay, force,
        slots: slots.map((s) => ({
          slot_order: s.slot_order, slot_type: s.slot_type, label: s.label,
          start_time: s.start_time, end_time: s.end_time,
          subject_id: s.slot_type === "PERIOD" ? s.subject_id : null,
          teacher_id: s.slot_type === "PERIOD" ? s.teacher_id : null,
          room: s.room,
        })),
      });
      setMessage("Day saved.");
      loadDay();
    } catch (e: any) {
      if (e?.response?.status === 409) {
        setConflicts(e.response.data.conflicts || ["Scheduling conflict detected."]);
      } else {
        setMessage(e?.response?.data?.error || "Failed to save.");
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleCopyTarget = (dow: string) => {
    setCopyTargets((prev) => {
      const next = new Set(prev);
      next.has(dow) ? next.delete(dow) : next.add(dow);
      return next;
    });
  };

  const loadCoverage = async () => {
  try {
    const res = await api.get("/timetable/day-structure/coverage", {
      params: { branch_id: ctx.branchId, academic_year: ctx.yearName },
    });
    setCoverage(res.data.items || []);
  } catch {
    setCoverage([]);
  }
};

  const openDaysPanel = () => {
    setShowSectionsPanel(false);
    setShowDaysPanel((v) => !v);
  };

  const openSectionsPanel = () => {
    setShowDaysPanel(false);
    setShowSectionsPanel((v) => {
      const next = !v;
      if (next) loadCoverage();
      return next;
    });
  };

  const copyToOtherDays = async () => {
    if (copyTargets.size === 0) return;
    try {
      await api.post("/timetable/day-structure/copy", {
        source: { class_id: ctx.classId, section_id: ctx.sectionId, branch_id: ctx.branchId, academic_year: ctx.yearName, day_of_week: day },
        targets: Array.from(copyTargets).map((dow) => ({ day_of_week: dow })),
        overwrite: false,
      });
      setMessage(`Copied to ${copyTargets.size} day(s).`);
      setCopyTargets(new Set());
      setShowDaysPanel(false);
      loadDay();
    } catch (e: any) {
      setMessage(e?.response?.data?.error || "Copy failed.");
    }
  };

  const copyToOtherSections = async () => {
    if (copySectionTargets.size === 0) return;
    const targets = Array.from(copySectionTargets).map((key) => {
      const [classId, sectionId] = key.split(":");
      return { class_id: Number(classId), section_id: Number(sectionId) };
    });
    try {
      const res = await api.post("/timetable/day-structure/copy-week", {
        source: { class_id: ctx.classId, section_id: ctx.sectionId, branch_id: ctx.branchId, academic_year: ctx.yearName },
        targets,
      });
      const { copied, skipped } = res.data;
      setMessage(`Copied full week to ${copied.length} class/section(s).${skipped.length ? ` Skipped ${skipped.length} (already had data).` : ""}`);
      setCopySectionTargets(new Set());
      setShowSectionsPanel(false);
    } catch (e: any) {
      setMessage(e?.response?.data?.error || "Copy failed.");
    }
  };

  return (
    <div>
      <ContextBar
        branches={ctx.branches} classes={ctx.classes} sections={ctx.sections} academicYears={ctx.academicYears}
        branchId={ctx.branchId} classId={ctx.classId} sectionId={ctx.sectionId} yearId={ctx.yearName}
        onBranch={ctx.setBranchId} onClass={ctx.setClassId} onSection={ctx.setSectionId} onYear={ctx.setYearName}
      />

      {!ready && (
        <div className="card">
          <EmptyState title="Select Branch, Class, Section and Academic Year to continue." icon={<CalendarClock className="h-6 w-6" />} />
        </div>
      )}

      {ready && (
        <>
          {/* Day tabs */}
          <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Day of week">
            {DAYS.map((d) => (
              <button
                type="button"
                key={d.code}
                onClick={() => setDay(d.code)}
                aria-pressed={day === d.code}
                className={`btn btn-sm rounded-full ${day === d.code ? "btn-primary" : "btn-secondary"}`}
              >
                {d.label}
              </button>
            ))}
          </div>

          <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex min-h-[2.25rem] items-center gap-2 text-sm text-neutral-800">
              <input type="checkbox" checked={isWorkingDay} disabled={!canWrite}
                onChange={(e) => setIsWorkingDay(e.target.checked)} />
              This is a working day
            </label>

            {canWrite && (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative">
                  <button type="button" onClick={openDaysPanel} aria-expanded={showDaysPanel} className="btn btn-secondary btn-sm w-full sm:w-auto">
                    <Copy size={13} aria-hidden="true" /> Copy to Other Days
                  </button>
                  {showDaysPanel && (
                    <div className="absolute left-0 right-0 z-40 mt-1 rounded-lg border border-neutral-200 bg-white p-3 shadow-lg sm:left-auto sm:w-56">
                      <div className="mb-1 text-xs font-semibold text-neutral-500">Select days ({day} stays as source)</div>
                      {DAYS.filter((d) => d.code !== day).map((d) => (
                        <label key={d.code} className="flex items-center gap-2 py-1.5 text-[13px] text-neutral-800">
                          <input type="checkbox" checked={copyTargets.has(d.code)} onChange={() => toggleCopyTarget(d.code)} />
                          {d.label}
                        </label>
                      ))}
                      <button type="button" onClick={copyToOtherDays} className="btn btn-primary btn-sm mt-2 w-full">Copy</button>
                    </div>
                  )}
                </div>

                <div className="relative">
                  <button type="button" onClick={openSectionsPanel} aria-expanded={showSectionsPanel} className="btn btn-secondary btn-sm w-full sm:w-auto">
                    <Copy size={13} aria-hidden="true" /> Copy to Classes/Sections
                  </button>
                  {showSectionsPanel && (
                    <div className="absolute left-0 right-0 z-40 mt-1 max-h-[min(24rem,60dvh)] overflow-y-auto rounded-lg border border-neutral-200 bg-white p-3 shadow-lg sm:left-auto sm:w-64">
                      <div className="mb-1 text-xs font-semibold text-neutral-500">Copies the full week (all days built so far). Times &amp; periods only — subject/teacher not included.</div>
                      {coverage.filter((c) => !c.has_structure).length === 0 && (
                        <div className="py-1 text-xs text-neutral-500">All sections already have a timetable.</div>
                      )}
                      {coverage.filter((c) => !c.has_structure).map((c) => {
                        const key = `${c.class_id}:${c.section_id}`;
                        return (
                          <label key={key} className="flex items-center gap-2 py-1.5 text-[13px] text-neutral-800">
                            <input type="checkbox" checked={copySectionTargets.has(key)}
                              onChange={() => setCopySectionTargets((prev) => {
                                const next = new Set(prev);
                                next.has(key) ? next.delete(key) : next.add(key);
                                return next;
                              })} />
                            {c.class_name} - {c.section_name}
                          </label>
                        );
                      })}
                      <button type="button" onClick={copyToOtherSections} className="btn btn-primary btn-sm mt-2 w-full">Copy</button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {isWorkingDay && (
            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
              <table className="data-table table-compact min-w-[900px]">
                <thead>
                  <tr>
                    <th className="w-12">#</th>
                    <th className="w-28">Type</th>
                    <th className="w-32">Label</th>
                    <th className="w-28">Start</th>
                    <th className="w-28">End</th>
                    <th>Subject</th>
                    <th>Teacher</th>
                    <th className="w-24">Room</th>
                    {canWrite && <th className="w-10"><span className="sr-only">Actions</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {loading && <tr><td colSpan={9}><LoadingState className="py-6" /></td></tr>}
                  {!loading && slots.length === 0 && (
                    <tr><td colSpan={9}><EmptyState className="py-8" title={<>No slots defined for {DAYS.find(d => d.code === day)?.label} yet.</>} /></td></tr>
                  )}
                  {slots.map((s, idx) => (
                    <tr key={idx}>
                      <td>{s.slot_order}</td>
                      <td>
                        <select className="select input-sm input-compact" aria-label={`Slot ${s.slot_order} type`} value={s.slot_type} disabled={!canWrite}
                          onChange={(e) => updateSlot(idx, { slot_type: e.target.value as SlotType, subject_id: null, teacher_id: null })}>
                          {SLOT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                        </select>
                      </td>
                      <td>
                        <input className="input input-sm input-compact" aria-label={`Slot ${s.slot_order} label`} value={s.label} disabled={!canWrite}
                          placeholder={s.slot_type === "PERIOD" ? `Period ${s.slot_order}` : s.slot_type}
                          onChange={(e) => updateSlot(idx, { label: e.target.value })} />
                      </td>
                      <td>
                        <input type="time" lang="en-GB" className="input input-sm input-compact" aria-label={`Slot ${s.slot_order} start time`} value={s.start_time} disabled={!canWrite}
                          onChange={(e) => updateSlot(idx, { start_time: e.target.value })} />
                      </td>
                      <td>
                        <input type="time" lang="en-GB" className="input input-sm input-compact" aria-label={`Slot ${s.slot_order} end time`} value={s.end_time} disabled={!canWrite}
                          onChange={(e) => updateSlot(idx, { end_time: e.target.value })} />
                      </td>
                      <td>
                        {s.slot_type === "PERIOD" ? (
                          <select className="select input-sm input-compact" aria-label={`Slot ${s.slot_order} subject`} value={s.subject_id ?? ""} disabled={!canWrite}
                            onChange={(e) => onSubjectChange(idx, e.target.value ? Number(e.target.value) : null)}>
                            <option value="">-- Subject --</option>
                            {ctx.subjects.map((sub) => <option key={sub.id} value={sub.id}>{sub.subject_name}</option>)}
                          </select>
                        ) : <span className="text-xs text-neutral-300">—</span>}
                      </td>
                      <td>
                        {s.slot_type === "PERIOD" ? (
                          <span className="text-[13px] text-neutral-700">
                            {s.teacher_id
                              ? (ctx.teachers.find((t) => t.id === s.teacher_id)?.name ?? "Unassigned")
                              : <span className="text-warning-700">No teacher assigned</span>}
                          </span>
                        ) : <span className="text-xs text-neutral-300">—</span>}
                      </td>
                      <td>
                        <input className="input input-sm input-compact" aria-label={`Slot ${s.slot_order} room`} value={s.room} disabled={!canWrite}
                          onChange={(e) => updateSlot(idx, { room: e.target.value })} />
                      </td>
                      {canWrite && (
                        <td className="text-center">
                          <button type="button" onClick={() => removeSlot(idx)} aria-label={`Remove slot ${s.slot_order}`} className="btn-icon h-8 w-8 text-danger-600 hover:bg-danger-50 hover:text-danger-700">
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>

              {canWrite && (
                <div className="flex flex-col gap-2 border-t border-neutral-200 bg-neutral-50 p-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                  <button type="button" onClick={addSlot} className="btn btn-secondary w-full sm:w-auto">
                    <Plus size={15} aria-hidden="true" /> Add Slot
                  </button>
                  <button type="button" onClick={() => save(false)} disabled={saving} className="btn btn-primary w-full sm:w-auto">
                    {saving ? "Saving..." : "Save Day"}
                  </button>
                  {message && <span role="status" className="flex items-center gap-1 text-sm text-neutral-600"><Check size={14} className="shrink-0 text-accent-600" aria-hidden="true" />{message}</span>}
                </div>
              )}

              {conflicts.length > 0 && (
                <div role="alert" className="m-3 rounded-lg border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700">
                  <div className="mb-1 flex items-center gap-1 font-medium"><X size={14} aria-hidden="true" /> Teacher scheduling conflict:</div>
                  <ul className="list-disc pl-5">
                    {conflicts.map((c, i) => <li key={i}>{c}</li>)}
                  </ul>
                  <button type="button" onClick={() => save(true)} className="btn btn-danger-outline btn-sm mt-2">Save anyway</button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------
   Sub-view: View Timetable (read-only weekly grid)
   ------------------------------------------------------------------------- */

const ViewTimetableView: React.FC = () => {
  const ctx = useTimetableContext();
  const [days, setDays] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(false);

  const ready = ctx.branchId && ctx.classId && ctx.sectionId && ctx.yearName;

  useEffect(() => {
    if (!ready) { setDays({}); return; }
    setLoading(true);
    api.get("/timetable/class-timetable", {
      params: { class_id: ctx.classId, section_id: ctx.sectionId, branch_id: ctx.branchId, academic_year: ctx.yearName },
    }).then((res) => setDays(res.data.days || {}))
      .catch((e) => console.error(e))
      .finally(() => setLoading(false));
  }, [ready, ctx.classId, ctx.sectionId, ctx.branchId, ctx.yearName]);

  const maxRows = Math.max(0, ...DAYS.map((d) => days[d.code]?.slots?.length || 0));
  const rowIndexes = Array.from({ length: maxRows }, (_, i) => i);

  const className = ctx.classes.find((c) => String(c.id) === String(ctx.classId))?.name || "";
  const sectionName = ctx.sections.find((s) => String(s.id) === String(ctx.sectionId))?.name || "";
  const branchName = ctx.branches.find((b) => String(b.id) === String(ctx.branchId))?.branch_name || "";

  return (
    <div>
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #timetable-print-area, #timetable-print-area * { visibility: visible; }
          #timetable-print-area { position: absolute; top: 0; left: 0; width: 100%; }
          @page { size: landscape; margin: 10mm; }
        }
      `}</style>

      <ContextBar
        branches={ctx.branches} classes={ctx.classes} sections={ctx.sections} academicYears={ctx.academicYears}
        branchId={ctx.branchId} classId={ctx.classId} sectionId={ctx.sectionId} yearId={ctx.yearName}
        onBranch={ctx.setBranchId} onClass={ctx.setClassId} onSection={ctx.setSectionId} onYear={ctx.setYearName}
      />

      {!ready && (
        <div className="card">
          <EmptyState title="Select Branch, Class, Section and Academic Year to continue." icon={<CalendarClock className="h-6 w-6" />} />
        </div>
      )}
      {loading && <LoadingState label="Loading timetable..." />}

      {ready && !loading && maxRows === 0 && (
        <div className="card">
          <EmptyState title="No timetable built for this class/section yet." icon={<CalendarClock className="h-6 w-6" />} />
        </div>
      )}

      {ready && !loading && maxRows > 0 && (
        <div id="timetable-print-area">
          <div className="flex items-center justify-between mb-3">
            <div className="text-sm text-gray-600">
              <span className="font-semibold">{branchName}</span> · Class {className} - {sectionName} · {ctx.yearName}
            </div>
            <button type="button" onClick={() => window.print()} className="btn btn-secondary btn-sm shrink-0 print:hidden">
              <Printer size={14} aria-hidden="true" /> Print
            </button>
          </div>

          <div className="border rounded overflow-x-auto">
            <table className="w-full text-xs border-collapse min-w-[700px]">
              <thead>
                <tr className="bg-gray-100">
                  <th className="px-2 py-2 text-left w-10 border">#</th>
                  {DAYS.map((d) => (
                    <th key={d.code} className="px-2 py-2 text-left border">
                      {d.label}
                      {days[d.code] && !days[d.code].is_working_day && (
                        <span className="block text-[10px] font-normal text-gray-400">Non-working</span>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rowIndexes.map((rowIdx) => (
                  <tr key={rowIdx} className="border-t">
                    <td className="px-2 py-1 border text-center text-gray-400">{rowIdx + 1}</td>
                    {DAYS.map((d) => {
                      const dayData = days[d.code];
                      const s = dayData?.is_working_day ? dayData?.slots?.[rowIdx] : null;
                      if (!s) {
                        return <td key={d.code} className="px-2 py-1 border text-gray-300">—</td>;
                      }
                      return (
                        <td key={d.code} className={`px-2 py-1 border align-top ${s.slot_type !== "PERIOD" ? "bg-yellow-50" : ""}`}>
                          <div className="text-[10px] text-gray-400">{formatTime12h(s.start_time)} - {formatTime12h(s.end_time)}</div>
                          {s.slot_type === "PERIOD" ? (
                            <>
                              <div className="font-medium">{s.subject_name || "—"}</div>
                              <div className="text-gray-500">{s.teacher_name || "No teacher"}{s.room ? ` · ${s.room}` : ""}</div>
                            </>
                          ) : (
                            <div className="font-medium">{s.slot_type}{s.label ? ` · ${s.label}` : ""}</div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------
   Sub-view: My Timetable (teacher's own schedule)
   ------------------------------------------------------------------------- */

const MyTimetableView: React.FC = () => {
  const [academicYears, setAcademicYears] = useState<Option[]>([]);
  const [yearName, setYearName] = useState("");
  const [schedule, setSchedule] = useState<Record<string, any[]>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const storedYear = localStorage.getItem("academicYear") || "";
      const res = await api.get("/org/academic-years");
      const list = res.data.academic_years || res.data || [];
      setAcademicYears(list.map((y: any) => ({ id: y.id, name: y.name })));
      setYearName(storedYear || (list[0]?.name ?? ""));
    })();
  }, []);

  useEffect(() => {
    if (!yearName) return;
    setLoading(true);
    setError(null);
    api.get("/timetable/teacher-timetable/me", { params: { academic_year: yearName } })
      .then((res) => setSchedule(res.data.schedule || {}))
      .catch((e) => setError(e?.response?.data?.error || "Could not load your timetable."))
      .finally(() => setLoading(false));
  }, [yearName]);

  return (
    <div>
      <div className="card mb-4 p-4">
        <div className="sm:max-w-xs">
        <label htmlFor="tt-my-year" className="label">Academic Year</label>
        <select id="tt-my-year" className="select" value={yearName} onChange={(e) => setYearName(e.target.value)}>
          {academicYears.map((y) => <option key={y.id} value={y.name}>{y.name}</option>)}
        </select>
        </div>
      </div>

      {loading && <LoadingState />}
      {error && <Alert tone="danger">{error}</Alert>}

      {!loading && !error && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {DAYS.map((d) => (
            <div key={d.code} className="card overflow-hidden">
              <div className="border-b border-neutral-200 bg-neutral-50 px-4 py-2.5 text-sm font-semibold text-neutral-900">{d.label}</div>
              {(!schedule[d.code] || schedule[d.code].length === 0) && (
                <div className="px-4 py-4 text-[13px] text-neutral-500">No periods scheduled.</div>
              )}
              {schedule[d.code]?.map((p, i) => (
                <div key={i} className="border-t border-neutral-100 px-4 py-2.5 text-[13px]">
                  <div className="flex flex-wrap justify-between gap-x-3 text-xs text-neutral-500">
                    <span>{formatTime12h(p.start_time)} - {formatTime12h(p.end_time)}</span>
                    <span>{p.class_name} {p.section_name}</span>
                  </div>
                  <div className="mt-0.5 font-medium text-neutral-900">{p.subject_name}{p.room ? ` · ${p.room}` : ""}</div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------
   Main entry: Timetable
   ------------------------------------------------------------------------- */

type TimetableView = "HOME" | "SUBJECT_TEACHER" | "BUILDER" | "VIEW" | "MY_TIMETABLE";

const Timetable: React.FC = () => {
  const { hasPermission } = useAuth();
  const [view, setView] = useState<TimetableView>("HOME");

  const canSubjectTeacher = hasPermission("academics.timetable.subject-teacher-assignment", "read");
  const canSubjectTeacherWrite = hasPermission("academics.timetable.subject-teacher-assignment", "write");
  const canBuilder = hasPermission("academics.timetable.class-timetable", "read") || hasPermission("academics.timetable.period-structure", "read");
  const canBuilderWrite = hasPermission("academics.timetable.period-structure", "write");
  const canView = hasPermission("academics.timetable.view-timetable", "read");
  const canMyTimetable = hasPermission("academics.timetable.teacher-timetable", "read");

  const items = [
    ...(canSubjectTeacher ? [{ label: "Subject – Teacher Assignment", onClick: () => setView("SUBJECT_TEACHER") }] : []),
    ...(canBuilder ? [{ label: "Timetable Builder", onClick: () => setView("BUILDER") }] : []),
    ...(canView ? [{ label: "View Timetable", onClick: () => setView("VIEW") }] : []),
    ...(canMyTimetable ? [{ label: "My Timetable", onClick: () => setView("MY_TIMETABLE") }] : []),
  ];

  const titleFor = (v: TimetableView) => ({
    HOME: "TIMETABLE", SUBJECT_TEACHER: "Subject – Teacher Assignment", BUILDER: "Timetable Builder",
    VIEW: "View Timetable", MY_TIMETABLE: "My Timetable",
  }[v]);

  return (
    <div className="page">
      {view === "HOME" && (
        <div className="page-header">
          <div className="flex min-w-0 items-center gap-3">
            <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700 sm:flex" aria-hidden="true">
              <CalendarClock className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h1 className="page-title">Timetable</h1>
              <p className="page-subtitle">Select an action below to manage timetables.</p>
            </div>
          </div>
        </div>
      )}

      {view !== "HOME" && (
        <div className="page-header">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" onClick={() => setView("HOME")} className="btn btn-secondary btn-sm shrink-0">
              ← Back to Menu
            </button>
            <h1 className="page-title min-w-0 truncate">{titleFor(view)}</h1>
          </div>
        </div>
      )}

      {view === "HOME" && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {items.map((item, idx) => (
            <button
              type="button"
              key={idx}
              onClick={item.onClick}
              className="module-tile"
            >
              <span className="module-tile-icon bg-primary-50 text-primary-700" aria-hidden="true">
                <CalendarClock className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="module-tile-title whitespace-normal">{item.label}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {view === "SUBJECT_TEACHER" && <SubjectTeacherAssignmentView canWrite={canSubjectTeacherWrite} />}
      {view === "BUILDER" && <TimetableBuilderView canWrite={canBuilderWrite} />}
      {view === "VIEW" && <ViewTimetableView />}
      {view === "MY_TIMETABLE" && <MyTimetableView />}
    </div>
  );
};

export default Timetable;
