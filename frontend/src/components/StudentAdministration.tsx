// ---------------- COMPLETE & FIXED StudentAdministration.tsx ----------------

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Ban, CheckCircle2, Info, Lock, Pencil, Printer } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { Page } from '../App';
import { ChevronDownIcon, SearchIcon, UserIcon } from './icons';
import { EmptyState, Modal, TableSkeleton, confirmDialog, notify } from '../ui';
import ComingSoon from './ComingSoon';
import ImportStudentData from './ImportStudentData';
import CreateStudent from './CreateStudent';
import PromoteStudents from './PromoteStudents';
import DemoteStudents from './DemoteStudents';
import ClassSummary from './ClassSummary';
import MakeStudentInactive from './MakeStudentInactive';
import SearchStudent from './SearchStudent';
import UpdateStudentDetails from './UpdateStudentDetails';
import ChangeSection from './ChangeSection';
import { Student } from '../types';
import api from '../api';

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------
interface StudentAdministrationProps {
    navigateTo: (page: Page) => void;
}

// Page view types
type StudentAdminView =
    'students' | 'search' | 'summary' | 'upgrade' | {/*'reports' | 'certificates'*/ }
    | 'import' | 'addStudent' | 'viewStudent' | 'editStudent'
    | 'inactive' | 'inactiveReport' | 'demote' | 'updateDetails' | 'changeSection';

// ---------------------------------------------------------------------------
// Dropdown menu item
// ---------------------------------------------------------------------------
const DropdownItem: React.FC<{ children: any; onClick?: () => void; active?: boolean }> =
    ({ children, onClick, active }) => (
        <button
            type="button"
            role="menuitem"
            onClick={(e) => { e.preventDefault(); onClick?.(); }}
            className={`menu-item ${active ? 'menu-item-active' : ''}`}
        >
            {children}
        </button>
    );

// ---------------------------------------------------------------------------
// Pagination Component
// ---------------------------------------------------------------------------
interface PaginationProps {
    currentPage: number;
    totalPages: number;
    onPageChange: (page: number) => void;
    totalItems: number;
    itemsPerPage: number;
}

const Pagination: React.FC<PaginationProps> = ({
    currentPage,
    totalPages,
    onPageChange,
    totalItems,
    itemsPerPage,
}) => {
    if (totalPages <= 1) return null;

    // Generate page numbers to display (with ellipsis logic)
    const getPages = (): { pages: number[]; showLastPage: boolean } => {
        const pages: number[] = [];
        let showLastPage = false;

        if (totalPages <= 5) {
            // Show all pages if 5 or fewer
            for (let i = 1; i <= totalPages; i++) {
                pages.push(i);
            }
        } else {
            // Show first 3 pages around current
            const start = Math.max(1, currentPage - 1);
            const end = Math.min(totalPages - 1, start + 2);

            for (let i = start; i <= end; i++) {
                pages.push(i);
            }

            // Show ellipsis + last page if there's a gap
            if (end < totalPages - 1) {
                showLastPage = true;
            } else if (end === totalPages - 1) {
                // No ellipsis needed, just show last page
                pages.push(totalPages);
            }
        }

        return { pages, showLastPage };
    };

    const { pages, showLastPage } = getPages();

    const pageBtn = (active: boolean) =>
        `btn btn-sm min-w-[2rem] px-2 ${active ? 'btn-primary' : 'btn-ghost'}`;

    return (
        <nav aria-label="Pagination" className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <span className="text-sm text-neutral-500">
                Showing {((currentPage - 1) * itemsPerPage) + 1} to {Math.min(currentPage * itemsPerPage, totalItems)} of {totalItems} records
            </span>
            <div className="flex items-center gap-1 flex-wrap">
                <button
                    type="button"
                    disabled={currentPage === 1}
                    onClick={() => onPageChange(currentPage - 1)}
                    className="btn btn-secondary btn-sm mr-1"
                >
                    Previous
                </button>

                {pages.map(p => (
                    <button
                        type="button"
                        key={p}
                        onClick={() => onPageChange(p)}
                        aria-current={currentPage === p ? 'page' : undefined}
                        aria-label={`Page ${p}`}
                        className={pageBtn(currentPage === p)}
                    >
                        {p}
                    </button>
                ))}

                {showLastPage && (
                    <>
                        <span className="px-1 text-sm text-neutral-400" aria-hidden="true">...</span>
                        <button
                            type="button"
                            onClick={() => onPageChange(totalPages)}
                            aria-current={currentPage === totalPages ? 'page' : undefined}
                            aria-label={`Page ${totalPages}`}
                            className={pageBtn(currentPage === totalPages)}
                        >
                            {totalPages}
                        </button>
                    </>
                )}

                <button
                    type="button"
                    disabled={currentPage === totalPages}
                    onClick={() => onPageChange(currentPage + 1)}
                    className="btn btn-secondary btn-sm ml-1"
                >
                    Next
                </button>
            </div>
        </nav>
    );
};

// ---------------------------------------------------------------------------
// Header Component
// ---------------------------------------------------------------------------
const StudentAdminHeader: React.FC<{ activeView: StudentAdminView; setActiveView: any }> =
    ({ activeView, setActiveView }) => {
        const { hasPermission } = useAuth();
        const [open, setOpen] = useState<string | null>(null);
        const barRef = useRef<HTMLDivElement>(null);
        const inactiveRef = useRef<HTMLButtonElement>(null);

        const toggle = (name: string) => setOpen(open === name ? null : name);

        const btn = (view: StudentAdminView) =>
            `tab ${activeView === view ? 'tab-active' : ''}`;

        const current = (view: StudentAdminView) => (activeView === view ? 'page' as const : undefined);

        // The tab bar scrolls sideways, so the "Inactive" menu is rendered outside it
        // and lined up with its trigger.
        const menuLeft = () => {
            const bar = barRef.current;
            const trigger = inactiveRef.current;
            if (!bar || !trigger) return 0;
            return Math.max(0, Math.min(trigger.offsetLeft - bar.scrollLeft, bar.clientWidth - 224));
        };

        const inactiveActive = activeView === 'inactive' || activeView === 'inactiveReport';

        return (
            <div className="no-print mb-4">
                <div className="page-header">
                    <div className="min-w-0">
                        <h1 className="page-title">Students</h1>
                        <p className="page-subtitle">Admissions, student records and class movement</p>
                    </div>
                </div>

                <div className="relative">
                    <nav ref={barRef} aria-label="Student administration" className="tabs">
                        {hasPermission('administration.student.student-administration', 'read') && (
                            <button type="button" className={btn('students')} aria-current={current('students')} onClick={() => setActiveView('students')}>Students</button>
                        )}
                        {hasPermission('administration.student.create-student', 'write') && (
                            <button type="button" className={btn('addStudent')} aria-current={current('addStudent')} onClick={() => setActiveView('addStudent')}>Create Student</button>
                        )}
                        {hasPermission('administration.student.search-student', 'read') && (
                            <button type="button" className={btn('search')} aria-current={current('search')} onClick={() => setActiveView('search')}>Search</button>
                        )}
                        {hasPermission('administration.student.update-student-details', 'write') && (
                            <button type="button" className={btn('updateDetails')} aria-current={current('updateDetails')} onClick={() => setActiveView('updateDetails')}>Update Student Details</button>
                        )}
                        {(hasPermission('setup.school-setup.class-summary', 'read') || hasPermission('administration.student.student-administration', 'read')) && (
                            <button type="button" className={btn('summary')} aria-current={current('summary')} onClick={() => setActiveView('summary')}>Class Summary</button>
                        )}

                        {/*<Dropdown title="Report" isOpen={open === 'report'} onToggle={() => toggle('report')}>
                            <DropdownItem>Custom Download</DropdownItem>
                            <DropdownItem>Pre-defined Download</DropdownItem>
                        </Dropdown>

                        <Dropdown title="Certificates" isOpen={open === 'certs'} onToggle={() => toggle('certs')}>
                            <DropdownItem>Student Certificate</DropdownItem>
                            <DropdownItem>Teacher Certificate</DropdownItem>
                        </Dropdown>*/}

                        {hasPermission('administration.student.make-student-inactive', 'write') && (
                            <button
                                ref={inactiveRef}
                                type="button"
                                className={`tab ${inactiveActive ? 'tab-active' : ''}`}
                                aria-haspopup="menu"
                                aria-expanded={open === 'inactive'}
                                onClick={() => toggle('inactive')}
                            >
                                Inactive
                                <ChevronDownIcon className="h-4 w-4" aria-hidden="true" />
                            </button>
                        )}

                        {hasPermission('administration.student.change-section', 'write') && (
                            <button type="button" className={btn('changeSection')} aria-current={current('changeSection')} onClick={() => setActiveView('changeSection')}>Change Section</button>
                        )}
                        {hasPermission('administration.student.promote-students', 'write') && (
                            <button type="button" className={btn('upgrade')} aria-current={current('upgrade')} onClick={() => setActiveView('upgrade')}>Upgrade</button>
                        )}
                        {hasPermission('administration.student.demote-students', 'write') && (
                            <button type="button" className={btn('demote')} aria-current={current('demote')} onClick={() => setActiveView('demote')}>De-promote</button>
                        )}
                    </nav>

                    {hasPermission('administration.student.make-student-inactive', 'write') && open === 'inactive' && (
                        <div role="menu" aria-label="Inactive" className="menu absolute top-full mt-1 w-56" style={{ left: menuLeft() }}>
                            <DropdownItem active={activeView === 'inactive'} onClick={() => { setActiveView('inactive'); setOpen(null); }}>
                                Make Student Inactive
                            </DropdownItem>
                            <DropdownItem active={activeView === 'inactiveReport'} onClick={() => { setActiveView('inactiveReport'); setOpen(null); }}>
                                Inactive Student Report
                            </DropdownItem>
                        </div>
                    )}
                </div>
            </div>
        );
    };

// ---------------------------------------------------------------------------
// Student List Component
// ---------------------------------------------------------------------------

interface ClassItem {
    id: number;
    class_name: string;
}

const StudentList: React.FC<{ onView: any; onEdit: any }> =
    ({ onView, onEdit }) => {
        const { hasPermission } = useAuth();

        const [students, setStudents] = useState<Student[]>([]);
        const [loading, setLoading] = useState(false);
        const [showInactive, setShowInactive] = useState(false);

        const [selectedClass, setSelectedClass] = useState('');
        const [selectedSection, setSelectedSection] = useState('');
        const [searchTerm, setSearchTerm] = useState('');
        const [classOptions, setClassOptions] = useState<ClassItem[]>([]);
        const [sectionOptions, setSectionOptions] = useState<string[]>([]);

        const [sortConfig, setSortConfig] = useState<{ key: string, direction: 'asc' | 'desc' } | null>(null);

        const handleSort = (key: string) => {
            let direction: 'asc' | 'desc' = 'asc';
            if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
                direction = 'desc';
            }
            setSortConfig({ key, direction });
        };

        // Pagination State
        const [currentPage, setCurrentPage] = useState(1);
        const [itemsPerPage, setItemsPerPage] = useState(15);

        // Delete State
        const [passwordModalOpen, setPasswordModalOpen] = useState(false);
        const [password, setPassword] = useState('');
        const [studentToDelete, setStudentToDelete] = useState<any>(null);

        // Load classes and students
        useEffect(() => {
            api.get('/classes')
                .then(res => setClassOptions(res.data.classes || []))
                .catch(() => console.log("Failed loading classes"));

            loadStudents();
        }, []);

        // Trigger reload when filter changes 
        useEffect(() => {
            loadStudents();
        }, [selectedClass, selectedSection, searchTerm, showInactive]);

        // Reset to page 1 when filters change
        useEffect(() => {
            setCurrentPage(1);
        }, [selectedClass, selectedSection, searchTerm, showInactive, itemsPerPage]);

        useEffect(() => {
            if (!selectedClass) {
                setSectionOptions([]);
                setSelectedSection('');
                return;
            }

            const branch = localStorage.getItem('currentBranch') || 'All';
            const academicYear = localStorage.getItem('academicYear') || '';

            api.get('/sections', {
                params: {
                    class: selectedClass,
                    branch,
                    academic_year: academicYear
                }
            })
                .then(res => setSectionOptions(res.data.sections || []))
                .catch(() => setSectionOptions([]));
        }, [selectedClass]);

        const loadStudents = () => {
            setLoading(true);
            const globalBranch = localStorage.getItem('currentBranch') || '';

            api.get('/students', {
                params: {
                    class: selectedClass || '',
                    section: selectedSection || '',
                    search: searchTerm || '',
                    include_inactive: showInactive ? "true" : "false",
                    branch: globalBranch === "All" || globalBranch === "All Branches" ? "All" : globalBranch
                }
            })
                .then(res => setStudents(res.data.students || []))
                .catch(() => setStudents([]))
                .finally(() => setLoading(false));
        };

        // Calculate pagination data
        const paginationData = useMemo(() => {
            let sortedStudents = [...students];
            if (sortConfig) {
                sortedStudents.sort((a, b) => {
                    let aVal = '';
                    let bVal = '';
                    if (sortConfig.key === 'name') {
                        aVal = (a.name || '').toLowerCase();
                        bVal = (b.name || '').toLowerCase();
                    } else if (sortConfig.key === 'class') {
                        aVal = ((a.class || '') + ' ' + (a.section || '')).toLowerCase();
                        bVal = ((b.class || '') + ' ' + (b.section || '')).toLowerCase();
                    }
                    if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
                    if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
                    return 0;
                });
            }

            const totalItems = sortedStudents.length;
            const totalPages = Math.ceil(totalItems / itemsPerPage);
            const startIndex = (currentPage - 1) * itemsPerPage;
            const endIndex = startIndex + itemsPerPage;
            const currentStudents = sortedStudents.slice(startIndex, endIndex);

            return {
                totalItems,
                totalPages,
                currentStudents
            };
        }, [students, currentPage, itemsPerPage, sortConfig]);

        // Handle page change
        const handlePageChange = (page: number) => {
            if (page >= 1 && page <= paginationData.totalPages) {
                setCurrentPage(page);
                // Scroll to top of table on page change
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }
        };

        // Handle Delete Click
        const handleDeleteClick = (s: any) => {
            setStudentToDelete(s);
            setPassword('');
            setPasswordModalOpen(true);
        };

        const handleActivate = async (s: any) => {
            if (await confirmDialog(`Are you sure you want to Activate ${s.name}?`)) {
                try {
                    await api.put(`/students/${s.student_id || s.id}`, { status: 'Active' });
                    notify("Student Activated successfully", 'success');
                    loadStudents();
                } catch (e) {
                    console.error(e);
                    notify("Failed to activate student", 'error');
                }
            }
        };

        // Confirm Delete
        const confirmDelete = async () => {
            if (!password) { notify("Please enter password", 'warning'); return; }

            try {
                const verifyRes = await api.post('/verify-current-password', { password });
                if (verifyRes.data.success) {
                    const id = studentToDelete.student_id || studentToDelete.id;
                    await api.delete(`/students/${id}`);
                    notify("Student marked as Inactive successfully", 'success');
                    setPasswordModalOpen(false);
                    loadStudents();
                } else {
                    notify("Invalid Password", 'error');
                }
            } catch (error: any) {
                console.error(error);
                if (error.response && error.response.data && error.response.data.error) {
                    notify(error.response.data.error, 'error');
                } else {
                    notify("Error deleting student", 'error');
                }
            }
        };

        // Print Report
        const handlePrint = (s: any) => {
            const printWindow = window.open('', '', 'width=900,height=800');
            if (printWindow) {
                printWindow.document.write(`
                     <html>
                         <head>
                            <title>Student Report - ${s.name}</title>
                            <style>
                                body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 40px; color: #333; }
                                h1 { text-align: center; color: #4c1d95; margin-bottom: 10px; }
                                h2 { border-bottom: 2px solid #4c1d95; padding-bottom: 5px; margin-top: 30px; color: #5b21b6; font-size: 18px; }
                                .header { text-align: center; margin-bottom: 40px; }
                                .photo-box { width: 120px; height: 120px; border: 1px solid #ddd; margin: 0 auto 10px; object-fit: cover; display: block; }
                                .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 15px; }
                                .field { margin-bottom: 8px; }
                                .label { font-weight: bold; color: #555; width: 140px; display: inline-block; }
                                .value { color: #000; }
                                table { width: 100%; border-collapse: collapse; margin-top: 10px; }
                                th, td { border: 1px solid #ddd; padding: 8px; text-align: left; font-size: 14px; }
                                th { bg-color: #f3f4f6; }
                            </style>
                         </head>
                         <body>
                             <div class="header">
                                <img src="https://www.mshifzacademy.com/assets/images/ms-logo.jpg" style="max-width: 300px; height: auto; margin-bottom: 10px;" />
                                <p>Student Profile Report</p>
                             </div>

                             <img src="${s.photo || ''}" class="photo-box" onerror="this.style.display='none';" />
                             <h2 style="text-align:center; border:none;">${s.name}</h2>
                             <p style="text-align:center;">${s.admNo} | Class: ${s.class} - ${s.section}</p>

                             <h2>Academic Details</h2>
                             <div class="grid">
                                <div>
                                    <div class="field"><span class="label">Admission No:</span> <span class="value">${s.admNo || '-'}</span></div>
                                    <div class="field"><span class="label">Roll No:</span> <span class="value">${s.rollNo || '-'}</span></div>
                                    <div class="field"><span class="label">Class:</span> <span class="value">${s.class || '-'}</span></div>
                                    <div class="field"><span class="label">Section:</span> <span class="value">${s.section || '-'}</span></div>
                                </div>
                                <div>
                                    <div class="field"><span class="label">Admission Date:</span> <span class="value">${s.admission_date || '-'}</span></div>
                                    <div class="field"><span class="label">Status:</span> <span class="value">${s.status || '-'}</span></div>
                                    <div class="field"><span class="label">Category:</span> <span class="value">${s.Category || '-'}</span></div>
                                </div>
                             </div>

                             <h2>Personal Details</h2>
                             <div class="grid">
                                <div>
                                    <div class="field"><span class="label">First Name:</span> <span class="value">${s.first_name || '-'}</span></div>
                                    <div class="field"><span class="label">Last Name:</span> <span class="value">${s.last_name || '-'}</span></div>
                                    <div class="field"><span class="label">Gender:</span> <span class="value">${s.gender || '-'}</span></div>
                                    <div class="field"><span class="label">DOB:</span> <span class="value">${s.dob || '-'}</span></div>
                                    <div class="field"><span class="label">Blood Group:</span> <span class="value">${s.BloodGroup || '-'}</span></div>
                                </div>
                                <div>
                                    <div class="field"><span class="label">Aadhar No:</span> <span class="value">${s.Adharcardno || '-'}</span></div>
                                    <div class="field"><span class="label">Religion:</span> <span class="value">${s.Religion || '-'}</span></div>
                                    <div class="field"><span class="label">Caste:</span> <span class="value">${s.Caste || '-'}</span></div>
                                    <div class="field"><span class="label">Mother Tongue:</span> <span class="value">${s.MotherTongue || '-'}</span></div>
                                </div>
                             </div>

                             <h2>Contact Info</h2>
                             <div class="field"><span class="label">Mobile:</span> <span class="value">${s.phone || '-'}</span></div>
                             <div class="field"><span class="label">Email:</span> <span class="value">${s.email || '-'}</span></div>
                             <div class="field"><span class="label">Address:</span> <span class="value">${s.address || '-'}</span></div>

                             <h2>Parent / Guardian Details</h2>
                             <div class="grid">
                                <div>
                                    <h3>Father</h3>
                                    <div class="field"><span class="label">Name:</span> <span class="value">${s.Fatherfirstname || '-'}</span></div>
                                    <div class="field"><span class="label">Phone:</span> <span class="value">${s.FatherPhone || '-'}</span></div>
                                    <div class="field"><span class="label">Occupation:</span> <span class="value">${s.FatherOccuption || '-'}</span></div>
                                </div>
                                <div>
                                    <h3>Mother</h3>
                                    <div class="field"><span class="label">Name:</span> <span class="value">${s.Motherfirstname || '-'}</span></div>
                                    <div class="field"><span class="label">Phone:</span> <span class="value">${s.SecondaryPhone || '-'}</span></div>
                                    <div class="field"><span class="label">Occupation:</span> <span class="value">${s.SecondaryOccupation || '-'}</span></div>
                                </div>
                             </div>

                             <h2>Previous School Details</h2>
                             <div class="grid">
                                <div class="field"><span class="label">School Name:</span> <span class="value">${s.SchoolName || '-'}</span></div>
                                <div class="field"><span class="label">Admission No:</span> <span class="value">${s.AdmissionNumber || '-'}</span></div>
                                <div class="field"><span class="label">TC No:</span> <span class="value">${s.TCNumber || '-'}</span></div>
                                <div class="field"><span class="label">Previous School Class:</span> <span class="value">${s.PreviousSchoolClass || '-'}</span></div>
                             </div>

                             <script>window.print();</script>
                         </body>
                     </html>
                 `);
                printWindow.document.close();
            }
        };

        // Render table
        const table = () => {
            if (loading) return <TableSkeleton rows={8} columns={6} />;
            if (!students.length) return (
                <div className="card">
                    <EmptyState title="No students found" description="Try a different class, section or search term." />
                </div>
            );

            const sortMark = (key: string) => (sortConfig?.key === key ? (sortConfig.direction === 'asc' ? '↑' : '↓') : '↕');
            const ariaSort = (key: string) =>
                sortConfig?.key === key ? (sortConfig.direction === 'asc' ? 'ascending' as const : 'descending' as const) : undefined;

            return (
                <div className="space-y-3">
                    {/* Column headers are hidden in the phone card layout, so sorting gets its own row there */}
                    <div className="flex items-center gap-2 sm:hidden">
                        <span className="text-xs font-medium text-neutral-500">Sort by</span>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleSort('name')}>
                            Name <span aria-hidden="true">{sortMark('name')}</span>
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleSort('class')}>
                            Class <span aria-hidden="true">{sortMark('class')}</span>
                        </button>
                    </div>

                    <div className="table-wrap">
                        <table className="data-table table-stack">
                            <thead>
                                <tr>
                                    <th className="cursor-pointer select-none hover:text-neutral-900" aria-sort={ariaSort('name')} onClick={() => handleSort('name')}>
                                        Student Name <span className="ml-1 opacity-75" aria-hidden="true">{sortConfig?.key === 'name' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : '↕'}</span>
                                    </th>
                                    <th>Adm No.</th>
                                    <th>Roll No.</th>
                                    <th className="cursor-pointer select-none hover:text-neutral-900" aria-sort={ariaSort('class')} onClick={() => handleSort('class')}>
                                        Class <span className="ml-1 opacity-75" aria-hidden="true">{sortConfig?.key === 'class' ? (sortConfig.direction === 'asc' ? '↑' : '↓') : '↕'}</span>
                                    </th>
                                    <th>Branch</th>
                                    <th>Father/ Guardian Name</th>
                                    <th>Father Mobile</th>
                                    <th className="actions">Tools</th>
                                </tr>
                            </thead>

                            <tbody>
                                {paginationData.currentStudents.map(s => (
                                    <tr key={s.admNo}>
                                        <td data-label="Student Name" data-primary>
                                            <div className="flex min-w-0 items-center gap-2">
                                                {s.photo ? (
                                                    <img src={s.photo} alt="" className="w-8 h-8 shrink-0 rounded-full object-cover border border-neutral-200" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                                                ) : (
                                                    <div className="w-8 h-8 shrink-0 rounded-full bg-neutral-100 flex items-center justify-center border border-neutral-200" aria-hidden="true">
                                                        <UserIcon className="w-5 h-5 text-neutral-400" />
                                                    </div>
                                                )}
                                                <span className="font-medium text-primary-700">{s.name}</span>
                                            </div>
                                        </td>
                                        <td data-label="Adm No.">{s.admNo}</td>
                                        <td data-label="Roll No.">{s.rollNo}</td>
                                        <td data-label="Class">{s.class} {s.section}</td>
                                        <td data-label="Branch">{s.branch}</td>
                                        <td data-label="Father/ Guardian Name">{s.father}</td>
                                        <td data-label="Father Mobile">{s.fatherMobile}</td>

                                        <td className="actions">
                                            <div className="flex flex-wrap items-center justify-end gap-1">
                                                <button type="button" onClick={() => onView(s)} className="btn btn-secondary btn-sm" title="Details">
                                                    <Info className="h-3.5 w-3.5" aria-hidden="true" /> Details
                                                </button>
                                                {hasPermission('administration.student.update-student-details', 'write') && (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            if (s.is_locked) {
                                                                notify("This student record is locked for this academic year and cannot be edited.", 'warning');
                                                            } else {
                                                                onEdit(s);
                                                            }
                                                        }}
                                                        aria-disabled={s.is_locked ? true : undefined}
                                                        className="btn btn-secondary btn-sm"
                                                        title={s.is_locked ? "Record locked (Promoted)" : "Edit"}
                                                    >
                                                        {s.is_locked
                                                            ? <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                                                            : <Pencil className="h-3.5 w-3.5" aria-hidden="true" />} Edit
                                                    </button>
                                                )}
                                                <button type="button" onClick={() => handlePrint(s)} className="btn btn-secondary btn-sm" title="Print">
                                                    <Printer className="h-3.5 w-3.5" aria-hidden="true" /> Print
                                                </button>
                                                {hasPermission('administration.student.make-student-inactive', 'write') && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                if (s.is_locked) {
                                                                    notify("This student record is locked for this academic year and cannot be deactivated.", 'warning');
                                                                } else {
                                                                    handleDeleteClick(s);
                                                                }
                                                            }}
                                                            aria-disabled={s.is_locked ? true : undefined}
                                                            className={`btn btn-sm ${s.is_locked ? 'btn-secondary' : 'btn-danger-outline'}`}
                                                            title={s.is_locked ? "Record locked (Promoted)" : "Deactivate"}
                                                        >
                                                            {s.is_locked
                                                                ? <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                                                                : <Ban className="h-3.5 w-3.5" aria-hidden="true" />} Inactivate
                                                        </button>
                                                        {s.status === 'Inactive' && (
                                                            <button type="button" onClick={() => handleActivate(s)} className="btn btn-success btn-sm" title="Activate">
                                                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Activate
                                                            </button>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {/* Pagination Component */}
                    <Pagination
                        currentPage={currentPage}
                        totalPages={paginationData.totalPages}
                        onPageChange={handlePageChange}
                        totalItems={paginationData.totalItems}
                        itemsPerPage={itemsPerPage}
                    />
                </div>
            );
        };

        return (
            <div className="space-y-4">

                {/* Filters */}
                <div className="card card-body">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
                        {/* Class dropdown */}
                        <div>
                            <label htmlFor="student-list-class" className="label">Class</label>
                            <select
                                id="student-list-class"
                                value={selectedClass}
                                onChange={(e) => setSelectedClass(e.target.value)}
                                className="select"
                            >
                                <option value="">-- All Classes --</option>
                                {Array.isArray(classOptions) && classOptions.map(c => (
                                    <option key={c.id} value={c.class_name}>
                                        {c.class_name}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Section dropdown */}
                        <div>
                            <label htmlFor="student-list-section" className="label">Section</label>
                            <select
                                id="student-list-section"
                                value={selectedSection}
                                onChange={(e) => setSelectedSection(e.target.value)}
                                className="select"
                            >
                                <option value="">-- All Sections --</option>
                                {sectionOptions.map(section => (
                                    <option key={section} value={section}>{section}</option>
                                ))}
                            </select>
                        </div>

                        <div className="sm:col-span-2">
                            <label htmlFor="student-list-search" className="label">Search</label>
                            <div className="relative">
                                <input
                                    id="student-list-search"
                                    className="input pl-10"
                                    placeholder="Search by Name, Adm No..."
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                />
                                <SearchIcon className="h-5 w-5 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" aria-hidden="true" />
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={loadStudents}
                            className="btn btn-primary w-full"
                        >
                            Search
                        </button>

                        <div className="flex min-h-[2.5rem] items-center">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={showInactive}
                                    onChange={e => setShowInactive(e.target.checked)}
                                />
                                <span className="text-sm text-neutral-700">Show Inactive</span>
                            </label>
                        </div>
                    </div>
                </div>

                {/* Items per page selector */}
                {students.length > 0 && (
                    <div className="flex items-center justify-end gap-2">
                        <label htmlFor="student-list-page-size" className="text-sm text-neutral-600">Show:</label>
                        <select
                            id="student-list-page-size"
                            value={itemsPerPage}
                            onChange={(e) => setItemsPerPage(Number(e.target.value))}
                            className="select input-sm w-auto"
                        >
                            <option value={10}>10</option>
                            <option value={15}>15</option>
                            <option value={25}>25</option>
                            <option value={50}>50</option>
                            <option value={100}>100</option>
                        </select>
                        <span className="text-sm text-neutral-600">per page</span>
                    </div>
                )}

                {table()}

                {/* Password Modal */}
                <Modal
                    open={passwordModalOpen}
                    onClose={() => setPasswordModalOpen(false)}
                    title="Confirm Deactivation"
                    footer={
                        <>
                            <button
                                type="button"
                                onClick={() => setPasswordModalOpen(false)}
                                className="btn btn-secondary"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={confirmDelete}
                                className="btn btn-danger"
                            >
                                Deactivate
                            </button>
                        </>
                    }
                >
                    <p className="mb-4 text-sm text-neutral-600">Enter your password to mark <b>{studentToDelete?.name}</b> as Inactive.</p>
                    <label htmlFor="student-deactivate-password" className="label">Password</label>
                    <input
                        id="student-deactivate-password"
                        type="password"
                        className="input"
                        placeholder="Password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                    />
                </Modal>

            </div>
        );
    };

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------
const StudentAdministration: React.FC<StudentAdministrationProps> = () => {
    const { hasPermission } = useAuth();

    const defaultView = useMemo<StudentAdminView>(() => {
        if (hasPermission('administration.student.student-administration', 'read')) return 'students';
        if (hasPermission('administration.student.search-student', 'read')) return 'search';
        if (hasPermission('administration.student.create-student', 'write')) return 'addStudent';
        if (hasPermission('administration.student.update-student-details', 'write')) return 'updateDetails';
        if (hasPermission('setup.school-setup.class-summary', 'read')) return 'summary';
        if (hasPermission('administration.student.change-section', 'write')) return 'changeSection';
        if (hasPermission('administration.student.promote-students', 'write')) return 'upgrade';
        if (hasPermission('administration.student.demote-students', 'write')) return 'demote';
        if (hasPermission('administration.student.make-student-inactive', 'write')) return 'inactive';
        return 'students';
    }, [hasPermission]);

    const [activeView, setActiveView] = useState<StudentAdminView>('students');

    useEffect(() => {
        setActiveView(defaultView);
    }, [defaultView]);

    const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);

    const render = () => {
        switch (activeView) {

            case 'students':
                return <StudentList
                    onView={(s: Student) => { setSelectedStudent(s); setActiveView('viewStudent'); }}
                    onEdit={(s: Student) => { setSelectedStudent(s); setActiveView('editStudent'); }}
                />;

            case 'addStudent':
                return <CreateStudent mode="create" onSave={() => setActiveView('students')} onCancel={() => setActiveView('students')} />;

            case 'viewStudent':
                return <CreateStudent mode="view" studentData={selectedStudent!} onCancel={() => setActiveView('students')} onEdit={() => setActiveView('editStudent')} />;

            case 'editStudent':
                return <CreateStudent mode="edit" studentData={selectedStudent!} onSave={() => setActiveView('students')} onCancel={() => setActiveView('students')} />;

            case 'import':
                return <ImportStudentData onImportSuccess={() => setActiveView('students')} />;

            case 'upgrade':
                return <PromoteStudents onBack={() => setActiveView('students')} />;

            case 'demote':
                return <DemoteStudents onBack={() => setActiveView('students')} />;

            case 'summary':
                return <ClassSummary onBack={() => setActiveView('students')} />;

            case 'search':
                return <SearchStudent />;

            case 'inactive':
                return <MakeStudentInactive />;

            case 'inactiveReport':
                return <ComingSoon pageTitle="Inactive Student Report" />;

            case 'updateDetails':
                return <UpdateStudentDetails onBack={() => setActiveView('students')} />;

            case 'changeSection':
                return <ChangeSection onBack={() => setActiveView('students')} />;

            default:
                return <ComingSoon pageTitle="Coming Soon" />;
        }
    };

    return (
        <div className="page print:max-w-none print:p-0">
            <StudentAdminHeader activeView={activeView} setActiveView={setActiveView} />
            {render()}
        </div>
    );
};

export default StudentAdministration;