import React, { useState, useEffect, useRef } from 'react';
import DocumentAdministration from './DocumentAdministration';
import StudentDocumentManagement from './StudentDocumentManagement';
import { DocumentReportIcon, SetupIcon, SearchIcon, DownloadIcon, TrashIcon, UserIcon } from './icons';
import api from '../api';
import { auth } from '../api';
import axios from 'axios';
import { EmptyState, LoadingState, confirmDialog, notify } from '../ui';

type DocTab = 'dashboard' | 'add-category' | 'upload-documents' | 'student-doc-view';

// ─────────────────────────────────────────────
// STUDENT DOC VIEW — Report: all students with docs
// ─────────────────────────────────────────────

interface ClassItem { id: number; class_name: string; }
interface StudentRow {
    student_id: number;
    admNo: string;
    name: string;
    class: string;
    section: string;
    father?: string;
    photo?: string;
}
interface StudentDocument {
    id: number;
    document_type_code: string;
    document_type_name: string;
    document_no: string;
    issued_by: string;
    issue_date: string;
    file_name: string;
    uploaded_at: string;
    upload_by_name: string;
}

const StudentDocumentView: React.FC = () => {
    const [classOptions, setClassOptions] = useState<ClassItem[]>([]);
    const [sectionOptions, setSectionOptions] = useState<string[]>([]);
    const [selectedClass, setSelectedClass] = useState('');
    const [selectedSection, setSelectedSection] = useState('');
    const [searchTerm, setSearchTerm] = useState('');
    const [students, setStudents] = useState<StudentRow[]>([]);
    const [loading, setLoading] = useState(false);
    const [hasSearched, setHasSearched] = useState(false);

    const [expandedStudent, setExpandedStudent] = useState<number | null>(null);
    const [docMap, setDocMap] = useState<Record<number, StudentDocument[]>>({});
    const [loadingDocs, setLoadingDocs] = useState<number | null>(null);

    const API_URL = import.meta.env.VITE_API_URL || '/api';

    useEffect(() => {
        api.get('/classes').then(res => setClassOptions(res.data.classes || []));
    }, []);

    useEffect(() => {
        if (!selectedClass) { setSectionOptions([]); setSelectedSection(''); return; }
        const branch = localStorage.getItem('currentBranch') || 'All';
        const academicYear = localStorage.getItem('academicYear') || '';
        api.get('/sections', { params: { class: selectedClass, branch, academic_year: academicYear } })
            .then(res => setSectionOptions(res.data.sections || []));
    }, [selectedClass]);

    const handleSearch = () => {
        setLoading(true);
        setHasSearched(true);
        setExpandedStudent(null);
        const branch = localStorage.getItem('currentBranch') || '';
        api.get('/students', {
            params: {
                class: selectedClass || '',
                section: selectedSection || '',
                search: searchTerm,
                include_inactive: 'false',
                branch: branch === 'All' || branch === 'All Branches' ? 'All' : branch
            }
        })
            .then(res => setStudents(res.data.students || []))
            .catch(() => setStudents([]))
            .finally(() => setLoading(false));
    };

    const toggleStudent = async (student: StudentRow) => {
        const sid = student.student_id;
        if (expandedStudent === sid) {
            setExpandedStudent(null);
            return;
        }
        setExpandedStudent(sid);
        if (!docMap[sid]) {
            setLoadingDocs(sid);
            try {
                const token = auth.getToken();
                const res = await axios.get(`${API_URL}/documents/student/${sid}`, {
                    headers: { Authorization: `Bearer ${token}` }
                });
                setDocMap(prev => ({ ...prev, [sid]: res.data || [] }));
            } catch {
                setDocMap(prev => ({ ...prev, [sid]: [] }));
            } finally {
                setLoadingDocs(null);
            }
        }
    };

    const handleDownload = async (docId: number, fileName: string) => {
        try {
            const token = auth.getToken();
            const res = await axios.get(`${API_URL}/documents/download/${docId}`, {
                headers: { Authorization: `Bearer ${token}` }, responseType: 'blob'
            });
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', fileName);
            document.body.appendChild(link);
            link.click();
            link.parentNode?.removeChild(link);
        } catch {
            notify('Download failed.', 'error');
        }
    };

    const handleDelete = async (docId: number, studentId: number) => {
        if (!(await confirmDialog('Delete this document?'))) return;
        try {
            const token = auth.getToken();
            await axios.delete(`${API_URL}/documents/${docId}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            setDocMap(prev => ({
                ...prev,
                [studentId]: (prev[studentId] || []).filter(d => d.id !== docId)
            }));
        } catch {
            notify('Delete failed.', 'error');
        }
    };

    const formatDate = (d: string) => {
        if (!d) return '—';
        return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: '2-digit' });
    };

    return (
        <div className="space-y-4">

            {/* Header */}
            <div className="page-header">
                <div className="flex min-w-0 items-center gap-3">
                    <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700 sm:flex" aria-hidden="true">
                        <DocumentReportIcon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                        <h2 className="page-title">Student Documents — View</h2>
                        <p className="page-subtitle">See documents uploaded for each student</p>
                    </div>
                </div>
            </div>

            {/* Filter */}
            <div className="card card-body">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                        <label htmlFor="sdv-class" className="label">Class</label>
                        <select id="sdv-class" value={selectedClass} onChange={e => setSelectedClass(e.target.value)}
                            className="select">
                            <option value="">▼ All Classes</option>
                            {classOptions.map(c => <option key={c.id} value={c.class_name}>{c.class_name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="sdv-section" className="label">Section</label>
                        <select id="sdv-section" value={selectedSection} onChange={e => setSelectedSection(e.target.value)}
                            disabled={!selectedClass}
                            className="select disabled:bg-neutral-100">
                            <option value="">▼ All Sections</option>
                            {sectionOptions.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="sdv-search" className="label">Search</label>
                        <input id="sdv-search" type="text" value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                            onKeyDown={e => e.key === 'Enter' && handleSearch()}
                            placeholder="Admission No or Name..."
                            className="input" />
                    </div>
                    <div className="flex items-end">
                        <button onClick={handleSearch}
                            className="btn btn-primary w-full">
                            <SearchIcon className="h-4 w-4" /> Search
                        </button>
                    </div>
                </div>
            </div>

            {/* Loading */}
            {loading && (
                <div className="card">
                    <LoadingState label="Loading students..." />
                </div>
            )}

            {/* No results */}
            {!loading && hasSearched && students.length === 0 && (
                <div className="card">
                    <EmptyState
                        icon={<UserIcon className="h-6 w-6" />}
                        title="No students found"
                        description="No students found. Try adjusting your filters."
                    />
                </div>
            )}

            {/* Student Rows with expandable document list */}
            {!loading && students.length > 0 && (
                <div className="card overflow-hidden">
                    <div className="card-header !flex-row items-center justify-between">
                        <h3 className="section-title">Students</h3>
                        <span className="badge badge-primary">{students.length} found</span>
                    </div>

                    <div className="divide-y divide-neutral-100">
                        {students.map(s => {
                            const sid = s.student_id;
                            const isExpanded = expandedStudent === sid;
                            const docs = docMap[sid] || [];
                            const isLoadingThis = loadingDocs === sid;

                            return (
                                <div key={sid}>
                                    {/* Student Row */}
                                    <button
                                        type="button"
                                        className="flex min-h-[3.25rem] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-neutral-50 sm:px-5"
                                        onClick={() => toggleStudent(s)}
                                        aria-expanded={isExpanded}
                                    >
                                        <span className="flex min-w-0 items-center gap-3">
                                            <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-neutral-200 bg-neutral-100">
                                                {s.photo
                                                    ? <img className="h-9 w-9 object-cover" src={s.photo} alt="" />
                                                    : <UserIcon className="h-4 w-4 text-neutral-400" />
                                                }
                                            </span>
                                            <span className="min-w-0">
                                                <span className="block break-words text-sm font-semibold text-neutral-900">{s.name}</span>
                                                <span className="block break-words font-mono text-xs text-neutral-500">{s.admNo} &nbsp;·&nbsp; {s.class}-{s.section}</span>
                                            </span>
                                        </span>
                                        <span className="flex shrink-0 items-center gap-3">
                                            {docMap[sid] !== undefined && (
                                                <span className={`badge ${docs.length > 0 ? 'badge-success' : 'badge-danger'}`}>
                                                    {docs.length} doc{docs.length !== 1 ? 's' : ''}
                                                </span>
                                            )}
                                            <span className="text-sm text-neutral-400" aria-hidden="true">{isExpanded ? '▲' : '▼'}</span>
                                        </span>
                                    </button>

                                    {/* Expanded: Documents for this student */}
                                    {isExpanded && (
                                        <div className="border-t border-neutral-100 bg-neutral-50 p-3 sm:px-5 sm:py-4">
                                            {isLoadingThis ? (
                                                <LoadingState label="Loading documents..." className="py-6" />
                                            ) : docs.length === 0 ? (
                                                <EmptyState
                                                    icon={<DocumentReportIcon className="h-6 w-6" />}
                                                    title="No documents"
                                                    description="No documents uploaded for this student yet."
                                                    className="py-6"
                                                />
                                            ) : (
                                                <div className="table-wrap">
                                                    <table className="data-table table-stack">
                                                        <thead>
                                                            <tr>
                                                                <th>Type</th>
                                                                <th>Doc No</th>
                                                                <th>Issued By</th>
                                                                <th>Issue Date</th>
                                                                <th>Uploaded At</th>
                                                                <th className="text-center">Action</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody>
                                                            {docs.map(doc => (
                                                                <tr key={doc.id}>
                                                                    <td data-label="Type" data-primary>
                                                                        <span className="badge badge-primary rounded">
                                                                            {doc.document_type_code}
                                                                        </span>
                                                                        <span className="ml-2 text-xs font-normal text-neutral-600">{doc.document_type_name}</span>
                                                                    </td>
                                                                    <td data-label="Doc No" className="font-mono text-xs text-neutral-600">{doc.document_no || '—'}</td>
                                                                    <td data-label="Issued By" className="text-xs text-neutral-600">{doc.issued_by || '—'}</td>
                                                                    <td data-label="Issue Date" className="text-xs text-neutral-600">{formatDate(doc.issue_date)}</td>
                                                                    <td data-label="Uploaded At" className="text-xs text-neutral-600">
                                                                        <div>
                                                                            <div>{formatDate(doc.uploaded_at)}</div>
                                                                            <div className="text-neutral-500">by {doc.upload_by_name}</div>
                                                                        </div>
                                                                    </td>
                                                                    <td className="actions sm:!text-center">
                                                                        <div className="inline-flex justify-center gap-1">
                                                                            <button onClick={() => handleDownload(doc.id, doc.file_name)}
                                                                                className="btn-icon text-primary-600" title="Download"
                                                                                aria-label={`Download ${doc.document_type_name || doc.file_name}`}>
                                                                                <DownloadIcon className="h-4 w-4" />
                                                                            </button>
                                                                            <button onClick={() => handleDelete(doc.id, sid)}
                                                                                className="btn-icon text-danger-600 hover:bg-danger-50 hover:text-danger-700" title="Delete"
                                                                                aria-label={`Delete ${doc.document_type_name || doc.file_name}`}>
                                                                                <TrashIcon className="h-4 w-4" />
                                                                            </button>
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            ))}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};

// ─────────────────────────────────────────────
// MAIN HUB
// ─────────────────────────────────────────────

const DocumentManagement: React.FC = () => {
    const [activeTab, setActiveTab] = useState<DocTab>('dashboard');
    const [masterOpen, setMasterOpen] = useState(false);
    const [studentDocOpen, setStudentDocOpen] = useState(false);

    const closeDropdowns = () => { setMasterOpen(false); setStudentDocOpen(false); };

    // Presentation only: the tab bar scrolls sideways on phones, so the two
    // dropdown menus are rendered below it and aligned with their trigger.
    const navRef = useRef<HTMLDivElement>(null);
    const [menuLeft, setMenuLeft] = useState(0);
    const placeMenu = (trigger: HTMLElement, menuWidth: number) => {
        const wrap = navRef.current;
        if (!wrap) return;
        const wrapRect = wrap.getBoundingClientRect();
        const triggerRect = trigger.getBoundingClientRect();
        setMenuLeft(Math.max(0, Math.min(triggerRect.left - wrapRect.left, wrapRect.width - menuWidth)));
    };

    const navBtn = (tab: DocTab, label: string) => (
        <button
            type="button"
            onClick={() => { setActiveTab(tab); closeDropdowns(); }}
            aria-current={activeTab === tab ? 'page' : undefined}
            className={`tab ${activeTab === tab ? 'tab-active' : ''}`}
        >
            {label}
        </button>
    );

    return (
        <div className="page space-y-4">

            {/* ─── Title + Section Tabs ─── */}
            <div className="page-header !mb-0">
                <div className="flex min-w-0 items-center gap-3">
                    <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700 sm:flex" aria-hidden="true">
                        <DocumentReportIcon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                        <h1 className="page-title">Document Management</h1>
                        <p className="page-subtitle">Manage student and institution documents</p>
                    </div>
                </div>
            </div>

            <div className="relative" ref={navRef}>
                <nav className="tabs" aria-label="Document management sections">

                    {navBtn('dashboard', 'Dashboard')}

                    {/* Master ▾ */}
                    <button
                        type="button"
                        onClick={(e) => { placeMenu(e.currentTarget, 192); setMasterOpen(v => !v); setStudentDocOpen(false); }}
                        aria-haspopup="menu"
                        aria-expanded={masterOpen}
                        aria-current={activeTab === 'add-category' ? 'page' : undefined}
                        className={`tab ${activeTab === 'add-category' ? 'tab-active' : ''}`}
                    >
                        Master ▾
                    </button>

                    {/* Upload Documents — goes to upload form */}
                    {navBtn('upload-documents', 'Upload Documents')}

                    {/* Student Documents ▾ — report view */}
                    <button
                        type="button"
                        onClick={(e) => { placeMenu(e.currentTarget, 208); setStudentDocOpen(v => !v); setMasterOpen(false); }}
                        aria-haspopup="menu"
                        aria-expanded={studentDocOpen}
                        aria-current={activeTab === 'student-doc-view' ? 'page' : undefined}
                        className={`tab ${activeTab === 'student-doc-view' ? 'tab-active' : ''}`}
                    >
                        Student Documents ▾
                    </button>

                </nav>

                {masterOpen && (
                    <div role="menu" className="menu absolute top-full mt-1" style={{ left: menuLeft }}>
                        <button
                            type="button"
                            role="menuitem"
                            onClick={() => { setActiveTab('add-category'); closeDropdowns(); }}
                            className={`menu-item min-h-[2.5rem] ${activeTab === 'add-category' ? 'menu-item-active' : ''}`}
                        >
                            Add Category
                        </button>
                    </div>
                )}
                {studentDocOpen && (
                    <div role="menu" className="menu absolute top-full mt-1 w-52" style={{ left: menuLeft }}>
                        <button
                            type="button"
                            role="menuitem"
                            onClick={() => { setActiveTab('student-doc-view'); closeDropdowns(); }}
                            className={`menu-item min-h-[2.5rem] ${activeTab === 'student-doc-view' ? 'menu-item-active' : ''}`}
                        >
                            View Uploaded Documents
                        </button>
                    </div>
                )}
            </div>

            {/* Click outside → close dropdowns */}
            {(masterOpen || studentDocOpen) && (
                <div className="fixed inset-0 z-40" onClick={closeDropdowns} />
            )}

            {/* ─── Page Content ─── */}
            {activeTab === 'dashboard' && <DocumentDashboard onNavigate={setActiveTab} />}
            {activeTab === 'add-category' && <DocumentAdministration />}
            {activeTab === 'upload-documents' && <StudentDocumentManagement />}
            {activeTab === 'student-doc-view' && <StudentDocumentView />}
        </div>
    );
};

// ─────────────────────────────────────────────
// DASHBOARD HOME
// ─────────────────────────────────────────────

type DashboardNavFn = (tab: DocTab) => void;

const DocumentDashboard: React.FC<{ onNavigate: DashboardNavFn }> = ({ onNavigate }) => (
    <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-3">
            <DashCard
                icon={<SetupIcon className="h-6 w-6 text-primary-700" />}
                iconBg="bg-primary-50"
                title="Document Categories (Master)"
                desc="Add and manage allowed document types"
                badge="Master → Add Category"
                badgeColor="badge-neutral"
                onClick={() => onNavigate('add-category')}
            />
            <DashCard
                icon={<UploadIcon className="h-6 w-6 text-primary-700" aria-hidden="true" />}
                iconBg="bg-primary-50"
                title="Upload Documents"
                desc="Search a student and upload their documents"
                badge="Upload Documents"
                badgeColor="badge-neutral"
                onClick={() => onNavigate('upload-documents')}
            />
            <DashCard
                icon={<DocumentReportIcon className="h-6 w-6 text-primary-700" />}
                iconBg="bg-primary-50"
                title="View Student Documents"
                desc="See all documents uploaded per student"
                badge="Student Documents → View"
                badgeColor="badge-neutral"
                onClick={() => onNavigate('student-doc-view')}
            />
        </div>

        <div className="card overflow-hidden">
            <div className="card-header">
                <h3 className="section-title">📊 Student Documents Count</h3>
            </div>
            <div className="px-5 py-10 text-center text-sm text-neutral-500">
                Summary data will appear here once documents are uploaded.
            </div>
        </div>
    </div>
);

const DashCard: React.FC<{
    icon: React.ReactNode; iconBg: string;
    title: string; desc: string; badge: string; badgeColor: string; onClick: () => void;
}> = ({ icon, iconBg, title, desc, badge, badgeColor, onClick }) => (
    <button
        type="button"
        onClick={onClick}
        className="module-tile items-start"
    >
        <span className={`module-tile-icon ${iconBg}`} aria-hidden="true">{icon}</span>
        <span className="min-w-0">
            <span className="block text-sm font-semibold text-neutral-900">{title}</span>
            <span className="module-tile-meta">{desc}</span>
            <span className={`badge mt-2 max-w-full whitespace-normal ${badgeColor}`}>{badge}</span>
        </span>
    </button>
);

function UploadIcon(props: React.SVGProps<SVGSVGElement>) {
    return (
        <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" {...props}>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
        </svg>
    );
}

export default DocumentManagement;
