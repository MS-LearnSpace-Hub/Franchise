import React, { useEffect, useState } from "react";
import api from "../api";
import { useSchoolSettings } from "../hooks/useSchoolSettings";
import { Copy, Save } from "lucide-react";
import CopySubjectTestModal from "./CopySubjectTestModal";
import { EmptyState, LoadingState, notify } from "../ui";

interface SubjectRow {
    subject_id: number;
    subject_name: string;
    subject_type: string; 
    assigned: boolean;
    max_marks: number | null;
    subject_order: number | null;
}

interface DropdownItem {
    id: string | number;
    name: string; // Uniform property for display
}

export default function AssignSubjectTests() {
    // Subject categories this school uses (School Management)
    const { subjectCategories } = useSchoolSettings();
    /* ---------------- STATE ---------------- */
    const [filters, setFilters] = useState({
        academic_year_id: localStorage.getItem("academicYear") || "",
        branch_id: localStorage.getItem("currentBranch") || "",
        class_id: "",
        test_id: "",
        subject_type: ""
    });

    // Dropdown Lists
    const [academicYears, setAcademicYears] = useState<DropdownItem[]>([]);
    const [branches, setBranches] = useState<DropdownItem[]>([]);
    const [classes, setClasses] = useState<DropdownItem[]>([]);
    const [tests, setTests] = useState<DropdownItem[]>([]);

    // Data
    const [subjects, setSubjects] = useState<SubjectRow[]>([]);
    const [classTestId, setClassTestId] = useState<number | null>(null);
    const [testMaxMarks, setTestMaxMarks] = useState<number>(0);

    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [isCopyModalOpen, setIsCopyModalOpen] = useState(false);
    const [missingScales, setMissingScales] = useState<any[]>([]);

    /* ---------------- INIT ---------------- */
    useEffect(() => {
        fetchDropdowns();
    }, []);

    useEffect(() => {
        if (
            filters.academic_year_id &&
            filters.branch_id &&
            filters.class_id &&
            filters.test_id
        ) {
            loadMatrix();
        } else {
            setSubjects([]);
            setClassTestId(null);
        }
    }, [filters]);

    useEffect(() => {
        if (!filters.academic_year_id || !filters.branch_id || !filters.class_id) {
            setMissingScales([]);
            return;
        }
        api.get("/grade-scales/coverage", {
            params: { academic_year: filters.academic_year_id, branch: filters.branch_id }
        })
            .then(res => setMissingScales(
                (res.data.missing || []).filter((m: any) => String(m.class_id) === String(filters.class_id))
            ))
            .catch(() => setMissingScales([]));
    }, [filters.academic_year_id, filters.branch_id, filters.class_id, classTestId, saving]);

    /* ---------------- API CALLS ---------------- */
    const fetchDropdowns = async () => {
        try {
            const [yrRes, brRes, clRes] = await Promise.all([
                api.get("/org/academic-years"),
                api.get("/branches"),
                api.get("/classes")
            ]);
            setAcademicYears(yrRes.data.academic_years.map((y: any) => ({ id: y.id, name: y.name })));
            setBranches(brRes.data.branches.map((b: any) => ({ id: b.id, name: b.branch_name })));
            setClasses(clRes.data.classes.map((c: any) => ({ id: c.id, name: c.class_name })));
        } catch (e) {
            console.error("Error loading dropdowns", e);
        }
    };

    useEffect(() => {
        if (filters.academic_year_id && filters.branch_id && filters.class_id) {
            fetchTests();
        } else {
            setTests([]); // Clear tests if filters incomplete
        }
    }, [filters.academic_year_id, filters.branch_id, filters.class_id]);

    const fetchTests = async () => {
        try {
            // Use /class-tests/list to get only tests assigned to this class
            const res = await api.get("/class-tests/list", {
                params: {
                    academic_year: filters.academic_year_id,
                    branch: filters.branch_id,
                    class_id: filters.class_id
                }
            });

            // Map the response (which returns objects with test_id, test_name) to DropdownItem
            setTests(res.data.map((t: any) => ({
                id: t.test_id, // Note: response uses test_id, not id
                name: t.test_name
            })));
        } catch (e) {
            console.error("Error loading tests", e);
            setTests([]);
        }
    };

    const loadMatrix = async () => {
        setLoading(true);
        try {
            const res = await api.get("/class-test-subjects/", {
                params: filters
            });
            setSubjects(res.data.subjects);
            setClassTestId(res.data.class_test_id);
            setTestMaxMarks(res.data.test_max_marks || 0);
        } catch (err: any) {
            console.error(err);
            notify(err.response?.data?.error || "Failed to load subjects", "error");
        } finally {
            setLoading(false);
        }
    };

    const handleSave = async () => {
        // Validation handled by backend regarding if class/branch/test selected
        if (!filters.academic_year_id || !filters.branch_id || !filters.class_id || !filters.test_id) {
            notify("Please select all filters first.", "warning");
            return;
        }

        // Frontend Validation
        const assignedSubjects = subjects.filter(s => s.assigned);
        const totalMarks = assignedSubjects.reduce((sum, s) => sum + (s.max_marks || 0), 0);

        if (totalMarks > testMaxMarks) {
            notify(`Total Subject Marks (${totalMarks}) cannot exceed Test Max Marks (${testMaxMarks})`, "warning");
            return;
        }

        const orders = assignedSubjects.map(s => s.subject_order).filter(o => o !== null);
        if (new Set(orders).size !== orders.length) {
            notify("Subject Orders must be unique", "warning");
            return;
        }

        setSaving(true);
        const payload = {
            class_test_id: classTestId, // Can be null
            context: filters, // Pass context so backend can create ClassTest if null
            subjects: assignedSubjects.map(s => ({
                subject_id: s.subject_id,
                max_marks: s.max_marks,
                subject_order: s.subject_order
            }))
        };

        try {
            const res = await api.post("/class-test-subjects/", payload);
            notify("Assignments saved successfully", "success");

            // If backend created a new ID, update state
            if (res.data.class_test_id) {
                setClassTestId(res.data.class_test_id);
            }
        } catch (err: any) {
            notify(err.response?.data?.error || "Save failed", "error");
        } finally {
            setSaving(false);
        }
    };

    /* ---------------- UI HANDLERS ---------------- */
    const updateSubject = (index: number, field: keyof SubjectRow, value: any) => {
        const newSubjects = [...subjects];
        newSubjects[index] = { ...newSubjects[index], [field]: value };

        // Auto-logic: If unchecking assigned, clear values
        if (field === 'assigned' && !value) {
            newSubjects[index].max_marks = null;
            newSubjects[index].subject_order = null;
        }
        // Auto-logic: If setting marks/order, auto-check assigned
        if ((field === 'max_marks' || field === 'subject_order') && value) {
            newSubjects[index].assigned = true;
        }

        setSubjects(newSubjects);
    };

    const calculateTotal = () => {
        return subjects.filter(s => s.assigned).reduce((sum, s) => sum + (s.max_marks || 0), 0);
    };

    /* ---------------- RENDER ---------------- */
    return (
        <div className="space-y-4">
            {/* HEADER */}
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title">Assign Subjects to Test</h2>
                    <p className="page-subtitle">Pick the subjects, maximum marks and order for a class test.</p>
                </div>
                {classTestId && (
                    <button
                        onClick={() => setIsCopyModalOpen(true)}
                        className="btn btn-secondary w-full sm:w-auto"
                    >
                        <Copy size={16} aria-hidden="true" /> <span>Copy Structure</span>
                    </button>
                )}
            </div>

            {/* FILTERS */}
            <div className="card card-body">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                    {/* Academic Year */}
                    <div>
                        <label htmlFor="ast-sub-year" className="label">Academic Year</label>
                        <select
                            id="ast-sub-year"
                            className="select"
                            value={filters.academic_year_id}
                            disabled
                            onChange={e => setFilters({ ...filters, academic_year_id: e.target.value })}
                        >
                            <option value="">Select Year</option>
                            {academicYears.map(y => <option key={y.id} value={y.name}>{y.name}</option>)}
                        </select>
                    </div>

                    {/* Branch */}
                    <div>
                        <label htmlFor="ast-sub-branch" className="label">Branch</label>
                        <select
                            id="ast-sub-branch"
                            className="select"
                            value={filters.branch_id}
                            disabled
                            onChange={e => setFilters({ ...filters, branch_id: e.target.value })}
                        >
                            <option value="">Select Branch</option>
                            {branches.map(b => <option key={b.id} value={b.name}>{b.name}</option>)}
                        </select>
                    </div>

                    {/* Class */}
                    <div>
                        <label htmlFor="ast-sub-class" className="label">Class</label>
                        <select
                            id="ast-sub-class"
                            className="select"
                            value={filters.class_id}
                            onChange={e => setFilters({ ...filters, class_id: e.target.value })}
                        >
                            <option value="">Select Class</option>
                            {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                    </div>

                    {/* Test */}
                    <div>
                        <label htmlFor="ast-sub-test" className="label">Test</label>
                        <select
                            id="ast-sub-test"
                            className="select"
                            value={filters.test_id}
                            onChange={e => setFilters({ ...filters, test_id: e.target.value })}
                        >
                            <option value="">Select Test</option>
                            {tests.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                    </div>

                    {/* Subject Type */}
                    <div>
                        <label htmlFor="ast-sub-type" className="label">Subject Type</label>
                        <select
                            id="ast-sub-type"
                            className="select"
                            value={filters.subject_type}
                            onChange={e => setFilters({ ...filters, subject_type: e.target.value })}
                        >
                            <option value="">All Types</option>
                            {subjectCategories.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                    </div>
                </div>
            </div>

            {/* MAIN CONTENT */}
            {loading ? (
                <div className="card"><LoadingState label="Loading Matrix..." /></div>
            ) : !classTestId ? (
                <div className="card">
                    <EmptyState title="No test selected" description="Select filters to view assignment matrix" />
                </div>
            ) : (
                <div className="space-y-3">
                    {missingScales.length > 0 && (
                        <div className="alert alert-warning">
                            <span>
                                No grade scale for: {missingScales.map((m: any) => `${m.subject_name} (${m.max_marks})`).join(', ')}.
                                Their grades will show "-". Add scales in Grading.
                            </span>
                        </div>
                    )}
                    {/* Validation INFO */}
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                        <div className="text-sm text-neutral-700">
                            Test Max Marks: <span className="font-bold tabular-nums">{testMaxMarks}</span>
                        </div>
                        <div className={`text-sm tabular-nums ${calculateTotal() > testMaxMarks ? 'text-danger-600 font-bold' : 'text-accent-700'}`}>
                            Total Assigned: {calculateTotal()}
                        </div>
                    </div>

                    {/* TABLE */}
                    <div className="table-wrap">
                        <table className="data-table table-stack">
                            <thead>
                                <tr>
                                    <th>Subject Name</th>
                                    <th>Type</th>
                                    <th className="text-center">Assigned</th>
                                    <th className="w-32">Max Marks</th>
                                    <th className="w-32">Order</th>
                                </tr>
                            </thead>
                            <tbody>
                                {subjects.map((s, idx) => (
                                    <tr key={s.subject_id} className={s.assigned ? 'bg-primary-50/60' : ''}>
                                        <td data-label="Subject Name" data-primary className="font-medium">{s.subject_name}</td>
                                        <td data-label="Type" className="text-neutral-500">{s.subject_type}</td>
                                        <td data-label="Assigned" className="sm:text-center">
                                            <input
                                                type="checkbox"
                                                className="h-5 w-5 accent-primary-600"
                                                aria-label={`Assign ${s.subject_name}`}
                                                checked={s.assigned}
                                                onChange={(e) => updateSubject(idx, 'assigned', e.target.checked)}
                                            />
                                        </td>
                                        <td data-label="Max Marks">
                                            <input
                                                type="number"
                                                inputMode="numeric"
                                                className="input h-9 w-28 sm:w-full disabled:bg-neutral-100"
                                                aria-label={`Max marks for ${s.subject_name}`}
                                                disabled={!s.assigned}
                                                value={s.max_marks ?? ''}
                                                onChange={(e) => updateSubject(idx, 'max_marks', Number(e.target.value))}
                                            />
                                        </td>
                                        <td data-label="Order">
                                            <input
                                                type="number"
                                                inputMode="numeric"
                                                className="input h-9 w-28 sm:w-full disabled:bg-neutral-100"
                                                aria-label={`Order for ${s.subject_name}`}
                                                disabled={!s.assigned}
                                                value={s.subject_order ?? ''}
                                                onChange={(e) => updateSubject(idx, 'subject_order', Number(e.target.value))}
                                            />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {/* ACTION BAR */}
                    <div className="form-actions">
                        <button
                            onClick={() => loadMatrix()}
                            disabled={saving}
                            className="btn btn-secondary w-full sm:w-auto"
                        >
                            Cancel
                        </button>
                        <button
                            onClick={handleSave}
                            disabled={saving}
                            className="btn btn-primary w-full sm:w-auto"
                        >
                            <Save size={16} aria-hidden="true" /> <span>{saving ? "Saving..." : "Save Assignments"}</span>
                        </button>
                    </div>
                </div>
            )}

            {/* COPY MODAL */}
            <CopySubjectTestModal
                isOpen={isCopyModalOpen}
                onClose={() => setIsCopyModalOpen(false)}
                sourceClassTestId={classTestId}
                currentAcademicYear={filters.academic_year_id}
                currentBranch={filters.branch_id}
                currentClass={filters.class_id}
                currentTest={filters.test_id}
            />
        </div>
    );
}
