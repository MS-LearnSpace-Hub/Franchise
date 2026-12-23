import React, { useState, useEffect } from 'react';
import { Page } from '../App';
import { ChevronDownIcon } from './icons';
import { Student } from '../types';
import * as XLSX from "xlsx";
import { saveAs } from "file-saver";
import api from '../api';
import { notify, confirmDialog, EmptyState } from '../ui';

const getNormalizedBranch = (): string => {
    const b = localStorage.getItem('currentBranch') || 'All';
    if (b === 'All Locations' || b === 'All Branches' || b === 'All') {
        return 'All';
    }
    return b;
};


interface StudentAttendanceProps {
    navigateTo: (page: Page) => void;
    defaultTab?: AttendanceTab;
}

type AttendanceTab = 'take' | 'today' | 'register' | 'delete' | 'absent-report';

interface AttendanceHeaderProps {
    activeTab: AttendanceTab;
    onTabChange: (tab: AttendanceTab) => void;
    onAction: (action: string) => void;
    navigateTo?: (page: Page) => void;
}

const AttendanceHeader: React.FC<AttendanceHeaderProps> = ({ activeTab, onTabChange, onAction, navigateTo }) => {
    const [openDropdown, setOpenDropdown] = useState<string | null>(null);
    const Dropdown: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => {
        const isOpen = openDropdown === title;
        return (
            <div className="relative inline-block text-left">
                <button
                    type="button"
                    className="btn btn-secondary"
                    aria-haspopup="menu"
                    aria-expanded={isOpen}
                    onClick={() => setOpenDropdown(isOpen ? null : title)}
                    onBlur={() => setTimeout(() => setOpenDropdown(null), 200)}
                >
                    {title}
                    <ChevronDownIcon className="h-4 w-4" aria-hidden="true" />
                </button>
                {isOpen && (
                    <div className="menu absolute left-0 top-full mt-1.5 w-64 max-w-[calc(100vw-2rem)] sm:left-auto sm:right-0">
                        <div role="menu" aria-orientation="vertical">
                            {children}
                        </div>
                    </div>
                )}
            </div>
        );
    };

    const DropdownItem: React.FC<{ children: React.ReactNode, action?: string }> = ({ children, action }) => (
        <a
            href="#"
            className="menu-item"
            role="menuitem"
            onClick={(e) => {
                e.preventDefault();
                if (action) onAction(action);
            }}
        >
            {children}
        </a>
    );

    return (
        <>
            <div className="page-header">
                <div className="min-w-0">
                    <h1 className="page-title">Student Attendance</h1>
                    <p className="page-subtitle">
                        <span className="badge badge-neutral">Non Biometric</span>
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Dropdown title="Reports">
                        <DropdownItem action="Absent Report">Absent Report</DropdownItem>
                        <DropdownItem action="SMS">Send SMS To All Present Students</DropdownItem>
                        <DropdownItem action="Month Report">Month Report</DropdownItem>
                    </Dropdown>
                    <button type="button" className="btn btn-secondary" onClick={() => navigateTo?.('student-administration')}>Student Directory</button>
                </div>
            </div>
            <div className="tabs mb-4" role="tablist" aria-label="Attendance views">
                <button type="button" role="tab" aria-selected={activeTab === 'take'} className="tab" onClick={() => onTabChange('take')}>Take Attendance</button>
                <button type="button" role="tab" aria-selected={activeTab === 'register'} className="tab" onClick={() => onTabChange('register')}>Register View</button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'delete'}
                    className={`tab ${activeTab === 'delete' ? '!border-danger-600 !text-danger-700' : 'text-danger-600 hover:text-danger-700'}`}
                    onClick={() => onTabChange('delete')}
                >
                    Delete Attendance
                </button>
            </div>
        </>
    );
};


const TakeAttendanceForm: React.FC = () => {
    const [students, setStudents] = useState<Student[]>([]);
    const [attendance, setAttendance] = useState<{ [key: number]: string }>({});
    const [selectedClass, setSelectedClass] = useState('');
    const [selectedSection, setSelectedSection] = useState('');
    const [attendanceDate, setAttendanceDate] = useState(new Date().toISOString().split('T')[0]);
    const [loading, setLoading] = useState(false);
    const [classOptions, setClassOptions] = useState<{ id: number, class_name: string }[]>([]);
    const [sectionOptions, setSectionOptions] = useState<string[]>([]);
    const [isUpdateMode, setIsUpdateMode] = useState(false);
    const [updateCount, setUpdateCount] = useState<number>(0);
    const [lastModified, setLastModified] = useState<string | null>(null);
   const [dateBlocked, setDateBlocked] = useState<{ blocked: boolean; reason: string }>({ blocked: false, reason: '' });
// const [smsSelected, setSmsSelected] = useState<Set<number>>(new Set());
// const [sendingSms, setSendingSms]   = useState(false);
// const [smsResult,  setSmsResult]    = useState<{sent:number;failed:number;skipped:number}|null>(null);
    useEffect(() => {
        api.get('/classes')
            .then(res => setClassOptions(res.data.classes || []))
            .catch(err => console.error("Failed to load classes", err));
    }, []);

    useEffect(() => {
        if (!selectedClass) {
            setSectionOptions([]);
            setSelectedSection('');
            return;
        }

        const branch = getNormalizedBranch();
        const academicYear = localStorage.getItem('academicYear') || '';
        api.get('/sections', {
            params: {
                class: selectedClass,
                branch,
                academic_year: academicYear,
            }
        })
            .then(res => setSectionOptions(res.data.sections || []))
            .catch(err => {
                console.error("Failed to load sections", err);
                setSectionOptions([]);
            });
    }, [selectedClass]);


    const handleGetStudents = async () => {
        if (!selectedClass) {
            notify("Please select a class", 'warning');
            return;
        }
        setLoading(true);
        setDateBlocked({ blocked: false, reason: '' });
        try {
            const globalBranch = getNormalizedBranch();
            const branchParam = globalBranch === "All Branches" || globalBranch === "All" ? "All" : globalBranch;

            // Pre-check: Is this date a holiday or weekoff?
            try {
                const checkRes = await api.post('/config/check-date', {
                    date: attendanceDate,
                    branch_name: branchParam,
                    class_name: selectedClass,
                });
                if (checkRes.data?.is_holiday || checkRes.data?.is_weekoff) {
                    setDateBlocked({ blocked: true, reason: checkRes.data.reason || 'Holiday / Weekoff' });
                    setStudents([]);
                    setAttendance({});
                    setLoading(false);
                    return;
                }
            } catch (checkErr) {
                console.error('Date check failed, proceeding:', checkErr);
            }

            const res = await api.get('/attendance', {
                params: {
                    class: selectedClass,
                    section: selectedSection,
                    date: attendanceDate,
                    branch: branchParam
                }
            });

            const fetchedStudents = res.data.students || [];
            const existingAttendance = res.data.attendance || {};

            setStudents(fetchedStudents);
            setUpdateCount(res.data.class_update_count || 0);
            setLastModified(res.data.last_modified);

            // Build attendance map
            const initialAttendance: { [key: number]: string } = {};
            fetchedStudents.forEach((s: any) => {
                const status = existingAttendance[s.student_id] || 'Present';
                initialAttendance[s.student_id] = status;
            });

            setAttendance(initialAttendance);

            // 🔥 NEW: Detect first-time or update mode
            const hasExisting = Object.keys(existingAttendance).length > 0;
            setIsUpdateMode(hasExisting);

        } catch (error) {
            console.error("Error fetching students:", error);
            notify("Failed to fetch students", 'error');
        } finally {
            setLoading(false);
        }
    };

    const handleStatusChange = (studentId: number, status: string) => {
        setAttendance(prev => ({ ...prev, [studentId]: status }));
    };

    const markAll = (status: string) => {
        const updated = students.reduce((acc, student) => {
            if (!(student as any).is_locked) {
                acc[student.student_id!] = status;
            } else {
                // keep old status if locked
                acc[student.student_id!] = attendance[student.student_id!];
            }
            return acc;
        }, {} as { [key: number]: string });
        setAttendance(updated);
    };

    const handleDeleteDateAttendance = async () => {
        if (!selectedClass || !attendanceDate) return;
        if (!(await confirmDialog(`Are you sure you want to delete ALL attendance records for Class ${selectedClass}${selectedSection ? ` (Section ${selectedSection})` : ''} on ${attendanceDate}?\nThis will remove attendance for all students on this date.`))) {
            return;
        }
        setLoading(true);
        try {
            const academicYear = localStorage.getItem('academicYear') || '';
            const res = await api.delete('/attendance', {
                data: {
                    date: attendanceDate,
                    class: selectedClass,
                    section: selectedSection,
                    academic_year: academicYear
                }
            });
            notify(res.data?.message || "Attendance deleted successfully for this date.");
            handleGetStudents();
        } catch (error: any) {
            console.error("Delete attendance error", error);
            notify(`Failed to delete attendance: ${error.response?.data?.error || error.message}`, 'error');
        } finally {
            setLoading(false);
        }
    };

    // const absentIds = students
    //     .filter(s => attendance[s.student_id!] === 'Absent')
    //     .map(s => s.student_id!);

    // const toggleSmsSelect = (id: number) => {
    //     setSmsSelected(prev => {
    //         const next = new Set(prev);
    //         next.has(id) ? next.delete(id) : next.add(id);
    //         return next;
    //     });
    // };

    // const toggleSelectAllAbsent = (checked: boolean) => {
    //     setSmsSelected(checked ? new Set(absentIds) : new Set());
    // };

    // const handleSendSms = async () => {
    //     if (smsSelected.size === 0) return;
    //     if (!window.confirm(`Send SMS to parents of ${smsSelected.size} student(s)?`)) return;
    //     setSendingSms(true);
    //     setSmsResult(null);
    //     try {
    //         const res = await api.post('/attendance/send-sms', {
    //             date: attendanceDate,
    //             student_ids: Array.from(smsSelected)
    //         });
    //         setSmsResult(res.data);
    //         setSmsSelected(new Set());
    //     } catch (err: any) {
    //         alert(`SMS error: ${err.response?.data?.error || err.message}`);
    //     } finally {
    //         setSendingSms(false);
    //     }
    // };

    const handleSave = async () => {
        setLoading(true);
        try {
            const payload = {
                date: attendanceDate,
                attendance: Object.entries(attendance).map(([studentId, status]) => ({
                    student_id: parseInt(studentId),
                    date: attendanceDate,
                    status: status
                }))
            };

            await api.post('/attendance', payload);
            notify("Attendance saved successfully!", 'success');
            handleGetStudents();
        } catch (error) {
            console.error("Error saving attendance:", error);
            notify("Failed to save attendance", 'error');
        } finally {
            setLoading(false);
        }
    };

    return (
        <section className="card">
            <header className="card-header">
                <h2 className="section-title">Take Attendance</h2>
            </header>
            <div className="card-body space-y-4">
                <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                        <label htmlFor="att-take-date" className="label">Attendance Date</label>
                        <input
                            id="att-take-date"
                            type="date"
                            value={attendanceDate}
                            onChange={(e) => setAttendanceDate(e.target.value)}
                            max={new Date().toISOString().split('T')[0]}
                            className="input"
                        />
                    </div>
                    <div>
                        <label htmlFor="att-take-class" className="label">Class</label>
                        <select
                            id="att-take-class"
                            value={selectedClass}
                            onChange={e => setSelectedClass(e.target.value)}
                            className="select"
                        >
                            <option value="">--Select Class--</option>
                            {classOptions.map(c => (
                                <option key={c.id} value={c.class_name}>{c.class_name}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="att-take-section" className="label">Section</label>
                        <select
                            id="att-take-section"
                            value={selectedSection}
                            onChange={e => setSelectedSection(e.target.value)}
                            className="select"
                        >
                            <option value="">--All Sections--</option>
                            {sectionOptions.map(section => <option key={section} value={section}>{section}</option>)}
                        </select>
                    </div>
                    <button type="button" onClick={handleGetStudents} disabled={loading} className="btn btn-primary w-full">
                        {loading ? 'Loading...' : 'Get Students'}
                    </button>
                </div>

                {dateBlocked.blocked && (
                    <div className="alert alert-danger" role="alert">
                        <span className="text-xl leading-none" aria-hidden="true">🚫</span>
                        <div className="min-w-0">
                            <p className="font-semibold">Attendance Blocked</p>
                            <p>{dateBlocked.reason} — Attendance cannot be taken on this date.</p>
                        </div>
                    </div>
                )}

                {students.length > 0 && (
                    <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                            <button type="button" onClick={() => markAll('Present')} className="btn btn-sm btn-secondary text-accent-700">Mark All Present</button>
                            <button type="button" onClick={() => markAll('Absent')} className="btn btn-sm btn-danger-outline">Mark All Absent</button>
                            <button type="button" onClick={() => markAll('')} className="btn btn-sm btn-ghost">Clear All</button>
                            {isUpdateMode && (
                                <button
                                    type="button"
                                    onClick={handleDeleteDateAttendance}
                                    disabled={loading}
                                    className="btn btn-sm btn-danger w-full sm:ml-auto sm:w-auto"
                                >
                                    Delete Attendance for {attendanceDate}
                                </button>
                            )}
                        </div>
                        <div className="table-wrap">
                            <table className="data-table table-stack">
                                <thead>
                                    <tr>
                                        {/* <th className="px-4 py-2 w-8"></th> */}
                                        <th>Roll No.</th>
                                        <th>Adm No.</th>
                                        <th>Student Name</th>
                                        <th>Father Name</th>
                                        <th>Phone</th>
                                        <th>Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {students.map(student => (
                                        <tr key={student.student_id}>
                                            {/* <td className="px-4 py-2">
                                                {attendance[student.student_id!] === 'Absent' ? (
                                                    <input
                                                        type="checkbox"
                                                        checked={smsSelected.has(student.student_id!)}
                                                        onChange={() => toggleSmsSelect(student.student_id!)}
                                                        className="h-4 w-4 accent-violet-600 cursor-pointer"
                                                    />
                                                ) : (
                                                    <span className="block w-4" />
                                                )}
                                            </td> */}
                                            <td data-label="Roll No." className="sm:whitespace-nowrap">{student.rollNo}</td>
                                            <td data-label="Adm No." className="sm:whitespace-nowrap">{student.admNo}</td>
                                            <td data-label="Student Name" data-primary className="font-medium text-neutral-900 sm:whitespace-nowrap">{student.name}</td>
                                            <td data-label="Father Name" className="text-neutral-500 sm:whitespace-nowrap">{student.father}</td>
                                            <td data-label="Phone" className="text-neutral-500 sm:whitespace-nowrap">{student.smsNo || student.fatherMobile}</td>
                                            <td data-label="Status" className="sm:whitespace-nowrap">
                                                <div className="flex items-center gap-2" role="radiogroup" aria-label={`Attendance status for ${student.name}`}>
                                                    {[
                                                        { val: 'Present', label: 'P', color: 'green' },
                                                        { val: 'Absent', label: 'A', color: 'red' },
                                                    ].map(opt => {
                                                        const colorMap: { [key: string]: { text: string; ring: string; label: string; selected: string } } = {
                                                            green: { text: 'text-green-600', ring: 'focus:ring-green-500', label: 'text-green-700', selected: 'border-accent-300 bg-accent-50' },
                                                            red: { text: 'text-red-600', ring: 'focus:ring-red-500', label: 'text-red-700', selected: 'border-danger-300 bg-danger-50' },
                                                        };
                                                        const classes = colorMap[opt.color];
                                                        return (
                                                            <label
                                                                key={opt.val}
                                                                title={opt.val}
                                                                className={`inline-flex h-10 min-w-[3.5rem] cursor-pointer items-center justify-center gap-1.5 rounded-md border px-3 ${attendance[student.student_id!] === opt.val ? classes.selected : 'border-neutral-200 bg-white'}`}
                                                            >
                                                                <input
                                                                    type="radio"
                                                                    name={`status-${student.student_id}`}
                                                                    aria-label={opt.val}
                                                                    checked={attendance[student.student_id!] === opt.val}
                                                                    onChange={() => {
                                                                        if ((student as any).is_locked) {
                                                                            notify("This student record is locked for this academic year.", 'warning');
                                                                        } else {
                                                                            handleStatusChange(student.student_id!, opt.val);
                                                                        }
                                                                    }}
                                                                    disabled={(student as any).is_locked}
                                                                    className={`h-5 w-5 ${classes.text} border-gray-300 ${classes.ring} ${(student as any).is_locked ? 'cursor-not-allowed opacity-50' : ''}`}
                                                                    title={(student as any).is_locked ? 'Record locked (Promoted)' : ''}
                                                                />
                                                                <span className={`${classes.label} font-semibold`}>{opt.label}</span>
                                                            </label>
                                                        );
                                                    })}
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <div className="flex flex-col items-stretch gap-1 sm:items-end">
                            <button
                                type="button"
                                onClick={handleSave}
                                disabled={loading}
                                className={`btn ${isUpdateMode ? "btn-primary" : "btn-success"} w-full sm:w-auto`}
                            >
                                {loading
                                    ? (isUpdateMode ? "Updating..." : "Saving...")
                                    : (isUpdateMode ? `Update Attendance (Updates: ${updateCount})` : "Save Attendance")
                                }
                            </button>
                            {isUpdateMode && lastModified && (
                                <div className="text-xs text-neutral-500 sm:text-right">
                                    Last Modified: {new Date(lastModified).toLocaleString()}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </section>
    )
};

const RegisterViewTab: React.FC = () => {
    const [selectedClass, setSelectedClass] = useState('');
    const [selectedSection, setSelectedSection] = useState('');
    const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
    const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
    const [classOptions, setClassOptions] = useState<{ id: number, class_name: string }[]>([]);
    const [sectionOptions, setSectionOptions] = useState<string[]>([]);
    const [reportData, setReportData] = useState<any>(null);
    const [blockedDates, setBlockedDates] = useState<{ [date: string]: string }>({});
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        api.get('/classes')
            .then(res => setClassOptions(res.data.classes || []))
            .catch(err => console.error("Failed to load classes", err));
    }, []);

    useEffect(() => {
        if (!selectedClass) {
            setSectionOptions([]);
            setSelectedSection('');
            return;
        }

        const branch = getNormalizedBranch();
        const academicYear = localStorage.getItem('academicYear') || '';
        api.get('/sections', {
            params: {
                class: selectedClass,
                branch,
                academic_year: academicYear,
            }
        })
            .then(res => setSectionOptions(res.data.sections || []))
            .catch(err => {
                console.error("Failed to load sections", err);
                setSectionOptions([]);
            });
    }, [selectedClass]);

    const handleGetReport = async () => {
        if (!selectedClass) {
            notify("Please select a class", 'warning');
            return;
        }
        setLoading(true);
        try {
            const globalBranch = getNormalizedBranch();
            const branchParam = globalBranch === "All Branches" || globalBranch === "All" ? "All" : globalBranch;
            const res = await api.get('/attendance', {
                params: {
                    class: selectedClass,
                    section: selectedSection,
                    month: selectedMonth,
                    year: selectedYear,
                    branch: branchParam
                }
            });
            setReportData(res.data);

            // Fetch blocked dates for this month
            try {
                const blockRes = await api.post('/config/check-month', {
                    month: selectedMonth,
                    year: selectedYear,
                    branch_name: branchParam,
                    class_name: selectedClass,
                });
                setBlockedDates(blockRes.data?.blocked_dates || {});
            } catch (blockErr) {
                console.error('Failed to fetch blocked dates:', blockErr);
                setBlockedDates({});
            }
        } catch (error) {
            console.error("Error fetching report:", error);
            notify("Failed to fetch report", 'error');
        } finally {
            setLoading(false);
        }
    };

    const daysInMonth = new Date(selectedYear, selectedMonth, 0).getDate();
    const daysArray = Array.from({ length: daysInMonth }, (_, i) => i + 1);

    const getStatusColor = (status: string) => {
        switch (status) {
            case 'Present': return 'bg-green-100 text-green-800';
            case 'Absent': return 'bg-red-100 text-red-800';
            case 'Leave': return 'bg-yellow-100 text-yellow-800';
            case 'Holiday': return 'bg-gray-100 text-gray-800';
            case 'Sunday': return 'bg-pink-100 text-pink-800';
            case 'Weekoff': return 'bg-blue-100 text-blue-800';
            default: return '';
        }
    };

    const getStatusShort = (status: string) => {
        return status ? status.charAt(0) : '-';
    };
    const handleExportExcel = () => {
        if (!reportData) return;

        const sheetData: any[] = [];

        // ---- Header Row ----
        const headerRow = [
            "Student Name",
            "Admission No",
            "Roll No",
            ...daysArray.map(d => d.toString()),
            "Present",
            "Absent",
            "Total Working Days",
            "Attendance %"
        ];

        sheetData.push(headerRow);

        // ---- Student Rows ----
        reportData.students.forEach((student: any) => {
            const attendanceMap = reportData.attendance[student.student_id] || {};

            let presentCount = 0;
            let absentCount = 0;

            const dayValues = daysArray.map(d => {
                const dateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

                // Check if date is blocked
                if (blockedDates[dateStr]) {
                    return "H";
                }

                const status = attendanceMap[dateStr];

                if (status === "Present") {
                    presentCount++;
                    return "P";
                }
                if (status === "Absent") {
                    absentCount++;
                    return "A";
                }
                return "-";
            });

            // Filter blocked dates to only include those in the current month
            const blockedDatesInMonth = Object.keys(blockedDates).filter(dateStr => {
                const dateParts = dateStr.split('-');
                const dateYear = parseInt(dateParts[0], 10);
                const dateMonth = parseInt(dateParts[1], 10);
                return dateYear === selectedYear && dateMonth === selectedMonth;
            }).length;

            const workingDays = daysInMonth - blockedDatesInMonth;
            const percentage = workingDays > 0
                ? ((presentCount / workingDays) * 100).toFixed(1)
                : "0.0";

            sheetData.push([
                student.name,
                student.admNo,
                student.rollNo || "",
                ...dayValues,
                presentCount,
                absentCount,
                workingDays,
                `${percentage}%`
            ]);
        });

        // ---- Create Workbook ----
        const worksheet = XLSX.utils.aoa_to_sheet(sheetData);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Attendance Register");

        // ---- Export ----
        const excelBuffer = XLSX.write(workbook, {
            bookType: "xlsx",
            type: "array"
        });

        const blob = new Blob(
            [excelBuffer],
            { type: "application/octet-stream" }
        );

        saveAs(
            blob,
            `Attendance_${selectedClass}_${selectedMonth}_${selectedYear}.xlsx`
        );
    };

    const handleDeleteStudentMonth = async (student: any) => {
        const monthName = new Date(0, selectedMonth - 1).toLocaleString('default', { month: 'long' });
        if (!(await confirmDialog(`Are you sure you want to delete ALL attendance records for ${student.name} (${student.admNo || ''}) for ${monthName} ${selectedYear}?\n\nThis will remove their attendance for this entire month.`))) {
            return;
        }
        setLoading(true);
        try {
            const res = await api.delete('/attendance', {
                data: {
                    student_id: student.student_id,
                    month: selectedMonth,
                    year: selectedYear
                }
            });
            notify(res.data?.message || `Attendance deleted for ${student.name} for ${monthName}.`);
            handleGetReport();
        } catch (error: any) {
            console.error("Failed to delete month attendance", error);
            notify(`Failed to delete attendance: ${error.response?.data?.error || error.message}`, 'error');
        } finally {
            setLoading(false);
        }
    };

    return (
        <section className="card">
            <header className="card-header">
                <h2 className="section-title">Attendance Register</h2>
                {reportData && (
                    <button type="button" onClick={handleExportExcel} disabled={!reportData} className="btn btn-secondary btn-sm w-full sm:w-auto">
                        Export Excel
                    </button>
                )}
            </header>
            <div className="card-body space-y-4">
                <div className="grid grid-cols-2 items-end gap-4 lg:grid-cols-5">
                    <div>
                        <label htmlFor="att-reg-class" className="label">Class</label>
                        <select id="att-reg-class" value={selectedClass} onChange={e => setSelectedClass(e.target.value)} className="select">
                            <option value="">--Select Class--</option>
                            {classOptions.map(c => <option key={c.id} value={c.class_name}>{c.class_name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="att-reg-section" className="label">Section</label>
                        <select id="att-reg-section" value={selectedSection} onChange={e => setSelectedSection(e.target.value)} className="select">
                            <option value="">--All Sections--</option>
                            {sectionOptions.map(section => <option key={section} value={section}>{section}</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="att-reg-month" className="label">Month</label>
                        <select id="att-reg-month" value={selectedMonth} onChange={e => setSelectedMonth(parseInt(e.target.value))} className="select">
                            {Array.from({ length: 12 }, (_, i) => i + 1)
                                .filter(m => {
                                    const now = new Date();
                                    if (selectedYear > now.getFullYear()) return false;
                                    if (selectedYear === now.getFullYear() && m > (now.getMonth() + 1)) return false;
                                    return true;
                                })
                                .map(m => (
                                    <option key={m} value={m}>{new Date(0, m - 1).toLocaleString('default', { month: 'long' })}</option>
                                ))}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="att-reg-year" className="label">Year</label>
                        <input
                            id="att-reg-year"
                            type="number"
                            inputMode="numeric"
                            value={selectedYear}
                            max={new Date().getFullYear()}
                            onChange={e => setSelectedYear(parseInt(e.target.value))}
                            className="input"
                        />
                    </div>
                    <button type="button" onClick={handleGetReport} disabled={loading} className="btn btn-primary col-span-2 w-full lg:col-span-1">
                        {loading ? 'Loading...' : 'Get Register'}
                    </button>

                </div>

                {reportData && (
                    <div className="table-wrap max-h-[70vh]">
                        <table className="data-table table-sticky table-compact text-xs">
                            <thead>
                                <tr>
                                    <th className="left-0 !z-20 shadow-[1px_0_0_0_rgba(0,0,0,0.1)]">Student</th>
                                    <th className="!text-center">Roll No</th>
                                    {daysArray.map(d => {
                                        const date = new Date(selectedYear, selectedMonth - 1, d);
                                        const dayName = date.toLocaleDateString('en-US', { weekday: 'short' });
                                        const dateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                                        const isBlocked = !!blockedDates[dateStr];
                                        return (
                                            <th key={d} className={`!px-1 !text-center min-w-[2rem] border-l border-neutral-100 ${isBlocked ? '!bg-neutral-300 !text-neutral-600' : ''}`}
                                                title={isBlocked ? blockedDates[dateStr] : undefined}
                                            >
                                                <div className="flex flex-col items-center justify-center leading-tight">
                                                    <span>{d}</span>
                                                    <span className="text-[11px] font-normal normal-case tracking-normal">{isBlocked ? 'H' : dayName}</span>
                                                </div>

                                            </th>

                                        );
                                    })}
                                    <th className="!text-center !bg-primary-50 border-l border-primary-100">Present</th>
                                    <th className="!text-center !bg-primary-50">Absent</th>
                                    <th className="!text-center !bg-primary-50">Total Working Days</th>
                                    <th className="!text-center !bg-primary-50">Attendance %</th>
                                    <th className="!text-center !bg-danger-50 !text-danger-700 border-l border-danger-100">Action</th>
                                </tr>

                            </thead>

                            <tbody>
                                {reportData.students.map((student: any) => {
                                    const studentAttendance = reportData.attendance[student.student_id] || {};

                                    // Calculate Stats
                                    let presentCount = 0;
                                    let absentCount = 0;

                                    daysArray.forEach(d => {
                                        const dateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                                        if (blockedDates[dateStr]) return; // Skip blocked dates
                                        const status = studentAttendance[dateStr];
                                        if (status === 'Present') presentCount++;
                                        if (status === 'Absent') absentCount++;
                                    });

                                    const blockedCount = Object.keys(blockedDates).filter(dateStr => {
                                        const [year, month] = dateStr.split('-').map(Number);
                                        return year === selectedYear && month === selectedMonth;
                                    }).length;
                                    const workingDays = daysInMonth - blockedCount;
                                    const percentage = workingDays > 0 ? ((presentCount / workingDays) * 100).toFixed(1) : '0.0';

                                    return (
                                        <tr key={student.student_id}>
                                            <td className="sticky left-0 z-[5] max-w-[9rem] bg-white font-medium text-neutral-900 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] sm:max-w-none sm:whitespace-nowrap">
                                                <div>{student.name}</div>
                                                <div className="text-[11px] font-normal text-neutral-500">{student.admNo}</div>
                                            </td>
                                            <td className="text-center font-medium text-neutral-700">
                                                {student.rollNo || "-"}
                                            </td>

                                            {daysArray.map(d => {
                                                const dateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                                                const isBlocked = !!blockedDates[dateStr];

                                                if (isBlocked) {
                                                    return (
                                                        <td key={d} className="!px-1 text-center border-l border-neutral-100 bg-neutral-200 text-neutral-500"
                                                            title={blockedDates[dateStr]}
                                                        >
                                                            H
                                                        </td>
                                                    );
                                                }

                                                const status = studentAttendance[dateStr];
                                                return (
                                                    <td key={d} className={`!px-1 text-center border-l border-neutral-100 ${getStatusColor(status)}`}>
                                                        {getStatusShort(status)}
                                                    </td>
                                                );
                                            })}

                                            <td className="text-center font-bold tabular-nums text-accent-700 bg-primary-50 border-l border-primary-100">{presentCount}</td>
                                            <td className="text-center font-bold tabular-nums text-danger-700 bg-primary-50">{absentCount}</td>
                                            <td className="text-center font-semibold tabular-nums text-neutral-700 bg-primary-50">{workingDays}</td>
                                            <td className="text-center font-bold tabular-nums text-primary-700 bg-primary-50">{percentage}%</td>
                                            <td className="text-center border-l border-neutral-100">
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteStudentMonth(student)}
                                                    title={`Delete all attendance for ${student.name} in ${new Date(0, selectedMonth - 1).toLocaleString('default', { month: 'long' })}`}
                                                    className="btn btn-sm btn-danger-outline"
                                                >
                                                    Clear Month
                                                </button>
                                            </td>
                                        </tr>

                                    );

                                })}

                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </section>
    );
};

const MonthlyAttendanceEntryTab: React.FC = () => {
    const [selectedClass, setSelectedClass] = useState('');
    const [selectedSection, setSelectedSection] = useState('');
    const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
    const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
    const [classOptions, setClassOptions] = useState<{ id: number, class_name: string }[]>([]);
    const [sectionOptions, setSectionOptions] = useState<string[]>([]);
    const [students, setStudents] = useState<any[]>([]);
    const [attendanceData, setAttendanceData] = useState<{ [key: string]: string }>({});
    const [originalData, setOriginalData] = useState<{ [key: string]: string }>({});
    const [blockedDates, setBlockedDates] = useState<{ [date: string]: string }>({});
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        api.get('/classes')
            .then(res => setClassOptions(res.data.classes || []))
            .catch(err => console.error("Failed to load classes", err));
    }, []);

    useEffect(() => {
        if (!selectedClass) {
            setSectionOptions([]);
            setSelectedSection('');
            return;
        }

        const branch = getNormalizedBranch();
        const academicYear = localStorage.getItem('academicYear') || '';
        api.get('/sections', {
            params: {
                class: selectedClass,
                branch,
                academic_year: academicYear,
            }
        })
            .then(res => setSectionOptions(res.data.sections || []))
            .catch(err => {
                console.error("Failed to load sections", err);
                setSectionOptions([]);
            });
    }, [selectedClass]);

    const handleGetStudents = async () => {
        if (!selectedClass) {
            notify("Please select a class", 'warning');
            return;
        }
        setLoading(true);
        try {
            const globalBranch = getNormalizedBranch();
            const branchParam = globalBranch === "All Branches" || globalBranch === "All" ? "All" : globalBranch;
            const res = await api.get('/attendance', {
                params: {
                    class: selectedClass,
                    section: selectedSection,
                    month: selectedMonth,
                    year: selectedYear,
                    branch: branchParam
                }
            });

            setStudents(res.data.students || []);

            // Flatten attendance data for easier editing: "studentId-date" -> status
            const flatAttendance: { [key: string]: string } = {};
            const fetchedAttendance = res.data.attendance || {};

            Object.keys(fetchedAttendance).forEach(studentId => {
                const dates = fetchedAttendance[studentId];
                Object.keys(dates).forEach(date => {
                    flatAttendance[`${studentId}_${date}`] = dates[date];
                });
            });

            setAttendanceData(flatAttendance);
            setOriginalData({ ...flatAttendance }); // Deep copy for comparison

            // Fetch blocked dates for this month
            try {
                const blockRes = await api.post('/config/check-month', {
                    month: selectedMonth,
                    year: selectedYear,
                    branch_name: branchParam,
                    class_name: selectedClass,
                });
                setBlockedDates(blockRes.data?.blocked_dates || {});
            } catch (blockErr) {
                console.error('Failed to fetch blocked dates:', blockErr);
                setBlockedDates({});
            }

        } catch (error) {
            console.error("Error fetching data:", error);
            notify("Failed to fetch data", 'error');
        } finally {
            setLoading(false);
        }
    };

    const daysInMonth = new Date(selectedYear, selectedMonth, 0).getDate();
    const daysArray = Array.from({ length: daysInMonth }, (_, i) => i + 1);

    const toggleStatus = (studentId: number, day: number) => {
        const dateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

        // Block toggling on holiday/weekoff dates
        if (blockedDates[dateStr]) {
            notify(`Cannot mark attendance: ${blockedDates[dateStr]}`, 'warning');
            return;
        }

        const key = `${studentId}_${dateStr}`;
        const currentStatus = attendanceData[key];

        // STRICT Toggle: Present <-> Absent only (per user request)
        let newStatus = 'Present';
        if (currentStatus === 'Present') newStatus = 'Absent';
        else if (currentStatus === 'Absent') newStatus = 'Present';
        else newStatus = 'Present'; // Fallback for any other status to Present

        setAttendanceData(prev => ({
            ...prev,
            [key]: newStatus
        }));
    };

    const handleClearStudentMonth = async (student: any) => {
        const monthName = new Date(0, selectedMonth - 1).toLocaleString('default', { month: 'long' });
        if (!(await confirmDialog(`Are you sure you want to delete ALL attendance records for ${student.name} (${student.admNo || ''}) for ${monthName} ${selectedYear}?\n\nThis will remove their attendance records for this entire month.`))) {
            return;
        }
        setSaving(true);
        try {
            const res = await api.delete('/attendance', {
                data: {
                    student_id: student.student_id,
                    month: selectedMonth,
                    year: selectedYear
                }
            });
            notify(res.data?.message || `Attendance deleted for ${student.name}.`);
            handleGetStudents();
        } catch (error: any) {
            console.error("Failed to clear student month", error);
            notify(`Failed to delete attendance: ${error.response?.data?.error || error.message}`, 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleReset = async () => {
        if (await confirmDialog("Are you sure you want to discard all unsaved changes?")) {
            setAttendanceData({ ...originalData });
        }
    };

    const handleDownloadTemplate = async () => {
        if (!selectedClass) { notify("Select a class first", 'warning'); return; }

        try {
            const globalBranch = getNormalizedBranch();
            const branchParam = globalBranch === "All Branches" || globalBranch === "All" ? "All" : globalBranch;
            const academicYear = localStorage.getItem('academicYear') || '';

            // We can download directly using window.open but that might lack Auth headers
            // Better to use axios with blob response type
            const res = await api.get('/attendance/template', {
                params: {
                    class: selectedClass,
                    section: selectedSection,
                    month: selectedMonth,
                    year: selectedYear,
                    branch: branchParam,
                    academic_year: academicYear
                },
                responseType: 'blob'
            });

            // Create blob link to download
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `Attendance_Template_${selectedClass}_${selectedMonth}_${selectedYear}.xlsx`);
            document.body.appendChild(link);
            link.click();
            link.remove();

        } catch (error) {
            console.error("Download failed", error);
            notify("Failed to download template", 'error');
        }
    };

    const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!e.target.files || e.target.files.length === 0) return;

        const file = e.target.files[0];
        const formData = new FormData();
        formData.append('file', file);
        formData.append('month', selectedMonth.toString());
        formData.append('year', selectedYear.toString());

        setLoading(true);
        try {
            await api.post('/attendance/upload', formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            notify("Upload Successful!", 'success');
            handleGetStudents(); // Refresh data
        } catch (error: any) {
            console.error("Upload failed", error);
            notify(`Upload failed: ${error.response?.data?.error || error.message}`, 'error');
        } finally {
            setLoading(false);
            // Reset input
            e.target.value = '';
        }
    };

    const handleSave = async () => {
        if (Object.keys(attendanceData).length === 0) return;
        setSaving(true);
        try {
            // Transform flat map back to API payload
            // We need to send ALL data or just changes? 
            // The API supports a list of {student_id, date, status}
            // We will send all non-empty entries to be safe/simple

            const attendanceList = Object.entries(attendanceData)
                .filter(([key, status]) => {
                    // Only include if status CHANGED from original
                    return status !== originalData[key];
                })
                .map(([key, status]) => {
                    // Key format: "123_2023-10-01"
                    const parts = key.split('_');
                    if (parts.length !== 2) return null; // Should not happen

                    const sId = parts[0];
                    const dStr = parts[1];

                    return {
                        student_id: parseInt(sId),
                        date: dStr,
                        status: status
                    };
                })
                .filter(item => item !== null);

            // Fallback: If attendanceList is empty, do nothing
            if (attendanceList.length === 0) {
                notify("No changes allowed to save.");
                setSaving(false);
                return;
            }

            // Use the date from the first item as a default fallback date 
            // to satisfy backend checks if they are strict or running old code
            const sampleDate = attendanceList[0]?.date || new Date().toISOString().split('T')[0];

            const res = await api.post('/attendance', {
                date: sampleDate, // Added global date as fallback
                attendance: attendanceList
            });

            if (res.data && res.data.stats) {
                let msg = `Attendance saved! Added: ${res.data.stats.added}, Updated: ${res.data.stats.updated}, Skipped: ${res.data.stats.skipped}`;
                if (res.data.stats.skipped > 0 && res.data.stats.skip_details) {
                    msg += `\nReasons: ${res.data.stats.skip_details.join(", ")}`;
                }
                notify(msg, 'success');
            } else {
                notify("Monthly attendance saved successfully!", 'success');
            }

            handleGetStudents(); // Refresh data

        } catch (error: any) {
            console.error("Error saving attendance:", error);
            if (error.response && error.response.data) {
                notify(`Failed to save attendance: ${JSON.stringify(error.response.data)}`, 'error');
            } else {
                notify(`Failed to save attendance: ${error.message}`, 'error');
            }
        } finally {
            setSaving(false);
        }
    };

    const getStatusColor = (status: string) => {
        switch (status) {
            case 'Present': return 'bg-green-100 text-green-800 hover:bg-green-200';
            case 'Absent': return 'bg-red-100 text-red-800 hover:bg-red-200';
            case 'Leave': return 'bg-yellow-100 text-yellow-800 hover:bg-yellow-200';
            case 'Holiday': return 'bg-gray-100 text-gray-800 hover:bg-gray-200';
            case 'Sunday': return 'bg-pink-100 text-pink-800 hover:bg-pink-200';
            default: return 'bg-gray-50 text-gray-400 hover:bg-gray-200';
        }
    };

    return (
        <section className="card">
            <header className="card-header">
                <h2 className="section-title">Monthly Attendance Entry</h2>
            </header>
            <div className="card-body space-y-4">
                <div className="grid grid-cols-2 items-end gap-4 lg:grid-cols-5">
                    <div>
                        <label htmlFor="att-entry-class" className="label">Class</label>
                        <select id="att-entry-class" value={selectedClass} onChange={e => setSelectedClass(e.target.value)} className="select">
                            <option value="">--Select Class--</option>
                            {classOptions.map(c => <option key={c.id} value={c.class_name}>{c.class_name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="att-entry-section" className="label">Section</label>
                        <select id="att-entry-section" value={selectedSection} onChange={e => setSelectedSection(e.target.value)} className="select">
                            <option value="">--All Sections--</option>
                            {sectionOptions.map(section => <option key={section} value={section}>{section}</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="att-entry-month" className="label">Month</label>
                        <select id="att-entry-month" value={selectedMonth} onChange={e => setSelectedMonth(parseInt(e.target.value))} className="select">
                            {Array.from({ length: 12 }, (_, i) => i + 1)
                                .filter(m => {
                                    const now = new Date();
                                    if (selectedYear > now.getFullYear()) return false;
                                    if (selectedYear === now.getFullYear() && m > (now.getMonth() + 1)) return false;
                                    return true;
                                })
                                .map(m => (
                                    <option key={m} value={m}>{new Date(0, m - 1).toLocaleString('default', { month: 'long' })}</option>
                                ))}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="att-entry-year" className="label">Year</label>
                        <input
                            id="att-entry-year"
                            type="number"
                            inputMode="numeric"
                            value={selectedYear}
                            max={new Date().getFullYear()}
                            onChange={e => setSelectedYear(parseInt(e.target.value))}
                            className="input"
                        />
                    </div>
                    <button type="button" onClick={handleGetStudents} disabled={loading} className="btn btn-primary col-span-2 w-full lg:col-span-1">
                        {loading ? 'Loading...' : 'Get Register'}
                    </button>
                </div>
                {/*
                <div className="flex justify-end gap-2">
                    <button
                        onClick={handleDownloadTemplate}
                        disabled={loading || students.length === 0}
                        className="bg-gray-100 text-gray-700 border border-gray-300 px-3 py-1.5 rounded-md hover:bg-gray-200 text-sm flex items-center gap-2"
                    >
                        <span>Download Template</span>
                    </button>
                    <div className="relative">
                        <input
                            type="file"
                            accept=".xlsx, .xls"
                            onChange={handleUpload}
                            className="hidden"
                            id="excel-upload"
                            disabled={loading}
                        />
                        <label
                            htmlFor="excel-upload"
                            className={`cursor-pointer bg-blue-100 text-blue-700 border border-blue-300 px-3 py-1.5 rounded-md hover:bg-blue-200 text-sm flex items-center gap-2 ${loading ? 'opacity-50 cursor-not-allowed' : ''}`}
                        >
                            <span>Upload Excel</span>
                        </label>
                    </div>
                </div>
                */}
                {students.length > 0 && (
                    <div className="space-y-3">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                            <span className="text-sm text-neutral-500">Click on a cell to toggle Present/Absent</span>
                            <div className="grid grid-cols-2 gap-2 sm:flex">
                                <button
                                    type="button"
                                    onClick={handleReset}
                                    disabled={loading || Object.keys(attendanceData).length === 0}
                                    className="btn btn-secondary"
                                >
                                    Reset Changes
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSave}
                                    disabled={loading || students.every((s: any) => s.is_locked)}
                                    className="btn btn-primary"
                                >
                                    {saving ? "Saving..." : "Save All Changes"}
                                </button>
                            </div>
                        </div>
                        <div className="table-wrap max-h-[70vh]">
                            <table className="data-table table-sticky table-compact text-xs">
                                <thead>
                                    <tr>
                                        <th className="!text-center min-w-[4rem] w-16 sm:left-0 sm:!z-30 sm:shadow-[1px_0_0_0_rgba(0,0,0,0.1)]">Roll No</th>
                                        <th className="!text-center min-w-[6rem] w-24 sm:left-16 sm:!z-30 sm:shadow-[1px_0_0_0_rgba(0,0,0,0.1)]">Adm No</th>
                                        <th className="left-0 !z-30 shadow-[1px_0_0_0_rgba(0,0,0,0.1)] sm:left-40">Student Name</th>
                                        {daysArray.map(d => {
                                            const date = new Date(selectedYear, selectedMonth - 1, d);
                                            const dayName = date.toLocaleDateString('en-US', { weekday: 'short' });
                                            const isSunday = date.getDay() === 0;
                                            return (
                                                <th key={d} className={`!px-1 !text-center min-w-[2.25rem] border-l border-neutral-100 ${isSunday ? '!bg-danger-50 !text-danger-600' : ''}`}>
                                                    <div className="flex flex-col items-center justify-center leading-tight">
                                                        <span>{d}</span>
                                                        <span className="text-[11px] font-normal normal-case tracking-normal">{dayName}</span>
                                                    </div>
                                                </th>
                                            );
                                        })}
                                        <th className="!text-center !bg-danger-50 !text-danger-700 border-l border-danger-200">Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {students.map((student: any) => (
                                        <tr key={student.student_id}>
                                            <td className="text-center whitespace-nowrap text-neutral-700 bg-white sm:sticky sm:left-0 sm:z-[5] sm:shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)]">
                                                {student.rollNo || "-"}
                                            </td>
                                            <td className="text-center whitespace-nowrap text-neutral-500 bg-white sm:sticky sm:left-16 sm:z-[5] sm:shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)]">
                                                {student.admNo}
                                            </td>
                                            <td className="sticky left-0 z-[5] max-w-[9rem] bg-white font-medium text-neutral-900 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] sm:left-40 sm:max-w-none sm:whitespace-nowrap">
                                                {student.name}
                                            </td>
                                            {daysArray.map(d => {
                                                const dateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                                                const isBlocked = !!blockedDates[dateStr];
                                                const status = attendanceData[`${student.student_id}_${dateStr}`];

                                                if (isBlocked) {
                                                    return (
                                                        <td
                                                            key={d}
                                                            title={blockedDates[dateStr]}
                                                            className="!px-1 h-9 text-center border-l border-neutral-100 bg-neutral-200 text-neutral-500 cursor-not-allowed"
                                                        >
                                                            H
                                                        </td>
                                                    );
                                                }

                                                return (
                                                    <td
                                                        key={d}
                                                        onClick={() => toggleStatus(student.student_id, d)}
                                                        className={`!px-1 h-9 select-none text-center font-semibold border-l border-neutral-100 cursor-pointer ${getStatusColor(status)}`}
                                                    >
                                                        {status ? status.charAt(0) : '-'}
                                                    </td>
                                                );
                                            })}
                                            <td className="text-center border-l border-neutral-200">
                                                <button
                                                    type="button"
                                                    onClick={() => handleClearStudentMonth(student)}
                                                    className="btn btn-sm btn-danger-outline"
                                                    title={`Delete all attendance records for ${student.name} in this month`}
                                                >
                                                    Clear Month
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>
        </section>
    );
};

const RegisterView: React.FC = () => {
    const [subTab, setSubTab] = useState<'view' | 'entry'>('view');

    return (
        <div className="space-y-4">
            {/* Sub Tabs */}
            <div className="segmented flex w-full sm:inline-flex sm:w-auto" role="group" aria-label="Register mode">
                <button
                    type="button"
                    aria-pressed={subTab === 'view'}
                    onClick={() => setSubTab('view')}
                    className="segmented-item flex-1 sm:flex-none"
                >
                    Attendance Register Query
                </button>
                <button
                    type="button"
                    aria-pressed={subTab === 'entry'}
                    onClick={() => setSubTab('entry')}
                    className="segmented-item flex-1 sm:flex-none"
                >
                    Monthly Attendance Entry
                </button>
            </div>

            {subTab === 'view' ? <RegisterViewTab /> : <MonthlyAttendanceEntryTab />}
        </div>
    );
};
const AbsentReport: React.FC = () => {
    const [reportType, setReportType] = useState<'today' | 'student'>('today');
    const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
    const [selectedClass, setSelectedClass] = useState('');
    const [selectedSection, setSelectedSection] = useState('');
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<any[]>([]);
    const [selectedStudent, setSelectedStudent] = useState<any>(null);
    const [results, setResults] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [classOptions, setClassOptions] = useState<{ id: number, class_name: string }[]>([]);
    const [sectionOptions, setSectionOptions] = useState<string[]>([]);
    // const [smsSelected, setSmsSelected] = useState<Set<number>>(new Set());
    // const [sendingSms, setSendingSms] = useState(false);
    // const [smsResult, setSmsResult] = useState<{sent:number;failed:number;skipped:number}|null>(null);

    // const toggleSmsSelect = (id: number) => {
    //     setSmsSelected(prev => {
    //         const next = new Set(prev);
    //         next.has(id) ? next.delete(id) : next.add(id);
    //         return next;
    //     });
    // };

    // const toggleSelectAll = (checked: boolean) => {
    //     setSmsSelected(checked ? new Set(results.map((r: any) => r.student_id)) : new Set());
    // };

    // const handleSendSms = async () => {
    //     if (smsSelected.size === 0) return;
    //     if (!window.confirm(`Send SMS to parents of ${smsSelected.size} student(s)?`)) return;
    //     setSendingSms(true);
    //     setSmsResult(null);
    //     try {
    //         const res = await api.post('/attendance/send-sms', {
    //             date: date,
    //             student_ids: Array.from(smsSelected)
    //         });
    //         setSmsResult(res.data);
    //         setSmsSelected(new Set());
    //     } catch (err: any) {
    //         alert(`SMS error: ${err.response?.data?.error || err.message}`);
    //     } finally {
    //         setSendingSms(false);
    //     }
    // };

    useEffect(() => {
        api.get('/classes')
            .then(res => setClassOptions(res.data.classes || []))
            .catch(err => console.error("Failed to load classes", err));
    }, []);
    useEffect(() => {
        if (!selectedClass) {
            setSectionOptions([]);
            setSelectedSection('');
            return;
        }

        const branch = getNormalizedBranch();
        const academicYear = localStorage.getItem('academicYear') || '';
        api.get('/sections', {
            params: {
                class: selectedClass,
                branch,
                academic_year: academicYear,
            }
        })
            .then(res => setSectionOptions(res.data.sections || []))
            .catch(err => {
                console.error("Failed to load sections", err);
                setSectionOptions([]);
            });
    }, [selectedClass]);

    const handleSearchStudent = async () => {
        if (!searchQuery) {
            notify("Please enter a search term", 'warning');
            return;
        }
        setLoading(true);
        try {
            const globalBranch = getNormalizedBranch();
            const branchParam = globalBranch === "All Branches" || globalBranch === "All" ? "All" : globalBranch;
            const res = await api.get('/students', { params: { search: searchQuery, branch: branchParam } });
            const students = res.data.students || [];
            if (students.length === 0) {
                notify("No students found", 'warning');
                setSearchResults([]);
            } else if (students.length === 1) {
                setSearchResults([]);
                handleSelectStudent(students[0]);
            } else {
                setSearchResults(students);
                setSelectedStudent(null);
            }
        } catch (error) {
            console.error("Error searching students:", error);
            notify("Failed to search students", 'error');
        } finally {
            setLoading(false);
        }
    };

    const handleSelectStudent = (student: any) => {
        setSelectedStudent(student);
        setSearchResults([]);
        fetchStudentReport(student.student_id);
    };

    const fetchStudentReport = async (studentId: number) => {
        setLoading(true);
        try {
            const res = await api.get('/attendance', { params: { student_id: studentId } });
            const attendanceData = res.data.attendance || {};
            const records: any[] = [];
            if (attendanceData[studentId]) {
                Object.entries(attendanceData[studentId]).forEach(([d, status]) => {
                    records.push({ date: d, status: status });
                });
            }
            records.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
            setResults(records);
        } catch (error) {
            console.error("Error fetching report:", error);
            notify("Failed to fetch report", 'error');
        } finally {
            setLoading(false);
        }
    };

    const handleGetTodayReport = async () => {
        setLoading(true);
        setResults([]);
        try {
            const globalBranch = getNormalizedBranch();
            const branchParam = globalBranch === "All Branches" || globalBranch === "All" ? "All" : globalBranch;
            const params: any = { date: date, branch: branchParam };
            if (selectedClass) params.class = selectedClass;

            const res = await api.get('/attendance', { params });
            const students = res.data.students || [];
            const attendance = res.data.attendance || {};

            const absentStudents = students.filter((s: any) => {
                const status = attendance[s.student_id];
                return status === 'Absent' || status === 'Leave';
            }).map((s: any) => ({
                ...s,
                status: attendance[s.student_id]
            }));

            setResults(absentStudents);
            // setSmsSelected(new Set());
            // setSmsResult(null);
        } catch (error) {
            console.error("Error fetching report:", error);
            notify("Failed to fetch report", 'error');
        } finally {
            setLoading(false);
        }
    };

    return (
        <section className="card">
            <header className="card-header">
                <h2 className="section-title">Absent Report</h2>
                <div className="segmented flex w-full sm:inline-flex sm:w-auto" role="group" aria-label="Report type">
                    <button
                        type="button"
                        aria-pressed={reportType === 'today'}
                        onClick={() => { setReportType('today'); setResults([]); setSelectedStudent(null); }}
                        className="segmented-item flex-1 sm:flex-none"
                    >
                        Today's Absentees
                    </button>
                    <button
                        type="button"
                        aria-pressed={reportType === 'student'}
                        onClick={() => { setReportType('student'); setResults([]); }}
                        className="segmented-item flex-1 sm:flex-none"
                    >
                        Student Report
                    </button>
                </div>
            </header>
            <div className="card-body space-y-4">
                <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end">
                    {reportType === 'today' ? (
                        <>
                            <div className="w-full sm:w-44">
                                <label htmlFor="att-absent-date" className="label">Date</label>
                                <input id="att-absent-date" type="date" value={date} onChange={e => setDate(e.target.value)} className="input" />
                            </div>
                            <div className="w-full sm:w-44">
                                <label htmlFor="att-absent-class" className="label">Class (Optional)</label>
                                <select id="att-absent-class" value={selectedClass} onChange={e => setSelectedClass(e.target.value)} className="select">
                                    <option value="">All Classes</option>
                                    {classOptions.map(c => <option key={c.id} value={c.class_name}>{c.class_name}</option>)}
                                </select>
                            </div>
                            <button type="button" onClick={handleGetTodayReport} disabled={loading} className="btn btn-primary w-full sm:w-auto">
                                {loading ? 'Searching...' : 'Search'}
                            </button>
                        </>
                    ) : (
                        <div className="w-full space-y-4">
                            <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 sm:p-4">
                                <h3 className="mb-3 text-sm font-semibold text-neutral-800">Find Student by Class & Section</h3>
                                <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end">
                                    <div className="w-full sm:w-44">
                                        <label htmlFor="att-absent-find-class" className="label">Class</label>
                                        <select
                                            id="att-absent-find-class"
                                            value={selectedClass}
                                            onChange={e => {
                                                setSelectedClass(e.target.value);
                                                // Trigger search if section is already selected or just fetch all class students
                                                // For now, let's wait for explicit "Get Students" or just use the existing search logic adapted
                                            }}
                                            className="select"
                                        >
                                            <option value="">--Select--</option>
                                            {classOptions.map(c => <option key={c.id} value={c.class_name}>{c.class_name}</option>)}
                                        </select>
                                    </div>
                                    <div className="w-full sm:w-44">
                                        <label htmlFor="att-absent-find-section" className="label">Section</label>
                                        <select
                                            id="att-absent-find-section"
                                            value={selectedSection}
                                            onChange={e => setSelectedSection(e.target.value)}
                                            className="select"
                                        >
                                            <option value="">--Select--</option>
                                            {sectionOptions.map(section => <option key={section} value={section}>{section}</option>)}
                                        </select>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            if (!selectedClass) {
                                                notify("Please select a class", 'warning');
                                                return;
                                            }
                                            setLoading(true);
                                            try {
                                                const globalBranch = getNormalizedBranch();
                                                const branchParam = globalBranch === "All Branches" || globalBranch === "All" ? "All" : globalBranch;
                                                const params: any = { class: selectedClass, branch: branchParam };
                                                if (selectedSection) params.section = selectedSection;
                                                const res = await api.get('/students', { params });
                                                setSearchResults(res.data.students || []);
                                                setSelectedStudent(null);
                                            } catch (e) {
                                                console.error(e);
                                                notify("Error fetching students", 'error');
                                            } finally {
                                                setLoading(false);
                                            }
                                        }}
                                        disabled={loading}
                                        className="btn btn-primary w-full sm:w-auto"
                                    >
                                        Get Students
                                    </button>
                                </div>
                            </div>

                            <div className="flex items-center gap-3" aria-hidden="true">
                                <div className="divider flex-1"></div>
                                <span className="shrink-0 text-xs font-medium text-neutral-400">OR SEARCH BY DETAILS</span>
                                <div className="divider flex-1"></div>
                            </div>

                            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                                <div className="min-w-0 flex-1">
                                    <label htmlFor="att-absent-search" className="label">Search Student (Name, Adm No, Phone)</label>
                                    <input
                                        id="att-absent-search"
                                        type="text"
                                        value={searchQuery}
                                        onChange={e => setSearchQuery(e.target.value)}
                                        placeholder="Enter Name, Admission No, or Phone"
                                        className="input"
                                        onKeyDown={(e) => e.key === 'Enter' && handleSearchStudent()}
                                    />
                                </div>
                                <button type="button" onClick={handleSearchStudent} disabled={loading} className="btn btn-primary w-full sm:w-auto">
                                    Find
                                </button>
                            </div>

                            {searchResults.length > 0 && (
                                <div className="max-h-56 divide-y divide-neutral-100 overflow-y-auto rounded-lg border border-neutral-200 bg-white">
                                    {searchResults.map(s => (
                                        <button
                                            type="button"
                                            key={s.student_id}
                                            onClick={() => handleSelectStudent(s)}
                                            className="block w-full px-3 py-2.5 text-left text-sm hover:bg-primary-50"
                                        >
                                            <span className="font-semibold text-neutral-900">{s.first_name} {s.last_name}</span>
                                            <span className="ml-2 text-neutral-500">({s.admission_no}) - Class {s.class} {s.section ? `- Sec ${s.section}` : ''}</span>
                                        </button>
                                    ))}
                                </div>
                            )}

                            {selectedStudent && (
                                <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white">
                                    <div className="flex items-center justify-between gap-3 border-b border-neutral-200 bg-neutral-50 px-4 py-3">
                                        <h3 className="section-title">Student Profile</h3>
                                        <button type="button" onClick={() => setSelectedStudent(null)} className="btn btn-link text-sm">
                                            Change Student
                                        </button>
                                    </div>
                                    <div className="grid grid-cols-1 gap-6 p-4 md:grid-cols-4">
                                        {/* Photo & Basic Info */}
                                        <div className="flex flex-col items-center text-center md:col-span-1">
                                            <div className="mb-3 flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border border-neutral-200 bg-neutral-100">
                                                {selectedStudent.photo ? (
                                                    <img src={selectedStudent.photo} alt={selectedStudent.name} className="h-full w-full object-cover" />
                                                ) : (
                                                    <span className="text-3xl text-neutral-400" aria-hidden="true">👤</span>
                                                )}
                                            </div>
                                            <h2 className="text-lg font-semibold text-neutral-900">{selectedStudent.name}</h2>
                                            <p className="text-sm text-neutral-500">{selectedStudent.admNo}</p>
                                            <div className="badge badge-success mt-2">
                                                Active
                                            </div>
                                        </div>

                                        {/* Detailed Info */}
                                        <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 md:col-span-3">
                                            <div>
                                                <h4 className="eyebrow mb-2">Academic Details</h4>
                                                <div className="space-y-1">
                                                    <div className="flex justify-between gap-3 border-b border-neutral-100 py-1">
                                                        <span className="text-neutral-600">Class & Section:</span>
                                                        <span className="text-right font-medium text-neutral-900">{selectedStudent.class} - {selectedStudent.section || 'N/A'}</span>
                                                    </div>
                                                    <div className="flex justify-between gap-3 border-b border-neutral-100 py-1">
                                                        <span className="text-neutral-600">Roll Number:</span>
                                                        <span className="text-right font-medium text-neutral-900">{selectedStudent.rollNo || '-'}</span>
                                                    </div>
                                                    <div className="flex justify-between gap-3 border-b border-neutral-100 py-1">
                                                        <span className="text-neutral-600">Admission Date:</span>
                                                        <span className="text-right font-medium text-neutral-900">{selectedStudent.admission_date || '-'}</span>
                                                    </div>
                                                </div>
                                            </div>

                                            <div>
                                                <h4 className="eyebrow mb-2">Personal Details</h4>
                                                <div className="space-y-1">
                                                    <div className="flex justify-between gap-3 border-b border-neutral-100 py-1">
                                                        <span className="text-neutral-600">Father Name:</span>
                                                        <span className="text-right font-medium text-neutral-900">{selectedStudent.father || '-'}</span>
                                                    </div>
                                                    <div className="flex justify-between gap-3 border-b border-neutral-100 py-1">
                                                        <span className="text-neutral-600">Mobile:</span>
                                                        <span className="text-right font-medium text-neutral-900">{selectedStudent.smsNo || selectedStudent.fatherMobile || '-'}</span>
                                                    </div>
                                                    <div className="flex justify-between gap-3 border-b border-neutral-100 py-1">
                                                        <span className="text-neutral-600">DOB:</span>
                                                        <span className="text-right font-medium text-neutral-900">{selectedStudent.dob || '-'}</span>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="sm:col-span-2">
                                                <h4 className="eyebrow mb-1">Address</h4>
                                                <p className="rounded-md border border-neutral-100 bg-neutral-50 p-2 text-neutral-700">
                                                    {selectedStudent.address || 'No address provided'}
                                                </p>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Attendance Stats */}
                                    {results.length > 0 && (
                                        <div className="grid grid-cols-2 gap-3 border-t border-neutral-200 bg-neutral-50 p-4 text-center sm:grid-cols-5">
                                            <div className="rounded-lg border border-neutral-200 bg-white p-2">
                                                <div className="text-xs font-semibold uppercase text-neutral-500">Total Days</div>
                                                <div className="text-xl font-semibold tabular-nums text-neutral-900">{results.length}</div>
                                            </div>
                                            <div className="rounded-lg border border-neutral-200 bg-white p-2">
                                                <div className="text-xs font-semibold uppercase text-accent-600">Present</div>
                                                <div className="text-xl font-semibold tabular-nums text-accent-700">{results.filter(r => r.status === 'Present').length}</div>
                                            </div>
                                            <div className="rounded-lg border border-neutral-200 bg-white p-2">
                                                <div className="text-xs font-semibold uppercase text-danger-600">Absent</div>
                                                <div className="text-xl font-semibold tabular-nums text-danger-700">{results.filter(r => r.status === 'Absent').length}</div>
                                            </div>
                                            <div className="rounded-lg border border-neutral-200 bg-white p-2">
                                                <div className="text-xs font-semibold uppercase text-warning-600">Leave</div>
                                                <div className="text-xl font-semibold tabular-nums text-warning-700">{results.filter(r => r.status === 'Leave').length}</div>
                                            </div>
                                            <div className="col-span-2 rounded-lg border border-neutral-200 bg-white p-2 sm:col-span-1">
                                                <div className="text-xs font-semibold uppercase text-primary-600">Percentage</div>
                                                <div className="text-xl font-semibold tabular-nums text-primary-700">
                                                    {results.length > 0
                                                        ? Math.round((results.filter(r => r.status === 'Present').length / results.length) * 100)
                                                        : 0}%
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {results.length > 0 ? (
                    <div className="table-wrap">
                        {/* {reportType === 'today' && (
                            <div className="p-2 bg-gray-50 border-b flex items-center gap-3 flex-wrap">
                                <label className="flex items-center gap-1.5 cursor-pointer text-xs text-gray-600 select-none">
                                    <input
                                        type="checkbox"
                                        checked={results.length > 0 && smsSelected.size === results.length}
                                        ref={el => { if (el) el.indeterminate = smsSelected.size > 0 && smsSelected.size < results.length; }}
                                        onChange={e => toggleSelectAll(e.target.checked)}
                                        className="h-3.5 w-3.5 accent-violet-600"
                                    />
                                    Select all
                                </label>
                                {smsSelected.size > 0 && (
                                    <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">
                                        {smsSelected.size} selected
                                    </span>
                                )}
                                <button
                                    onClick={handleSendSms}
                                    disabled={smsSelected.size === 0 || sendingSms}
                                    className="ml-auto text-xs bg-orange-500 hover:bg-orange-600 disabled:bg-gray-300 text-white px-3 py-1 rounded font-medium flex items-center gap-1"
                                >
                                    {sendingSms ? 'Sending…' : `📱 Send SMS (${smsSelected.size})`}
                                </button>
                                {smsResult && (
                                    <span className="text-xs text-gray-500">
                                        ✅ {smsResult.sent} sent · ⏭ {smsResult.skipped} skipped
                                        {smsResult.failed > 0 && <> · ❌ {smsResult.failed} failed</>}
                                    </span>
                                )}
                            </div>
                        )} */}
                        <table className="data-table table-stack">
                            <thead>
                                <tr>
                                    {reportType === 'today' ? (
                                        <>
                                            {/* <th className="px-4 py-2 w-8"></th> */}
                                            <th>Class</th>
                                            <th>Roll No</th>
                                            <th>Adm No</th>
                                            <th>Name</th>
                                            <th>Father Name</th>
                                            <th>Phone</th>
                                            <th>Status</th>
                                        </>
                                    ) : (
                                        <>
                                            <th>Date</th>
                                            <th>Status</th>
                                        </>
                                    )}
                                </tr>
                            </thead>
                            <tbody>
                                {results.map((item, idx) => (
                                    <tr key={idx}>
                                        {reportType === 'today' ? (
                                            <>
                                                {/* <td className="px-4 py-2">
                                                    <input
                                                        type="checkbox"
                                                        checked={smsSelected.has(item.student_id)}
                                                        onChange={() => toggleSmsSelect(item.student_id)}
                                                        className="h-4 w-4 accent-violet-600 cursor-pointer"
                                                    />
                                                </td> */}
                                                <td data-label="Class" className="sm:whitespace-nowrap">{item.class}</td>
                                                <td data-label="Roll No" className="sm:whitespace-nowrap">{item.rollNo}</td>
                                                <td data-label="Adm No" className="sm:whitespace-nowrap">{item.admNo}</td>
                                                <td data-label="Name" data-primary className="font-medium sm:whitespace-nowrap">{item.name}</td>
                                                <td data-label="Father Name" className="text-neutral-500 sm:whitespace-nowrap">{item.father}</td>
                                                <td data-label="Phone" className="text-neutral-500 sm:whitespace-nowrap">{item.smsNo || item.fatherMobile}</td>
                                                <td data-label="Status" className="sm:whitespace-nowrap">
                                                    <span className={`badge badge-dot ${item.status === 'Absent' ? 'badge-danger' : 'badge-warning'}`}>
                                                        {item.status}
                                                    </span>
                                                </td>
                                            </>
                                        ) : (
                                            <>
                                                <td data-label="Date" data-primary className="sm:whitespace-nowrap">{item.date}</td>
                                                <td data-label="Status" className="sm:whitespace-nowrap">
                                                    <span className={`badge badge-dot ${item.status === 'Present' ? 'badge-success' :
                                                        item.status === 'Absent' ? 'badge-danger' :
                                                            item.status === 'Leave' ? 'badge-warning' :
                                                                'badge-neutral'
                                                        }`}>
                                                        {item.status}
                                                    </span>
                                                </td>
                                            </>
                                        )}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    !loading && (reportType === 'today' || selectedStudent) && <EmptyState title="No records found" />
                )}
            </div>
        </section>
    );
};

const DeleteAttendanceTab: React.FC = () => {
    const [deleteType, setDeleteType] = useState<'date' | 'month' | 'holiday' | 'student'>('date');
    const [selectedClass, setSelectedClass] = useState('');
    const [selectedSection, setSelectedSection] = useState('');
    const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
    const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
    const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
    const [fromDate, setFromDate] = useState('');
    const [toDate, setToDate] = useState('');
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<any[]>([]);
    const [selectedStudent, setSelectedStudent] = useState<any>(null);
    const [studentScope, setStudentScope] = useState<'date' | 'month' | 'range'>('date');
    const [loading, setLoading] = useState(false);
    const [resultMessage, setResultMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null);

    const [classOptions, setClassOptions] = useState<{ id: number, class_name: string }[]>([]);
    const [sectionOptions, setSectionOptions] = useState<string[]>([]);

    useEffect(() => {
        api.get('/classes')
            .then(res => setClassOptions(filterClassesForUser(res.data.classes || [])))
            .catch(err => console.error("Failed to load classes", err));
    }, []);

    useEffect(() => {
        if (!selectedClass) {
            setSectionOptions([]);
            setSelectedSection('');
            return;
        }

        const branch = getNormalizedBranch();
        const academicYear = localStorage.getItem('academicYear') || '';
        api.get('/sections', {
            params: {
                class: selectedClass,
                branch,
                academic_year: academicYear,
            }
        })
            .then(res => setSectionOptions(res.data.sections || []))
            .catch(err => {
                console.error("Failed to load sections", err);
                setSectionOptions([]);
            });
    }, [selectedClass]);

    const handleSearchStudent = async () => {
        if (!searchQuery) {
            notify("Please enter a student name or admission number", 'warning');
            return;
        }
        setLoading(true);
        try {
            const branch = getNormalizedBranch();
            const res = await api.get('/students', { params: { search: searchQuery, branch } });
            setSearchResults(res.data.students || []);
        } catch (e: any) {
            notify("Error searching students: " + (e.response?.data?.error || e.message), 'error');
        } finally {
            setLoading(false);
        }
    };

    const handleDelete = async () => {
        setResultMessage(null);
        const academicYear = localStorage.getItem('academicYear') || '';

        if (deleteType === 'date') {
            if (!selectedClass || !date) {
                notify("Please select both Class and Date.", 'warning');
                return;
            }
            if (!(await confirmDialog(`Are you sure you want to delete ALL attendance records for Class ${selectedClass}${selectedSection ? ` (Section ${selectedSection})` : ''} on ${date}?`))) {
                return;
            }
            setLoading(true);
            try {
                const res = await api.delete('/attendance', {
                    data: {
                        date,
                        class: selectedClass,
                        section: selectedSection,
                        academic_year: academicYear
                    }
                });
                setResultMessage({ type: 'success', text: res.data?.message || "Attendance deleted successfully." });
            } catch (e: any) {
                setResultMessage({ type: 'error', text: e.response?.data?.error || e.message });
            } finally {
                setLoading(false);
            }
        } else if (deleteType === 'month') {
            if (!selectedClass || !selectedMonth || !selectedYear) {
                notify("Please select Class, Month, and Year.", 'warning');
                return;
            }
            const monthName = new Date(0, selectedMonth - 1).toLocaleString('default', { month: 'long' });
            if (!(await confirmDialog(`Are you sure you want to delete ALL attendance records for Class ${selectedClass}${selectedSection ? ` (Section ${selectedSection})` : ''} for ${monthName} ${selectedYear}?`))) {
                return;
            }
            setLoading(true);
            try {
                const res = await api.delete('/attendance', {
                    data: {
                        class: selectedClass,
                        section: selectedSection,
                        month: selectedMonth,
                        year: selectedYear,
                        academic_year: academicYear
                    }
                });
                setResultMessage({ type: 'success', text: res.data?.message || "Attendance deleted successfully." });
            } catch (e: any) {
                setResultMessage({ type: 'error', text: e.response?.data?.error || e.message });
            } finally {
                setLoading(false);
            }
        } else if (deleteType === 'holiday') {
            if (!selectedMonth || !selectedYear) {
                notify("Please select Month and Year.", 'warning');
                return;
            }
            const monthName = new Date(0, selectedMonth - 1).toLocaleString('default', { month: 'long' });
            if (!(await confirmDialog(`Are you sure you want to clean up attendance records on all holidays/weekly-offs for ${selectedClass ? `Class ${selectedClass} in ` : ''}${monthName} ${selectedYear}?`))) {
                return;
            }
            setLoading(true);
            try {
                const branch = getNormalizedBranch();
                const res = await api.post('/attendance/cleanup-holidays', {
                    class: selectedClass || undefined,
                    section: selectedSection || undefined,
                    month: selectedMonth,
                    year: selectedYear,
                    branch: branch !== 'All' ? branch : undefined
                });
                setResultMessage({ type: 'success', text: res.data?.message || "Holidays attendance cleaned up successfully." });
            } catch (e: any) {
                setResultMessage({ type: 'error', text: e.response?.data?.error || e.message });
            } finally {
                setLoading(false);
            }
        } else if (deleteType === 'student') {
            if (!selectedStudent) {
                notify("Please select a student.", 'warning');
                return;
            }
            const sName = `${selectedStudent.first_name || ''} ${selectedStudent.last_name || ''}`.trim() || selectedStudent.name;
            const payload: any = { student_id: selectedStudent.student_id, academic_year: academicYear };

            if (studentScope === 'date') {
                if (!date) { notify("Please select date."); return; }
                if (!(await confirmDialog(`Delete attendance record for ${sName} on ${date}?`))) return;
                payload.date = date;
            } else if (studentScope === 'month') {
                const monthName = new Date(0, selectedMonth - 1).toLocaleString('default', { month: 'long' });
                if (!(await confirmDialog(`Delete ALL attendance records for ${sName} for ${monthName} ${selectedYear}?`))) return;
                payload.month = selectedMonth;
                payload.year = selectedYear;
            } else if (studentScope === 'range') {
                if (!fromDate || !toDate) { notify("Please select both From and To dates."); return; }
                if (!(await confirmDialog(`Delete attendance records for ${sName} from ${fromDate} to ${toDate}?`))) return;
                payload.from_date = fromDate;
                payload.to_date = toDate;
            }

            setLoading(true);
            try {
                const res = await api.delete('/attendance', { data: payload });
                setResultMessage({ type: 'success', text: res.data?.message || "Student attendance deleted successfully." });
            } catch (e: any) {
                setResultMessage({ type: 'error', text: e.response?.data?.error || e.message });
            } finally {
                setLoading(false);
            }
        }
    };

    return (
        <section className="card mx-auto max-w-4xl">
            <header className="card-header">
                <h2 className="section-title text-danger-700">Delete Attendance Records</h2>
            </header>
            <div className="card-body space-y-5">
                {/* Mode selector */}
                <div className="tabs" role="tablist" aria-label="Delete mode">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={deleteType === 'date'}
                        onClick={() => { setDeleteType('date'); setResultMessage(null); }}
                        className="tab"
                    >
                        <span aria-hidden="true">📅</span> Delete by Date
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={deleteType === 'month'}
                        onClick={() => { setDeleteType('month'); setResultMessage(null); }}
                        className="tab"
                    >
                        <span aria-hidden="true">🗓️</span> Delete by Month (Class)
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={deleteType === 'holiday'}
                        onClick={() => { setDeleteType('holiday'); setResultMessage(null); }}
                        className="tab"
                    >
                        <span aria-hidden="true">🧹</span> Clean Up Holidays / Weekoffs
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={deleteType === 'student'}
                        onClick={() => { setDeleteType('student'); setResultMessage(null); }}
                        className="tab"
                    >
                        <span aria-hidden="true">👤</span> Delete for Specific Student
                    </button>
                </div>

                {/* Feedback Alert */}
                {resultMessage && (
                    <div
                        role={resultMessage.type === 'success' ? 'status' : 'alert'}
                        className={`alert font-medium ${resultMessage.type === 'success' ? 'alert-success' : 'alert-danger'}`}
                    >
                        {resultMessage.text}
                    </div>
                )}

                {/* Mode 1: Date */}
                {deleteType === 'date' && (
                    <div className="space-y-4">
                        <div>
                            <h3 className="text-sm font-semibold text-neutral-800">Delete Entire Class Attendance for a Date</h3>
                            <p className="mt-0.5 text-xs text-neutral-500">Removes all student attendance records for the selected class and section on this day.</p>
                        </div>
                        <div className="form-grid">
                            <div>
                                <label htmlFor="att-del-date-class" className="label label-required">Class</label>
                                <select id="att-del-date-class" value={selectedClass} onChange={e => setSelectedClass(e.target.value)} className="select">
                                    <option value="">--Select Class--</option>
                                    {classOptions.map(c => <option key={c.id} value={c.class_name}>{c.class_name}</option>)}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="att-del-date-section" className="label">Section (Optional)</label>
                                <select id="att-del-date-section" value={selectedSection} onChange={e => setSelectedSection(e.target.value)} className="select">
                                    <option value="">--All Sections--</option>
                                    {sectionOptions.map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="att-del-date-date" className="label label-required">Attendance Date</label>
                                <input id="att-del-date-date" type="date" value={date} onChange={e => setDate(e.target.value)} className="input" />
                            </div>
                        </div>
                    </div>
                )}

                {/* Mode 2: Month */}
                {deleteType === 'month' && (
                    <div className="space-y-4">
                        <div>
                            <h3 className="text-sm font-semibold text-neutral-800">Delete Class Attendance for an Entire Month</h3>
                            <p className="mt-0.5 text-xs text-neutral-500">Deletes attendance for all students in the selected class across the selected month and year.</p>
                        </div>
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                            <div>
                                <label htmlFor="att-del-month-class" className="label label-required">Class</label>
                                <select id="att-del-month-class" value={selectedClass} onChange={e => setSelectedClass(e.target.value)} className="select">
                                    <option value="">--Select Class--</option>
                                    {classOptions.map(c => <option key={c.id} value={c.class_name}>{c.class_name}</option>)}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="att-del-month-section" className="label">Section (Optional)</label>
                                <select id="att-del-month-section" value={selectedSection} onChange={e => setSelectedSection(e.target.value)} className="select">
                                    <option value="">--All Sections--</option>
                                    {sectionOptions.map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="att-del-month-month" className="label label-required">Month</label>
                                <select id="att-del-month-month" value={selectedMonth} onChange={e => setSelectedMonth(parseInt(e.target.value))} className="select">
                                    {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                                        <option key={m} value={m}>{new Date(0, m - 1).toLocaleString('default', { month: 'long' })}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="att-del-month-year" className="label label-required">Year</label>
                                <input id="att-del-month-year" type="number" inputMode="numeric" value={selectedYear} onChange={e => setSelectedYear(parseInt(e.target.value))} className="input" />
                            </div>
                        </div>
                    </div>
                )}

                {/* Mode 3: Holiday Cleanup */}
                {deleteType === 'holiday' && (
                    <div className="space-y-4">
                        <div>
                            <h3 className="text-sm font-semibold text-neutral-800">Clean Up Attendance on Holidays & Weekly Offs</h3>
                            <p className="mt-0.5 text-xs text-neutral-500">Scans and removes any attendance records that were marked on dates declared as holidays or weekly offs in the system calendar.</p>
                        </div>
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                            <div>
                                <label htmlFor="att-del-hol-class" className="label">Class (Optional)</label>
                                <select id="att-del-hol-class" value={selectedClass} onChange={e => setSelectedClass(e.target.value)} className="select">
                                    <option value="">--All Classes--</option>
                                    {classOptions.map(c => <option key={c.id} value={c.class_name}>{c.class_name}</option>)}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="att-del-hol-section" className="label">Section (Optional)</label>
                                <select id="att-del-hol-section" value={selectedSection} onChange={e => setSelectedSection(e.target.value)} className="select">
                                    <option value="">--All Sections--</option>
                                    {sectionOptions.map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="att-del-hol-month" className="label label-required">Month</label>
                                <select id="att-del-hol-month" value={selectedMonth} onChange={e => setSelectedMonth(parseInt(e.target.value))} className="select">
                                    {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                                        <option key={m} value={m}>{new Date(0, m - 1).toLocaleString('default', { month: 'long' })}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="att-del-hol-year" className="label label-required">Year</label>
                                <input id="att-del-hol-year" type="number" inputMode="numeric" value={selectedYear} onChange={e => setSelectedYear(parseInt(e.target.value))} className="input" />
                            </div>
                        </div>
                    </div>
                )}

                {/* Mode 4: Student */}
                {deleteType === 'student' && (
                    <div className="space-y-4">
                        <h3 className="text-sm font-semibold text-neutral-800">Delete Attendance for a Single Student</h3>
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                            <div className="min-w-0 flex-1">
                                <label htmlFor="att-del-stu-search" className="label">Find Student</label>
                                <input
                                    id="att-del-stu-search"
                                    type="text"
                                    placeholder="Enter Name or Admission No..."
                                    value={searchQuery}
                                    onChange={e => setSearchQuery(e.target.value)}
                                    onKeyDown={e => e.key === 'Enter' && handleSearchStudent()}
                                    className="input"
                                />
                            </div>
                            <button type="button" onClick={handleSearchStudent} disabled={loading} className="btn btn-primary w-full sm:w-auto">
                                Search
                            </button>
                        </div>

                        {searchResults.length > 0 && (
                            <div className="max-h-56 divide-y divide-neutral-100 overflow-y-auto rounded-lg border border-neutral-200 bg-white">
                                {searchResults.map(s => (
                                    <button
                                        type="button"
                                        key={s.student_id}
                                        onClick={() => { setSelectedStudent(s); setSearchResults([]); }}
                                        className={`flex w-full flex-wrap justify-between gap-x-3 px-3 py-2.5 text-left text-sm hover:bg-primary-50 ${selectedStudent?.student_id === s.student_id ? 'bg-primary-100 font-bold' : ''}`}
                                    >
                                        <span>{s.first_name} {s.last_name} ({s.admission_no})</span>
                                        <span className="text-neutral-500">Class {s.class} {s.section || ''}</span>
                                    </button>
                                ))}
                            </div>
                        )}

                        {selectedStudent && (
                            <div className="rounded-lg border border-primary-200 bg-primary-50/40 p-3 sm:p-4">
                                <div className="mb-3 flex items-start justify-between gap-3">
                                    <span className="min-w-0 text-sm font-semibold text-primary-800">
                                        Selected: {selectedStudent.first_name} {selectedStudent.last_name} ({selectedStudent.admission_no}) — Class {selectedStudent.class}
                                    </span>
                                    <button type="button" onClick={() => setSelectedStudent(null)} className="btn btn-link shrink-0 text-xs text-danger-600">Change</button>
                                </div>
                                <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm" role="radiogroup" aria-label="Delete scope">
                                    <label className="flex min-h-[2.25rem] cursor-pointer items-center gap-2">
                                        <input type="radio" checked={studentScope === 'date'} onChange={() => setStudentScope('date')} /> Single Date
                                    </label>
                                    <label className="flex min-h-[2.25rem] cursor-pointer items-center gap-2">
                                        <input type="radio" checked={studentScope === 'month'} onChange={() => setStudentScope('month')} /> Entire Month
                                    </label>
                                    <label className="flex min-h-[2.25rem] cursor-pointer items-center gap-2">
                                        <input type="radio" checked={studentScope === 'range'} onChange={() => setStudentScope('range')} /> Date Range
                                    </label>
                                </div>
                                {studentScope === 'date' && (
                                    <div className="w-full sm:w-48">
                                        <label htmlFor="att-del-stu-date" className="label">Date</label>
                                        <input id="att-del-stu-date" type="date" value={date} onChange={e => setDate(e.target.value)} className="input" />
                                    </div>
                                )}
                                {studentScope === 'month' && (
                                    <div className="grid grid-cols-2 gap-3 sm:flex">
                                        <div className="sm:w-44">
                                            <label htmlFor="att-del-stu-month" className="label">Month</label>
                                            <select id="att-del-stu-month" value={selectedMonth} onChange={e => setSelectedMonth(parseInt(e.target.value))} className="select">
                                                {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                                                    <option key={m} value={m}>{new Date(0, m - 1).toLocaleString('default', { month: 'long' })}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div className="sm:w-28">
                                            <label htmlFor="att-del-stu-year" className="label">Year</label>
                                            <input id="att-del-stu-year" type="number" inputMode="numeric" value={selectedYear} onChange={e => setSelectedYear(parseInt(e.target.value))} className="input" />
                                        </div>
                                    </div>
                                )}
                                {studentScope === 'range' && (
                                    <div className="grid grid-cols-1 gap-3 xs:grid-cols-2 sm:flex">
                                        <div className="sm:w-44">
                                            <label htmlFor="att-del-stu-from" className="label">From Date</label>
                                            <input id="att-del-stu-from" type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="input" />
                                        </div>
                                        <div className="sm:w-44">
                                            <label htmlFor="att-del-stu-to" className="label">To Date</label>
                                            <input id="att-del-stu-to" type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="input" />
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}

                <div className="flex justify-end border-t border-neutral-200 pt-4">
                    <button
                        type="button"
                        onClick={handleDelete}
                        disabled={loading}
                        className="btn btn-danger w-full sm:w-auto"
                    >
                        {loading ? 'Processing...' : '⚠️ Confirm Delete Attendance'}
                    </button>
                </div>
            </div>
        </section>
    );
};

const StudentAttendance: React.FC<StudentAttendanceProps> = ({ navigateTo, defaultTab = 'take' }) => {
    const [activeTab, setActiveTab] = useState<AttendanceTab>(defaultTab);

    // Handle dropdown actions
    const handleDropdownAction = (action: string) => {
        if (action === 'Absent Report') {
            setActiveTab('absent-report' as any);
        } else if (action === 'Month Report') {
            setActiveTab('register');
        }
    };

    const renderContent = () => {
        switch (activeTab) {
            case 'take':
                return <TakeAttendanceForm />;
            case 'register':
                return <RegisterView />;
            case 'delete':
                return <DeleteAttendanceTab />;
            case 'absent-report' as any:
                return <AbsentReport />;
            case 'today':
                return <div className="card"><EmptyState title="Today's Report Coming Soon" /></div>;
            default:
                return <TakeAttendanceForm />;
        }
    };

    // Enhanced DropdownItem to handle clicks
    const ActionDropdownItem: React.FC<{ children: React.ReactNode, onClick: () => void }> = ({ children, onClick }) => (
        <a href="#" onClick={(e) => { e.preventDefault(); onClick(); }} className="menu-item" role="menuitem">
            {children}
        </a>
    );

    return (
        <div className="page">
            <AttendanceHeader
                activeTab={activeTab}
                onTabChange={setActiveTab}
                onAction={handleDropdownAction}
                navigateTo={navigateTo}
            />
            {renderContent()}
        </div>
    );
};

export default StudentAttendance;

