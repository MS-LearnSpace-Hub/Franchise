import React, { useState, useEffect, useRef } from 'react';
import api from '../api';
import { AlertCircle, AlertTriangle, CalendarClock, CheckCircle2, RefreshCw } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState, PageHeader, confirmDialog } from '../ui';
import { useAuth } from '../contexts/AuthContext';
import { getApiErrorMessage } from '../utils/feeCalculations';

const PERMISSION = 'fees.fee.update-rebate-date';

interface Installment {
    id: number;
    installment_no: number;
    title: string;
    start_date: string;
    end_date: string;
    last_pay_date: string;
    is_admission: boolean;
    description?: string;
    fee_type_id?: number | null;
    fee_type_name?: string;
    branch?: string;
    location?: string;
    academic_year?: string;
}

interface CurrentRebate {
    installment_title: string;
    current_due_date: string | null;
    has_mixed_dates: boolean;
    student_count: number;
}

const OFFLINE = 'Could not reach the server. Check your connection and try again.';
const errText = (err: any, fallback: string) => (err?.response ? getApiErrorMessage(err, fallback) : OFFLINE);

const formatDate = (value?: string | null): string => {
    if (!value) return '-';
    // Date-only strings are shown as written (no time-zone shift).
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString('en-GB');
};

const UpdateRebateDate: React.FC = () => {
    const { hasPermission } = useAuth();
    const canSave = hasPermission(PERMISSION, 'write');

    const [installments, setInstallments] = useState<Installment[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [error, setError] = useState('');
    const [successMessage, setSuccessMessage] = useState('');
    const [newDates, setNewDates] = useState<Record<number, string>>({});
    const [savingId, setSavingId] = useState<number | null>(null);

    const [currentRebates, setCurrentRebates] = useState<Record<string, CurrentRebate>>({});
    const [rebatesLoaded, setRebatesLoaded] = useState(false);
    const [rebatesError, setRebatesError] = useState('');
    const loadSeq = useRef(0);

    const branch = localStorage.getItem('currentBranch') || 'All';
    const academicYear = localStorage.getItem('academicYear') || '';
    const branchLabel = branch === 'All' ? 'all branches you can access' : branch;

    useEffect(() => {
        loadAll();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [branch, academicYear]);

    const fetchCurrentRebates = async (seq: number) => {
        setRebatesError('');
        try {
            const response = await api.get('/current-rebate-dates', { params: { branch } });
            if (seq !== loadSeq.current) return;
            const rows = response.data?.rebate_dates;
            if (!Array.isArray(rows)) {
                throw { response: { data: { error: 'Unexpected response from the server.' } } };
            }
            const map: Record<string, CurrentRebate> = {};
            rows.forEach((r: CurrentRebate) => {
                map[r.installment_title] = r;
            });
            setCurrentRebates(map);
            setRebatesLoaded(true);
        } catch (err: any) {
            if (seq !== loadSeq.current) return;
            console.error('Error fetching current rebate dates', err);
            setCurrentRebates({});
            setRebatesLoaded(false);
            setRebatesError(errText(err, 'Failed to fetch the current due dates'));
        }
    };

    const loadAll = async () => {
        const seq = ++loadSeq.current;
        setLoading(true);
        setLoadError('');
        try {
            const response = await api.get('/installment-schedule', { params: { branch } });
            if (seq !== loadSeq.current) return;

            const installmentsData = Array.isArray(response.data)
                ? response.data
                : (response.data?.installments || []);

            const filtered = academicYear
                ? installmentsData.filter((inst: Installment) =>
                    !inst.academic_year || inst.academic_year === academicYear
                )
                : installmentsData;
            setInstallments(filtered);
            await fetchCurrentRebates(seq);
        } catch (err: any) {
            if (seq !== loadSeq.current) return;
            console.error('Error fetching installments', err);
            setInstallments([]);
            setLoadError(errText(err, 'Failed to fetch installments'));
        } finally {
            if (seq === loadSeq.current) setLoading(false);
        }
    };

    const handleDateChange = (id: number, value: string) => {
        setNewDates(prev => ({ ...prev, [id]: value }));
    };

    const handleSave = async (inst: Installment) => {
        const newDate = newDates[inst.id];
        if (!newDate) {
            setError('Please select a new date before saving.');
            return;
        }
        if (!canSave) {
            setError('You do not have permission to change due dates.');
            return;
        }

        const current = currentRebates[inst.title];
        const year = inst.academic_year || academicYear;
        const affected = rebatesLoaded
            ? `${current ? current.student_count : 0} student fee record(s) currently have a due date for this installment`
            : 'the number of affected students could not be loaded';
        const ok = await confirmDialog(
            `Set the due date of "${inst.title}" to ${formatDate(newDate)} for the students of ${branchLabel} in ${year}? `
            + `This overwrites the due date on every active student fee record of this installment (${affected}).`,
            { title: 'Change installment due date', confirmLabel: 'Change due date', tone: 'danger' }
        );
        if (!ok) return;

        try {
            setSavingId(inst.id);
            setSuccessMessage('');
            setError('');

            const payload = {
                installment_title: inst.title,
                academic_year: year,
                branch: branch,
                new_due_date: newDate
            };

            const response = await api.put('/update-rebate-date', payload);
            const count = response.data?.updated_count;
            if (typeof count !== 'number') {
                throw { response: { data: { error: 'The server did not confirm the update. Reload and check the current dates.' } } };
            }

            if (count === 0) {
                setError(`No student fee records were updated for "${inst.title}" in ${branchLabel} (${year}). No student has this installment assigned.`);
            } else {
                setSuccessMessage(`Due date of "${inst.title}" set to ${formatDate(response.data.new_due_date || newDate)} on ${count} student fee record(s) in ${branchLabel}.`);
            }

            setNewDates(prev => {
                const updated = { ...prev };
                delete updated[inst.id];
                return updated;
            });
            fetchCurrentRebates(loadSeq.current);
        } catch (err: any) {
            console.error('Error updating rebate date', err);
            setError(errText(err, 'Failed to update rebate date'));
        } finally {
            setSavingId(null);
        }
    };

    if (loading) {
        return <LoadingState label="Loading installments..." />;
    }

    return (
        <div className="mx-auto max-w-6xl space-y-4">
            <PageHeader
                title="Update Rebate Date"
                subtitle="Change the fee due (rebate) date of an installment for the students of a branch"
                icon={<CalendarClock className="h-5 w-5" />}
                actions={
                    <button type="button" onClick={loadAll} className="btn btn-secondary btn-sm">
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Refresh
                    </button>
                }
            />

            <div role="note" className="alert alert-warning">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="min-w-0 flex-1 text-sm">
                    <p className="font-semibold">
                        Saving changes the due date of that installment for the students of {branchLabel}
                        {academicYear ? <> in academic year {academicYear}</> : null}.
                    </p>
                    <p className="mt-0.5">
                        The new date is written to every active student fee record of the installment in this branch, replacing whatever date each student had.
                        The installment definition's Last Pay Date is not changed. Switch the branch in the top bar to work on another branch.
                    </p>
                </div>
            </div>

            {!canSave && (
                <div role="status" className="alert alert-info">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1">You have view-only access. Changing a due date needs write permission.</span>
                </div>
            )}

            {error && (
                <div role="alert" className="alert alert-danger">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1">{error}</span>
                </div>
            )}

            {successMessage && (
                <div role="status" className="alert alert-success">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1">{successMessage}</span>
                </div>
            )}

            {rebatesError && !loadError && (
                <div role="alert" className="alert alert-danger">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                        The current due dates could not be loaded: {rebatesError}
                    </span>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => fetchCurrentRebates(loadSeq.current)}>Retry</button>
                </div>
            )}

            <div className="card overflow-hidden">
                {loadError ? (
                    <ErrorState title="Could not load installments" description={loadError} onRetry={loadAll} />
                ) : installments.length === 0 ? (
                    <EmptyState
                        title="No installments found"
                        description="No installments found for the current branch and academic year."
                    />
                ) : (
                    <div className="table-wrap rounded-none border-0 p-3 sm:p-0">
                        <table className="data-table table-stack">
                            <thead>
                                <tr>
                                    <th>Title</th>
                                    <th>Fee Type</th>
                                    <th>Start Date</th>
                                    <th>End Date</th>
                                    <th>Original Cutoff Date</th>
                                    <th>Current Due Date (students)</th>
                                    <th>New Rebate Date</th>
                                    <th className="actions">Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {installments.map(inst => {
                                    const current = currentRebates[inst.title];
                                    return (
                                        <tr key={inst.id}>
                                            <td data-label="Title" data-primary className="font-medium">
                                                {inst.title}
                                                {inst.is_admission && <span className="badge badge-success ml-2">Admission</span>}
                                            </td>
                                            <td data-label="Fee Type">{inst.fee_type_name || '-'}</td>
                                            <td data-label="Start Date">{formatDate(inst.start_date)}</td>
                                            <td data-label="End Date">{formatDate(inst.end_date)}</td>
                                            <td data-label="Original Cutoff Date">{formatDate(inst.last_pay_date)}</td>
                                            <td data-label="Current Due Date (students)">
                                                {!rebatesLoaded ? (
                                                    <span className="text-xs text-danger-600">Not loaded</span>
                                                ) : !current || !current.current_due_date ? (
                                                    <span className="text-xs text-neutral-500">No student has a due date for this installment</span>
                                                ) : (
                                                    <div>
                                                        <div className="font-semibold">{formatDate(current.current_due_date)}</div>
                                                        <div className="text-xs text-neutral-500">{current.student_count} student fee record(s)</div>
                                                        {current.has_mixed_dates && (
                                                            <span
                                                                className="badge badge-warning mt-1 whitespace-normal text-left"
                                                                title="Students of this branch do not all have the same due date. The date shown is the latest one."
                                                            >
                                                                Mixed dates: latest shown
                                                            </span>
                                                        )}
                                                    </div>
                                                )}
                                            </td>
                                            <td data-label="New Rebate Date">
                                                <input
                                                    type="date"
                                                    aria-label={`New rebate date for ${inst.title}`}
                                                    value={newDates[inst.id] || ''}
                                                    onChange={(e) => handleDateChange(inst.id, e.target.value)}
                                                    disabled={!canSave}
                                                    className="input input-sm min-w-[9.5rem]"
                                                />
                                            </td>
                                            <td className="actions">
                                                <button
                                                    onClick={() => handleSave(inst)}
                                                    disabled={!canSave || !newDates[inst.id] || savingId !== null}
                                                    className="btn btn-primary btn-sm w-full sm:w-auto"
                                                >
                                                    {savingId === inst.id ? 'Saving...' : 'Update'}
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
        </div>
    );
};

export default UpdateRebateDate;
