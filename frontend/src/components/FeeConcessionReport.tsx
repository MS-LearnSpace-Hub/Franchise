import React, { useState, useEffect } from 'react';
import api from '../api';
import { Alert, EmptyState, LoadingState, Modal, notify } from '../ui';

const FeeConcessionReport: React.FC = () => {
    const [concessions, setConcessions] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [selectedStudent, setSelectedStudent] = useState<any>(null);
    const [details, setDetails] = useState<any[]>([]);
    const [loadingDetails, setLoadingDetails] = useState(false);

    useEffect(() => {
        fetchReport();
    }, []);

    const fetchReport = async () => {
        try {
            setLoading(true);
            const res = await api.get('/reports/fees/concession-report');
            setConcessions(res.data.concessions || []);
        } catch (err: any) {
            setError(err.response?.data?.error || 'Failed to load report');
        } finally {
            setLoading(false);
        }
    };

    const handleViewDetails = async (student: any) => {
        setSelectedStudent(student);
        try {
            setLoadingDetails(true);
            const res = await api.get(`/reports/fees/concession-details/${student.student_id}`);
            setDetails(res.data.details || []);
        } catch (err: any) {
            notify(err.response?.data?.error || 'Failed to load details', 'error');
            setDetails([]);
        } finally {
            setLoadingDetails(false);
        }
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
                        <p className="page-subtitle">Students with fee concessions and what they have paid</p>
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
                                <th>Student</th>
                                <th>Adm No</th>
                                <th>Class</th>
                                <th>Branch</th>
                                <th>Concession Type</th>
                                <th>Assigned By</th>
                                <th className="num">Total Fee</th>
                                <th className="num">Concession</th>
                                <th className="num">Paid</th>
                                <th className="text-center">Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            {concessions.length === 0 ? (
                                <tr><td colSpan={10}><EmptyState title="No concessions found" className="!py-8" /></td></tr>
                            ) : (
                                concessions.map((c, idx) => (
                                    <tr key={idx}>
                                        <td className="font-medium text-neutral-900">{c.student_name}</td>
                                        <td>{c.admission_no}</td>
                                        <td className="whitespace-nowrap">{c.class} {c.section}</td>
                                        <td>{c.branch}</td>
                                        <td>{c.fee_type_name}</td>
                                        <td>{c.assigned_by}</td>
                                        <td className="num font-medium">₹{(c.total_gross || 0).toLocaleString()}</td>
                                        <td className="num font-medium text-accent-700">₹{(c.total_concession || 0).toLocaleString()}</td>
                                        <td className="num font-medium text-primary-700">₹{(c.total_paid || 0).toLocaleString()}</td>
                                        <td className="text-center">
                                            <button
                                                onClick={() => handleViewDetails(c)}
                                                className="btn btn-secondary btn-sm"
                                            >
                                                View
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Modal for Details */}
            {selectedStudent && (
                <Modal
                    open
                    onClose={() => setSelectedStudent(null)}
                    title="Concession Details"
                    description={<>{selectedStudent.student_name} ({selectedStudent.admission_no})</>}
                    size="lg"
                >
                    {loadingDetails ? (
                        <LoadingState label="Loading details..." />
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
                                        <th>Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {details.length === 0 ? (
                                        <tr><td colSpan={6}><EmptyState title="No details found" className="!py-6" /></td></tr>
                                    ) : (
                                        details.map((d, idx) => (
                                            <tr key={idx}>
                                                <td data-label="Installment" data-primary>{d.installment}</td>
                                                <td data-label="Fee Type" className="text-neutral-600">{d.fee_type}</td>
                                                <td data-label="Total Fee" className="num font-medium">₹{(d.total_fee || 0).toLocaleString()}</td>
                                                <td data-label="Concession" className="num font-medium text-accent-700">₹{(d.concession || 0).toLocaleString()}</td>
                                                <td data-label="Paid" className="num font-medium text-primary-700">₹{(d.paid || 0).toLocaleString()}</td>
                                                <td data-label="Status">
                                                    <span className={`badge badge-dot ${d.status === 'Paid' ? 'badge-success' :
                                                        d.status === 'Partially Paid' ? 'badge-warning' :
                                                            'badge-danger'
                                                        }`}>
                                                        {d.status || 'Unpaid'}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Modal>
            )}
        </div>
    );
};

export default FeeConcessionReport;
