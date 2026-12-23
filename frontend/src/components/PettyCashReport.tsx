import React, { useEffect, useState, useMemo } from 'react';
import { Download, FileSpreadsheet, ChevronRight } from 'lucide-react';
import { API_URL } from '../config';
import MonthWiseLedger from './MonthWiseLedger';
import DetailedLedger from './DetailedLedger';
import FundAllocation from './FundAllocation';
import { EmptyState, LoadingState, PageHeader } from '../ui';

interface BranchWiseRow {
    branch_id: number;
    branch_name: string;
    months: { [key: string]: number };
    total: number;
}

interface LedgerHeadRow {
    ledger_id: number;
    ledger_head: string;
    months: { [key: string]: number };
    total: number;
}

interface BranchDetail {
    sno: number;
    date: string;
    branch_name: string;
    voucher_no: string;
    paying_account: string;
    voucher_type: string;
    ledger_type: string;
    ledger_head: string;
    ledger_name: string;
    paid_to: string;
    description: string;
    created_by: string;
    approved_by: string;
    amount: number;
}

const MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];

const PettyCashReport: React.FC = () => {
    const globalYear = localStorage.getItem('academicYear') || '2026-2027';
    const globalBranchName = localStorage.getItem('currentBranch') || 'All';
    const [academicYear, setAcademicYear] = useState<string>(globalYear);
    const [branches, setBranches] = useState<any[]>([]);
    const [selectedBranch, setSelectedBranch] = useState<string>('All');
    const [branchWise, setBranchWise] = useState<BranchWiseRow[]>([]);
    const [ledgerHead, setLedgerHead] = useState<LedgerHeadRow[]>([]);
    const [branchDetails, setBranchDetails] = useState<BranchDetail[]>([]);
    const [showDetails, setShowDetails] = useState<boolean>(false);
    const [loading, setLoading] = useState<boolean>(false);
    const [user, setUser] = useState<any>(null);
    const [activeTab, setActiveTab] = useState<'summary' | 'month-ledger' | 'details-ledger'>('summary');

    useEffect(() => {
        const u = localStorage.getItem('user');
        if (u) setUser(JSON.parse(u));
    }, []);

    const getHeaders = (): Record<string, string> => {
        const token = localStorage.getItem('token') || '';
        return {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
            'X-Academic-Year': academicYear,
        };
    };

    // Calculate dynamic months based on data (from first month with data to last month with data)
    const activeMonths = useMemo(() => {
        let firstIndex = -1;
        let lastIndex = -1;

        const checkMonths = (monthsData: Record<string, number>) => {
            MONTHS.forEach((m, idx) => {
                if (monthsData[m] > 0) {
                    if (firstIndex === -1 || idx < firstIndex) firstIndex = idx;
                    if (idx > lastIndex) lastIndex = idx;
                }
            });
        };

        branchWise.forEach(row => checkMonths(row.months || {}));
        ledgerHead.forEach(row => checkMonths(row.months || {}));

        if (firstIndex === -1) return MONTHS; // fallback if no data
        return MONTHS.slice(firstIndex, lastIndex + 1);
    }, [branchWise, ledgerHead]);

    // Fetch branches
    useEffect(() => {
        const fetchBranches = async () => {
            try {
                const res = await fetch(`${API_URL}/branches`, { headers: getHeaders() });
                if (res.ok) {
                    const data = await res.json();
                    const fetchedBranches = data.branches || [];
                    setBranches(fetchedBranches);

                    if (globalBranchName !== 'All') {
                        const found = fetchedBranches.find((b: any) => b.branch_name === globalBranchName);
                        if (found) {
                            setSelectedBranch(found.id.toString());
                        }
                    }
                }
            } catch (e) {
                console.error('Failed to load branches', e);
            }
        };
        fetchBranches();
    }, []);

    // Fetch branch-wise expenses
    useEffect(() => {
        const fetchBranchWise = async () => {
            try {
                setLoading(true);
                const res = await fetch(`${API_URL}/petty-cash-report/branch-wise`, { headers: getHeaders() });
                if (res.ok) {
                    const data = await res.json();
                    setBranchWise(data);
                }
            } catch (e) {
                console.error(e);
            } finally {
                setLoading(false);
            }
        };
        fetchBranchWise();
    }, [academicYear]);

    // Fetch ledger head expenses
    useEffect(() => {
        const fetchLedgerHead = async () => {
            try {
                const params = new URLSearchParams();
                if (selectedBranch && selectedBranch !== 'All') params.append('branch_id', selectedBranch);
                const res = await fetch(`${API_URL}/petty-cash-report/ledger-head?${params.toString()}`, { headers: getHeaders() });
                if (res.ok) {
                    const data = await res.json();
                    setLedgerHead(data);
                }
            } catch (e) {
                console.error(e);
            }
        };
        fetchLedgerHead();
    }, [academicYear, selectedBranch]);

    const handleBranchClick = async (branchId: number | null) => {
        try {
            setLoading(true);
            const params = new URLSearchParams();
            if (branchId) params.append('branch_id', String(branchId));
            const res = await fetch(`${API_URL}/petty-cash-report/branch-details?${params.toString()}`, { headers: getHeaders() });
            if (res.ok) {
                const data = await res.json();
                setBranchDetails(data);
                setShowDetails(true);
            }
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    };

    const handleExportExcel = async () => {
        try {
            const params = new URLSearchParams();
            if (selectedBranch && selectedBranch !== 'All') params.append('branch_id', selectedBranch);
            const token = localStorage.getItem('token') || '';
            const res = await fetch(`${API_URL}/petty-cash-report/export-excel?${params.toString()}`, {
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'X-Academic-Year': academicYear,
                }
            });
            if (res.ok) {
                const blob = await res.blob();
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `Petty_Cash_Report_${academicYear}.xlsx`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                window.URL.revokeObjectURL(url);
            }
        } catch (e) {
            console.error(e);
        }
    };

    const formatAmount = (n: number) => n.toFixed(2);

    const currentDateTime = new Date().toLocaleString('en-GB', {
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
    });

    // Build academic year options (previous, current, next)
    const academicYears = useMemo(() => {
        const startYear = parseInt(globalYear.split('-')[0], 10) || 2026;
        return [
            `${startYear - 1}-${startYear}`,
            `${startYear}-${startYear + 1}`,
            `${startYear + 1}-${startYear + 2}`
        ];
    }, [globalYear]);

    const [selectedDetailMonth, setSelectedDetailMonth] = useState<string | undefined>();

    return (
        <div className="space-y-4">
            {/* Header */}
            <PageHeader
                title="Petty-Cash Report"
                subtitle="Branch and ledger-head expense summaries and cash ledgers"
                icon={<FileSpreadsheet className="h-5 w-5" />}
            />

            {/* Tabs */}
            <div className="tabs" role="tablist" aria-label="Petty cash report views">
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'summary'}
                    className="tab"
                    onClick={() => setActiveTab('summary')}
                >
                    Expense Summary
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'month-ledger'}
                    className="tab"
                    onClick={() => setActiveTab('month-ledger')}
                >
                    Month Wise Cash Ledger
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'details-ledger'}
                    className="tab"
                    onClick={() => {
                        setSelectedDetailMonth(undefined);
                        setActiveTab('details-ledger');
                    }}
                >
                    Cash Ledger In Details
                </button>

            </div>

            {activeTab === 'month-ledger' && (
                <MonthWiseLedger
                    onMonthClick={(month) => {
                        setSelectedDetailMonth(month);
                        setActiveTab('details-ledger');
                    }}
                />
            )}
            {activeTab === 'details-ledger' && (
                <DetailedLedger filterMonth={selectedDetailMonth} />
            )}

            {activeTab === 'summary' && (
                <>
                    {/* Branch Wise Expenses Section */}

                    <section className="card overflow-hidden">
                        <header className="flex flex-col gap-3 border-b border-neutral-200 px-4 py-3 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
                            <div className="min-w-0">
                                <h2 className="section-title">Branch Wise Expenses</h2>
                                <p className="mt-0.5 text-xs text-neutral-500">
                                    Note: <span className="font-medium text-danger-600">Only voucher type payments will be shown</span>
                                </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <label htmlFor="pcr-fy-branch" className="text-sm font-medium text-neutral-700">FY:</label>
                                <select
                                    id="pcr-fy-branch"
                                    className="select input-sm w-auto"
                                    value={academicYear}
                                    onChange={(e) => setAcademicYear(e.target.value)}
                                >
                                    {academicYears.map(y => <option key={y} value={y}>{y}</option>)}
                                </select>
                                <span className="badge badge-primary whitespace-normal">
                                    as on {currentDateTime}
                                </span>
                            </div>
                        </header>

                        <div className="table-wrap rounded-none border-0">
                            <table className="data-table">
                                <thead>
                                    <tr>
                                        <th>Branch</th>
                                        {activeMonths.map(m => (
                                            <th key={m} className="num">{m}</th>
                                        ))}
                                        <th className="num">Total</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {branchWise.length === 0 && !loading && (
                                        <tr><td colSpan={activeMonths.length + 2}><EmptyState title="No data" className="py-6" /></td></tr>
                                    )}
                                    {branchWise.map((row) => (
                                        <tr key={row.branch_id}>
                                            <td className="whitespace-nowrap">
                                                <button
                                                    className="flex items-center gap-1 font-medium text-primary-700 hover:underline"
                                                    onClick={() => handleBranchClick(row.branch_id)}
                                                >
                                                    <ChevronRight size={14} aria-hidden="true" /> {row.branch_name}
                                                </button>
                                            </td>
                                            {activeMonths.map(m => (
                                                <td key={m} className="num">
                                                    {formatAmount(row.months[m] || 0)}
                                                </td>
                                            ))}
                                            <td className="num font-semibold">
                                                {formatAmount(row.total)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </section>

                    {/* Ledger Head Expenses Section */}
                    <section className="card overflow-hidden">
                        <header className="flex flex-col gap-3 border-b border-neutral-200 px-4 py-3 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
                            <div className="min-w-0">
                                <h2 className="section-title">Ledger Head Expenses</h2>
                                <p className="mt-0.5 text-xs text-neutral-500">
                                    Note: <span className="font-medium text-danger-600">Only voucher type payments will be shown</span>
                                </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <label htmlFor="pcr-fy-ledger" className="text-sm font-medium text-neutral-700">FY:</label>
                                <select
                                    id="pcr-fy-ledger"
                                    className="select input-sm w-auto"
                                    value={academicYear}
                                    onChange={(e) => setAcademicYear(e.target.value)}
                                >
                                    {academicYears.map(y => <option key={y} value={y}>{y}</option>)}
                                </select>
                                <select
                                    aria-label="Branch"
                                    className="select input-sm w-auto max-w-full"
                                    value={selectedBranch}
                                    onChange={(e) => setSelectedBranch(e.target.value)}
                                >
                                    <option value="All">All Branches</option>
                                    {branches.map(b => <option key={b.id} value={b.id}>{b.branch_name}</option>)}
                                </select>
                                <span className="badge badge-primary whitespace-normal">
                                    as on {currentDateTime}
                                </span>
                            </div>
                        </header>

                        <div className="table-wrap rounded-none border-0">
                            <table className="data-table">
                                <thead>
                                    <tr>
                                        <th>Ledger Head</th>
                                        {activeMonths.map(m => (
                                            <th key={m} className="num">{m}</th>
                                        ))}
                                        <th className="num">Total</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {ledgerHead.length === 0 && !loading && (
                                        <tr><td colSpan={activeMonths.length + 2}><EmptyState title="No data" className="py-6" /></td></tr>
                                    )}
                                    {ledgerHead.map((row) => (
                                        <tr key={row.ledger_id}>
                                            <td className="whitespace-nowrap font-medium">
                                                <button
                                                    className="text-primary-700 hover:underline"
                                                    onClick={() => handleBranchClick(null)}
                                                >
                                                    {row.ledger_head}
                                                </button>
                                            </td>
                                            {activeMonths.map(m => (
                                                <td key={m} className="num">
                                                    {formatAmount(row.months[m] || 0)}
                                                </td>
                                            ))}
                                            <td className="num font-semibold">
                                                {formatAmount(row.total)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </section>

                    {/* Branch Expense Details Modal/Section */}
                    {showDetails && (
                        <section className="card overflow-hidden">
                            <header className="card-header">
                                <h2 className="section-title">Branch Expenses Details</h2>
                                <div className="flex gap-2">
                                    <button
                                        className="btn btn-secondary btn-sm flex-1 sm:flex-none"
                                        onClick={handleExportExcel}
                                    >
                                        <FileSpreadsheet size={16} aria-hidden="true" /> Excel
                                    </button>
                                    <button
                                        className="btn btn-ghost btn-sm flex-1 sm:flex-none"
                                        onClick={() => setShowDetails(false)}
                                    >
                                        Close
                                    </button>
                                </div>
                            </header>
                            <div className="table-wrap rounded-none border-0">
                                <table className="data-table table-compact text-xs">
                                    <thead>
                                        <tr>
                                            <th>S.No</th>
                                            <th>Date</th>
                                            <th>Branch Name</th>
                                            <th>Voucher No</th>
                                            <th>Paying Account</th>
                                            <th>Voucher Type</th>
                                            <th>Ledger Type</th>
                                            <th>Ledger Head</th>
                                            <th>Items</th>
                                            <th>Paid To</th>
                                            <th>Description</th>
                                            <th>Created By</th>
                                            <th>Approved By</th>
                                            <th className="num">Amount</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {branchDetails.length === 0 && (
                                            <tr><td colSpan={14}><EmptyState title="No data" className="py-6" /></td></tr>
                                        )}
                                        {branchDetails.map((d) => (
                                            <tr key={d.sno}>
                                                <td>{d.sno}</td>
                                                <td className="whitespace-nowrap">{d.date}</td>
                                                <td className="font-medium">{d.branch_name}</td>
                                                <td>{d.voucher_no}</td>
                                                <td>{d.paying_account}</td>
                                                <td>{d.voucher_type}</td>
                                                <td>{d.ledger_type}</td>
                                                <td>{d.ledger_head}</td>
                                                <td>{d.ledger_name}</td>
                                                <td>{d.paid_to}</td>
                                                <td>{d.description}</td>
                                                <td>{d.created_by}</td>
                                                <td>{d.approved_by}</td>
                                                <td className="num font-medium">{formatAmount(d.amount)}</td>
                                            </tr>
                                        ))}
                                        {branchDetails.length > 0 && (
                                            <tr className="font-bold">
                                                <td colSpan={13} className="!bg-neutral-50 text-right">Total</td>
                                                <td className="num !bg-neutral-50">
                                                    {formatAmount(branchDetails.reduce((s, d) => s + d.amount, 0))}
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </section>
                    )}

                </>
            )}

            {loading && <LoadingState label="Loading..." className="py-6" />}
        </div>
    );
};

export default PettyCashReport;