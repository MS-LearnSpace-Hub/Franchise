import React, { useState, useEffect } from 'react';
import {
    SearchIcon,
    UserIcon,
    DocumentReportIcon,
    DownloadIcon,
    CheckCircleIcon,
    RefreshIcon
} from './icons';
import api from '../api';
import { auth } from '../api';
import { Student } from '../types';
import axios from 'axios';
import { EmptyState, LoadingState, notify } from '../ui';

interface DocumentType {
    id: number;
    code: string;
    name: string;
}

interface StudentDocument {
    id: number;
    document_type_id: number;
    document_type_code: string;
    document_type_name: string;
    document_no: string;
    issued_by: string;
    issue_date: string;
    notes: string;
    file_name: string;
    uploaded_at: string;
    is_verified: boolean;
    upload_by_name: string;
}

interface ClassItem {
    id: number;
    class_name: string;
}

const StudentDocumentManagement: React.FC = () => {
    // 1. FILTER + SEARCH STATE
    const [selectedClass, setSelectedClass] = useState('');
    const [selectedSection, setSelectedSection] = useState('');
    const [admissionNo, setAdmissionNo] = useState('');
    const [studentName, setStudentName] = useState('');
    const [classOptions, setClassOptions] = useState<ClassItem[]>([]);
    const [sectionOptions, setSectionOptions] = useState<string[]>([]);

    // 2. STUDENT LIST STATE
    const [students, setStudents] = useState<Student[]>([]);
    const [loadingStudents, setLoadingStudents] = useState(false);
    const [hasSearched, setHasSearched] = useState(false);

    // 3. SELECTED STUDENT & DOCUMENTS STATE
    const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
    const [studentDocuments, setStudentDocuments] = useState<StudentDocument[]>([]);
    const [loadingDocs, setLoadingDocs] = useState(false);

    // 4. UPLOAD DOCUMENT STATE
    const [documentTypes, setDocumentTypes] = useState<DocumentType[]>([]);
    const [uploadDocTypeId, setUploadDocTypeId] = useState('');
    const [uploadDocNo, setUploadDocNo] = useState('');
    const [uploadIssuedBy, setUploadIssuedBy] = useState('');
    const [uploadIssueDate, setUploadIssueDate] = useState('');
    const [uploadNotes, setUploadNotes] = useState('');
    const [uploadFile, setUploadFile] = useState<File | null>(null);
    const [uploading, setUploading] = useState(false);
    const [uploadError, setUploadError] = useState('');
    const [uploadSuccess, setUploadSuccess] = useState('');

    const API_URL = import.meta.env.VITE_API_URL || '/api';

    useEffect(() => {
        api.get('/classes')
            .then(res => setClassOptions(res.data.classes || []))
            .catch(() => console.error("Failed loading classes"));

        loadDocumentTypes();
    }, []);

    useEffect(() => {
        if (!selectedClass) {
            setSectionOptions([]);
            setSelectedSection('');
            return;
        }
        const branch = localStorage.getItem('currentBranch') || 'All';
        const academicYear = localStorage.getItem('academicYear') || '';
        api.get('/sections', { params: { class: selectedClass, branch, academic_year: academicYear } })
            .then(res => setSectionOptions(res.data.sections || []))
            .catch(() => setSectionOptions([]));
    }, [selectedClass]);

    const loadDocumentTypes = async () => {
        try {
            const token = auth.getToken();
            const response = await axios.get(`${API_URL}/documents/types`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            setDocumentTypes(response.data.filter((t: any) => t.is_active));
        } catch (error) {
            console.error("Failed to load document types:", error);
        }
    };

    const handleSearch = () => {
        setLoadingStudents(true);
        setSelectedStudent(null);
        setStudentDocuments([]);
        setHasSearched(true);

        const globalBranch = localStorage.getItem('currentBranch') || '';
        const searchQuery = admissionNo || studentName || '';

        api.get('/students', {
            params: {
                class: selectedClass || '',
                section: selectedSection || '',
                search: searchQuery,
                include_inactive: "false",
                branch: globalBranch === "All" || globalBranch === "All Branches" ? "All" : globalBranch
            }
        })
            .then(res => setStudents(res.data.students || []))
            .catch(() => setStudents([]))
            .finally(() => setLoadingStudents(false));
    };

    const handleReset = () => {
        setSelectedClass('');
        setSelectedSection('');
        setAdmissionNo('');
        setStudentName('');
        setStudents([]);
        setSelectedStudent(null);
        setStudentDocuments([]);
        setHasSearched(false);
    };

    const handleSelectStudent = (student: Student) => {
        setSelectedStudent(student);
        setStudents([]); // hide list once selected
        loadStudentDocuments(student.student_id || 0);
        resetUploadForm();
    };

    const loadStudentDocuments = async (studentId: any) => {
        setLoadingDocs(true);
        try {
            const token = auth.getToken();
            const res = await axios.get(`${API_URL}/documents/student/${studentId}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            setStudentDocuments(res.data || []);
        } catch (error) {
            setStudentDocuments([]);
        } finally {
            setLoadingDocs(false);
        }
    };

    const resetUploadForm = () => {
        setUploadDocTypeId('');
        setUploadDocNo('');
        setUploadIssuedBy('');
        setUploadIssueDate('');
        setUploadNotes('');
        setUploadFile(null);
        setUploadError('');
        setUploadSuccess('');
        const fileInput = document.getElementById('file-upload') as HTMLInputElement;
        if (fileInput) fileInput.value = '';
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            setUploadFile(e.target.files[0]);
        }
    };

    const handleUploadSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedStudent) return;
        if (!uploadDocTypeId) { setUploadError('Please select a document type.'); return; }
        if (!uploadFile) { setUploadError('Please choose a file to upload.'); return; }

        setUploading(true);
        setUploadError('');
        setUploadSuccess('');

        const formData = new FormData();
        const sId = selectedStudent.student_id || 0;
        formData.append('student_id', sId.toString());
        formData.append('document_type_id', uploadDocTypeId);
        formData.append('file', uploadFile);
        if (uploadDocNo) formData.append('document_no', uploadDocNo);
        if (uploadIssuedBy) formData.append('issued_by', uploadIssuedBy);
        if (uploadIssueDate) formData.append('issue_date', uploadIssueDate);
        if (uploadNotes) formData.append('notes', uploadNotes);

        try {
            const token = auth.getToken();
            await axios.post(`${API_URL}/documents/upload`, formData, {
                headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'multipart/form-data' }
            });
            setUploadSuccess('Document uploaded successfully.');
            resetUploadForm();
            loadStudentDocuments(sId);
            setTimeout(() => setUploadSuccess(''), 4000);
        } catch (err: any) {
            setUploadError(err.response?.data?.message || 'Failed to upload document.');
        } finally {
            setUploading(false);
        }
    };

    const handleDownloadDocument = async (docId: number, fileName: string) => {
        try {
            const token = auth.getToken();
            const response = await axios.get(`${API_URL}/documents/download/${docId}`, {
                headers: { Authorization: `Bearer ${token}` },
                responseType: 'blob'
            });
            const url = window.URL.createObjectURL(new Blob([response.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', fileName);
            document.body.appendChild(link);
            link.click();
            link.parentNode?.removeChild(link);
        } catch {
            notify('Failed to download document. It might have been removed.', 'error');
        }
    };


    const formatDate = (dateStr: string) => {
        if (!dateStr) return '-';
        const d = new Date(dateStr);
        return d.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: '2-digit' });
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
                        <h2 className="page-title">Student Document Management</h2>
                        <p className="page-subtitle">Search student, upload and manage documents</p>
                    </div>
                </div>
            </div>

            {/* ═══════════════════════════════════════
                SECTION 1: FILTER + SEARCH PANEL
            ═══════════════════════════════════════ */}
            <div className="card card-body">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">

                    <div>
                        <label htmlFor="sdm-class" className="label">Class</label>
                        <select
                            id="sdm-class"
                            value={selectedClass}
                            onChange={(e) => setSelectedClass(e.target.value)}
                            className="select"
                        >
                            <option value="">▼ Select Class</option>
                            {classOptions.map(c => (
                                <option key={c.id} value={c.class_name}>{c.class_name}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label htmlFor="sdm-section" className="label">Section</label>
                        <select
                            id="sdm-section"
                            value={selectedSection}
                            onChange={(e) => setSelectedSection(e.target.value)}
                            disabled={!selectedClass}
                            className="select disabled:bg-neutral-100 disabled:text-neutral-400"
                        >
                            <option value="">▼ Select Section</option>
                            {sectionOptions.map(s => (
                                <option key={s} value={s}>{s}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label htmlFor="sdm-admission-no" className="label">Admission No /Enrollment No</label>
                        <input
                            id="sdm-admission-no"
                            type="text"
                            value={admissionNo}
                            onChange={(e) => setAdmissionNo(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                            placeholder="e.g. 2026-003"
                            className="input"
                        />
                    </div>

                    <div>
                        <label htmlFor="sdm-name" className="label">Name</label>
                        <input
                            id="sdm-name"
                            type="text"
                            value={studentName}
                            onChange={(e) => setStudentName(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                            placeholder="Student name..."
                            className="input"
                        />
                    </div>
                </div>

                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                    <button
                        onClick={handleSearch}
                        className="btn btn-primary w-full sm:w-auto"
                    >
                        <SearchIcon className="h-4 w-4" />
                        Search
                    </button>
                    <button
                        onClick={handleReset}
                        className="btn btn-secondary w-full sm:w-auto"
                    >
                        Reset
                    </button>
                </div>
            </div>

            {/* ═══════════════════════════════════════
                SECTION 2: STUDENT LIST TABLE
            ═══════════════════════════════════════ */}
            {loadingStudents && (
                <div className="card">
                    <LoadingState label="Searching students..." />
                </div>
            )}

            {!loadingStudents && hasSearched && students.length === 0 && !selectedStudent && (
                <div className="card">
                    <EmptyState
                        icon={<UserIcon className="h-6 w-6" />}
                        title="No students found"
                        description="Try adjusting your filters or search term."
                    />
                </div>
            )}

            {!loadingStudents && students.length > 0 && !selectedStudent && (
                <div className="card overflow-hidden">
                    <div className="card-header !flex-row items-center justify-between">
                        <h3 className="section-title">Search Results</h3>
                        <span className="badge badge-primary">{students.length} found</span>
                    </div>
                    <div className="p-3 sm:p-0">
                        <div className="table-wrap sm:rounded-none sm:border-0">
                            <table className="data-table table-stack">
                                <thead>
                                    <tr>
                                        <th>Admission No</th>
                                        <th>Student Name</th>
                                        <th>Class</th>
                                        <th>Section</th>
                                        <th className="text-center">Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {students.map(s => (
                                        <tr key={s.admNo}>
                                            <td data-label="Admission No" className="font-mono text-neutral-600">{s.admNo}</td>
                                            <td data-label="Student Name">
                                                <div className="flex min-w-0 items-center gap-2">
                                                    <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-neutral-200 bg-neutral-100">
                                                        {s.photo
                                                            ? <img className="h-8 w-8 object-cover" src={s.photo} alt="" />
                                                            : <UserIcon className="h-4 w-4 text-neutral-400" />
                                                        }
                                                    </div>
                                                    <span className="min-w-0 font-medium text-neutral-900">{s.name}</span>
                                                </div>
                                            </td>
                                            <td data-label="Class" className="text-neutral-600">{s.class}</td>
                                            <td data-label="Section" className="text-neutral-600">{s.section}</td>
                                            <td className="actions sm:!text-center">
                                                <button
                                                    onClick={() => handleSelectStudent(s)}
                                                    className="btn btn-primary btn-sm w-full sm:w-auto"
                                                >
                                                    Select
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* ═══════════════════════════════════════
                SECTIONS 3, 4, 5 — Only after student selected
            ═══════════════════════════════════════ */}
            {selectedStudent && (
                <>
                    {/* SECTION 3: SELECTED STUDENT CARD */}
                    <div className="card overflow-hidden border-primary-200">
                        <div className="card-header !flex-row items-center justify-between bg-primary-50">
                            <h3 className="section-title flex items-center gap-2">
                                <UserIcon className="h-4 w-4 text-primary-700" />
                                Student Details
                            </h3>
                            <button
                                onClick={() => { setSelectedStudent(null); setStudentDocuments([]); }}
                                className="btn btn-secondary btn-sm"
                            >
                                ✕ Change Student
                            </button>
                        </div>
                        <div className="card-body">
                            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                                <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-primary-200 bg-neutral-100">
                                    {selectedStudent.photo
                                        ? <img className="h-14 w-14 object-cover" src={selectedStudent.photo} alt={selectedStudent.name} />
                                        : <UserIcon className="h-7 w-7 text-neutral-400" />
                                    }
                                </div>
                                <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-5">
                                    <div className="col-span-2 min-w-0 md:col-span-1">
                                        <p className="text-xs text-neutral-500">Name</p>
                                        <p className="break-words text-sm font-semibold text-neutral-900">{selectedStudent.name}</p>
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs text-neutral-500">Admission No</p>
                                        <p className="break-words font-mono text-sm font-semibold text-primary-700">{selectedStudent.admNo}</p>
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs text-neutral-500">Class</p>
                                        <p className="break-words text-sm font-semibold text-neutral-900">{selectedStudent.class}-{selectedStudent.section}</p>
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs text-neutral-500">Father</p>
                                        <p className="break-words text-sm font-semibold text-neutral-900">{selectedStudent.father || '-'}</p>
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs text-neutral-500">Mobile</p>
                                        <p className="break-words text-sm font-semibold text-neutral-900">{selectedStudent.fatherMobile || '-'}</p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* SECTIONS 4 + 5: Side by Side */}
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">

                        {/* SECTION 4: ADD DOCUMENT FORM */}
                        <div className="lg:col-span-2">
                            <div className="card">
                                <div className="card-header">
                                    <h3 className="section-title">📎 Add Document</h3>
                                </div>
                                <form onSubmit={handleUploadSubmit} className="card-body space-y-4">

                                    {uploadError && (
                                        <div role="alert" className="alert alert-danger">
                                            {uploadError}
                                        </div>
                                    )}
                                    {uploadSuccess && (
                                        <div role="status" className="alert alert-success">
                                            <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0" />
                                            {uploadSuccess}
                                        </div>
                                    )}

                                    <div>
                                        <label htmlFor="sdm-doc-type" className="label label-required">
                                            Document Type
                                        </label>
                                        <select
                                            id="sdm-doc-type"
                                            required
                                            value={uploadDocTypeId}
                                            onChange={(e) => setUploadDocTypeId(e.target.value)}
                                            className="select"
                                        >
                                            <option value="">▼ Select from Master</option>
                                            {documentTypes.map(t => (
                                                <option key={t.id} value={t.id}>{t.name}</option>
                                            ))}
                                        </select>
                                    </div>

                                    <div>
                                        <label htmlFor="sdm-doc-no" className="label">Document No.</label>
                                        <input
                                            id="sdm-doc-no"
                                            type="text"
                                            value={uploadDocNo}
                                            onChange={(e) => setUploadDocNo(e.target.value)}
                                            placeholder="e.g. 1234 5678 9012"
                                            className="input"
                                        />
                                    </div>

                                    <div>
                                        <label htmlFor="sdm-issued-by" className="label">Issued By</label>
                                        <input
                                            id="sdm-issued-by"
                                            type="text"
                                            value={uploadIssuedBy}
                                            onChange={(e) => setUploadIssuedBy(e.target.value)}
                                            placeholder="e.g. Govt of India"
                                            className="input"
                                        />
                                    </div>

                                    <div>
                                        <label htmlFor="sdm-issue-date" className="label">📅 Issue Date</label>
                                        <input
                                            id="sdm-issue-date"
                                            type="date"
                                            value={uploadIssueDate}
                                            onChange={(e) => setUploadIssueDate(e.target.value)}
                                            className="input"
                                        />
                                    </div>

                                    <div>
                                        <label htmlFor="sdm-notes" className="label">Notes</label>
                                        <input
                                            id="sdm-notes"
                                            type="text"
                                            value={uploadNotes}
                                            onChange={(e) => setUploadNotes(e.target.value)}
                                            placeholder="Optional notes"
                                            className="input"
                                        />
                                    </div>

                                    <div>
                                        <span className="label label-required">
                                            Upload File
                                        </span>
                                        <div>
                                            <label htmlFor="file-upload" className="flex w-full cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed border-neutral-300 bg-neutral-50 px-4 py-5 text-center transition-colors focus-within:border-primary-500 hover:border-primary-400 hover:bg-primary-50">
                                                <UploadIcon className="mb-2 h-8 w-8 text-neutral-400" aria-hidden="true" />
                                                <span className="max-w-full break-all text-sm text-neutral-600">
                                                    {uploadFile
                                                        ? <span className="font-medium text-primary-700">{uploadFile.name}</span>
                                                        : <><span className="font-medium text-primary-700">Choose File</span> or drag here</>
                                                    }
                                                </span>
                                                <span className="mt-1 text-xs text-neutral-500">PDF, PNG, JPG up to 10MB</span>
                                                <input
                                                    id="file-upload"
                                                    name="file-upload"
                                                    type="file"
                                                    className="sr-only"
                                                    onChange={handleFileChange}
                                                    accept=".pdf,.jpg,.jpeg,.png"
                                                />
                                            </label>
                                        </div>
                                    </div>

                                    <button
                                        type="submit"
                                        disabled={uploading || !uploadDocTypeId || !uploadFile}
                                        className="btn btn-primary btn-block"
                                    >
                                        {uploading ? (
                                            <><RefreshIcon className="h-4 w-4 animate-spin" /> Uploading...</>
                                        ) : (
                                            'Save Document'
                                        )}
                                    </button>
                                </form>
                            </div>
                        </div>

                        {/* SECTION 5: EXISTING DOCUMENTS TABLE */}
                        <div className="min-w-0 lg:col-span-3">
                            <div className="card h-full overflow-hidden">
                                <div className="card-header !flex-row items-center justify-between">
                                    <h3 className="section-title flex items-center gap-2">
                                        <DocumentReportIcon className="h-4 w-4 text-neutral-500" />
                                        Existing Documents
                                    </h3>
                                    <span className="badge badge-primary">
                                        {studentDocuments.length} total
                                    </span>
                                </div>

                                {loadingDocs ? (
                                    <LoadingState label="Loading documents..." />
                                ) : studentDocuments.length === 0 ? (
                                    <EmptyState
                                        icon={<DocumentReportIcon className="h-6 w-6" />}
                                        title="No documents found"
                                        description="Upload the first document using the form on the left."
                                    />
                                ) : (
                                    <div className="p-3 sm:p-0">
                                        <div className="table-wrap sm:rounded-none sm:border-0">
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
                                                    {studentDocuments.map(doc => (
                                                        <tr key={doc.id}>
                                                            <td data-label="Type" className="sm:whitespace-nowrap">
                                                                <span className="badge badge-primary rounded">
                                                                    {doc.document_type_code}
                                                                </span>
                                                            </td>
                                                            <td data-label="Doc No" className="font-mono text-neutral-600">
                                                                {doc.document_no || <span className="text-neutral-300">—</span>}
                                                            </td>
                                                            <td data-label="Issued By" className="text-neutral-600 sm:max-w-[110px] sm:truncate" title={doc.issued_by}>
                                                                {doc.issued_by || <span className="text-neutral-300">—</span>}
                                                            </td>
                                                            <td data-label="Issue Date" className="text-neutral-600">
                                                                {doc.issue_date ? formatDate(doc.issue_date) : <span className="text-neutral-300">—</span>}
                                                            </td>
                                                            <td data-label="Uploaded At" className="text-neutral-600">
                                                                <div>
                                                                    <div>{formatDate(doc.uploaded_at)}</div>
                                                                    <div className="text-xs text-neutral-500">by {doc.upload_by_name}</div>
                                                                </div>
                                                            </td>
                                                            <td className="actions sm:!text-center">
                                                                <button
                                                                    onClick={() => handleDownloadDocument(doc.id, doc.file_name)}
                                                                    className="btn-icon text-primary-600"
                                                                    title="View / Download"
                                                                    aria-label={`View or download ${doc.document_type_name || doc.file_name}`}
                                                                >
                                                                    <DownloadIcon className="h-4 w-4" />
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
                        </div>

                    </div>
                </>
            )}

        </div>
    );
};

// Upload Icon
function UploadIcon(props: React.SVGProps<SVGSVGElement>) {
    return (
        <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" {...props}>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
        </svg>
    );
}

export default StudentDocumentManagement;
