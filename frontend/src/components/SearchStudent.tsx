import React, { useEffect, useMemo, useState } from 'react';
import api from '../api';
import { UserIcon } from './icons';
import { EmptyState, LoadingState, StatusBadge } from '../ui';

interface ClassItem {
    id: number;
    class_name: string;
}

interface StudentRecord {
    student_id: number;
    name: string;
    first_name?: string;
    last_name?: string;
    admNo?: string;
    admission_no?: string;
    enrollment_no?: string;
    rollNo?: number | string;
    class?: string;
    section?: string;
    status?: string;
    branch?: string;
    father?: string;
    fatherMobile?: string;
    photo?: string;
    gender?: string;
    dob?: string;
    admission_date?: string;
    BloodGroup?: string;
    Fatherfirstname?: string;
    FatherPhone?: string;
    FatherEmail?: string;
    Motherfirstname?: string;
    SecondaryPhone?: string;
    SecondaryEmail?: string;
    address?: string;
    Category?: string;
}

interface FeeInstallmentRow {
    sr: number;
    title: string;
    payable: number;
    paidAmount: number;
    dueAmount: number;
    concession: number;
    status: string;
    month?: string;
}

interface MonthlySummaryRow {
    key: string;
    label: string;
    sortValue: number;
    feePayable: number;
    feePaid: number;
    feeDue: number;
    feeConcession: number;
    installmentCount: number;
    attendanceTotal: number;
    attendancePresent: number;
    attendanceAbsent: number;
    attendanceOther: number;
}

const MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
];

const MONTH_LOOKUP = MONTHS.reduce<Record<string, number>>((acc, month, index) => {
    acc[month.toLowerCase()] = index;
    acc[month.slice(0, 3).toLowerCase()] = index;
    return acc;
}, {});

const SEARCH_FIELD_OPTIONS = [
    { value: 'name', label: 'Student Name' },
    { value: 'admission', label: 'Admission No' },
    { value: 'enrollment', label: 'Enrollment No' },
    { value: 'father', label: 'Father Name' },
];

const formatDate = (value?: string) => {
    if (!value) return '-';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    }).format(date);
};

const formatCurrency = (value: number) =>
    new Intl.NumberFormat('en-IN', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
    }).format(value || 0);

const extractMonthInfo = (installment: FeeInstallmentRow) => {
    const rawMonth = (installment.month || '').trim();
    if (rawMonth && rawMonth.toLowerCase() !== 'one-time') {
        const monthIndex = MONTH_LOOKUP[rawMonth.toLowerCase()];
        if (monthIndex !== undefined) {
            return {
                key: MONTHS[monthIndex],
                label: MONTHS[monthIndex],
                sortValue: monthIndex,
            };
        }
    }

    const title = installment.title || '';
    const matchedMonth = MONTHS.find((month) =>
        title.toLowerCase().includes(month.toLowerCase())
    );
    if (matchedMonth) {
        return {
            key: matchedMonth,
            label: matchedMonth,
            sortValue: MONTH_LOOKUP[matchedMonth.toLowerCase()],
        };
    }

    return {
        key: 'one-time',
        label: 'One-Time / Other',
        sortValue: 99,
    };
};

const SearchStudent: React.FC = () => {
    const [classes, setClasses] = useState<ClassItem[]>([]);
    const [sections, setSections] = useState<string[]>([]);
    const [students, setStudents] = useState<StudentRecord[]>([]);
    const [selectedStudent, setSelectedStudent] = useState<StudentRecord | null>(null);
    const [feeInstallments, setFeeInstallments] = useState<FeeInstallmentRow[]>([]);
    const [attendanceMap, setAttendanceMap] = useState<Record<string, string>>({});
    const [loadingStudents, setLoadingStudents] = useState(false);
    const [loadingDetails, setLoadingDetails] = useState(false);
    const [hasSearched, setHasSearched] = useState(false);

    const [selectedClass, setSelectedClass] = useState('');
    const [selectedSection, setSelectedSection] = useState('');
    const [selectedStatus, setSelectedStatus] = useState('Active');
    const [searchField, setSearchField] = useState('name');
    const [searchValue, setSearchValue] = useState('');

    useEffect(() => {
        api.get('/classes')
            .then((res) => setClasses(res.data.classes || []))
            .catch(() => setClasses([]));
    }, []);

    useEffect(() => {
        if (!selectedClass) {
            setSections([]);
            setSelectedSection('');
            return;
        }

        const branch = localStorage.getItem('currentBranch') || 'All';
        const academicYear = localStorage.getItem('academicYear') || '';

        api.get('/sections', {
            params: {
                class: selectedClass,
                branch: branch === 'All Branches' ? 'All' : branch,
                academic_year: academicYear,
            },
        })
            .then((res) => setSections(res.data.sections || []))
            .catch(() => setSections([]));
    }, [selectedClass]);

    const loadStudentDetails = async (student: StudentRecord) => {
        setSelectedStudent(student);
        setLoadingDetails(true);

        try {
            const [feeRes, attendanceRes] = await Promise.all([
                api.get(`/fees/student-details/${student.student_id}`),
                api.get('/attendance', {
                    params: { student_id: student.student_id },
                }),
            ]);

            const installments = (feeRes.data.installments || []).map((item: any) => ({
                sr: Number(item.sr || 0),
                title: item.title || '-',
                payable: Number(item.payable || 0),
                paidAmount: Number(item.paidAmount || 0),
                dueAmount: Number(item.dueAmount || 0),
                concession: Number(item.concession || 0),
                status: item.status || 'Pending',
                month: item.month || '',
            }));

            const rawAttendance = attendanceRes.data.attendance || {};
            const studentAttendance = rawAttendance[String(student.student_id)] || rawAttendance[student.student_id] || {};

            setFeeInstallments(installments);
            setAttendanceMap(studentAttendance);
        } catch (error) {
            console.error('Failed to load student detail', error);
            setFeeInstallments([]);
            setAttendanceMap({});
        } finally {
            setLoadingDetails(false);
        }
    };

    const handleSearch = async () => {
        setLoadingStudents(true);
        setHasSearched(true);
        setSelectedStudent(null);
        setFeeInstallments([]);
        setAttendanceMap({});

        const params: Record<string, string> = {
            include_inactive: 'true',
        };

        if (selectedClass) params.class = selectedClass;
        if (selectedSection) params.section = selectedSection;
        if (searchValue.trim()) params.search = searchValue.trim();

        try {
            const res = await api.get('/students', { params });
            let result: StudentRecord[] = res.data.students || [];

            if (selectedStatus !== 'All') {
                result = result.filter((student) => (student.status || '').toLowerCase() === selectedStatus.toLowerCase());
            }

            if (searchValue.trim()) {
                const needle = searchValue.trim().toLowerCase();
                result = result.filter((student) => {
                    if (searchField === 'admission') {
                        return `${student.admNo || student.admission_no || ''}`.toLowerCase().includes(needle);
                    }
                    if (searchField === 'enrollment') {
                        return `${student.enrollment_no || ''}`.toLowerCase().includes(needle);
                    }
                    if (searchField === 'father') {
                        return `${student.father || student.Fatherfirstname || ''}`.toLowerCase().includes(needle);
                    }
                    return `${student.name || ''}`.toLowerCase().includes(needle);
                });
            }

            setStudents(result);

            if (result.length > 0) {
                await loadStudentDetails(result[0]);
            }
        } catch (error) {
            console.error('Failed to search students', error);
            setStudents([]);
        } finally {
            setLoadingStudents(false);
        }
    };

    const monthlySummary = useMemo<MonthlySummaryRow[]>(() => {
        const rows = new Map<string, MonthlySummaryRow>();

        feeInstallments.forEach((installment) => {
            const monthInfo = extractMonthInfo(installment);
            const existing = rows.get(monthInfo.key) || {
                key: monthInfo.key,
                label: monthInfo.label,
                sortValue: monthInfo.sortValue,
                feePayable: 0,
                feePaid: 0,
                feeDue: 0,
                feeConcession: 0,
                installmentCount: 0,
                attendanceTotal: 0,
                attendancePresent: 0,
                attendanceAbsent: 0,
                attendanceOther: 0,
            };

            existing.feePayable += installment.payable || 0;
            existing.feePaid += installment.paidAmount || 0;
            existing.feeDue += installment.dueAmount || 0;
            existing.feeConcession += installment.concession || 0;
            existing.installmentCount += 1;

            rows.set(monthInfo.key, existing);
        });

        Object.entries(attendanceMap).forEach(([dateString, status]) => {
            const date = new Date(dateString);
            if (Number.isNaN(date.getTime())) return;

            const monthIndex = date.getMonth();
            const key = MONTHS[monthIndex];
            const existing = rows.get(key) || {
                key,
                label: key,
                sortValue: monthIndex,
                feePayable: 0,
                feePaid: 0,
                feeDue: 0,
                feeConcession: 0,
                installmentCount: 0,
                attendanceTotal: 0,
                attendancePresent: 0,
                attendanceAbsent: 0,
                attendanceOther: 0,
            };

            const normalizedStatus = (status || '').toLowerCase();
            existing.attendanceTotal += 1;
            if (['present', 'p'].includes(normalizedStatus)) {
                existing.attendancePresent += 1;
            } else if (['absent', 'a'].includes(normalizedStatus)) {
                existing.attendanceAbsent += 1;
            } else {
                existing.attendanceOther += 1;
            }

            rows.set(key, existing);
        });

        return Array.from(rows.values()).sort((a, b) => a.sortValue - b.sortValue || a.label.localeCompare(b.label));
    }, [attendanceMap, feeInstallments]);

    const feeTotals = useMemo(() => {
        return feeInstallments.reduce(
            (acc, row) => {
                acc.payable += row.payable || 0;
                acc.paid += row.paidAmount || 0;
                acc.due += row.dueAmount || 0;
                acc.concession += row.concession || 0;
                return acc;
            },
            { payable: 0, paid: 0, due: 0, concession: 0 }
        );
    }, [feeInstallments]);

    const attendanceTotals = useMemo(() => {
        return monthlySummary.reduce(
            (acc, row) => {
                acc.total += row.attendanceTotal;
                acc.present += row.attendancePresent;
                acc.absent += row.attendanceAbsent;
                acc.other += row.attendanceOther;
                return acc;
            },
            { total: 0, present: 0, absent: 0, other: 0 }
        );
    }, [monthlySummary]);

    return (
        <div className="space-y-4">
            <div className="card">
                <div className="card-header">
                    <div className="min-w-0">
                        <h2 className="text-lg font-semibold text-neutral-900">Search Student</h2>
                        <p className="page-subtitle">
                            View complete student details with month-wise fee and attendance summary.
                        </p>
                    </div>
                </div>

                <div className="card-body">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
                        <div>
                            <label htmlFor="search-student-class" className="label">Class</label>
                            <select
                                id="search-student-class"
                                value={selectedClass}
                                onChange={(e) => setSelectedClass(e.target.value)}
                                className="select"
                            >
                                <option value="">All Classes</option>
                                {classes.map((item) => (
                                    <option key={item.id} value={item.class_name}>
                                        {item.class_name}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label htmlFor="search-student-section" className="label">Section</label>
                            <select
                                id="search-student-section"
                                value={selectedSection}
                                onChange={(e) => setSelectedSection(e.target.value)}
                                className="select"
                            >
                                <option value="">All Sections</option>
                                {sections.map((section) => (
                                    <option key={section} value={section}>
                                        {section}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label htmlFor="search-student-status" className="label">Status</label>
                            <select
                                id="search-student-status"
                                value={selectedStatus}
                                onChange={(e) => setSelectedStatus(e.target.value)}
                                className="select"
                            >
                                <option value="Active">Active</option>
                                <option value="Inactive">Inactive</option>
                                <option value="TC">TC</option>
                                <option value="All">All</option>
                            </select>
                        </div>

                        <div>
                            <label htmlFor="search-student-field" className="label">Search by</label>
                            <select
                                id="search-student-field"
                                value={searchField}
                                onChange={(e) => setSearchField(e.target.value)}
                                className="select"
                            >
                                {SEARCH_FIELD_OPTIONS.map((option) => (
                                    <option key={option.value} value={option.value}>
                                        {option.label}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="sm:col-span-2">
                            <label htmlFor="search-student-value" className="label">Search text</label>
                            <input
                                id="search-student-value"
                                value={searchValue}
                                onChange={(e) => setSearchValue(e.target.value)}
                                placeholder="Search student"
                                className="input"
                            />
                        </div>
                    </div>

                    <div className="mt-4 flex justify-end">
                        <button
                            type="button"
                            onClick={handleSearch}
                            className="btn btn-primary w-full sm:w-auto"
                        >
                            Search
                        </button>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[320px_minmax(0,1fr)] xl:items-start">
                <div className="card overflow-hidden">
                    <div className="border-b border-neutral-200 px-4 py-3">
                        <h3 className="section-title">Students</h3>
                        <p className="mt-0.5 text-xs text-neutral-500" role="status">
                            {loadingStudents ? 'Searching students...' : `${students.length} result(s) found`}
                        </p>
                    </div>

                    <div className="max-h-72 overflow-y-auto xl:max-h-[780px]">
                        {loadingStudents && (
                            <LoadingState label="Loading students..." className="py-8" />
                        )}

                        {!loadingStudents && students.map((student) => (
                            <button
                                type="button"
                                key={student.student_id}
                                onClick={() => loadStudentDetails(student)}
                                aria-pressed={selectedStudent?.student_id === student.student_id}
                                className={`flex w-full items-start gap-3 border-b border-neutral-100 px-4 py-3 text-left transition ${selectedStudent?.student_id === student.student_id ? 'bg-primary-50' : 'hover:bg-neutral-50'}`}
                            >
                                {student.photo ? (
                                    <img
                                        src={student.photo}
                                        alt={student.name}
                                        className="h-12 w-12 shrink-0 rounded-full border border-neutral-200 object-cover"
                                        onError={(e) => { (e.target as HTMLImageElement).style.display='none'; (e.target as HTMLImageElement).parentElement?.classList.add('flex', 'items-center', 'justify-center', 'bg-gray-50'); }}
                                    />
                                ) : (
                                    <div className="h-12 w-12 shrink-0 rounded-full border border-neutral-200 bg-neutral-50 flex items-center justify-center" aria-hidden="true">
                                        <UserIcon className="h-7 w-7 text-neutral-400" />
                                    </div>
                                )}
                                <div className="min-w-0 flex-1">
                                    <div className="truncate font-semibold text-neutral-900">{student.name}</div>
                                    <div className="mt-0.5 text-xs text-neutral-500">
                                        {student.class || '-'} {student.section || ''}
                                    </div>
                                    <div className="mt-0.5 text-xs text-neutral-500">
                                        Adm No: {student.admNo || student.admission_no || '-'}
                                    </div>
                                    <div className="mt-1.5">
                                        <StatusBadge status={student.status || 'Unknown'} />
                                    </div>
                                </div>
                            </button>
                        ))}

                        {!loadingStudents && hasSearched && students.length === 0 && (
                            <EmptyState className="py-8" title="No students found" description="No students found for the selected filters." />
                        )}

                        {!loadingStudents && !hasSearched && (
                            <EmptyState className="py-8" title="No search yet" description="Run a search to load students." />
                        )}
                    </div>
                </div>

                <div className="min-w-0 space-y-4">
                    {!selectedStudent && (
                        <div className="card border-dashed">
                            <EmptyState
                                title="Student details will appear here"
                                description="Search and choose a student to view the monthly fee and attendance summary."
                            />
                        </div>
                    )}

                    {selectedStudent && (
                        <>
                            <div className="card">
                                <div className="grid grid-cols-1 gap-5 p-4 sm:grid-cols-2 sm:p-5 2xl:grid-cols-[200px_repeat(4,minmax(0,1fr))]">
                                    <div className="text-center sm:col-span-2 2xl:col-span-1">
                                        {selectedStudent.photo ? (
                                            <img
                                                src={selectedStudent.photo}
                                                alt={selectedStudent.name}
                                                className="mx-auto h-24 w-24 rounded-full border-4 border-primary-100 object-cover"
                                                onError={(e) => { (e.target as HTMLImageElement).style.display='none'; (e.target as HTMLImageElement).parentElement?.classList.add('flex', 'items-center', 'justify-center', 'bg-gray-50'); }}
                                            />
                                        ) : (
                                            <div className="mx-auto h-24 w-24 rounded-full border-4 border-primary-100 bg-neutral-50 flex items-center justify-center" aria-hidden="true">
                                                <UserIcon className="h-14 w-14 text-neutral-300" />
                                            </div>
                                        )}
                                        <h3 className="mt-3 break-words text-lg font-semibold text-neutral-900">{selectedStudent.name}</h3>
                                        <p className="mt-0.5 text-sm text-neutral-500">
                                            {selectedStudent.class || '-'} / {selectedStudent.section || '-'}
                                        </p>
                                        <p className="mt-0.5 text-sm text-neutral-500">{selectedStudent.branch || '-'}</p>
                                        <div className="mt-2">
                                            <StatusBadge status={selectedStudent.status || 'Unknown'} />
                                        </div>
                                    </div>

                                    <div className="space-y-3">
                                        <DetailRow label="Admission No" value={selectedStudent.admNo || selectedStudent.admission_no} />
                                        <DetailRow label="Roll No" value={selectedStudent.rollNo} />
                                        <DetailRow label="Gender" value={selectedStudent.gender} />
                                        <DetailRow label="Date of Birth" value={formatDate(selectedStudent.dob)} />
                                        <DetailRow label="Admission Date" value={formatDate(selectedStudent.admission_date)} />
                                        <DetailRow label="Category" value={selectedStudent.Category} />
                                    </div>

                                    <div className="space-y-3">
                                        <DetailRow label="Father Name" value={selectedStudent.Fatherfirstname || selectedStudent.father} />
                                        <DetailRow label="Father Mobile" value={selectedStudent.FatherPhone || selectedStudent.fatherMobile} />
                                        <DetailRow label="Father Email" value={selectedStudent.FatherEmail} />
                                        <DetailRow label="Blood Group" value={selectedStudent.BloodGroup} />
                                    </div>

                                    <div className="space-y-3">
                                        <DetailRow label="Mother Name" value={selectedStudent.Motherfirstname} />
                                        <DetailRow label="Mother Mobile" value={selectedStudent.SecondaryPhone} />
                                        <DetailRow label="Mother Email" value={selectedStudent.SecondaryEmail} />
                                        <DetailRow label="Address" value={selectedStudent.address} />
                                    </div>

                                    <div className="grid grid-cols-2 content-start gap-3 2xl:grid-cols-1">
                                        <MiniStat label="Fee Payable" value={`Rs ${formatCurrency(feeTotals.payable)}`} tone="violet" />
                                        <MiniStat label="Fee Due" value={`Rs ${formatCurrency(feeTotals.due)}`} tone="rose" />
                                        <MiniStat label="Attendance Present" value={`${attendanceTotals.present}/${attendanceTotals.total || 0}`} tone="emerald" />
                                        <MiniStat label="Attendance Absent" value={`${attendanceTotals.absent}`} tone="amber" />
                                    </div>
                                </div>
                            </div>

                            <div className="card overflow-hidden">
                                <div className="border-b border-neutral-200 px-4 py-3 sm:px-5">
                                    <h3 className="section-title">Monthly Fee and Attendance Summary</h3>
                                    <p className="mt-0.5 text-sm text-neutral-500">
                                        Month-wise snapshot for the selected student.
                                    </p>
                                </div>

                                {loadingDetails ? (
                                    <LoadingState label="Loading student summary..." />
                                ) : monthlySummary.length === 0 ? (
                                    <EmptyState title="No records" description="No fee or attendance records available for this student." />
                                ) : (
                                    <div className="table-wrap rounded-none border-0">
                                        <table className="data-table">
                                            <thead>
                                                <tr>
                                                    <th>Month</th>
                                                    <th className="num">Fee Payable</th>
                                                    <th className="num">Fee Paid</th>
                                                    <th className="num">Fee Due</th>
                                                    <th className="num">Concession</th>
                                                    <th className="num">Installments</th>
                                                    <th className="num">Attendance Days</th>
                                                    <th className="num">Present</th>
                                                    <th className="num">Absent</th>
                                                    <th className="num">Other</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {monthlySummary.map((row) => (
                                                    <tr key={row.key}>
                                                        <td className="whitespace-nowrap font-semibold text-neutral-900">{row.label}</td>
                                                        <td className="num whitespace-nowrap">Rs {formatCurrency(row.feePayable)}</td>
                                                        <td className="num whitespace-nowrap text-accent-700">Rs {formatCurrency(row.feePaid)}</td>
                                                        <td className="num whitespace-nowrap text-danger-700">Rs {formatCurrency(row.feeDue)}</td>
                                                        <td className="num whitespace-nowrap">Rs {formatCurrency(row.feeConcession)}</td>
                                                        <td className="num">{row.installmentCount}</td>
                                                        <td className="num">{row.attendanceTotal}</td>
                                                        <td className="num">{row.attendancePresent}</td>
                                                        <td className="num">{row.attendanceAbsent}</td>
                                                        <td className="num">{row.attendanceOther}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                            <tfoot>
                                                <tr>
                                                    <td>Total</td>
                                                    <td className="num whitespace-nowrap">Rs {formatCurrency(feeTotals.payable)}</td>
                                                    <td className="num whitespace-nowrap">Rs {formatCurrency(feeTotals.paid)}</td>
                                                    <td className="num whitespace-nowrap">Rs {formatCurrency(feeTotals.due)}</td>
                                                    <td className="num whitespace-nowrap">Rs {formatCurrency(feeTotals.concession)}</td>
                                                    <td className="num">{feeInstallments.length}</td>
                                                    <td className="num">{attendanceTotals.total}</td>
                                                    <td className="num">{attendanceTotals.present}</td>
                                                    <td className="num">{attendanceTotals.absent}</td>
                                                    <td className="num">{attendanceTotals.other}</td>
                                                </tr>
                                            </tfoot>
                                        </table>
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};

const DetailRow: React.FC<{ label: string; value?: string | number | null }> = ({ label, value }) => (
    <div className="min-w-0">
        <div className="text-xs font-medium text-neutral-500">{label}</div>
        <div className="mt-0.5 break-words text-sm font-medium text-neutral-900">{value || '-'}</div>
    </div>
);

const MiniStat: React.FC<{ label: string; value: string; tone: 'violet' | 'rose' | 'emerald' | 'amber' }> = ({ label, value, tone }) => {
    const toneMap = {
        violet: 'bg-primary-50 text-primary-700',
        rose: 'bg-danger-50 text-danger-700',
        emerald: 'bg-accent-50 text-accent-700',
        amber: 'bg-warning-50 text-warning-700',
    };

    return (
        <div className={`min-w-0 rounded-lg px-3 py-2.5 ${toneMap[tone]}`}>
            <div className="text-xs font-medium">{label}</div>
            <div className="mt-0.5 break-words text-base font-semibold tabular-nums">{value}</div>
        </div>
    );
};

export default SearchStudent;
