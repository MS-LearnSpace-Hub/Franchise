import React, { useState, useEffect, useMemo, useRef } from 'react';
import api from '../api';
import { Alert, Badge, EmptyState, ErrorState, LoadingState, Modal, StatusBadge, Tabs } from '../ui';
import { formatCurrencyINR, getApiErrorMessage } from '../utils/feeCalculations';

type ReportTab = 'students' | 'requests';
type RequestStatusFilter = 'All' | 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';

interface ConcessionRequestRow {
    id: number;
    student_id: number;
    student_name: string;
    admission_no: string;
    class: string;
    section: string;
    branch: string;
    branch_id?: number | null;
    student_fee_id: number;
    fee_type_name: string;
    installment: string;
    academic_year: string;
    concession_title: string;
    requested_amount: number;
    approved_amount: number | null;
    status: string;
    remarks?: string | null;
    rejection_reason?: string | null;
    requested_by_name?: string | null;
    requested_at?: string | null;
    approved_by_name?: string | null;
    approved_at?: string | null;
    cancelled_by_name?: string | null;
    cancelled_at?: string | null;
    cancel_reason?: string | null;
    is_legacy: boolean;
}

interface ConcessionStudentRow {
    student_id: number;
    student_name: string;
    admission_no: string;
    class: string;
    section: string;
    branch: string;
    contact?: string;
    total_gross: number;
    total_concession: number;
    total_paid: number;
    net_payable?: number;
    stored_due_amount?: number;
    calculated_due_amount?: number;
    has_balance_discrepancy?: boolean;
    has_concession_overflow?: boolean;
    father_name?: string;
    phone?: string;
    assigned_by?: string;
    fee_type_name?: string;
    request_count?: number;
    pending_request_count?: number;
    pending_request_amount?: number;
    approved_request_amount?: number;
    concession_requests?: ConcessionRequestRow[];
}

interface RequestSummary {
    total: number;
    pending_count: number;
    approved_count: number;
    rejected_count: number;
    cancelled_count: number;
    pending_amount: number;
    approved_amount: number;
}

const OFFLINE = 'Could not reach the server. Check your connection and try again.';
const errText = (err: any, fallback: string) => (err?.response ? getApiErrorMessage(err, fallback) : OFFLINE);

const STATUS_FILTERS: RequestStatusFilter[] = ['All', 'Pending', 'Approved', 'Rejected', 'Cancelled'];

const formatStamp = (value?: string | null): string => {
    if (!value) return '';
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

const LegacyMarker: React.FC = () => (
    <span
        className="badge badge-neutral whitespace-normal text-left"
        title="This concession was given before the approval workflow existed. It was recorded as a request afterwards and was not reviewed by an approver."
    >
        Before approval workflow
    </span>
);

/** Who did what to a request, in plain lines. */
const RequestTrail: React.FC<{ r: ConcessionRequestRow }> = ({ r }) => (
    <div className="space-y-0.5 text-xs text-neutral-600">
        {(r.requested_by_name || r.requested_at) && (
            <div>Requested{r.requested_by_name ? ` by ${r.requested_by_name}` : ''}{r.requested_at ? ` on ${formatStamp(r.requested_at)}` : ''}</div>
        )}
        {r.status === 'Approved' && (r.approved_by_name || r.approved_at) && (
            <div>Approved{r.approved_by_name ? ` by ${r.approved_by_name}` : ''}{r.approved_at ? ` on ${formatStamp(r.approved_at)}` : ''}</div>
        )}
        {r.status === 'Rejected' && (
            <div>
                Rejected{r.approved_by_name ? ` by ${r.approved_by_name}` : ''}{r.approved_at ? ` on ${formatStamp(r.approved_at)}` : ''}
                {r.rejection_reason ? <span className="break-words"> — {r.rejection_reason}</span> : null}
            </div>
        )}
        {r.status === 'Cancelled' && (
            <div>
                Cancelled{r.cancelled_by_name ? ` by ${r.cancelled_by_name}` : ''}{r.cancelled_at ? ` on ${formatStamp(r.cancelled_at)}` : ''}
                {r.cancel_reason ? <span className="break-words"> — {r.cancel_reason}</span> : null}
            </div>
        )}
        {r.remarks && <div className="break-words text-neutral-500">Remarks: {r.remarks}</div>}
    </div>
);

const RequestsTable: React.FC<{ rows: ConcessionRequestRow[]; showStudent: boolean }> = ({ rows, showStudent }) => (
    <div className="table-wrap">
        <table className="data-table table-stack">
            <thead>
                <tr>
                    {showStudent && <th>Student</th>}
                    <th>Fee / Installment</th>
                    <th>Concession</th>
                    <th className="num">Requested</th>
                    <th className="num">Approved</th>
                    <th>Status</th>
                    <th>History</th>
                </tr>
            </thead>
            <tbody>
                {rows.map((r) => (
                    <tr key={r.id}>
                        {showStudent && (
                            <td data-label="Student" data-primary>
                                <div className="font-medium text-neutral-900">{r.student_name || '-'}</div>
                                <div className="text-xs font-normal text-neutral-500">
                                    {[r.admission_no, `${r.class || ''} ${r.section || ''}`.trim(), r.branch].filter(Boolean).join(' · ')}
                                </div>
                            </td>
                        )}
                        <td data-label="Fee / Installment" {...(!showStudent ? { 'data-primary': true } : {})}>
                            <div>{r.fee_type_name}</div>
                            <div className="text-xs text-neutral-500">{r.installment}</div>
                        </td>
                        <td data-label="Concession">{r.concession_title || '-'}</td>
                        <td data-label="Requested" className="num font-medium">{formatCurrencyINR(r.requested_amount)}</td>
                        <td data-label="Approved" className="num font-medium text-accent-700">
                            {r.status === 'Approved' ? formatCurrencyINR(r.approved_amount) : <span className="font-normal text-neutral-400">Not approved</span>}
                        </td>
                        <td data-label="Status">
                            <div className="flex flex-col items-end gap-1 sm:items-start">
                                <StatusBadge status={r.status} />
                                {r.is_legacy && <LegacyMarker />}
                            </div>
                        </td>
                        <td data-label="History"><RequestTrail r={r} /></td>
                    </tr>
                ))}
            </tbody>
        </table>
    </div>
);

const FeeConcessionReport: React.FC = () => {
    const [activeTab, setActiveTab] = useState<ReportTab>('students');
    const [concessions, setConcessions] = useState<ConcessionStudentRow[]>([]);
    const [requests, setRequests] = useState<ConcessionRequestRow[]>([]);
    const [summary, setSummary] = useState<RequestSummary | null>(null);
    const [statusFilter, setStatusFilter] = useState<RequestStatusFilter>('All');
    const [search, setSearch] = useState('');
    const [loading, setLoading] = useState(true);
    const [loaded, setLoaded] = useState(false);
    const [error, setError] = useState('');

    const [selectedStudent, setSelectedStudent] = useState<ConcessionStudentRow | null>(null);
    const [details, setDetails] = useState<any[]>([]);
    const [detailRequests, setDetailRequests] = useState<ConcessionRequestRow[]>([]);
    const [loadingDetails, setLoadingDetails] = useState(false);
    const [detailsError, setDetailsError] = useState('');
    const detailSeq = useRef(0);

    useEffect(() => {
        fetchReport();
    }, []);

    const fetchReport = async () => {
        try {
            setLoading(true);
            setError('');
            // The status filter is applied on screen so the summary always covers every request of the year.
            const res = await api.get('/reports/fees/concession-report');
            if (!res.data || !Array.isArray(res.data.concessions)) {
                throw { response: { data: { error: 'Unexpected response from the server.' } } };
            }
            setConcessions(res.data.concessions);
            setRequests(Array.isArray(res.data.concession_requests) ? res.data.concession_requests : []);
            setSummary(res.data.request_summary || null);
            setLoaded(true);
        } catch (err: any) {
            setConcessions([]);
            setRequests([]);
            setSummary(null);
            setLoaded(false);
            setError(errText(err, 'Failed to load report'));
        } finally {
            setLoading(false);
        }
    };

    const handleViewDetails = async (student: ConcessionStudentRow) => {
        const seq = ++detailSeq.current;
        setSelectedStudent(student);
        setDetails([]);
        setDetailRequests([]);
        setDetailsError('');
        try {
            setLoadingDetails(true);
            const res = await api.get(`/reports/fees/concession-details/${student.student_id}`);
            if (seq !== detailSeq.current) return;
            setDetails(Array.isArray(res.data?.details) ? res.data.details : []);
            setDetailRequests(Array.isArray(res.data?.concession_requests) ? res.data.concession_requests : []);
        } catch (err: any) {
            if (seq !== detailSeq.current) return;
            setDetailsError(errText(err, 'Failed to load details'));
        } finally {
            if (seq === detailSeq.current) setLoadingDetails(false);
        }
    };

    const term = search.trim().toLowerCase();

    const filteredConcessions = useMemo(() => {
        if (!term) return concessions;
        return concessions.filter(c =>
            (c.student_name || '').toLowerCase().includes(term) ||
            (c.admission_no || '').toLowerCase().includes(term)
        );
    }, [concessions, term]);

    const filteredRequests = useMemo(() => {
        return requests.filter(r => {
            if (statusFilter !== 'All' && r.status !== statusFilter) return false;
            if (!term) return true;
            return (r.student_name || '').toLowerCase().includes(term) ||
                (r.admission_no || '').toLowerCase().includes(term) ||
                (r.concession_title || '').toLowerCase().includes(term);
        });
    }, [requests, statusFilter, term]);

    const legacyCount = useMemo(() => requests.filter(r => r.is_legacy).length, [requests]);
    const anomalyCount = useMemo(
        () => concessions.filter(c => c.has_balance_discrepancy || c.has_concession_overflow).length,
        [concessions]
    );

    const totals = useMemo(() => ({
        gross: filteredConcessions.reduce((s, c) => s + (Number(c.total_gross) || 0), 0),
        concession: filteredConcessions.reduce((s, c) => s + (Number(c.total_concession) || 0), 0),
        paid: filteredConcessions.reduce((s, c) => s + (Number(c.total_paid) || 0), 0),
        due: filteredConcessions.reduce((s, c) => s + (Number(c.calculated_due_amount) || 0), 0),
    }), [filteredConcessions]);

    const statusCount = (s: RequestStatusFilter): number | undefined => {
        if (!summary) return undefined;
        if (s === 'All') return summary.total;
        if (s === 'Pending') return summary.pending_count;
        if (s === 'Approved') return summary.approved_count;
        if (s === 'Rejected') return summary.rejected_count;
        return summary.cancelled_count;
    };

    return (
        <div className="space-y-4">
            <div className="page-header">
                <div className="flex min-w-0 items-center gap-3">
                    <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700 sm:flex" aria-hidden="true">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v13m0-13V6a2 2 0 112 2h-2zm0 0V5.5A2.5 2.5 0 109.5 8H12zm-7 4h14M5 12a2 2 0 110-4h14a2 2 0 110 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
                        </svg>
                    </span>
                    <div className="min-w-0">
                        <h1 className="page-title truncate">Fee Concession Report</h1>
                        <p className="page-subtitle">Students with fee concessions, what they have paid, and the concession requests behind them</p>
                    </div>
                </div>
                <button type="button" onClick={fetchReport} disabled={loading} className="btn btn-secondary btn-sm">
                    Refresh
                </button>
            </div>

            {loading ? (
                <div className="card"><LoadingState label="Loading report..." /></div>
            ) : error || !loaded ? (
                <div className="card">
                    <ErrorState title="Could not load the concession report" description={error} onRetry={fetchReport} />
                </div>
            ) : (
                <>
                    {/* Request summary */}
                    {summary && (
                        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                            <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-xs">
                                <p className="kpi-label">Requests</p>
                                <p className="kpi-value mt-1">{summary.total}</p>
                                <p className="mt-1 text-xs text-neutral-500">This academic year</p>
                            </div>
                            <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-xs">
                                <p className="kpi-label">Pending</p>
                                <p className="kpi-value mt-1 !text-warning-700">{summary.pending_count}</p>
                                <p className="mt-1 break-words text-xs text-neutral-500">{formatCurrencyINR(summary.pending_amount)} requested</p>
                            </div>
                            <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-xs">
                                <p className="kpi-label">Approved</p>
                                <p className="kpi-value mt-1 !text-accent-700">{summary.approved_count}</p>
                                <p className="mt-1 break-words text-xs text-neutral-500">{formatCurrencyINR(summary.approved_amount)} approved</p>
                            </div>
                            <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-xs">
                                <p className="kpi-label">Rejected</p>
                                <p className="kpi-value mt-1 !text-danger-600">{summary.rejected_count}</p>
                            </div>
                            <div className="col-span-2 min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-xs lg:col-span-1">
                                <p className="kpi-label">Cancelled</p>
                                <p className="kpi-value mt-1">{summary.cancelled_count}</p>
                            </div>
                        </div>
                    )}

                    <Tabs<ReportTab>
                        ariaLabel="Concession report views"
                        value={activeTab}
                        onChange={setActiveTab}
                        items={[
                            { id: 'students', label: 'Students with concession', count: concessions.length },
                            { id: 'requests', label: 'Concession requests', count: requests.length },
                        ]}
                    />

                    <div className="card flex flex-col gap-3 p-3 sm:flex-row sm:items-end sm:p-4">
                        <div className="min-w-0 flex-1">
                            <label htmlFor="fcr-search" className="label">Search</label>
                            <input
                                id="fcr-search"
                                type="search"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder={activeTab === 'students' ? 'Student name or admission no' : 'Student, admission no or concession'}
                                className="input"
                            />
                        </div>
                        {activeTab === 'requests' && (
                            <div role="group" aria-labelledby="fcr-status-label">
                                <span id="fcr-status-label" className="label">Request status</span>
                                <div className="flex flex-wrap gap-2">
                                    {STATUS_FILTERS.map((s) => {
                                        const count = statusCount(s);
                                        return (
                                            <button
                                                key={s}
                                                type="button"
                                                aria-pressed={statusFilter === s}
                                                onClick={() => setStatusFilter(s)}
                                                className={`btn btn-sm ${statusFilter === s ? 'btn-primary' : 'btn-secondary'}`}
                                            >
                                                {s}{typeof count === 'number' ? ` (${count})` : ''}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </div>

                    {activeTab === 'students' && (
                        <>
                            {anomalyCount > 0 && (
                                <Alert tone="warning">
                                    {anomalyCount} student{anomalyCount === 1 ? '' : 's'} {anomalyCount === 1 ? 'has' : 'have'} a balance that needs review
                                    (stored due differs from fee − concession − paid, or the concession is larger than the fee). They are marked in the list.
                                </Alert>
                            )}
                            {filteredConcessions.length === 0 ? (
                                <div className="card">
                                    <EmptyState
                                        title={concessions.length === 0 ? 'No concessions found' : 'No students match the search'}
                                        className="!py-8"
                                    />
                                </div>
                            ) : (
                                <div className="table-wrap">
                                    <table className="data-table table-stack">
                                        <thead>
                                            <tr>
                                                <th>Student</th>
                                                <th>Class</th>
                                                <th>Concession On</th>
                                                <th>Assigned By</th>
                                                <th className="num">Total Fee</th>
                                                <th className="num">Concession</th>
                                                <th className="num">Paid</th>
                                                <th className="num">Due</th>
                                                <th>Requests</th>
                                                <th className="actions">Action</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {filteredConcessions.map((c) => (
                                                <tr key={c.student_id}>
                                                    <td data-label="Student" data-primary>
                                                        <div className="font-medium text-neutral-900">{c.student_name}</div>
                                                        <div className="text-xs font-normal text-neutral-500">
                                                            {[c.admission_no, c.branch].filter(Boolean).join(' · ')}
                                                        </div>
                                                    </td>
                                                    <td data-label="Class" className="whitespace-nowrap">{c.class} {c.section}</td>
                                                    <td data-label="Concession On">{c.fee_type_name || '-'}</td>
                                                    <td data-label="Assigned By">{c.assigned_by || '-'}</td>
                                                    <td data-label="Total Fee" className="num font-medium">{formatCurrencyINR(c.total_gross)}</td>
                                                    <td data-label="Concession" className="num font-medium text-accent-700">
                                                        {formatCurrencyINR(c.total_concession)}
                                                        {c.has_concession_overflow && (
                                                            <div className="mt-0.5"><Badge tone="danger">More than fee</Badge></div>
                                                        )}
                                                    </td>
                                                    <td data-label="Paid" className="num font-medium text-primary-700">{formatCurrencyINR(c.total_paid)}</td>
                                                    <td data-label="Due" className="num font-medium text-danger-600">
                                                        {formatCurrencyINR(c.calculated_due_amount)}
                                                        {c.has_balance_discrepancy && (
                                                            <div className="mt-0.5 text-[11px] font-medium text-warning-800" title="Stored due amount differs from fee − concession − paid">
                                                                Mismatch · stored {formatCurrencyINR(c.stored_due_amount)}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td data-label="Requests">
                                                        {(c.request_count || 0) === 0 ? (
                                                            <span className="text-xs text-neutral-500">No request on record</span>
                                                        ) : (
                                                            <div className="flex flex-col items-end gap-1 sm:items-start">
                                                                <span className="text-xs">{c.request_count} request{c.request_count === 1 ? '' : 's'}</span>
                                                                {(c.pending_request_count || 0) > 0 && (
                                                                    <Badge tone="warning">
                                                                        {c.pending_request_count} pending · {formatCurrencyINR(c.pending_request_amount)}
                                                                    </Badge>
                                                                )}
                                                                {(c.concession_requests || []).some(r => r.is_legacy) && <LegacyMarker />}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="actions">
                                                        <button
                                                            onClick={() => handleViewDetails(c)}
                                                            className="btn btn-secondary btn-sm"
                                                        >
                                                            View
                                                        </button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                        <tfoot>
                                            <tr>
                                                <td colSpan={4} className="text-right">Total ({filteredConcessions.length} students):</td>
                                                <td data-label="Total Fee" className="num">{formatCurrencyINR(totals.gross)}</td>
                                                <td data-label="Concession" className="num text-accent-700">{formatCurrencyINR(totals.concession)}</td>
                                                <td data-label="Paid" className="num text-primary-700">{formatCurrencyINR(totals.paid)}</td>
                                                <td data-label="Due" className="num text-danger-600">{formatCurrencyINR(totals.due)}</td>
                                                <td colSpan={2} />
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>
                            )}
                        </>
                    )}

                    {activeTab === 'requests' && (
                        <>
                            {legacyCount > 0 && (
                                <Alert tone="info">
                                    {legacyCount} request{legacyCount === 1 ? ' is' : 's are'} marked "Before approval workflow": the concession was given before
                                    requests had to be approved, so no approver reviewed it.
                                </Alert>
                            )}
                            {filteredRequests.length === 0 ? (
                                <div className="card">
                                    <EmptyState
                                        title={requests.length === 0 ? 'No concession requests this year' : 'No requests match the filter'}
                                        className="!py-8"
                                    />
                                </div>
                            ) : (
                                <RequestsTable rows={filteredRequests} showStudent />
                            )}
                        </>
                    )}
                </>
            )}

            {/* Modal for Details */}
            {selectedStudent && (
                <Modal
                    open
                    onClose={() => setSelectedStudent(null)}
                    title="Concession Details"
                    description={<>{selectedStudent.student_name} ({selectedStudent.admission_no})</>}
                    size="xl"
                >
                    {loadingDetails ? (
                        <LoadingState label="Loading details..." />
                    ) : detailsError ? (
                        <ErrorState
                            title="Could not load the details"
                            description={detailsError}
                            onRetry={() => handleViewDetails(selectedStudent)}
                        />
                    ) : (
                        <div className="space-y-5">
                            <div>
                                <h3 className="section-title mb-2">Fees with a concession</h3>
                                {details.length === 0 ? (
                                    <EmptyState title="No details found" className="!py-6" />
                                ) : (
                                    <div className="table-wrap">
                                        <table className="data-table table-stack">
                                            <thead>
                                                <tr>
                                                    <th>Installment</th>
                                                    <th>Fee Type</th>
                                                    <th className="num">Total Fee</th>
                                                    <th className="num">Concession</th>
                                                    <th className="num">Paid</th>
                                                    <th className="num">Due</th>
                                                    <th>Status</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {details.map((d, idx) => (
                                                    <tr key={d.student_fee_id ?? idx}>
                                                        <td data-label="Installment" data-primary>{d.installment}</td>
                                                        <td data-label="Fee Type" className="text-neutral-600">{d.fee_type || '-'}</td>
                                                        <td data-label="Total Fee" className="num font-medium">{formatCurrencyINR(d.total_fee)}</td>
                                                        <td data-label="Concession" className="num font-medium text-accent-700">
                                                            {formatCurrencyINR(d.concession)}
                                                            {d.has_concession_overflow && <div className="mt-0.5"><Badge tone="danger">More than fee</Badge></div>}
                                                        </td>
                                                        <td data-label="Paid" className="num font-medium text-primary-700">{formatCurrencyINR(d.paid)}</td>
                                                        <td data-label="Due" className="num font-medium text-danger-600">
                                                            {formatCurrencyINR(d.calculated_due_amount)}
                                                            {d.has_balance_discrepancy && (
                                                                <div className="mt-0.5 text-[11px] font-medium text-warning-800">
                                                                    Mismatch · stored {formatCurrencyINR(d.stored_due_amount)}
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td data-label="Status">
                                                            <div className="flex flex-col items-end gap-1 sm:items-start">
                                                                <span className={`badge badge-dot ${d.status === 'Paid' ? 'badge-success' :
                                                                    d.status === 'Partially Paid' ? 'badge-warning' :
                                                                        'badge-danger'
                                                                    }`}>
                                                                    {d.status || 'Unpaid'}
                                                                </span>
                                                                {d.settlement_reason && d.settlement_reason !== d.status && (
                                                                    <span className="text-xs text-neutral-500">{d.settlement_reason}</span>
                                                                )}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>

                            <div>
                                <h3 className="section-title mb-2">Concession requests ({detailRequests.length})</h3>
                                {detailRequests.length === 0 ? (
                                    <p className="text-sm text-neutral-500">No concession request is on record for this student this year.</p>
                                ) : (
                                    <RequestsTable rows={detailRequests} showStudent={false} />
                                )}
                            </div>
                        </div>
                    )}
                </Modal>
            )}
        </div>
    );
};

export default FeeConcessionReport;
