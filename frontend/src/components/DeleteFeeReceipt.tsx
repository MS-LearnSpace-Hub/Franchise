import React, { useState, useEffect, useCallback, useMemo } from 'react';
import api from '../api';
import { useAuth } from '../contexts/AuthContext';
import FeeReceipt from './FeeReceipt';
import { TrashIcon, PrinterIcon, RefreshIcon } from './icons';
import { EmptyState, LoadingState, Modal, notify } from '../ui';
import { getApiErrorCode, getApiErrorMessage } from '../utils/feeCalculations';

interface FeeItem {
    payment_id: number;
    fee_type: string;
    installment: string;
    amount_paid: string;
    concession_amount: string;
    gross_amount: string;
    due_amount: string;
    status: string;
}

interface ReceiptSummary {
    receipt_no: string;
    student_id: number;
    student_name: string;
    admission_no: string;
    enrollment_no: string;
    father_name: string;
    father_phone: string;
    branch: string;
    academic_year: string;
    class_name: string;
    section: string;
    payment_date: string;
    payment_mode: string;
    payment_note: string;
    collected_by: string;
    status: 'A' | 'I';
    cancel_reason: string;
    items: FeeItem[];
    total_paid: string;
    total_concession: string;
    total_gross: string;
    total_due: string;
}

const PREDEFINED_REASONS = [
    "Entered incorrect payment amount",
    "Wrong student / admission number selected",
    "Duplicate payment entry",
    "Cheque bounced / Transaction failed",
    "Student concession applied erroneously",
    "Parent requested refund / adjustment",
    "Other (specify below)"
];

// Reusable Pagination Component consistent with Fee Reports
const Pagination: React.FC<{
    currentPage: number;
    totalPages: number;
    onPageChange: (page: number) => void;
    totalRecords: number;
    perPage: number;
    onPerPageChange: (perPage: number) => void;
}> = ({ currentPage, totalPages, onPageChange, totalRecords, perPage, onPerPageChange }) => {
    if (totalRecords === 0) return null;

    const visiblePages = 3;
    const startPage = Math.max(1, Math.min(currentPage, totalPages - visiblePages + 1));
    const endPage = Math.min(totalPages, startPage + visiblePages - 1);
    const pages = Array.from({ length: Math.max(0, endPage - startPage + 1) }, (_, i) => startPage + i);
    const showLastPage = endPage < totalPages;

    const startRecord = (currentPage - 1) * perPage + 1;
    const endRecord = Math.min(currentPage * perPage, totalRecords);

    return (
        <div className="flex flex-col gap-3 border-t border-neutral-200 bg-neutral-50 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="text-sm text-neutral-600">
                    Showing <span className="font-semibold text-neutral-900">{startRecord}</span> to <span className="font-semibold text-neutral-900">{endRecord}</span> of <span className="font-semibold text-neutral-900">{totalRecords}</span> records
                </span>
                <label className="flex items-center gap-1.5 text-sm text-neutral-600">
                    <span>Rows:</span>
                    <select
                        value={perPage}
                        onChange={(e) => onPerPageChange(Number(e.target.value))}
                        className="select input-sm w-auto"
                    >
                        <option value={10}>10</option>
                        <option value={25}>25</option>
                        <option value={50}>50</option>
                        <option value={100}>100</option>
                    </select>
                </label>
            </div>

            {totalPages > 1 && (
                <nav aria-label="Pagination" className="flex flex-wrap items-center gap-1">
                    <button
                        type="button"
                        disabled={currentPage === 1}
                        onClick={() => onPageChange(currentPage - 1)}
                        className="btn btn-secondary btn-sm mr-1"
                    >
                        Previous
                    </button>

                    {pages.map((p) => (
                        <button
                            type="button"
                            key={p}
                            onClick={() => onPageChange(p)}
                            aria-current={currentPage === p ? 'page' : undefined}
                            className={`btn btn-sm min-w-[2rem] px-2 ${currentPage === p
                                ? 'btn-primary'
                                : 'btn-ghost'
                                }`}
                        >
                            {p}
                        </button>
                    ))}

                    {showLastPage && (
                        <>
                            <span className="px-1 text-neutral-400" aria-hidden="true">...</span>
                            <button
                                type="button"
                                onClick={() => onPageChange(totalPages)}
                                aria-current={currentPage === totalPages ? 'page' : undefined}
                                className={`btn btn-sm min-w-[2rem] px-2 ${currentPage === totalPages
                                    ? 'btn-primary'
                                    : 'btn-ghost'
                                    }`}
                            >
                                {totalPages}
                            </button>
                        </>
                    )}

                    <button
                        type="button"
                        disabled={currentPage === totalPages}
                        onClick={() => onPageChange(currentPage + 1)}
                        className="btn btn-secondary btn-sm ml-1"
                    >
                        Next
                    </button>
                </nav>
            )}
        </div>
    );
};

const DeleteFeeReceipt: React.FC = () => {
    const { user, hasPermission } = useAuth();

    // Permissions
    const canDeleteReceipt =
        hasPermission('fees.fee.delete-fee-receipt', 'delete') ||
        hasPermission('fees.fee.delete-fee-receipt', 'write') ||
        hasPermission('fees.fee.take-fee', 'delete');

    const canReadReceipts =
        hasPermission('fees.fee.delete-fee-receipt', 'read') ||
        canDeleteReceipt ||
        hasPermission('fees.fee.fee-reports', 'read') ||
        hasPermission('fees.fee.take-fee', 'read');

    // Filter states
    const [searchTerm, setSearchTerm] = useState('');
    const [receiptNoSearch, setReceiptNoSearch] = useState('');
    const [selectedClass, setSelectedClass] = useState('');
    const [selectedSection, setSelectedSection] = useState('');
    const [statusFilter, setStatusFilter] = useState<'all' | 'A' | 'I'>('all');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');

    // Pagination states
    const [currentPage, setCurrentPage] = useState(1);
    const [perPage, setPerPage] = useState(10);

    // Classes & Sections list
    const [classes, setClasses] = useState<string[]>([]);
    const [sections, setSections] = useState<string[]>([]);

    // Data states
    const [receipts, setReceipts] = useState<ReceiptSummary[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);

    // Cancel modal states
    const [receiptToCancel, setReceiptToCancel] = useState<ReceiptSummary | null>(null);
    const [selectedReasonOption, setSelectedReasonOption] = useState(PREDEFINED_REASONS[0]);
    const [customReason, setCustomReason] = useState('');
    const [isCancelling, setIsCancelling] = useState(false);

    // Print Receipt states
    const [receiptDataForPrint, setReceiptDataForPrint] = useState<any | null>(null);
    const [loadingReceiptData, setLoadingReceiptData] = useState(false);

    // Fetch classes for filtering
    useEffect(() => {
        const fetchClasses = async () => {
            try {
                const res = await api.get('/classes');
                if (res.data && res.data.classes) {
                    const classNames = Array.from(
                        new Set(res.data.classes.map((c: any) => String(c.class_name || c.name)))
                    ).filter(Boolean) as string[];
                    setClasses(classNames);
                }
            } catch (err) {
                console.error("Error fetching classes:", err);
            }
        };
        fetchClasses();
    }, []);

    // Fetch sections dynamically when selectedClass changes
    useEffect(() => {
        const fetchSections = async () => {
            if (!selectedClass) {
                setSections([]);
                setSelectedSection('');
                return;
            }
            try {
                const branch = localStorage.getItem('currentBranch') || 'All';
                const academicYear = localStorage.getItem('academicYear') || '';
                const response = await api.get('/sections', {
                    params: {
                        class: selectedClass,
                        branch: branch === 'All Branches' || branch === 'All' ? 'All' : branch,
                        academic_year: academicYear
                    }
                });
                const fetchedSections = (response.data.sections || []).map((s: any) =>
                    typeof s === 'object' ? s.section : String(s)
                );
                setSections(fetchedSections);
            } catch (error) {
                console.error('Error fetching sections:', error);
                setSections([]);
            }
        };
        fetchSections();
    }, [selectedClass]);

    // Fetch Receipts
    const fetchReceipts = useCallback(async () => {
        if (!canReadReceipts) return;
        setLoading(true);
        setError(null);
        try {
            const params = new URLSearchParams();
            if (searchTerm.trim()) params.append('search', searchTerm.trim());
            if (receiptNoSearch.trim()) params.append('receipt_no', receiptNoSearch.trim());
            if (selectedClass) params.append('class', selectedClass);
            if (selectedSection) params.append('section', selectedSection);
            if (statusFilter !== 'all') params.append('status', statusFilter);
            if (startDate) params.append('start_date', startDate);
            if (endDate) params.append('end_date', endDate);

            const res = await api.get(`/fees/receipts/search?${params.toString()}`);
            setReceipts(res.data.receipts || []);
            setCurrentPage(1); // Reset to page 1 on new search
        } catch (err: any) {
            console.error("Error searching receipts:", err);
            setError(getApiErrorMessage(err, "Failed to fetch fee receipts"));
        } finally {
            setLoading(false);
        }
    }, [canReadReceipts, searchTerm, receiptNoSearch, selectedClass, selectedSection, statusFilter, startDate, endDate]);

    // Initial and filter-change fetch
    useEffect(() => {
        fetchReceipts();
    }, [statusFilter, selectedClass, selectedSection]);

    const handleSearchSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        fetchReceipts();
    };

    const handleResetFilters = () => {
        setSearchTerm('');
        setReceiptNoSearch('');
        setSelectedClass('');
        setSelectedSection('');
        setStatusFilter('all');
        setStartDate('');
        setEndDate('');
        setCurrentPage(1);
        setTimeout(() => {
            fetchReceipts();
        }, 50);
    };

    // Open Cancel Modal
    const handleOpenCancelModal = (receipt: ReceiptSummary) => {
        setReceiptToCancel(receipt);
        setSelectedReasonOption(PREDEFINED_REASONS[0]);
        setCustomReason('');
        setError(null);
        setSuccessMessage(null);
    };

    // Perform Cancellation
    const handleConfirmCancel = async () => {
        if (!receiptToCancel) return;

        const finalReason = selectedReasonOption === "Other (specify below)"
            ? customReason.trim()
            : customReason.trim()
                ? `${selectedReasonOption} - ${customReason.trim()}`
                : selectedReasonOption;

        if (!finalReason) {
            notify("Please provide a cancellation reason.", 'warning');
            return;
        }

        setIsCancelling(true);
        try {
            const res = await api.post(`/fees/receipt/${encodeURIComponent(receiptToCancel.receipt_no)}/cancel`, {
                reason: finalReason
            });

            setSuccessMessage(res.data.message || `Receipt #${receiptToCancel.receipt_no} has been cancelled successfully.`);
            setReceiptToCancel(null);
            fetchReceipts();
        } catch (err: any) {
            console.error("Error cancelling receipt:", err);
            // The fee service answers with { error, error_code }. Its message names the exact
            // blocker (remitted cash, linked remittance, locked record), so it stays on screen
            // until dismissed.
            const errorCode = getApiErrorCode(err);
            notify(getApiErrorMessage(err, "Failed to cancel receipt."), 'error', { duration: 0 });
            if (errorCode === 'ALREADY_CANCELLED' || errorCode === 'RECEIPT_NOT_FOUND') {
                // The list on screen is out of date: close the dialog and reload it.
                setReceiptToCancel(null);
                fetchReceipts();
            }
        } finally {
            setIsCancelling(false);
        }
    };

    // Handle Print Receipt
    const handlePrintReceipt = async (receiptNo: string) => {
        setLoadingReceiptData(true);
        try {
            const res = await api.get(`/reports/fees/receipt/${encodeURIComponent(receiptNo)}`);
            const payments = res.data.payments || [];
            if (payments.length === 0) {
                notify("Receipt details not found.", 'warning');
                return;
            }

            const totalPaid = payments.reduce((sum: number, p: any) => sum + parseFloat(p.amount || p.amount_paid || 0), 0);
            const totalConcession = payments.reduce((sum: number, p: any) => sum + parseFloat(p.concession || p.concession_amount || 0), 0);
            const totalGross = payments.reduce(
                (sum: number, p: any) =>
                    sum +
                    (parseFloat(p.previous_due || 0) ||
                        parseFloat(p.amount_paid || p.amount || 0) +
                            parseFloat(p.due_amount || 0) +
                            parseFloat(p.concession_amount || p.concession || 0) ||
                        parseFloat(p.gross_amount || 0)),
                0
            );
            const totalDue = payments.reduce((sum: number, p: any) => sum + parseFloat(p.due_amount || 0), 0);

            const formatted = {
                studentName: res.data.studentName || payments[0]?.name || "N/A",
                fatherName: res.data.fatherName || payments[0]?.fatherName || "N/A",
                fatherPhone: res.data.fatherPhone || payments[0]?.fatherPhone || "N/A",
                admissionNo: res.data.admissionNo || payments[0]?.admNo || "N/A",
                branch: res.data.branch || payments[0]?.branch || "N/A",
                className: res.data.className || payments[0]?.class || "N/A",
                receiptNo: receiptNo,
                paymentDate: res.data.paymentDate || payments[0]?.payment_date,
                paymentMode: res.data.paymentMode || payments[0]?.mode || "Cash",
                paymentNote: res.data.paymentNote || "",
                items: payments.map((p: any) => {
                    const paid = parseFloat(p.amount_paid || p.amount || 0);
                    const due = parseFloat(p.due_amount || 0);
                    const concession = parseFloat(p.concession_amount || p.concession || 0);
                    const amount =
                        parseFloat(p.previous_due || 0) ||
                        paid + due + concession ||
                        parseFloat(p.gross_amount || 0);
                    return {
                        title: `${p.fee_type || ''} ${p.installment || p.installment_name || ''}`.trim() || 'Fee Item',
                        amount: amount,
                        amount_paid: paid,
                        paid: paid,
                        due_amount: due,
                        due: due,
                        payable: amount
                    };
                }),
                amount: totalGross,
                concession: totalConcession,
                payable: totalGross - totalConcession,
                paid: totalPaid,
                due: totalDue
            };

            setReceiptDataForPrint(formatted);
        } catch (err: any) {
            console.error("Error loading receipt for print:", err);
            notify(getApiErrorMessage(err, "Failed to load receipt details."), 'error');
        } finally {
            setLoadingReceiptData(false);
        }
    };

    // Calculate Summary Stats
    const activeCount = receipts.filter(r => r.status === 'A').length;
    const cancelledCount = receipts.filter(r => r.status === 'I').length;
    const totalCollected = receipts
        .filter(r => r.status === 'A')
        .reduce((sum, r) => sum + parseFloat(r.total_paid || '0'), 0);

    // Paginated records calculation
    const totalPages = Math.ceil(receipts.length / perPage) || 1;
    const paginatedReceipts = useMemo(() => {
        const start = (currentPage - 1) * perPage;
        return receipts.slice(start, start + perPage);
    }, [receipts, currentPage, perPage]);

    if (!canReadReceipts) {
        return (
            <div className="mx-auto max-w-2xl">
                <div className="alert alert-danger" role="alert">
                    <div className="min-w-0">
                        <h3 className="font-semibold">Access Restricted</h3>
                        <p className="mt-0.5">You do not have permission to view or delete fee receipts.</p>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {/* Header */}
            <div className="page-header">
                <div className="min-w-0">
                    <h1 className="page-title">Delete / Cancel Fee Receipt</h1>
                    <p className="page-subtitle">
                        Search and cancel erroneous fee receipts. Cancelling will revert student fee ledger balances and mark receipt as cancelled.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={fetchReceipts}
                        disabled={loading}
                        className="btn btn-secondary w-full sm:w-auto"
                    >
                        <RefreshIcon className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                        Refresh
                    </button>
                </div>
            </div>

            {/* Notification Messages */}
            {successMessage && (
                <div className="alert alert-success" role="status">
                    <span aria-hidden="true">✓</span>
                    <span className="min-w-0 flex-1 break-words font-medium">{successMessage}</span>
                    <button type="button" onClick={() => setSuccessMessage(null)} aria-label="Dismiss message" className="-m-1 rounded p-1 opacity-70 hover:opacity-100">✕</button>
                </div>
            )}

            {error && (
                <div className="alert alert-danger" role="alert">
                    <span aria-hidden="true">⚠</span>
                    <span className="min-w-0 flex-1 break-words font-medium">{error}</span>
                    <button type="button" onClick={() => setError(null)} aria-label="Dismiss error" className="-m-1 rounded p-1 opacity-70 hover:opacity-100">✕</button>
                </div>
            )}

            {/* Stats Overview */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
                <div className="kpi min-w-0 p-3 sm:p-4">
                    <div className="kpi-icon hidden bg-primary-50 font-bold text-primary-700 sm:flex" aria-hidden="true">
                        #
                    </div>
                    <div className="min-w-0">
                        <p className="kpi-label">Total Found</p>
                        <p className="kpi-value text-xl sm:text-2xl">{receipts.length}</p>
                    </div>
                </div>

                <div className="kpi min-w-0 p-3 sm:p-4">
                    <div className="kpi-icon hidden bg-accent-50 font-bold text-accent-700 sm:flex" aria-hidden="true">
                        ✓
                    </div>
                    <div className="min-w-0">
                        <p className="kpi-label">Active Receipts</p>
                        <p className="kpi-value text-xl sm:text-2xl">{activeCount}</p>
                    </div>
                </div>

                <div className="kpi min-w-0 p-3 sm:p-4">
                    <div className="kpi-icon hidden bg-danger-50 font-bold text-danger-600 sm:flex" aria-hidden="true">
                        ✕
                    </div>
                    <div className="min-w-0">
                        <p className="kpi-label">Cancelled Receipts</p>
                        <p className="kpi-value text-xl sm:text-2xl">{cancelledCount}</p>
                    </div>
                </div>

                <div className="kpi min-w-0 p-3 sm:p-4">
                    <div className="kpi-icon hidden bg-primary-50 font-bold text-primary-700 sm:flex" aria-hidden="true">
                        ₹
                    </div>
                    <div className="min-w-0">
                        <p className="kpi-label">Active Total Paid</p>
                        <p className="kpi-value break-words text-xl sm:text-2xl">₹{totalCollected.toLocaleString('en-IN')}</p>
                    </div>
                </div>
            </div>

            {/* Search & Filter Card */}
            <div className="card card-body">
                <form onSubmit={handleSearchSubmit} className="space-y-4">
                    {/* Primary Search Bar */}
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:gap-4">
                        <div className="md:col-span-4">
                            <label htmlFor="dfr-receipt-no" className="label">
                                Exact Receipt Number
                            </label>
                            <input
                                id="dfr-receipt-no"
                                type="text"
                                value={receiptNoSearch}
                                onChange={(e) => setReceiptNoSearch(e.target.value)}
                                placeholder="e.g. 10, 1024, REC-2026..."
                                className="input"
                            />
                        </div>

                        <div className="md:col-span-5">
                            <label htmlFor="dfr-search" className="label">
                                Search Student / Adm No / Name
                            </label>
                            <input
                                id="dfr-search"
                                type="text"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="Student name, admission no, or enrollment no..."
                                className="input"
                            />
                        </div>

                        <div className="flex items-end gap-2 md:col-span-3">
                            <button
                                type="submit"
                                className="btn btn-primary flex-1"
                            >
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                                </svg>
                                Search
                            </button>
                            <button
                                type="button"
                                onClick={handleResetFilters}
                                className="btn btn-secondary"
                            >
                                Reset
                            </button>
                        </div>
                    </div>

                    {/* Secondary Filters */}
                    <div className="grid grid-cols-2 gap-3 border-t border-neutral-200 pt-4 md:grid-cols-5">
                        <div className="col-span-2 md:col-span-1">
                            <label htmlFor="dfr-status" className="label">Status</label>
                            <select
                                id="dfr-status"
                                value={statusFilter}
                                onChange={(e) => {
                                    setStatusFilter(e.target.value as any);
                                    setCurrentPage(1);
                                }}
                                className="select"
                            >
                                <option value="all">All Receipts (Active & Cancelled)</option>
                                <option value="A">Active Only</option>
                                <option value="I">Cancelled Only</option>
                            </select>
                        </div>

                        <div>
                            <label htmlFor="dfr-class" className="label">Class</label>
                            <select
                                id="dfr-class"
                                value={selectedClass}
                                onChange={(e) => {
                                    setSelectedClass(e.target.value);
                                    setSelectedSection('');
                                    setCurrentPage(1);
                                }}
                                className="select"
                            >
                                <option value="">All Classes</option>
                                {classes.map(c => (
                                    <option key={c} value={c}>{c}</option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label htmlFor="dfr-section" className="label">Section</label>
                            <select
                                id="dfr-section"
                                value={selectedSection}
                                onChange={(e) => {
                                    setSelectedSection(e.target.value);
                                    setCurrentPage(1);
                                }}
                                disabled={!selectedClass || sections.length === 0}
                                className="select disabled:bg-neutral-100 disabled:text-neutral-400"
                            >
                                <option value="">All Sections</option>
                                {sections.map((s, idx) => (
                                    <option key={idx} value={s}>{s}</option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label htmlFor="dfr-from" className="label">From Date</label>
                            <input
                                id="dfr-from"
                                type="date"
                                value={startDate}
                                onChange={(e) => {
                                    setStartDate(e.target.value);
                                    setCurrentPage(1);
                                }}
                                className="input"
                            />
                        </div>

                        <div>
                            <label htmlFor="dfr-to" className="label">To Date</label>
                            <input
                                id="dfr-to"
                                type="date"
                                value={endDate}
                                onChange={(e) => {
                                    setEndDate(e.target.value);
                                    setCurrentPage(1);
                                }}
                                className="input"
                            />
                        </div>
                    </div>
                </form>
            </div>

            {/* Receipts Table & Pagination */}
            <div className="card flex flex-col overflow-hidden">
                <div className="flex items-center justify-between gap-3 border-b border-neutral-200 px-4 py-3 sm:px-5">
                    <h2 className="section-title">
                        Fee Receipts List ({receipts.length})
                    </h2>
                    <span className="shrink-0 text-xs text-neutral-500">
                        Page {currentPage} of {totalPages}
                    </span>
                </div>

                <div className="flex-1 overflow-x-auto p-3 sm:p-0">
                    <table className="data-table table-stack">
                        <thead>
                            <tr>
                                <th>Receipt No</th>
                                <th>Date</th>
                                <th>Student Info</th>
                                <th>Class / Sec</th>
                                <th>Fee Details</th>
                                <th className="num">Amount</th>
                                <th className="num">Concession</th>
                                <th>Mode</th>
                                <th>Status</th>
                                <th className="actions">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading ? (
                                <tr>
                                    <td colSpan={10}>
                                        <LoadingState label="Loading fee receipts..." />
                                    </td>
                                </tr>
                            ) : paginatedReceipts.length === 0 ? (
                                <tr>
                                    <td colSpan={10}>
                                        <EmptyState
                                            title="No receipts found"
                                            description="Try changing your search keywords, receipt number or date filters."
                                        />
                                    </td>
                                </tr>
                            ) : (
                                paginatedReceipts.map((r) => {
                                    const isCancelled = r.status === 'I';
                                    return (
                                        <tr
                                            key={r.receipt_no}
                                            className={isCancelled ? 'bg-danger-50/40' : ''}
                                        >
                                            {/* Receipt No */}
                                            <td data-label="Receipt No" data-primary className="whitespace-nowrap font-semibold text-neutral-900">
                                                <div>
                                                    #{r.receipt_no}
                                                    <div className="text-xs font-normal text-neutral-500">{r.academic_year}</div>
                                                </div>
                                            </td>

                                            {/* Date */}
                                            <td data-label="Date" className="whitespace-nowrap">
                                                {r.payment_date || 'N/A'}
                                            </td>

                                            {/* Student Details */}
                                            <td data-label="Student Info">
                                                <div className="min-w-0">
                                                    <div className="font-semibold text-neutral-900">{r.student_name}</div>
                                                    <div className="text-xs text-neutral-500">Adm: {r.admission_no || 'N/A'} {r.branch ? `• ${r.branch}` : ''}</div>
                                                </div>
                                            </td>

                                            {/* Class / Section */}
                                            <td data-label="Class / Sec" className="whitespace-nowrap">
                                                {r.class_name ? `${r.class_name} ${r.section ? `(${r.section})` : ''}` : 'N/A'}
                                            </td>

                                            {/* Fee Details */}
                                            <td data-label="Fee Details">
                                                <div className="max-w-xs space-y-0.5">
                                                    {r.items.map((it, idx) => (
                                                        <div key={idx} className="flex flex-wrap items-center justify-end gap-1 text-xs text-neutral-700 sm:justify-start">
                                                            <span className="font-medium">{it.fee_type}</span>
                                                            {it.installment && it.installment !== 'One-Time' && (
                                                                <span className="text-neutral-500">({it.installment})</span>
                                                            )}
                                                            <span className="text-neutral-400" aria-hidden="true">•</span>
                                                            <span className="tabular-nums text-neutral-600">₹{parseFloat(it.amount_paid).toLocaleString('en-IN')}</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            </td>

                                            {/* Total Amount */}
                                            <td data-label="Amount" className="num whitespace-nowrap font-semibold text-neutral-900">
                                                ₹{parseFloat(r.total_paid).toLocaleString('en-IN')}
                                            </td>

                                            {/* Total Concession */}
                                            <td data-label="Concession" className="num whitespace-nowrap">
                                                {parseFloat(r.total_concession) > 0 ? `₹${parseFloat(r.total_concession).toLocaleString('en-IN')}` : '₹0'}
                                            </td>

                                            {/* Mode */}
                                            <td data-label="Mode" className="whitespace-nowrap">
                                                <span className="badge badge-neutral">
                                                    {r.payment_mode || 'Cash'}
                                                </span>
                                            </td>

                                            {/* Status */}
                                            <td data-label="Status">
                                                {isCancelled ? (
                                                    <div className="inline-flex flex-col items-end sm:items-start">
                                                        <span className="badge badge-danger badge-dot">
                                                            Cancelled
                                                        </span>
                                                        {r.cancel_reason && (
                                                            <span className="mt-0.5 max-w-[150px] truncate text-xs text-danger-700" title={r.cancel_reason}>
                                                                {r.cancel_reason}
                                                            </span>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span className="badge badge-success badge-dot">
                                                        Active
                                                    </span>
                                                )}
                                            </td>

                                            {/* Actions */}
                                            <td className="actions">
                                                <div className="flex items-center justify-end gap-2">
                                                    {/* Print / View Button */}
                                                    <button
                                                        type="button"
                                                        onClick={() => handlePrintReceipt(r.receipt_no)}
                                                        disabled={loadingReceiptData}
                                                        title="View / Print Receipt"
                                                        aria-label={`View / Print Receipt #${r.receipt_no}`}
                                                        className="btn btn-secondary btn-sm px-2"
                                                    >
                                                        <PrinterIcon className="w-4 h-4" />
                                                    </button>

                                                    {/* Cancel / Delete Button */}
                                                    {canDeleteReceipt && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenCancelModal(r)}
                                                            disabled={isCancelled}
                                                            title={isCancelled ? "Already cancelled" : "Delete / Cancel this Receipt"}
                                                            aria-label={isCancelled ? `Receipt #${r.receipt_no} already cancelled` : `Delete / Cancel Receipt #${r.receipt_no}`}
                                                            className="btn btn-danger-outline btn-sm px-2"
                                                        >
                                                            <TrashIcon className="w-4 h-4" />
                                                            <span>Cancel</span>
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Pagination Controls */}
                <Pagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    onPageChange={(p) => setCurrentPage(p)}
                    totalRecords={receipts.length}
                    perPage={perPage}
                    onPerPageChange={(n) => {
                        setPerPage(n);
                        setCurrentPage(1);
                    }}
                />
            </div>

            {/* Cancel Confirmation Modal */}
            {receiptToCancel && (
                <Modal
                    open
                    onClose={() => {
                        if (!isCancelling) setReceiptToCancel(null);
                    }}
                    closeOnBackdrop={false}
                    title={<>Cancel Fee Receipt #{receiptToCancel.receipt_no}</>}
                    description={
                        <>
                            Student: <span className="font-semibold">{receiptToCancel.student_name}</span> (Adm: {receiptToCancel.admission_no})
                        </>
                    }
                    footer={
                        <>
                            <button
                                type="button"
                                onClick={() => setReceiptToCancel(null)}
                                disabled={isCancelling}
                                className="btn btn-secondary"
                            >
                                Close / Keep Active
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmCancel}
                                disabled={isCancelling}
                                className="btn btn-danger"
                            >
                                {isCancelling ? (
                                    <>
                                        <RefreshIcon className="w-4 h-4 animate-spin" />
                                        Cancelling...
                                    </>
                                ) : (
                                    <>
                                        <TrashIcon className="w-4 h-4" />
                                        Confirm & Cancel Receipt
                                    </>
                                )}
                            </button>
                        </>
                    }
                >
                    <div className="space-y-4">
                        <div className="alert alert-warning">
                            <span aria-hidden="true">⚠</span>
                            <div className="min-w-0 space-y-1">
                                <p className="font-semibold">
                                    Warning: Financial Ledger Reversal
                                </p>
                                <p>
                                    Cancelling this receipt (Amount: <strong>₹{parseFloat(receiptToCancel.total_paid).toLocaleString('en-IN')}</strong>) will immediately revert all associated fee payments. The student's due balances will be restored.
                                </p>
                            </div>
                        </div>

                        {/* Predefined Reason Selection */}
                        <div>
                            <label htmlFor="dfr-cancel-reason" className="label label-required">
                                Select Cancellation Reason
                            </label>
                            <select
                                id="dfr-cancel-reason"
                                value={selectedReasonOption}
                                onChange={(e) => setSelectedReasonOption(e.target.value)}
                                className="select"
                            >
                                {PREDEFINED_REASONS.map((reason, idx) => (
                                    <option key={idx} value={reason}>{reason}</option>
                                ))}
                            </select>
                        </div>

                        {/* Custom Reason Details */}
                        <div>
                            <label htmlFor="dfr-cancel-remarks" className="label">
                                Additional Remarks / Details {selectedReasonOption === "Other (specify below)" ? "*" : "(Optional)"}
                            </label>
                            <textarea
                                id="dfr-cancel-remarks"
                                value={customReason}
                                onChange={(e) => setCustomReason(e.target.value)}
                                rows={3}
                                placeholder="Explain why this receipt is being deleted..."
                                className="textarea"
                            />
                        </div>
                    </div>
                </Modal>
            )}

            {/* Printable Receipt Modal */}
            {receiptDataForPrint && (
                <FeeReceipt
                    receiptData={receiptDataForPrint}
                    onClose={() => setReceiptDataForPrint(null)}
                />
            )}
        </div>
    );
};

export default DeleteFeeReceipt;
