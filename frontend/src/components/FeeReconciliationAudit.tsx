import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Scale } from 'lucide-react';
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
    Pagination,
    Tabs,
    confirmDialog,
    notify,
} from '../ui';
import type { BadgeTone } from '../ui';
import { formatCurrencyINR, getApiErrorCode, getApiErrorMessage } from '../utils/feeCalculations';

/**
 * Fee Reconciliation Audit.
 *
 * Read-and-propose tool: the audit (GET /reports/fees/reconciliation-audit)
 * changes nothing. A correction is first PROPOSED and only changes a student's
 * fee balance when a different user approves it; the server enforces that.
 */

const PERMISSION = 'fees.fee.fee-reconciliation-audit';
const PAGE_SIZE = 25;

type ViewTab = 'audit' | 'corrections';
type AdjustmentScope = 'PAID_BALANCE' | 'CONCESSION' | 'BOTH';
type AdjustmentStatusFilter = 'PROPOSED' | 'APPROVED' | 'REJECTED' | 'All';

interface AuditSummary {
    total_checked: number;
    reconciled_count: number;
    discrepancy_count: number;
    ambiguous_orphan_payment_count: number;
}

interface AuditItem {
    student_fee_id: number;
    student_id: number;
    admission_no: string;
    student_name: string;
    branch: string;
    academic_year: string;
    fee_type: string;
    installment_name: string;
    gross_fee: number;
    stored_concession: number;
    stored_paid_amount: number;
    ledger_active_paid: number;
    approved_paid_adjustments: number;
    stored_due_amount: number;
    calculated_due_amount: number;
    ambiguous_payment_ids: number[];
    reasons: string[];
    is_reconciled: boolean;
    pending_adjustment_ids: number[];
}

interface OrphanPayment {
    payment_id: number;
    receipt_no: string | null;
    student_id: number;
    academic_year: string | null;
    branch: string | null;
    fee_type: string | null;
    installment_name: string | null;
    amount_paid: number;
    classification: string;
    candidate_student_fee_ids: number[];
}

interface Adjustment {
    id: number;
    student_fee_id: number;
    student_id: number;
    branch_id: number | null;
    academic_year: string | null;
    adjustment_scope: string;
    delta_paid_amount: number;
    delta_concession: number;
    old_paid_amount: number | null;
    new_paid_amount: number | null;
    old_concession: number | null;
    new_concession: number | null;
    old_due_amount: number | null;
    new_due_amount: number | null;
    reason: string;
    evidence_reference: string;
    approval_status: string;
    proposed_by: number | null;
    proposed_at: string | null;
    approved_by: number | null;
    approved_at: string | null;
    rejection_reason: string | null;
}

const OFFLINE = 'Could not reach the server. Check your connection and try again.';
const errText = (err: any, fallback: string) => (err?.response ? getApiErrorMessage(err, fallback) : OFFLINE);

const REASON_LABELS: Record<string, string> = {
    BALANCE_DISCREPANCY: 'Stored paid amount differs from the payment ledger',
    DUE_MISMATCH: 'Stored due differs from fee − concession − paid',
    LEDGER_EXCEEDS_NET_PAYABLE: 'Payments exceed the net payable',
    NEGATIVE_OR_OVER_CONCESSION_ANOMALY: 'Negative amount or concession larger than the fee',
    AMBIGUOUS_BRANCH_HISTORY: 'Old payment cannot be matched (student changed branch)',
    AMBIGUOUS_MULTI_FEE: 'Old payment could belong to more than one fee',
    UNMAPPED_ORPHAN: 'Old payment is not linked to any fee',
};

const CLASSIFICATION_LABELS: Record<string, string> = {
    AMBIGUOUS_BRANCH_HISTORY: 'Cannot be matched: student changed branch',
    AMBIGUOUS_MULTI_FEE: 'Could belong to more than one fee',
    UNMAPPED_ORPHAN: 'Not linked to any fee',
};

const SCOPE_LABELS: Record<string, string> = {
    PAID_BALANCE: 'Paid balance',
    CONCESSION: 'Concession',
    BOTH: 'Paid balance and concession',
};

const reasonLabel = (code: string) => REASON_LABELS[code] || code;

const statusView = (status: string): { label: string; tone: BadgeTone } => {
    if (status === 'APPROVED') return { label: 'Approved · applied', tone: 'success' };
    if (status === 'REJECTED') return { label: 'Rejected · not applied', tone: 'danger' };
    if (status === 'PROPOSED') return { label: 'Proposed · not applied', tone: 'warning' };
    return { label: status || 'Unknown', tone: 'neutral' };
};

const formatStamp = (value?: string | null): string => {
    if (!value) return '';
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

const signed = (v: number | null | undefined): string => {
    const n = Number(v) || 0;
    if (n === 0) return '₹0';
    return `${n > 0 ? '+' : '−'}₹${Math.abs(n).toLocaleString('en-IN')}`;
};

const parseAmount = (raw: string): number | null => {
    const t = raw.trim();
    if (t === '') return 0;
    if (!/^[+-]?\d+(\.\d{1,2})?$/.test(t)) return null;
    return Number(t);
};

const FeeReconciliationAudit: React.FC = () => {
    const { hasPermission, user } = useAuth();
    const canView = hasPermission(PERMISSION, 'read');
    const canWrite = hasPermission(PERMISSION, 'write');
    const myUserId = user?.user_id;

    const branchLabel = localStorage.getItem('currentBranch') || 'All';
    const academicYear = localStorage.getItem('academicYear') || '';

    const [activeTab, setActiveTab] = useState<ViewTab>('audit');

    // ---- audit
    const [onlyDiscrepancies, setOnlyDiscrepancies] = useState(true);
    const [summary, setSummary] = useState<AuditSummary | null>(null);
    const [items, setItems] = useState<AuditItem[]>([]);
    const [orphans, setOrphans] = useState<OrphanPayment[]>([]);
    const [auditLoading, setAuditLoading] = useState(false);
    const [auditError, setAuditError] = useState('');
    const [auditLoaded, setAuditLoaded] = useState(false);
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const auditSeq = useRef(0);

    // ---- corrections
    const [adjustments, setAdjustments] = useState<Adjustment[]>([]);
    const [adjStatus, setAdjStatus] = useState<AdjustmentStatusFilter>('PROPOSED');
    const [adjLoading, setAdjLoading] = useState(false);
    const [adjError, setAdjError] = useState('');
    const [adjLoaded, setAdjLoaded] = useState(false);
    const [actionId, setActionId] = useState<number | null>(null);
    const [actionError, setActionError] = useState('');
    const adjSeq = useRef(0);

    // ---- propose dialog
    const [proposeTarget, setProposeTarget] = useState<AuditItem | null>(null);
    const [scope, setScope] = useState<AdjustmentScope>('PAID_BALANCE');
    const [deltaPaid, setDeltaPaid] = useState('');
    const [deltaConcession, setDeltaConcession] = useState('');
    const [reason, setReason] = useState('');
    const [evidence, setEvidence] = useState('');
    const [proposeError, setProposeError] = useState('');
    const [proposing, setProposing] = useState(false);

    // ---- reject dialog
    const [rejectTarget, setRejectTarget] = useState<Adjustment | null>(null);
    const [rejectReason, setRejectReason] = useState('');
    const [rejectError, setRejectError] = useState('');

    const fetchAudit = async (only = onlyDiscrepancies) => {
        const seq = ++auditSeq.current;
        setAuditLoading(true);
        setAuditError('');
        try {
            const res = await api.get('/reports/fees/reconciliation-audit', {
                params: { only_discrepancies: only ? 'true' : 'false' },
                timeout: 120000,
            });
            if (seq !== auditSeq.current) return;
            const d = res.data;
            if (!d || !d.summary || !Array.isArray(d.items) || !Array.isArray(d.orphan_payments)) {
                throw { response: { data: { error: 'Unexpected response from the server.' } } };
            }
            setSummary(d.summary);
            setItems(d.items);
            setOrphans(d.orphan_payments);
            setAuditLoaded(true);
            setPage(1);
        } catch (err: any) {
            if (seq !== auditSeq.current) return;
            setSummary(null);
            setItems([]);
            setOrphans([]);
            setAuditLoaded(false);
            setAuditError(errText(err, 'Failed to run the reconciliation audit'));
        } finally {
            if (seq === auditSeq.current) setAuditLoading(false);
        }
    };

    const fetchAdjustments = async (status = adjStatus) => {
        const seq = ++adjSeq.current;
        setAdjLoading(true);
        setAdjError('');
        try {
            const res = await api.get('/fees/reconciliation/adjustments', {
                params: status === 'All' ? undefined : { approval_status: status },
            });
            if (seq !== adjSeq.current) return;
            if (!res.data || !Array.isArray(res.data.adjustments)) {
                throw { response: { data: { error: 'Unexpected response from the server.' } } };
            }
            setAdjustments(res.data.adjustments);
            setAdjLoaded(true);
        } catch (err: any) {
            if (seq !== adjSeq.current) return;
            setAdjustments([]);
            setAdjLoaded(false);
            setAdjError(errText(err, 'Failed to load the corrections'));
        } finally {
            if (seq === adjSeq.current) setAdjLoading(false);
        }
    };

    useEffect(() => {
        if (!canView) return;
        fetchAudit(onlyDiscrepancies);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [canView, onlyDiscrepancies]);

    useEffect(() => {
        if (!canView) return;
        fetchAdjustments(adjStatus);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [canView, adjStatus]);

    const term = search.trim().toLowerCase();
    const filteredItems = useMemo(() => {
        if (!term) return items;
        return items.filter(i =>
            (i.student_name || '').toLowerCase().includes(term) ||
            (i.admission_no || '').toLowerCase().includes(term) ||
            String(i.student_fee_id) === term
        );
    }, [items, term]);

    useEffect(() => { setPage(1); }, [term]);

    const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
    const pageItems = filteredItems.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

    // Student names for the corrections list come from the loaded audit rows (the
    // adjustments endpoint returns ids only).
    const itemByFeeId = useMemo(() => {
        const map = new Map<number, AuditItem>();
        items.forEach(i => map.set(i.student_fee_id, i));
        return map;
    }, [items]);

    // ------------------------------------------------------------------ propose
    const openPropose = (item: AuditItem) => {
        setProposeTarget(item);
        setScope('PAID_BALANCE');
        setDeltaPaid('');
        setDeltaConcession('');
        setReason('');
        setEvidence('');
        setProposeError('');
    };

    const submitProposal = async () => {
        if (!proposeTarget || proposing) return;
        const dPaid = scope === 'CONCESSION' ? 0 : parseAmount(deltaPaid);
        const dConc = scope === 'PAID_BALANCE' ? 0 : parseAmount(deltaConcession);
        if (dPaid === null || dConc === null) {
            setProposeError('Enter amounts as numbers with at most two decimals (use a minus sign to reduce).');
            return;
        }
        if (scope === 'CONCESSION' && dConc === 0) {
            setProposeError('A concession correction needs a non-zero concession change.');
            return;
        }
        if (scope === 'BOTH' && dPaid === 0 && dConc === 0) {
            setProposeError('Enter at least one non-zero change.');
            return;
        }
        if (!reason.trim()) {
            setProposeError('A reason is required.');
            return;
        }
        if (!evidence.trim()) {
            setProposeError('An evidence reference is required (for example the receipt number or approval note).');
            return;
        }

        setProposing(true);
        setProposeError('');
        try {
            const res = await api.post('/fees/reconciliation/adjustments', {
                student_fee_id: proposeTarget.student_fee_id,
                adjustment_scope: scope,
                delta_paid_amount: dPaid,
                delta_concession: dConc,
                reason: reason.trim(),
                evidence_reference: evidence.trim(),
            });
            const adj: Adjustment | undefined = res.data?.adjustment;
            if (!adj || typeof adj.id !== 'number') {
                throw { response: { data: { error: 'The server did not confirm the proposal. Check the Corrections tab before trying again.' } } };
            }
            notify(
                `Correction #${adj.id} recorded as ${adj.approval_status}. No balance has changed: a different user must approve it.`,
                adj.approval_status === 'PROPOSED' ? 'info' : 'warning'
            );
            setProposeTarget(null);
            setAdjStatus('PROPOSED');
            fetchAdjustments('PROPOSED');
            fetchAudit();
            setActiveTab('corrections');
        } catch (err: any) {
            setProposeError(errText(err, 'Failed to record the proposal'));
        } finally {
            setProposing(false);
        }
    };

    // ------------------------------------------------------------------ decide
    const handleDecisionError = (err: any, verb: 'approve' | 'reject', adj: Adjustment) => {
        const code = getApiErrorCode(err);
        const serverText = errText(err, `Failed to ${verb} the correction`);
        if (code === 'SEGREGATION_OF_DUTIES_REQUIRED') {
            setActionError(
                `Correction #${adj.id} was NOT approved. You proposed it, and the person who proposes a correction cannot approve it. `
                + 'Ask another user with write access to Fee Reconciliation Audit to approve it.'
            );
            return;
        }
        if (code === 'ADJUSTMENT_ALREADY_FINALIZED' || err?.response?.status === 409) {
            setActionError(`Correction #${adj.id} was not changed by you: ${serverText} The list has been reloaded.`);
            fetchAdjustments();
            fetchAudit();
            return;
        }
        setActionError(`Correction #${adj.id} was not ${verb === 'approve' ? 'approved' : 'rejected'}: ${serverText}`);
    };

    const approve = async (adj: Adjustment) => {
        if (actionId !== null) return;
        const ok = await confirmDialog(
            `Approve correction #${adj.id}? This changes the student's fee balance now `
            + `(paid ${signed(adj.delta_paid_amount)}, concession ${signed(adj.delta_concession)}).`,
            { title: 'Approve correction', confirmLabel: 'Approve and apply', tone: 'danger' }
        );
        if (!ok) return;
        setActionId(adj.id);
        setActionError('');
        try {
            const res = await api.post(`/fees/reconciliation/adjustments/${adj.id}/approve`);
            const out: Adjustment | undefined = res.data?.adjustment;
            if (!out || out.approval_status !== 'APPROVED') {
                throw { response: { data: { error: 'The server did not confirm the approval. Reload the list to see the current status.' } } };
            }
            notify(
                `Correction #${out.id} approved and applied. Paid ${formatCurrencyINR(out.old_paid_amount)} → ${formatCurrencyINR(out.new_paid_amount)}, `
                + `due ${formatCurrencyINR(out.old_due_amount)} → ${formatCurrencyINR(out.new_due_amount)}.`,
                'success'
            );
            fetchAdjustments();
            fetchAudit();
        } catch (err: any) {
            handleDecisionError(err, 'approve', adj);
        } finally {
            setActionId(null);
        }
    };

    const submitReject = async () => {
        if (!rejectTarget || actionId !== null) return;
        const text = rejectReason.trim();
        if (!text) {
            setRejectError('A rejection reason is required.');
            return;
        }
        const adj = rejectTarget;
        setActionId(adj.id);
        setRejectError('');
        setActionError('');
        try {
            const res = await api.post(`/fees/reconciliation/adjustments/${adj.id}/reject`, { rejection_reason: text });
            const out: Adjustment | undefined = res.data?.adjustment;
            if (!out || out.approval_status !== 'REJECTED') {
                throw { response: { data: { error: 'The server did not confirm the rejection. Reload the list to see the current status.' } } };
            }
            notify(`Correction #${out.id} rejected. No balance was changed.`, 'info');
            setRejectTarget(null);
            fetchAdjustments();
            fetchAudit();
        } catch (err: any) {
            const code = getApiErrorCode(err);
            if (code === 'ADJUSTMENT_ALREADY_FINALIZED' || err?.response?.status === 409) {
                setRejectTarget(null);
                handleDecisionError(err, 'reject', adj);
            } else {
                setRejectError(errText(err, 'Failed to reject the correction'));
            }
        } finally {
            setActionId(null);
        }
    };

    // ------------------------------------------------------------------ render
    if (!canView) {
        return (
            <div className="mx-auto max-w-7xl space-y-4">
                <PageHeader title="Fee Reconciliation Audit" icon={<Scale className="h-5 w-5" />} />
                <div className="card">
                    <EmptyState
                        title="You do not have access to this page"
                        description="Viewing the fee reconciliation audit needs the Fee Reconciliation Audit permission."
                    />
                </div>
            </div>
        );
    }

    const proposedCount = adjLoaded && adjStatus === 'PROPOSED' ? adjustments.length : undefined;

    return (
        <div className="mx-auto max-w-7xl space-y-4">
            <PageHeader
                title="Fee Reconciliation Audit"
                subtitle="Checks every fee balance against the payment ledger. Corrections are proposed here and applied only after a different user approves them."
                icon={<Scale className="h-5 w-5" />}
                actions={
                    <>
                        <span className="badge badge-neutral max-w-full truncate px-2.5 py-1 text-[13px]">
                            {branchLabel === 'All' ? 'All Branches' : branchLabel}
                        </span>
                        {academicYear && <span className="badge badge-primary px-2.5 py-1 text-[13px]">{academicYear}</span>}
                    </>
                }
            />

            <Tabs<ViewTab>
                ariaLabel="Reconciliation views"
                value={activeTab}
                onChange={setActiveTab}
                items={[
                    { id: 'audit', label: 'Audit' },
                    { id: 'corrections', label: 'Corrections', count: proposedCount },
                ]}
            />

            {/* ============================== AUDIT ============================== */}
            {activeTab === 'audit' && (
                <div className="space-y-4">
                    <Alert tone="info">
                        This audit is read-only: running it changes nothing. It compares the stored paid and due amounts of each fee with the active
                        payments in the ledger and with approved corrections.
                    </Alert>

                    <div className="card flex flex-col gap-3 p-3 sm:flex-row sm:items-end sm:p-4">
                        <div className="min-w-0 flex-1">
                            <label htmlFor="fra-search" className="label">Search in results</label>
                            <input
                                id="fra-search"
                                type="search"
                                className="input"
                                placeholder="Student name, admission no or fee record id"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                            />
                        </div>
                        <label className="flex min-h-[2.5rem] cursor-pointer items-center gap-2 text-sm font-medium text-neutral-800">
                            <input
                                type="checkbox"
                                className="h-4 w-4"
                                checked={onlyDiscrepancies}
                                disabled={auditLoading}
                                onChange={(e) => setOnlyDiscrepancies(e.target.checked)}
                            />
                            Only discrepancies
                        </label>
                        <button type="button" className="btn btn-secondary" onClick={() => fetchAudit()} disabled={auditLoading}>
                            <RefreshCw className={`h-4 w-4 ${auditLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                            Run audit again
                        </button>
                    </div>

                    {auditLoading ? (
                        <div className="card"><LoadingState label="Checking fee balances against the ledger..." /></div>
                    ) : auditError || !auditLoaded || !summary ? (
                        <div className="card">
                            <ErrorState title="The audit could not be run" description={auditError} onRetry={() => fetchAudit()} />
                        </div>
                    ) : (
                        <>
                            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                                <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-xs">
                                    <p className="kpi-label">Fee records checked</p>
                                    <p className="kpi-value mt-1">{summary.total_checked.toLocaleString('en-IN')}</p>
                                </div>
                                <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-xs">
                                    <p className="kpi-label">Reconciled</p>
                                    <p className="kpi-value mt-1 !text-accent-700">{summary.reconciled_count.toLocaleString('en-IN')}</p>
                                </div>
                                <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-xs">
                                    <p className="kpi-label">Discrepancies</p>
                                    <p className={`kpi-value mt-1 ${summary.discrepancy_count > 0 ? '!text-danger-600' : ''}`}>
                                        {summary.discrepancy_count.toLocaleString('en-IN')}
                                    </p>
                                </div>
                                <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-xs">
                                    <p className="kpi-label">Unmatched old payments</p>
                                    <p className={`kpi-value mt-1 ${summary.ambiguous_orphan_payment_count > 0 ? '!text-warning-700' : ''}`}>
                                        {summary.ambiguous_orphan_payment_count.toLocaleString('en-IN')}
                                    </p>
                                </div>
                            </div>

                            {/* Fee records */}
                            <div className="card overflow-hidden">
                                <div className="card-header">
                                    <div className="min-w-0">
                                        <h2 className="section-title">
                                            {onlyDiscrepancies ? 'Fee records with a discrepancy' : 'All fee records'} ({filteredItems.length})
                                        </h2>
                                        <p className="mt-0.5 text-xs text-neutral-500">
                                            "Ledger paid" is the sum of active payments matched to the fee; approved corrections are added to it.
                                        </p>
                                    </div>
                                </div>
                                {filteredItems.length === 0 ? (
                                    <EmptyState
                                        title={items.length === 0
                                            ? (onlyDiscrepancies ? 'No discrepancies found' : 'No fee records in this scope')
                                            : 'No records match the search'}
                                        description={items.length === 0 && onlyDiscrepancies
                                            ? 'Every fee balance checked agrees with the payment ledger.'
                                            : undefined}
                                    />
                                ) : (
                                    <>
                                        <div className="table-wrap rounded-none border-0 p-3 sm:p-0">
                                            <table className="data-table table-stack">
                                                <thead>
                                                    <tr>
                                                        <th>Student</th>
                                                        <th>Fee</th>
                                                        <th className="num">Fee / Concession</th>
                                                        <th className="num">Stored paid</th>
                                                        <th className="num">Ledger paid</th>
                                                        <th className="num">Stored due</th>
                                                        <th className="num">Calculated due</th>
                                                        <th>Finding</th>
                                                        <th className="actions">Action</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {pageItems.map((i) => {
                                                        const paidDiffers = Math.abs((i.ledger_active_paid + i.approved_paid_adjustments) - i.stored_paid_amount) > 0.01;
                                                        const dueDiffers = Math.abs(i.stored_due_amount - i.calculated_due_amount) > 0.01;
                                                        return (
                                                            <tr key={i.student_fee_id}>
                                                                <td data-label="Student" data-primary>
                                                                    <div className="font-medium text-neutral-900">{i.student_name || `Student #${i.student_id}`}</div>
                                                                    <div className="text-xs font-normal text-neutral-500">
                                                                        {[i.admission_no, i.branch, i.academic_year].filter(Boolean).join(' · ')}
                                                                    </div>
                                                                </td>
                                                                <td data-label="Fee">
                                                                    <div>{i.fee_type}</div>
                                                                    <div className="text-xs text-neutral-500">{i.installment_name} · record #{i.student_fee_id}</div>
                                                                </td>
                                                                <td data-label="Fee / Concession" className="num">
                                                                    <div>{formatCurrencyINR(i.gross_fee)}</div>
                                                                    <div className="text-xs text-neutral-500">Concession {formatCurrencyINR(i.stored_concession)}</div>
                                                                </td>
                                                                <td data-label="Stored paid" className={`num ${paidDiffers ? 'font-semibold text-danger-600' : ''}`}>
                                                                    {formatCurrencyINR(i.stored_paid_amount)}
                                                                </td>
                                                                <td data-label="Ledger paid" className="num">
                                                                    <div>{formatCurrencyINR(i.ledger_active_paid)}</div>
                                                                    {i.approved_paid_adjustments !== 0 && (
                                                                        <div className="text-xs text-neutral-500">Corrections {signed(i.approved_paid_adjustments)}</div>
                                                                    )}
                                                                </td>
                                                                <td data-label="Stored due" className={`num ${dueDiffers ? 'font-semibold text-danger-600' : ''}`}>
                                                                    {formatCurrencyINR(i.stored_due_amount)}
                                                                </td>
                                                                <td data-label="Calculated due" className="num font-medium">
                                                                    {formatCurrencyINR(i.calculated_due_amount)}
                                                                </td>
                                                                <td data-label="Finding">
                                                                    {i.is_reconciled ? (
                                                                        <Badge tone="success" dot>Reconciled</Badge>
                                                                    ) : (
                                                                        <div className="flex flex-col items-end gap-1 sm:items-start">
                                                                            {i.reasons.map((r) => (
                                                                                <span key={r} className="badge badge-danger whitespace-normal text-left" title={r}>{reasonLabel(r)}</span>
                                                                            ))}
                                                                            {i.reasons.length === 0 && <Badge tone="danger">Discrepancy</Badge>}
                                                                            {i.ambiguous_payment_ids.length > 0 && (
                                                                                <span className="break-all text-xs text-neutral-500">
                                                                                    Payment id{i.ambiguous_payment_ids.length === 1 ? '' : 's'}: {i.ambiguous_payment_ids.join(', ')}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                    )}
                                                                    {i.pending_adjustment_ids.length > 0 && (
                                                                        <div className="mt-1">
                                                                            <span className="badge badge-warning whitespace-normal text-left">
                                                                                Correction proposed, not applied (#{i.pending_adjustment_ids.join(', #')})
                                                                            </span>
                                                                        </div>
                                                                    )}
                                                                </td>
                                                                <td className="actions">
                                                                    {canWrite ? (
                                                                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPropose(i)}>
                                                                            Propose correction
                                                                        </button>
                                                                    ) : (
                                                                        <span className="text-xs text-neutral-400">View only</span>
                                                                    )}
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                        {totalPages > 1 && (
                                            <div className="border-t border-neutral-200 px-3 py-3">
                                                <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>

                            {/* Orphan payments */}
                            <div className="card overflow-hidden">
                                <div className="card-header">
                                    <div className="min-w-0">
                                        <h2 className="section-title">Old payments that cannot be matched to one fee ({orphans.length})</h2>
                                        <p className="mt-0.5 text-xs text-neutral-500">
                                            Active payments with no link to a fee record that the system cannot place on exactly one fee. They are not counted in any "Ledger paid" above.
                                        </p>
                                    </div>
                                </div>
                                {orphans.length === 0 ? (
                                    <EmptyState title="No unmatched payments" className="!py-8" />
                                ) : (
                                    <div className="table-wrap rounded-none border-0 p-3 sm:max-h-[28rem] sm:overflow-y-auto sm:p-0">
                                        <table className="data-table table-stack">
                                            <thead>
                                                <tr>
                                                    <th>Receipt</th>
                                                    <th>Student</th>
                                                    <th>Fee on receipt</th>
                                                    <th>Branch / Year</th>
                                                    <th className="num">Amount</th>
                                                    <th>Why unmatched</th>
                                                    <th>Possible fee records</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {orphans.map((p) => (
                                                    <tr key={p.payment_id}>
                                                        <td data-label="Receipt" data-primary>
                                                            <span className="font-mono">{p.receipt_no || '—'}</span>
                                                            <div className="text-xs font-normal text-neutral-500">Payment id {p.payment_id}</div>
                                                        </td>
                                                        <td data-label="Student">Student #{p.student_id}</td>
                                                        <td data-label="Fee on receipt">
                                                            {[p.fee_type, p.installment_name].filter(Boolean).join(' · ') || '-'}
                                                        </td>
                                                        <td data-label="Branch / Year">{[p.branch, p.academic_year].filter(Boolean).join(' · ') || '-'}</td>
                                                        <td data-label="Amount" className="num font-medium">{formatCurrencyINR(p.amount_paid)}</td>
                                                        <td data-label="Why unmatched">
                                                            <span className="badge badge-warning whitespace-normal text-left" title={p.classification}>
                                                                {CLASSIFICATION_LABELS[p.classification] || p.classification}
                                                            </span>
                                                        </td>
                                                        <td data-label="Possible fee records" className="break-all text-xs">
                                                            {p.candidate_student_fee_ids && p.candidate_student_fee_ids.length > 0
                                                                ? p.candidate_student_fee_ids.map(id => `#${id}`).join(', ')
                                                                : 'None'}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* =========================== CORRECTIONS =========================== */}
            {activeTab === 'corrections' && (
                <div className="space-y-4">
                    <Alert tone="info">
                        A proposed correction changes nothing until it is approved. The person who proposed a correction cannot approve it; the server enforces this.
                    </Alert>

                    {actionError && (
                        <Alert tone="danger" title="Not done" onDismiss={() => setActionError('')}>{actionError}</Alert>
                    )}

                    <div className="card flex flex-col gap-3 p-3 sm:flex-row sm:items-end sm:justify-between sm:p-4">
                        <div role="group" aria-labelledby="fra-status-label">
                            <span id="fra-status-label" className="label">Status</span>
                            <div className="flex flex-wrap gap-2">
                                {(['PROPOSED', 'APPROVED', 'REJECTED', 'All'] as AdjustmentStatusFilter[]).map((s) => (
                                    <button
                                        key={s}
                                        type="button"
                                        aria-pressed={adjStatus === s}
                                        onClick={() => setAdjStatus(s)}
                                        className={`btn btn-sm ${adjStatus === s ? 'btn-primary' : 'btn-secondary'}`}
                                    >
                                        {s === 'PROPOSED' ? 'Awaiting approval' : s === 'APPROVED' ? 'Approved' : s === 'REJECTED' ? 'Rejected' : 'All'}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <button type="button" className="btn btn-secondary" onClick={() => fetchAdjustments()} disabled={adjLoading}>
                            <RefreshCw className={`h-4 w-4 ${adjLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                            Refresh
                        </button>
                    </div>

                    <div className="card overflow-hidden">
                        {adjLoading ? (
                            <LoadingState label="Loading corrections..." />
                        ) : adjError || !adjLoaded ? (
                            <ErrorState title="Could not load the corrections" description={adjError} onRetry={() => fetchAdjustments()} />
                        ) : adjustments.length === 0 ? (
                            <EmptyState
                                title={adjStatus === 'PROPOSED' ? 'No corrections are awaiting approval' : 'No corrections found'}
                                description="Corrections are proposed from the Audit tab."
                            />
                        ) : (
                            <div className="table-wrap rounded-none border-0 p-3 sm:p-0">
                                <table className="data-table table-stack">
                                    <thead>
                                        <tr>
                                            <th>Correction</th>
                                            <th>Fee record</th>
                                            <th>Change</th>
                                            <th>Reason / Evidence</th>
                                            <th>Status</th>
                                            <th>Who / When</th>
                                            <th className="actions">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {adjustments.map((a) => {
                                            const view = statusView(a.approval_status);
                                            const known = itemByFeeId.get(a.student_fee_id);
                                            const mine = myUserId !== undefined && a.proposed_by !== null && Number(a.proposed_by) === Number(myUserId);
                                            const busy = actionId === a.id;
                                            return (
                                                <tr key={a.id}>
                                                    <td data-label="Correction" data-primary>
                                                        <span className="font-semibold">#{a.id}</span>
                                                        <div className="text-xs font-normal text-neutral-500">{SCOPE_LABELS[a.adjustment_scope] || a.adjustment_scope}</div>
                                                    </td>
                                                    <td data-label="Fee record">
                                                        <div>{known ? known.student_name : `Student #${a.student_id}`}</div>
                                                        <div className="text-xs text-neutral-500">
                                                            {known ? `${[known.admission_no, known.fee_type, known.installment_name].filter(Boolean).join(' · ')} · ` : ''}
                                                            record #{a.student_fee_id}{a.academic_year ? ` · ${a.academic_year}` : ''}
                                                        </div>
                                                    </td>
                                                    <td data-label="Change">
                                                        <div className="text-sm">Paid {signed(a.delta_paid_amount)}</div>
                                                        <div className="text-sm">Concession {signed(a.delta_concession)}</div>
                                                        {a.approval_status === 'APPROVED' && (
                                                            <div className="mt-1 space-y-0.5 text-xs text-neutral-600">
                                                                <div>Paid: {formatCurrencyINR(a.old_paid_amount)} → {formatCurrencyINR(a.new_paid_amount)}</div>
                                                                <div>Concession: {formatCurrencyINR(a.old_concession)} → {formatCurrencyINR(a.new_concession)}</div>
                                                                <div>Due: {formatCurrencyINR(a.old_due_amount)} → {formatCurrencyINR(a.new_due_amount)}</div>
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td data-label="Reason / Evidence" className="sm:max-w-xs">
                                                        <div className="break-words">{a.reason}</div>
                                                        <div className="break-words text-xs text-neutral-500">Evidence: {a.evidence_reference}</div>
                                                        {a.approval_status === 'REJECTED' && a.rejection_reason && (
                                                            <div className="mt-1 break-words text-xs text-danger-700">Rejected because: {a.rejection_reason}</div>
                                                        )}
                                                    </td>
                                                    <td data-label="Status">
                                                        <Badge tone={view.tone} dot>{view.label}</Badge>
                                                    </td>
                                                    <td data-label="Who / When" className="text-xs text-neutral-600">
                                                        <div>
                                                            Proposed by {mine ? 'you' : (a.proposed_by !== null ? `user #${a.proposed_by}` : 'unknown')}
                                                            {a.proposed_at ? ` · ${formatStamp(a.proposed_at)}` : ''}
                                                        </div>
                                                        {a.approval_status === 'APPROVED' && (
                                                            <div>
                                                                Approved by {a.approved_by !== null ? `user #${a.approved_by}` : 'unknown'}
                                                                {a.approved_at ? ` · ${formatStamp(a.approved_at)}` : ''}
                                                            </div>
                                                        )}
                                                        {a.approval_status === 'REJECTED' && a.approved_at && (
                                                            <div>Rejected · {formatStamp(a.approved_at)}</div>
                                                        )}
                                                    </td>
                                                    <td className="actions">
                                                        {a.approval_status !== 'PROPOSED' ? (
                                                            <span className="text-xs text-neutral-400">Decided</span>
                                                        ) : !canWrite ? (
                                                            <span className="text-xs text-neutral-400">View only</span>
                                                        ) : (
                                                            <div className="flex flex-col items-end gap-1">
                                                                <div className="flex flex-wrap justify-end gap-1.5">
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-success btn-sm"
                                                                        disabled={mine || actionId !== null}
                                                                        title={mine ? 'You proposed this correction, so another user must approve it' : undefined}
                                                                        onClick={() => approve(a)}
                                                                    >
                                                                        {busy ? 'Working...' : 'Approve'}
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-danger-outline btn-sm"
                                                                        disabled={actionId !== null}
                                                                        onClick={() => { setRejectTarget(a); setRejectReason(''); setRejectError(''); }}
                                                                    >
                                                                        Reject
                                                                    </button>
                                                                </div>
                                                                {mine && (
                                                                    <span className="text-[11px] text-neutral-500">You proposed this: another user must approve it.</span>
                                                                )}
                                                            </div>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ========================== PROPOSE DIALOG ========================== */}
            <Modal
                open={Boolean(proposeTarget)}
                onClose={() => { if (!proposing) setProposeTarget(null); }}
                title="Propose a correction"
                description={proposeTarget ? `${proposeTarget.student_name || `Student #${proposeTarget.student_id}`} · ${proposeTarget.fee_type} · ${proposeTarget.installment_name} · record #${proposeTarget.student_fee_id}` : undefined}
                size="lg"
                closeOnBackdrop={false}
                footer={
                    <>
                        <button type="button" className="btn btn-secondary" onClick={() => setProposeTarget(null)} disabled={proposing}>Cancel</button>
                        <button type="button" className="btn btn-primary" onClick={submitProposal} disabled={proposing}>
                            {proposing ? 'Recording...' : 'Record proposal'}
                        </button>
                    </>
                }
            >
                {proposeTarget && (
                    <div className="space-y-4">
                        <Alert tone="warning">
                            Recording a proposal does not change any balance. It is applied only when a different user approves it.
                        </Alert>

                        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm sm:grid-cols-3">
                            <div><dt className="text-xs text-neutral-500">Fee</dt><dd className="font-medium">{formatCurrencyINR(proposeTarget.gross_fee)}</dd></div>
                            <div><dt className="text-xs text-neutral-500">Stored concession</dt><dd className="font-medium">{formatCurrencyINR(proposeTarget.stored_concession)}</dd></div>
                            <div><dt className="text-xs text-neutral-500">Stored paid</dt><dd className="font-medium">{formatCurrencyINR(proposeTarget.stored_paid_amount)}</dd></div>
                            <div><dt className="text-xs text-neutral-500">Ledger paid</dt><dd className="font-medium">{formatCurrencyINR(proposeTarget.ledger_active_paid)}</dd></div>
                            <div><dt className="text-xs text-neutral-500">Approved corrections</dt><dd className="font-medium">{signed(proposeTarget.approved_paid_adjustments)}</dd></div>
                            <div><dt className="text-xs text-neutral-500">Stored / calculated due</dt><dd className="font-medium">{formatCurrencyINR(proposeTarget.stored_due_amount)} / {formatCurrencyINR(proposeTarget.calculated_due_amount)}</dd></div>
                        </dl>

                        {proposeTarget.pending_adjustment_ids.length > 0 && (
                            <Alert tone="warning">
                                This fee record already has a correction awaiting approval (#{proposeTarget.pending_adjustment_ids.join(', #')}).
                            </Alert>
                        )}

                        <div>
                            <label htmlFor="fra-scope" className="label label-required">What to correct</label>
                            <select id="fra-scope" className="select" value={scope} onChange={(e) => setScope(e.target.value as AdjustmentScope)} disabled={proposing}>
                                <option value="PAID_BALANCE">Paid balance</option>
                                <option value="CONCESSION">Concession</option>
                                <option value="BOTH">Paid balance and concession</option>
                            </select>
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            {scope !== 'CONCESSION' && (
                                <div>
                                    <label htmlFor="fra-delta-paid" className="label">Change to paid amount (₹)</label>
                                    <input
                                        id="fra-delta-paid"
                                        type="text"
                                        inputMode="decimal"
                                        className="input"
                                        placeholder="0"
                                        value={deltaPaid}
                                        onChange={(e) => setDeltaPaid(e.target.value)}
                                        disabled={proposing}
                                    />
                                    <p className="field-hint">
                                        Use a minus sign to reduce. On approval the paid amount is recalculated from the active ledger payments and approved corrections, then this change is added. Leave 0 to only recalculate.
                                    </p>
                                </div>
                            )}
                            {scope !== 'PAID_BALANCE' && (
                                <div>
                                    <label htmlFor="fra-delta-conc" className="label">Change to concession (₹)</label>
                                    <input
                                        id="fra-delta-conc"
                                        type="text"
                                        inputMode="decimal"
                                        className="input"
                                        placeholder="0"
                                        value={deltaConcession}
                                        onChange={(e) => setDeltaConcession(e.target.value)}
                                        disabled={proposing}
                                    />
                                    <p className="field-hint">Use a minus sign to reduce. The concession can never be negative or more than the fee.</p>
                                </div>
                            )}
                        </div>

                        <div>
                            <label htmlFor="fra-reason" className="label label-required">Reason</label>
                            <textarea
                                id="fra-reason"
                                className="textarea"
                                rows={2}
                                maxLength={500}
                                value={reason}
                                onChange={(e) => setReason(e.target.value)}
                                disabled={proposing}
                            />
                        </div>
                        <div>
                            <label htmlFor="fra-evidence" className="label label-required">Evidence reference</label>
                            <input
                                id="fra-evidence"
                                type="text"
                                className="input"
                                maxLength={255}
                                placeholder="Receipt number, bank reference, approval note..."
                                value={evidence}
                                onChange={(e) => setEvidence(e.target.value)}
                                disabled={proposing}
                            />
                        </div>

                        {proposeError && <Alert tone="danger">{proposeError}</Alert>}
                    </div>
                )}
            </Modal>

            {/* ========================== REJECT DIALOG ========================== */}
            <Modal
                open={Boolean(rejectTarget)}
                onClose={() => { if (actionId === null) setRejectTarget(null); }}
                title={rejectTarget ? `Reject correction #${rejectTarget.id}` : ''}
                description="Rejecting leaves the fee balance unchanged."
                size="md"
                footer={
                    <>
                        <button type="button" className="btn btn-secondary" onClick={() => setRejectTarget(null)} disabled={actionId !== null}>Cancel</button>
                        <button type="button" className="btn btn-danger" onClick={submitReject} disabled={actionId !== null}>
                            {actionId !== null ? 'Rejecting...' : 'Reject correction'}
                        </button>
                    </>
                }
            >
                <div className="space-y-3">
                    <div>
                        <label htmlFor="fra-reject-reason" className="label label-required">Rejection reason</label>
                        <textarea
                            id="fra-reject-reason"
                            className="textarea"
                            rows={3}
                            maxLength={500}
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            disabled={actionId !== null}
                        />
                    </div>
                    {rejectError && <Alert tone="danger">{rejectError}</Alert>}
                </div>
            </Modal>
        </div>
    );
};

export default FeeReconciliationAudit;
