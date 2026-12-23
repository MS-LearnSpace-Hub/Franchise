import React, { useEffect, useState } from 'react';
import api from '../api';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Alert, EmptyState, ErrorState, LoadingState, notify } from '../ui';
import {
    FilterContainer,
    Pagination,
    StatCard,
    dueRowConcession,
    dueRowDue,
    dueRowFee,
    dueRowHasMismatch,
    dueRowPaid,
    dueRowStoredDue,
} from './FeeReportComponents';

/**
 * Standard fee due report (GET /reports/fees/standard-due): students with fee
 * still due, filtered by due-date range, fee type and installment.
 */

interface StandardDueRow {
    student_id: number;
    name: string;
    admission_no?: string;
    class?: string;
    section?: string;
    branch?: string;
    father_name?: string;
    father_mobile?: string;
    total_fee?: number;
    due_amount?: number;
    paid_amount?: number;
    gross_fee?: number;
    concession?: number;
    net_payable?: number;
    stored_due_amount?: number;
    calculated_due_amount?: number;
    balance_discrepancy?: number;
    has_balance_discrepancy?: boolean;
    has_any_anomaly?: boolean;
    no_of_due_installments?: number;
    installments?: string;
    installment?: string;
    fee_type?: string;
}

const inr = (v: number) => `₹${(Number.isFinite(v) ? v : 0).toLocaleString('en-IN')}`;

const isoDate = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
};

const normalizeTypeName = (name: string) => {
    if (!name) return '';
    const lower = name.trim().toLowerCase();
    if (lower === 'tution fee' || lower === 'tuition fee') return 'Tuition Fee';
    return name.trim();
};

const FeeDueReports: React.FC = () => {
    const [startDate, setStartDate] = useState<string>(() => {
        const d = new Date();
        d.setFullYear(d.getFullYear() - 1);
        return isoDate(d);
    });
    const [endDate, setEndDate] = useState<string>(() => isoDate(new Date()));

    const [feeTypes, setFeeTypes] = useState<any[]>([]);
    const [installments, setInstallments] = useState<any[]>([]);
    const [filterError, setFilterError] = useState('');

    const [selectedFeeType, setSelectedFeeType] = useState('All');
    const [selectedInstallment, setSelectedInstallment] = useState('All');

    const [data, setData] = useState<StandardDueRow[]>([]);
    const [loaded, setLoaded] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const [currentPage, setCurrentPage] = useState(1);
    const rowsPerPage = 10;

    useEffect(() => {
        const loadInitialData = async () => {
            try {
                const [resTypes, resInst] = await Promise.all([
                    api.get('/fee-types'),
                    api.get('/installment-schedule'),
                ]);
                const allTypes = Array.isArray(resTypes.data) ? resTypes.data : resTypes.data?.fee_types || [];
                setFeeTypes(allTypes);
                setInstallments(Array.isArray(resInst.data) ? resInst.data : resInst.data?.installments || []);
            } catch (err) {
                console.error('Failed to load filter options', err);
                setFilterError('The fee type and installment lists could not be loaded. The report can still be run for all fee types.');
            }
        };
        loadInitialData();
        fetchReport();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const fetchReport = async (feeTypeParam?: string, installmentParam?: string) => {
        const fType = feeTypeParam !== undefined ? feeTypeParam : selectedFeeType;
        const inst = installmentParam !== undefined ? installmentParam : selectedInstallment;

        if (!startDate || !endDate) {
            notify('Select both due dates.', 'warning');
            return;
        }
        const start = new Date(startDate);
        const end = new Date(endDate);
        if (end.getTime() < start.getTime()) {
            notify('"To Due Date" cannot be before "From Due Date".', 'warning');
            return;
        }
        const diffDays = Math.ceil(Math.abs(end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
        if (diffDays > 366) {
            notify('Date range cannot exceed 1 year.', 'warning');
            return;
        }

        try {
            setLoading(true);
            setError('');
            const res = await api.get('/reports/fees/standard-due', {
                params: { start_date: startDate, end_date: endDate, fee_type: fType, installment: inst },
            });
            if (!Array.isArray(res.data)) {
                throw { response: { data: { error: 'Unexpected response from the server.' } } };
            }
            setData(res.data);
            setLoaded(true);
            setCurrentPage(1);
        } catch (err: any) {
            setError(err.response
                ? (err.response.data?.error || 'Error fetching report')
                : 'Could not reach the server. Check your connection and try again.');
            setData([]);
            setLoaded(false);
        } finally {
            setLoading(false);
        }
    };

    const feeTypeName = (ft: any): string => ft.feetype || ft.fee_type || '';
    const uniqueFeeTypeNames = Array.from(new Set(feeTypes.map(feeTypeName).filter(Boolean)));

    const matchingFeeTypeIds = selectedFeeType !== 'All'
        ? feeTypes.filter(ft => normalizeTypeName(feeTypeName(ft)) === normalizeTypeName(selectedFeeType)).map(ft => ft.id)
        : [];

    const availableInstallments = selectedFeeType !== 'All'
        ? installments.filter(i => matchingFeeTypeIds.includes(i.fee_type_id))
        : installments;

    const uniqueInstallmentTitles: string[] = Array.from(new Set(availableInstallments.map(i => i.title).filter(Boolean)));
    const hasInstallments = selectedFeeType === 'All' || uniqueInstallmentTitles.length > 0;

    const totalFee = data.reduce((sum, s) => sum + dueRowFee(s), 0);
    const totalConcession = data.reduce((sum, s) => sum + dueRowConcession(s), 0);
    const totalDue = data.reduce((sum, s) => sum + dueRowDue(s), 0);
    const totalPaid = data.reduce((sum, s) => sum + dueRowPaid(s), 0);
    const mismatchCount = data.filter(dueRowHasMismatch).length;

    const downloadExcel = () => {
        if (!data.length) return;
        const excelData = data.map((s) => ({
            StudentName: s.name,
            AdmissionNo: s.admission_no || '-',
            Class: `${s.class || ''} ${s.section || ''}`.trim(),
            Branch: s.branch || '-',
            FatherName: s.father_name || '-',
            FatherMobile: s.father_mobile || '-',
            FeeType: s.fee_type,
            Installment: s.installment,
            DueInstallments: s.no_of_due_installments ?? '',
            TotalFee: dueRowFee(s),
            Concession: dueRowConcession(s),
            NetPayable: s.net_payable ?? (dueRowFee(s) - dueRowConcession(s)),
            PaidAmount: dueRowPaid(s),
            DueAmount: dueRowDue(s),
            StoredDueAmount: dueRowStoredDue(s),
            BalanceMismatch: dueRowHasMismatch(s) ? 'Yes' : '',
        }));

        const worksheet = XLSX.utils.json_to_sheet(excelData);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Fee Due Report');
        const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
        const blob = new Blob([excelBuffer], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
        saveAs(blob, 'Standard_Fee_Due_Report.xlsx');
    };

    const downloadPDF = () => {
        if (!data.length) return;
        const doc = new jsPDF('l', 'mm', 'a4');
        doc.text('Standard Fee Due Report', 14, 15);

        const tableColumn = [
            'Student', 'Adm No', 'Class', 'Branch', 'Father Name', 'Mobile', 'Fee Type', 'Installment', 'Total Fee', 'Concession', 'Paid', 'Due',
        ];

        const tableRows = data.map((s) => ([
            s.name,
            s.admission_no || '-',
            `${s.class || ''} ${s.section || ''}`.trim(),
            s.branch || '-',
            s.father_name || '-',
            s.father_mobile || '-',
            s.fee_type || '-',
            s.installment || '-',
            dueRowFee(s),
            dueRowConcession(s),
            dueRowPaid(s),
            dueRowDue(s),
        ]));

        autoTable(doc, {
            head: [tableColumn],
            body: tableRows,
            startY: 20,
            styles: { fontSize: 8 },
        });

        doc.save('Standard_Fee_Due_Report.pdf');
    };

    const pageRows = data.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

    return (
        <div className="space-y-4 p-3 sm:p-4">
            <FilterContainer>
                <div>
                    <label className="label" htmlFor="fr-std-due-from">From Due Date</label>
                    <input
                        id="fr-std-due-from"
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="input"
                    />
                </div>
                <div>
                    <label className="label" htmlFor="fr-std-due-to">To Due Date</label>
                    <input
                        id="fr-std-due-to"
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="input"
                    />
                </div>

                <div>
                    <label className="label" htmlFor="fr-std-due-fee-type">Fee Type</label>
                    <select
                        id="fr-std-due-fee-type"
                        value={selectedFeeType}
                        onChange={(e) => {
                            const newFeeType = e.target.value;
                            setSelectedFeeType(newFeeType);
                            setSelectedInstallment('All');
                            fetchReport(newFeeType, 'All');
                        }}
                        className="select"
                    >
                        <option value="All">All Fee Types</option>
                        {uniqueFeeTypeNames.map(name => (
                            <option key={name} value={name}>{name}</option>
                        ))}
                    </select>
                </div>

                <div>
                    <label className="label" htmlFor="fr-std-due-installment">Installment</label>
                    {hasInstallments ? (
                        <select
                            id="fr-std-due-installment"
                            value={selectedInstallment}
                            onChange={(e) => {
                                const newInst = e.target.value;
                                setSelectedInstallment(newInst);
                                fetchReport(selectedFeeType, newInst);
                            }}
                            className="select"
                        >
                            <option value="All">All Installments</option>
                            {selectedFeeType === 'All' && (
                                <option value="One-Time">One-Time / Non-Installment</option>
                            )}
                            {uniqueInstallmentTitles.map(t => (
                                <option key={t} value={t}>{t}</option>
                            ))}
                        </select>
                    ) : (
                        <select
                            id="fr-std-due-installment"
                            value="All"
                            disabled
                            title="This fee type does not have installments"
                            className="select"
                        >
                            <option value="All">Not Applicable (No Installments)</option>
                        </select>
                    )}
                </div>
            </FilterContainer>

            <p className="text-xs text-neutral-500">
                The due-date range applies when "All Installments" is selected; fees without a due date are always included.
                Picking a single installment ignores the date range.
            </p>

            {filterError && <Alert tone="warning">{filterError}</Alert>}

            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <button onClick={() => fetchReport()} disabled={loading} className="btn btn-primary">
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                    Search Report
                </button>
                <div className="hidden flex-grow sm:block"></div>
                <button onClick={downloadExcel} disabled={!data.length} className="btn btn-secondary">
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                    Export Excel
                </button>
                <button onClick={downloadPDF} disabled={!data.length} className="btn btn-secondary">
                    <svg aria-hidden="true" className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" /></svg>
                    Export PDF
                </button>
            </div>

            {loading && <LoadingState label="Loading..." className="!py-6" />}

            {!loading && error && (
                <div className="card">
                    <ErrorState title="Could not load the standard due report" description={error} onRetry={() => fetchReport()} />
                </div>
            )}

            {!loading && !error && loaded && (
                <>
                    {mismatchCount > 0 && (
                        <Alert tone="warning">
                            {mismatchCount} student{mismatchCount === 1 ? '' : 's'} in this list {mismatchCount === 1 ? 'has' : 'have'} a stored due amount that does not match fee − concession − paid.
                            The Due Amount column shows the calculated figure; the stored figure is shown beside it. Use Fee Reconciliation Audit to review these.
                        </Alert>
                    )}

                    <div className="grid grid-cols-1 xs:grid-cols-2 lg:grid-cols-4 gap-3">
                        <StatCard label="Total Students with Dues" value={String(data.length)} />
                        <StatCard label="Total Fee Demand" value={totalFee} subtext={`Concession ${inr(totalConcession)}`} />
                        <StatCard label="Total Paid" value={totalPaid} />
                        <StatCard label="Total Due Amount" value={totalDue} />
                    </div>

                    <div className="card overflow-hidden">
                        {data.length === 0 ? (
                            <EmptyState title="No dues found for the selected criteria." className="!py-8" />
                        ) : (
                            <>
                                <div className="table-wrap rounded-none border-0">
                                    <table className="data-table">
                                        <thead>
                                            <tr>
                                                <th>S.No</th>
                                                <th>Student Name</th>
                                                <th>Adm No.</th>
                                                <th>Class</th>
                                                <th>Fee Type</th>
                                                <th>Installment</th>
                                                <th className="num">Total Fee</th>
                                                <th className="num">Concession</th>
                                                <th className="num">Paid</th>
                                                <th className="num">Due Amount</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {pageRows.map((s, idx) => {
                                                const sNo = ((currentPage - 1) * rowsPerPage) + idx + 1;
                                                return (
                                                    <tr key={s.student_id || idx}>
                                                        <td className="text-neutral-500">{sNo}</td>
                                                        <td className="font-medium text-neutral-900">
                                                            {s.name}
                                                            {s.father_mobile && (
                                                                <div className="text-xs font-normal text-neutral-500">
                                                                    {s.father_name ? `${s.father_name} · ` : ''}
                                                                    <a href={`tel:${s.father_mobile}`} className="text-primary-600 hover:underline">{s.father_mobile}</a>
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td className="text-primary-600">{s.admission_no || '-'}</td>
                                                        <td className="whitespace-nowrap">{s.class} {s.section}</td>
                                                        <td>{s.fee_type || '-'}</td>
                                                        <td className="max-w-[16rem] break-words">
                                                            {s.installment || '-'}
                                                            {typeof s.no_of_due_installments === 'number' && s.no_of_due_installments > 1 && (
                                                                <div className="text-xs text-neutral-500">{s.no_of_due_installments} fee lines due</div>
                                                            )}
                                                        </td>
                                                        <td className="num">{inr(dueRowFee(s))}</td>
                                                        <td className="num text-warning-700">{dueRowConcession(s) > 0 ? inr(dueRowConcession(s)) : '-'}</td>
                                                        <td className="num text-accent-600">{inr(dueRowPaid(s))}</td>
                                                        <td className="num font-bold text-danger-600">
                                                            {inr(dueRowDue(s))}
                                                            {dueRowHasMismatch(s) && (
                                                                <div className="mt-0.5 whitespace-nowrap text-[11px] font-medium text-warning-800" title="Stored due amount differs from fee − concession − paid">
                                                                    Mismatch · stored {inr(dueRowStoredDue(s))}
                                                                </div>
                                                            )}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                        <tfoot>
                                            <tr>
                                                <td colSpan={6} className="num">Total:</td>
                                                <td className="num">{inr(totalFee)}</td>
                                                <td className="num text-warning-700">{inr(totalConcession)}</td>
                                                <td className="num text-accent-600">{inr(totalPaid)}</td>
                                                <td className="num text-danger-600">{inr(totalDue)}</td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>
                                <Pagination
                                    currentPage={currentPage}
                                    totalPages={Math.ceil(data.length / rowsPerPage)}
                                    onPageChange={setCurrentPage}
                                    totalRecords={data.length}
                                    perPage={rowsPerPage}
                                />
                            </>
                        )}
                    </div>
                </>
            )}
        </div>
    );
};

export default FeeDueReports;
