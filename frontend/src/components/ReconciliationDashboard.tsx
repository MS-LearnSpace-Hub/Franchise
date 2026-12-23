import React, { useState, useEffect, useMemo, useRef } from 'react';
import api from '../api';
import { FileSpreadsheet, RefreshCw, Calendar, ArrowLeft, Filter, Wallet, ArrowRight, ArrowDownCircle, ArrowUpCircle, Coins, Ban, AlertTriangle } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../ui';
import * as XLSX from 'xlsx';

interface MonthLedgerRow {
  particulars: string;
  debit: number;
  credit: number;
  remitted_credit?: number;
  cancelled_credit?: number;
  cash_collected?: number;
  cancelled_amount?: number;
  cancelled_count?: number;
  net_collection?: number;
  remitted_amount?: number;
  cash_in_hand: number;
  balance?: number;
  is_opening: boolean;
}

interface DetailLedgerRow {
  date: string;
  date_formatted: string;
  voucher_no: string;
  voucher_type: string;
  ledger_type: string;
  ledger_head: string;
  narration: string;
  debit: number;
  credit: number;
  cash_in_hand: number;
  is_opening: boolean;
  is_cancelled_entry?: boolean;
  is_undated_legacy?: boolean;
  payment_id?: number;
  receipt_no?: string | null;
  student_name?: string;
  admission_no?: string;
  branch?: string | null;
  original_payment_date?: string;
  is_cancelled_receipt?: boolean;
  cancelled_by?: number | null;
  cancelled_by_name?: string | null;
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  cancelled_amount?: number;
  is_legacy_cancellation?: boolean;
  remittance_id?: number;
  remittance_status?: string;
  linked_cancelled_receipts?: string[];
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const collectedOf = (r: MonthLedgerRow) => num(r.cash_collected ?? r.debit);
const cancelledOf = (r: MonthLedgerRow) => num(r.cancelled_amount ?? r.cancelled_credit);
const remittedOf = (r: MonthLedgerRow) => num(r.remitted_amount ?? r.remitted_credit);
const netOf = (r: MonthLedgerRow) => num(r.net_collection ?? collectedOf(r) - cancelledOf(r));
const balanceOf = (r: MonthLedgerRow) => num(r.balance ?? r.cash_in_hand);

const errorText = (err: any, fallback: string): string => {
  if (err?.response) {
    return err.response.data?.error || err.response.data?.message || fallback;
  }
  return 'Could not reach the server. Check your connection and try again.';
};

const isCancelError = (err: any) => err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED';

const ReconciliationDashboard: React.FC = () => {
  const globalYear = localStorage.getItem('academicYear') || '';
  const globalBranch = localStorage.getItem('currentBranch') || 'All';

  const academicYear = globalYear;
  const [activeTab, setActiveTab] = useState<'month-ledger' | 'details-ledger'>('month-ledger');
  const [selectedMonth, setSelectedMonth] = useState<string>('All');
  const [detailView, setDetailView] = useState<'all' | 'cancelled'>('all');

  const [monthData, setMonthData] = useState<MonthLedgerRow[]>([]);
  const [detailData, setDetailData] = useState<DetailLedgerRow[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  const scopeParams = () => {
    const params: Record<string, string> = { branch: globalBranch };
    if (academicYear) params.academic_year = academicYear;
    return params;
  };

  const fetchMonthLedger = async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/reports/reconciliation/month-wise', { params: scopeParams() });
      if (seq !== requestSeq.current) return;
      if (!Array.isArray(res.data)) throw { response: { data: { error: 'Unexpected response from the server.' } } };
      setMonthData(res.data);
    } catch (err: any) {
      if (seq !== requestSeq.current || isCancelError(err)) return;
      console.error(err);
      setError(errorText(err, 'Failed to fetch month wise cash ledger'));
      setMonthData([]);
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  };

  const fetchDetailLedger = async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const params = scopeParams();
      if (selectedMonth && selectedMonth !== 'All') params.month = selectedMonth;
      const res = await api.get('/reports/reconciliation/details', { params });
      if (seq !== requestSeq.current) return;
      if (!Array.isArray(res.data)) throw { response: { data: { error: 'Unexpected response from the server.' } } };
      setDetailData(res.data);
    } catch (err: any) {
      if (seq !== requestSeq.current || isCancelError(err)) return;
      console.error(err);
      setError(errorText(err, 'Failed to fetch detailed cash ledger'));
      setDetailData([]);
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'month-ledger') {
      fetchMonthLedger();
    } else {
      fetchDetailLedger();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, academicYear, selectedMonth, globalBranch]);

  const handleMonthClick = (monthLabel: string, view: 'all' | 'cancelled' = 'all') => {
    setSelectedMonth(monthLabel);
    setDetailView(view);
    setActiveTab('details-ledger');
  };

  const activeMonthLedgerData = useMemo(() => {
    if (!monthData || monthData.length === 0) return [];

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    return monthData.filter(row => {
      if (row.is_opening) return true;
      if (collectedOf(row) > 0 || cancelledOf(row) > 0 || remittedOf(row) > 0) return true;

      const [mStr, yStr] = row.particulars.split('-');
      const rowYear = parseInt(yStr, 10);
      const rowMonth = monthNames.indexOf(mStr);

      if (rowYear < currentYear || (rowYear === currentYear && rowMonth <= currentMonth)) {
        return true;
      }
      return false;
    });
  }, [monthData]);

  const monthTotals = useMemo(() => {
    let collected = 0;
    let cancelled = 0;
    let cancelledCount = 0;
    let remitted = 0;
    let closingBalance = 0;

    if (activeMonthLedgerData.length > 0) {
      activeMonthLedgerData.forEach(row => {
        if (row.is_opening) return;
        collected += collectedOf(row);
        cancelled += cancelledOf(row);
        cancelledCount += num(row.cancelled_count);
        remitted += remittedOf(row);
      });
      closingBalance = balanceOf(activeMonthLedgerData[activeMonthLedgerData.length - 1]);
    }

    return { collected, cancelled, cancelledCount, remitted, net: collected - cancelled, closingBalance };
  }, [activeMonthLedgerData]);

  const cancelledRows = useMemo(
    () => detailData.filter(r => !r.is_opening && (r.voucher_type === 'Receipt Cancelled' || r.is_cancelled_entry)),
    [detailData]
  );

  const detailTotals = useMemo(() => {
    let collected = 0;
    let cancelled = 0;
    let cancelledCount = 0;
    let remitted = 0;
    let closingBalance = 0;

    if (detailData.length > 0) {
      detailData.forEach(row => {
        if (row.is_opening) return;
        collected += num(row.debit);
        if (row.voucher_type === 'Receipt Cancelled' || row.is_cancelled_entry) {
          cancelled += num(row.credit);
          cancelledCount += 1;
        } else {
          remitted += num(row.credit);
        }
      });
      closingBalance = num(detailData[detailData.length - 1].cash_in_hand);
    }

    return { collected, cancelled, cancelledCount, remitted, net: collected - cancelled, closingBalance };
  }, [detailData]);

  const handleExportMonthExcel = () => {
    if (activeMonthLedgerData.length === 0) return;
    const wsData = [
      ["Reconciliation Dashboard - Month Wise Cash Ledger"],
      ["Branch:", globalBranch, "FY:", academicYear],
      [],
      ["Particulars", "Cash Collected", "Cancelled Amount", "Cancelled Receipts (Count)", "Net Collection", "Remitted", "Cash in Hand (Balance)"],
      ...activeMonthLedgerData.map(row => row.is_opening
        ? [row.particulars, '-', '-', '-', '-', '-', balanceOf(row)]
        : [
          row.particulars,
          collectedOf(row),
          cancelledOf(row),
          num(row.cancelled_count),
          netOf(row),
          remittedOf(row),
          balanceOf(row)
        ]),
      [],
      ["Total:", monthTotals.collected, monthTotals.cancelled, monthTotals.cancelledCount, monthTotals.net, monthTotals.remitted, monthTotals.closingBalance]
    ];
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Month Wise Ledger");
    XLSX.writeFile(wb, `Month_Wise_Reconciliation_${globalBranch}_${academicYear}.xlsx`);
  };

  const handleExportDetailExcel = () => {
    if (detailData.length === 0) return;
    const wsData = [
      ["Reconciliation Dashboard - Cash Ledger in Details"],
      ["Branch:", globalBranch, "FY:", academicYear, "Month:", selectedMonth],
      [],
      ["S.No", "Date", "Voucher No", "Voucher Type", "Ledger Head / Fee Type", "Narration / Details", "Debit (Dr)", "Credit (Cr)", "Cash in Hand",
        "Receipt Cancelled?", "Cancelled By", "Cancelled At", "Cancel Reason", "Legacy Cancellation", "Linked Cancelled Receipts"],
      ...detailData.map((row, idx) => [
        idx + 1,
        row.date_formatted || row.date,
        row.voucher_no,
        row.voucher_type,
        row.ledger_head,
        row.narration,
        num(row.debit) > 0 ? row.debit : '-',
        num(row.credit) > 0 ? row.credit : '-',
        row.cash_in_hand,
        row.is_cancelled_receipt ? 'Yes' : '',
        row.is_cancelled_receipt ? (row.cancelled_by_name || 'Not recorded') : '',
        row.cancelled_at || '',
        row.is_cancelled_receipt ? (row.cancel_reason || '') : '',
        row.is_legacy_cancellation ? 'Yes' : '',
        (row.linked_cancelled_receipts || []).join(', ')
      ]),
      [],
      ["", "", "", "", "", "Total (Current Period):", detailTotals.collected, detailTotals.cancelled + detailTotals.remitted, detailTotals.closingBalance]
    ];
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Cash Ledger Details");
    XLSX.writeFile(wb, `Cash_Ledger_Details_${globalBranch}_${selectedMonth}.xlsx`);
  };

  const formatBalance = (val: number) => {
    const n = num(val);
    const text = Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return n < 0 ? `- ₹ ${text}` : `₹ ${text}`;
  };

  const formatCurrency = (val: number) => {
    if (!val || val === 0) return '-';
    return formatBalance(val);
  };

  const monthOptions = useMemo(() => {
    const now = new Date();
    const fallbackStart = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    const startYear = parseInt(academicYear.split('-')[0], 10) || fallbackStart;
    const allMonths = [
      `Apr-${startYear}`, `May-${startYear}`, `Jun-${startYear}`, `Jul-${startYear}`,
      `Aug-${startYear}`, `Sep-${startYear}`, `Oct-${startYear}`, `Nov-${startYear}`, `Dec-${startYear}`,
      `Jan-${startYear + 1}`, `Feb-${startYear + 1}`, `Mar-${startYear + 1}`
    ];

    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    const activeMonths = allMonths.filter(m => {
      const [mStr, yStr] = m.split('-');
      const mYear = parseInt(yStr, 10);
      const mIdx = monthNames.indexOf(mStr);
      if (mYear < currentYear || (mYear === currentYear && mIdx <= currentMonth)) return true;
      if (m === selectedMonth) return true;
      const found = monthData.find(r => r.particulars === m);
      return Boolean(found && (num(found.debit) > 0 || num(found.credit) > 0));
    });

    return ['All', ...activeMonths];
  }, [academicYear, monthData, selectedMonth]);

  // The summary tiles mirror the totals of the visible ledger.
  const summaryTotals = activeTab === 'month-ledger' ? monthTotals : detailTotals;
  const summaryScope = activeTab === 'month-ledger' ? 'Active Months' : 'Current Period';
  const balanceTone = (v: number, positive = 'text-primary-800') => (num(v) < 0 ? 'text-danger-600' : positive);

  const cancelInfo = (row: DetailLedgerRow) => (
    <div className="mt-1 space-y-0.5 text-[11px] leading-snug text-warning-900">
      <div>
        <span className="font-semibold">Cancelled by:</span> {row.cancelled_by_name || 'Not recorded'}
        {' · '}
        <span className="font-semibold">On:</span> {row.cancelled_at || 'Not recorded'}
      </div>
      <div className="break-words"><span className="font-semibold">Reason:</span> {row.cancel_reason || 'No reason provided'}</div>
      {row.is_legacy_cancellation && (
        <span
          className="badge badge-neutral"
          title="Cancelled before the reversal ledger existed: the date and user come from the receipt's last update."
        >
          Legacy cancellation
        </span>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      {/* Header */}
      <PageHeader
        title="Reconciliation Dashboard"
        subtitle="Reconciliation of cash fee collections, cancelled receipts and remittance deposits"
        icon={<Wallet className="h-5 w-5" />}
        actions={
          <>
            <span className="badge badge-neutral max-w-full truncate px-2.5 py-1 text-[13px]">
              {globalBranch === 'All' ? 'All Branches' : globalBranch}
            </span>
            {academicYear && (
              <span className="badge badge-primary px-2.5 py-1 text-[13px]">
                FY: {academicYear}
              </span>
            )}
          </>
        }
      />

      {/* Summary tiles */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="kpi">
          <span className="kpi-icon bg-accent-50 text-accent-700" aria-hidden="true">
            <ArrowDownCircle className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="kpi-label">Cash Fee Collected</p>
            <p className="kpi-value break-words">{error ? '—' : formatCurrency(summaryTotals.collected)}</p>
            <p className="text-xs text-neutral-500">{summaryScope}</p>
          </div>
        </div>
        <div className="kpi">
          <span className="kpi-icon bg-warning-50 text-warning-700" aria-hidden="true">
            <Ban className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="kpi-label">Cancelled Receipts</p>
            <p className={`kpi-value break-words ${!error && summaryTotals.cancelled > 0 ? '!text-warning-700' : ''}`}>
              {error ? '—' : formatCurrency(summaryTotals.cancelled)}
            </p>
            <p className="text-xs text-neutral-500">
              {error ? summaryScope : `${summaryTotals.cancelledCount} cancelled · Net ${formatBalance(summaryTotals.net)}`}
            </p>
          </div>
        </div>
        <div className="kpi">
          <span className="kpi-icon bg-danger-50 text-danger-600" aria-hidden="true">
            <ArrowUpCircle className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="kpi-label">Remittance Deposited</p>
            <p className="kpi-value break-words">{error ? '—' : formatCurrency(summaryTotals.remitted)}</p>
            <p className="text-xs text-neutral-500">{summaryScope} · Pending + Approved</p>
          </div>
        </div>
        <div className="kpi">
          <span className="kpi-icon bg-primary-50 text-primary-700" aria-hidden="true">
            <Wallet className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="kpi-label">Cash in Hand</p>
            <p className={`kpi-value break-words ${!error && summaryTotals.closingBalance < 0 ? '!text-danger-600' : ''}`}>
              {error ? '—' : formatBalance(summaryTotals.closingBalance)}
            </p>
            <p className="text-xs text-neutral-500">
              {!error && summaryTotals.closingBalance < 0 ? 'Negative closing balance' : 'Closing balance'}
            </p>
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="tabs" role="tablist" aria-label="Ledger views">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'month-ledger'}
          onClick={() => setActiveTab('month-ledger')}
          className="tab"
        >
          <Calendar className="h-4 w-4" aria-hidden="true" />
          <span>Month wise cash ledger</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'details-ledger'}
          onClick={() => setActiveTab('details-ledger')}
          className="tab"
        >
          <Wallet className="h-4 w-4" aria-hidden="true" />
          <span>Cash ledger in details</span>
        </button>
      </div>

      {/* Tab Content Card */}
      <div className="card overflow-hidden">
        <div>
          {/* TAB 1: Month Wise Cash Ledger */}
          {activeTab === 'month-ledger' && (
            <div>
              <div className="card-header">
                <div className="min-w-0">
                  <h2 className="section-title">
                    Month wise cash ledger
                  </h2>
                  <p className="mt-0.5 text-xs text-neutral-500">
                    Cash in hand = opening balance + collected − cancelled − remitted. Click a month to inspect its receipts, cancellations and deposits.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={fetchMonthLedger}
                    disabled={loading}
                    className="btn btn-secondary btn-sm flex-1 sm:flex-none"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                    Refresh
                  </button>
                  <button
                    onClick={handleExportMonthExcel}
                    disabled={loading || Boolean(error) || activeMonthLedgerData.length === 0}
                    className="btn btn-secondary btn-sm flex-1 sm:flex-none"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-accent-600" aria-hidden="true" />
                    Export Excel
                  </button>
                </div>
              </div>

              {loading ? (
                <LoadingState label="Calculating month-wise cash positions..." />
              ) : error ? (
                <ErrorState title="Could not load the month-wise cash ledger" description={error} onRetry={fetchMonthLedger} />
              ) : activeMonthLedgerData.length === 0 ? (
                <EmptyState
                  title="No cash ledger records"
                  description="No cash ledger records found for this branch and academic year."
                />
              ) : (
                <div className="table-wrap rounded-none border-0 p-3 sm:p-0">
                  <table className="data-table table-stack">
                    <thead>
                      <tr>
                        <th>Particulars (Month)</th>
                        <th className="num !whitespace-normal">Cash Collected</th>
                        <th className="num !whitespace-normal">Cancelled Receipts</th>
                        <th className="num !whitespace-normal">Net Collection</th>
                        <th className="num !whitespace-normal">Remitted</th>
                        <th className="num !whitespace-normal">Balance (Cash in Hand)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeMonthLedgerData.map((row, idx) => {
                        const cancelled = cancelledOf(row);
                        const count = num(row.cancelled_count);
                        return (
                          <tr
                            key={idx}
                            className={row.is_opening ? 'bg-warning-50 font-semibold' : ''}
                          >
                            <td data-label="Month" data-primary>
                              {row.is_opening ? (
                                <span className="flex items-center gap-1.5 font-semibold text-neutral-900">
                                  <Coins className="h-4 w-4 text-warning-600" aria-hidden="true" /> {row.particulars}
                                </span>
                              ) : (
                                <button
                                  onClick={() => handleMonthClick(row.particulars)}
                                  className="group flex items-center gap-1 font-semibold text-primary-700 hover:text-primary-800"
                                >
                                  <span className="group-hover:underline">{row.particulars}</span>
                                  <ArrowRight className="h-3.5 w-3.5 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100" aria-hidden="true" />
                                </button>
                              )}
                            </td>
                            <td data-label="Cash Collected" className="num font-medium text-accent-700">
                              {row.is_opening ? '-' : formatCurrency(collectedOf(row))}
                            </td>
                            <td data-label="Cancelled Receipts" className="num font-medium">
                              {row.is_opening || (cancelled === 0 && count === 0) ? (
                                <span className="text-neutral-400">-</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleMonthClick(row.particulars, 'cancelled')}
                                  className="inline-flex flex-col items-end text-warning-800 hover:underline"
                                  title="View the cancelled receipts of this month"
                                >
                                  <span className="font-semibold">{formatCurrency(cancelled)}</span>
                                  <span className="text-[11px] font-medium">{count} receipt{count === 1 ? '' : 's'} cancelled</span>
                                </button>
                              )}
                            </td>
                            <td data-label="Net Collection" className={`num font-medium ${row.is_opening ? '' : balanceTone(netOf(row), 'text-neutral-800')}`}>
                              {row.is_opening ? '-' : formatBalance(netOf(row))}
                            </td>
                            <td data-label="Remitted" className="num font-medium text-danger-700">
                              {row.is_opening ? '-' : formatCurrency(remittedOf(row))}
                            </td>
                            <td data-label="Balance (Cash in Hand)" className={`num whitespace-nowrap font-semibold ${balanceTone(balanceOf(row))}`}>
                              {formatBalance(balanceOf(row))}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td data-label="" data-primary className="text-xs uppercase tracking-wide sm:text-right">
                          Total (Active Months):
                        </td>
                        <td data-label="Cash Collected" className="num text-accent-800">
                          {formatCurrency(monthTotals.collected)}
                        </td>
                        <td data-label="Cancelled Receipts" className="num text-warning-800">
                          {monthTotals.cancelled === 0 && monthTotals.cancelledCount === 0
                            ? '-'
                            : `${formatCurrency(monthTotals.cancelled)} (${monthTotals.cancelledCount})`}
                        </td>
                        <td data-label="Net Collection" className={`num ${balanceTone(monthTotals.net, 'text-neutral-900')}`}>
                          {formatBalance(monthTotals.net)}
                        </td>
                        <td data-label="Remitted" className="num text-danger-800">
                          {formatCurrency(monthTotals.remitted)}
                        </td>
                        <td data-label="Balance (Cash in Hand)" className={`num whitespace-nowrap ${balanceTone(monthTotals.closingBalance, 'text-primary-900')}`}>
                          {formatBalance(monthTotals.closingBalance)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Cash Ledger in Details */}
          {activeTab === 'details-ledger' && (
            <div>
              <div className="flex flex-col gap-3 border-b border-neutral-200 px-4 py-3 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {selectedMonth !== 'All' && (
                      <button
                        onClick={() => setActiveTab('month-ledger')}
                        className="btn-icon -ml-1.5 h-8 w-8"
                        title="Back to Month Wise Ledger"
                        aria-label="Back to Month Wise Ledger"
                      >
                        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                    <h2 className="section-title">
                      Cash ledger in details
                    </h2>
                  </div>
                  <p className="mt-0.5 text-xs text-neutral-500">
                    Day-wise cash fee receipts, receipt cancellations and remittance deposits
                  </p>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                  <div className="flex items-center gap-2">
                    <Filter className="h-3.5 w-3.5 shrink-0 text-neutral-500" aria-hidden="true" />
                    <label htmlFor="rd-month-filter" className="shrink-0 text-[13px] font-medium text-neutral-700">Filter Month:</label>
                    <select
                      id="rd-month-filter"
                      value={selectedMonth}
                      onChange={(e) => setSelectedMonth(e.target.value)}
                      className="select input-sm min-w-0 flex-1 sm:w-auto sm:flex-none"
                    >
                      {monthOptions.map((m, i) => (
                        <option key={i} value={m}>{m === 'All' ? 'All Months (Full Year)' : m}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={fetchDetailLedger}
                      disabled={loading}
                      className="btn btn-secondary btn-sm flex-1 sm:flex-none"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                      Refresh
                    </button>
                    <button
                      onClick={handleExportDetailExcel}
                      disabled={loading || Boolean(error) || detailData.length === 0}
                      className="btn btn-secondary btn-sm flex-1 sm:flex-none"
                    >
                      <FileSpreadsheet className="h-4 w-4 text-accent-600" aria-hidden="true" />
                      Export Excel
                    </button>
                  </div>
                </div>
              </div>

              <div className="border-b border-neutral-200 px-4 py-3 sm:px-5">
                <div className="segmented" role="group" aria-label="Ledger rows to show">
                  <button
                    type="button"
                    aria-pressed={detailView === 'all'}
                    onClick={() => setDetailView('all')}
                    className={`segmented-item ${detailView === 'all' ? 'segmented-item-active' : ''}`}
                  >
                    All entries
                  </button>
                  <button
                    type="button"
                    aria-pressed={detailView === 'cancelled'}
                    onClick={() => setDetailView('cancelled')}
                    className={`segmented-item ${detailView === 'cancelled' ? 'segmented-item-active' : ''}`}
                  >
                    Cancelled receipts{!loading && !error ? ` (${cancelledRows.length})` : ''}
                  </button>
                </div>
              </div>

              {loading ? (
                <LoadingState label="Loading daily cash ledger transactions..." />
              ) : error ? (
                <ErrorState title="Could not load the cash ledger details" description={error} onRetry={fetchDetailLedger} />
              ) : detailView === 'cancelled' ? (
                cancelledRows.length === 0 ? (
                  <EmptyState
                    title="No cancelled receipts"
                    description="No cash receipt was cancelled in the selected period."
                  />
                ) : (
                  <div className="table-wrap rounded-none border-0 p-3 sm:p-0">
                    <table className="data-table table-stack">
                      <thead>
                        <tr>
                          <th>Receipt No</th>
                          <th>Student</th>
                          <th>Paid On</th>
                          <th>Cancelled On</th>
                          <th>Cancelled By</th>
                          <th>Reason</th>
                          <th className="num">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {cancelledRows.map((row, idx) => (
                          <tr key={`${row.payment_id ?? row.voucher_no}-${idx}`}>
                            <td data-label="Receipt No" data-primary className="font-mono font-semibold">
                              {row.receipt_no || row.voucher_no}
                              {row.is_legacy_cancellation && (
                                <span
                                  className="badge badge-neutral ml-2 font-sans"
                                  title="Cancelled before the reversal ledger existed: the date and user come from the receipt's last update."
                                >
                                  Legacy
                                </span>
                              )}
                            </td>
                            <td data-label="Student">
                              <div className="font-medium">{row.student_name || '-'}</div>
                              {(row.admission_no || row.branch) && (
                                <div className="text-xs text-neutral-500">
                                  {[row.admission_no, row.branch].filter(Boolean).join(' · ')}
                                </div>
                              )}
                              <div className="text-xs text-neutral-500">{row.ledger_head}</div>
                            </td>
                            <td data-label="Paid On" className="whitespace-nowrap">{row.original_payment_date || 'Undated'}</td>
                            <td data-label="Cancelled On" className="whitespace-nowrap">{row.cancelled_at || row.date_formatted || row.date}</td>
                            <td data-label="Cancelled By">{row.cancelled_by_name || 'Not recorded'}</td>
                            <td data-label="Reason" className="break-words sm:max-w-xs">{row.cancel_reason || 'No reason provided'}</td>
                            <td data-label="Amount" className="num whitespace-nowrap font-semibold text-warning-800">
                              {formatCurrency(num(row.cancelled_amount ?? row.credit))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colSpan={6} className="text-right uppercase tracking-wide">
                            Total cancelled ({cancelledRows.length}):
                          </td>
                          <td data-label="Amount" className="num whitespace-nowrap text-warning-800">
                            {formatCurrency(detailTotals.cancelled)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )
              ) : detailData.length === 0 ? (
                <EmptyState
                  title="No transaction details"
                  description="No transaction details found for the selected filter."
                />
              ) : (
                <div className="table-wrap rounded-none border-0">
                  <table className="data-table table-compact text-xs">
                    <thead>
                      <tr>
                        <th className="w-12 text-center">S.No</th>
                        <th>Date</th>
                        <th>Voucher No</th>
                        <th>Voucher Type</th>
                        <th>Fee Type / Head</th>
                        <th>Narration / Student Details</th>
                        <th className="num">
                          Debit (Dr)
                        </th>
                        <th className="num">
                          Credit (Cr)
                        </th>
                        <th className="num">
                          Cash in Hand
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailData.map((row, idx) => {
                        const isReceipt = row.voucher_type === 'Fee Receipt';
                        const isRemit = row.voucher_type === 'Remittance Deposit';
                        const isCancelled = row.voucher_type === 'Receipt Cancelled' || Boolean(row.is_cancelled_entry);
                        const isOpening = row.is_opening;
                        const linked = row.linked_cancelled_receipts || [];

                        return (
                          <tr
                            key={idx}
                            className={isOpening
                              ? 'bg-warning-50 font-semibold'
                              : isCancelled
                                ? 'bg-warning-50/60'
                                : isRemit
                                  ? 'bg-danger-50/30'
                                  : ''}
                          >
                            <td className="text-center text-neutral-400">
                              {isOpening ? '-' : idx + 1}
                            </td>
                            <td className="whitespace-nowrap font-medium">
                              {row.date_formatted || row.date}
                            </td>
                            <td className="whitespace-nowrap font-mono">
                              {isOpening ? '-' : (
                                <span className={`badge rounded ${isCancelled ? 'badge-warning' : isReceipt ? 'badge-primary' : 'badge-neutral'}`}>
                                  {row.voucher_no}
                                </span>
                              )}
                            </td>
                            <td className="whitespace-nowrap">
                              <span className={`badge ${isOpening || isCancelled
                                ? 'badge-warning'
                                : isReceipt
                                  ? 'badge-success'
                                  : 'badge-danger'
                                }`}>
                                {isCancelled && <Ban className="h-3 w-3" aria-hidden="true" />}
                                {row.voucher_type}
                              </span>
                              {isReceipt && row.is_cancelled_receipt && (
                                <div className="mt-1">
                                  <span className="badge badge-warning">
                                    <Ban className="h-3 w-3" aria-hidden="true" /> Cancelled later
                                  </span>
                                </div>
                              )}
                              {isRemit && row.remittance_status && (
                                <div className="mt-1 text-[11px] text-neutral-500">{row.remittance_status}</div>
                              )}
                            </td>
                            <td className="font-medium">
                              {row.ledger_head || '-'}
                            </td>
                            <td className="min-w-[16rem] max-w-md whitespace-normal break-words text-neutral-600">
                              {row.narration || '-'}
                              {!isOpening && row.is_cancelled_receipt && cancelInfo(row)}
                              {isRemit && linked.length > 0 && (
                                <div className="mt-1 flex items-start gap-1 text-[11px] font-medium leading-snug text-warning-900">
                                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                                  <span className="break-words">
                                    Contains {linked.length} receipt{linked.length === 1 ? '' : 's'} cancelled after deposit: {linked.join(', ')}
                                  </span>
                                </div>
                              )}
                            </td>
                            <td className="num whitespace-nowrap font-medium text-accent-700">
                              {num(row.debit) > 0 ? formatCurrency(row.debit) : '-'}
                            </td>
                            <td className={`num whitespace-nowrap font-medium ${isCancelled ? 'text-warning-800' : 'text-danger-700'}`}>
                              {num(row.credit) > 0 ? formatCurrency(row.credit) : '-'}
                            </td>
                            <td className={`num whitespace-nowrap font-semibold ${balanceTone(row.cash_in_hand)}`}>
                              {formatBalance(row.cash_in_hand)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={6} className="text-right uppercase tracking-wide">
                          Total (Current Period):
                        </td>
                        <td className="num whitespace-nowrap text-accent-800">
                          {formatCurrency(detailTotals.collected)}
                        </td>
                        <td className="num whitespace-nowrap text-danger-800">
                          {formatCurrency(detailTotals.cancelled + detailTotals.remitted)}
                        </td>
                        <td className={`num whitespace-nowrap ${balanceTone(detailTotals.closingBalance, 'text-primary-900')}`}>
                          {formatBalance(detailTotals.closingBalance)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ReconciliationDashboard;
