import React, { useState, useEffect } from 'react';
import api from '../api';
import { AlertCircle, CalendarClock, CheckCircle2 } from 'lucide-react';
import { EmptyState, LoadingState, PageHeader } from '../ui';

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

const UpdateRebateDate: React.FC = () => {
    const [installments, setInstallments] = useState<Installment[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [successMessage, setSuccessMessage] = useState('');
    const [newDates, setNewDates] = useState<Record<number, string>>({});
    const [savingId, setSavingId] = useState<number | null>(null);

    const branch = localStorage.getItem('currentBranch') || 'All';
    const academicYear = localStorage.getItem('academicYear') || '';

    useEffect(() => {
        fetchInstallments();
    }, [branch, academicYear]);

    const fetchInstallments = async () => {
        try {
            setLoading(true);
            const response = await api.get(`/installment-schedule?branch=${branch}`);

            // Handle both response formats safely
            const installmentsData = Array.isArray(response.data)
                ? response.data
                : (response.data.installments || []);

            // Filter by academic year (backend should already filter, but safety check)
            const filtered = academicYear
                ? installmentsData.filter((inst: Installment) =>
                    inst.academic_year === academicYear
                )
                : installmentsData;
            setInstallments(filtered);
            setError('');
        } catch (err: any) {
            console.error("Error fetching installments", err);
            setError(err.response?.data?.error || 'Failed to fetch installments');
        } finally {
            setLoading(false);
        }
    };

    const handleDateChange = (id: number, value: string) => {
        setNewDates(prev => ({ ...prev, [id]: value }));
    };

    const handleSave = async (inst: Installment) => {
        const newDate = newDates[inst.id];
        if (!newDate) {
            setError('Please select a new date before saving.');
            setTimeout(() => setError(''), 3000);
            return;
        }

        try {
            setSavingId(inst.id);
            setSuccessMessage('');
            setError('');

            const payload = {
                installment_title: inst.title,
                academic_year: inst.academic_year || academicYear,
                branch: branch,
                new_due_date: newDate
            };

            const response = await api.put('/update-rebate-date', payload);

            setSuccessMessage(`Success: ${response.data.message}`);
            setTimeout(() => setSuccessMessage(''), 5001);

            // Clear the local state for this row
            setNewDates(prev => {
                const updated = { ...prev };
                delete updated[inst.id];
                return updated;
            });

        } catch (err: any) {
            console.error("Error updating rebate date", err);
            setError(err.response?.data?.error || 'Failed to update rebate date');
            setTimeout(() => setError(''), 5001);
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
                subtitle="Change the fee due (rebate) date for each installment"
                icon={<CalendarClock className="h-5 w-5" />}
            />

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

            <div className="card overflow-hidden">
                <div className="border-b border-neutral-200 bg-neutral-50 px-4 py-3 sm:px-5">
                    <p className="text-sm text-neutral-600">
                        Update the due date (rebate date) for student fees corresponding to each installment in the current branch <strong>({branch})</strong> and academic year <strong>({academicYear})</strong>.
                        Note: This will not change the installment definition's Last Pay Date, but it will update the actual due dates for all students assigned this fee.
                    </p>
                </div>
                <div className="table-wrap rounded-none border-0">
                    <table className="data-table table-stack">
                        <thead>
                            <tr>
                                <th>Title</th>
                                <th>Fee Type</th>
                                <th>Start Date</th>
                                <th>End Date</th>
                                <th>Original Cutoff Date</th>
                                <th>New Rebate Date</th>
                                <th className="actions">Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            {installments.length === 0 ? (
                                <tr>
                                    <td colSpan={7}>
                                        <EmptyState
                                            title="No installments found"
                                            description="No installments found for the current branch and academic year."
                                        />
                                    </td>
                                </tr>
                            ) : (
                                installments.map(inst => (
                                    <tr key={inst.id}>
                                        <td data-label="Title" data-primary className="font-medium">
                                            {inst.title}
                                            {inst.is_admission && <span className="badge badge-success ml-2">Admission</span>}
                                        </td>
                                        <td data-label="Fee Type">{inst.fee_type_name || '-'}</td>
                                        <td data-label="Start Date">
                                            {new Date(inst.start_date).toLocaleDateString('en-GB')}
                                        </td>
                                        <td data-label="End Date">
                                            {new Date(inst.end_date).toLocaleDateString('en-GB')}
                                        </td>
                                        <td data-label="Original Cutoff Date">
                                            {new Date(inst.last_pay_date).toLocaleDateString('en-GB')}
                                        </td>
                                        <td data-label="New Rebate Date">
                                            <input
                                                type="date"
                                                aria-label={`New rebate date for ${inst.title}`}
                                                value={newDates[inst.id] || ''}
                                                onChange={(e) => handleDateChange(inst.id, e.target.value)}
                                                className="input input-sm min-w-[9.5rem]"
                                            />
                                        </td>
                                        <td className="actions">
                                            <button
                                                onClick={() => handleSave(inst)}
                                                disabled={!newDates[inst.id] || savingId === inst.id}
                                                className="btn btn-primary btn-sm w-full sm:w-auto"
                                            >
                                                {savingId === inst.id ? 'Saving...' : 'Update'}
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};

export default UpdateRebateDate;
