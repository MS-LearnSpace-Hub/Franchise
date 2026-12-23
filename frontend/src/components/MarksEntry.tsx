import React, { useState, useEffect } from "react";
import api from "../api";
import { Save, AlertCircle, CheckCircle, FileDown } from "lucide-react";
import * as XLSX from 'xlsx';
import { Alert } from "../ui";


 
interface StudentMarkEntry {
    student_id: number;
    admission_no: string;
    roll_number: string | number;
    name: string;
    marks_obtained: string | number; // Input value
    is_absent: boolean;
    grade?: string; // Display only
}

interface MarksEntryProps { }

const MarksEntry: React.FC<MarksEntryProps> = () => {
    // --- State ---
    const [academicYear, setAcademicYear] = useState<string>("");
    const [branches, setBranches] = useState<any[]>([]);
    const [selectedBranch, setSelectedBranch] = useState<string>("");
    const [classes, setClasses] = useState<any[]>([]);
    const [selectedClass, setSelectedClass] = useState<string>("");
    const [sections, setSections] = useState<string[]>([]);
    const [selectedSection, setSelectedSection] = useState<string>("");

    const [tests, setTests] = useState<any[]>([]);
    const [selectedTestId, setSelectedTestId] = useState<string>("");

    const [subjects, setSubjects] = useState<any[]>([]);
    const [selectedSubjectId, setSelectedSubjectId] = useState<string>("");

    const [students, setStudents] = useState<StudentMarkEntry[]>([]);
    const [subjectTotalMarks, setSubjectTotalMarks] = useState<number>(0);
    const [gradingScale, setGradingScale] = useState<any[]>([]);

    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null);

    // --- Init ---
    useEffect(() => {
        const storedYear = localStorage.getItem("academicYear") || "";
        const userStr = localStorage.getItem("user");
        let storedBranch = "All";

        if (userStr) {
            try {
                const user = JSON.parse(userStr);
                const selected = localStorage.getItem("currentBranch");
                if (selected && selected !== "All Locations") {
                    storedBranch = selected;
                }
            } catch (e) {
                console.error("Error parsing user", e);
            }
        }

        setAcademicYear(storedYear);
        setSelectedBranch(storedBranch);

        // Mock/Fetch Branches list if needed for the dropdown to be useful
        // For now, we ensure selectedBranch is set correctly for filtering
        setBranches([{ branch_name: storedBranch, branch_code: storedBranch }]);

    }, []);

    // --- Fetch Classes ---
    useEffect(() => {
        if (!selectedBranch) return;
        // In a real scenario, fetch classes for branch. 
        api.get(`/classes?branch=${selectedBranch}`)
            .then(res => setClasses(res.data.classes || res.data)) // Handle potential { classes: [] } or []
            .catch(err => console.error(err));
    }, [selectedBranch]);

    // --- Fetch Sections ---
    useEffect(() => {
        // Find class name from selected ID
        const clsObj = classes.find(c => c.id == selectedClass);
        if (!clsObj) {
            setSections([]);
            return;
        }

        api.get(`/sections?class=${clsObj.class_name}`)
            .then(res => setSections(res.data.sections || []))
            .catch(err => {
                console.error(err);
                setSections([]);
            });
    }, [selectedClass, classes]);


    // --- Fetch Tests for Class ---
    useEffect(() => {
        if (!selectedClass || !academicYear) return;

        api.get(`/class-tests/list`, {
            params: {
                academic_year: academicYear,
                branch: selectedBranch,
                class_id: selectedClass // Keep sending ID as backend likely expects ID now or handles it
            }
        })
            .then(res => {
                setTests(res.data);
            })
            .catch(err => console.error(err));
    }, [selectedClass, academicYear, selectedBranch]);

    // --- Fetch Subjects for Test ---
    useEffect(() => {
        if (!selectedTestId) {
            setSubjects([]);
            return;
        }

        const selectedTest = tests.find(t => t.test_id == selectedTestId);
        if (selectedTest && selectedTest.subjects) {
            setSubjects(selectedTest.subjects);
        } else {
            setSubjects([]);
        }

    }, [selectedTestId, tests]);


    const [activeClassTestId, setActiveClassTestId] = useState<number | null>(null);

    // --- Fetch Marks Grid ---
    const handleGetMarks = () => {
        if (!selectedTestId || !selectedSubjectId) {
            setMessage({ type: 'error', text: "Please select Test and Subject" });
            return;
        }

        setLoading(true);
        setMessage(null);
        setActiveClassTestId(null);
        setStudents([]);

        api.get(`/marks/entry/subject`, {
            params: {
                academic_year: academicYear,
                branch: selectedBranch,
                class_id: selectedClass,
                section: selectedSection,
                test_id: selectedTestId,
                subject_id: selectedSubjectId
            }
        })
            .then(res => {
                setStudents(res.data.students);
                setSubjectTotalMarks(res.data.subject_total_marks);
                setGradingScale(res.data.grading_scale);
                setActiveClassTestId(res.data.class_test_id); // Store for save
            })
            .catch(err => {
                console.error(err);
                setMessage({ type: 'error', text: err.response?.data?.error || "Failed to load marks" });
            })
            .finally(() => setLoading(false));
    };


    // --- Handle Input Change ---
    const handleInputChange = (studentId: number, value: string) => {
        setStudents(prev => prev.map(s => {
            if (s.student_id !== studentId) return s;
            return { ...s, marks_obtained: value };
        }));
    };

    const handleInputBlur = (studentId: number) => {
        setStudents(prev => prev.map(s => {
            if (s.student_id !== studentId) return s;

            let val = s.marks_obtained;
            let isAbsent = false;


            if (typeof val === 'string') {
                const trimmed = val.trim().toUpperCase();

                if (trimmed === 'AB') {
                    isAbsent = true;
                    val = 'AB'; // Normalize to AB
                } else if (trimmed === '') {
                    val = '';
                } else {
                    // Strict Int / Rounding Logic
                    // We allow user to type loose numbers, but we lock them to Int on blur
                    const parsed = parseFloat(trimmed);

                    if (!isNaN(parsed) && isFinite(parsed)) {
                        let num = Math.round(parsed); // Round to nearest int

                        if (num < 0) {
                            num = 0;
                        }

                        if (num > subjectTotalMarks) {
                            alert(`Marks cannot exceed ${subjectTotalMarks}`);
                            val = ''; // Clear only if out of bounds
                        } else {
                            val = String(num); // Set normalized integer string
                        }
                    } else {
                        // Truly invalid debris
                        val = '';
                    }
                }
            }

            // Calc Grade Locally
            let grade = '';
            if (isAbsent) {
                // Grade for absent? Usually empty or F. Let's leave empty.
            } else if (val !== '' && val !== null && val !== undefined) {
                const numVal = parseInt(String(val), 10); // Ensure int
                const g = gradingScale.find(g => numVal >= g.min && numVal <= g.max);
                if (g) grade = g.grade;
            }

            return { ...s, marks_obtained: val, is_absent: isAbsent, grade };
        }));
    };

    // --- Save Marks ---
    const handleSave = () => {
        if (students.length === 0) return;
        if (!activeClassTestId) {
            setMessage({ type: 'error', text: "Internal Error: Missing Class Test ID. Please reload data." });
            return;
        }

        setSaving(true);
        setMessage(null);
        const payload = {
            class_test_id: activeClassTestId, // Use the real ID
            subject_id: selectedSubjectId,
            academic_year: academicYear,
            branch: selectedBranch,
            class_id: selectedClass,
            section: selectedSection, // optional context
            user_id: 1, // TODO: Get from auth context
            marks: students.map(s => ({
                student_id: s.student_id,
                value: s.is_absent ? "AB" : s.marks_obtained
            }))
        };

        api.post(`/marks/entry/subject`, payload)
            .then(res => {
                setMessage({ type: 'success', text: "Marks saved successfully!" });
                // Optional: reload data to verify?
            })
            .catch(err => {
                console.error(err);
                setMessage({ type: 'error', text: err.response?.data?.error || "Failed to save marks" });
            })
            .finally(() => setSaving(false));
    };

    const handleCancel = () => {
        // Reload the data to reset any changes made by the user
        handleGetMarks();
    };

    const handleDownloadExcel = () => {
        if (students.length === 0) {
            setMessage({ type: 'error', text: "No data to download." });
            return;
        }

        // Get the selected class name
        const className = classes.find(c => c.id == selectedClass)?.class_name || 'Class';
        // Get the selected subject name
        const subjectName = subjects.find(s => s.id == selectedSubjectId)?.subject_name || 'Subject';
        // Get the selected test name
        const testName = tests.find(t => t.test_id == selectedTestId)?.test_name || 'Test';

        const header = ["S.No", "Roll No", "Admission No", "Student Name", "Marks", "Grade", "Status"];
        const data = students.map((student, index) => [
            index + 1,
            student.roll_number,
            student.admission_no,
            student.name,
            student.is_absent ? 'AB' : student.marks_obtained,
            student.grade || '-',
            student.is_absent ? 'Absent' : (student.marks_obtained !== '' && student.marks_obtained !== null && student.marks_obtained !== undefined) ? 'Present' : '-'
        ]);

        const worksheet = XLSX.utils.aoa_to_sheet([header, ...data]);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Marks");

        // Define a filename
        const fileName = `${className}_${subjectName}_${testName}_Marks.xlsx`;

        // Trigger the download
        XLSX.writeFile(workbook, fileName);
    };

    // Note: I missed `activeClassTestId` state in the component. 
    // I will fix this in the next edit or complete it now.
    // I will write the full component now including that state.

    return (
        <div className="space-y-4">
            <div className="page-header !mb-0">
                <div className="min-w-0">
                    <h2 className="page-title">Enter Subject Marks</h2>
                    <p className="page-subtitle">Select a class, test and subject, then enter marks for each student.</p>
                </div>
            </div>

            {/* Filters */}
            <div className="card card-body space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                    {/* Branch */}
                    <div>
                        <label htmlFor="marks-entry-branch" className="label">Branch</label>
                        <select
                            id="marks-entry-branch"
                            value={selectedBranch}
                            onChange={e => setSelectedBranch(e.target.value)}
                            className="select"
                            disabled={branches.length <= 1}
                        >
                            {branches.map(b => <option key={b.branch_code} value={b.branch_code}>{b.branch_name}</option>)}
                        </select>
                    </div>

                    {/* Class */}
                    <div>
                        <label htmlFor="marks-entry-class" className="label">Class</label>
                        <select
                            id="marks-entry-class"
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
                        <label htmlFor="marks-entry-section" className="label">Section</label>
                        <select
                            id="marks-entry-section"
                            value={selectedSection}
                            onChange={e => setSelectedSection(e.target.value)}
                            className="select"
                        >
                            <option value="">Select Section</option>
                            {sections.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                    </div>

                    {/* Test */}
                    <div>
                        <label htmlFor="marks-entry-test" className="label">Test</label>
                        <select
                            id="marks-entry-test"
                            value={selectedTestId}
                            onChange={e => setSelectedTestId(e.target.value)}
                            className="select"
                        >
                            <option value="">Select Test</option>
                            {tests.map(t => <option key={t.test_id} value={t.test_id}>{t.test_name}</option>)}
                            {/* Note: t.test_id here is the generic ID, not class_test.id */}
                        </select>
                    </div>

                    {/* Subject */}
                    <div>
                        <label htmlFor="marks-entry-subject" className="label">Subject</label>
                        <select
                            id="marks-entry-subject"
                            value={selectedSubjectId}
                            onChange={e => setSelectedSubjectId(e.target.value)}
                            className="select"
                        >
                            <option value="">Select Subject</option>
                            {subjects.map(s => <option key={s.id} value={s.id}>{s.subject_name}</option>)}
                        </select>
                    </div>
                </div>

                <div className="flex justify-end">
                    <button
                        type="button"
                        onClick={handleGetMarks}
                        disabled={loading || !selectedTestId || !selectedSubjectId}
                        className="btn btn-primary w-full sm:w-auto"
                    >
                        {loading ? "Loading..." : "Get Marks"}
                    </button>
                </div>
            </div>

            {/* Message */}
            {message && (
                <Alert tone={message.type === 'error' ? 'danger' : 'success'}>
                    {message.text}
                </Alert>
            )}

            {/* Grid */}
            {students.length > 0 && (
                <div className="card">
                    <div className="card-header">
                        <span className="section-title">
                            Max Marks: {subjectTotalMarks}
                        </span>
                        <div className="text-sm text-neutral-500">
                            Valid inputs: 0-{subjectTotalMarks}, "AB" (Absent)
                        </div>
                    </div>

                    <div className="table-wrap rounded-none border-0">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>S.No</th>
                                    <th>Roll No</th>
                                    <th>Admission No</th>
                                    <th>Student Name</th>
                                    <th>Marks</th>
                                    <th>Grade</th>
                                    <th>Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {students.map((student, index) => (
                                    <tr key={student.student_id}>
                                        <td className="whitespace-nowrap text-neutral-500">{index + 1}</td>
                                        <td className="whitespace-nowrap">{student.roll_number}</td>
                                        <td className="whitespace-nowrap text-neutral-500">{student.admission_no}</td>
                                        <td className="whitespace-nowrap font-medium text-neutral-900">{student.name}</td>
                                        <td className="whitespace-nowrap">
                                            <input
                                                type="text"
                                                aria-label={`Marks for ${student.name}`}
                                                value={student.is_absent ? 'AB' : (student.marks_obtained !== null && student.marks_obtained !== undefined ? String(student.marks_obtained).split('.')[0] : '')}
                                                onChange={(e) => handleInputChange(student.student_id, e.target.value)}
                                                onBlur={() => handleInputBlur(student.student_id)}
                                                className={`input input-sm input-compact w-24
                                                ${student.is_absent ? 'bg-danger-50 border-danger-300 text-danger-700 font-bold' : ''}
                                            `}
                                                placeholder="-"
                                            />
                                        </td>
                                        <td className="whitespace-nowrap font-bold text-neutral-700">
                                            {student.grade || '-'}
                                        </td>
                                        <td className="whitespace-nowrap">
                                            {student.is_absent ? (
                                                <span className="badge badge-danger">
                                                    Absent
                                                </span>
                                            ) : (student.marks_obtained !== '' && student.marks_obtained !== null && student.marks_obtained !== undefined) ? (
                                                <span className="badge badge-success">
                                                    Present
                                                </span>
                                            ) : (
                                                <span className="text-neutral-400">-</span>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {/* Actions stay in reach while scrolling a long class list */}
                    <div className="sticky bottom-0 z-10 flex flex-col-reverse gap-2 rounded-b-xl border-t border-neutral-200 bg-neutral-50 px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
                        <button
                            type="button"
                            onClick={handleCancel}
                            disabled={saving}
                            className="btn btn-ghost w-full sm:w-auto"
                        >
                            Cancel
                        </button>


                        <button
                            type="button"
                            onClick={handleDownloadExcel}
                            disabled={saving || students.length === 0}
                            className="btn btn-secondary w-full sm:w-auto"
                        >
                            <FileDown size={18} aria-hidden="true" />
                            Download Excel
                        </button>

                        <button
                            type="button"
                            onClick={handleSave}
                            disabled={saving}
                            className="btn btn-primary w-full sm:w-auto"
                        >
                            <Save size={18} aria-hidden="true" />
                            {saving ? "Saving..." : "Save Marks"}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default MarksEntry;
