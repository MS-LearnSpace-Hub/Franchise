import React, { useState, useEffect } from 'react';
import { API_URL } from '../config';
import { FileSpreadsheet } from 'lucide-react';
import { EmptyState, LoadingState } from '../ui';

interface LedgerRow {
    particulars: string;
    debit: number;
    credit: number;
    cash_in_hand: number;
    is_opening: boolean;
}

interface MonthWiseLedgerProps {
    onMonthClick?: (month: string) => void;
}

const MonthWiseLedger: React.FC<MonthWiseLedgerProps> = ({ onMonthClick }) => {
    const globalYear = localStorage.getItem('academicYear') || '2026-2027';
    const globalBranchName = localStorage.getItem('currentBranch') || 'All';
    const [academicYear, setAcademicYear] = useState(globalYear);
    const [branches, setBranches] = useState<any[]>([]);
    const [selectedBranch, setSelectedBranch] = useState<string>('All');
    const [ledgerData, setLedgerData] = useState<LedgerRow[]>([]);
    const [loading, setLoading] = useState(false);

    const getHeaders = () => {
        const token = localStorage.getItem('token') || '';
        return {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
            'X-Academic-Year': academicYear,
        };
    };

    const fetchBranches = async () => {
        try {
            const res = await fetch(`${API_URL}/branches`, { headers: getHeaders() });
            if (res.ok) {
                const data = await res.json();
                const fetchedBranches = data.branches || [];
                setBranches(fetchedBranches);

                if (globalBranchName !== 'All') {
                    const found = fetchedBranches.find((b: any) => b.branch_name === globalBranchName);
                    if (found) setSelectedBranch(found.id.toString());
                } else if (fetchedBranches.length > 0) {
                    setSelectedBranch(fetchedBranches[0].id.toString());
                }
            }
        } catch (e) {
            console.error(e);
        }
    };

    const fetchLedger = async () => {
        if (!selectedBranch || selectedBranch === 'All') return;
        setLoading(true);
        try {
            const res = await fetch(`${API_URL}/petty-cash-report/month-wise-ledger?branch_id=${selectedBranch}`, { headers: getHeaders() });
            if (res.ok) {
                const data = await res.json();
                setLedgerData(data);
            } else {
                setLedgerData([]);
            }
        } catch (e) {
            console.error(e);
            setLedgerData([]);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchBranches();
    }, []);

    useEffect(() => {
        if (selectedBranch && selectedBranch !== 'All') {
            fetchLedger();
        }
    }, [selectedBranch, academicYear]);

    const activeLedgerData = React.useMemo(() => {
        if (!ledgerData || ledgerData.length === 0) return [];

        // Find the index of the last month that has non-zero debit or credit
        let lastActiveIdx = 0; // default to first month after opening balance
        for (let i = 1; i < ledgerData.length; i++) {
            if (ledgerData[i].debit > 0 || ledgerData[i].credit > 0) {
                lastActiveIdx = i;
            }
        }

        // If there's no data at all, just show Opening Balance and the first month (April)
        if (lastActiveIdx === 0 && ledgerData.length > 1) {
            return ledgerData.slice(0, 2);
        }

        return ledgerData.slice(0, lastActiveIdx + 1);
    }, [ledgerData]);

    return (
        <div className="space-y-4">
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title">
                        Month wise cash ledger
                    </h2>
                    <p className="page-subtitle">Monthly allocation, spend and cash in hand</p>
                </div>
                <button className="btn btn-secondary w-full sm:w-auto">
                    <FileSpreadsheet size={16} aria-hidden="true" /> Excel
                </button>
            </div>

            <div className="card card-body">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:max-w-xl">
                    <div>
                        <label className="label" htmlFor="month-ledger-branch">Branch</label>
                        <select
                            id="month-ledger-branch"
                            className="select"
                            value={selectedBranch}
                            onChange={(e) => setSelectedBranch(e.target.value)}
                        >
                            {branches.map(b => <option key={b.id} value={b.id}>{b.branch_name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className="label" htmlFor="month-ledger-fy">FY</label>
                        <select
                            id="month-ledger-fy"
                            className="select"
                            value={academicYear}
                            onChange={(e) => setAcademicYear(e.target.value)}
                        >
                            <option value="2025-2026">2025-2026</option>
                            <option value="2026-2027">2026-2027</option>
                            <option value="2027-2028">2027-2028</option>
                        </select>
                    </div>
                </div>
            </div>

            <div className="table-wrap">
                <table className="data-table">
                    <thead>
                        <tr>
                            <th>Particulars</th>
                            <th className="num">Debit (Allocated)</th>
                            <th className="num">Credit (Spent)</th>
                            <th className="num">Cash in hand</th>
                        </tr>
                    </thead>
                    <tbody>
                        {activeLedgerData.length === 0 && !loading && (
                            <tr>
                                <td colSpan={4}>
                                    <EmptyState title="No data available for the selected branch and FY." className="!py-8" />
                                </td>
                            </tr>
                        )}
                        {loading && (
                            <tr>
                                <td colSpan={4}>
                                    <LoadingState label="Loading ledger data..." className="!py-8" />
                                </td>
                            </tr>
                        )}
                        {activeLedgerData.map((row, idx) => (
                            <tr key={idx} className={row.is_opening ? 'font-medium [&>td]:bg-primary-50' : ''}>
                                <td className="whitespace-nowrap">
                                    {onMonthClick && !row.is_opening ? (
                                        <button
                                            className="font-medium text-primary-700 hover:text-primary-800 hover:underline"
                                            onClick={() => onMonthClick(row.particulars)}
                                        >
                                            {row.particulars}
                                        </button>
                                    ) : (
                                        row.particulars
                                    )}
                                </td>
                                <td className="num whitespace-nowrap text-accent-700">
                                    {row.debit > 0 ? `₹ ${row.debit.toFixed(2)}` : '-'}
                                </td>
                                <td className="num whitespace-nowrap text-danger-600">
                                    {row.credit > 0 ? `₹ ${row.credit.toFixed(2)}` : '-'}
                                </td>
                                <td className={`num whitespace-nowrap font-semibold ${row.cash_in_hand < 0 ? 'text-danger-600' : 'text-primary-700'}`}>
                                    ₹ {row.cash_in_hand.toFixed(2)}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

export default MonthWiseLedger;
