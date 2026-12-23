import React, { useState, useEffect } from 'react';
import api from '../api';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Alert, EmptyState, LoadingState, notify } from '../ui';

const DeletedReceiptsReport: React.FC = () => {
    const [receipts, setReceipts] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [searchTerm, setSearchTerm] = useState('');

    useEffect(() => {
        fetchReport();
    }, []);

    const fetchReport = async () => {
        try {
            setLoading(true);
            const res = await api.get(`/reports/fees/deleted-receipts`);
            setReceipts(res.data.receipts || []);
        } catch (err: any) {
            setError(err.response?.data?.error || 'Failed to load deleted receipts');
        } finally {
            setLoading(false);
        }
    };

    const filteredReceipts = receipts.filter(r =>
        (r.student_name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (r.admission_no || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (r.receipt_no || '').toLowerCase().includes(searchTerm.toLowerCase())
    );

    const exportToExcel = () => {
        if (filteredReceipts.length === 0) { notify('No data to export', 'warning'); return; }
        const data = filteredReceipts.map((r, idx) => ({
            'S.No': idx + 1,
            'Student Name': r.student_name,
            'Adm No.': r.admission_no,
            'Class': `${r.class} ${r.section}`,
            'Branch': r.branch,
            'Rcpt No': r.receipt_no,
            'Fee Type': r.fee_type_str,
            'Amount': r.amount_paid,
            'Mode': r.mode,
            'Deleted By': r.deleted_by,
            'Deleted At': r.deleted_at,
            'Cancel Reason': r.cancel_reason
        }));
        const ws = XLSX.utils.json_to_sheet(data);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Deleted_Receipts");
        XLSX.writeFile(wb, "Deleted_Receipts_Report.xlsx");
    };

    const exportToPDF = () => {
        if (filteredReceipts.length === 0) { notify('No data to export', 'warning'); return; }
        const doc = new jsPDF("l", "mm", "a4");
        doc.setFontSize(16);
        doc.text("Deleted Receipts Report", 14, 15);

        const tableColumn = ["S.No", "Student Name", "Adm No.", "Class", "Branch", "Rcpt No", "Fee Type", "Amount", "Mode", "Deleted By", "Deleted At", "Reason"];
        const tableRows = filteredReceipts.map((r, idx) => [
            idx + 1,
            r.student_name,
            r.admission_no,
            `${r.class} ${r.section}`,
            r.branch,
            r.receipt_no,
            r.fee_type_str,
            r.amount_paid,
            r.mode,
            r.deleted_by,
            r.deleted_at,
            r.cancel_reason
        ]);

        autoTable(doc, {
            head: [tableColumn],
            body: tableRows,
            startY: 25,
            theme: 'grid',
            styles: { fontSize: 7 }
        });
        doc.save("Deleted_Receipts_Report.pdf");
    };

    return (
        <div className="space-y-4">
            <div className="page-header">
                <div className="flex min-w-0 items-center gap-3">
                    <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-danger-50 text-danger-600 sm:flex" aria-hidden="true">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                    </span>
                    <div className="min-w-0">
                        <h1 className="page-title truncate">Deleted Receipts Report</h1>
                        <p className="page-subtitle">Cancelled fee receipts with who deleted them and why</p>
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center">
                    <button onClick={exportToExcel} className="btn btn-secondary">
                        <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                        Excel
                    </button>
                    <button onClick={exportToPDF} className="btn btn-secondary">
                        <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                        PDF
                    </button>
                    <button onClick={fetchReport} className="btn btn-primary">
                        Refresh
                    </button>
                </div>
            </div>

            <div className="card">
                <div className="border-b border-neutral-200 p-3 sm:p-4">
                    <input
                        type="text"
                        aria-label="Search deleted receipts"
                        placeholder="Search by Student, Adm No, Receipt No..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="input sm:max-w-sm"
                    />
                </div>

                {loading ? (
                    <LoadingState label="Loading deleted receipts..." />
                ) : error ? (
                    <div className="p-3 sm:p-4"><Alert tone="danger">{error}</Alert></div>
                ) : filteredReceipts.length === 0 ? (
                    <EmptyState title="No deleted receipts found." />
                ) : (
                    <div className="table-wrap rounded-t-none border-0">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>S.No</th>
                                    <th>Student Name</th>
                                    <th>Adm No.</th>
                                    <th>Class</th>
                                    <th>Branch</th>
                                    <th>Rcpt No</th>
                                    <th>Fee Type</th>
                                    <th className="num">Amount</th>
                                    <th>Mode</th>
                                    <th>Deleted By</th>
                                    <th>Deleted At</th>
                                    <th>Cancel Reason</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredReceipts.map((r, idx) => (
                                    <tr key={idx}>
                                        <td className="text-neutral-500">{idx + 1}</td>
                                        <td className="font-medium">{r.student_name}</td>
                                        <td className="text-primary-700">{r.admission_no}</td>
                                        <td className="whitespace-nowrap">{r.class} {r.section}</td>
                                        <td className="text-neutral-600">{r.branch}</td>
                                        <td>{r.receipt_no}</td>
                                        <td className="truncate max-w-[150px]" title={r.fee_type_str}>{r.fee_type_str || '-'}</td>
                                        <td className="num font-medium">₹{(r.amount_paid || 0).toLocaleString()}</td>
                                        <td>{r.mode}</td>
                                        <td className="font-semibold text-danger-600">{r.deleted_by}</td>
                                        <td className="whitespace-nowrap text-xs text-neutral-500">{r.deleted_at}</td>
                                        <td className="text-xs truncate max-w-[200px] text-neutral-600" title={r.cancel_reason}>{r.cancel_reason}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
};

export default DeletedReceiptsReport;
