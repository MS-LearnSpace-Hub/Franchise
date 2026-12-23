import React, { useState, useEffect, useCallback } from 'react';
import api from '../api';
import { SearchIcon, ArrowBackIcon, UserIcon } from './icons';
import { EmptyState, LoadingState, notify } from '../ui';

interface UpdateStudentDetailsProps {
    onBack: () => void;
}

interface Student {
    student_id: number;
    id: number;
    name: string;
    admission_no: string;
    admNo: string;
    rollNo: string;
    Roll_Number: number | string;
    class: string;
    section: string;
    photo: string;
    [key: string]: any;
}

interface Category {
    id: string;
    label: string;
    columns: { key: string; label: string }[];
}

const CATEGORIES: Category[] = [
    {
        id: 'personal',
        label: 'Personal Details',
        columns: [
            { key: 'dob', label: 'DOB' },
            { key: 'gender', label: 'Gender' },
            { key: 'BloodGroup', label: 'Blood Group' },
            { key: 'Religion', label: 'Religion' },
            { key: 'Caste', label: 'Caste' },
            { key: 'Category', label: 'Student Category' },
            { key: 'MotherTongue', label: 'Mother Tongue' },
        ]
    },
    {
        id: 'contact',
        label: 'Contact Details',
        columns: [
            { key: 'phone', label: 'Mobile' },
            { key: 'email', label: 'Email' },
            { key: 'address', label: 'Present Address' },
            { key: 'Fatherfirstname', label: 'Father Name' },
            { key: 'FatherPhone', label: 'Father Mobile' },
        ]
    },
    {
        id: 'academic',
        label: 'Academic Details',
        columns: [
            { key: 'Roll_Number', label: 'Roll Number' },
            { key: 'admission_date', label: 'Admission Date' },
            { key: 'AdmissionClass', label: 'Admission Class' },
            { key: 'AdmissionCategory', label: 'Admission Category' },
            { key: 'StudentType', label: 'Student Type' },
            { key: 'House', label: 'House' },
        ]
    },
    {
        id: 'address',
        label: 'Address & Physical',
        columns: [
            { key: 'address', label: 'Present Address' },
            { key: 'permanentCity', label: 'Permanent City' },
            { key: 'StudentHeight', label: 'Student Height' },
            { key: 'StudentWeight', label: 'Student Weight' },
        ]
    },
    {
        id: 'parent_id',
        label: 'Parent & ID Details',
        columns: [
            { key: 'Fatherfirstname', label: 'Father Name' },
            { key: 'Motherfirstname', label: 'Mother Name' },
            { key: 'GuardianName', label: 'Guardian Name' },
            { key: 'Adharcardno', label: 'Aadhar No' },
            { key: 'SamagraId', label: 'Samagra ID' },
            { key: 'PEN', label: 'PEN' },
            { key: 'ApaarId', label: 'Apaar ID' },
        ]
    }
];

const READ_ONLY_FIELDS = [
    'class', 'admission_date', 'AdmissionClass', 'admission_no',
    'admNo', 'Doa', 'section', 'academic_year', 'student_id',
    'id', 'name', 'photo', 'rollNo', 'is_promoted', 'is_locked',
];

const DISPLAY_READONLY_FIELDS = ['admission_date', 'AdmissionClass'];

const STUDENTS_PER_PAGE = 10;

const UpdateStudentDetails: React.FC<UpdateStudentDetailsProps> = ({ onBack }) => {
    const [selectedCategory, setSelectedCategory] = useState<string>(CATEGORIES[0].id);
    const [students, setStudents] = useState<Student[]>([]);
    const [loading, setLoading] = useState(false);
    const [classOptions, setClassOptions] = useState<any[]>([]);
    const [sectionOptions, setSectionOptions] = useState<string[]>([]);
    const [selectedClass, setSelectedClass] = useState('');
    const [selectedSection, setSelectedSection] = useState('');
    const [searchTerm, setSearchTerm] = useState('');
    const [modifiedStudents, setModifiedStudents] = useState<Record<number, Partial<Student>>>({});
    const [savingIds, setSavingIds] = useState<Set<number>>(new Set());
    const [saveErrors, setSaveErrors] = useState<Record<number, string>>({});
    const [saveSuccess, setSaveSuccess] = useState<Set<number>>(new Set());
    const [currentPage, setCurrentPage] = useState(1);

    const successTimeoutsRef = React.useRef<Record<number, ReturnType<typeof setTimeout>>>({});

    useEffect(() => {
        return () => {
            Object.values(successTimeoutsRef.current).forEach(clearTimeout);
        };
    }, []);

    useEffect(() => {
        api.get('/classes')
            .then(res => {
                const list = res.data.classes || [];
                list.sort((a: any, b: any) => a.id - b.id);
                setClassOptions(list);
            })
            .catch(err => console.error("Failed to load classes", err));
    }, []);

    useEffect(() => {
        if (!selectedClass) {
            setSectionOptions([]);
            setSelectedSection('');
            return;
        }
        const branch = localStorage.getItem('currentBranch') || 'All';
        const academicYear = localStorage.getItem('academicYear') || '';
        api.get('/sections', {
            params: { class: selectedClass, branch, academic_year: academicYear }
        })
            .then(res => setSectionOptions(res.data.sections || []))
            .catch(() => setSectionOptions([]));
    }, [selectedClass]);

    const loadStudents = useCallback(() => {
        if (!selectedClass || !selectedSection) return;
        setLoading(true);
        setModifiedStudents({});
        setSaveErrors({});
        setSaveSuccess(new Set());

        const globalBranch = localStorage.getItem('currentBranch') || '';
        const academicYear = localStorage.getItem('academicYear') || '';

        api.get('/students', {
            params: {
                class: selectedClass,
                section: selectedSection,
                branch: globalBranch === "All" || globalBranch === "All Branches" ? "All" : globalBranch,
                academic_year: academicYear
            },
            headers: { 'X-Academic-Year': academicYear }
        })
            .then(res => setStudents(res.data.students || []))
            .catch(() => setStudents([]))
            .finally(() => setLoading(false));
    }, [selectedClass, selectedSection]);

    useEffect(() => {
        loadStudents();
    }, [selectedClass, selectedSection, loadStudents]);

    useEffect(() => {
        setCurrentPage(1);
    }, [selectedCategory, searchTerm, selectedClass, selectedSection]);

    const handleFieldChange = (studentId: number, field: string, value: any) => {
        if (READ_ONLY_FIELDS.includes(field)) return;

        setSaveErrors(prev => {
            const next = { ...prev };
            delete next[studentId];
            return next;
        });
        setSaveSuccess(prev => {
            const next = new Set(prev);
            next.delete(studentId);
            return next;
        });

        setModifiedStudents(prev => ({
            ...prev,
            [studentId]: {
                ...(prev[studentId] || {}),
                [field]: value
            }
        }));
    };

    const saveStudentChanges = async (studentId: number) => {
        const changes = modifiedStudents[studentId];
        if (!changes || Object.keys(changes).length === 0) return;

        const cleanChanges: Record<string, any> = {};
        for (const [key, value] of Object.entries(changes)) {
            if (!READ_ONLY_FIELDS.includes(key)) {
                cleanChanges[key] = value;
            }
        }

        if (Object.keys(cleanChanges).length === 0) return;

        setSavingIds(prev => new Set(prev).add(studentId));
        setSaveErrors(prev => {
            const next = { ...prev };
            delete next[studentId];
            return next;
        });

        try {
            const academicYear = localStorage.getItem('academicYear') || '';
            const payload: Record<string, any> = {
                ...cleanChanges,
                academic_year: academicYear,
            };

            if (cleanChanges.Roll_Number !== undefined) {
                payload.class = selectedClass;
                payload.section = selectedSection;
            }

            await api.put(`/students/${studentId}`, payload);

            setStudents(prev => prev.map(s => {
                const sid = s.student_id || s.id;
                if (sid === studentId) return { ...s, ...cleanChanges };
                return s;
            }));

            setModifiedStudents(prev => {
                const next = { ...prev };
                delete next[studentId];
                return next;
            });

            setSaveSuccess(prev => new Set(prev).add(studentId));

            if (successTimeoutsRef.current[studentId]) {
                clearTimeout(successTimeoutsRef.current[studentId]);
            }

            successTimeoutsRef.current[studentId] = setTimeout(() => {
                setSaveSuccess(prev => {
                    const next = new Set(prev);
                    next.delete(studentId);
                    return next;
                });
                delete successTimeoutsRef.current[studentId];
            }, 3000);

        } catch (err: any) {
            const errorMsg = err.response?.data?.error || err.message || "Failed to update";
            setSaveErrors(prev => ({ ...prev, [studentId]: errorMsg }));
        } finally {
            setSavingIds(prev => {
                const next = new Set(prev);
                next.delete(studentId);
                return next;
            });
        }
    };

    const filteredStudents = students.filter(s => {
        const name = (s.name || '').toLowerCase();
        const admNo = (s.admission_no || s.admNo || '').toLowerCase();
        const enrollNo = (s.enrollment_no || '').toLowerCase();
        const rollNo = s.Roll_Number ? s.Roll_Number.toString().toLowerCase() : '';
        const term = searchTerm.toLowerCase();
        return name.includes(term) || admNo.includes(term) || enrollNo.includes(term) || rollNo.includes(term);
    });

    const totalStudents = filteredStudents.length;
    const totalPages = Math.ceil(totalStudents / STUDENTS_PER_PAGE);
    const indexOfFirstStudent = (currentPage - 1) * STUDENTS_PER_PAGE;
    const indexOfLastStudent = Math.min(indexOfFirstStudent + STUDENTS_PER_PAGE, totalStudents);
    const currentStudents = filteredStudents.slice(indexOfFirstStudent, indexOfLastStudent);

    const activeCat = CATEGORIES.find(c => c.id === selectedCategory)!;

    // Generate page numbers to show
    const getPageNumbers = () => {
        const pages: (number | string)[] = [];
        const maxVisible = 7;

        if (totalPages <= maxVisible) {
            for (let i = 1; i <= totalPages; i++) pages.push(i);
        } else {
            if (currentPage <= 4) {
                for (let i = 1; i <= 5; i++) pages.push(i);
                pages.push('...');
                pages.push(totalPages);
            } else if (currentPage >= totalPages - 3) {
                pages.push(1);
                pages.push('...');
                for (let i = totalPages - 4; i <= totalPages; i++) pages.push(i);
            } else {
                pages.push(1);
                pages.push('...');
                for (let i = currentPage - 1; i <= currentPage + 1; i++) pages.push(i);
                pages.push('...');
                pages.push(totalPages);
            }
        }
        return pages;
    };

    return (
        <div className="space-y-4">
            {/* Title row */}
            <div className="page-header mb-0 sm:mb-0">
                <div className="flex min-w-0 items-center gap-3">
                    <button
                        type="button"
                        onClick={onBack}
                        className="btn-icon border border-neutral-200 bg-white"
                        title="Back"
                        aria-label="Back"
                    >
                        <ArrowBackIcon className="w-5 h-5" aria-hidden="true" />
                    </button>
                    <div className="min-w-0">
                        <h2 className="text-lg font-semibold text-neutral-900">
                            Update Student Details
                        </h2>
                        <p className="page-subtitle">Edit a category of fields for a whole class, one row at a time.</p>
                    </div>
                </div>
            </div>

            {/* Filters */}
            <div className="card card-body">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                        <label htmlFor="update-details-class" className="label">Class</label>
                        <select
                            id="update-details-class"
                            value={selectedClass}
                            onChange={(e) => {
                                setSelectedClass(e.target.value);
                                setSelectedSection('');
                            }}
                            className="select"
                        >
                            <option value="">-- Select Class --</option>
                            {classOptions.map(c => (
                                <option key={c.id} value={c.class_name}>{c.class_name}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label htmlFor="update-details-section" className="label">Section</label>
                        <select
                            id="update-details-section"
                            value={selectedSection}
                            onChange={(e) => setSelectedSection(e.target.value)}
                            className="select"
                        >
                            <option value="">-- Select Section --</option>
                            {sectionOptions.map(s => (
                                <option key={s} value={s}>{s}</option>
                            ))}
                        </select>
                    </div>

                    <div className="sm:col-span-2">
                        <label htmlFor="update-details-search" className="label">Search</label>
                        <div className="relative">
                            <input
                                id="update-details-search"
                                type="text"
                                placeholder="Search students..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="input pl-9"
                            />
                            <SearchIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" aria-hidden="true" />
                        </div>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[14rem_minmax(0,1fr)] lg:items-start">
                {/* Categories: side list on desktop, scrolling strip on phones */}
                <div className="card min-w-0 p-2 lg:p-3">
                    <h3 className="eyebrow mb-2 hidden px-2 lg:block">
                        Categories
                    </h3>
                    <nav aria-label="Categories" className="scrollbar-none flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
                        {CATEGORIES.map(cat => (
                            <button
                                type="button"
                                key={cat.id}
                                onClick={() => setSelectedCategory(cat.id)}
                                aria-pressed={selectedCategory === cat.id}
                                className={`min-h-[2.5rem] shrink-0 whitespace-nowrap rounded-md px-3 text-left text-sm font-medium lg:w-full ${selectedCategory === cat.id
                                    ? 'bg-primary-600 text-white'
                                    : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
                                    }`}
                            >
                                {cat.label}
                            </button>
                        ))}
                    </nav>
                </div>

                {/* Right Panel */}
                <div className="min-w-0 space-y-3">
                    {/* Table */}
                    <div className="table-wrap">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>
                                        S.No
                                    </th>
                                    <th>
                                        Student Name
                                    </th>
                                    <th>
                                        Adm No.
                                    </th>
                                    {activeCat.columns.map(col => (
                                        <th
                                            key={col.key}
                                        >
                                            {col.label}
                                        </th>
                                    ))}
                                    <th className="w-28">
                                        Action
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {loading ? (
                                    <tr>
                                        <td
                                            colSpan={activeCat.columns.length + 4}
                                        >
                                            <LoadingState label="Loading students..." />
                                        </td>
                                    </tr>
                                ) : currentStudents.length === 0 ? (
                                    <tr>
                                        <td
                                            colSpan={activeCat.columns.length + 4}
                                        >
                                            <EmptyState
                                                title={selectedClass && selectedSection
                                                    ? 'No students found matching your filters.'
                                                    : 'Please select a Class and Section to view students.'}
                                            />
                                        </td>
                                    </tr>
                                ) : (
                                    currentStudents.map((student, idx) => {
                                        const sid = student.student_id || student.id;
                                        const isModified = !!modifiedStudents[sid] &&
                                            Object.keys(modifiedStudents[sid]).length > 0;
                                        const isSaving = savingIds.has(sid);
                                        const hasError = !!saveErrors[sid];
                                        const isSuccess = saveSuccess.has(sid);

                                        return (
                                            <tr
                                                key={sid}
                                                className={`transition-colors duration-150 ${hasError
                                                    ? 'bg-danger-50'
                                                    : isSuccess
                                                        ? 'bg-accent-50'
                                                        : isModified
                                                            ? 'bg-warning-50'
                                                            : ''
                                                    }`}
                                            >
                                                <td className="whitespace-nowrap text-neutral-500">
                                                    {indexOfFirstStudent + idx + 1}
                                                </td>
                                                <td className="whitespace-nowrap">
                                                    <div className="flex items-center gap-3">
                                                        {student.photo ? (
                                                            <img
                                                                src={student.photo}
                                                                className="w-9 h-9 rounded-full border border-neutral-200 object-cover flex-shrink-0"
                                                                alt={student.name}
                                                                onError={(e) => {
                                                                    (e.target as HTMLImageElement).src = '';
                                                                    (e.target as HTMLImageElement).style.display = 'none';
                                                                }}
                                                            />
                                                        ) : (
                                                            <div className="w-9 h-9 rounded-full border border-neutral-200 bg-neutral-100 flex items-center justify-center flex-shrink-0" aria-hidden="true">
                                                                <UserIcon className="w-5 h-5 text-neutral-400" />
                                                            </div>
                                                        )}
                                                        <span className="font-semibold text-neutral-900 text-sm">
                                                            {student.name}
                                                        </span>
                                                    </div>
                                                </td>
                                                <td className="whitespace-nowrap text-neutral-600">
                                                    {student.admission_no || student.admNo}
                                                </td>

                                                {activeCat.columns.map(col => {
                                                    const isDisplayReadOnly = DISPLAY_READONLY_FIELDS.includes(col.key);
                                                    const currentVal = modifiedStudents[sid]?.[col.key] ?? student[col.key] ?? '';
                                                    const displayVal = currentVal !== null && currentVal !== undefined
                                                        ? String(currentVal)
                                                        : '';

                                                    return (
                                                        <td key={col.key} className="!px-2 !py-1.5">
                                                            {isDisplayReadOnly ? (
                                                                <span className="px-2 text-neutral-500">
                                                                    {displayVal || '-'}
                                                                </span>
                                                            ) : (
                                                                <input
                                                                    type="text"
                                                                    aria-label={`${col.label} – ${student.name}`}
                                                                    value={displayVal}
                                                                    onChange={(e) =>
                                                                        handleFieldChange(sid, col.key, e.target.value)
                                                                    }
                                                                    disabled={isSaving}
                                                                    className={`input input-sm min-w-[100px] ${isSaving
                                                                        ? 'opacity-50'
                                                                        : modifiedStudents[sid]?.[col.key] !== undefined
                                                                            ? 'border-primary-400 bg-primary-50'
                                                                            : ''
                                                                        }`}
                                                                />
                                                            )}
                                                        </td>
                                                    );
                                                })}

                                                <td>
                                                    <div className="flex flex-col gap-1 items-center">
                                                        {hasError && (
                                                            <button
                                                                type="button"
                                                                className="badge badge-danger max-w-[120px] cursor-pointer"
                                                                title={saveErrors[sid]}
                                                                onClick={() => notify(saveErrors[sid], 'error')}
                                                            >
                                                                ⚠️ Error
                                                            </button>
                                                        )}
                                                        {isSuccess && (
                                                            <span className="badge badge-success" role="status">
                                                                ✓ Saved
                                                            </span>
                                                        )}
                                                        {isModified && !isSaving && (
                                                            <button
                                                                type="button"
                                                                onClick={() => saveStudentChanges(sid)}
                                                                className="btn btn-primary btn-sm w-full"
                                                            >
                                                                SAVE
                                                            </button>
                                                        )}
                                                        {isSaving && (
                                                            <div className="flex items-center gap-1.5 whitespace-nowrap text-xs text-primary-700" role="status">
                                                                <span className="spinner h-3 w-3" aria-hidden="true" />
                                                                Saving...
                                                            </div>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Pagination Bar */}
                    {totalStudents > 0 && (
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            {/* Left: Record info */}
                            <span className="text-sm text-neutral-500">
                                Showing {totalStudents === 0 ? 0 : indexOfFirstStudent + 1} to{' '}
                                {indexOfLastStudent} of {totalStudents} records
                            </span>

                            {/* Right: Pagination controls */}
                            {totalPages > 1 && (
                                <nav aria-label="Pagination" className="flex flex-wrap items-center gap-1">
                                    {/* Previous */}
                                    <button
                                        type="button"
                                        onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                                        disabled={currentPage === 1}
                                        className="btn btn-secondary btn-sm"
                                    >
                                        Previous
                                    </button>

                                    {/* Page Numbers */}
                                    {getPageNumbers().map((page, index) => (
                                        <React.Fragment key={index}>
                                            {page === '...' ? (
                                                <span className="px-1 text-sm text-neutral-400" aria-hidden="true">...</span>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => setCurrentPage(page as number)}
                                                    aria-current={currentPage === page ? 'page' : undefined}
                                                    aria-label={`Page ${page}`}
                                                    className={`btn btn-sm min-w-[2rem] px-2 ${currentPage === page
                                                        ? 'btn-primary'
                                                        : 'btn-ghost'
                                                        }`}
                                                >
                                                    {page}
                                                </button>
                                            )}
                                        </React.Fragment>
                                    ))}

                                    {/* Next */}
                                    <button
                                        type="button"
                                        onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                                        disabled={currentPage === totalPages}
                                        className="btn btn-secondary btn-sm"
                                    >
                                        Next
                                    </button>
                                </nav>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default UpdateStudentDetails;