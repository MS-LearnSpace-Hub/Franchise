import React, { useState, useEffect } from 'react';
import { API_URL } from '../config';
import { Wallet } from 'lucide-react';
import { EmptyState, PageHeader } from '../ui';

const FundAllocation: React.FC = () => {
    const globalYear = localStorage.getItem('academicYear') || '2026-2027';
    const [branches, setBranches] = useState<any[]>([]);
    const [formData, setFormData] = useState({
        branch_id: '',
        allocation_date: new Date().toISOString().split('T')[0],
        amount: '',
        remarks: '',
        approved_by: ''
    });
    const [allocations, setAllocations] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState('');

    const getHeaders = () => {
        const token = localStorage.getItem('token') || '';
        const currentBranch = localStorage.getItem('currentBranch') || 'All';
        return {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
            'X-Academic-Year': globalYear,
            'X-Branch': currentBranch
        };
    };

    const fetchBranches = async () => {
        try {
            const res = await fetch(`${API_URL}/branches`, { headers: getHeaders() });
            if (res.ok) {
                const data = await res.json();
                const fetchedBranches = data.branches || [];
                setBranches(fetchedBranches);

                const globalBranchName = localStorage.getItem('currentBranch') || 'All';
                if (globalBranchName !== 'All') {
                    const found = fetchedBranches.find((b: any) => b.branch_name === globalBranchName);
                    if (found) {
                        setFormData(prev => ({ ...prev, branch_id: found.id.toString() }));
                    }
                }
            }
        } catch (e) {
            console.error(e);
        }
    };

    const fetchAllocations = async () => {
        try {
            const res = await fetch(`${API_URL}/petty-cash/allocations`, { headers: getHeaders() });
            if (res.ok) {
                const data = await res.json();
                setAllocations(data);
            }
        } catch (e) {
            console.error(e);
        }
    };

    useEffect(() => {
        fetchBranches();
        fetchAllocations();
    }, []);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
        setFormData({ ...formData, [e.target.name]: e.target.value });
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setMessage('');
        try {
            const res = await fetch(`${API_URL}/petty-cash/allocations`, {
                method: 'POST',
                headers: getHeaders(),
                body: JSON.stringify(formData)
            });
            const data = await res.json();
            if (res.ok) {
                setMessage('Fund Allocation successful!');
                setFormData({ ...formData, amount: '', remarks: '', approved_by: '' });
                fetchAllocations();
            } else {
                setMessage(data.message || 'Error saving allocation');
            }
        } catch (e) {
            setMessage('Network error');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="space-y-4">
            <PageHeader
                title="Fund Allocation"
                subtitle="Allocate petty cash funds to branches"
                icon={<Wallet className="h-5 w-5" />}
            />
            <section className="card">
                <header className="card-header">
                    <h2 className="section-title">New Fund Allocation</h2>
                </header>
                <div className="card-body">
                    {message && <div role="status" className="alert alert-info mb-4">{message}</div>}

                    <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                        <div>
                            <label htmlFor="fa-branch" className="label label-required">Branch</label>
                            <select
                                id="fa-branch"
                                name="branch_id"
                                value={formData.branch_id}
                                onChange={handleChange}
                                className="select"
                                required
                            >
                                <option value="">Select Branch</option>
                                {branches.map(b => (
                                    <option key={b.id} value={b.id}>{b.branch_name}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label htmlFor="fa-date" className="label label-required">Date</label>
                            <input
                                id="fa-date"
                                type="date"
                                name="allocation_date"
                                value={formData.allocation_date}
                                onChange={handleChange}
                                className="input"
                                required
                            />
                        </div>
                        <div>
                            <label htmlFor="fa-amount" className="label label-required">Amount</label>
                            <input
                                id="fa-amount"
                                type="number"
                                inputMode="decimal"
                                step="0.01"
                                name="amount"
                                value={formData.amount}
                                onChange={handleChange}
                                className="input"
                                required
                            />
                        </div>
                        <div>
                            <label htmlFor="fa-approved-by" className="label">Approved By</label>
                            <input
                                id="fa-approved-by"
                                type="text"
                                name="approved_by"
                                value={formData.approved_by}
                                onChange={handleChange}
                                className="input"
                            />
                        </div>
                        <div>
                            <label htmlFor="fa-remarks" className="label">Remarks</label>
                            <textarea
                                id="fa-remarks"
                                name="remarks"
                                value={formData.remarks}
                                onChange={handleChange}
                                className="textarea min-h-[2.5rem]"
                                rows={1}
                            ></textarea>
                        </div>
                        <div className="form-actions sm:col-span-2 lg:col-span-5">
                            <button
                                type="submit"
                                disabled={loading}
                                className="btn btn-primary w-full sm:w-auto"
                            >
                                {loading ? 'Saving...' : 'Save Allocation'}
                            </button>
                        </div>
                    </form>
                </div>
            </section>

            <section className="card overflow-hidden">
                <header className="card-header">
                    <h2 className="section-title">Recent Allocations</h2>
                </header>
                <div className="table-wrap rounded-none border-0 p-3 sm:p-0">
                    <table className="data-table table-stack">
                        <thead>
                            <tr>
                                <th>Date</th>
                                <th>Branch</th>
                                <th className="num">Amount</th>
                                <th>Status</th>
                                <th>Approved By</th>
                                <th>Remarks</th>
                            </tr>
                        </thead>
                        <tbody>
                            {allocations.length === 0 && (
                                <tr>
                                    <td colSpan={6}><EmptyState title="No allocations found." /></td>
                                </tr>
                            )}
                            {allocations.map(a => (
                                <tr key={a.id}>
                                    <td data-label="Date">{a.allocation_date}</td>
                                    <td data-label="Branch" data-primary>{a.branch_name}</td>
                                    <td data-label="Amount" className="num font-semibold text-accent-700">₹{Number(a.amount).toFixed(2)}</td>
                                    <td data-label="Status">
                                        <span className={`badge badge-dot ${
                                            a.approval_status === 'Approved' ? 'badge-success' :
                                            a.approval_status === 'Rejected' ? 'badge-danger' :
                                            'badge-warning'
                                        }`}>
                                            {a.approval_status || 'Pending'}
                                        </span>
                                    </td>
                                    <td data-label="Approved By">{a.approved_by}</td>
                                    <td data-label="Remarks">{a.remarks}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </section>
        </div>
    );
};

export default FundAllocation;
