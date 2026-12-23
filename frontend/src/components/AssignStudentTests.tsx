import React, { useEffect, useState } from "react";
import api from "../api";
import { Save } from "lucide-react";
import { EmptyState, LoadingState, notify } from "../ui";

const getNormalizedBranch = (): string => {
    const b = localStorage.getItem('currentBranch') || 'All';
    if (b === 'All Locations' || b === 'All Branches' || b === 'All') {
        return 'All Locations';
    }
    return b;
};

interface TestColumn {
    class_test_id: number;
    test_name: string;
    test_order: number;
} 

interface StudentRow {
    student_id: number;
    name: string;
    roll_number: number | null;
    admission_no: string;
    section: string | null;
}

interface AssignmentsMap {
    [studentId: number]: number[]; // List of assigned class_test_ids
}

export default function AssignStudentTests() {
    /* ---------------- STATE ---------------- */
    const [filters, setFilters] = useState({
        academic_year_id: localStorage.getItem("academicYear") || "",
        branch_id: getNormalizedBranch(),
        class_id: "",
    });

    const [columns, setColumns] = useState<TestColumn[]>([]);
    const [students, setStudents] = useState<StudentRow[]>([]);
    const [assignments, setAssignments] = useState<AssignmentsMap>({});

    const [dropdowns, setDropdowns] = useState({
        years: [],
        branches: [],
        classes: []
    });

    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [loadError, setLoadError] = useState("");

    // Tracking changes for efficient save: { student_id, class_test_id, status }
    const [changes, setChanges] = useState<{ student_id: number, class_test_id: number, status: boolean }[]>([]);

    /* ---------------- INIT ---------------- */
    useEffect(() => {
        fetchDropdowns();
    }, []);

    useEffect(() => {
        if (filters.academic_year_id && filters.branch_id && filters.class_id) {
            fetchMatrix();
        } else {
            setStudents([]);
            setColumns([]);
            setAssignments({});
        }
    }, [filters]);

    /* ---------------- API CALLS ---------------- */
    const fetchDropdowns = async () => {
        try {
            const [y, b, c] = await Promise.all([
                api.get("/org/academic-years"),
                api.get("/branches"),
                api.get("/classes")
            ]);
            setDropdowns({
                years: y.data.academic_years,
                branches: b.data.branches,
                classes: c.data.classes
            });
        } catch (e) {
            console.error("Failed to load dropdowns", e);
        }
    };

    const fetchMatrix = async () => {
        setLoading(true);
        setLoadError("");
        setChanges([]); // Clear pending changes on reload
        try {
            const res = await api.get("/student-test-assignments", { params: filters });
            setColumns(res.data.columns);
            setStudents(res.data.rows);
            setAssignments(res.data.assignments);
        } catch (e: any) {
            console.error(e);
            setLoadError(e.response?.data?.error || "Failed to load data");
        } finally {
            setLoading(false);
        }
    };

    const handleSave = async () => {
        if (changes.length === 0) {
            notify("No changes to save", "info");
            return;
        }
        setSaving(true);
        try {
            await api.post("/student-test-assignments", {
                ...filters,
                updates: changes
            });
            notify("Saved successfully!", "success");
            fetchMatrix(); // Reload to refresh state and clear changes
        } catch (e: any) {
            console.error(e);
            notify("Failed to save: " + (e.response?.data?.error || "Unknown error"), "error");
        } finally {
            setSaving(false);
        }
    };

    /* ---------------- HELPERS ---------------- */
    const isAssigned = (studentId: number, testId: number) => {
        // Check current state (including unsaved changes)
        // Actually, easier to let 'assignments' be source of truth + logic to update it
        // But for efficient patches, we track 'changes'.
        // Let's rely on 'assignments' state for rendering, and 'changes' for API.
        return assignments[studentId]?.includes(testId) || false;
    };

    const toggleAssignment = (studentId: number, testId: number, checked: boolean) => {
        // Update local UI state
        setAssignments(prev => {
            const currentList = prev[studentId] || [];
            if (checked) {
                return { ...prev, [studentId]: [...currentList, testId] };
            } else {
                return { ...prev, [studentId]: currentList.filter(id => id !== testId) };
            }
        });

        // Track change
        setChanges(prev => {
            // Remove any existing change for this exact cell to avoid duplicates/conflicts in patches
            const filtered = prev.filter(c => !(c.student_id === studentId && c.class_test_id === testId));
            return [...filtered, { student_id: studentId, class_test_id: testId, status: checked }];
        });
    };

    const toggleColumn = (testId: number, checked: boolean) => {
        // Setup bulk changes
        const newUpdates: { student_id: number, class_test_id: number, status: boolean }[] = [];
        const newAssignments = { ...assignments };

        students.forEach(s => {
            const currentAssigned = newAssignments[s.student_id]?.includes(testId);
            if (currentAssigned !== checked) {
                // Update map
                if (checked) {
                    newAssignments[s.student_id] = [...(newAssignments[s.student_id] || []), testId];
                } else {
                    newAssignments[s.student_id] = (newAssignments[s.student_id] || []).filter(id => id !== testId);
                }
                // Track update
                newUpdates.push({ student_id: s.student_id, class_test_id: testId, status: checked });
            }
        });

        setAssignments(newAssignments);
        setChanges(prev => {
            // Merge new bulk updates, removing old conflicting ones
            const prevFiltered = prev.filter(c => !(c.class_test_id === testId));
            return [...prevFiltered, ...newUpdates];
        });
    };

    /* ---------------- RENDER ---------------- */
    return (
        <div className="space-y-4">
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title">Assign Test to Students</h2>
                    <p className="page-subtitle">Choose a class, then tick the tests each student should take.</p>
                </div>
            </div>

            {/* FILTERS */}
            <div className="card card-body">
                <div className="form-grid">
                    <div>
                        <label htmlFor="ast-year" className="label">Academic Year</label>
                        <select
                            id="ast-year"
                            className="select"
                            value={filters.academic_year_id}
                            disabled
                            onChange={e => setFilters({ ...filters, academic_year_id: e.target.value })}
                        >
                            <option value="">Select Year</option>
                            {dropdowns.years.map((y: any) => <option key={y.id} value={y.name}>{y.name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="ast-branch" className="label">Branch</label>
                        <select
                            id="ast-branch"
                            className="select"
                            value={filters.branch_id}
                            disabled
                            onChange={e => setFilters({ ...filters, branch_id: e.target.value })}
                        >
                            <option value="">Select Branch</option>
                            <option value="All Locations">All Locations</option>
                            {dropdowns.branches.map((b: any) => <option key={b.id} value={b.branch_name}>{b.branch_name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="ast-class" className="label">Class</label>
                        <select
                            id="ast-class"
                            className="select"
                            value={filters.class_id}
                            onChange={e => setFilters({ ...filters, class_id: e.target.value })}
                        >
                            <option value="">Select Class</option>
                            {dropdowns.classes.map((c: any) => <option key={c.id} value={c.id}>{c.class_name}</option>)}
                        </select>
                    </div>
                </div>
            </div>

            {/* CONTENT */}
            {loading && <div className="card"><LoadingState label="Loading Data..." /></div>}
            {loadError && <div role="alert" className="alert alert-danger">{loadError}</div>}

            {!loading && !loadError && students.length > 0 && (
                <>
                    <div className="table-wrap max-h-[70dvh] overflow-y-auto">
                        <table className="data-table table-sticky">
                            <thead>
                                <tr>
                                    <th className="w-12 text-center">S.No</th>
                                    <th>Student Name</th>
                                    <th className="text-center">Sec</th>
                                    <th className="w-24">Roll</th>
                                    <th className="w-24">Adm No</th>
                                    {columns.map(col => (
                                        <th key={col.class_test_id} className="min-w-[100px] text-center">
                                            <div className="flex flex-col items-center">
                                                <span className="mb-1">{col.test_name}</span>
                                                <input
                                                    type="checkbox"
                                                    className="h-4 w-4 accent-primary-600"
                                                    title="Select All"
                                                    aria-label={`Select all students for ${col.test_name}`}
                                                    onChange={(e) => toggleColumn(col.class_test_id, e.target.checked)}
                                                />
                                            </div>
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {students.map((s, idx) => (
                                    <tr key={s.student_id}>
                                        <td className="text-center">{idx + 1}</td>
                                        <td className="min-w-[9rem] font-medium">{s.name}</td>
                                        <td className="text-center">{s.section}</td>
                                        <td>{s.roll_number}</td>
                                        <td>{s.admission_no}</td>
                                        {columns.map(col => (
                                            <td key={col.class_test_id} className="text-center">
                                                <input
                                                    type="checkbox"
                                                    className="h-4 w-4 accent-primary-600"
                                                    aria-label={`${col.test_name} for ${s.name}`}
                                                    checked={isAssigned(s.student_id, col.class_test_id)}
                                                    onChange={e => toggleAssignment(s.student_id, col.class_test_id, e.target.checked)}
                                                />
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    <div className="form-actions">
                        <button
                            onClick={() => fetchMatrix()}
                            disabled={saving || changes.length === 0}
                            className="btn btn-secondary w-full sm:w-auto"
                        >
                            Cancel
                        </button>
                        <button
                            onClick={handleSave}
                            disabled={saving || changes.length === 0}
                            className="btn btn-primary w-full sm:w-auto"
                        >
                            <Save size={18} aria-hidden="true" />
                            <span>{saving ? "Saving..." : "Save Assignments"}</span>
                        </button>
                    </div>
                </>
            )}

            {!loading && !loadError && students.length === 0 && filters.class_id && (
                <div className="card">
                    <EmptyState title="No students found" description="No students found or data not loaded. Check filters." />
                </div>
            )}
        </div>
    );
}
