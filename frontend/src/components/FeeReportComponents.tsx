import React, { useState, useEffect, useMemo } from 'react';
import api from '../api';
import { hasPermission } from '../utils/permissions';
import { ChevronDownIcon, PrinterIcon, EyeIcon } from './icons';
import * as XLSX from "xlsx";
import { saveAs } from "file-saver";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { Alert, EmptyState, LoadingState, Modal, notify } from '../ui';

// Types 
export interface Receipt {
    receipt_no: string;
    student_name: string;
    admission_no?: string;
    class?: string;
    section?: string;
    branch?: string;
    amount: number;
    amount_paid?: number;
    due_amount?: number;
    gross_amount?: number;
    concession?: number;
    net_payable?: number;
    mode?: string;
    fee_type_str?: string;
    note?: string;
    collected_by?: string;
    date?: string;
    time?: string;
    transaction_id?: string;
}

interface ReportProps {
    onViewReceipt: (receiptNo: string) => void;
    forcedStatus?: 'A' | 'I' | 'All';
    forcedConcession?: boolean;
}
// --------------------------------------------------------------------------
// Date Formatting Helper
// --------------------------------------------------------------------------
export const formatDateDDMMYYYY = (dateStr: string | undefined | null): string => {
    if (!dateStr) return '-';

    try {
        // Handle if already in DD-MM-YYYY format
        if (/^\d{2}-\d{2}-\d{4}$/.test(dateStr)) {
            return dateStr;
        }

        // Handle YYYY-MM-DD format
        if (/^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
            const datePart = dateStr.split('T')[0]; // Remove time part if present
            const [year, month, day] = datePart.split('-');
            return `${day}-${month}-${year}`;
        }

        // Handle other formats via Date object
        const date = new Date(dateStr);
        if (!isNaN(date.getTime())) {
            const day = String(date.getDate()).padStart(2, '0');
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const year = date.getFullYear();
            return `${day}-${month}-${year}`;
        }

        return dateStr; // Return as-is if can't parse
    } catch {
        return dateStr || '-';
    }
};
// --------------------------------------------------------------------------
// Shared Components
// --------------------------------------------------------------------------

export const StatCard = ({ label, value, subtext }: any) => {
    return (
        <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-xs">
            <p className="kpi-label">{label}</p>
            <p className="kpi-value mt-1 break-words">
                {typeof value === 'number' && (label.toLowerCase().includes('amount') || label.toLowerCase().includes('total')) ? `₹${value.toLocaleString('en-IN')}` : value}
            </p>
            {subtext && <p className="mt-1 text-xs text-neutral-500">{subtext}</p>}
        </div>
    );
};

// Reusable Filter Wrapper
export const FilterContainer = ({ children }: { children: React.ReactNode }) => (
    <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 sm:p-4">
        <h3 className="eyebrow mb-3">Filters</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-3">
            {children}
        </div>
    </div>
);

// Reusable Pagination Component
export const Pagination = ({ currentPage, totalPages, onPageChange, totalRecords, perPage }: any) => {
    if (totalPages <= 1) return null;

    const visiblePages = 3;
    const startPage = Math.max(1, Math.min(currentPage, totalPages - visiblePages + 1));
    const endPage = Math.min(totalPages, startPage + visiblePages - 1);
    const pages = Array.from({ length: endPage - startPage + 1 }, (_, i) => startPage + i);
    const showLastPage = endPage < totalPages;

    return (
        <nav aria-label="Pagination" className="flex flex-col gap-3 border-t border-neutral-200 bg-neutral-50 px-3 py-3 md:flex-row md:items-center md:justify-between">
            <span className="text-sm text-neutral-500">
                Showing {((currentPage - 1) * perPage) + 1} to {Math.min(currentPage * perPage, totalRecords)} of {totalRecords} records
            </span>
            <div className="flex items-center gap-1 flex-wrap">
                <button
                    disabled={currentPage === 1}
                    onClick={() => onPageChange(currentPage - 1)}
                    className="btn btn-secondary btn-sm mr-1"
                >
                    Previous
                </button>

                {pages.map(p => (
                    <button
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
                        <span className="px-1 text-sm text-neutral-400" aria-hidden="true">...</span>
                        <button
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
                    disabled={currentPage === totalPages}
                    onClick={() => onPageChange(currentPage + 1)}
                    className="btn btn-secondary btn-sm ml-1"
                >
                    Next
                </button>
            </div>
        </nav>
    );
};

// HOOK: Dynamic Sections based on Class
// Due report rows: the due is worked out from fee - concession - paid
// (calculated_due_amount); the stored figure is only shown when it disagrees.
const dueRowNumber = (v: unknown): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};
export const dueRowDue = (s: any): number => dueRowNumber(s?.calculated_due_amount ?? s?.due_amount);
export const dueRowStoredDue = (s: any): number => dueRowNumber(s?.stored_due_amount ?? s?.due_amount);
export const dueRowPaid = (s: any): number => dueRowNumber(s?.paid_amount);
export const dueRowFee = (s: any): number => dueRowNumber(s?.gross_fee ?? s?.total_fee);
export const dueRowConcession = (s: any): number => dueRowNumber(s?.concession);
export const dueRowHasMismatch = (s: any): boolean => Boolean(s?.has_balance_discrepancy);

export const useClassSections = (selectedClass: string) => {
    const [sections, setSections] = useState<string[]>(['All']);

    useEffect(() => {
        if (!selectedClass || selectedClass === 'All') {
            setSections(['All']);
            return;
        }

        const fetchSections = async () => {
            try {
                const res = await api.get(`/sections?class=${selectedClass}`);
                const secs = res.data.sections || [];
                setSections(['All', ...secs]);
            } catch (err) {
                console.error("Failed to fetch sections", err);
                setSections(['All']);
            }
        };
        fetchSections();
    }, [selectedClass]);

    return sections;
};

// Logic Helpers
// Logic Helpers
const filterData = (data: any[], filters: any) => {
    if (!data) return [];
    const filtered = data.filter(r => {
        if (filters.class && filters.class !== 'All' && r.class !== filters.class) return false;
        if (filters.section && filters.section !== 'All' && r.section !== filters.section) return false;
        if (filters.feeType && filters.feeType !== 'All' && !r.fee_type_str?.includes(filters.feeType)) return false;
        if (filters.mode && filters.mode !== 'All' && r.mode !== filters.mode) return false;
        if (filters.collector && filters.collector !== 'All' && r.collected_by !== filters.collector) return false;
        return true;
    });
    if (filters.feeType && filters.feeType !== 'All') {
        return filtered.map(r => {
            if (!r.line_items || !Array.isArray(r.line_items)) return r;

            const matchingItems = r.line_items.filter((item: any) => item.fee_type_str?.includes(filters.feeType));
            if (matchingItems.length === 0) return r; // Fallback

            const newAmountPaid = matchingItems.reduce((sum: number, item: any) => sum + (Number(item.amount_paid) || 0), 0);
            const newGross = matchingItems.reduce((sum: number, item: any) => sum + (Number(item.gross_amount) || 0), 0);
            const newConcession = matchingItems.reduce((sum: number, item: any) => sum + (Number(item.concession) || 0), 0);
            const newDue = matchingItems.reduce((sum: number, item: any) => sum + (Number(item.due_amount) || 0), 0);
            const newNet = matchingItems.reduce((sum: number, item: any) => sum + (Number(item.net_payable) || 0), 0);

            const uniqueFeeTypes = Array.from(new Set(matchingItems.map((item: any) => item.fee_type_str))).join(", ");

            return {
                ...r,
                amount_paid: newAmountPaid,
                amount: newAmountPaid,
                gross_amount: newGross,
                concession: newConcession,
                due_amount: newDue,
                net_payable: newNet,
                fee_type_str: uniqueFeeTypes
            };
        });
    }

    return filtered;
};


const calculateSummary = (receipts: any[]) => {
    const total = receipts.reduce((sum, r) => sum + Number(r.amount_paid || r.amount || 0), 0);
    const modeMap: Record<string, number> = {};
    const modeCount: Record<string, number> = {};
    const userMap: Record<string, { user: string, count: number, amount: number, branch: string }> = {};

    let cashTransactionsCount = 0;
    let digitalTransactionsCount = 0;

    receipts.forEach(r => {
        const amt = Number(r.amount_paid || r.amount || 0);
        const m = r.mode || 'Unknown';
        modeMap[m] = (modeMap[m] || 0) + amt;
        modeCount[m] = (modeCount[m] || 0) + 1;

        if (m.toLowerCase() === 'cash') {
            cashTransactionsCount++;
        } else if (['upi', 'card', 'bank transfer', 'online'].includes(m.toLowerCase())) {
            digitalTransactionsCount++;
        }

        const u = r.collected_by || 'Unknown';
        const b = r.branch || '-';
        const key = `${u}|${b}`;

        if (!userMap[key]) {
            userMap[key] = { user: u, count: 0, amount: 0, branch: b };
        }
        userMap[key].count += 1;
        userMap[key].amount += amt;
    });

    const collectedBySummary = Object.values(userMap);
    return { total, modeMap, modeCount, cashTransactionsCount, digitalTransactionsCount, collectedBySummary };
};

const SummaryTables = ({ modeSummary, collectedBySummary, totalCollection }: {
    modeSummary: Record<string, number>;
    collectedBySummary: any[];
    totalCollection: number;
}) => (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Payment Mode Table */}
        <div className="card overflow-hidden">
            <div className="card-header">
                <h4 className="section-title">Payment Mode Summary</h4>
            </div>
            <div className="table-wrap rounded-none border-0">
                <table className="data-table">
                    <thead>
                        <tr>
                            <th>Payment Mode</th>
                            <th className="num">Amount</th>
                        </tr>
                    </thead>
                    <tbody>
                        {Object.entries(modeSummary || {}).map(([mode, amt]: any) => (
                            <tr key={mode}>
                                <td className="font-medium">{mode}</td>
                                <td className="num">₹{Number(amt).toLocaleString()}</td>
                            </tr>
                        ))}
                        <tr>
                            <td className="bg-neutral-50 font-semibold text-neutral-900">Total</td>
                            <td className="num bg-neutral-50 font-semibold text-neutral-900">₹{totalCollection.toLocaleString()}</td>
                        </tr>
                    </tbody>
                </table>
            </div>
        </div>

        {/* Collected By Table */}
        <div className="card overflow-hidden">
            <div className="card-header">
                <h4 className="section-title">Collected By Summary</h4>
            </div>
            <div className="table-wrap rounded-none border-0">
                <table className="data-table">
                    <thead>
                        <tr>
                            <th>Collected By</th>
                            <th>Branch</th>
                            <th className="text-center">Count</th>
                            <th className="num">Amount</th>
                        </tr>
                    </thead>
                    <tbody>
                        {Array.isArray(collectedBySummary) && collectedBySummary.map((row: any, idx: number) => (
                            <tr key={idx}>
                                <td className="font-medium">{row.user}</td>
                                <td>{row.branch}</td>
                                <td className="text-center">
                                    <span className="badge badge-neutral">{row.count}</span>
                                </td>
                                <td className="num">₹{Number(row.amount).toLocaleString()}</td>
                            </tr>
                        ))}
                        <tr>
                            <td colSpan={3} className="num bg-neutral-50 font-semibold text-neutral-900">Total</td>
                            <td className="num bg-neutral-50 font-semibold text-neutral-900">₹{totalCollection.toLocaleString()}</td>
                        </tr>
                    </tbody>
                </table>
            </div>
        </div>
    </div>
);

// Full Featured Receipts Table
const FullReceiptsTable: React.FC<{
    receipts: any[];
    onViewReceipt: (id: string) => void;
    showAllColumns?: boolean;
}> = ({ receipts, onViewReceipt, showAllColumns = true }) => {
    const [currentPage, setCurrentPage] = useState(1);
    const rowsPerPage = 5;

    // Reset page when receipts change
    useEffect(() => {
        setCurrentPage(1);
    }, [receipts]);

    if (!receipts || receipts.length === 0) {
        return (
            <div className="rounded-lg border border-neutral-200 bg-white">
                <EmptyState title="No collections recorded yet." description="Try changing the filters or collect a new fee." />
            </div>
        );
    }

    const totalPages = Math.ceil(receipts.length / rowsPerPage);
    const currentReceipts = receipts.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

    return (
        <div className="card overflow-hidden">
            <div className="table-wrap rounded-none border-0">
                <table className="data-table">
                    <thead>
                        <tr>
                            <th>S.No</th>
                            <th>Student Name</th>
                            <th>Adm No.</th>
                            <th>Class</th>
                            <th>Branch</th>
                            <th>Rcpt No</th>
                            {showAllColumns && <th>Fee Type</th>}
                            {showAllColumns && <th className="num">Tot.Amt</th>}
                            {showAllColumns && <th className="num">Concession</th>}
                            {showAllColumns && <th className="num">Pay Amt</th>}
                            <th className="num">Paid</th>
                            <th className="num">Due</th>
                            <th>Mode</th>
                            <th>Trans ID</th>
                            {showAllColumns && <th>Note</th>}
                            <th>Date/Time</th>
                            <th>Taken By</th>
                            <th className="text-center">Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        {currentReceipts.map((r: any, idx: number) => {
                            const sNo = ((currentPage - 1) * rowsPerPage) + idx + 1;
                            return (
                                <tr key={idx} className="h-[45px]">
                                    <td className="text-neutral-500 font-medium">{sNo}</td>
                                    <td className="font-medium">{r.student_name}</td>
                                    <td className="text-primary-600">{r.admission_no}</td>
                                    <td>{r.class} {r.section}</td>
                                    <td className="text-neutral-600">{r.branch}</td>
                                    <td>{r.receipt_no}</td>
                                    {showAllColumns && <td className="max-w-[200px] truncate" title={r.fee_type_str}>{r.fee_type_str || '-'}</td>}
                                    {showAllColumns && <td className="num">₹{(r.gross_amount || 0).toLocaleString()}</td>}
                                    {showAllColumns && <td className="num">₹{(r.concession || 0).toLocaleString()}</td>}
                                    {showAllColumns && <td className="num">₹{(r.net_payable || 0).toLocaleString()}</td>}
                                    <td className="num font-bold text-neutral-800">₹{(r.amount_paid || r.amount || 0).toLocaleString()}</td>
                                    <td className="num text-danger-500">₹{(r.due_amount || 0).toLocaleString()}</td>
                                    <td>{r.mode}</td>
                                    <td className="text-xs max-w-[150px]">
                                        {r.mode === 'Cheque' ? (
                                            <div className="truncate" title={`Chq: ${r.cheque_no || '-'} | ${r.bank_name || '-'} | ${r.cheque_date || '-'}`}>
                                                <div>{r.cheque_no || '-'}</div>
                                                <div className="text-neutral-400">{r.bank_name || '-'}</div>
                                                <div className="text-neutral-400">{r.cheque_date || '-'}</div>
                                            </div>
                                        ) : (
                                            <div className="truncate" title={r.transaction_id}>{r.transaction_id || '-'}</div>
                                        )}
                                    </td>                                {showAllColumns && <td className="text-xs truncate max-w-[150px]" title={r.note}>{r.note || '-'}</td>}
                                    <td className="text-xs text-neutral-500">
                                        {r.date} <br /> {r.time}
                                    </td>
                                    <td>{r.collected_by}</td>
                                    <td className="text-center">
                                        <button
                                            onClick={() => onViewReceipt(r.receipt_no)}
                                            className="btn btn-secondary btn-sm"
                                        >
                                            View
                                        </button>
                                    </td>
                                </tr>
                            );
                        })}
                        {/* Add empty rows to maintain height */}
                        {currentReceipts.length < rowsPerPage && Array.from({ length: rowsPerPage - currentReceipts.length }).map((_, i) => (
                            <tr key={`empty-${i}`} className="h-[45px]">
                                <td colSpan={18}>&nbsp;</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={setCurrentPage}
                totalRecords={receipts.length}
                perPage={rowsPerPage}
            />
        </div>
    );
};

// --------------------------------------------------------------------------
// Download Utilities
// --------------------------------------------------------------------------

const downloadExcelReport = (receipts: any[], filename: string) => {
    if (!receipts?.length) return;

    const excelData = receipts.map((r: any, idx: number) => ({
        "S.No": idx + 1,
        Student: r.student_name,
        AdmissionNo: r.admission_no,
        Class: `${r.class} ${r.section || ''}`,
        Branch: r.branch,
        ReceiptNo: r.receipt_no,
        FeeType: r.fee_type_str,
        TotalAmount: r.gross_amount || r.amount,
        Concession: r.concession || 0,
        Payable: r.net_payable || r.amount,
        Paid: r.amount_paid || r.amount,
        Due: r.due_amount || 0,
        Mode: r.mode,
        TransactionID: r.mode === 'Cheque' ? `Chq: ${r.cheque_no || '-'} | ${r.bank_name || '-'} | ${r.cheque_date || '-'}` : (r.transaction_id || '-'),
        Date: formatDateDDMMYYYY(r.date),
        Time: r.time,
        TakenBy: r.collected_by
    }));

    const worksheet = XLSX.utils.json_to_sheet(excelData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Report");

    const excelBuffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
    const blob = new Blob([excelBuffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    });

    saveAs(blob, `${filename}.xlsx`);
};

const downloadPDFReport = (receipts: any[], title: string, filename: string) => {
    if (!receipts?.length) return;

    const doc = new jsPDF("l", "mm", "a4");
    doc.text(title, 14, 15);

    const tableColumn = [
        "Student", "Adm No", "Class", "Branch", "Receipt",
        "Fee Type", "Paid", "Due", "Mode", "Trans ID", "Date", "Taken By"
    ];

    const tableRows = receipts.map((r: any) => ([
        r.student_name,
        r.admission_no,
        `${r.class} ${r.section || ''}`,
        r.branch,
        r.receipt_no,
        r.fee_type_str || '-',
        r.amount_paid || r.amount,
        r.due_amount || 0,
        r.mode,
        r.mode === 'Cheque'
            ? `Chq: ${r.cheque_no || '-'} | ${r.bank_name || '-'} | ${formatDateDDMMYYYY(r.cheque_date)}`
            : (r.transaction_id || '-'),
        `${formatDateDDMMYYYY(r.date)} ${r.time || ''}`,
        r.collected_by
    ]));

    autoTable(doc, {
        head: [tableColumn],
        body: tableRows,
        startY: 20,
        styles: { fontSize: 8 }
    });

    doc.save(`${filename}.pdf`);
};

// --------------------------------------------------------------------------
// Today's Collection (ENHANCED)
// --------------------------------------------------------------------------
export const TodayCollection: React.FC<ReportProps> = ({ onViewReceipt }) => {
    const [rawData, setRawData] = useState<any>(null); // Store API response
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    // Filters
    const [classList, setClassList] = useState<string[]>([]);
    const [feeTypes, setFeeTypes] = useState<any[]>([]);
    const [selectedClass, setSelectedClass] = useState('All');
    const [selectedSection, setSelectedSection] = useState('All');
    const [selectedFeeType, setSelectedFeeType] = useState('All');
    const [selectedMode, setSelectedMode] = useState('All');
    const [selectedCollector, setSelectedCollector] = useState('All');
    const [collectors, setCollectors] = useState<string[]>([]);

    const sections = useClassSections(selectedClass);
    const paymentModes = ["All", "Cash", "UPI", "Card", "Bank Transfer", "Cheque"];

    // Load initial data
    useEffect(() => {
        const loadInitialData = async () => {
            try {
                // Classes
                const resClasses = await api.get('/classes');
                const classesData = resClasses.data.classes || [];
                setClassList(["All", ...classesData.map((c: any) => c.class_name)]);

                // Fee Types
                const resTypes = await api.get('/fee-types');
                const allTypes = Array.isArray(resTypes.data) ? resTypes.data : resTypes.data.fee_types || [];
                setFeeTypes(allTypes);

                // Collectors (users)
                try {
                    const resUsers = await api.get('/users');
                    const users = resUsers.data.users || resUsers.data || [];
                    setCollectors(["All", ...users.map((u: any) => u.name || u.username)]);
                } catch {
                    setCollectors(["All"]);
                }

                // Fetch Data Immediately
                fetchReport();
            } catch (err) {
                console.error("Failed to load initial data", err);
            }
        };
        loadInitialData();
    }, []);

    const fetchReport = async () => {
        try {
            setLoading(true);
            // Fetch BROAD data (All) and filter locally as requested
            const params = new URLSearchParams({
                class: 'All',
                fee_type: 'All',
                section: 'All',
                mode: 'All',
                collected_by: 'All'
            });
            const res = await api.get(`/reports/fees/today?${params.toString()}`);
            setRawData(res.data);
        } catch (err: any) {
            setError(err.response?.data?.error || 'Failed to fetch report');
        } finally {
            setLoading(false);
        }
    };

    const handleRefresh = () => {
        fetchReport();
    };

    // Derived State: Filtered Data
    const filteredReceipts = useMemo(() => {
        if (!rawData?.receipts) return [];
        return filterData(rawData.receipts, {
            class: selectedClass,
            section: selectedSection,
            feeType: selectedFeeType,
            mode: selectedMode,
            collector: selectedCollector
        });
    }, [rawData, selectedClass, selectedSection, selectedFeeType, selectedMode, selectedCollector]);

    // Derived State: Summary based on Filtered Data
    const summary = useMemo(() => calculateSummary(filteredReceipts), [filteredReceipts]);

    if (loading) return <LoadingState label="Loading today's collection..." />;
    if (error) return <div className="p-3 sm:p-4"><Alert tone="danger">Error: {error}</Alert></div>;

    return (
        <div className="space-y-4 p-3 sm:p-4">
            {/* Filter Bar Grid */}
            <FilterContainer>
                {/* Fee Type */}
                <div>
                    <label className="label" htmlFor="fr-today-fee-type">Fee Type</label>
                    <select id="fr-today-fee-type"
                        value={selectedFeeType}
                        onChange={(e) => setSelectedFeeType(e.target.value)}
                        className="select"
                    >
                        <option value="All">All Fee Types</option>
                        {feeTypes.map(ft => (
                            <option key={ft.id} value={ft.fee_type}>{ft.fee_type}</option>
                        ))}
                    </select>
                </div>

                {/* Class */}
                <div>
                    <label className="label" htmlFor="fr-today-class">Class</label>
                    <select id="fr-today-class"
                        value={selectedClass}
                        onChange={(e) => setSelectedClass(e.target.value)}
                        className="select"
                    >
                        {classList.map(c => (
                            <option key={c} value={c}>{c === 'All' ? 'All Classes' : c}</option>
                        ))}
                    </select>
                </div>

                {/* Section */}
                <div>
                    <label className="label" htmlFor="fr-today-section">Section</label>
                    <select id="fr-today-section"
                        value={selectedSection}
                        onChange={(e) => setSelectedSection(e.target.value)}
                        className="select"
                    >
                        {sections.map(s => (
                            <option key={s} value={s}>{s === 'All' ? 'All Sections' : s}</option>
                        ))}
                    </select>
                </div>

                {/* Payment Mode */}
                <div>
                    <label className="label" htmlFor="fr-today-payment-mode">Payment Mode</label>
                    <select id="fr-today-payment-mode"
                        value={selectedMode}
                        onChange={(e) => setSelectedMode(e.target.value)}
                        className="select"
                    >
                        {paymentModes.map(m => (
                            <option key={m} value={m}>{m === 'All' ? 'All Modes' : m}</option>
                        ))}
                    </select>
                </div>
            </FilterContainer>

            {/* Actions Row */}
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <button
                    onClick={handleRefresh}
                    className="btn btn-secondary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                    Refresh
                </button>
                <div className="hidden flex-grow sm:block"></div>
                <button
                    onClick={() => downloadExcelReport(filteredReceipts, 'Today_Collection')}
                    className="btn btn-secondary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                    Export Excel
                </button>
                <button
                    onClick={() => downloadPDFReport(filteredReceipts, "Today's Collection Report", 'Today_Collection')}
                    className="btn btn-secondary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" /></svg>
                    Export PDF
                </button>
            </div>

            {/* Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <StatCard label="Total Collected Today" value={summary.total} />
                <StatCard label="Cash Transactions" value={summary.cashTransactionsCount || 0} subtext="Total count" />
                <StatCard label="Digital/Online Transactions" value={summary.digitalTransactionsCount || 0} subtext="Total count" />
            </div>

            {/* Full Table */}
            <FullReceiptsTable receipts={filteredReceipts} onViewReceipt={onViewReceipt} />

            {/* Summary Tables */}
            <SummaryTables
                modeSummary={summary.modeMap || {}}
                collectedBySummary={summary.collectedBySummary || []}
                totalCollection={summary.total}
            />
        </div>
    );
};

// --------------------------------------------------------------------------
// Daily Report (ENHANCED)
// --------------------------------------------------------------------------
export const DailyReport: React.FC<ReportProps> = ({ onViewReceipt, forcedStatus, forcedConcession }) => {
    const [startDate, setStartDate] = useState<string>(new Date().toISOString().split('T')[0]);
    const [endDate, setEndDate] = useState<string>(new Date().toISOString().split('T')[0]);
    const [rawData, setRawData] = useState<any>(null); // Store API response
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    // Filters
    const [classList, setClassList] = useState<string[]>([]);
    const [feeTypes, setFeeTypes] = useState<any[]>([]);
    const [selectedClass, setSelectedClass] = useState('All');
    const [selectedSection, setSelectedSection] = useState('All');
    const [selectedFeeType, setSelectedFeeType] = useState('All');
    const [selectedMode, setSelectedMode] = useState('All');
    const [selectedCollector, setSelectedCollector] = useState('All');
    const [collectors, setCollectors] = useState<string[]>([]);

    const sections = useClassSections(selectedClass);
    const paymentModes = ["All", "Cash", "UPI", "Card", "Bank Transfer", "Cheque"];

    useEffect(() => {
        const loadData = async () => {
            try {
                const resTypes = await api.get('/fee-types');
                const allTypes = Array.isArray(resTypes.data) ? resTypes.data : resTypes.data.fee_types || [];
                const currentBranch = localStorage.getItem('currentBranch') || 'All';
                let filteredTypes = allTypes;
                if (currentBranch !== 'All' && currentBranch !== 'All Branches') {
                    filteredTypes = allTypes.filter((ft: any) =>
                        !ft.branch || ft.branch === 'All' || ft.branch === currentBranch
                    );
                }
                setFeeTypes(filteredTypes);

                const resClasses = await api.get('/classes');
                const classesData = resClasses.data.classes || [];
                setClassList(["All", ...classesData.map((c: any) => c.class_name)]);

                try {
                    const resUsers = await api.get('/users');
                    const users = resUsers.data.users || resUsers.data || [];
                    setCollectors(["All", ...users.map((u: any) => u.name || u.username)]);
                } catch {
                    setCollectors(["All"]);
                }
                fetchReport(); // Load initially
            } catch (err) {
                console.error("Failed to load initial data", err);
            }
        };
        loadData();
    }, []);

    const fetchReport = async () => {
        const start = new Date(startDate);
        const end = new Date(endDate);
        const diffDays = Math.ceil(Math.abs(end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
        if (diffDays > 365) {
            notify("Date range cannot exceed 1 year.", 'warning');
            return;
        }
        try {
            setLoading(true);
            setError('');
            // Fetch BROAD data and filter locally
            const params = new URLSearchParams({
                start_date: startDate,
                end_date: endDate,
                class: 'All',
                section: 'All',
                fee_type: 'All',
                mode: 'All',
                collected_by: 'All'
            });
            if (forcedStatus) params.append('status', forcedStatus);
            if (forcedConcession) params.append('has_concession', 'true');
            const res = await api.get(`/reports/fees/daily?${params.toString()}`);
            setRawData(res.data);
        } catch (err: any) {
            setError(err.response?.data?.error || 'Failed to fetch report');
            setRawData(null);
        } finally {
            setLoading(false);
        }
    };

    const handleSearch = () => {
        fetchReport();
    };

    // Derived State: Filtered Data
    const filteredReceipts = useMemo(() => {
        if (!rawData?.receipts) return [];
        return filterData(rawData.receipts, {
            class: selectedClass,
            section: selectedSection,
            feeType: selectedFeeType,
            mode: selectedMode,
            collector: selectedCollector
        });
    }, [rawData, selectedClass, selectedSection, selectedFeeType, selectedMode, selectedCollector]);

    // Derived State: Summary based on Filtered Data
    const summary = useMemo(() => calculateSummary(filteredReceipts), [filteredReceipts]);

    return (
        <div className="space-y-4 p-3 sm:p-4">
            <FilterContainer>
                {/* Date Selection */}
                <div className="sm:col-span-2 grid grid-cols-1 xs:grid-cols-2 gap-3">
                    <div>
                        <label className="label" htmlFor="fr-daily-from-date">From Date</label>
                        <input id="fr-daily-from-date"
                            type="date"
                            value={startDate}
                            onChange={(e) => setStartDate(e.target.value)}
                            className="input"
                        />
                    </div>
                    <div>
                        <label className="label" htmlFor="fr-daily-to-date">To Date</label>
                        <input id="fr-daily-to-date"
                            type="date"
                            value={endDate}
                            onChange={(e) => setEndDate(e.target.value)}
                            className="input"
                        />
                    </div>
                </div>

                {/* Fee Type */}
                <div>
                    <label className="label" htmlFor="fr-daily-fee-type">Fee Type</label>
                    <select id="fr-daily-fee-type"
                        value={selectedFeeType}
                        onChange={(e) => setSelectedFeeType(e.target.value)}
                        className="select"
                    >
                        <option value="All">All Fee Types</option>
                        {feeTypes.map(ft => (
                            <option key={ft.id} value={ft.fee_type}>{ft.fee_type}</option>
                        ))}
                    </select>
                </div>

                {/* Class */}
                <div>
                    <label className="label" htmlFor="fr-daily-class">Class</label>
                    <select id="fr-daily-class"
                        value={selectedClass}
                        onChange={(e) => setSelectedClass(e.target.value)}
                        className="select"
                    >
                        {classList.map(c => (
                            <option key={c} value={c}>{c === 'All' ? 'All Classes' : c}</option>
                        ))}
                    </select>
                </div>

                {/* Section */}
                <div>
                    <label className="label" htmlFor="fr-daily-section">Section</label>
                    <select id="fr-daily-section"
                        value={selectedSection}
                        onChange={(e) => setSelectedSection(e.target.value)}
                        className="select"
                    >
                        {sections.map(s => (
                            <option key={s} value={s}>{s === 'All' ? 'All Sections' : s}</option>
                        ))}
                    </select>
                </div>

                {/* Payment Mode */}
                <div>
                    <label className="label" htmlFor="fr-daily-payment-mode">Payment Mode</label>
                    <select id="fr-daily-payment-mode"
                        value={selectedMode}
                        onChange={(e) => setSelectedMode(e.target.value)}
                        className="select"
                    >
                        {paymentModes.map(m => (
                            <option key={m} value={m}>{m === 'All' ? 'All Modes' : m}</option>
                        ))}
                    </select>
                </div>
            </FilterContainer>

            {/* Actions Row */}
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <button
                    onClick={handleSearch}
                    className="btn btn-primary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                    Search Report
                </button>
                <div className="hidden flex-grow sm:block"></div>
                <button
                    onClick={() => downloadExcelReport(filteredReceipts, 'Daily_Fee_Report')}
                    className="btn btn-secondary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                    Export Excel
                </button>
                <button
                    onClick={() => downloadPDFReport(filteredReceipts, 'Daily Fee Report', 'Daily_Fee_Report')}
                    className="btn btn-secondary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" /></svg>
                    Export PDF
                </button>
            </div>

            {loading && <LoadingState label="Loading report..." className="!py-6" />}
            {error && <Alert tone="danger">{error}</Alert>}

            {rawData && (
                <>
                    {/* Summary Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <StatCard label="Total Collection" value={summary.total} />
                        <StatCard label="Cash Transactions" value={summary.cashTransactionsCount || 0} subtext="Total count" />
                        <StatCard label="Digital/Online Transactions" value={summary.digitalTransactionsCount || 0} subtext="Total count" />
                    </div>

                    <FullReceiptsTable receipts={filteredReceipts} onViewReceipt={onViewReceipt} />
                    <SummaryTables
                        modeSummary={summary.modeMap || {}}
                        collectedBySummary={summary.collectedBySummary || []}
                        totalCollection={summary.total}
                    />
                </>
            )}
        </div>
    );
};

// --------------------------------------------------------------------------
// Monthly Report (ENHANCED)
// --------------------------------------------------------------------------
export const MonthlyReport: React.FC<ReportProps> = ({ onViewReceipt }) => {
    const [month, setMonth] = useState<string>(String(new Date().getMonth() + 1));
    const [year, setYear] = useState<string>(String(new Date().getFullYear()));
    const [rawData, setRawData] = useState<any>(null); // Store API response
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    // Filters
    const [selectedClass, setSelectedClass] = useState('All');
    const [selectedSection, setSelectedSection] = useState('All');
    const [selectedFeeType, setSelectedFeeType] = useState('All');
    const [selectedMode, setSelectedMode] = useState('All');
    const [selectedCollector, setSelectedCollector] = useState('All');
    const [feeTypes, setFeeTypes] = useState<any[]>([]);
    const [classList, setClassList] = useState<string[]>([]);
    const [collectors, setCollectors] = useState<string[]>([]);

    const sections = useClassSections(selectedClass);
    const paymentModes = ["All", "Cash", "UPI", "Card", "Bank Transfer", "Cheque"];

    const academicYear = localStorage.getItem("academicYear") || "";
    const [startYear, endYear] = academicYear.split("-");
    const years: string[] = startYear && endYear ? [startYear, endYear] : [String(new Date().getFullYear())];

    useEffect(() => {
        const loadData = async () => {
            try {
                const resTypes = await api.get('/fee-types');
                const allTypes = Array.isArray(resTypes.data) ? resTypes.data : resTypes.data.fee_types || [];
                setFeeTypes(allTypes);

                const resClasses = await api.get('/classes');
                const classesData = resClasses.data.classes || [];
                setClassList(["All", ...classesData.map((c: any) => c.class_name)]);

                try {
                    const resUsers = await api.get('/users');
                    const users = resUsers.data.users || resUsers.data || [];
                    setCollectors(["All", ...users.map((u: any) => u.name || u.username)]);
                } catch {
                    setCollectors(["All"]);
                }

                // Fetch initial
                fetchReport();
            } catch (err) {
                console.error("Failed to load initial data", err);
            }
        };
        loadData();
    }, []);

    const fetchReport = async () => {
        try {
            setLoading(true);
            setError('');
            // Fetch BROAD data and filter locally
            const params = new URLSearchParams({
                month,
                year,
                class: 'All',
                section: 'All',
                fee_type: 'All',
                mode: 'All',
                collected_by: 'All'
            });
            const res = await api.get(`/reports/fees/monthly?${params.toString()}`);
            setRawData(res.data);
        } catch (err: any) {
            setError(err.response?.data?.error || 'Failed to fetch report');
        } finally {
            setLoading(false);
        }
    };

    const handleSearch = () => {
        fetchReport();
    };

    const monthName = new Date(0, Number(month) - 1).toLocaleString('default', { month: 'long' });

    // Derived State: Filtered Data
    const filteredReceipts = useMemo(() => {
        if (!rawData?.receipts) return [];
        return filterData(rawData.receipts, {
            class: selectedClass,
            section: selectedSection,
            feeType: selectedFeeType,
            mode: selectedMode,
            collector: selectedCollector
        });
    }, [rawData, selectedClass, selectedSection, selectedFeeType, selectedMode, selectedCollector]);

    // Derived State: Summary based on Filtered Data
    const summary = useMemo(() => calculateSummary(filteredReceipts), [filteredReceipts]);


    return (
        <div className="space-y-4 p-3 sm:p-4">
            <FilterContainer>
                {/* Month & Year Selection */}
                <div className="sm:col-span-2 grid grid-cols-1 xs:grid-cols-2 gap-3">
                    <div>
                        <label className="label" htmlFor="fr-monthly-month">Month</label>
                        <select id="fr-monthly-month"
                            value={month}
                            onChange={(e) => setMonth(e.target.value)}
                            className="select"
                        >
                            {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                                <option key={m} value={m}>
                                    {new Date(0, m - 1).toLocaleString('default', { month: 'long' })}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="label" htmlFor="fr-monthly-year">Year</label>
                        <select id="fr-monthly-year"
                            value={year}
                            onChange={(e) => setYear(e.target.value)}
                            className="select"
                        >
                            {years.map(y => (
                                <option key={y} value={y}>{y}</option>
                            ))}
                        </select>
                    </div>
                </div>

                {/* Fee Type */}
                <div>
                    <label className="label" htmlFor="fr-monthly-fee-type">Fee Type</label>
                    <select id="fr-monthly-fee-type"
                        value={selectedFeeType}
                        onChange={(e) => setSelectedFeeType(e.target.value)}
                        className="select"
                    >
                        <option value="All">All Fee Types</option>
                        {feeTypes.map(ft => (
                            <option key={ft.id} value={ft.fee_type}>{ft.fee_type}</option>
                        ))}
                    </select>
                </div>

                {/* Class */}
                <div>
                    <label className="label" htmlFor="fr-monthly-class">Class</label>
                    <select id="fr-monthly-class"
                        value={selectedClass}
                        onChange={(e) => setSelectedClass(e.target.value)}
                        className="select"
                    >
                        {classList.map(c => (
                            <option key={c} value={c}>{c === 'All' ? 'All Classes' : c}</option>
                        ))}
                    </select>
                </div>
                {/* Section */}
                <div>
                    <label className="label" htmlFor="fr-monthly-section">Section</label>
                    <select id="fr-monthly-section"
                        value={selectedSection}
                        onChange={(e) => setSelectedSection(e.target.value)}
                        className="select"
                    >
                        {sections.map(s => (
                            <option key={s} value={s}>{s === 'All' ? 'All Sections' : s}</option>
                        ))}
                    </select>
                </div>

                {/* Payment Mode */}
                <div>
                    <label className="label" htmlFor="fr-monthly-payment-mode">Payment Mode</label>
                    <select id="fr-monthly-payment-mode"
                        value={selectedMode}
                        onChange={(e) => setSelectedMode(e.target.value)}
                        className="select"
                    >
                        {paymentModes.map(m => (
                            <option key={m} value={m}>{m === 'All' ? 'All Modes' : m}</option>
                        ))}
                    </select>
                </div>
            </FilterContainer>

            {/* Actions Row */}
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <button
                    onClick={handleSearch}
                    className="btn btn-primary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                    Search Report
                </button>
                <div className="hidden flex-grow sm:block"></div>
                <button
                    onClick={() => downloadExcelReport(filteredReceipts, `Monthly_Report_${monthName}_${year}`)}
                    className="btn btn-secondary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                    Export Excel
                </button>
                <button
                    onClick={() => downloadPDFReport(filteredReceipts, `Monthly Report - ${monthName} ${year}`, `Monthly_Report_${monthName}_${year}`)}
                    className="btn btn-secondary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" /></svg>
                    Export PDF
                </button>
            </div>

            {loading && <LoadingState label="Loading report..." className="!py-6" />}
            {error && <Alert tone="danger">{error}</Alert>}

            {rawData && (
                <>
                    {/* Summary Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <StatCard label="Total Collection" value={summary.total} />
                        <StatCard label="Cash Transactions" value={summary.cashTransactionsCount || 0} subtext="Total count" />
                        <StatCard label="Digital/Online Transactions" value={summary.digitalTransactionsCount || 0} subtext="Total count" />
                    </div>

                    <FullReceiptsTable receipts={filteredReceipts} onViewReceipt={onViewReceipt} />
                    <SummaryTables
                        modeSummary={summary.modeMap || {}}
                        collectedBySummary={summary.collectedBySummary || []}
                        totalCollection={summary.total}
                    />
                </>
            )}
        </div>
    );
};


// --------------------------------------------------------------------------
// Class Wise Report (ENHANCED)
// --------------------------------------------------------------------------
export const ClassWiseReport: React.FC<ReportProps> = ({ onViewReceipt }) => {
    const [classList, setClassList] = useState<string[]>([]);
    const [className, setClassName] = useState('');
    const [selectedSection, setSelectedSection] = useState('All');
    const [selectedFeeType, setSelectedFeeType] = useState('All');
    const [selectedMode, setSelectedMode] = useState('All');
    const [selectedCollector, setSelectedCollector] = useState('All');
    const [startDate, setStartDate] = useState<string>('');
    const [endDate, setEndDate] = useState<string>('');
    const [feeTypes, setFeeTypes] = useState<any[]>([]);
    const [collectors, setCollectors] = useState<string[]>([]);
    const [rawData, setRawData] = useState<any>(null); // Store API response
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const sections = useClassSections(className);
    const paymentModes = ["All", "Cash", "UPI", "Card", "Bank Transfer", "Cheque"];

    useEffect(() => {
        const loadData = async () => {
            try {
                const resClasses = await api.get('/classes');
                const classesData = resClasses.data.classes || [];
                const names = classesData.map((c: any) => c.class_name);
                setClassList(names);
                if (names.length > 0) setClassName(names[0]);

                const resTypes = await api.get('/fee-types');
                const allTypes = Array.isArray(resTypes.data) ? resTypes.data : resTypes.data.fee_types || [];
                setFeeTypes(allTypes);

                try {
                    const resUsers = await api.get('/users');
                    const users = resUsers.data.users || resUsers.data || [];
                    setCollectors(["All", ...users.map((u: any) => u.name || u.username)]);
                } catch {
                    setCollectors(["All"]);
                }
            } catch (err) {
                console.error("Failed to load initial data", err);
            }
        };
        loadData();
    }, []);

    const fetchReport = async () => {
        if (!className) return;
        try {
            setLoading(true);
            setError('');
            // Fetch BROAD data for the class and filter locally
            const params = new URLSearchParams({
                class: className,
                section: 'All', // Fetch all sections
                fee_type: 'All', // Fetch all types
                mode: 'All', // Fetch all modes
                collected_by: 'All', // Fetch all collectors
                ...(startDate && { start_date: startDate }),
                ...(endDate && { end_date: endDate })
            });
            const res = await api.get(`/reports/fees/class-wise?${params.toString()}`);
            setRawData(res.data);
        } catch (err: any) {
            setError(err.response?.data?.error || 'Error fetching report');
            setRawData(null);
        } finally {
            setLoading(false);
        }
    };

    // Derived State: Filtered Data
    const filteredReceipts = useMemo(() => {
        if (!rawData?.receipts) return [];
        return filterData(rawData.receipts, {
            class: className, // Ensure class matches (though API should have filtered it)
            section: selectedSection,
            feeType: selectedFeeType,
            mode: selectedMode,
            collector: selectedCollector
        });
    }, [rawData, className, selectedSection, selectedFeeType, selectedMode, selectedCollector]);

    // Derived State: Summary based on Filtered Data
    // Note: ClassWiseReport API returns specific summary fields (total_fee, collected, due).
    // If we filter locally, we should probably recalculate these summaries based on filtered receipts,
    // OR trust the helper `calculateSummary` for at least the collection part.
    // However, "Total Demand" (total_fee) and "Due" might be specific to the class student list, 
    // which might not be fully available in just 'receipts'. 
    // BUT, for a Receipt Report, we care about what was COLLECTED.
    // The original code showed `data.total_fee`, `data.collected`, `data.due`.
    // If we filter by "Cash" mode, "Total Demand" shouldn't change, but "Collected" should.
    // So we should recalculate "Collected" from filtered receipts.
    // "Total Demand" and "Due" might be misleading if we filter by Payment Mode (as due is not mode-specific).
    // I will use `calculateSummary` for the collection stats.
    // For Demand/Due, I'll keep the raw API data BUT maybe hide them if actively filtering by Mode/Type?
    // Actually, users usually want to see "Of the Cash collected, how much is it?".
    // So `summary.total` will be the filtered collection.

    const summary = useMemo(() => calculateSummary(filteredReceipts), [filteredReceipts]);

    return (
        <div className="space-y-4 p-3 sm:p-4">
            <FilterContainer>
                {/* Class */}
                <div>
                    <label className="label" htmlFor="fr-classwise-class">Class</label>
                    <select id="fr-classwise-class"
                        value={className}
                        onChange={e => setClassName(e.target.value)}
                        className="select"
                    >
                        {classList.map(c => (
                            <option key={c} value={c}>{c}</option>
                        ))}
                    </select>
                </div>

                {/* Section */}
                <div>
                    <label className="label" htmlFor="fr-classwise-section">Section</label>
                    <select id="fr-classwise-section"
                        value={selectedSection}
                        onChange={(e) => setSelectedSection(e.target.value)}
                        className="select"
                    >
                        {sections.map(s => (
                            <option key={s} value={s}>{s === 'All' ? 'All Sections' : s}</option>
                        ))}
                    </select>
                </div>

                {/* Fee Type */}
                <div>
                    <label className="label" htmlFor="fr-classwise-fee-type">Fee Type</label>
                    <select id="fr-classwise-fee-type"
                        value={selectedFeeType}
                        onChange={(e) => setSelectedFeeType(e.target.value)}
                        className="select"
                    >
                        <option value="All">All Fee Types</option>
                        {feeTypes.map(ft => (
                            <option key={ft.id} value={ft.fee_type}>{ft.fee_type}</option>
                        ))}
                    </select>
                </div>

                {/* Payment Mode */}
                <div>
                    <label className="label" htmlFor="fr-classwise-payment-mode">Payment Mode</label>
                    <select id="fr-classwise-payment-mode"
                        value={selectedMode}
                        onChange={(e) => setSelectedMode(e.target.value)}
                        className="select"
                    >
                        {paymentModes.map(m => (
                            <option key={m} value={m}>{m === 'All' ? 'All Modes' : m}</option>
                        ))}
                    </select>
                </div>
            </FilterContainer>

            {/* Actions Row */}
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <button
                    onClick={fetchReport}
                    className="btn btn-primary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                    Search Report
                </button>
                <div className="hidden flex-grow sm:block"></div>
                <button
                    onClick={() => downloadExcelReport(filteredReceipts, `ClassWise_Report_${className}`)}
                    className="btn btn-secondary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                    Export Excel
                </button>
                <button
                    onClick={() => downloadPDFReport(filteredReceipts, `Class ${className} Fee Report`, `ClassWise_Report_${className}`)}
                    className="btn btn-secondary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" /></svg>
                    Export PDF
                </button>
            </div>

            {loading && <LoadingState label="Loading..." className="!py-6" />}
            {error && <Alert tone="danger">{error}</Alert>}

            {rawData && (
                <>
                    {/* Summary Cards */}
                    <div className="grid grid-cols-1 xs:grid-cols-2 lg:grid-cols-4 gap-3">
                        <StatCard label="Total Demand" value={rawData.total_fee} />
                        <StatCard label="Collected (Filtered)" value={summary.total} />
                        <StatCard label="Due Amount" value={rawData.due} />
                        <StatCard label="Collection %" value={`${rawData.total_fee ? ((summary.total / rawData.total_fee) * 100).toFixed(1) : 0}%`} />
                    </div>

                    {/* Full Table */}
                    <FullReceiptsTable receipts={filteredReceipts} onViewReceipt={onViewReceipt} />

                    {/* Summary Tables */}
                    <SummaryTables
                        modeSummary={summary.modeMap || {}}
                        collectedBySummary={summary.collectedBySummary || []}
                        totalCollection={summary.total}
                    />
                </>
            )}
        </div>
    );
};

// --------------------------------------------------------------------------
// Installment Wise Report (ENHANCED)
// --------------------------------------------------------------------------
export const InstallmentWiseReport: React.FC<ReportProps> = ({ onViewReceipt }) => {
    const [installment, setInstallment] = useState('');
    const [feeTypes, setFeeTypes] = useState<any[]>([]);
    const [selectedClass, setSelectedClass] = useState('All');
    const [selectedSection, setSelectedSection] = useState('All');
    const [selectedMode, setSelectedMode] = useState('All');
    const [selectedCollector, setSelectedCollector] = useState('All');
    const [classList, setClassList] = useState<string[]>([]);
    const [collectors, setCollectors] = useState<string[]>([]);
    const [rawData, setRawData] = useState<any>(null); // Store API response
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const sections = useClassSections(selectedClass);
    const paymentModes = ["All", "Cash", "UPI", "Card", "Bank Transfer", "Cheque"];

    useEffect(() => {
        const loadData = async () => {
            try {
                // Fetch Installments for the "Fee Head" dropdown
                // This ensures we match 'StudentFee.month' which stores installment titles (e.g. "June Fee")
                const resInst = await api.get('/installment-schedule');
                const installmentsData = resInst.data.installments || [];

                // Also fetch Fee Types for One-Time fees if needed, 
                // but primarily we need Installment Titles.
                // Let's combine unique titles from Installments.
                const uniqueTitles = Array.from(new Set(installmentsData.map((i: any) => i.title)));

                // If we also want to support "One-Time" or direct Fee Type matches that might be stored in 'month' column (rare but possible)
                // we could fetch fee types, but normally 'month' column aligns with Installment Title.

                setFeeTypes(uniqueTitles.map((t, idx) => ({ id: idx, fee_type: t }))); // Map to expected shape { fee_type: string }
                if (uniqueTitles.length > 0) setInstallment(uniqueTitles[0] as string);

                const resClasses = await api.get('/classes');
                const classesData = resClasses.data.classes || [];
                setClassList(["All", ...classesData.map((c: any) => c.class_name)]);

                try {
                    const resUsers = await api.get('/users');
                    const users = resUsers.data.users || resUsers.data || [];
                    setCollectors(["All", ...users.map((u: any) => u.name || u.username)]);
                } catch {
                    setCollectors(["All"]);
                }
            } catch (err) {
                console.error("Failed to load initial data", err);
            }
        };
        loadData();
    }, []);

    const fetchReport = async () => {
        if (!installment) return;
        try {
            setLoading(true);
            setError('');
            // Fetch BROAD data for the installment
            const params = new URLSearchParams({
                installment,
                class: 'All',
                section: 'All',
                mode: 'All',
                collected_by: 'All'
            });
            const res = await api.get(`/reports/fees/installment-wise?${params.toString()}`);
            setRawData(res.data);
        } catch (err: any) {
            setError(err.response?.data?.error || 'Error fetching report');
            setRawData(null);
        } finally {
            setLoading(false);
        }
    };

    // Derived State: Filtered Data
    const filteredReceipts = useMemo(() => {
        if (!rawData?.receipts) return [];
        return filterData(rawData.receipts, {
            class: selectedClass,
            section: selectedSection,
            feeType: 'All', // Already filtered by installment
            mode: selectedMode,
            collector: selectedCollector
        });
    }, [rawData, selectedClass, selectedSection, selectedMode, selectedCollector]);

    const summary = useMemo(() => calculateSummary(filteredReceipts), [filteredReceipts]);

    return (
        <div className="space-y-4 p-3 sm:p-4">
            <FilterContainer>
                {/* Fee Type / Installment */}
                <div>
                    <label className="label" htmlFor="fr-inst-fee-head">Fee Head</label>
                    <select id="fr-inst-fee-head"
                        value={installment}
                        onChange={e => setInstallment(e.target.value)}
                        className="select"
                    >
                        <option value="">Select Fee Type</option>
                        {feeTypes.map(ft => (
                            <option key={ft.id} value={ft.fee_type}>{ft.fee_type}</option>
                        ))}
                    </select>
                </div>

                {/* Class */}
                <div>
                    <label className="label" htmlFor="fr-inst-class">Class</label>
                    <select id="fr-inst-class"
                        value={selectedClass}
                        onChange={(e) => setSelectedClass(e.target.value)}
                        className="select"
                    >
                        {classList.map(c => (
                            <option key={c} value={c}>{c === 'All' ? 'All Classes' : c}</option>
                        ))}
                    </select>
                </div>

                {/* Section */}
                <div>
                    <label className="label" htmlFor="fr-inst-section">Section</label>
                    <select id="fr-inst-section"
                        value={selectedSection}
                        onChange={(e) => setSelectedSection(e.target.value)}
                        className="select"
                    >
                        {sections.map(s => (
                            <option key={s} value={s}>{s === 'All' ? 'All Sections' : s}</option>
                        ))}
                    </select>
                </div>

                {/* Payment Mode */}
                <div>
                    <label className="label" htmlFor="fr-inst-payment-mode">Payment Mode</label>
                    <select id="fr-inst-payment-mode"
                        value={selectedMode}
                        onChange={(e) => setSelectedMode(e.target.value)}
                        className="select"
                    >
                        {paymentModes.map(m => (
                            <option key={m} value={m}>{m === 'All' ? 'All Modes' : m}</option>
                        ))}
                    </select>
                </div>
            </FilterContainer>

            {/* Actions Row */}
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <button
                    onClick={fetchReport}
                    className="btn btn-primary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                    Search Report
                </button>
                <div className="hidden flex-grow sm:block"></div>
                <button
                    onClick={() => downloadExcelReport(filteredReceipts, `Installment_Report_${installment}`)}
                    className="btn btn-secondary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                    Export Excel
                </button>
                <button
                    onClick={() => downloadPDFReport(filteredReceipts, `${installment} - Fee Report`, `Installment_Report_${installment}`)}
                    className="btn btn-secondary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" /></svg>
                    Export PDF
                </button>
            </div>

            {loading && <LoadingState label="Loading..." className="!py-6" />}
            {error && <Alert tone="danger">{error}</Alert>}

            {rawData && (
                <>
                    {/* Summary Cards */}
                    <div className="grid grid-cols-1 xs:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
                        <StatCard label="Total Demand" value={rawData.total_demand} />
                        <StatCard label="Collected (Filtered)" value={summary.total} />
                        <StatCard label="Due Amount" value={rawData.due} />
                        <StatCard label="Paid Students" value={`${rawData.paid_students} / ${rawData.total_students}`} />
                        <StatCard label="Collection %" value={`${rawData.total_demand ? ((summary.total / rawData.total_demand) * 100).toFixed(1) : 0}%`} />
                    </div>

                    {/* Full Table */}
                    <FullReceiptsTable receipts={filteredReceipts} onViewReceipt={onViewReceipt} />

                    {/* Summary Tables */}
                    <SummaryTables
                        modeSummary={summary.modeMap || {}}
                        collectedBySummary={summary.collectedBySummary || []}
                        totalCollection={summary.total}
                    />
                </>
            )}
        </div>
    );
};

// --------------------------------------------------------------------------
// Due Report (ENHANCED)
// --------------------------------------------------------------------------
export const DueReport: React.FC = () => {
    const [data, setData] = useState<any[]>([]);
    const [filteredData, setFilteredData] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    // Filters
    const [classList, setClassList] = useState<string[]>([]);
    const [selectedClass, setSelectedClass] = useState('All');
    const [selectedSection, setSelectedSection] = useState('All');
    const [minDueAmount, setMinDueAmount] = useState<string>('');
    const [searchTerm, setSearchTerm] = useState('');
    const [currentPage, setCurrentPage] = useState(1);
    const rowsPerPage = 5;

    const sections = useClassSections(selectedClass);

    useEffect(() => {
        setCurrentPage(1);
    }, [filteredData]);

    useEffect(() => {
        const loadClasses = async () => {
            try {
                const resClasses = await api.get('/classes');
                const classesData = resClasses.data.classes || [];
                setClassList(["All", ...classesData.map((c: any) => c.class_name)]);
            } catch (err) {
                console.error("Failed to load classes", err);
            }
        };
        loadClasses();
        // Initial fetch
        fetchReport();
    }, []);

    const fetchReport = async () => {
        try {
            setLoading(true);
            setError('');
            const params = new URLSearchParams({
                class: selectedClass === 'All' ? '' : selectedClass, // Handle 'All' correctly if backend expects empty or 'All'
                section: selectedSection === 'All' ? '' : selectedSection,
                ...(minDueAmount && { min_due: minDueAmount })
            });

            // If backend expects 'All' literally, keep it. 
            // Original code sent selectedClass directly. 
            // I'll stick to sending 'All' if simpler, or check logic.
            // If I look at DailyReport refactor, I sent 'All'.
            // Here due report might be different. 
            // But let's assume 'All' is handled or I can filter locally if I fetch everything?
            // Due report for "All" classes is huge.
            // I will send the params. 
            // But if params are passed as 'All', does backend handle it?
            // Usually yes if I wrote it or if it was there.
            // I'll stick to matching the previous logic: `class: selectedClass`.

            const params2 = new URLSearchParams();
            if (selectedClass !== 'All') params2.append('class', selectedClass);
            if (selectedSection !== 'All') params2.append('section', selectedSection);
            if (minDueAmount) params2.append('min_due', minDueAmount);

            const res = await api.get(`/reports/fees/due?${params2.toString()}`);
            if (!Array.isArray(res.data)) {
                throw { response: { data: { error: 'Unexpected response from the server.' } } };
            }
            setData(res.data);
            setFilteredData(res.data);
        } catch (err: any) {
            setData([]);
            setFilteredData([]);
            setError(err.response
                ? (err.response.data?.error || 'Error fetching report')
                : 'Could not reach the server. Check your connection and try again.');
        } finally {
            setLoading(false);
        }
    };

    // Derived State: Local Filtering (Search + maybe class/section if we fetched all)
    // Derived State: Filtered Data (Robust Client-Side Filtering)
    useEffect(() => {
        if (!data) return;
        let res = data;

        // 1. Strict Class Filter (if not All)
        if (selectedClass !== 'All') {
            res = res.filter(s => s.class === selectedClass);
        }

        // 2. Strict Section Filter (if not All)
        if (selectedSection !== 'All') {
            res = res.filter(s => s.section === selectedSection);
        }

        // 3. Search Filter
        if (searchTerm) {
            const term = searchTerm.toLowerCase();
            res = res.filter(s =>
                (s.name?.toLowerCase() || '').includes(term) ||
                (s.admission_no?.toLowerCase() || '').includes(term) ||
                (s.adm_no?.toLowerCase() || '').includes(term) || // Fallback
                (s.father_mobile?.includes(term))
            );
        }
        setFilteredData(res);
    }, [searchTerm, data, selectedClass, selectedSection]);

    const totalDue = filteredData.reduce((sum, s) => sum + dueRowDue(s), 0);
    const totalFee = filteredData.reduce((sum, s) => sum + dueRowFee(s), 0);
    const totalPaid = filteredData.reduce((sum, s) => sum + dueRowPaid(s), 0);
    const totalConcession = filteredData.reduce((sum, s) => sum + dueRowConcession(s), 0);
    const mismatchCount = filteredData.filter(dueRowHasMismatch).length;

    const downloadExcel = () => {
        if (!filteredData.length) return;
        const excelData = filteredData.map((s: any) => ({
            StudentName: s.name,
            AdmissionNo: s.admission_no || s.adm_no || s.admissionNo || '-',
            Class: `${s.class} ${s.section || ''}`,
            FatherName: s.father_name || s.father || s.parent_name || '-',
            FatherMobile: s.father_mobile,
            TotalFee: dueRowFee(s),
            Concession: dueRowConcession(s),
            NetPayable: s.net_payable ?? (dueRowFee(s) - dueRowConcession(s)),
            PaidAmount: dueRowPaid(s),
            DueAmount: dueRowDue(s),
            StoredDueAmount: dueRowStoredDue(s),
            BalanceMismatch: dueRowHasMismatch(s) ? 'Yes' : ''
        }));

        const worksheet = XLSX.utils.json_to_sheet(excelData);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Due Report");
        const excelBuffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
        const blob = new Blob([excelBuffer], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        });
        saveAs(blob, `Due_Report.xlsx`);
    };

    const downloadPDF = () => {
        if (!filteredData.length) return;
        const doc = new jsPDF("l", "mm", "a4");
        doc.text("Due Fee Report", 14, 15);

        const tableColumn = [
            "Student", "Adm No", "Class", "Father Name", "Mobile", "Total Fee", "Concession", "Paid", "Due"
        ];

        const tableRows = filteredData.map((s: any) => ([
            s.name,
            s.admission_no || s.adm_no || s.admissionNo || '-',
            `${s.class} ${s.section || ''}`,
            s.father_name || s.father || s.parent_name || '-',
            s.father_mobile,
            dueRowFee(s),
            dueRowConcession(s),
            dueRowPaid(s),
            dueRowDue(s)
        ]));

        autoTable(doc, {
            head: [tableColumn],
            body: tableRows,
            startY: 20,
            styles: { fontSize: 8 }
        });

        doc.save("Due_Report.pdf");
    };

    return (
        <div className="space-y-4 p-3 sm:p-4">
            <FilterContainer>
                {/* Class */}
                <div>
                    <label className="label" htmlFor="fr-due-class">Class</label>
                    <select id="fr-due-class"
                        value={selectedClass}
                        onChange={(e) => setSelectedClass(e.target.value)}
                        className="select"
                    >
                        {classList.map(c => (
                            <option key={c} value={c}>{c === 'All' ? 'All Classes' : c}</option>
                        ))}
                    </select>
                </div>

                {/* Section */}
                <div>
                    <label className="label" htmlFor="fr-due-section">Section</label>
                    <select id="fr-due-section"
                        value={selectedSection}
                        onChange={(e) => setSelectedSection(e.target.value)}
                        className="select"
                    >
                        {sections.map(s => (
                            <option key={s} value={s}>{s === 'All' ? 'All Sections' : s}</option>
                        ))}
                    </select>
                </div>

                {/* Search */}
                <div className="sm:col-span-2">
                    <label className="label" htmlFor="fr-due-search-student">Search Student</label>
                    <input id="fr-due-search-student"
                        type="text"
                        placeholder="Name, admission no, mobile..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="input"
                    />
                </div>
            </FilterContainer>

            {/* Actions Row */}
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <button
                    onClick={fetchReport}
                    className="btn btn-primary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                    Search Report
                </button>
                <div className="hidden flex-grow sm:block"></div>
                <button
                    onClick={downloadExcel}
                    className="btn btn-secondary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                    Export Excel
                </button>
                <button
                    onClick={downloadPDF}
                    className="btn btn-secondary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" /></svg>
                    Export PDF
                </button>
            </div>

            {loading && <LoadingState label="Loading..." className="!py-6" />}
            {error && <Alert tone="danger">{error}</Alert>}
            {!loading && !error && mismatchCount > 0 && (
                <Alert tone="warning">
                    {mismatchCount} student{mismatchCount === 1 ? '' : 's'} in this list {mismatchCount === 1 ? 'has' : 'have'} a stored due amount that does not match fee − concession − paid.
                    The Due Amount column shows the calculated figure; the stored figure is shown beside it. Use Fee Reconciliation Audit to review these.
                </Alert>
            )}

            {/* Summary Cards */}
            <div className="grid grid-cols-1 xs:grid-cols-2 lg:grid-cols-4 gap-3">
                <StatCard label="Total Students with Dues" value={String(filteredData.length)} />
                <StatCard label="Total Fee Demand" value={totalFee} subtext={`Concession ₹${totalConcession.toLocaleString('en-IN')} · Paid ₹${totalPaid.toLocaleString('en-IN')}`} />
                <StatCard label="Total Due Amount" value={totalDue} />
                <StatCard
                    label="Avg Due per Student"
                    value={`₹${(filteredData.length ? Math.round(totalDue / filteredData.length) : 0).toLocaleString('en-IN')}`}
                />
            </div>

            {/* Due Table */}
            <div className="card overflow-hidden">
                <div className="table-wrap rounded-none border-0">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>S.No</th>
                                <th>Student Name</th>
                                <th>Adm No.</th>
                                <th>Class</th>
                                <th>Father Name</th>
                                <th>Mobile</th>
                                <th className="num">Total Fee</th>
                                <th className="num">Concession</th>
                                <th className="num">Paid</th>
                                <th className="num">Due Amount</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredData.length === 0 ? (
                                <tr>
                                    <td colSpan={10}>
                                        <EmptyState
                                            title={error ? 'Report could not be loaded' : loading ? 'Loading...' : 'No students with pending dues!'}
                                            className="!py-8"
                                        />
                                    </td>
                                </tr>
                            ) : (
                                <>
                                    {filteredData.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage).map((s, idx) => {
                                        const sNo = ((currentPage - 1) * rowsPerPage) + idx + 1;
                                        return (
                                            <tr key={s.student_id || idx} className="h-[45px]">
                                                <td className="text-neutral-500">{sNo}</td>
                                                <td className="font-medium text-neutral-900">{s.name}</td>
                                                <td className="text-primary-600">{s.admission_no || s.adm_no || s.admissionNo || '-'}</td>
                                                <td>{s.class} {s.section}</td>
                                                <td className="text-neutral-600">{s.father_name || s.father || s.parent_name || '-'}</td>
                                                <td>
                                                    <a href={`tel:${s.father_mobile}`} className="text-primary-600 hover:underline">
                                                        {s.father_mobile}
                                                    </a>
                                                </td>
                                                <td className="num">₹{dueRowFee(s).toLocaleString('en-IN')}</td>
                                                <td className="num text-warning-700">
                                                    {dueRowConcession(s) > 0 ? `₹${dueRowConcession(s).toLocaleString('en-IN')}` : '-'}
                                                </td>
                                                <td className="num text-accent-600">
                                                    ₹{dueRowPaid(s).toLocaleString('en-IN')}
                                                </td>
                                                <td className="num font-bold text-danger-600">
                                                    ₹{dueRowDue(s).toLocaleString('en-IN')}
                                                    {dueRowHasMismatch(s) && (
                                                        <div className="mt-0.5 whitespace-nowrap text-[11px] font-medium text-warning-800" title="Stored due amount differs from fee − concession − paid">
                                                            Mismatch · stored ₹{dueRowStoredDue(s).toLocaleString('en-IN')}
                                                        </div>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                    {/* Empty rows for stability */}
                                    {Array.from({ length: rowsPerPage - (filteredData.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage).length) }).map((_, i) => (
                                        <tr key={`empty-${i}`} className="h-[45px]">
                                            <td colSpan={10}>&nbsp;</td>
                                        </tr>
                                    ))}
                                </>
                            )}
                        </tbody>
                        {filteredData.length > 0 && (
                            <tfoot>
                                <tr>
                                    <td colSpan={6} className="num">Total:</td>
                                    <td className="num">₹{totalFee.toLocaleString('en-IN')}</td>
                                    <td className="num text-warning-700">₹{totalConcession.toLocaleString('en-IN')}</td>
                                    <td className="num text-accent-600">
                                        ₹{totalPaid.toLocaleString('en-IN')}
                                    </td>
                                    <td className="num text-danger-600">
                                        ₹{totalDue.toLocaleString('en-IN')}
                                    </td>
                                </tr>
                            </tfoot>
                        )}
                    </table>
                </div>
                <Pagination
                    currentPage={currentPage}
                    totalPages={Math.ceil(filteredData.length / rowsPerPage)}
                    onPageChange={setCurrentPage}
                    totalRecords={filteredData.length}
                    perPage={rowsPerPage}
                />
            </div>

            {/* Class-wise Due Summary */}
            {filteredData.length > 0 && (
                <div className="card card-body">
                    <h4 className="section-title mb-3">Class-wise Due Summary</h4>
                    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
                        {Object.entries(
                            filteredData.reduce((acc: any, s) => {
                                const key = `${s.class} ${s.section || ''}`;
                                acc[key] = (acc[key] || 0) + dueRowDue(s);
                                return acc;
                            }, {})
                        ).map(([cls, amt]: any) => (
                            <div key={cls} className="min-w-0 rounded-lg border border-neutral-200 bg-white p-3">
                                <p className="mb-1 text-xs font-medium text-neutral-500">{cls}</p>
                                <p className="break-words font-semibold tabular-nums text-danger-600">₹{Number(amt).toLocaleString('en-IN')}</p>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
};

export const LateFeeDueReport: React.FC = () => {
    const [data, setData] = useState<any[]>([]);
    const [filteredData, setFilteredData] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    // Filters
    const [classList, setClassList] = useState<string[]>([]);
    const [selectedClass, setSelectedClass] = useState('All');
    const [selectedSection, setSelectedSection] = useState('All');
    const [minDueAmount, setMinDueAmount] = useState<string>('');
    const [searchTerm, setSearchTerm] = useState('');
    const [currentPage, setCurrentPage] = useState(1);
    const rowsPerPage = 5;

    const sections = useClassSections(selectedClass);

    useEffect(() => {
        setCurrentPage(1);
    }, [filteredData]);

    useEffect(() => {
        const loadClasses = async () => {
            try {
                const resClasses = await api.get('/classes');
                const classesData = resClasses.data.classes || [];
                setClassList(["All", ...classesData.map((c: any) => c.class_name)]);
            } catch (err) {
                console.error("Failed to load classes", err);
            }
        };
        loadClasses();
        // Initial fetch
        fetchReport();
    }, []);

    const fetchReport = async () => {
        try {
            setLoading(true);
            setError('');
            const params = new URLSearchParams({
                class: selectedClass === 'All' ? '' : selectedClass, // Handle 'All' correctly if backend expects empty or 'All'
                section: selectedSection === 'All' ? '' : selectedSection,
                ...(minDueAmount && { min_due: minDueAmount })
            });

            // If backend expects 'All' literally, keep it. 
            // Original code sent selectedClass directly. 
            // I'll stick to sending 'All' if simpler, or check logic.
            // If I look at DailyReport refactor, I sent 'All'.
            // Here due report might be different. 
            // But let's assume 'All' is handled or I can filter locally if I fetch everything?
            // Due report for "All" classes is huge.
            // I will send the params. 
            // But if params are passed as 'All', does backend handle it?
            // Usually yes if I wrote it or if it was there.
            // I'll stick to matching the previous logic: `class: selectedClass`.

            const params2 = new URLSearchParams();
            if (selectedClass !== 'All') params2.append('class', selectedClass);
            if (selectedSection !== 'All') params2.append('section', selectedSection);
            if (minDueAmount) params2.append('min_due', minDueAmount);

            const res = await api.get(`/reports/fees/late-due?${params2.toString()}`);
            if (!Array.isArray(res.data)) {
                throw { response: { data: { error: 'Unexpected response from the server.' } } };
            }
            setData(res.data);
            setFilteredData(res.data);
        } catch (err: any) {
            setData([]);
            setFilteredData([]);
            setError(err.response
                ? (err.response.data?.error || 'Error fetching report')
                : 'Could not reach the server. Check your connection and try again.');
        } finally {
            setLoading(false);
        }
    };

    // Derived State: Local Filtering (Search + maybe class/section if we fetched all)
    // Derived State: Filtered Data (Robust Client-Side Filtering)
    useEffect(() => {
        if (!data) return;
        let res = data;

        // 1. Strict Class Filter (if not All)
        if (selectedClass !== 'All') {
            res = res.filter(s => s.class === selectedClass);
        }

        // 2. Strict Section Filter (if not All)
        if (selectedSection !== 'All') {
            res = res.filter(s => s.section === selectedSection);
        }

        // 3. Search Filter
        if (searchTerm) {
            const term = searchTerm.toLowerCase();
            res = res.filter(s =>
                (s.name?.toLowerCase() || '').includes(term) ||
                (s.admission_no?.toLowerCase() || '').includes(term) ||
                (s.adm_no?.toLowerCase() || '').includes(term) || // Fallback
                (s.father_mobile?.includes(term))
            );
        }
        setFilteredData(res);
    }, [searchTerm, data, selectedClass, selectedSection]);

    const totalDue = filteredData.reduce((sum, s) => sum + dueRowDue(s), 0);
    const totalFee = filteredData.reduce((sum, s) => sum + dueRowFee(s), 0);
    const totalPaid = filteredData.reduce((sum, s) => sum + dueRowPaid(s), 0);
    const totalConcession = filteredData.reduce((sum, s) => sum + dueRowConcession(s), 0);
    const mismatchCount = filteredData.filter(dueRowHasMismatch).length;

    const downloadExcel = () => {
        if (!filteredData.length) return;
        const excelData = filteredData.map((s: any) => ({
            StudentName: s.name,
            AdmissionNo: s.admission_no || s.adm_no || s.admissionNo || '-',
            Class: `${s.class} ${s.section || ''}`,
            FatherName: s.father_name || s.father || s.parent_name || '-',
            FatherMobile: s.father_mobile,
            TotalFee: dueRowFee(s),
            Concession: dueRowConcession(s),
            NetPayable: s.net_payable ?? (dueRowFee(s) - dueRowConcession(s)),
            PaidAmount: dueRowPaid(s),
            DueAmount: dueRowDue(s),
            StoredDueAmount: dueRowStoredDue(s),
            BalanceMismatch: dueRowHasMismatch(s) ? 'Yes' : ''
        }));

        const worksheet = XLSX.utils.json_to_sheet(excelData);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Late Fee Due Report");
        const excelBuffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
        const blob = new Blob([excelBuffer], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        });
        saveAs(blob, `Late_Fee_Due_Report.xlsx`);
    };

    const downloadPDF = () => {
        if (!filteredData.length) return;
        const doc = new jsPDF("l", "mm", "a4");
        doc.text("Late Fee Due Report", 14, 15);

        const tableColumn = [
            "Student", "Adm No", "Class", "Father Name", "Mobile", "Total Fee", "Concession", "Paid", "Due"
        ];

        const tableRows = filteredData.map((s: any) => ([
            s.name,
            s.admission_no || s.adm_no || s.admissionNo || '-',
            `${s.class} ${s.section || ''}`,
            s.father_name || s.father || s.parent_name || '-',
            s.father_mobile,
            dueRowFee(s),
            dueRowConcession(s),
            dueRowPaid(s),
            dueRowDue(s)
        ]));

        autoTable(doc, {
            head: [tableColumn],
            body: tableRows,
            startY: 20,
            styles: { fontSize: 8 }
        });

        doc.save("Late_Fee_Due_Report.pdf");
    };

    return (
        <div className="space-y-4 p-3 sm:p-4">
            <FilterContainer>
                {/* Class */}
                <div>
                    <label className="label" htmlFor="fr-latedue-class">Class</label>
                    <select id="fr-latedue-class"
                        value={selectedClass}
                        onChange={(e) => setSelectedClass(e.target.value)}
                        className="select"
                    >
                        {classList.map(c => (
                            <option key={c} value={c}>{c === 'All' ? 'All Classes' : c}</option>
                        ))}
                    </select>
                </div>

                {/* Section */}
                <div>
                    <label className="label" htmlFor="fr-latedue-section">Section</label>
                    <select id="fr-latedue-section"
                        value={selectedSection}
                        onChange={(e) => setSelectedSection(e.target.value)}
                        className="select"
                    >
                        {sections.map(s => (
                            <option key={s} value={s}>{s === 'All' ? 'All Sections' : s}</option>
                        ))}
                    </select>
                </div>

                {/* Search */}
                <div className="sm:col-span-2">
                    <label className="label" htmlFor="fr-latedue-search-student">Search Student</label>
                    <input id="fr-latedue-search-student"
                        type="text"
                        placeholder="Name, admission no, mobile..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="input"
                    />
                </div>
            </FilterContainer>

            {/* Actions Row */}
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <button
                    onClick={fetchReport}
                    className="btn btn-primary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                    Search Report
                </button>
                <div className="hidden flex-grow sm:block"></div>
                <button
                    onClick={downloadExcel}
                    className="btn btn-secondary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                    Export Excel
                </button>
                <button
                    onClick={downloadPDF}
                    className="btn btn-secondary"
                >
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" /></svg>
                    Export PDF
                </button>
            </div>

            {loading && <LoadingState label="Loading..." className="!py-6" />}
            {error && <Alert tone="danger">{error}</Alert>}
            {!loading && !error && mismatchCount > 0 && (
                <Alert tone="warning">
                    {mismatchCount} student{mismatchCount === 1 ? '' : 's'} in this list {mismatchCount === 1 ? 'has' : 'have'} a stored due amount that does not match fee − concession − paid.
                    The Due Amount column shows the calculated figure; the stored figure is shown beside it. Use Fee Reconciliation Audit to review these.
                </Alert>
            )}

            {/* Summary Cards */}
            <div className="grid grid-cols-1 xs:grid-cols-2 lg:grid-cols-4 gap-3">
                <StatCard label="Total Students with Dues" value={String(filteredData.length)} />
                <StatCard label="Total Fee Demand" value={totalFee} subtext={`Concession ₹${totalConcession.toLocaleString('en-IN')} · Paid ₹${totalPaid.toLocaleString('en-IN')}`} />
                <StatCard label="Total Due Amount" value={totalDue} />
                <StatCard
                    label="Avg Due per Student"
                    value={`₹${(filteredData.length ? Math.round(totalDue / filteredData.length) : 0).toLocaleString('en-IN')}`}
                />
            </div>

            {/* Late Fee Due Table */}
            <div className="card overflow-hidden">
                <div className="table-wrap rounded-none border-0">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>S.No</th>
                                <th>Student Name</th>
                                <th>Adm No.</th>
                                <th>Class</th>
                                <th>Father Name</th>
                                <th>Mobile</th>
                                <th className="num">Total Fee</th>
                                <th className="num">Concession</th>
                                <th className="num">Paid</th>
                                <th className="num">Due Amount</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredData.length === 0 ? (
                                <tr>
                                    <td colSpan={10}>
                                        <EmptyState
                                            title={error ? 'Report could not be loaded' : loading ? 'Loading...' : 'No students with pending dues!'}
                                            className="!py-8"
                                        />
                                    </td>
                                </tr>
                            ) : (
                                <>
                                    {filteredData.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage).map((s, idx) => {
                                        const sNo = ((currentPage - 1) * rowsPerPage) + idx + 1;
                                        return (
                                            <tr key={s.student_id || idx} className="h-[45px]">
                                                <td className="text-neutral-500">{sNo}</td>
                                                <td className="font-medium text-neutral-900">{s.name}</td>
                                                <td className="text-primary-600">{s.admission_no || s.adm_no || s.admissionNo || '-'}</td>
                                                <td>{s.class} {s.section}</td>
                                                <td className="text-neutral-600">{s.father_name || s.father || s.parent_name || '-'}</td>
                                                <td>
                                                    <a href={`tel:${s.father_mobile}`} className="text-primary-600 hover:underline">
                                                        {s.father_mobile}
                                                    </a>
                                                </td>
                                                <td className="num">₹{dueRowFee(s).toLocaleString('en-IN')}</td>
                                                <td className="num text-warning-700">
                                                    {dueRowConcession(s) > 0 ? `₹${dueRowConcession(s).toLocaleString('en-IN')}` : '-'}
                                                </td>
                                                <td className="num text-accent-600">
                                                    ₹{dueRowPaid(s).toLocaleString('en-IN')}
                                                </td>
                                                <td className="num font-bold text-danger-600">
                                                    ₹{dueRowDue(s).toLocaleString('en-IN')}
                                                    {dueRowHasMismatch(s) && (
                                                        <div className="mt-0.5 whitespace-nowrap text-[11px] font-medium text-warning-800" title="Stored due amount differs from fee − concession − paid">
                                                            Mismatch · stored ₹{dueRowStoredDue(s).toLocaleString('en-IN')}
                                                        </div>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                    {/* Empty rows for stability */}
                                    {Array.from({ length: rowsPerPage - (filteredData.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage).length) }).map((_, i) => (
                                        <tr key={`empty-${i}`} className="h-[45px]">
                                            <td colSpan={10}>&nbsp;</td>
                                        </tr>
                                    ))}
                                </>
                            )}
                        </tbody>
                        {filteredData.length > 0 && (
                            <tfoot>
                                <tr>
                                    <td colSpan={6} className="num">Total:</td>
                                    <td className="num">₹{totalFee.toLocaleString('en-IN')}</td>
                                    <td className="num text-warning-700">₹{totalConcession.toLocaleString('en-IN')}</td>
                                    <td className="num text-accent-600">
                                        ₹{totalPaid.toLocaleString('en-IN')}
                                    </td>
                                    <td className="num text-danger-600">
                                        ₹{totalDue.toLocaleString('en-IN')}
                                    </td>
                                </tr>
                            </tfoot>
                        )}
                    </table>
                </div>
                <Pagination
                    currentPage={currentPage}
                    totalPages={Math.ceil(filteredData.length / rowsPerPage)}
                    onPageChange={setCurrentPage}
                    totalRecords={filteredData.length}
                    perPage={rowsPerPage}
                />
            </div>

            {/* Class-wise Due Summary */}
            {filteredData.length > 0 && (
                <div className="card card-body">
                    <h4 className="section-title mb-3">Class-wise Due Summary</h4>
                    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
                        {Object.entries(
                            filteredData.reduce((acc: any, s) => {
                                const key = `${s.class} ${s.section || ''}`;
                                acc[key] = (acc[key] || 0) + dueRowDue(s);
                                return acc;
                            }, {})
                        ).map(([cls, amt]: any) => (
                            <div key={cls} className="min-w-0 rounded-lg border border-neutral-200 bg-white p-3">
                                <p className="mb-1 text-xs font-medium text-neutral-500">{cls}</p>
                                <p className="break-words font-semibold tabular-nums text-danger-600">₹{Number(amt).toLocaleString('en-IN')}</p>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );


};
// --------------------------------------------------------------------------
// Search Student Report (NEW)
// --------------------------------------------------------------------------
export const SearchStudentReport: React.FC<ReportProps> = ({ onViewReceipt }) => {
    const [searchTerm, setSearchTerm] = useState('');
    const [searchType, setSearchType] = useState<'name' | 'admission'>('admission');
    const [students, setStudents] = useState<any[]>([]);
    const [selectedStudent, setSelectedStudent] = useState<any>(null);
    const [receipts, setReceipts] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [searching, setSearching] = useState(false);
    const [error, setError] = useState('');

    // Edit Modal State
    const [editingReceipt, setEditingReceipt] = useState<any>(null);
    const [editForm, setEditForm] = useState({
        mode: '',
        transaction_id: '',
        cheque_no: '',
        bank_name: '',
        cheque_date: '',
        date: ''
    });
    const [saving, setSaving] = useState(false);

    // Check admin role
    // NEW (Robust Detection)
    const getUserRole = (): string => {
        // Check direct keys
        const directRole = localStorage.getItem('userRole') ||
            localStorage.getItem('role') ||
            localStorage.getItem('user_role');
        if (directRole) return directRole.toLowerCase();

        // Check JSON user objects
        const possibleKeys = ['user', 'currentUser', 'authUser', 'userData', 'loggedInUser'];
        for (const key of possibleKeys) {
            try {
                const data = localStorage.getItem(key);
                if (data) {
                    const parsed = JSON.parse(data);
                    const role = parsed?.role || parsed?.userRole || parsed?.user_role;
                    if (role) return String(role).toLowerCase();
                }
            } catch {
                // Not JSON, skip
            }
        }

        // Try to decode JWT token
        try {
            const token = localStorage.getItem('token') || localStorage.getItem('access_token') || localStorage.getItem('authToken');
            if (token) {
                const payload = JSON.parse(atob(token.split('.')[1]));
                const role = payload?.role || payload?.user_role;
                if (role) return String(role).toLowerCase();
            }
        } catch {
            // Invalid token
        }

        return '';
    };

    const user = JSON.parse(localStorage.getItem('user') || '{}');
    const isAdmin = hasPermission(user, 'fees.fee.take-fee', 'delete'); // Usually, if they can delete/cancel, they can edit
    
    // DEBUG: Remove after testing
    console.log('Detected PBAC permission for editing receipts:', isAdmin);

    const paymentModes = ["Cash", "UPI", "Card", "Bank Transfer", "Cheque"];

    // Search students by name or admission no
    const handleSearch = async () => {
        if (!searchTerm.trim()) {
            notify('Please enter a search term', 'warning');
            return;
        }
        try {
            setSearching(true);
            setError('');
            setStudents([]);
            setSelectedStudent(null);
            setReceipts([]);

            const params = new URLSearchParams({
                q: searchTerm.trim(),
                type: searchType
            });
            const res = await api.get(`/students/search?${params.toString()}`);
            const list = res.data.students || res.data || [];
            setStudents(list);

            // Auto-select if exact match (admission no)
            if (list.length === 1) {
                handleSelectStudent(list[0]);
            } else if (list.length === 0) {
                setError('No students found');
            }
        } catch (err: any) {
            setError(err.response?.data?.error || 'Failed to search students');
        } finally {
            setSearching(false);
        }
    };

    // Fetch receipts for selected student
    const handleSelectStudent = async (student: any) => {
        try {
            setLoading(true);
            setSelectedStudent(student);
            setError('');

            const studentId = student.id || student.student_id;
            const res = await api.get(`/reports/fees/student-receipts/${studentId}`);
            setReceipts(res.data.receipts || []);
        } catch (err: any) {
            setError(err.response?.data?.error || 'Failed to fetch receipts');
            setReceipts([]);
        } finally {
            setLoading(false);
        }
    };

    // Open edit modal (admin only)
    const handleEditReceipt = (receipt: any) => {
        if (!isAdmin) {
            notify('Only admin can edit receipt details', 'warning');
            return;
        }
        setEditingReceipt(receipt);
        setEditForm({
            mode: receipt.mode || 'Cash',
            transaction_id: receipt.transaction_id || '',
            cheque_no: receipt.cheque_no || '',
            bank_name: receipt.bank_name || '',
            cheque_date: receipt.cheque_date || '',
            date: receipt.date || ''
        });
    };

    // Save edited receipt
    const handleSaveEdit = async () => {
        if (!editingReceipt) return;
        try {
            setSaving(true);
            const payload: any = {
                mode: editForm.mode,
                date: editForm.date
            };
            if (editForm.mode === 'Cheque') {
                payload.cheque_no = editForm.cheque_no;
                payload.bank_name = editForm.bank_name;
                payload.cheque_date = editForm.cheque_date;
                payload.transaction_id = '';
            } else if (editForm.mode === 'Cash') {
                payload.transaction_id = '';
            } else {
                payload.transaction_id = editForm.transaction_id;
            }

            await api.put(`/reports/fees/receipt/${editingReceipt.receipt_no}`, payload);

            // Refresh receipts
            if (selectedStudent) {
                await handleSelectStudent(selectedStudent);
            }
            setEditingReceipt(null);
            notify('Receipt updated successfully', 'success');
        } catch (err: any) {
            notify(err.response?.data?.error || 'Failed to update receipt', 'error');
        } finally {
            setSaving(false);
        }
    };

    const totalCollected = receipts.reduce((sum, r) => sum + Number(r.amount_paid || r.amount || 0), 0);

    return (
        <div className="space-y-4 p-3 sm:p-4">
            {/* Search Bar */}
            <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 sm:p-4">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-3">
                        <label className="label" htmlFor="fr-search-type">Search By</label>
                        <select
                            id="fr-search-type"
                            value={searchType}
                            onChange={(e) => setSearchType(e.target.value as 'name' | 'admission')}
                            className="select"
                        >
                            <option value="admission">Admission Number</option>
                            <option value="name">Student Name</option>
                        </select>
                    </div>
                    <div className="md:col-span-7">
                        <label className="label" htmlFor="fr-search-term">
                            {searchType === 'admission' ? 'Admission Number' : 'Student Name'}
                        </label>
                        <input
                            id="fr-search-term"
                            type="text"
                            placeholder={searchType === 'admission' ? 'e.g. HARG0001' : 'Enter student name...'}
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                            className="input"
                        />
                    </div>
                    <div className="md:col-span-2">
                        <button
                            onClick={handleSearch}
                            disabled={searching}
                            className="btn btn-primary w-full"
                        >
                            {searching ? 'Searching...' : '🔍 Search'}
                        </button>
                    </div>
                </div>
            </div>

            {error && <Alert tone="danger">{error}</Alert>}

            {/* Student List (when multiple results) */}
            {students.length > 1 && !selectedStudent && (
                <div className="card overflow-hidden">
                    <div className="card-header">
                        <h4 className="section-title">Select a Student ({students.length} found)</h4>
                    </div>
                    <div className="table-wrap rounded-none border-0 p-3 sm:p-0">
                        <table className="data-table table-stack">
                            <thead>
                                <tr>
                                    <th>Adm No.</th>
                                    <th>Student Name</th>
                                    <th>Class</th>
                                    <th>Father Name</th>
                                    <th>Mobile</th>
                                    <th className="text-center">Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {students.map((s: any, idx: number) => (
                                    <tr key={idx}>
                                        <td data-label="Adm No." className="font-medium text-primary-700">{s.admission_no || s.adm_no}</td>
                                        <td data-label="Student Name" data-primary className="font-medium">{s.name}</td>
                                        <td data-label="Class">{s.class} {s.section}</td>
                                        <td data-label="Father Name">{s.father_name || s.father || '-'}</td>
                                        <td data-label="Mobile">{s.father_mobile || '-'}</td>
                                        <td className="actions sm:text-center">
                                            <button
                                                onClick={() => handleSelectStudent(s)}
                                                className="btn btn-primary btn-sm"
                                            >
                                                View Receipts
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Selected Student Info */}
            {selectedStudent && (
                <div className="rounded-lg border border-primary-200 bg-primary-50 p-3 sm:p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 xs:grid-cols-2 md:grid-cols-4">
                            <div className="min-w-0">
                                <p className="text-xs text-neutral-500">Student Name</p>
                                <p className="break-words font-semibold text-neutral-900">{selectedStudent.name}</p>
                            </div>
                            <div className="min-w-0">
                                <p className="text-xs text-neutral-500">Admission No.</p>
                                <p className="break-words font-semibold text-primary-700">{selectedStudent.admission_no || selectedStudent.adm_no}</p>
                            </div>
                            <div className="min-w-0">
                                <p className="text-xs text-neutral-500">Class</p>
                                <p className="break-words font-semibold text-neutral-900">{selectedStudent.class} {selectedStudent.section}</p>
                            </div>
                            <div className="min-w-0">
                                <p className="text-xs text-neutral-500">Father Name</p>
                                <p className="break-words font-semibold text-neutral-900">{selectedStudent.father_name || selectedStudent.father || '-'}</p>
                            </div>
                        </div>
                        <button
                            onClick={() => { setSelectedStudent(null); setReceipts([]); }}
                            className="btn btn-ghost btn-sm self-start"
                        >
                            <span aria-hidden="true">✕</span> Clear
                        </button>
                    </div>
                </div>
            )}

            {loading && <LoadingState label="Loading receipts..." className="!py-6" />}

            {/* Receipts Summary */}
            {selectedStudent && !loading && (
                <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <StatCard label="Total Receipts" value={receipts.length} color="blue" />
                        <StatCard label="Total Collected" value={totalCollected} color="green" />
                        <StatCard label="Edit Access" value={isAdmin ? 'Admin (Allowed)' : 'View Only'} color={isAdmin ? 'green' : 'orange'} />
                    </div>

                    {/* Receipts Table - Custom with Edit Button */}
                    {receipts.length === 0 ? (
                        <div className="rounded-lg border border-neutral-200 bg-white">
                            <EmptyState title="No receipts found for this student" />
                        </div>
                    ) : (
                        <div className="table-wrap">
                            <table className="data-table">
                                <thead>
                                    <tr>
                                        <th>S.No</th>
                                        <th>Rcpt No</th>
                                        <th>Date/Time</th>
                                        <th>Fee Type</th>
                                        <th className="num">Paid</th>
                                        <th className="num">Due</th>
                                        <th>Mode</th>
                                        <th>Trans/Cheque</th>
                                        <th>Taken By</th>
                                        <th className="text-center">Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {receipts.map((r: any, idx: number) => (
                                        <tr key={idx}>
                                            <td className="text-neutral-500">{idx + 1}</td>
                                            <td className="font-medium text-primary-700">{r.receipt_no}</td>
                                            <td className="text-xs text-neutral-600">
                                                {formatDateDDMMYYYY(r.date)}<br />
                                                <span className="text-neutral-400">{r.time}</span>
                                            </td>
                                            <td className="max-w-[200px] truncate" title={r.fee_type_str}>{r.fee_type_str || '-'}</td>
                                            <td className="num font-semibold">₹{(r.amount_paid || r.amount || 0).toLocaleString()}</td>
                                            <td className="num text-danger-600">₹{(r.due_amount || 0).toLocaleString()}</td>
                                            <td>
                                                <span className={`badge ${r.mode === 'Cash' ? 'badge-success' :
                                                    r.mode === 'UPI' ? 'badge-primary' :
                                                        r.mode === 'Cheque' ? 'badge-warning' :
                                                            'badge-neutral'
                                                    }`}>
                                                    {r.mode}
                                                </span>
                                            </td>
                                            <td className="text-xs max-w-[180px]">
                                                {r.mode === 'Cheque' ? (
                                                    <div>
                                                        <div>{r.cheque_no || '-'}</div>
                                                        <div className="text-neutral-400">{r.bank_name || '-'}</div>
                                                    </div>
                                                ) : (
                                                    <div className="truncate" title={r.transaction_id}>{r.transaction_id || '-'}</div>
                                                )}
                                            </td>
                                            <td className="text-neutral-600">{r.collected_by}</td>
                                            <td className="text-center">
                                                <div className="flex gap-1 justify-center">
                                                    <button
                                                        onClick={() => onViewReceipt(r.receipt_no)}
                                                        className="btn btn-secondary btn-sm"
                                                    >
                                                        View
                                                    </button>
                                                    {isAdmin && (
                                                        <button
                                                            onClick={() => handleEditReceipt(r)}
                                                            className="btn btn-ghost btn-sm text-primary-700"
                                                        >
                                                            Edit
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                                <tfoot>
                                    <tr>
                                        <td colSpan={4} className="num">Total:</td>
                                        <td className="num">₹{totalCollected.toLocaleString()}</td>
                                        <td colSpan={5}></td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    )}
                </>
            )}

            {/* Edit Modal */}
            {editingReceipt && (
                <Modal
                    open
                    onClose={() => setEditingReceipt(null)}
                    title={<>Edit Receipt: {editingReceipt.receipt_no}</>}
                    closeOnBackdrop={false}
                    footer={
                        <>
                            <button
                                onClick={() => setEditingReceipt(null)}
                                disabled={saving}
                                className="btn btn-secondary"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleSaveEdit}
                                disabled={saving}
                                className="btn btn-primary"
                            >
                                {saving ? 'Saving...' : 'Save Changes'}
                            </button>
                        </>
                    }
                >
                    <div className="space-y-4">
                        {/* Read-only info */}
                        <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm">
                            <div className="grid grid-cols-2 gap-2">
                                <div className="min-w-0">
                                    <span className="text-neutral-500">Student:</span>
                                    <p className="break-words font-semibold">{selectedStudent?.name}</p>
                                </div>
                                <div className="min-w-0">
                                    <span className="text-neutral-500">Amount Paid:</span>
                                    <p className="font-semibold text-accent-700">
                                        ₹{(editingReceipt.amount_paid || editingReceipt.amount || 0).toLocaleString()}
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* Editable: Date */}
                        <div>
                            <label className="label label-required" htmlFor="fr-edit-date">
                                Payment Date
                            </label>
                            <input
                                id="fr-edit-date"
                                type="date"
                                value={editForm.date ? (
                                    /^\d{2}-\d{2}-\d{4}$/.test(editForm.date)
                                        ? editForm.date.split('-').reverse().join('-')
                                        : editForm.date.split('T')[0]
                                ) : ''}
                                onChange={(e) => setEditForm({ ...editForm, date: e.target.value })}
                                className="input"
                            />
                        </div>

                        {/* Editable: Mode */}
                        <div>
                            <label className="label label-required" htmlFor="fr-edit-mode">
                                Payment Mode
                            </label>
                            <select
                                id="fr-edit-mode"
                                value={editForm.mode}
                                onChange={(e) => setEditForm({ ...editForm, mode: e.target.value })}
                                className="select"
                            >
                                {paymentModes.map(m => (
                                    <option key={m} value={m}>{m}</option>
                                ))}
                            </select>
                        </div>

                        {/* Conditional fields based on mode */}
                        {editForm.mode === 'Cheque' ? (
                            <>
                                <div>
                                    <label className="label" htmlFor="fr-edit-cheque-no">Cheque No.</label>
                                    <input
                                        id="fr-edit-cheque-no"
                                        type="text"
                                        value={editForm.cheque_no}
                                        onChange={(e) => setEditForm({ ...editForm, cheque_no: e.target.value })}
                                        className="input"
                                    />
                                </div>
                                <div>
                                    <label className="label" htmlFor="fr-edit-bank-name">Bank Name</label>
                                    <input
                                        id="fr-edit-bank-name"
                                        type="text"
                                        value={editForm.bank_name}
                                        onChange={(e) => setEditForm({ ...editForm, bank_name: e.target.value })}
                                        className="input"
                                    />
                                </div>
                                <div>
                                    <label className="label" htmlFor="fr-edit-cheque-date">Cheque Date</label>
                                    <input
                                        id="fr-edit-cheque-date"
                                        type="date"
                                        value={editForm.cheque_date ? (
                                            /^\d{2}-\d{2}-\d{4}$/.test(editForm.cheque_date)
                                                ? editForm.cheque_date.split('-').reverse().join('-')
                                                : editForm.cheque_date.split('T')[0]
                                        ) : ''}
                                        onChange={(e) => setEditForm({ ...editForm, cheque_date: e.target.value })}
                                        className="input"
                                    />
                                </div>
                            </>
                        ) : editForm.mode !== 'Cash' ? (
                            <div>
                                <label className="label" htmlFor="fr-edit-transaction-id">Transaction ID</label>
                                <input
                                    id="fr-edit-transaction-id"
                                    type="text"
                                    value={editForm.transaction_id}
                                    onChange={(e) => setEditForm({ ...editForm, transaction_id: e.target.value })}
                                    className="input"
                                />
                            </div>
                        ) : null}

                        <Alert tone="warning" className="text-xs">
                            Only Payment Date, Mode, and Transaction/Cheque details can be edited. Amount, Fee Type, and Student details are non-editable.
                        </Alert>
                    </div>
                </Modal>
            )}
        </div>
    );
};
export default {
    TodayCollection,
    DailyReport,
    MonthlyReport,
    ClassWiseReport,
    InstallmentWiseReport,
    DueReport,
    LateFeeDueReport,
    SearchStudentReport
};