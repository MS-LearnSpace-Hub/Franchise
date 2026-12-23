import React, { useState, useEffect } from 'react';
import { API_URL } from '../config';
import { FileSpreadsheet } from 'lucide-react';
import * as XLSX from 'xlsx';
import { EmptyState, LoadingState, Modal } from '../ui';

interface LedgerDetailRow {
    date: string;
    voucher_no: string;
    voucher_type: string;
    ledger_type?: string;
    ledger_name: string;
    narration: string;
    debit: number;
    credit: number;
    items?: { item_name: string; amount: number }[];
}

interface DetailedLedgerProps {
    filterMonth?: string;
}

const DetailedLedger: React.FC<DetailedLedgerProps> = ({ filterMonth }) => {
    const globalYear = localStorage.getItem('academicYear') || '2026-2027';
    const globalBranchName = localStorage.getItem('currentBranch') || 'All';
    const [academicYear, setAcademicYear] = useState(globalYear);
    const [branches, setBranches] = useState<any[]>([]);
    const [selectedBranch, setSelectedBranch] = useState<string>('All');
    const [detailsData, setDetailsData] = useState<LedgerDetailRow[]>([]);
    const [selectedTxn, setSelectedTxn] = useState<LedgerDetailRow | null>(null);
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

    const fetchDetails = async () => {
        if (!selectedBranch || selectedBranch === 'All') return;
        setLoading(true);
        try {
            const res = await fetch(`${API_URL}/petty-cash-report/ledger-details?branch_id=${selectedBranch}`, { headers: getHeaders() });
            if (res.ok) {
                const data = await res.json();
                setDetailsData(data);
            } else {
                setDetailsData([]);
            }
        } catch (e) {
            console.error(e);
            setDetailsData([]);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchBranches();
    }, []);

    useEffect(() => {
        if (selectedBranch && selectedBranch !== 'All') {
            fetchDetails();
        }
    }, [selectedBranch, academicYear]);

    const filteredData = React.useMemo(() => {
        if (!filterMonth) return detailsData;
        return detailsData.filter(row => {
            // row.date is like "2026-06-01"
            const parts = row.date.split('-');
            if (parts.length >= 3) {
                const yr = parts[0];
                const mn = parseInt(parts[1]) - 1;
                const dateObj = new Date(parseInt(yr), mn, 1);
                const monthStr = dateObj.toLocaleString('en-US', { month: 'short' });
                return `${monthStr}-${yr}` === filterMonth;
            }
            return true;
        });
    }, [detailsData, filterMonth]);

    const handleExcelExport = () => {
        const totalDebit = filteredData.reduce((sum, r) => sum + r.debit, 0);
        const totalCredit = filteredData.reduce((sum, r) => sum + r.credit, 0);

        const wsData = [
            ["S.No", "Voucher Date", "Voucher No", "Ledger Type", "Ledger Head", "Narration", "Debit (Dr)", "Credit (Cr)"],
            ...filteredData.map((row, idx) => [
                idx + 1,
                row.date,
                row.voucher_no,
                row.ledger_type || '',
                row.ledger_name,
                row.narration,
                row.debit > 0 ? row.debit : '-',
                row.credit > 0 ? row.credit : '-'
            ]),
            ["", "", "", "", "", "Total:", totalDebit, totalCredit]
        ];

        const ws = XLSX.utils.aoa_to_sheet(wsData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Detailed Ledger");

        const colWidths = [
            { wch: 6 },
            { wch: 15 },
            { wch: 20 },
            { wch: 15 },
            { wch: 20 },
            { wch: 30 },
            { wch: 15 },
            { wch: 15 }
        ];
        ws['!cols'] = colWidths;

        XLSX.writeFile(wb, `Detailed_Ledger_${academicYear}.xlsx`);
    };

    return (
        <div className="space-y-4">
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title">
                        Cash ledger in details {filterMonth ? `(${filterMonth})` : ''}
                    </h2>
                    <p className="page-subtitle">Voucher-wise petty cash transactions</p>
                </div>
                <button
                    onClick={handleExcelExport}
                    className="btn btn-secondary w-full sm:w-auto"
                >
                    <FileSpreadsheet size={16} aria-hidden="true" /> Excel
                </button>
            </div>

            <div className="card card-body">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:max-w-xl">
                    <div>
                        <label className="label" htmlFor="detailed-ledger-branch">Branch</label>
                        <select
                            id="detailed-ledger-branch"
                            className="select"
                            value={selectedBranch}
                            onChange={(e) => setSelectedBranch(e.target.value)}
                        >
                            {branches.map(b => <option key={b.id} value={b.id}>{b.branch_name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className="label" htmlFor="detailed-ledger-fy">FY</label>
                        <select
                            id="detailed-ledger-fy"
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
                            <th className="w-12 text-center">S.No</th>
                            <th>Voucher Date</th>
                            <th>Voucher No</th>
                            <th>Ledger Type</th>
                            <th>Ledger Head</th>
                            <th>Narration</th>
                            <th className="num">Debit (Dr)</th>
                            <th className="num">Credit (Cr)</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filteredData.length === 0 && !loading && (
                            <tr>
                                <td colSpan={8}>
                                    <EmptyState title="No transactions found." className="!py-8" />
                                </td>
                            </tr>
                        )}
                        {loading && (
                            <tr>
                                <td colSpan={8}>
                                    <LoadingState label="Loading details..." className="!py-8" />
                                </td>
                            </tr>
                        )}
                        {filteredData.map((row, idx) => (
                            <tr key={idx}>
                                <td className="text-center text-neutral-500">{idx + 1}</td>
                                <td className="whitespace-nowrap">
                                    <button
                                        className="text-left font-medium text-primary-700 hover:text-primary-800 hover:underline"
                                        onClick={() => setSelectedTxn(row)}
                                        title="Click to view details"
                                    >
                                        {row.date}
                                    </button>
                                </td>
                                <td className="font-medium">{row.voucher_no}</td>
                                <td>{row.ledger_type}</td>
                                <td>{row.ledger_name}</td>
                                <td className="min-w-[12rem] text-neutral-600">{row.narration}</td>
                                <td className="num text-accent-700">
                                    {row.debit > 0 ? row.debit.toFixed(2) : '-'}
                                </td>
                                <td className="num text-danger-600">
                                    {row.credit > 0 ? row.credit.toFixed(2) : '-'}
                                </td>
                            </tr>
                        ))}
                        {filteredData.length > 0 && (
                            <tr>
                                <td colSpan={6} className="num bg-neutral-50 font-semibold text-neutral-900">Total:</td>
                                <td className="num bg-neutral-50 font-semibold text-accent-700">
                                    {filteredData.reduce((sum, row) => sum + row.debit, 0).toFixed(2)}
                                </td>
                                <td className="num bg-neutral-50 font-semibold text-danger-700">
                                    {filteredData.reduce((sum, row) => sum + row.credit, 0).toFixed(2)}
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            {/* Modal */}
            {selectedTxn && (
                <Modal
                    open
                    onClose={() => setSelectedTxn(null)}
                    title={<>Voucher Details: {selectedTxn.voucher_no}</>}
                    size="md"
                    footer={
                        <button onClick={() => setSelectedTxn(null)} className="btn btn-secondary">
                            Close
                        </button>
                    }
                >
                    <div className="grid grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
                        <div className="min-w-0 break-words"><span className="font-medium text-neutral-500">Date:</span> {selectedTxn.date}</div>
                        <div className="min-w-0 break-words"><span className="font-medium text-neutral-500">Voucher Type:</span> {selectedTxn.voucher_type}</div>
                        <div className="min-w-0 break-words"><span className="font-medium text-neutral-500">Ledger Type:</span> {selectedTxn.ledger_type}</div>
                        <div className="min-w-0 break-words"><span className="font-medium text-neutral-500">Ledger Head:</span> {selectedTxn.ledger_name}</div>
                        <div className="min-w-0 break-words"><span className="font-medium text-neutral-500">Narration:</span> {selectedTxn.narration}</div>
                        <div className="min-w-0 break-words"><span className="font-medium text-neutral-500">Debit:</span> {selectedTxn.debit > 0 ? selectedTxn.debit.toFixed(2) : '-'}</div>
                        <div className="min-w-0 break-words"><span className="font-medium text-neutral-500">Credit:</span> {selectedTxn.credit > 0 ? selectedTxn.credit.toFixed(2) : '-'}</div>
                    </div>

                    {selectedTxn.items && selectedTxn.items.length > 0 && (
                        <div className="mt-5">
                            <h4 className="section-title mb-2">Items Breakdown</h4>
                            <div className="table-wrap">
                                <table className="data-table">
                                    <thead>
                                        <tr>
                                            <th>Item Name</th>
                                            <th className="num">Amount</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {selectedTxn.items.map((item, idx) => (
                                            <tr key={idx}>
                                                <td>{item.item_name}</td>
                                                <td className="num">{item.amount.toFixed(2)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                    <tfoot>
                                        <tr>
                                            <td className="num">Total:</td>
                                            <td className="num">
                                                {selectedTxn.items.reduce((sum, item) => sum + item.amount, 0).toFixed(2)}
                                            </td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        </div>
                    )}
                </Modal>
            )}
        </div>
    );
};

export default DetailedLedger;
