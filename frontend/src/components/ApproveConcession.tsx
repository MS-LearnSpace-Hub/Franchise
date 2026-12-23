import React, { useEffect, useRef, useState } from 'react';
import { BadgeCheck, RefreshCw } from 'lucide-react';
import api from '../api';
import { useAuth } from '../contexts/AuthContext';
import {
    Alert,
    Badge,
    EmptyState,
    ErrorState,
    LoadingState,
    Modal,
    PageHeader,
    SearchInput,
    StatusBadge,
    Tabs,
    confirmDialog,
    notify,
} from '../ui';
import { formatCurrencyINR, getApiErrorCode, getApiErrorMessage } from '../utils/feeCalculations';

const PERMISSION = 'fees.fee.concession-approval';

type RequestStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';
type StatusFilter = RequestStatus | 'All';

interface ConcessionApprovalRow {
    id: number;
    student_id: number;
    student_fee_id: number;
    branch: string;
    academic_year: string;
    student_name: string;
    admission_no: string;
    class_name: string;
    section: string;
    installment_title: string;
    concession_title: string;
    requested_amount: number;
    approved_amount?: number | null;
    status: RequestStatus | string;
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
    total_fee: number;
    paid_amount: number;
    current_concession: number;
    remaining_due: number;
    after_approval_due: number;
    sf_status: string;
    student_document_id?: number | null;
    document_type_name?: string;
    document_file_name?: string;
}

const STATUS_TABS: { id: StatusFilter; label: string }[] = [
    { id: 'Pending', label: 'Pending' },
    { id: 'Approved', label: 'Approved' },
    { id: 'Rejected', label: 'Rejected' },
    { id: 'Cancelled', label: 'Cancelled' },
    { id: 'All', label: 'All' },
];

const formatDate = (value?: string | null) => {
    if (!value) return '';
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN');
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Most that can be approved: never more than was asked for, never more than is still due. */
const getApprovalCap = (row: ConcessionApprovalRow) =>
    round2(Math.max(0, Math.min(Number(row.requested_amount) || 0, Number(row.remaining_due) || 0)));

const RequestSummary: React.FC<{ row: ConcessionApprovalRow; onViewProof: (docId: number) => void }> = ({ row, onViewProof }) => (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm xs:grid-cols-2">
        <div className="min-w-0 xs:col-span-2">
            <dt className="text-xs text-neutral-500">Student</dt>
            <dd className="break-words font-medium text-neutral-900">
                {row.student_name} ({row.admission_no})
            </dd>
        </div>
        <div className="min-w-0">
            <dt className="text-xs text-neutral-500">Installment</dt>
            <dd className="break-words text-neutral-900">{row.installment_title}</dd>
        </div>
        <div className="min-w-0">
            <dt className="text-xs text-neutral-500">Concession</dt>
            <dd className="break-words text-neutral-900">{row.concession_title}</dd>
        </div>
        <div>
            <dt className="text-xs text-neutral-500">Academic year</dt>
            <dd className="text-neutral-900">{row.academic_year || '-'}</dd>
        </div>
        <div>
            <dt className="text-xs text-neutral-500">Requested</dt>
            <dd className="font-semibold tabular-nums text-neutral-900">{formatCurrencyINR(row.requested_amount)}</dd>
        </div>
        <div>
            <dt className="text-xs text-neutral-500">Total fee</dt>
            <dd className="tabular-nums text-neutral-900">{formatCurrencyINR(row.total_fee)}</dd>
        </div>
        <div>
            <dt className="text-xs text-neutral-500">Paid</dt>
            <dd className="tabular-nums text-neutral-900">{formatCurrencyINR(row.paid_amount)}</dd>
        </div>
        <div>
            <dt className="text-xs text-neutral-500">Concession already applied</dt>
            <dd className="tabular-nums text-neutral-900">{formatCurrencyINR(row.current_concession)}</dd>
        </div>
        <div>
            <dt className="text-xs text-neutral-500">Due now</dt>
            <dd className="font-semibold tabular-nums text-neutral-900">{formatCurrencyINR(row.remaining_due)}</dd>
        </div>
        {row.student_document_id ? (
            <div className="xs:col-span-2">
                <button type="button" className="btn-link text-sm" onClick={() => onViewProof(row.student_document_id!)}>
                    View proof document ({row.document_type_name || row.document_file_name || 'attachment'})
                </button>
            </div>
        ) : null}
    </dl>
);

const ApproveConcession: React.FC = () => {
    const { hasPermission } = useAuth();
    const canView = hasPermission(PERMISSION, 'read');
    const canDecide = hasPermission(PERMISSION, 'write');
    const canCancel = hasPermission(PERMISSION, 'delete');

    const [requests, setRequests] = useState<ConcessionApprovalRow[]>([]);
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('Pending');
    const [searchTerm, setSearchTerm] = useState('');
    const [loading, setLoading] = useState(false);
    const [loadError, setLoadError] = useState('');
    const [actionId, setActionId] = useState<number | null>(null);

    const [approveTarget, setApproveTarget] = useState<ConcessionApprovalRow | null>(null);
    const [approveAmountInput, setApproveAmountInput] = useState('');
    const [approveRemarks, setApproveRemarks] = useState('');
    const [approveError, setApproveError] = useState('');

    const [rejectTarget, setRejectTarget] = useState<ConcessionApprovalRow | null>(null);
    const [rejectReason, setRejectReason] = useState('');
    const [rejectError, setRejectError] = useState('');

    const [cancelTarget, setCancelTarget] = useState<ConcessionApprovalRow | null>(null);
    const [cancelReason, setCancelReason] = useState('');
    const [cancelError, setCancelError] = useState('');

    const fetchSeqRef = useRef(0);

    const fetchRequests = async () => {
        const reqSeq = ++fetchSeqRef.current;
        setLoading(true);
        setLoadError('');
        try {
            // School, branch and academic year come from the request headers set by the API client.
            const res = await api.get('/concessions/requests', { params: { status: statusFilter } });
            if (reqSeq !== fetchSeqRef.current) return;
            setRequests(res.data?.requests || []);
        } catch (err: any) {
            if (reqSeq !== fetchSeqRef.current) return;
            setRequests([]);
            setLoadError(getApiErrorMessage(err, 'Failed to load concession requests.'));
        } finally {
            if (reqSeq === fetchSeqRef.current) setLoading(false);
        }
    };

    useEffect(() => {
        if (!canView) return;
        fetchRequests();
    }, [statusFilter, canView]);

    /** A request that someone else already decided is stale on screen: reload and close dialogs. */
    const handleStaleRequest = (err: any): boolean => {
        const code = getApiErrorCode(err);
        if (code === 'CONCESSION_REQUEST_ALREADY_FINALIZED' || code === 'CONCESSION_REQUEST_NOT_FOUND') {
            notify(getApiErrorMessage(err, 'This request has already been decided.'), 'warning', { duration: 0 });
            setApproveTarget(null);
            setRejectTarget(null);
            setCancelTarget(null);
            fetchRequests();
            return true;
        }
        return false;
    };

    const openApproveModal = (row: ConcessionApprovalRow) => {
        setApproveTarget(row);
        setApproveAmountInput(String(getApprovalCap(row)));
        setApproveRemarks('');
        setApproveError('');
    };

    const handleConfirmApprove = async () => {
        if (!approveTarget || !canDecide) return;
        const cap = getApprovalCap(approveTarget);
        const amt = Number(approveAmountInput);
        if (approveAmountInput.trim() === '' || !Number.isFinite(amt) || amt <= 0) {
            setApproveError('Enter an approved amount greater than 0.');
            return;
        }
        if (round2(amt) > Number(approveTarget.requested_amount)) {
            setApproveError(`The approved amount cannot be more than the requested ${formatCurrencyINR(approveTarget.requested_amount)}.`);
            return;
        }
        if (round2(amt) > cap) {
            setApproveError(`Only ${formatCurrencyINR(approveTarget.remaining_due)} is still due on this installment, so at most ${formatCurrencyINR(cap)} can be approved.`);
            return;
        }
        setApproveError('');
        const targetId = approveTarget.id;
        setActionId(targetId);
        try {
            const res = await api.post(`/concessions/requests/${targetId}/approve`, {
                approved_amount: amt.toFixed(2),
                remarks: approveRemarks.trim() || undefined,
            });
            notify(res.data?.message || 'Concession request approved.', 'success');
            setApproveTarget(null);
            await fetchRequests();
        } catch (err: any) {
            if (handleStaleRequest(err)) return;
            const message = getApiErrorMessage(err, 'Failed to approve concession request.');
            setApproveError(message);
            const liveDue = Number(err?.response?.data?.remaining_due);
            if (getApiErrorCode(err) === 'CONCESSION_EXCEEDS_REMAINING_DUE' && Number.isFinite(liveDue)) {
                // A payment was taken since this list was loaded: show the due amount the server sees.
                setApproveTarget((prev) => (prev && prev.id === targetId ? { ...prev, remaining_due: liveDue } : prev));
                fetchRequests();
            }
        } finally {
            setActionId((prev) => (prev === targetId ? null : prev));
        }
    };

    const openRejectModal = (row: ConcessionApprovalRow) => {
        setRejectTarget(row);
        setRejectReason('');
        setRejectError('');
    };

    const handleConfirmReject = async () => {
        if (!rejectTarget || !canDecide) return;
        const reason = rejectReason.trim();
        if (!reason) {
            setRejectError('Enter the reason for rejecting this request.');
            return;
        }
        setRejectError('');
        const targetId = rejectTarget.id;
        setActionId(targetId);
        try {
            const res = await api.post(`/concessions/requests/${targetId}/reject`, {
                rejection_reason: reason,
            });
            notify(res.data?.message || 'Concession request rejected.', 'success');
            setRejectTarget(null);
            await fetchRequests();
        } catch (err: any) {
            if (handleStaleRequest(err)) return;
            setRejectError(getApiErrorMessage(err, 'Failed to reject concession request.'));
        } finally {
            setActionId((prev) => (prev === targetId ? null : prev));
        }
    };

    const openCancelModal = (row: ConcessionApprovalRow) => {
        setCancelTarget(row);
        setCancelReason('');
        setCancelError('');
    };

    const handleConfirmCancel = async () => {
        if (!cancelTarget || !canCancel) return;
        const reason = cancelReason.trim();
        if (!reason) {
            setCancelError('Enter the reason for cancelling this concession.');
            return;
        }
        setCancelError('');
        const target = cancelTarget;
        const amount = formatCurrencyINR(target.approved_amount ?? target.requested_amount);
        const confirmed = await confirmDialog(
            `Cancel the approved concession of ${amount} for ${target.student_name} on "${target.installment_title}"? The fee goes back to the amount it was before this concession, so the student owes ${amount} more.`,
            { title: 'Cancel concession', confirmLabel: 'Cancel concession', cancelLabel: 'Keep concession', tone: 'danger' }
        );
        if (!confirmed) return;

        setActionId(target.id);
        try {
            const res = await api.post(`/concessions/requests/${target.id}/cancel`, { reason });
            notify(res.data?.message || 'Concession cancelled. The fee is back to the amount before the concession.', 'success');
            setCancelTarget(null);
            await fetchRequests();
        } catch (err: any) {
            if (handleStaleRequest(err)) return;
            setCancelError(getApiErrorMessage(err, 'Failed to cancel the concession.'));
        } finally {
            setActionId((prev) => (prev === target.id ? null : prev));
        }
    };

    const handleViewProof = async (docId: number) => {
        try {
            const res = await api.get(`/documents/download/${docId}`, { responseType: 'blob' });
            const blobUrl = URL.createObjectURL(res.data);
            window.open(blobUrl, '_blank', 'noopener,noreferrer');
            setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
        } catch (err) {
            notify('Could not open the proof document. It may have been removed.', 'error');
        }
    };

    if (!canView) {
        return (
            <div className="mx-auto max-w-7xl space-y-4">
                <PageHeader title="Approve Concession" icon={<BadgeCheck className="h-5 w-5" />} />
                <div className="card">
                    <EmptyState
                        title="You do not have access to concession approvals."
                        description="Ask an administrator for the Approve Concession permission."
                    />
                </div>
            </div>
        );
    }

    const query = searchTerm.trim().toLowerCase();
    const filteredRows = requests.filter((r) => {
        if (!query) return true;
        return [r.student_name, r.admission_no, r.concession_title, r.installment_title]
            .some((value) => String(value || '').toLowerCase().includes(query));
    });

    const pendingRows = filteredRows.filter((r) => r.status === 'Pending');
    const pendingTotal = pendingRows.reduce((s, r) => s + Number(r.requested_amount || 0), 0);
    const approvedTotal = filteredRows
        .filter((r) => r.status === 'Approved')
        .reduce((s, r) => s + Number(r.approved_amount ?? r.requested_amount ?? 0), 0);

    const academicYear = localStorage.getItem('academicYear') || '';
    const approveCap = approveTarget ? getApprovalCap(approveTarget) : 0;

    return (
        <div className="mx-auto max-w-7xl space-y-4">
            <PageHeader
                title="Approve Concession"
                subtitle={`Review concession requests raised for students. Approving applies the concession to the fee installment${academicYear ? ` · Academic year ${academicYear}` : ''}`}
                icon={<BadgeCheck className="h-5 w-5" />}
                actions={
                    <button type="button" className="btn btn-secondary" onClick={fetchRequests} disabled={loading}>
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                        Refresh
                    </button>
                }
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="kpi min-w-0 p-3 sm:p-4">
                    <div className="min-w-0">
                        <p className="kpi-label">Pending requests</p>
                        <p className="kpi-value text-xl sm:text-2xl">{pendingRows.length}</p>
                    </div>
                </div>
                <div className="kpi min-w-0 p-3 sm:p-4">
                    <div className="min-w-0">
                        <p className="kpi-label">Pending amount</p>
                        <p className="kpi-value break-words text-xl sm:text-2xl">{formatCurrencyINR(pendingTotal)}</p>
                    </div>
                </div>
                <div className="kpi min-w-0 p-3 sm:p-4">
                    <div className="min-w-0">
                        <p className="kpi-label">Approved amount (in this list)</p>
                        <p className="kpi-value break-words text-xl sm:text-2xl">{formatCurrencyINR(approvedTotal)}</p>
                    </div>
                </div>
            </div>

            <div className="card min-w-0 space-y-3 p-3 sm:p-4">
                <Tabs<StatusFilter>
                    items={STATUS_TABS}
                    value={statusFilter}
                    onChange={setStatusFilter}
                    ariaLabel="Filter requests by status"
                />
                <SearchInput
                    value={searchTerm}
                    onChange={setSearchTerm}
                    label="Search requests"
                    placeholder="Search student, admission no, concession…"
                />
            </div>

            {!canDecide && !canCancel && (
                <Alert tone="info">You can view concession requests but cannot approve, reject or cancel them.</Alert>
            )}

            {loading ? (
                <div className="card"><LoadingState label="Loading concession requests…" /></div>
            ) : loadError ? (
                <div className="card"><ErrorState title="Could not load concession requests" description={loadError} onRetry={fetchRequests} /></div>
            ) : filteredRows.length === 0 ? (
                <div className="card">
                    <EmptyState
                        title={query ? 'No requests match your search.' : `No ${statusFilter === 'All' ? '' : `${statusFilter.toLowerCase()} `}concession requests.`}
                    />
                </div>
            ) : (
                <div className="table-wrap">
                    <table className="data-table table-stack">
                        <thead>
                            <tr>
                                <th>Student</th>
                                <th>Installment</th>
                                <th className="num">Total Fee</th>
                                <th className="num">Paid</th>
                                <th className="num">Concession</th>
                                <th className="num">Due Now</th>
                                <th className="num">Requested</th>
                                <th>Raised By</th>
                                <th>Status</th>
                                <th className="actions">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredRows.map((row) => {
                                const isPending = row.status === 'Pending';
                                const exceedsDue = isPending && Number(row.requested_amount) > Number(row.remaining_due);
                                const busy = actionId === row.id;
                                const showDecide = isPending && canDecide;
                                const showCancel = row.status === 'Approved' && canCancel;
                                return (
                                    <tr key={row.id}>
                                        <td data-label="Student" data-primary>
                                            <div className="min-w-0">
                                                <div>{row.student_name}</div>
                                                <div className="break-words text-xs font-normal text-neutral-500">
                                                    {[row.admission_no, `${row.class_name || ''} ${row.section || ''}`.trim(), row.branch, row.academic_year]
                                                        .filter(Boolean)
                                                        .join(' · ')}
                                                </div>
                                            </div>
                                        </td>
                                        <td data-label="Installment">
                                            <div className="min-w-0">
                                                <div>{row.installment_title}</div>
                                                <div className="break-words text-xs text-neutral-500">{row.concession_title}</div>
                                            </div>
                                        </td>
                                        <td data-label="Total Fee" className="num">{formatCurrencyINR(row.total_fee)}</td>
                                        <td data-label="Paid" className="num">{formatCurrencyINR(row.paid_amount)}</td>
                                        <td data-label="Concession" className="num">{formatCurrencyINR(row.current_concession)}</td>
                                        <td data-label="Due Now" className="num font-semibold">{formatCurrencyINR(row.remaining_due)}</td>
                                        <td data-label="Requested" className="num">
                                            <div>
                                                <div className="font-semibold text-primary-700">{formatCurrencyINR(row.requested_amount)}</div>
                                                {isPending && !exceedsDue && (
                                                    <div className="text-xs text-neutral-500">Due after: {formatCurrencyINR(row.after_approval_due)}</div>
                                                )}
                                                {exceedsDue && <div className="text-xs text-warning-700">More than the amount due</div>}
                                                {!isPending && row.approved_amount != null && (
                                                    <div className="text-xs text-neutral-500">Approved: {formatCurrencyINR(row.approved_amount)}</div>
                                                )}
                                            </div>
                                        </td>
                                        <td data-label="Raised By">
                                            <div className="min-w-0">
                                                <div>{row.requested_by_name || '-'}</div>
                                                {formatDate(row.requested_at) && <div className="text-xs text-neutral-500">{formatDate(row.requested_at)}</div>}
                                                {row.remarks && <div className="break-words text-xs text-neutral-500">{row.remarks}</div>}
                                                {row.student_document_id ? (
                                                    <button
                                                        type="button"
                                                        className="btn-link text-xs"
                                                        title={row.document_file_name || undefined}
                                                        onClick={() => handleViewProof(row.student_document_id!)}
                                                    >
                                                        View proof{row.document_type_name ? ` (${row.document_type_name})` : ''}
                                                    </button>
                                                ) : null}
                                            </div>
                                        </td>
                                        <td data-label="Status">
                                            <div className="min-w-0">
                                                <div className="flex flex-wrap justify-end gap-1 sm:justify-start">
                                                    <StatusBadge status={row.status} />
                                                    {row.is_legacy && <Badge tone="neutral">Before approval workflow</Badge>}
                                                </div>
                                                {!isPending && row.approved_by_name && (
                                                    <div className="mt-0.5 break-words text-xs text-neutral-500">
                                                        {row.status === 'Rejected' ? 'Rejected' : 'Approved'} by {row.approved_by_name}
                                                        {formatDate(row.approved_at) ? ` · ${formatDate(row.approved_at)}` : ''}
                                                    </div>
                                                )}
                                                {row.rejection_reason && (
                                                    <div className="mt-0.5 break-words text-xs text-danger-600">{row.rejection_reason}</div>
                                                )}
                                                {row.status === 'Cancelled' && (
                                                    <div className="mt-0.5 break-words text-xs text-neutral-500">
                                                        Cancelled{row.cancelled_by_name ? ` by ${row.cancelled_by_name}` : ''}
                                                        {formatDate(row.cancelled_at) ? ` · ${formatDate(row.cancelled_at)}` : ''}
                                                        {row.cancel_reason ? <span className="block text-danger-600">{row.cancel_reason}</span> : null}
                                                    </div>
                                                )}
                                            </div>
                                        </td>
                                        <td className="actions">
                                            {showDecide || showCancel ? (
                                                <div className="flex flex-wrap justify-end gap-2">
                                                    {showDecide && (
                                                        <>
                                                            <button type="button" className="btn btn-success btn-sm" disabled={busy} onClick={() => openApproveModal(row)}>
                                                                Approve
                                                            </button>
                                                            <button type="button" className="btn btn-danger-outline btn-sm" disabled={busy} onClick={() => openRejectModal(row)}>
                                                                Reject
                                                            </button>
                                                        </>
                                                    )}
                                                    {showCancel && (
                                                        <button type="button" className="btn btn-danger-outline btn-sm" disabled={busy} onClick={() => openCancelModal(row)}>
                                                            Cancel concession
                                                        </button>
                                                    )}
                                                </div>
                                            ) : (
                                                <span className="text-xs text-neutral-400">{isPending ? 'Awaiting decision' : 'No action'}</span>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Approve */}
            <Modal
                open={approveTarget !== null}
                onClose={() => setApproveTarget(null)}
                title="Approve concession request"
                size="md"
                closeOnBackdrop={false}
                footer={
                    <>
                        <button type="button" className="btn btn-secondary" onClick={() => setApproveTarget(null)}>
                            Close
                        </button>
                        <button
                            type="button"
                            className="btn btn-success"
                            onClick={handleConfirmApprove}
                            disabled={!approveTarget || actionId === approveTarget.id || approveCap <= 0}
                        >
                            {approveTarget && actionId === approveTarget.id ? 'Approving…' : 'Approve'}
                        </button>
                    </>
                }
            >
                {approveTarget && (
                    <div className="space-y-4">
                        <RequestSummary row={approveTarget} onViewProof={handleViewProof} />
                        {approveCap <= 0 && (
                            <Alert tone="warning">Nothing is due on this installment any more, so this request cannot be approved. Reject it instead.</Alert>
                        )}
                        <div>
                            <label htmlFor="ac-approve-amount" className="label label-required">Approved amount (₹)</label>
                            <input
                                id="ac-approve-amount"
                                type="number"
                                inputMode="decimal"
                                min="0.01"
                                max={approveCap}
                                step="any"
                                className="input font-semibold"
                                value={approveAmountInput}
                                aria-invalid={approveError ? true : undefined}
                                aria-describedby="ac-approve-amount-hint"
                                onChange={(e) => { setApproveAmountInput(e.target.value); setApproveError(''); }}
                            />
                            <p id="ac-approve-amount-hint" className="field-hint">
                                Up to {formatCurrencyINR(approveCap)}: the requested amount is {formatCurrencyINR(approveTarget.requested_amount)} and {formatCurrencyINR(approveTarget.remaining_due)} is still due.
                            </p>
                        </div>
                        <div>
                            <label htmlFor="ac-approve-remarks" className="label">Approval remarks (optional)</label>
                            <input
                                id="ac-approve-remarks"
                                type="text"
                                maxLength={500}
                                className="input"
                                value={approveRemarks}
                                onChange={(e) => setApproveRemarks(e.target.value)}
                            />
                            <p className="field-hint">If filled in, this replaces the remarks written by the requester.</p>
                        </div>
                        {approveError && <p role="alert" className="field-error">{approveError}</p>}
                    </div>
                )}
            </Modal>

            {/* Reject */}
            <Modal
                open={rejectTarget !== null}
                onClose={() => setRejectTarget(null)}
                title="Reject concession request"
                size="md"
                closeOnBackdrop={false}
                footer={
                    <>
                        <button type="button" className="btn btn-secondary" onClick={() => setRejectTarget(null)}>
                            Close
                        </button>
                        <button
                            type="button"
                            className="btn btn-danger"
                            onClick={handleConfirmReject}
                            disabled={!rejectTarget || actionId === rejectTarget.id}
                        >
                            {rejectTarget && actionId === rejectTarget.id ? 'Rejecting…' : 'Reject request'}
                        </button>
                    </>
                }
            >
                {rejectTarget && (
                    <div className="space-y-4">
                        <RequestSummary row={rejectTarget} onViewProof={handleViewProof} />
                        <div>
                            <label htmlFor="ac-reject-reason" className="label label-required">Reason for rejection</label>
                            <textarea
                                id="ac-reject-reason"
                                rows={3}
                                maxLength={500}
                                className="textarea"
                                value={rejectReason}
                                aria-invalid={rejectError ? true : undefined}
                                onChange={(e) => { setRejectReason(e.target.value); setRejectError(''); }}
                            />
                        </div>
                        {rejectError && <p role="alert" className="field-error">{rejectError}</p>}
                    </div>
                )}
            </Modal>

            {/* Cancel an approved concession */}
            <Modal
                open={cancelTarget !== null}
                onClose={() => setCancelTarget(null)}
                title="Cancel concession"
                size="md"
                closeOnBackdrop={false}
                footer={
                    <>
                        <button type="button" className="btn btn-secondary" onClick={() => setCancelTarget(null)}>
                            Keep concession
                        </button>
                        <button
                            type="button"
                            className="btn btn-danger"
                            onClick={handleConfirmCancel}
                            disabled={!cancelTarget || actionId === cancelTarget.id}
                        >
                            {cancelTarget && actionId === cancelTarget.id ? 'Cancelling…' : 'Cancel concession'}
                        </button>
                    </>
                }
            >
                {cancelTarget && (
                    <div className="space-y-4">
                        <Alert tone="warning">
                            Cancelling removes this approved concession of{' '}
                            <strong>{formatCurrencyINR(cancelTarget.approved_amount ?? cancelTarget.requested_amount)}</strong>. The fee goes back
                            to the amount it was before the concession, and the student owes that much more.
                        </Alert>
                        <RequestSummary row={cancelTarget} onViewProof={handleViewProof} />
                        <div>
                            <label htmlFor="ac-cancel-reason" className="label label-required">Reason for cancelling</label>
                            <textarea
                                id="ac-cancel-reason"
                                rows={3}
                                maxLength={500}
                                className="textarea"
                                value={cancelReason}
                                aria-invalid={cancelError ? true : undefined}
                                onChange={(e) => { setCancelReason(e.target.value); setCancelError(''); }}
                            />
                        </div>
                        {cancelError && <p role="alert" className="field-error">{cancelError}</p>}
                    </div>
                )}
            </Modal>
        </div>
    );
};

export default ApproveConcession;
