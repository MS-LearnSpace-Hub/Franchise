import React, { useEffect, useId, useRef, useState } from "react";
import { GraduationCap, ChevronDown, ChevronRight } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { EmptyState } from "../ui";
import SubjectMaster from "./SubjectMaster";
import ClassSubjectAssignment from "./ClassSubjectAssignment";
import ClassTestAssignment from "./ClassTestAssignment";
import AssignStudentSubjects from "./AssignStudentSubjects";
import TestTypeManager from "./TestTypeManager";
import AssignSubjectTests from "./AssignSubjectTests";
import AssignStudentTests from "./AssignStudentTests";
import GradeScaleManager from "./GradeScaleManager";
import MarksEntry from "./MarksEntry";
import MarksUpload from "./MarksUpload";
import StudentReportCard from "./StudentReportCard";
import SetExamAttendance from "./SetExamAttendance";
import MarksEntryAllSubjects from "./MarksEntryAllSubjects";


// --- Types ---
type AcademicView =
    | "HOME"
    | "SUBJECTS"
    | "ASSIGN_STUDENT_SUBJECTS"
    | "ASSIGN_SUBJECTS"
    | "SUBJECTWISE_MARKS"
    | "CREATE_TEST"
    | "ASSIGN_SUBJECT_TESTS"
    | "ASSIGN_STUDENT_TESTS"
    | "GRADING"
    | "ADD_EXAM"
    | "MARKS_ENTRY_SUBJECT"
    | "MARKS_ENTRY_UPLOAD"
    | "MARKS_ENTRY_ALL_SUBJECTS"
    | "ACADEMIC_SETTING"
    | "STUDENT_REPORT_CARD"
    | "SET_EXAM_ATTENDANCE";

interface DropdownItem {
    label: string;
    onClick?: () => void;
    disabled?: boolean;
}

interface DropdownProps {
    title: string;
    items: DropdownItem[];
}

// --- Reusable Dropdown ---
const NavDropdown: React.FC<DropdownProps> = ({ title, items }) => {
    const [isOpen, setIsOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);
    const menuId = useId();

    // Touch / keyboard support: close on outside press or Escape.
    useEffect(() => {
        if (!isOpen) return;
        const onPointer = (event: MouseEvent | TouchEvent) => {
            if (rootRef.current && !rootRef.current.contains(event.target as Node)) setIsOpen(false);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") setIsOpen(false);
        };
        document.addEventListener("mousedown", onPointer);
        document.addEventListener("touchstart", onPointer);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", onPointer);
            document.removeEventListener("touchstart", onPointer);
            document.removeEventListener("keydown", onKey);
        };
    }, [isOpen]);

    return (
        <div
            ref={rootRef}
            className="sm:relative"
            onMouseEnter={() => setIsOpen(true)}
            onMouseLeave={() => setIsOpen(false)}
        >
            <button
                type="button"
                className={`btn btn-secondary w-full justify-between sm:w-auto ${isOpen ? "border-primary-300 bg-primary-50 text-primary-800" : ""}`}
                aria-haspopup="menu"
                aria-expanded={isOpen}
                aria-controls={menuId}
                onClick={() => setIsOpen(true)}
            >
                <span className="truncate">{title}</span>
                <ChevronDown size={14} className={`shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>

            {isOpen && (
                <div
                    id={menuId}
                    role="menu"
                    aria-label={title}
                    className="menu absolute left-0 right-0 top-full z-50 max-h-[60dvh] overflow-y-auto sm:right-auto sm:w-64"
                >
                    {items.map((item, idx) => (
                        <button
                            key={idx}
                            type="button"
                            role="menuitem"
                            onClick={item.disabled ? undefined : item.onClick}
                            disabled={item.disabled}
                            className={`menu-item min-h-[2.5rem] ${item.disabled
                                ? "cursor-not-allowed text-neutral-400 hover:bg-transparent"
                                : "hover:text-primary-700"
                                }`}
                        >
                            {item.label}
                            {item.disabled && (
                                <span className="ml-2 text-xs">(Coming soon)</span>
                            )}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};

// --- Main ERP Component ---
const Academics: React.FC = () => {
    const [view, setView] = useState<AcademicView>("HOME");
    const { hasPermission } = useAuth();

    const canSubjectMaster = hasPermission('academics.academic.subject-master', 'read');
    // const canTimetable = hasPermission('academics.timetable.timetable-management', 'read');
    const canClassSubjects = hasPermission('academics.academic.class-subject-assignment', 'read');
    const canStudentSubjects = hasPermission('academics.academic.assign-student-subjects', 'read');
    const canSubjectTests = hasPermission('academics.academic.assign-subject-tests', 'read');
    const canStudentTests = hasPermission('academics.academic.assign-student-tests', 'read');
    const canTestType = hasPermission('academics.academic.test-type-manager', 'read');
    const canClassTest = hasPermission('academics.academic.class-test-assignment', 'read');
    const canGrading = hasPermission('academics.academic.grade-scale-manager', 'read');
    const canMarksEntry = hasPermission('academics.academic.marks-entry', 'read');
    const canMarksEntryAll = hasPermission('academics.academic.marks-entry-all-subjects', 'read');
    const canMarksUpload = hasPermission('academics.academic.marks-upload', 'read');
    const canExamAttendance = hasPermission('attendance.attendance.set-exam-attendance', 'read');
    const canReportCard = hasPermission('home.dashboard.student-report-card', 'read');

    const enterMarksItems = [
        ...(canMarksEntry ? [{ label: "Subject Wise", onClick: () => setView("MARKS_ENTRY_SUBJECT") }] : []),
        ...(canMarksEntryAll ? [{ label: "Enter All Subject Marks", onClick: () => setView("MARKS_ENTRY_ALL_SUBJECTS") }] : []),
        ...(canMarksUpload ? [{ label: "Upload Exam Marks", onClick: () => setView("MARKS_ENTRY_UPLOAD") }] : []),
    ];

    const academicActionItems = [
        ...(canClassSubjects ? [{ label: "Assign Class Subjects", onClick: () => setView("ASSIGN_SUBJECTS") }] : []),
        ...(canStudentSubjects ? [{ label: "Assign Student Subjects", onClick: () => setView("ASSIGN_STUDENT_SUBJECTS") }] : []),
        ...(canSubjectTests ? [{ label: "Assign Subject Tests", onClick: () => setView("ASSIGN_SUBJECT_TESTS") }] : []),
        ...(canStudentTests ? [{ label: "Assign Test to Students", onClick: () => setView("ASSIGN_STUDENT_TESTS") }] : []),
        ...(canExamAttendance ? [{ label: "Set Exam Attendance", onClick: () => setView("SET_EXAM_ATTENDANCE") }] : []),
    ];

    const mastersItems = [
        ...(canSubjectMaster ? [{ label: "Subjects", onClick: () => setView("SUBJECTS") }] : []),
        // ...(canTimetable ? [{ label: "Timetable", onClick: () => setView("TIMETABLE") }] : []),
        ...(canTestType ? [{ label: "Create Test", onClick: () => setView("CREATE_TEST") }] : []),
        ...(canClassTest ? [{ label: "Add Exam", onClick: () => setView("ADD_EXAM") }] : []),
        ...(canGrading ? [{ label: "Grading", onClick: () => setView("GRADING") }] : []),
    ];

    const reportsItems = [
        ...(canReportCard ? [{ label: "Student Report Card", onClick: () => setView("STUDENT_REPORT_CARD") }] : []),
    ];

    // Breadcrumb trail: built from the same menu lists, so it only names screens
    // the user can actually reach.
    const menuGroups = [
        { title: "Enter Marks", items: enterMarksItems },
        { title: "Academic Actions", items: academicActionItems },
        { title: "Masters", items: mastersItems },
        { title: "Reports", items: reportsItems },
    ];
    const viewLabels: Partial<Record<AcademicView, string>> = {
        MARKS_ENTRY_SUBJECT: "Subject Wise",
        MARKS_ENTRY_ALL_SUBJECTS: "Enter All Subject Marks",
        MARKS_ENTRY_UPLOAD: "Upload Exam Marks",
        ASSIGN_SUBJECTS: "Assign Class Subjects",
        ASSIGN_STUDENT_SUBJECTS: "Assign Student Subjects",
        ASSIGN_SUBJECT_TESTS: "Assign Subject Tests",
        ASSIGN_STUDENT_TESTS: "Assign Test to Students",
        SET_EXAM_ATTENDANCE: "Set Exam Attendance",
        SUBJECTS: "Subjects",
        CREATE_TEST: "Create Test",
        ADD_EXAM: "Add Exam",
        GRADING: "Grading",
        STUDENT_REPORT_CARD: "Student Report Card",
    };
    const currentLabel = viewLabels[view];
    const currentGroup = currentLabel
        ? menuGroups.find((g) => g.items.some((i) => i.label === currentLabel))?.title
        : undefined;

    const breadcrumb = (
        <nav aria-label="Breadcrumb" className="no-print mb-3 min-w-0">
            <ol className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-sm text-neutral-500">
                <li>
                    <a href="#academic" className="rounded hover:text-neutral-900 hover:underline">Academic</a>
                </li>
                <li className="flex items-center gap-1">
                    <ChevronRight size={14} className="shrink-0 text-neutral-400" aria-hidden="true" />
                    {view === "HOME" ? (
                        <span aria-current="page" className="font-semibold text-neutral-900">Academics Management</span>
                    ) : (
                        <button type="button" onClick={() => setView("HOME")} className="rounded hover:text-neutral-900 hover:underline">
                            Academics Management
                        </button>
                    )}
                </li>
                {view !== "HOME" && currentGroup && (
                    <li className="flex items-center gap-1">
                        <ChevronRight size={14} className="shrink-0 text-neutral-400" aria-hidden="true" />
                        <span>{currentGroup}</span>
                    </li>
                )}
                {view !== "HOME" && currentLabel && (
                    <li className="flex min-w-0 items-center gap-1">
                        <ChevronRight size={14} className="shrink-0 text-neutral-400" aria-hidden="true" />
                        <span aria-current="page" className="truncate font-semibold text-neutral-900">{currentLabel}</span>
                    </li>
                )}
            </ol>
        </nav>
    );

    return (
        <div className="flex flex-col">
            {/* Header - Only show if NO sub-view is selected (HOME) */}
            {view === "HOME" && (
                <div className="px-3 pt-3 sm:px-6 sm:pt-6">
                    {breadcrumb}
                    <div className="page-header !mb-0">
                        <div className="flex min-w-0 items-center gap-3">
                            <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700 sm:flex" aria-hidden="true">
                                <GraduationCap size={20} />
                            </span>
                            <div className="min-w-0">
                                <h1 className="page-title truncate">Academics Management</h1>
                                <p className="page-subtitle">Marks entry, subject and test assignments, masters and reports.</p>
                            </div>
                        </div>
                    </div>

                    {/* Menu bar: 2-up grid on phones (menus open full width below it), inline row from sm up */}
                    <nav aria-label="Academics menu" className="relative mt-3 grid grid-cols-2 gap-2 sm:mt-4 sm:flex sm:flex-wrap">
                        {enterMarksItems.length > 0 && (
                            <NavDropdown title="Enter Marks" items={enterMarksItems} />
                        )}
                        {academicActionItems.length > 0 && (
                            <NavDropdown title="Academic Actions" items={academicActionItems} />
                        )}
                        {mastersItems.length > 0 && (
                            <NavDropdown title="Masters" items={mastersItems} />
                        )}
                        {reportsItems.length > 0 && (
                            <NavDropdown title="Reports" items={reportsItems} />
                        )}
                    </nav>
                </div>
            )}

            {/* Content Area */}
            <div className={`min-w-0 ${view === 'ADD_EXAM' ? 'p-2' : 'p-3 sm:p-6'}`}>

                {view !== "HOME" && breadcrumb}

                {view !== "HOME" && (
                    <button
                        type="button"
                        onClick={() => setView("HOME")}
                        className="no-print btn btn-ghost btn-sm mb-3 -ml-1"
                    >
                        ← Back to Menu
                    </button>
                )}

                {view === "HOME" && (
                    <div className="card">
                        <EmptyState
                            icon={<GraduationCap size={24} />}
                            title="Academics"
                            description="Select an action from the menu above to manage academic data."
                        />
                    </div>
                )}

                {view === "SUBJECTS" && <SubjectMaster />}
                {view === "ASSIGN_SUBJECTS" && <ClassSubjectAssignment />}
                {view === "ASSIGN_STUDENT_SUBJECTS" && <AssignStudentSubjects />}
                {view === "ASSIGN_SUBJECT_TESTS" && <AssignSubjectTests />}
                {view === "ASSIGN_STUDENT_TESTS" && <AssignStudentTests />}
                {view === "CREATE_TEST" && <TestTypeManager />}
                {view === "ADD_EXAM" && <ClassTestAssignment />}
                {view === "GRADING" && <GradeScaleManager />}
                {view === "MARKS_ENTRY_SUBJECT" && <MarksEntry />}
                {view === "MARKS_ENTRY_UPLOAD" && <MarksUpload />}
                {view === "STUDENT_REPORT_CARD" && <StudentReportCard />}
                {view === "SET_EXAM_ATTENDANCE" && <SetExamAttendance />}
                {/* {view === "TIMETABLE" && <Timetable />} */}
                {view === "MARKS_ENTRY_ALL_SUBJECTS" && <MarksEntryAllSubjects />}

                {!["HOME", "SUBJECTS", "ASSIGN_SUBJECTS", "ASSIGN_STUDENT_SUBJECTS"].includes(view) && (
                    <div className="text-neutral-500">
                        {/*This module will be enabled soon.*/}
                    </div>
                )}
            </div>
        </div>
    );
};

export default Academics;
