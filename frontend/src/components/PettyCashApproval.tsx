import React, { useState, useEffect, useRef } from 'react';
import { API_URL } from '../config';
import { ClipboardCheck } from 'lucide-react';
import { EmptyState, PageHeader, confirmDialog } from '../ui';

const PettyCashApproval: React.FC = () => {
    const globalYear = localStorage.getItem('academicYear') || '2026-2027';
    const [transactions, setTransactions] = useState<any[]>([]);
    const [allocations, setAllocations] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState('');
    const [activeTab, setActiveTab] = useState<'expenses' | 'funds'>('expenses');
    const timeoutRef = useRef<NodeJS.Timeout | null>(null);

    useEffect(() => {
        return () => {
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
        };
    }, []);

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

    const fetchTransactions = async () => {
        try {
            const res = await fetch(`${API_URL}/petty-cash`, { headers: getHeaders() });
            if (res.ok) {
                const data = await res.json();
                setTransactions(data);
            }
        } catch (e) {
            console.error('Error fetching transactions', e);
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
            console.error('Error fetching allocations', e);
        }
    };

    useEffect(() => {
        if (activeTab === 'expenses') {
            fetchTransactions();
        } else {
            fetchAllocations();
        }
    }, [activeTab]);

    const handleApproval = async (id: number, type: 'expense' | 'fund', status: 'Approved' | 'Rejected') => {
        if (!(await confirmDialog(`Are you sure you want to mark this as ${status}?`))) return;
        
        setLoading(true);
        setMessage('');
        try {
            const url = type === 'expense' 
                ? `${API_URL}/petty-cash/${id}/approve`
                : `${API_URL}/petty-cash/fund-allocation/${id}/approve`;
                
            const res = await fetch(url, {
                method: 'PUT',
                headers: getHeaders(),
                body: JSON.stringify({ approval_status: status })
            });
            const data = await res.json();
            
            if (res.ok) {
                setMessage(`Successfully marked as ${status}`);
                if (type === 'expense') {
                    fetchTransactions();
                } else {
                    fetchAllocations();
                }
            } else {
                setMessage(data.message || 'Error updating status');
            }
        } catch (e) {
            setMessage('Network error');
        } finally {
            setLoading(false);
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            timeoutRef.current = setTimeout(() => setMessage(''), 3000);
        }
    };

    const pendingTransactions = transactions.filter(t => t.approval_status === 'Pending' || !t.approval_status);
    const approvedTransactions = transactions.filter(t => t.approval_status === 'Approved');
    const rejectedTransactions = transactions.filter(t => t.approval_status === 'Rejected');

    const pendingAllocations = allocations.filter(a => a.approval_status === 'Pending' || !a.approval_status);
    const approvedAllocations = allocations.filter(a => a.approval_status === 'Approved');
    const rejectedAllocations = allocations.filter(a => a.approval_status === 'Rejected');

    const renderTransactionTable = (title: string, txns: any[], showActions: boolean) => (
        <section className="card overflow-hidden">
            <header className="card-header !flex-row items-center justify-between">
                <h2 className="section-title">{title}</h2>
                <span className="badge badge-neutral">{txns.length} entries</span>
            </header>
            <div className="table-wrap rounded-none border-0 p-3 sm:p-0">
                <table className="data-table table-stack">
                    <thead>
                        <tr>
                            <th>Date</th>
                            <th>Voucher</th>
                            <th>Type</th>
                            <th>Ledger</th>
                            <th className="num">Amount</th>
                            <th>Status</th>
                            {showActions && <th className="actions">Actions</th>}
                        </tr>
                    </thead>
                    <tbody>
                        {txns.length === 0 && (
                            <tr>
                                <td colSpan={showActions ? 7 : 6}><EmptyState title="No records found." className="py-6" /></td>
                            </tr>
                        )}
                        {txns.map(t => (
                            <tr key={t.id}>
                                <td data-label="Date">{t.transaction_date}</td>
                                <td data-label="Voucher" data-primary>{t.voucher_name}</td>
                                <td data-label="Type">
                                    <span className={`badge ${t.voucher_type === 'Received' ? 'badge-success' : 'badge-danger'}`}>
                                        {t.voucher_type}
                                    </span>
                                </td>
                                <td data-label="Ledger">{t.ledger_name}</td>
                                <td data-label="Amount" className="num font-semibold">₹{Number(t.amount).toFixed(2)}</td>
                                <td data-label="Status">
                                    <span className={`badge badge-dot ${
                                        t.approval_status === 'Approved' ? 'badge-success' :
                                        t.approval_status === 'Rejected' ? 'badge-danger' :
                                        'badge-warning'
                                    }`}>
                                        {t.approval_status || 'Pending'}
                                    </span>
                                </td>
                                {showActions && (
                                    <td className="actions space-x-2">
                                        <button 
                                            onClick={() => handleApproval(t.id, 'expense', 'Approved')}
                                            disabled={loading}
                                            className="btn btn-success btn-sm"
                                        >
                                            Approve
                                        </button>
                                        <button 
                                            onClick={() => handleApproval(t.id, 'expense', 'Rejected')}
                                            disabled={loading}
                                            className="btn btn-danger-outline btn-sm"
                                        >
                                            Reject
                                        </button>
                                    </td>
                                )}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );

    const renderAllocationTable = (title: string, allcs: any[], showActions: boolean) => (
        <section className="card overflow-hidden">
            <header className="card-header !flex-row items-center justify-between">
                <h2 className="section-title">{title}</h2>
                <span className="badge badge-neutral">{allcs.length} entries</span>
            </header>
            <div className="table-wrap rounded-none border-0 p-3 sm:p-0">
                <table className="data-table table-stack">
                    <thead>
                        <tr>
                            <th>Date</th>
                            <th>Branch</th>
                            <th className="num">Amount</th>
                            <th>Remarks</th>
                            <th>Status</th>
                            {showActions && <th className="actions">Actions</th>}
                        </tr>
                    </thead>
                    <tbody>
                        {allcs.length === 0 && (
                            <tr>
                                <td colSpan={showActions ? 6 : 5}><EmptyState title="No records found." className="py-6" /></td>
                            </tr>
                        )}
                        {allcs.map(a => (
                            <tr key={a.id}>
                                <td data-label="Date">{a.allocation_date}</td>
                                <td data-label="Branch" data-primary>{a.branch_name}</td>
                                <td data-label="Amount" className="num font-semibold text-accent-700">₹{Number(a.amount).toFixed(2)}</td>
                                <td data-label="Remarks">{a.remarks}</td>
                                <td data-label="Status">
                                    <span className={`badge badge-dot ${
                                        a.approval_status === 'Approved' ? 'badge-success' :
                                        a.approval_status === 'Rejected' ? 'badge-danger' :
                                        'badge-warning'
                                    }`}>
                                        {a.approval_status || 'Pending'}
                                    </span>
                                </td>
                                {showActions && (
                                    <td className="actions space-x-2">
                                        <button 
                                            onClick={() => handleApproval(a.id, 'fund', 'Approved')}
                                            disabled={loading}
                                            className="btn btn-success btn-sm"
                                        >
                                            Approve
                                        </button>
                                        <button 
                                            onClick={() => handleApproval(a.id, 'fund', 'Rejected')}
                                            disabled={loading}
                                            className="btn btn-danger-outline btn-sm"
                                        >
                                            Reject
                                        </button>
                                    </td>
                                )}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );

    return (
        <div className="space-y-4">
            <PageHeader
                title="Petty Cash Approval"
                subtitle="Review and approve petty cash expenses and fund allocations"
                icon={<ClipboardCheck className="h-5 w-5" />}
            />
            
            {message && (
                <div role="status" className="alert alert-info">
                    {message}
                </div>
            )}

            {/* Tabs */}
            <div className="tabs" role="tablist" aria-label="Approval type">
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'expenses'}
                    className="tab"
                    onClick={() => setActiveTab('expenses')}
                >
                    Petty Cash Expenses
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'funds'}
                    className="tab"
                    onClick={() => setActiveTab('funds')}
                >
                    Fund Allocations
                </button>
            </div>

            {/* Content */}
            {activeTab === 'expenses' && (
                <div className="space-y-4">
                    {renderTransactionTable("Pending Expense Approvals", pendingTransactions, true)}
                    {renderTransactionTable("Approved Expenses", approvedTransactions, false)}
                    {renderTransactionTable("Rejected Expenses", rejectedTransactions, false)}
                </div>
            )}

            {activeTab === 'funds' && (
                <div className="space-y-4">
                    {renderAllocationTable("Pending Fund Allocations", pendingAllocations, true)}
                    {renderAllocationTable("Approved Fund Allocations", approvedAllocations, false)}
                    {renderAllocationTable("Rejected Fund Allocations", rejectedAllocations, false)}
                </div>
            )}
            
        </div>
    );
};

export default PettyCashApproval;
