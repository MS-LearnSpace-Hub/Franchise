import React, { useState, useEffect } from "react";
import api from "../api";
import { useSchoolSettings } from "../hooks/useSchoolSettings";
import { Save, Edit, FileDown, Upload, ChevronDown } from "lucide-react";
import * as XLSX from 'xlsx';
import { Alert, notify } from "../ui";

// --- Types ---
interface Student {
    student_id: number;
    admission_no: string;
    roll_number: string | number;
    name: string;
}

interface Subject {
    id: number;
    subject_name: string;
    subject_type?: string;
    max_marks?: number;
}

interface MarksData {
    [studentId: number]: {
        [subjectId: number]: {
            value: string; // "34", "AB", etc.
            is_absent: boolean;
        };
    };
}

const MarksEntryAllSubjects: React.FC = () => {
    // Subject categories this school uses (School Management)
    const { subjectCategories } = useSchoolSettings();
    // --- State ---
    const [academicYear, setAcademicYear] = useState<string>("");
    const [branches, setBranches] = useState<any[]>([]);
    const [selectedBranch, setSelectedBranch] = useState<string>("");

    // Filters
    const [classes, setClasses] = useState<any[]>([]);
    const [selectedClass, setSelectedClass] = useState<string>("");
    const [sections, setSections] = useState<string[]>([]);
    const [selectedSection, setSelectedSection] = useState<string>("");

    const [tests, setTests] = useState<any[]>([]);
    const [selectedTestId, setSelectedTestId] = useState<string>("");

    const [selectedSubjectType, setSelectedSubjectType] = useState<string>("All");

    // Data
    const [subjects, setSubjects] = useState<Subject[]>([]);
    // Metadata map for filtering if subject objects don't have type directly (fetched separately)
    const [allSubjectsMeta, setAllSubjectsMeta] = useState<{ [id: number]: { type: string, name: string } }>({});
    const [subjectMaxMarks, setSubjectMaxMarks] = useState<{ [id: number]: number }>({});
    const [subjectClassTestIds, setSubjectClassTestIds] = useState<{ [key: number]: number }>({});

    const [selectedSubjectIds, setSelectedSubjectIds] = useState<number[]>([]);
    const [students, setStudents] = useState<Student[]>([]);
    const [marksData, setMarksData] = useState<MarksData>({});

    // UI State
    const [loading, setLoading] = useState(false);
    const [editingRows, setEditingRows] = useState<Set<number>>(new Set()); // Per-row editing
    const [rowSaving, setRowSaving] = useState<Set<number>>(new Set()); // Per-row saving
    const [message, setMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null);
    const [subjectMenuOpen, setSubjectMenuOpen] = useState(false); // UI only: subject multi-select popover (tap/click)

    // --- Init ---
    useEffect(() => {
        const storedYear = localStorage.getItem("academicYear") || "";
        const userStr = localStorage.getItem("user");
        let storedBranch = "All";

        if (userStr) {
            try {
                const selected = localStorage.getItem("currentBranch");
                if (selected && selected !== "All Locations") {
                    storedBranch = selected;
                }
            } catch (e) { console.error(e); }
        }

        setAcademicYear(storedYear);
        setSelectedBranch(storedBranch);
        setBranches([{ branch_name: storedBranch, branch_code: storedBranch }]);

        // Load Subject Metadata (for Types)
        api.get("/academic/subjects", { params: { academic_year: storedYear } })
            .then(res => {
                const meta: { [id: number]: { type: string, name: string } } = {};
                res.data.forEach((s: any) => {
                    meta[s.id] = { type: s.subject_type || 'Academic', name: s.subject_name };
                });
                setAllSubjectsMeta(meta);
            })
            .catch(console.error);
    }, []);

    // --- Fetch Classes ---
    useEffect(() => {
        if (!selectedBranch) return;
        api.get(`/classes?branch=${selectedBranch}`)
            .then(res => setClasses(res.data.classes || res.data))
            .catch(err => console.error(err));
    }, [selectedBranch]);

    // --- Fetch Sections ---
    useEffect(() => {
        const clsObj = classes.find(c => c.id == selectedClass);
        if (!clsObj) { setSections([]); return; }
        api.get(`/sections?class=${clsObj.class_name}`)
            .then(res => setSections(res.data.sections || []))
            .catch(err => setSections([]));
    }, [selectedClass, classes]);

    // --- Fetch Tests & Subjects ---
    useEffect(() => {
        if (!selectedClass || !academicYear) return;
        api.get(`/class-tests/list`, {
            params: { academic_year: academicYear, branch: selectedBranch, class_id: selectedClass }
        })
            .then(res => setTests(res.data))
            .catch(console.error);
    }, [selectedClass, academicYear, selectedBranch]);

    // Update Subjects when Test changes
    useEffect(() => {
        const test = tests.find(t => t.test_id == selectedTestId);
        if (test && test.subjects) {
            setSubjects(test.subjects);
            // Default select all subject IDs initially
            // But we will filter them in the render/fetch logic based on type
            setSelectedSubjectIds(test.subjects.map((s: any) => s.id));
        } else {
            setSubjects([]);
            setSelectedSubjectIds([]);
        }
    }, [selectedTestId, tests]);



    // --- Filtering Logic ---
    const getFilteredSubjects = () => {
        if (!subjects || subjects.length === 0) return [];
        if (selectedSubjectType === "All") return subjects;

        return subjects.filter(s => {
            const sId = s.id;
            const meta = allSubjectsMeta[sId];
            const type = meta ? (meta.type || "Academic") : "Academic";
            return type.toLowerCase() === selectedSubjectType.toLowerCase();
        });
    };

    const filteredSubjects = getFilteredSubjects();

    // Auto-select filtered subjects when type changes
    useEffect(() => {
        const ids = filteredSubjects.map(s => s.id);
        setSelectedSubjectIds(ids);
    }, [selectedSubjectType, subjects, allSubjectsMeta]); // Re-run if meta loads later

    // --- Fetch Data (Students + Marks) ---
    const handleGetData = async () => {
        if (!selectedTestId || subjects.length === 0) {
            setMessage({ type: 'error', text: "Please select a test with subjects." });
            return;
        }

        setLoading(true);
        setMessage(null);
        setEditingRows(new Set()); // Reset editing
        setMarksData({});
        setSubjectClassTestIds({}); // Reset
        setSubjectMaxMarks({});

        try {
            // 1. Fetch Students
            const clsObj = classes.find(c => c.id == selectedClass);
            const studentsRes = await api.get('/students', {
                params: {
                    branch: selectedBranch,
                    class: clsObj?.class_name,
                    section: selectedSection,
                    academic_year: academicYear
                }
            });
            const studentsList = studentsRes.data.students || studentsRes.data || [];
            if (studentsList.length === 0) {
                setMessage({ type: 'error', text: "No students found." });
                setLoading(false);
                return;
            }
            // Sort
            studentsList.sort((a: any, b: any) => parseInt(a.roll_number || 0) - parseInt(b.roll_number || 0));
            setStudents(studentsList);

            // 2. Identify subjects to fetch (based on selection)
            const subjectsToFetch = subjects.filter(s => selectedSubjectIds.includes(s.id));

            // 3. Fetch Marks for EACH (filtered) subject
            const newMarksData: MarksData = {};
            const newSubjectClassTestIds: { [key: number]: number } = {};
            const newSubjectMaxMarks: { [key: number]: number } = {};

            // Init marks container
            studentsList.forEach((s: any) => {
                newMarksData[s.student_id || (s as any).id] = {};
            });

            // Parallel requests
            const subjectPromises = subjectsToFetch.map(async (subj) => {
                try {
                    const res = await api.get(`/marks/entry/subject`, {
                        params: {
                            academic_year: academicYear,
                            branch: selectedBranch,
                            class_id: selectedClass,
                            section: selectedSection,
                            test_id: selectedTestId,
                            subject_id: subj.id
                        }
                    });

                    if (res.data.class_test_id) {
                        newSubjectClassTestIds[subj.id] = res.data.class_test_id;
                    }

                    if (res.data.subject_total_marks) {
                        newSubjectMaxMarks[subj.id] = res.data.subject_total_marks;
                    }

                    // Map students
                    res.data.students.forEach((sMeta: any) => {
                        const sId = sMeta.student_id;
                        if (newMarksData[sId]) {
                            newMarksData[sId][subj.id] = {
                                value: sMeta.is_absent ? "AB" : (sMeta.marks_obtained !== null ? String(sMeta.marks_obtained).split('.')[0] : ""),
                                is_absent: sMeta.is_absent
                            };
                        }
                    });
                } catch (err) {
                    console.error(`Failed to fetch marks for subject ${subj.id}`, err);
                }
            });

            await Promise.all(subjectPromises);
            setMarksData(newMarksData);
            setSubjectClassTestIds(newSubjectClassTestIds);
            setSubjectMaxMarks(newSubjectMaxMarks);

        } catch (err: any) {
            console.error(err);
            setMessage({ type: 'error', text: "Failed to load data. Please check connection." });
        } finally {
            setLoading(false);
        }
    };

    // --- Input Handlers ---
    const handleMarkChange = (studentId: number, subjectId: number, value: string) => {
        setMarksData(prev => ({
            ...prev,
            [studentId]: {
                ...prev[studentId],
                [subjectId]: {
                    ...prev[studentId]?.[subjectId],
                    value: value,
                    is_absent: value.trim().toUpperCase() === "AB"
                }
            }
        }));
    };

    const handleMarkBlur = (studentId: number, subjectId: number) => {
        const valStr = marksData[studentId]?.[subjectId]?.value || "";
        const max = subjectMaxMarks[subjectId] || 100;

        let normalized = valStr;
        let isAbsent = false;

        if (valStr.trim().toUpperCase() === "AB") {
            normalized = "AB";
            isAbsent = true;
        } else if (valStr.trim() !== "") {
            const num = parseFloat(valStr);
            if (!isNaN(num)) {
                let rounded = Math.round(num);
                if (rounded < 0) rounded = 0;
                if (rounded > max) rounded = Math.round(max); // Clamp to max
                normalized = String(rounded);
            } else {
                normalized = ""; // clear invalid
            }
        }

        setMarksData(prev => ({
            ...prev,
            [studentId]: {
                ...prev[studentId],
                [subjectId]: {
                    value: normalized,
                    is_absent: isAbsent
                }
            }
        }));
    };

    // --- Row Actions ---
    const handleEditRow = (studentId: number) => {
        setEditingRows(prev => new Set(prev).add(studentId));
    };

    const handleSaveRow = async (studentId: number) => {
        setRowSaving(prev => new Set(prev).add(studentId));

        try {
            // Save for ALL selected subjects for this student
            const promises = subjects.filter(s => selectedSubjectIds.includes(s.id)).map(async (subj) => {
                const classTestId = subjectClassTestIds[subj.id];
                if (!classTestId) return; // Skip if ID missing (maybe not part of this class/exam config)

                const m = marksData[studentId]?.[subj.id];
                // Only save if data exists or was edited.
                // Note: user might want to calculate empty strings as "clear mark".

                // If marksData entry maps to undefined but we are iterating it in the loop,
                // it implies we might never have fetched it or it's not valid.
                // But if we are here, we are only iterating visible filtered subjects.

                // Construct Payload
                const val = m?.is_absent ? "AB" : (m?.value || "");

                await api.post(`/marks/entry/subject`, {
                    class_test_id: classTestId,
                    subject_id: subj.id, // Subject ID
                    academic_year: academicYear,
                    branch: selectedBranch,
                    class_id: selectedClass,
                    section: selectedSection,
                    marks: [{
                        student_id: studentId,
                        value: val
                    }],
                    user_id: 1
                });
            });

            await Promise.all(promises);

            // Success
            const newEditing = new Set(editingRows);
            newEditing.delete(studentId);
            setEditingRows(newEditing);

            // Use toast or small checkmark? For now, nothing blocking, maybe just remove edit mode.
        } catch (err) {
            console.error("Save failed for student " + studentId, err);
            notify("Failed to save marks for this student. Please check inputs.", 'error');
        } finally {
            const newSaving = new Set(rowSaving);
            newSaving.delete(studentId);
            setRowSaving(newSaving);
        }
    };

    // --- Helper for Excel Download ---
    const handleDownload = () => {
        // Logic to download current view
        if (students.length === 0) return;

        const tableData = students.map((std: any) => {
            const row: any = {
                "Roll No": std.roll_number,
                "Name": std.name,
                "Admission No": std.admission_no
            };
            subjects.filter(s => selectedSubjectIds.includes(s.id)).forEach(s => {
                const m = marksData[std.student_id || std.id]?.[s.id];
                row[s.subject_name] = m?.is_absent ? "AB" : m?.value || "";
            });
            return row;
        });

        const ws = XLSX.utils.json_to_sheet(tableData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Marks");
        XLSX.writeFile(wb, "Marks_Export.xlsx");
    };

    return (
        <div className="space-y-4">
            <div className="page-header !mb-0">
                <div className="min-w-0">
                    <h2 className="page-title">Enter All Subject Marks</h2>
                    <p className="page-subtitle">Load a class and exam, then edit and save marks row by row.</p>
                </div>
            </div>

            {/* --- FILTERS --- */}
            <div className="card card-body space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                    {/* Class */}
                    <div>
                        <label htmlFor="marks-all-class" className="label">Class</label>
                        <select
                            id="marks-all-class"
                            value={selectedClass}
                            onChange={e => setSelectedClass(e.target.value)}
                            className="select"
                        >
                            <option value="">Select Class</option>
                            {classes.map(c => <option key={c.id} value={c.id}>{c.class_name}</option>)}
                        </select>
                    </div>

                    {/* Section */}
                    <div>
                        <label htmlFor="marks-all-section" className="label">Section</label>
                        <select
                            id="marks-all-section"
                            value={selectedSection}
                            onChange={e => setSelectedSection(e.target.value)}
                            className="select"
                        >
                            <option value="">Select Section</option>
                            {sections.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                    </div>

                    {/* Subject Type */}
                    <div>
                        <label htmlFor="marks-all-subject-type" className="label">Subject Type</label>
                        <select
                            id="marks-all-subject-type"
                            value={selectedSubjectType}
                            onChange={e => setSelectedSubjectType(e.target.value)}
                            className="select"
                        >
                            <option value="All">All Types</option>
                            {subjectCategories.map((c) => <option key={c} value={c}>{c}</option>)}
                            {/* Dynamic types? Maybe in future */}
                        </select>
                    </div>

                    {/* Exam Type / Test */}
                    <div>
                        <label htmlFor="marks-all-test" className="label">Exam Type</label>
                        <select
                            id="marks-all-test"
                            value={selectedTestId}
                            onChange={e => setSelectedTestId(e.target.value)}
                            className="select"
                        >
                            <option value="">Select Exam</option>
                            {tests.map(t => <option key={t.test_id} value={t.test_id}>{t.test_name}</option>)}
                        </select>
                    </div>

                    {/* Select Subjects (Multiple) */}
                    <div>
                        <span id="marks-all-subjects-label" className="label">Select Subjects</span>
                        <div
                            className="relative group"
                            onBlur={(e) => {
                                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSubjectMenuOpen(false);
                            }}
                        >
                            <button
                                type="button"
                                aria-haspopup="true"
                                aria-expanded={subjectMenuOpen}
                                aria-labelledby="marks-all-subjects-label"
                                onClick={() => setSubjectMenuOpen(open => !open)}
                                className="input flex items-center justify-between gap-2 text-left"
                            >
                                <span className="truncate">
                                    {selectedSubjectIds.length === filteredSubjects.length && filteredSubjects.length > 0 ? `All ${selectedSubjectType === 'All' ? '' : selectedSubjectType} Subjects` : `${selectedSubjectIds.length} Selected`}
                                </span>
                                <ChevronDown size={16} className="shrink-0 text-neutral-500" aria-hidden="true" />
                            </button>
                            {/* Simple Dropdown for Multi-select: opens on hover (pointer devices) or tap/click */}
                            <div className={`menu absolute left-0 right-0 top-full z-20 max-h-60 overflow-y-auto p-2 [@media(hover:hover)]:group-hover:block ${subjectMenuOpen ? 'block' : 'hidden'}`}>
                                {filteredSubjects.map(s => (
                                    <label key={s.id} className="flex min-h-[2.25rem] cursor-pointer items-center gap-2 rounded px-1.5 py-1 hover:bg-neutral-50">
                                        <input
                                            type="checkbox"
                                            checked={selectedSubjectIds.includes(s.id)}
                                            onChange={(e) => {
                                                if (e.target.checked) {
                                                    setSelectedSubjectIds(prev => [...prev, s.id]);
                                                } else {
                                                    setSelectedSubjectIds(prev => prev.filter(id => id !== s.id));
                                                }
                                            }}
                                            className="rounded text-primary-600"
                                        />
                                        <span className="text-sm text-neutral-700">{s.subject_name}</span>
                                    </label>
                                ))}
                            </div>
                        </div>
                    </div>

                </div>

                <div className="flex justify-end">
                    <button
                        type="button"
                        onClick={handleGetData}
                        disabled={loading || !selectedTestId}
                        className="btn btn-primary w-full sm:w-auto"
                    >
                        {loading ? "Loading..." : "GET Button"}
                    </button>
                </div>
            </div>

            {/* --- MESSAGE --- */}
            {message && (
                <Alert tone={message.type === 'error' ? 'danger' : 'success'}>
                    {message.text}
                </Alert>
            )}

            {/* --- TABLE --- */}
            {students.length > 0 && (
                <div className="card overflow-hidden">
                    <div className="card-header">
                        <div className="section-title">Student Marks</div>
                    </div>

                    <div className="table-wrap rounded-none border-0">
                        <table className="data-table table-compact">
                            <thead>
                                <tr>
                                    <th className="sticky left-0 z-10 w-12 min-w-[3rem] max-w-[3rem]">S.no</th>
                                    <th className="sticky left-12 z-10">Student Name</th>
                                    <th>Roll No</th>
                                    <th>Adm No</th>

                                    {/* Subject Columns */}
                                    {subjects.filter(s => selectedSubjectIds.includes(s.id)).map(s => {
                                        const max = subjectMaxMarks[s.id];
                                        return (
                                            <th key={s.id} className="min-w-[100px] !text-center">
                                                {s.subject_name} ({max !== undefined ? max : '-'})
                                            </th>
                                        );
                                    })}

                                    <th>Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {students.map((student, idx) => {
                                    const sId = student.student_id || (student as any).id;
                                    const isRowEditing = editingRows.has(sId);
                                    const isRowSaving = rowSaving.has(sId);

                                    return (
                                        <tr key={sId}>
                                            <td className="sticky left-0 w-12 min-w-[3rem] max-w-[3rem] whitespace-nowrap !bg-white text-neutral-500">{idx + 1}</td>
                                            <td className="sticky left-12 max-w-[9rem] truncate !bg-white font-medium text-neutral-900 sm:max-w-none sm:whitespace-nowrap" title={student.name}>{student.name}</td>
                                            <td className="whitespace-nowrap text-neutral-500">{student.roll_number}</td>
                                            <td className="whitespace-nowrap text-neutral-500">{student.admission_no}</td>

                                            {/* Marks Cells */}
                                            {subjects.filter(s => selectedSubjectIds.includes(s.id)).map(s => {
                                                const cellData = marksData[sId]?.[s.id];
                                                const val = cellData?.value || "";
                                                const isAbsent = cellData?.is_absent || false;

                                                // If check failed (cellData undefined), student doesn't have this subject allocated in backend
                                                const isAssigned = cellData !== undefined;

                                                return (
                                                    <td key={s.id} className="text-center">
                                                        <div className="flex justify-center">
                                                            <input
                                                                type="text"
                                                                aria-label={`${s.subject_name} marks for ${student.name}`}
                                                                value={!isAssigned ? "" : val}
                                                                disabled={!isRowEditing || !isAssigned}
                                                                onChange={(e) => handleMarkChange(sId, s.id, e.target.value)}
                                                                onBlur={() => handleMarkBlur(sId, s.id)}
                                                                placeholder={!isAssigned ? "-" : ""}
                                                                className={`input input-sm input-compact w-16 px-1 text-center
                                                                ${isAbsent ? 'bg-danger-50 text-danger-600 font-bold border-danger-300' : ''}
                                                                ${!isRowEditing || !isAssigned ? 'bg-neutral-100' : ''}
                                                                ${!isAssigned ? 'cursor-not-allowed opacity-50 placeholder-neutral-400' : ''}
                                                            `}
                                                            />
                                                        </div>
                                                    </td>
                                                );
                                            })}

                                            <td className="whitespace-nowrap">
                                                {!isRowEditing ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleEditRow(sId)}
                                                        aria-label={`Edit marks for ${student.name}`}
                                                        className="btn btn-secondary btn-sm"
                                                    >
                                                        <Edit size={14} aria-hidden="true" /> Edit
                                                    </button>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleSaveRow(sId)}
                                                        disabled={isRowSaving}
                                                        aria-label={`Save marks for ${student.name}`}
                                                        className="btn btn-primary btn-sm"
                                                    >
                                                        {isRowSaving ? '...' : <><Save size={14} aria-hidden="true" /> Save</>}
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
            {/* --- DOWNLOAD BUTTON --- */}
            {students.length > 0 && (
                <div className="flex justify-end">
                    <button
                        type="button"
                        onClick={handleDownload}
                        className="btn btn-secondary w-full sm:w-auto"
                    >
                        <FileDown size={16} aria-hidden="true" /> Download Excel
                    </button>
                </div>
            )}
        </div>
    );
};

export default MarksEntryAllSubjects;
