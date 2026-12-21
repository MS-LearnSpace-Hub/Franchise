import React, { useState, useEffect } from 'react';
import api from '../api';
import { Alert, EmptyState, LoadingState } from '../ui';

const DeletedReceiptsReport: React.FC = () => {
    const [receipts, setReceipts] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        fetchReport();
    }, []);

    const fetchReport = async () => {
        try {
            setLoading(true);
            const res = await api.get('/reports/fees/deleted-receipts');
            setReceipts(res.data.receipts || []);
        } catch (err: any) {
            setError(err.response?.data?.error || 'Failed to load report');
        } finally {
            setLoading(false);
        }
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
            </div>

            {loading ? (
                <div className="card"><LoadingState label="Loading report..." /></div>
            ) : error ? (
                <Alert tone="danger">Error: {error}</Alert>
            ) : (
                <div className="table-wrap">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Receipt No</th>
                                <th>Student</th>
                                <th>Adm No</th>
                                <th>Class</th>
                                <th>Branch</th>
                                <th>Fee Type</th>
                                <th className="num">Amount</th>
                                <th>Date</th>
                                <th>Collected By</th>
                                <th>Deleted By</th>
                                <th>Deleted At</th>
                                <th>Reason</th>
                            </tr>
                        </thead>
                        <tbody>
                            {receipts.length === 0 ? (
                                <tr><td colSpan={12}><EmptyState title="No deleted receipts found" className="!py-8" /></td></tr>
                            ) : (
                                receipts.map((r, idx) => (
                                    <tr key={idx}>
                                        <td className="font-medium text-neutral-900">{r.receipt_no}</td>
                                        <td>{r.student_name}</td>
                                        <td className="text-primary-700">{r.admission_no}</td>
                                        <td className="whitespace-nowrap">{r.class} {r.section}</td>
                                        <td>{r.branch}</td>
                                        <td className="truncate max-w-[150px]" title={r.fee_type_str}>{r.fee_type_str}</td>
                                        <td className="num font-medium text-neutral-900">₹{(r.amount_paid || 0).toLocaleString()}</td>
                                        <td className="whitespace-nowrap">{r.date}</td>
                                        <td>{r.collected_by}</td>
                                        <td className="font-medium text-danger-600">{r.deleted_by}</td>
                                        <td className="whitespace-nowrap text-xs text-danger-600">{r.deleted_at}</td>
                                        <td className="text-danger-600 text-xs italic max-w-[150px] truncate" title={r.cancel_reason}>{r.cancel_reason}</td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
};

export default DeletedReceiptsReport;
