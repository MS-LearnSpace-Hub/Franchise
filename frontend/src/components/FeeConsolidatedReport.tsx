import React, { useEffect, useState } from 'react';
import api from '../api';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { Alert, EmptyState, ErrorState, LoadingState, notify } from '../ui';
import { Pagination, formatDateDDMMYYYY, useClassSections } from './FeeReportComponents';

/**
 * Consolidated fee report (GET /reports/fees/consolidated): receipts of a date
 * range across one or more academic years. The screen lists one row per
 * receipt; the Excel export has one row per fee line item.
 */

interface ConsolidatedReportProps {
    onViewReceipt?: (receiptNo: string, studentId?: number) => void;
}

interface ConsolidatedResponse {
    start_date: string;
    end_date: string;
    total_records: number;
    total_line_items: number;
    total_paid: number;
    total_concession: number;
    total_due: number;
    receipts: any[];
    line_items: any[];
}

const num = (v: unknown): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};

const inr = (v: unknown) => `₹${num(v).toLocaleString('en-IN')}`;

const todayIso = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const PAYMENT_MODES = ['All', 'Cash', 'CardSwap', 'Online', 'UPI', 'Cheque'];

const FeeConsolidatedReport: React.FC<ConsolidatedReportProps> = ({ onViewReceipt }) => {
    const [startDate, setStartDate] = useState<string>(todayIso);
    const [endDate, setEndDate] = useState<string>(todayIso);
    const [availableYears, setAvailableYears] = useState<string[]>([]);
    const [selectedYears, setSelectedYears] = useState<string[]>(['All']);
    const [classList, setClassList] = useState<string[]>(['All']);
    const [feeTypes, setFeeTypes] = useState<any[]>([]);
    const [selectedClass, setSelectedClass] = useState('All');
    const [selectedSection, setSelectedSection] = useState('All');
    const [selectedFeeType, setSelectedFeeType] = useState('All');
    const [selectedMode, setSelectedMode] = useState('All');
    const [selectedDateType, setSelectedDateType] = useState('either');
    const [selectedStatus, setSelectedStatus] = useState('A');
    const [rawData, setRawData] = useState<ConsolidatedResponse | null>(null);
    const [loadedStatus, setLoadedStatus] = useState('A');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [filterError, setFilterError] = useState('');
    const [currentPage, setCurrentPage] = useState(1);
    const rowsPerPage = 15;

    const sections = useClassSections(selectedClass);

    useEffect(() => {
        const init = async () => {
            try {
                const [resYears, resClasses, resTypes] = await Promise.all([
                    api.get('/org/academic-years'),
                    api.get('/classes'),
                    api.get('/fee-types'),
                ]);
                const yearRows: any[] = resYears.data?.academic_years || (Array.isArray(resYears.data) ? resYears.data : []);
                setAvailableYears(yearRows.map((y: any) => (typeof y === 'string' ? y : y.code || y.name)).filter(Boolean));

                const classesData = resClasses.data?.classes || [];
                setClassList(['All', ...classesData.map((c: any) => c.class_name)]);

                const allTypes = Array.isArray(resTypes.data) ? resTypes.data : resTypes.data?.fee_types || [];
                setFeeTypes(allTypes);
            } catch (err) {
                console.error('Consolidated report filter options failed to load', err);
                setFilterError('Some filter lists could not be loaded. The report can still be run with "All".');
            }
        };
        init();
    }, []);

    const toggleYear = (year: string) => {
        if (year === 'All') {
            setSelectedYears(['All']);
            return;
        }
        setSelectedYears(prev => {
            const withoutAll = prev.filter(y => y !== 'All');
            if (withoutAll.includes(year)) {
                const next = withoutAll.filter(y => y !== year);
                return next.length === 0 ? ['All'] : next;
            }
            return [...withoutAll, year];
        });
    };

    const fetchReport = async () => {
        if (!startDate || !endDate) {
            notify('Select both dates.', 'warning');
            return;
        }
        if (new Date(endDate).getTime() < new Date(startDate).getTime()) {
            notify('"To Date" cannot be before "From Date".', 'warning');
            return;
        }
        try {
            setLoading(true);
            setError('');
            setCurrentPage(1);
            const res = await api.get('/reports/fees/consolidated', {
                params: {
                    start_date: startDate,
                    end_date: endDate,
                    academic_years: selectedYears.includes('All') ? 'All' : selectedYears.join(','),
                    class: selectedClass,
                    section: selectedSection,
                    fee_type: selectedFeeType,
                    mode: selectedMode,
                    date_type: selectedDateType,
                    status: selectedStatus,
                },
            });
            if (!res.data || !Array.isArray(res.data.receipts)) {
                throw { response: { data: { error: 'Unexpected response from the server.' } } };
            }
            setRawData(res.data);
            setLoadedStatus(selectedStatus);
        } catch (err: any) {
            setError(err.response
                ? (err.response.data?.error || 'Failed to fetch consolidated report')
                : 'Could not reach the server. Check your connection and try again.');
            setRawData(null);
        } finally {
            setLoading(false);
        }
    };

    const receipts: any[] = rawData?.receipts || [];
    const lineItems: any[] = rawData?.line_items || [];
    const totalPages = Math.ceil(receipts.length / rowsPerPage);
    const currentItems = receipts.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

    const totalPaid = num(rawData?.total_paid);
    const totalConcession = num(rawData?.total_concession);
    const totalDue = num(rawData?.total_due);
    const sumOf = (rows: any[], key: string) => rows.reduce((s: number, r: any) => s + num(r[key]), 0);

    const handleDownloadExcel = () => {
        if (!lineItems.length) return;
        const excelData = lineItems.map((item: any, idx: number) => ({
            'S.No': idx + 1,
            Student: item.student_name,
            AdmissionNo: item.admission_no,
            Class: `${item.class || ''} ${item.section || ''}`.trim(),
            Branch: item.branch,
            AcademicYear: item.academic_year || '',
            ReceiptNo: item.receipt_no,
            FeeType: item.fee_type || '-',
            Installment: item.installment_name || '-',
            TotalAmount: num(item.gross_amount),
            Concession: num(item.concession),
            Payable: num(item.net_payable),
            Paid: num(item.amount_paid),
            Due: num(item.due_amount),
            Mode: item.mode,
            Remarks: item.note || '-',
            TransactionID: item.transaction_id || '-',
            PaymentDate: formatDateDDMMYYYY(item.payment_date || item.date),
            CreatedDate: formatDateDDMMYYYY(item.created_date || item.created_at),
            Time: item.created_time || item.time || '',
            TakenBy: item.collected_by,
            Status: item.status === 'I' ? 'Cancelled' : 'Active',
        }));
        const worksheet = XLSX.utils.json_to_sheet(excelData);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Report');
        const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
        const blob = new Blob([excelBuffer], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
        saveAs(blob, `Consolidated_Fee_Report_${startDate}_to_${endDate}.xlsx`);
    };

    return (
        <div className="space-y-4 p-3 sm:p-4">
            <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 sm:p-4">
                <h3 className="eyebrow mb-3">Filters</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                        <label className="label" htmlFor="fr-cons-from">From Date</label>
                        <input id="fr-cons-from" type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="input" />
                    </div>
                    <div>
                        <label className="label" htmlFor="fr-cons-to">To Date</label>
                        <input id="fr-cons-to" type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="input" />
                    </div>

                    <div className="sm:col-span-2" role="group" aria-labelledby="fr-cons-years-label">
                        <span id="fr-cons-years-label" className="label">Academic Year(s)</span>
                        <div className="flex min-h-[2.5rem] flex-wrap gap-2 rounded-md border border-neutral-300 bg-white p-2">
                            <button
                                type="button"
                                aria-pressed={selectedYears.includes('All')}
                                onClick={() => toggleYear('All')}
                                className={`badge px-2.5 py-1 ${selectedYears.includes('All') ? 'badge-primary' : 'badge-neutral'}`}
                            >
                                All Years
                            </button>
                            {availableYears.map(yr => {
                                const on = !selectedYears.includes('All') && selectedYears.includes(yr);
                                return (
                                    <button
                                        key={yr}
                                        type="button"
                                        aria-pressed={on}
                                        onClick={() => toggleYear(yr)}
                                        className={`badge px-2.5 py-1 ${on ? 'badge-primary' : 'badge-neutral'}`}
                                    >
                                        {on ? '✓ ' : ''}{yr}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div>
                        <label className="label" htmlFor="fr-cons-fee-type">Fee Type</label>
                        <select id="fr-cons-fee-type" value={selectedFeeType} onChange={e => setSelectedFeeType(e.target.value)} className="select">
                            <option value="All">All Fee Types</option>
                            {feeTypes.map(ft => (
                                <option key={ft.id} value={ft.fee_type}>{ft.fee_type}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="label" htmlFor="fr-cons-class">Class</label>
                        <select
                            id="fr-cons-class"
                            value={selectedClass}
                            onChange={e => { setSelectedClass(e.target.value); setSelectedSection('All'); }}
                            className="select"
                        >
                            {classList.map(c => (
                                <option key={c} value={c}>{c === 'All' ? 'All Classes' : c}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="label" htmlFor="fr-cons-section">Section</label>
                        <select id="fr-cons-section" value={selectedSection} onChange={e => setSelectedSection(e.target.value)} className="select">
                            {sections.map(s => (
                                <option key={s} value={s}>{s === 'All' ? 'All Sections' : s}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="label" htmlFor="fr-cons-mode">Payment Mode</label>
                        <select id="fr-cons-mode" value={selectedMode} onChange={e => setSelectedMode(e.target.value)} className="select">
                            {PAYMENT_MODES.map(m => (
                                <option key={m} value={m}>{m === 'All' ? 'All Modes' : m}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="label" htmlFor="fr-cons-date-type">Date Filter By</label>
                        <select id="fr-cons-date-type" value={selectedDateType} onChange={e => setSelectedDateType(e.target.value)} className="select">
                            <option value="either">Both (Payment or Created Date)</option>
                            <option value="payment_date">Payment Date Only</option>
                            <option value="created_at">Receipt Created Date Only</option>
                        </select>
                    </div>

                    <div>
                        <label className="label" htmlFor="fr-cons-status">Receipt Status</label>
                        <select id="fr-cons-status" value={selectedStatus} onChange={e => setSelectedStatus(e.target.value)} className="select">
                            <option value="A">Active receipts</option>
                            <option value="I">Cancelled receipts</option>
                            <option value="All">Active and cancelled</option>
                        </select>
                    </div>
                </div>
            </div>

            {filterError && <Alert tone="warning">{filterError}</Alert>}

            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <button onClick={fetchReport} disabled={loading} className="btn btn-primary">
                    {loading ? 'Loading...' : 'Generate Report'}
                </button>
                <div className="hidden flex-grow sm:block" />
                <button onClick={handleDownloadExcel} disabled={loading || lineItems.length === 0} className="btn btn-secondary">
                    Export Excel (one row per fee item)
                </button>
            </div>

            {loading && <LoadingState label="Loading consolidated report..." className="!py-6" />}

            {!loading && error && (
                <div className="card">
                    <ErrorState title="Could not load the consolidated report" description={error} onRetry={fetchReport} />
                </div>
            )}

            {!loading && !error && rawData && (
                <>
                    {loadedStatus !== 'A' && (
                        <Alert tone="warning">
                            {loadedStatus === 'I'
                                ? 'This report lists cancelled receipts only. The totals below are amounts of cancelled receipts, not collections.'
                                : 'This report includes cancelled receipts. The totals below add active and cancelled receipts together.'}
                        </Alert>
                    )}
                    <div className="grid grid-cols-1 gap-3 xs:grid-cols-2 lg:grid-cols-4">
                        <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-xs">
                            <p className="kpi-label">Total Receipts</p>
                            <p className="kpi-value mt-1 break-words">{num(rawData.total_records ?? receipts.length).toLocaleString('en-IN')}</p>
                            <p className="mt-1 text-xs text-neutral-500">{num(rawData.total_line_items ?? lineItems.length).toLocaleString('en-IN')} fee items</p>
                        </div>
                        <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-xs">
                            <p className="kpi-label">{loadedStatus === 'A' ? 'Total Collected' : 'Total Paid Amount'}</p>
                            <p className="kpi-value mt-1 break-words !text-accent-700">{inr(totalPaid)}</p>
                        </div>
                        <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-xs">
                            <p className="kpi-label">Total Concession</p>
                            <p className="kpi-value mt-1 break-words !text-warning-700">{inr(totalConcession)}</p>
                        </div>
                        <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-xs">
                            <p className="kpi-label">Total Due (at receipt time)</p>
                            <p className="kpi-value mt-1 break-words !text-danger-600">{inr(totalDue)}</p>
                        </div>
                    </div>

                    <div className="card overflow-hidden">
                        {receipts.length === 0 ? (
                            <EmptyState title="No receipts found" description="Try adjusting the date range or filters." />
                        ) : (
                            <>
                                <div className="table-wrap rounded-none border-0">
                                    <table className="data-table table-compact text-xs">
                                        <thead>
                                            <tr>
                                                <th>S.No</th>
                                                <th>Student Name</th>
                                                <th>Adm No.</th>
                                                <th>Class</th>
                                                <th>Branch</th>
                                                <th>Acad. Year</th>
                                                <th>Rcpt No</th>
                                                <th>Fee Type</th>
                                                <th className="num">Tot.Amt</th>
                                                <th className="num">Concession</th>
                                                <th className="num">Pay Amt</th>
                                                <th className="num">Paid</th>
                                                <th className="num">Due</th>
                                                <th>Mode</th>
                                                <th>Trans ID</th>
                                                <th>Note</th>
                                                <th>Payment Date</th>
                                                <th>Created Date</th>
                                                <th>Taken By</th>
                                                <th className="actions">Action</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {currentItems.map((r: any, idx: number) => {
                                                const sNo = (currentPage - 1) * rowsPerPage + idx + 1;
                                                const cancelled = r.status === 'I';
                                                return (
                                                    <tr key={`${r.branch_id ?? r.branch}-${r.receipt_no}-${idx}`} className={cancelled ? 'bg-danger-50/40' : ''}>
                                                        <td className="text-neutral-500">{sNo}</td>
                                                        <td className="whitespace-nowrap font-medium text-neutral-900">{r.student_name}</td>
                                                        <td className="whitespace-nowrap text-primary-600">{r.admission_no}</td>
                                                        <td className="whitespace-nowrap">{r.class}{r.section ? ` ${r.section}` : ''}</td>
                                                        <td className="whitespace-nowrap text-neutral-600">{r.branch}</td>
                                                        <td className="whitespace-nowrap"><span className="badge badge-primary">{r.academic_year}</span></td>
                                                        <td className="whitespace-nowrap font-mono">
                                                            {r.receipt_no}
                                                            {cancelled && <span className="badge badge-danger ml-1 font-sans">Cancelled</span>}
                                                        </td>
                                                        <td className="max-w-[220px] truncate" title={r.fee_type_str}>{r.fee_type_str || '-'}</td>
                                                        <td className="num font-medium">{inr(r.gross_amount)}</td>
                                                        <td className="num text-warning-700">{num(r.concession) > 0 ? inr(r.concession) : '-'}</td>
                                                        <td className="num">{inr(r.net_payable)}</td>
                                                        <td className="num font-bold">{inr(r.amount_paid)}</td>
                                                        <td className="num text-danger-600">{num(r.due_amount) > 0 ? inr(r.due_amount) : '-'}</td>
                                                        <td className="whitespace-nowrap">{r.mode}</td>
                                                        <td className="max-w-[150px]">
                                                            {r.mode === 'Cheque' ? (
                                                                <div className="truncate" title={`Chq: ${r.cheque_no || '-'} | ${r.bank_name || '-'} | ${r.cheque_date ? formatDateDDMMYYYY(r.cheque_date) : '-'}`}>
                                                                    <div>{r.cheque_no || '-'}</div>
                                                                    <div className="text-neutral-400">{r.bank_name || '-'}</div>
                                                                </div>
                                                            ) : (
                                                                <div className="truncate" title={r.transaction_id}>{r.transaction_id || '-'}</div>
                                                            )}
                                                        </td>
                                                        <td className="max-w-[120px] truncate text-neutral-500" title={r.note}>{r.note || '-'}</td>
                                                        <td className="whitespace-nowrap">{formatDateDDMMYYYY(r.date || r.payment_date)}</td>
                                                        <td className="whitespace-nowrap text-neutral-500">
                                                            {formatDateDDMMYYYY(r.created_date || r.created_at)}
                                                            {r.time ? <><br /><span className="text-[11px] text-neutral-400">{r.time}</span></> : null}
                                                        </td>
                                                        <td className="whitespace-nowrap text-neutral-600">{r.collected_by || '-'}</td>
                                                        <td className="actions">
                                                            {onViewReceipt && (
                                                                <button
                                                                    onClick={() => onViewReceipt(r.receipt_no, r.student_id)}
                                                                    className="btn btn-primary btn-sm"
                                                                >
                                                                    View
                                                                </button>
                                                            )}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                        <tfoot>
                                            <tr>
                                                <td colSpan={8} className="text-right">Page Total ({currentItems.length} receipts)</td>
                                                <td className="num">{inr(sumOf(currentItems, 'gross_amount'))}</td>
                                                <td className="num text-warning-700">{inr(sumOf(currentItems, 'concession'))}</td>
                                                <td className="num">{inr(sumOf(currentItems, 'net_payable'))}</td>
                                                <td className="num text-accent-700">{inr(sumOf(currentItems, 'amount_paid'))}</td>
                                                <td className="num text-danger-600">{inr(sumOf(currentItems, 'due_amount'))}</td>
                                                <td colSpan={7} />
                                            </tr>
                                            <tr>
                                                <td colSpan={8} className="text-right">Grand Total ({receipts.length} receipts)</td>
                                                <td className="num">{inr(sumOf(receipts, 'gross_amount'))}</td>
                                                <td className="num text-warning-700">{inr(totalConcession)}</td>
                                                <td className="num">{inr(sumOf(receipts, 'net_payable'))}</td>
                                                <td className="num text-accent-700">{inr(totalPaid)}</td>
                                                <td className="num text-danger-600">{inr(totalDue)}</td>
                                                <td colSpan={7} />
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>
                                <Pagination
                                    currentPage={currentPage}
                                    totalPages={totalPages}
                                    onPageChange={setCurrentPage}
                                    totalRecords={receipts.length}
                                    perPage={rowsPerPage}
                                />
                            </>
                        )}
                    </div>
                </>
            )}

            {!rawData && !loading && !error && (
                <div className="card">
                    <EmptyState
                        title="Select a date range and click Generate Report"
                        description="Receipts appear one per row; the Excel export has one row per fee line item."
                    />
                </div>
            )}
        </div>
    );
};

export default FeeConsolidatedReport;
