import React, { useState, useEffect, useRef } from 'react';
import api from '../api';
import { BadgePercent } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { Badge, EmptyState, PageHeader, StatusBadge, confirmDialog, notify } from '../ui';
import { formatCurrencyINR, getApiErrorMessage, toNumericOrNull } from '../utils/feeCalculations';

interface ConcessionItem {
    fee_type_id: number;
    fee_type_name: string;
    percentage: number;
}

interface Concession {
    title: string;
    description: string;
    academic_year: string;
    is_percentage: boolean;
    items: ConcessionItem[];
}

interface Student {
    student_id: number;
    name: string;
    admNo: string;
    class: string;
    section: string;
}

interface FeeInstallment {
    sr: number;
    title: string;
    payable: number;
    paid: boolean;
    paidAmount?: number;
    dueAmount?: number;
    concession?: number;
    fee_type_id?: number;
    student_fee_id?: number;
    month?: string;
    /** Sum of this installment's concession requests that are still waiting for approval. */
    pending_concession_requested?: number;
    calculated_due_amount?: number;
}

interface ConcessionRequestRow {
    id: number;
    student_fee_id: number;
    academic_year?: string;
    installment_title: string;
    concession_title: string;
    requested_amount: number;
    approved_amount?: number | null;
    status: string;
    remarks?: string;
    rejection_reason?: string;
    requested_by_name?: string;
    requested_at?: string | null;
    approved_by_name?: string;
    approved_at?: string | null;
    cancelled_by_name?: string;
    cancelled_at?: string | null;
    cancel_reason?: string;
    is_legacy?: boolean;
    student_document_id?: number | null;
    document_type_name?: string;
    document_file_name?: string;
}

interface DocumentTypeOption {
    id: number;
    code: string;
    name: string;
    is_active: boolean;
}

interface StudentDocumentOption {
    id: number;
    document_type_id: number;
    document_type_name: string;
    file_name: string;
    uploaded_at?: string | null;
}

type ConcessionMode = 'request' | 'assign';

const PROOF_MAX_BYTES = 10 * 1024 * 1024;

const formatDate = (value?: string | null) => {
    if (!value) return '';
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN');
};

/** Amount still owed on an installment, as the server reports it. */
const getRemainingDue = (inst: FeeInstallment): number =>
    toNumericOrNull(inst.calculated_due_amount) ?? toNumericOrNull(inst.dueAmount) ?? 0;

/** Remaining due minus what is already waiting for approval. */
const getMaxRequestable = (inst: FeeInstallment): number => {
    const avail = Math.max(0, getRemainingDue(inst) - Number(inst.pending_concession_requested || 0));
    return Math.round(avail * 100) / 100;
};

const StudentConcession: React.FC = () => {
    const { hasPermission } = useAuth();
    const canRaiseRequest = hasPermission('administration.student.student-concession', 'write');
    // Applying a concession without a request is allowed only for approvers (the server enforces it too).
    const canAssignDirectly = hasPermission('fees.fee.concession-approval', 'write');

    // Dropdown Data
    const [classes, setClasses] = useState<string[]>([]);
    const [sections, setSections] = useState<string[]>([]);
    const [students, setStudents] = useState<Student[]>([]);
    const [concessions, setConcessions] = useState<Concession[]>([]);

    // Selections
    const [selectedClass, setSelectedClass] = useState('');
    const [selectedSection, setSelectedSection] = useState('');
    const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
    const [selectedConcessionTitle, setSelectedConcessionTitle] = useState('');
    const [searchTerm, setSearchTerm] = useState('');

    // Data for Display
    const [installments, setInstallments] = useState<FeeInstallment[]>([]);
    const [selectedInstallmentIds, setSelectedInstallmentIds] = useState<number[]>([]);
    const [previewData, setPreviewData] = useState<Record<number, number>>({}); // student_fee_id -> new concession amount

    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState('');

    // Approval request workflow
    const [mode, setMode] = useState<ConcessionMode>('request');
    const [requestAmounts, setRequestAmounts] = useState<Record<number, string>>({});
    const [requestSelectedIds, setRequestSelectedIds] = useState<number[]>([]);
    const [remarks, setRemarks] = useState('');
    const [studentRequests, setStudentRequests] = useState<ConcessionRequestRow[]>([]);
    const [requestsError, setRequestsError] = useState('');
    const [documentTypes, setDocumentTypes] = useState<DocumentTypeOption[]>([]);
    const [studentDocuments, setStudentDocuments] = useState<StudentDocumentOption[]>([]);
    const [selectedDocumentTypeId, setSelectedDocumentTypeId] = useState<number | ''>('');
    const [proofFile, setProofFile] = useState<File | null>(null);
    const [replaceProof, setReplaceProof] = useState(false);
    const [submittingRequest, setSubmittingRequest] = useState(false);
    const activeStudentRef = useRef<number | null>(null);
    const loadSeqRef = useRef(0);

    // Fetch Initial Data
    useEffect(() => {
        fetchClasses();
        fetchConcessions();
        fetchDocumentTypes();
    }, []);

    const fetchClasses = async () => {
        try {
            const response = await api.get('/classes');
            const classNames: string[] = response.data.classes.map((c: any) => String(c.class_name));
            setClasses([...new Set(classNames)]);
        } catch (error) {
            console.error("Error fetching classes:", error);
        }
    };

    const fetchConcessions = async () => {
        try {
            const response = await api.get('/concessions');
            const globalYear = localStorage.getItem('academicYear') || '';
            const filteredConcessions = response.data.concessions.filter((c: Concession) => c.academic_year === globalYear);
            setConcessions(filteredConcessions);
        } catch (error) {
            console.error("Error fetching concessions:", error);
        }
    };

    const fetchDocumentTypes = async () => {
        try {
            const res = await api.get('/documents/types');
            const list: DocumentTypeOption[] = Array.isArray(res.data) ? res.data : [];
            setDocumentTypes(list.filter((d) => d.is_active !== false));
        } catch (error) {
            console.error("Error fetching document types:", error);
        }
    };

    // Fetch Sections
    useEffect(() => {
        if (!selectedClass) {
            setSections([]);
            return;
        }
        const fetchSections = async () => {
            try {
                // Pass branch to get correct sections
                const params = new URLSearchParams();
                params.append('class', selectedClass);
                const globalBranch = localStorage.getItem('currentBranch') || 'All';
                const branchParam = globalBranch === "All Branches" || globalBranch === "All" ? "All" : globalBranch;
                params.append('branch', branchParam);

                const response = await api.get(`/students?${params}`);

                const data = response.data;
                const allStudents: Student[] = Array.isArray(data) ? data : (data.students || []);
                const rawSections = allStudents.map(s => s.section);

                const sec = [...new Set(rawSections.filter(Boolean))].sort();
                setSections(sec);
            } catch (error) {
                console.error("Error fetching sections:", error);
            }
        };
        fetchSections();
    }, [selectedClass]);

    // Fetch Students
    useEffect(() => {
        const fetchStudents = async () => {
            try {
                const params = new URLSearchParams();
                if (selectedClass) params.append('class', selectedClass);
                if (selectedSection) params.append('section', selectedSection);
                if (searchTerm) params.append('search', searchTerm);

                // Add Branch param
                const globalBranch = localStorage.getItem('currentBranch') || 'All';
                const branchParam = globalBranch === "All Branches" || globalBranch === "All" ? "All" : globalBranch;
                params.append('branch', branchParam);

                const response = await api.get(`/students?${params}`);
                const data = response.data;
                setStudents(Array.isArray(data) ? data : (data.students || []));
            } catch (error) {
                console.error("Error fetching students:", error);
            }
        };
        fetchStudents();
    }, [selectedClass, selectedSection, searchTerm]); // Removed selectedBranch dependency

    // The student's requests and stored documents. Loaded apart from the installments so the
    // template screen keeps working for a user who may not list requests or documents.
    const loadStudentRequests = async (studentId: number) => {
        const reqSeq = ++loadSeqRef.current;
        const [reqRes, docsRes] = await Promise.allSettled([
            api.get('/concessions/requests', { params: { student_id: studentId, status: 'All' } }),
            api.get(`/documents/student/${studentId}`),
        ]);
        if (activeStudentRef.current !== studentId || reqSeq !== loadSeqRef.current) return;
        if (reqRes.status === 'fulfilled') {
            setStudentRequests(reqRes.value.data?.requests || []);
            setRequestsError('');
        } else {
            setStudentRequests([]);
            setRequestsError(getApiErrorMessage(reqRes.reason, 'Could not load concession requests.'));
        }
        if (docsRes.status === 'fulfilled') {
            setStudentDocuments(Array.isArray(docsRes.value.data) ? docsRes.value.data : []);
        } else {
            setStudentDocuments([]);
        }
    };

    // Fetch Installments when Student Selected
    useEffect(() => {
        activeStudentRef.current = selectedStudentId;
        setInstallments([]);
        setSelectedInstallmentIds([]); // Reset selection
        setPreviewData({});
        setRequestSelectedIds([]);
        setRequestAmounts({});
        setStudentRequests([]);
        setRequestsError('');
        setStudentDocuments([]);
        setProofFile(null);
        setReplaceProof(false);
        setMessage('');
        if (!selectedStudentId) {
            return;
        }
        const studentId = selectedStudentId;
        const fetchInstallments = async () => {
            try {
                const response = await api.get(`/fees/student-details/${studentId}`);
                if (activeStudentRef.current !== studentId) return;
                setInstallments(response.data.installments || []);
            } catch (error) {
                console.error("Error fetching installments:", error);
                if (activeStudentRef.current === studentId) {
                    setMessage(`Error: ${getApiErrorMessage(error, 'Could not load the fee installments.')}`);
                }
            }
        };
        fetchInstallments();
        loadStudentRequests(studentId);
    }, [selectedStudentId]);

    // Calculate Preview when Concession Selected
    useEffect(() => {
        if (!selectedConcessionTitle || installments.length === 0) {
            setPreviewData({});
            return;
        }

        const concession = concessions.find(c => c.title === selectedConcessionTitle);
        if (!concession) return;

        const newPreview: Record<number, number> = {};

        installments.forEach(inst => {
            if (!inst.student_fee_id) return;

            const rule = concession.items.find(i => i.fee_type_id === inst.fee_type_id);
            if (rule) {
                const payable = inst.payable;
                let discount = 0;
                if (concession.is_percentage) {
                    discount = payable * (rule.percentage / 100);
                } else {
                    discount = Math.min(payable, rule.percentage);
                }
                newPreview[inst.student_fee_id] = Math.round(discount);
            }
        });
        setPreviewData(newPreview);

    }, [selectedConcessionTitle, installments]);

    // Suggest request amounts from the selected template; every amount stays editable.
    useEffect(() => {
        if (!selectedConcessionTitle || installments.length === 0) {
            setRequestAmounts({});
            return;
        }
        const concession = concessions.find(c => c.title === selectedConcessionTitle);
        const next: Record<number, string> = {};
        installments.forEach(inst => {
            if (!inst.student_fee_id) return;
            const maxReq = getMaxRequestable(inst);
            if (maxReq <= 0) return;
            const rule = concession?.items.find(i => i.fee_type_id === inst.fee_type_id);
            if (rule && concession) {
                const suggested = concession.is_percentage
                    ? inst.payable * (rule.percentage / 100)
                    : Math.min(inst.payable, rule.percentage);
                const clamped = Math.max(0, Math.min(maxReq, Math.round(suggested * 100) / 100));
                next[inst.student_fee_id] = String(clamped);
            } else {
                next[inst.student_fee_id] = '0';
            }
        });
        setRequestAmounts(next);
    }, [selectedConcessionTitle, installments, concessions]);


    const handleToggleInstallment = (id: number) => {
        setSelectedInstallmentIds(prev =>
            prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
        );
    };

    const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.checked) {
            // Select all that have a valid concession preview AND are not disabled
            const validIds = installments
                .filter(i => {
                    const hasPreview = i.student_fee_id && previewData[i.student_fee_id] !== undefined;
                    const isPaidOrPartial = (i.paidAmount || 0) > 0;
                    const hasExistingConcession = (i.concession || 0) > 0;
                    return hasPreview && !isPaidOrPartial && !hasExistingConcession;
                })
                .map(i => i.student_fee_id!);
            setSelectedInstallmentIds(validIds);
        } else {
            setSelectedInstallmentIds([]);
        }
    };

    const handleAssign = async () => {
        if (!selectedStudentId || !selectedConcessionTitle || selectedInstallmentIds.length === 0) {
            notify("Please select a student, a concession, and at least one installment.", 'warning');
            return;
        }

        if (!(await confirmDialog(`Assign concession to ${selectedInstallmentIds.length} installments? This will update the fee records.`))) return;

        setLoading(true);
        try {
            const concession = concessions.find(c => c.title === selectedConcessionTitle);

            await api.post('/fees/assign-concession', {
                student_id: selectedStudentId,
                concession_title: selectedConcessionTitle,
                academic_year: concession?.academic_year || localStorage.getItem('academicYear') || '',
                installments: selectedInstallmentIds
            });

            setMessage("Concession assigned successfully!");

            // Refresh installments
            const response = await api.get(`/fees/student-details/${selectedStudentId}`);
            setInstallments(response.data.installments || []);
            setSelectedInstallmentIds([]);
            loadStudentRequests(selectedStudentId);

        } catch (error: any) {
            console.error("Error assigning concession:", error);
            setMessage(`Error: ${getApiErrorMessage(error, error.message)}`);
        } finally {
            setLoading(false);
        }
    };

    // ---- Approval request workflow ----

    const eligibleForRequest = installments.filter(i => i.student_fee_id && getMaxRequestable(i) > 0);

    const handleToggleRequestInstallment = (id: number) => {
        setRequestSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
    };

    const handleRequestSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
        setRequestSelectedIds(e.target.checked ? eligibleForRequest.map(i => i.student_fee_id!) : []);
    };

    const handleRequestAmountChange = (sfId: number, rawValue: string, maxReq: number) => {
        if (rawValue === '') {
            setRequestAmounts(prev => ({ ...prev, [sfId]: '' }));
            return;
        }
        const num = Number(rawValue);
        if (Number.isNaN(num) || num < 0) return;
        setRequestAmounts(prev => ({ ...prev, [sfId]: num > maxReq ? String(maxReq) : rawValue }));
        if (num > 0) {
            setRequestSelectedIds(prev => (prev.includes(sfId) ? prev : [...prev, sfId]));
        }
    };

    const existingProofForType = selectedDocumentTypeId !== ''
        ? studentDocuments.find(d => d.document_type_id === Number(selectedDocumentTypeId))
        : undefined;

    const handleRaiseRequest = async () => {
        if (!canRaiseRequest) {
            notify("You do not have permission to raise concession requests.", 'warning');
            return;
        }
        if (!selectedStudentId) {
            notify("Please select a student.", 'warning');
            return;
        }
        if (!selectedConcessionTitle) {
            notify("Please select a concession template. It is used as the title of the request.", 'warning');
            return;
        }
        if (requestSelectedIds.length === 0) {
            notify("Please select at least one installment that still has an amount due.", 'warning');
            return;
        }

        const items: { student_fee_id: number; requested_amount: string }[] = [];
        for (const sfId of requestSelectedIds) {
            const inst = installments.find(i => i.student_fee_id === sfId);
            const amt = Number(requestAmounts[sfId] ?? '');
            if (!Number.isFinite(amt) || amt <= 0) {
                notify(`Please enter a concession amount greater than 0 for "${inst?.title || sfId}".`, 'warning');
                return;
            }
            const maxReq = inst ? getMaxRequestable(inst) : amt;
            if (amt > maxReq) {
                notify(`The amount ${formatCurrencyINR(amt)} for "${inst?.title}" is more than the ${formatCurrencyINR(maxReq)} still available on it.`, 'warning');
                return;
            }
            items.push({ student_fee_id: sfId, requested_amount: amt.toFixed(2) });
        }

        // The proof document is optional. A category with neither a new file nor a stored
        // document is an unfinished choice, so ask instead of guessing.
        const reuseExisting = Boolean(existingProofForType) && !replaceProof;
        if (selectedDocumentTypeId !== '' && !reuseExisting && !proofFile) {
            notify("Choose the proof file to upload, or set the proof document to \"No proof document\".", 'warning');
            return;
        }

        const totalRequested = items.reduce((sum, x) => sum + Number(x.requested_amount), 0);
        const confirmed = await confirmDialog(
            `Send a concession request of ${formatCurrencyINR(totalRequested)} (${selectedConcessionTitle}) on ${items.length} installment(s) for approval? The student's due amount changes only after the request is approved.`,
            { title: 'Request concession approval', confirmLabel: 'Send request', tone: 'default' }
        );
        if (!confirmed) return;

        const submittedStudentId = selectedStudentId;
        setSubmittingRequest(true);
        setMessage('');
        try {
            let resolvedDocId: number | null = reuseExisting && existingProofForType ? existingProofForType.id : null;
            if (selectedDocumentTypeId !== '' && proofFile && !reuseExisting) {
                const formData = new FormData();
                formData.append('student_id', String(submittedStudentId));
                formData.append('document_type_id', String(selectedDocumentTypeId));
                formData.append('file', proofFile);
                const uploadRes = await api.post('/documents/upload', formData, {
                    headers: { 'Content-Type': 'multipart/form-data' },
                });
                resolvedDocId = uploadRes.data?.document_id ?? null;
            }

            const concession = concessions.find(c => c.title === selectedConcessionTitle);
            const payload: Record<string, unknown> = {
                student_id: submittedStudentId,
                concession_title: selectedConcessionTitle,
                academic_year: concession?.academic_year || localStorage.getItem('academicYear') || '',
                remarks: remarks.trim(),
                items,
            };
            if (resolvedDocId !== null) payload.student_document_id = resolvedDocId;

            const res = await api.post('/concessions/requests', payload);
            notify(res.data?.message || "Concession request sent for approval.", 'success');

            if (activeStudentRef.current === submittedStudentId) {
                setRequestSelectedIds([]);
                setRemarks('');
                setProofFile(null);
                setReplaceProof(false);
                const response = await api.get(`/fees/student-details/${submittedStudentId}`);
                if (activeStudentRef.current === submittedStudentId) {
                    setInstallments(response.data.installments || []);
                }
                await loadStudentRequests(submittedStudentId);
            }
        } catch (error: any) {
            console.error("Error raising concession request:", error);
            notify(getApiErrorMessage(error, error?.message || 'Could not send the concession request.'), 'error', { duration: 0 });
        } finally {
            setSubmittingRequest(false);
        }
    };

    const handleViewProof = async (docId: number) => {
        try {
            const res = await api.get(`/documents/download/${docId}`, { responseType: 'blob' });
            const blobUrl = URL.createObjectURL(res.data);
            window.open(blobUrl, '_blank', 'noopener,noreferrer');
            setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
        } catch (error) {
            notify('Could not open the proof document. It may have been removed.', 'error');
        }
    };

    const selectedConcession = concessions.find(c => c.title === selectedConcessionTitle);
    const academicYear = localStorage.getItem('academicYear') || '';

    return (
        <div>
            <div className="mx-auto max-w-7xl space-y-4">
                <PageHeader
                    title="Student Concession"
                    subtitle={`Raise a concession request for approval, or apply a concession template to a student's fee installments${academicYear ? ` · Academic year ${academicYear}` : ''}`}
                    icon={<BadgePercent className="h-5 w-5" />}
                />

                {/* Filters */}
                <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                        <label htmlFor="sc-search" className="label">Admission No</label>
                        <input
                            id="sc-search"
                            type="text"
                            placeholder="Search Admission No..."
                            className="input"
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                        />
                    </div>
                    <div>
                        <label htmlFor="sc-class" className="label">Class</label>
                        <select
                            id="sc-class"
                            className="select"
                            value={selectedClass}
                            onChange={e => { setSelectedClass(e.target.value); setSelectedSection(''); }}
                        >
                            <option value="">Select Class</option>
                            {classes.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="sc-section" className="label">Section</label>
                        <select
                            id="sc-section"
                            className="select"
                            value={selectedSection}
                            onChange={e => setSelectedSection(e.target.value)}
                        >
                            <option value="">Select Section</option>
                            {sections.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="sc-student" className="label">Student</label>
                        <select
                            id="sc-student"
                            className="select"
                            value={selectedStudentId || ''}
                            onChange={e => setSelectedStudentId(Number(e.target.value) || null)}
                        >
                            <option value="">Select Student</option>
                            {students.map(s => <option key={s.student_id} value={s.student_id}>{s.name} ({s.admNo})</option>)}
                        </select>
                    </div>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                    {/* Left: Concession Rules */}
                    <section className="card min-w-0 self-start p-4">
                        <div>
                            <label htmlFor="sc-template" className="label">Select Concession Template</label>
                            <select
                                id="sc-template"
                                className="select"
                                value={selectedConcessionTitle}
                                onChange={e => setSelectedConcessionTitle(e.target.value)}
                            >
                                <option value="">-- Select Concession --</option>
                                {concessions.map((c, idx) => (
                                    <option key={idx} value={c.title}>{c.title}</option>
                                ))}
                            </select>
                        </div>

                        {selectedConcession && (
                            <div className="mt-4">
                                <h2 className="section-title mb-2">Concession Rules</h2>
                                <div className="table-wrap">
                                    <table className="data-table table-compact">
                                        <thead>
                                            <tr>
                                                <th>Fee Type</th>
                                                <th className="num">Value ({selectedConcession.is_percentage ? '%' : '₹'})</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {selectedConcession.items.map((item, idx) => (
                                                <tr key={idx}>
                                                    <td>{item.fee_type_name}</td>
                                                    <td className="num">{item.percentage}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}

                        {mode === 'request' && (
                            <div className="mt-4 space-y-3 border-t border-neutral-200 pt-4">
                                <div>
                                    <label htmlFor="sc-remarks" className="label">Remarks</label>
                                    <textarea
                                        id="sc-remarks"
                                        rows={3}
                                        maxLength={500}
                                        className="textarea"
                                        value={remarks}
                                        onChange={e => setRemarks(e.target.value)}
                                        placeholder="Reason for the concession (optional)"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="sc-proof-type" className="label">Proof document (optional)</label>
                                    <select
                                        id="sc-proof-type"
                                        className="select"
                                        value={selectedDocumentTypeId}
                                        onChange={e => {
                                            setSelectedDocumentTypeId(e.target.value ? Number(e.target.value) : '');
                                            setProofFile(null);
                                            setReplaceProof(false);
                                        }}
                                    >
                                        <option value="">No proof document</option>
                                        {documentTypes.map(dt => (
                                            <option key={dt.id} value={dt.id}>{dt.name}</option>
                                        ))}
                                    </select>
                                </div>
                                {selectedStudentId && selectedDocumentTypeId !== '' && (
                                    existingProofForType && !replaceProof ? (
                                        <div className="alert alert-success">
                                            <div className="min-w-0 flex-1">
                                                <p className="break-words font-semibold">Using the stored document: {existingProofForType.file_name}</p>
                                                {existingProofForType.uploaded_at && <p className="text-xs">Uploaded: {existingProofForType.uploaded_at}</p>}
                                                <button type="button" className="btn-link mt-1 text-xs" onClick={() => setReplaceProof(true)}>
                                                    Upload a new file instead
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div>
                                            <label htmlFor="sc-proof-file" className="label">Proof file</label>
                                            <input
                                                id="sc-proof-file"
                                                type="file"
                                                accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                                                className="block w-full min-w-0 text-sm text-neutral-600 file:mr-2 file:rounded-md file:border-0 file:bg-primary-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-primary-700"
                                                onChange={e => {
                                                    const f = e.target.files?.[0] || null;
                                                    if (f && f.size > PROOF_MAX_BYTES) {
                                                        notify('File too large. The maximum size is 10 MB.', 'warning');
                                                        e.target.value = '';
                                                        setProofFile(null);
                                                        return;
                                                    }
                                                    setProofFile(f);
                                                }}
                                            />
                                            <p className="field-hint">PDF, PNG, JPG, DOC or DOCX, up to 10 MB.</p>
                                            {existingProofForType && replaceProof && (
                                                <>
                                                    <p className="field-hint">The new file replaces the stored {existingProofForType.document_type_name || 'document'} of this student.</p>
                                                    <button
                                                        type="button"
                                                        className="btn-link mt-1 text-xs"
                                                        onClick={() => { setReplaceProof(false); setProofFile(null); }}
                                                    >
                                                        Keep the stored document
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    )
                                )}
                            </div>
                        )}
                    </section>

                    {/* Right: Student Installments */}
                    <section className="card min-w-0 overflow-hidden lg:col-span-2">
                        <header className="card-header flex-wrap gap-2">
                            <h2 className="section-title">Student Installments</h2>
                            {canAssignDirectly && <div className="segmented" role="group" aria-label="Concession action">
                                <button type="button" className="segmented-item" aria-pressed={mode === 'request'} onClick={() => setMode('request')}>
                                    Request approval
                                </button>
                                <button type="button" className="segmented-item" aria-pressed={mode === 'assign'} onClick={() => setMode('assign')}>
                                    Apply template
                                </button>
                            </div>}
                            {message && <span role="status" className={`w-full text-sm font-medium ${message.includes('Error') ? 'text-danger-600' : 'text-accent-700'}`}>{message}</span>}
                        </header>

                        {installments.length === 0 ? (
                            <EmptyState title="Select a student to view installments." />
                        ) : mode === 'request' ? (
                            <div className="table-wrap rounded-none border-0 max-sm:p-3">
                                <table className="data-table table-stack">
                                    <thead>
                                        <tr>
                                            <th className="w-10 text-center">
                                                <input
                                                    type="checkbox"
                                                    aria-label="Select all installments with an amount due"
                                                    checked={eligibleForRequest.length > 0 && eligibleForRequest.every(i => requestSelectedIds.includes(i.student_fee_id!))}
                                                    onChange={handleRequestSelectAll}
                                                    disabled={!canRaiseRequest || eligibleForRequest.length === 0}
                                                />
                                            </th>
                                            <th>Installment</th>
                                            <th className="num">Total Fee</th>
                                            <th className="num">Paid</th>
                                            <th className="num">Current Concession</th>
                                            <th className="num">Remaining Due</th>
                                            <th className="num !text-primary-700">Request (₹)</th>
                                            <th>Status</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {installments.map((inst) => {
                                            const sfId = inst.student_fee_id;
                                            const remainingDue = getRemainingDue(inst);
                                            const pendingReq = Number(inst.pending_concession_requested || 0);
                                            const maxReq = getMaxRequestable(inst);
                                            const isDisabled = !sfId || maxReq <= 0 || !canRaiseRequest;
                                            const isChecked = sfId ? requestSelectedIds.includes(sfId) : false;
                                            let disabledReason = '';
                                            if (remainingDue <= 0) disabledReason = 'Nothing is due on this installment';
                                            else if (pendingReq > 0 && maxReq <= 0) disabledReason = 'The full remaining due is already waiting for approval';
                                            const statusLabel = inst.paid || remainingDue <= 0 ? 'Paid' : (inst.paidAmount || 0) > 0 ? 'Partial' : 'Pending';

                                            return (
                                                <tr key={inst.sr} className={isChecked ? "bg-primary-50" : ""}>
                                                    <td data-label="Select" className="text-center" title={disabledReason}>
                                                        <input
                                                            type="checkbox"
                                                            aria-label={`Select ${inst.title}`}
                                                            checked={isChecked}
                                                            onChange={() => sfId && !isDisabled && handleToggleRequestInstallment(sfId)}
                                                            disabled={isDisabled}
                                                        />
                                                    </td>
                                                    <td data-label="Installment" data-primary>
                                                        <div>
                                                            <div>{inst.title}</div>
                                                            {pendingReq > 0 && (
                                                                <Badge tone="warning" className="mt-1">Pending approval: {formatCurrencyINR(pendingReq)}</Badge>
                                                            )}
                                                            {disabledReason && <div className="mt-0.5 text-xs font-normal text-neutral-500">{disabledReason}</div>}
                                                        </div>
                                                    </td>
                                                    <td data-label="Total Fee" className="num">{inst.payable}</td>
                                                    <td data-label="Paid" className="num">{inst.paidAmount || 0}</td>
                                                    <td data-label="Current Concession" className="num">{inst.concession || 0}</td>
                                                    <td data-label="Remaining Due" className="num font-medium">{remainingDue}</td>
                                                    <td data-label="Request (₹)" className="num">
                                                        {sfId && maxReq > 0 ? (
                                                            <input
                                                                type="number"
                                                                inputMode="decimal"
                                                                min="0"
                                                                max={maxReq}
                                                                step="any"
                                                                placeholder="0"
                                                                aria-label={`Concession amount to request for ${inst.title}, up to ${maxReq}`}
                                                                className="input input-sm ml-auto w-28 text-right font-semibold"
                                                                value={requestAmounts[sfId] ?? ''}
                                                                onChange={e => handleRequestAmountChange(sfId, e.target.value, maxReq)}
                                                                disabled={!canRaiseRequest}
                                                            />
                                                        ) : (
                                                            <span className="text-neutral-400">-</span>
                                                        )}
                                                    </td>
                                                    <td data-label="Status">
                                                        <span className={`badge badge-dot ${statusLabel === 'Paid' ? 'badge-success' : statusLabel === 'Partial' ? 'badge-warning' : 'badge-danger'}`}>
                                                            {statusLabel}
                                                        </span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <div className="table-wrap rounded-none border-0">
                                <table className="data-table">
                                    <thead>
                                        <tr>
                                            <th className="w-10 text-center">
                                                <input type="checkbox" aria-label="Select all eligible installments" onChange={handleSelectAll} />
                                            </th>
                                            <th>Installment</th>
                                            <th className="num">Total Fee</th>
                                            <th className="num">Paid</th>
                                            <th className="num">Current Concession</th>
                                            <th className="num !text-primary-700">New Concession</th>
                                            <th>Status</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {installments.map((inst) => {
                                            const newConc = inst.student_fee_id ? previewData[inst.student_fee_id] : undefined;
                                            const hasNewConc = newConc !== undefined;

                                            // Validation: Disable if already paid (partial or full) OR already has concession
                                            const isPaidOrPartial = (inst.paidAmount || 0) > 0;
                                            const hasExistingConcession = (inst.concession || 0) > 0;
                                            const isDisabled = isPaidOrPartial || hasExistingConcession;

                                            let disabledReason = "";
                                            if (isPaidOrPartial) disabledReason = "Cannot apply concession to paid/partial fees";
                                            else if (hasExistingConcession) disabledReason = "Fee already has a concession";

                                            return (
                                                <tr key={inst.sr} className={hasNewConc ? "bg-primary-50" : ""}>
                                                    <td className="text-center" title={disabledReason}>
                                                        <input
                                                            type="checkbox"
                                                            aria-label={`Select ${inst.title}`}
                                                            checked={inst.student_fee_id ? selectedInstallmentIds.includes(inst.student_fee_id) : false}
                                                            onChange={() => inst.student_fee_id && !isDisabled && handleToggleInstallment(inst.student_fee_id)}
                                                            disabled={!hasNewConc || isDisabled}
                                                        />
                                                    </td>
                                                    <td>
                                                        {inst.title}
                                                        {isDisabled && <span className="ml-2 text-xs text-danger-600">({isPaidOrPartial ? 'Paid' : 'Has Concession'})</span>}
                                                    </td>
                                                    <td className="num">{inst.payable}</td>
                                                    <td className="num">{inst.paidAmount || 0}</td>
                                                    <td className="num">{inst.concession || 0}</td>
                                                    <td className="num font-semibold !text-primary-700">
                                                        {hasNewConc && !isDisabled ? newConc : '-'}
                                                    </td>
                                                    <td>
                                                        <span className={`badge badge-dot ${inst.paid ? 'badge-success' :
                                                            (inst.paidAmount || 0) > 0 ? 'badge-warning' :
                                                                'badge-danger'
                                                            }`}>
                                                            {inst.paid ? 'Paid' : (inst.paidAmount || 0) > 0 ? 'Partial' : 'Pending'}
                                                        </span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        <div className="form-actions border-t border-neutral-200 px-4 py-3 sm:px-5">
                            {mode === 'request' ? (
                                <>
                                    {!canRaiseRequest && (
                                        <p className="text-sm text-neutral-500 sm:mr-auto">You can view requests but do not have permission to raise them.</p>
                                    )}
                                    <button
                                        type="button"
                                        onClick={handleRaiseRequest}
                                        disabled={!canRaiseRequest || submittingRequest || requestSelectedIds.length === 0 || !selectedConcessionTitle}
                                        className="btn btn-primary w-full sm:w-auto"
                                    >
                                        {submittingRequest ? 'Sending request...' : 'Request Concession Approval'}
                                    </button>
                                </>
                            ) : (
                                <button
                                    onClick={handleAssign}
                                    disabled={loading || selectedInstallmentIds.length === 0}
                                    className="btn btn-primary w-full sm:w-auto"
                                >
                                    {loading ? 'Assigning...' : 'Assign Concession'}
                                </button>
                            )}
                        </div>
                    </section>
                </div>

                {/* Selected student's concession requests */}
                {selectedStudentId && (
                    <section className="card overflow-hidden">
                        <header className="card-header">
                            <h2 className="section-title">Concession Requests{academicYear ? ` · ${academicYear}` : ''}</h2>
                        </header>
                        {requestsError ? (
                            <div className="p-4"><div role="alert" className="alert alert-danger">{requestsError}</div></div>
                        ) : studentRequests.length === 0 ? (
                            <EmptyState title="No concession requests for this student yet." />
                        ) : (
                            <div className="table-wrap rounded-none border-0 max-sm:p-3">
                                <table className="data-table table-stack">
                                    <thead>
                                        <tr>
                                            <th>Installment</th>
                                            <th>Title</th>
                                            <th className="num">Requested</th>
                                            <th className="num">Approved</th>
                                            <th>Requested By</th>
                                            <th>Decision</th>
                                            <th>Status</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {studentRequests.map(req => (
                                            <tr key={req.id}>
                                                <td data-label="Installment" data-primary>{req.installment_title}</td>
                                                <td data-label="Title">{req.concession_title}</td>
                                                <td data-label="Requested" className="num">{formatCurrencyINR(req.requested_amount)}</td>
                                                <td data-label="Approved" className="num">{req.approved_amount != null ? formatCurrencyINR(req.approved_amount) : '-'}</td>
                                                <td data-label="Requested By">
                                                    <div className="min-w-0">
                                                        <div>{req.requested_by_name || '-'}{formatDate(req.requested_at) ? ` · ${formatDate(req.requested_at)}` : ''}</div>
                                                        {req.remarks && <div className="break-words text-xs text-neutral-500">{req.remarks}</div>}
                                                        {req.student_document_id ? (
                                                            <button type="button" className="btn-link text-xs" onClick={() => handleViewProof(req.student_document_id!)}>
                                                                View proof{req.document_type_name ? ` (${req.document_type_name})` : ''}
                                                            </button>
                                                        ) : null}
                                                    </div>
                                                </td>
                                                <td data-label="Decision">
                                                    <div className="min-w-0">
                                                        <div>
                                                            {req.status !== 'Pending' && req.approved_by_name
                                                                ? `${req.approved_by_name}${formatDate(req.approved_at) ? ` · ${formatDate(req.approved_at)}` : ''}`
                                                                : '-'}
                                                        </div>
                                                        {req.rejection_reason && <div className="break-words text-xs text-danger-600">{req.rejection_reason}</div>}
                                                        {req.status === 'Cancelled' && (
                                                            <div className="break-words text-xs text-neutral-500">
                                                                Cancelled{req.cancelled_by_name ? ` by ${req.cancelled_by_name}` : ''}
                                                                {formatDate(req.cancelled_at) ? ` · ${formatDate(req.cancelled_at)}` : ''}
                                                                {req.cancel_reason ? `: ${req.cancel_reason}` : ''}
                                                            </div>
                                                        )}
                                                    </div>
                                                </td>
                                                <td data-label="Status">
                                                    <div className="flex flex-wrap justify-end gap-1 sm:justify-start">
                                                        <StatusBadge status={req.status} />
                                                        {req.is_legacy && <Badge tone="neutral">Before approval workflow</Badge>}
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </section>
                )}
            </div>
        </div>
    );
};

export default StudentConcession;
