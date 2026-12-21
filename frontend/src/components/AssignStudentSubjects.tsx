import React, { useEffect, useState } from "react";
import api from "../api";
import { EmptyState, LoadingState, notify } from "../ui";

interface Student {
    student_id: number;
    admission_no: string;
    name: string;
    roll_number: any;
} 

interface Subject {
    subject_id: number;
    subject_name: string;
    subject_type: string;
}

const AssignStudentSubjects: React.FC = () => {
    // Context / Filters
    const [academicYear, setAcademicYear] = useState("");
    const [branch, setBranch] = useState("");
    const [selectedClass, setSelectedClass] = useState("");
    const [selectedSection, setSelectedSection] = useState("");
    const [subjectType, setSubjectType] = useState("Academic");

    // Options
    const [classList, setClassList] = useState<any[]>([]);
    const [sectionList, setSectionList] = useState<string[]>([]);

    // Data State
    const [students, setStudents] = useState<Student[]>([]);
    const [subjects, setSubjects] = useState<Subject[]>([]);
    // assignmentMap: student_id -> { subject_id : boolean }
    const [assignmentMap, setAssignmentMap] = useState<Record<number, Record<number, boolean>>>({});

    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);

    // Initialize Context
    useEffect(() => {
        const storedYear = localStorage.getItem("academicYear") || "";
        const userStr = localStorage.getItem("user");
        let storedBranch = "All";

        if (userStr) {
            try {
                const selected = localStorage.getItem("currentBranch");
                if (selected) {
                    if (selected === "All Locations" || selected === "All Branches" || selected === "All") {
                        storedBranch = "All";
                    } else {
                        storedBranch = selected;
                    }
                }
            } catch (e) {
                console.error("Error parsing user", e);
            }
        }

        setAcademicYear(storedYear);
        setBranch(storedBranch);

        // Fetch Classes
        fetchClasses();
    }, []);

    const fetchClasses = async () => {
        try {
            const res = await api.get("/classes");
            if (res.data && res.data.classes) {
                // Sort standard numeric/roman?
                setClassList(res.data.classes);
            }
        } catch (e) {
            console.error("Failed to load classes", e);
        }
    };

    // Fetch sections when class, branch, or academicYear changes
    useEffect(() => {
        setSelectedSection(""); // Reset section
        setSectionList([]);
        if (selectedClass) {
            fetchSections(selectedClass);
        }
    }, [selectedClass, branch, academicYear]);

    const fetchSections = async (cls: string) => {
        try {
            const res = await api.get('/sections', {
                params: {
                    class: cls,
                    branch: branch,
                    academic_year: academicYear
                }
            });
            if (res.data && res.data.sections) {
                setSectionList(res.data.sections);
            }
        } catch (e) {
            console.error("Failed to load sections", e);
        }
    };

    // Fetch Assignment Data
    const fetchData = async () => {
        if (!selectedClass || !academicYear || !branch) return;

        setLoading(true);
        try {
            const params = new URLSearchParams({
                class_id: selectedClass,
                academic_year: academicYear,
                branch: branch,
                subject_type: subjectType
            });
            if (selectedSection) params.append("section_id", selectedSection);

            const res = await api.get(`/academics/assignment-data?${params.toString()}`);

            const { students, subjects, overrides } = res.data;

            setStudents(students);
            setSubjects(subjects);

            // CHANGED: Default to FALSE (unchecked) instead of TRUE
            // Only if an explicit override exists with status=1, then it's checked
            const initialMap: Record<number, Record<number, boolean>> = {};

            students.forEach((std: Student) => {
                initialMap[std.student_id] = {};
                subjects.forEach((sub: Subject) => {
                    // Check override
                    const studentOverrides = overrides[std.student_id];

                    let isAssigned = false; // CHANGED: Default to unchecked

                    // Check if this student has an override for this subject
                    if (studentOverrides && studentOverrides.hasOwnProperty(sub.subject_id)) {
                        // override.status is boolean/1/0
                        const status = studentOverrides[sub.subject_id];
                        // Handle 1/0/true/false nuances
                        isAssigned = status === true || status === 1;
                    }

                    initialMap[std.student_id][sub.subject_id] = isAssigned;
                });
            });

            setAssignmentMap(initialMap);

        } catch (e) {
            console.error("Failed to fetch assignment data", e);
            notify("Error fetching data", "error");
        } finally {
            setLoading(false);
        }
    };

    // Auto-fetch when filters are ready
    useEffect(() => {
        if (selectedClass) {
            // Debounce slightly or just fetch? 
            fetchData();
        }
    }, [selectedClass, selectedSection, subjectType, academicYear, branch]);


    const handleToggle = (studentId: number, subjectId: number) => {
        setAssignmentMap(prev => ({
            ...prev,
            [studentId]: {
                ...prev[studentId],
                [subjectId]: !prev[studentId][subjectId]
            }
        }));
    };

    const handleSelectAllRow = (studentId: number, checked: boolean) => {
        setAssignmentMap(prev => {
            const newRow: Record<number, boolean> = {};
            subjects.forEach(s => {
                newRow[s.subject_id] = checked;
            });
            return {
                ...prev,
                [studentId]: newRow
            };
        });
    };

    const handleSelectAllColumn = (subjectId: number, checked: boolean) => {
        setAssignmentMap(prev => {
            const newMap = { ...prev };
            students.forEach(student => {
                if (!newMap[student.student_id]) {
                    newMap[student.student_id] = {};
                }
                newMap[student.student_id][subjectId] = checked;
            });
            return newMap;
        });
    };

    const handleSelectAllCheckboxes = (checked: boolean) => {
        setAssignmentMap(prev => {
            const newMap: Record<number, Record<number, boolean>> = {};
            students.forEach(student => {
                newMap[student.student_id] = {};
                subjects.forEach(sub => {
                    newMap[student.student_id][sub.subject_id] = checked;
                });
            });
            return newMap;
        });
    };

    const handleSave = async () => {
        if (!students.length) return;

        setSaving(true);
        try {
            // Prepare Payload
            const payloadData = students.map(std => {
                const subMap = assignmentMap[std.student_id];
                return {
                    student_id: std.student_id,
                    subjects: subMap // { sub_id: true/false }
                };
            });

            await api.post("/academics/save-student-subjects", {
                academic_year: academicYear,
                branch: branch,
                class_id: selectedClass,
                data: payloadData
            });

            notify("Saved successfully!", "success");
            // Refresh to sync
            fetchData();

        } catch (e) {
            console.error("Save failed", e);
            notify("Failed to save assignments.", "error");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="space-y-4">
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title">Assign Student-Subjects</h2>
                    <p className="page-subtitle">Choose a class, then tick the subjects each student takes.</p>
                </div>
            </div>

            {/* Top Bar / Filters */}
            <div className="card card-body">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {/* Academic Year (Read Only) */}
                    <div>
                        <span className="label">Academic Year</span>
                        <div className="flex h-10 items-center rounded-md border border-neutral-200 bg-neutral-100 px-3 text-sm font-medium text-neutral-700">
                            {academicYear}
                        </div>
                    </div>

                    {/* Branch (Read Only) */}
                    <div className="min-w-0">
                        <span className="label">Branch</span>
                        <div className="flex h-10 items-center rounded-md border border-neutral-200 bg-neutral-100 px-3 text-sm font-medium text-neutral-700">
                            <span className="truncate">{branch}</span>
                        </div>
                    </div>

                    {/* Class Dropdown */}
                    <div>
                        <label htmlFor="ass-class" className="label">Class</label>
                        <select
                            id="ass-class"
                            className="select"
                            value={selectedClass}
                            onChange={(e) => setSelectedClass(e.target.value)}
                        >
                            <option value="">Select Class</option>
                            {classList.map((c: any) => (
                                <option key={c.id} value={c.class_name}>{c.class_name}</option>
                            ))}
                        </select>
                    </div>

                    {/* Section Dropdown */}
                    <div>
                        <label htmlFor="ass-section" className="label">Section</label>
                        <select
                            id="ass-section"
                            className="select"
                            value={selectedSection}
                            onChange={(e) => setSelectedSection(e.target.value)}
                            disabled={!selectedClass}
                        >
                            <option value="">All Sections</option>
                            {sectionList.map((sec) => (
                                <option key={sec} value={sec}>{sec}</option>
                            ))}
                        </select>
                    </div>

                    {/* Subject Type */}
                    <fieldset className="sm:col-span-2 lg:col-span-4">
                        <legend className="label">Subject Type</legend>
                        <div className="flex flex-wrap gap-x-5 gap-y-1">
                            <label className="flex min-h-[2.5rem] cursor-pointer items-center gap-2 text-sm text-neutral-800">
                                <input
                                    type="radio"
                                    name="subjectType"
                                    className="h-4 w-4 accent-primary-600"
                                    value="Academic"
                                    checked={subjectType === "Academic"}
                                    onChange={(e) => setSubjectType(e.target.value)}
                                />
                                Academic
                            </label>
                            <label className="flex min-h-[2.5rem] cursor-pointer items-center gap-2 text-sm text-neutral-800">
                                <input
                                    type="radio"
                                    name="subjectType"
                                    className="h-4 w-4 accent-primary-600"
                                    value="Deeniyath"
                                    checked={subjectType === "Deeniyath"}
                                    onChange={(e) => setSubjectType(e.target.value)}
                                />
                                Deeniyath
                            </label>
                            <label className="flex min-h-[2.5rem] cursor-pointer items-center gap-2 text-sm text-neutral-800">
                                <input
                                    type="radio"
                                    name="subjectType"
                                    className="h-4 w-4 accent-primary-600"
                                    value="Non-Scholastic"
                                    checked={subjectType === "Non-Scholastic"}
                                    onChange={(e) => setSubjectType(e.target.value)}
                                />
                                Non-Scholastic
                            </label>
                        </div>
                    </fieldset>
                </div>
            </div>

            {/* Grid */}
            {loading ? (
                <div className="card"><LoadingState label="Loading data..." /></div>
            ) : (
                students.length === 0 ? (
                    <div className="card">
                        <EmptyState title="No students to show" description="No students found or no class selected." />
                    </div>
                ) : (
                    <div className="table-wrap">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th className="w-16">S.No</th>
                                    <th className="sticky left-0 z-10 min-w-[9rem]">Student Name</th>
                                    <th className="w-24">Roll No</th>
                                    <th className="w-32">Adm No</th>
                                    {subjects.map(sub => (
                                        <th key={sub.subject_id} className="min-w-[100px] text-center">
                                            <div className="flex flex-col items-center gap-2">
                                                <span>{sub.subject_name}</span>
                                                <input
                                                    type="checkbox"
                                                    className="h-4 w-4 accent-primary-600"
                                                    onChange={(e) => handleSelectAllColumn(sub.subject_id, e.target.checked)}
                                                    title="Assign this subject to all shown students"
                                                    aria-label={`Assign ${sub.subject_name} to all shown students`}
                                                />
                                            </div>
                                        </th>
                                    ))}
                                    <th className="w-24 text-center">
                                        <div className="flex flex-col items-center gap-2">
                                            <span>All</span>
                                            <input
                                                type="checkbox"
                                                className="h-4 w-4 accent-primary-600"
                                                onChange={(e) => handleSelectAllCheckboxes(e.target.checked)}
                                                title="Select/Deselect all checkboxes"
                                                aria-label="Select or deselect all checkboxes"
                                            />
                                        </div>
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {students.map((student, idx) => (
                                    <tr key={student.student_id}>
                                        <td>{idx + 1}</td>
                                        <td className="sticky left-0 z-[1] border-r border-neutral-200 !bg-white font-medium">
                                            {student.name}
                                        </td>
                                        <td>{student.roll_number}</td>
                                        <td>{student.admission_no}</td>

                                        {subjects.map(sub => {
                                            const isChecked = assignmentMap[student.student_id]?.[sub.subject_id] || false;
                                            return (
                                                <td key={sub.subject_id} className="text-center">
                                                    <input
                                                        type="checkbox"
                                                        className="h-5 w-5 cursor-pointer accent-primary-600"
                                                        aria-label={`${sub.subject_name} for ${student.name}`}
                                                        checked={isChecked}
                                                        onChange={() => handleToggle(student.student_id, sub.subject_id)}
                                                    />
                                                </td>
                                            );
                                        })}

                                        <td className="text-center">
                                            <input
                                                type="checkbox"
                                                className="h-5 w-5 cursor-pointer accent-accent-600"
                                                onChange={(e) => handleSelectAllRow(student.student_id, e.target.checked)}
                                                title="Select/Deselect All"
                                                aria-label={`Select or deselect all subjects for ${student.name}`}
                                            />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )
            )}

            {/* Save Button */}
            {students.length > 0 && (
                <div className="form-actions">
                    <button
                        onClick={() => fetchData()}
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
                        {saving ? "Saving..." : "Save Assignments"}
                    </button>
                </div>
            )}

        </div>
    );
};

export default AssignStudentSubjects;