import React, { useState, useEffect, useMemo } from 'react';
import { API_URL } from '../config';
import { FileSpreadsheet, RefreshCw, Calendar, ArrowLeft, Filter, Wallet, ArrowRight, ArrowDownCircle, ArrowUpCircle, Coins } from 'lucide-react';
import { EmptyState, LoadingState, PageHeader } from '../ui';
import * as XLSX from 'xlsx';

interface MonthLedgerRow {
  particulars: string;
  debit: number;
  credit: number;
  cash_in_hand: number;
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
}

const ReconciliationDashboard: React.FC = () => {
  const globalYear = localStorage.getItem('academicYear') || '2026-2027';
  const globalBranch = localStorage.getItem('currentBranch') || 'All';

  const academicYear = globalYear;
  const [activeTab, setActiveTab] = useState<'month-ledger' | 'details-ledger'>('month-ledger');
  const [selectedMonth, setSelectedMonth] = useState<string>('All');

  const [monthData, setMonthData] = useState<MonthLedgerRow[]>([]);
  const [detailData, setDetailData] = useState<DetailLedgerRow[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const getHeaders = () => {
    const token = localStorage.getItem('token') || '';
    return {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      'X-Academic-Year': academicYear,
      'X-Branch': globalBranch,
    };
  };

  const fetchMonthLedger = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/reports/reconciliation/month-wise?academic_year=${academicYear}&branch=${encodeURIComponent(globalBranch)}`, {
        headers: getHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        setMonthData(data || []);
      } else {
        const errData = await res.json().catch(() => ({}));
        setError(errData.error || 'Failed to fetch month wise cash ledger');
        setMonthData([]);
      }
    } catch (err) {
      console.error(err);
      setError('Network error occurred while fetching ledger');
      setMonthData([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchDetailLedger = async () => {
    setLoading(true);
    setError(null);
    try {
      const monthQuery = selectedMonth && selectedMonth !== 'All' ? `&month=${encodeURIComponent(selectedMonth)}` : '';
      const res = await fetch(`${API_URL}/reports/reconciliation/details?academic_year=${academicYear}&branch=${encodeURIComponent(globalBranch)}${monthQuery}`, {
        headers: getHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        setDetailData(data || []);
      } else {
        const errData = await res.json().catch(() => ({}));
        setError(errData.error || 'Failed to fetch detailed cash ledger');
        setDetailData([]);
      }
    } catch (err) {
      console.error(err);
      setError('Network error occurred while fetching ledger details');
      setDetailData([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'month-ledger') {
      fetchMonthLedger();
    } else {
      fetchDetailLedger();
    }
  }, [activeTab, academicYear, selectedMonth, globalBranch]);

  const handleMonthClick = (monthLabel: string) => {
    setSelectedMonth(monthLabel);
    setActiveTab('details-ledger');
  };

  const activeMonthLedgerData = useMemo(() => {
    if (!monthData || monthData.length === 0) return [];

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth(); // 0-indexed (Jan=0, Aug=7, Sep=8)
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    return monthData.filter(row => {
      if (row.is_opening) return true;
      if (row.debit > 0 || row.credit > 0) return true;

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
    let totalDebit = 0;
    let totalCredit = 0;
    let closingBalance = 0;

    if (activeMonthLedgerData && activeMonthLedgerData.length > 0) {
      activeMonthLedgerData.forEach(row => {
        totalDebit += (row.debit || 0);
        totalCredit += (row.credit || 0);
      });
      closingBalance = activeMonthLedgerData[activeMonthLedgerData.length - 1].cash_in_hand || 0;
    }

    return { totalDebit, totalCredit, closingBalance };
  }, [activeMonthLedgerData]);

  const detailTotals = useMemo(() => {
    let totalDebit = 0;
    let totalCredit = 0;
    let closingBalance = 0;

    if (detailData && detailData.length > 0) {
      detailData.forEach(row => {
        totalDebit += (row.debit || 0);
        totalCredit += (row.credit || 0);
      });
      closingBalance = detailData[detailData.length - 1].cash_in_hand || 0;
    }

    return { totalDebit, totalCredit, closingBalance };
  }, [detailData]);

  const handleExportMonthExcel = () => {
    if (activeMonthLedgerData.length === 0) return;
    const wsData = [
      ["Reconciliation Dashboard - Month Wise Cash Ledger"],
      ["Branch:", globalBranch, "FY:", academicYear],
      [],
      ["Particulars", "Debit (Cash Fee Collected)", "Credit (Remittance Deposited)", "Cash in Hand (Balance)"],
      ...activeMonthLedgerData.map(row => [
        row.particulars,
        row.debit > 0 ? row.debit : '-',
        row.credit > 0 ? row.credit : '-',
        row.cash_in_hand
      ]),
      [],
      ["Total:", monthTotals.totalDebit > 0 ? monthTotals.totalDebit : '-', monthTotals.totalCredit > 0 ? monthTotals.totalCredit : '-', monthTotals.closingBalance]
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
      ["S.No", "Date", "Voucher No", "Voucher Type", "Ledger Head / Fee Type", "Narration / Details", "Debit (Dr)", "Credit (Cr)", "Cash in Hand"],
      ...detailData.map((row, idx) => [
        idx + 1,
        row.date_formatted || row.date,
        row.voucher_no,
        row.voucher_type,
        row.ledger_head,
        row.narration,
        row.debit > 0 ? row.debit : '-',
        row.credit > 0 ? row.credit : '-',
        row.cash_in_hand
      ]),
      [],
      ["", "", "", "", "", "Total (Current Period):", detailTotals.totalDebit > 0 ? detailTotals.totalDebit : '-', detailTotals.totalCredit > 0 ? detailTotals.totalCredit : '-', detailTotals.closingBalance]
    ];
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Cash Ledger Details");
    XLSX.writeFile(wb, `Cash_Ledger_Details_${globalBranch}_${selectedMonth}.xlsx`);
  };

  const formatCurrency = (val: number) => {
    if (!val || val === 0) return '-';
    return `₹ ${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const formatBalance = (val: number) => {
    return `₹ ${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const monthOptions = useMemo(() => {
    const startYear = parseInt(academicYear.split('-')[0], 10) || 2026;
    const allMonths = [
      `Apr-${startYear}`, `May-${startYear}`, `Jun-${startYear}`, `Jul-${startYear}`,
      `Aug-${startYear}`, `Sep-${startYear}`, `Oct-${startYear}`, `Nov-${startYear}`, `Dec-${startYear}`,
      `Jan-${startYear + 1}`, `Feb-${startYear + 1}`, `Mar-${startYear + 1}`
    ];

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    const activeMonths = allMonths.filter(m => {
      const [mStr, yStr] = m.split('-');
      const mYear = parseInt(yStr, 10);
      const mIdx = monthNames.indexOf(mStr);
      if (mYear < currentYear || (mYear === currentYear && mIdx <= currentMonth)) return true;
      const found = monthData.find(r => r.particulars === m);
      return found && (found.debit > 0 || found.credit > 0);
    });

    return ['All', ...activeMonths];
  }, [academicYear, monthData]);

  // Presentation only: the summary tiles mirror the totals row of the visible ledger.
  const summaryTotals = activeTab === 'month-ledger' ? monthTotals : detailTotals;
  const summaryScope = activeTab === 'month-ledger' ? 'Active Months' : 'Current Period';

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      {/* Header */}
      <PageHeader
        title="Reconciliation Dashboard"
        subtitle="Real-time reconciliation of Cash Fee Collections and Bank Remittance Deposits"
        icon={<Wallet className="h-5 w-5" />}
        actions={
          <>
            <span className="badge badge-neutral max-w-full truncate px-2.5 py-1 text-[13px]">
              {globalBranch || 'All Branches'}
            </span>
            <span className="badge badge-primary px-2.5 py-1 text-[13px]">
              FY: {academicYear}
            </span>
          </>
        }
      />

      {/* Summary tiles */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="kpi">
          <span className="kpi-icon bg-accent-50 text-accent-700" aria-hidden="true">
            <ArrowDownCircle className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="kpi-label">Cash Fee Collected (Debit)</p>
            <p className="kpi-value break-words">{formatCurrency(summaryTotals.totalDebit)}</p>
            <p className="text-xs text-neutral-500">{summaryScope}</p>
          </div>
        </div>
        <div className="kpi">
          <span className="kpi-icon bg-danger-50 text-danger-600" aria-hidden="true">
            <ArrowUpCircle className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="kpi-label">Remittance Deposited (Credit)</p>
            <p className="kpi-value break-words">{formatCurrency(summaryTotals.totalCredit)}</p>
            <p className="text-xs text-neutral-500">{summaryScope}</p>
          </div>
        </div>
        <div className="kpi">
          <span className="kpi-icon bg-primary-50 text-primary-700" aria-hidden="true">
            <Wallet className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="kpi-label">Cash in Hand</p>
            <p className={`kpi-value break-words ${summaryTotals.closingBalance < 0 ? '!text-danger-600' : ''}`}>
              {formatBalance(summaryTotals.closingBalance)}
            </p>
            <p className="text-xs text-neutral-500">Closing balance</p>
          </div>
        </div>
      </div>

      {/* Navigation Tabs (Strictly Month Ledger & Cash Ledger in Details only) */}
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
          {error && (
            <div role="alert" className="alert alert-danger m-4 mb-0 font-medium sm:m-5 sm:mb-0">
              {error}
            </div>
          )}

          {/* TAB 1: Month Wise Cash Ledger */}
          {activeTab === 'month-ledger' && (
            <div>
              <div className="card-header">
                <div className="min-w-0">
                  <h2 className="section-title">
                    Month wise cash ledger
                  </h2>
                  <p className="mt-0.5 text-xs text-neutral-500">
                    Click on any month name to inspect daily detailed fee receipts and remittance deposits.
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
                    disabled={loading || activeMonthLedgerData.length === 0}
                    className="btn btn-secondary btn-sm flex-1 sm:flex-none"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-accent-600" aria-hidden="true" />
                    Export Excel
                  </button>
                </div>
              </div>

              <div className="table-wrap rounded-none border-0">
                <table className="data-table min-w-[36rem]">
                  <thead>
                    <tr>
                      <th className="w-1/4">Particulars (Month)</th>
                      <th className="num w-1/4 !whitespace-normal">
                        Debit (Fee Collected in Cash)
                      </th>
                      <th className="num w-1/4 !whitespace-normal">
                        Credit (Remittance Deposited)
                      </th>
                      <th className="num w-1/4 !whitespace-normal">
                        Cash in Hand (Running Balance)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading && (
                      <tr>
                        <td colSpan={4}>
                          <LoadingState label="Calculating month-wise cash positions..." />
                        </td>
                      </tr>
                    )}
                    {!loading && activeMonthLedgerData.length === 0 && (
                      <tr>
                        <td colSpan={4}>
                          <EmptyState
                            title="No cash ledger records"
                            description="No cash ledger records found for this branch and academic year."
                          />
                        </td>
                      </tr>
                    )}
                    {!loading && activeMonthLedgerData.map((row, idx) => (
                      <tr
                        key={idx}
                        className={row.is_opening ? 'bg-warning-50 font-semibold' : ''}
                      >
                        <td>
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
                        <td className="num font-medium text-accent-700">
                          {formatCurrency(row.debit)}
                        </td>
                        <td className="num font-medium text-danger-700">
                          {formatCurrency(row.credit)}
                        </td>
                        <td className={`num whitespace-nowrap font-semibold ${row.cash_in_hand < 0 ? 'text-danger-600' : 'text-primary-800'
                          }`}>
                          {formatBalance(row.cash_in_hand)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {!loading && activeMonthLedgerData.length > 0 && (
                    <tfoot>
                      <tr>
                        <td className="text-right text-xs uppercase tracking-wide">
                          Total (Active Months):
                        </td>
                        <td className="num text-accent-800">
                          {formatCurrency(monthTotals.totalDebit)}
                        </td>
                        <td className="num text-danger-800">
                          {formatCurrency(monthTotals.totalCredit)}
                        </td>
                        <td className={`num whitespace-nowrap ${monthTotals.closingBalance < 0 ? 'text-danger-700' : 'text-primary-900'
                          }`}>
                          {formatBalance(monthTotals.closingBalance)}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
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
                    Day-wise line items of Student Cash Fee Collections & Bank Remittance Deposits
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
                      disabled={loading || detailData.length === 0}
                      className="btn btn-secondary btn-sm flex-1 sm:flex-none"
                    >
                      <FileSpreadsheet className="h-4 w-4 text-accent-600" aria-hidden="true" />
                      Export Excel
                    </button>
                  </div>
                </div>
              </div>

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
                    {loading && (
                      <tr>
                        <td colSpan={9}>
                          <LoadingState label="Loading daily cash ledger transactions..." />
                        </td>
                      </tr>
                    )}
                    {!loading && detailData.length === 0 && (
                      <tr>
                        <td colSpan={9}>
                          <EmptyState
                            title="No transaction details"
                            description="No transaction details found for the selected filter."
                          />
                        </td>
                      </tr>
                    )}
                    {!loading && detailData.map((row, idx) => {
                      const isReceipt = row.voucher_type === 'Fee Receipt';
                      const isRemit = row.voucher_type === 'Remittance Deposit';
                      const isOpening = row.is_opening;

                      return (
                        <tr
                          key={idx}
                          className={isOpening
                            ? 'bg-warning-50 font-semibold'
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
                              <span className={`badge rounded ${isReceipt ? 'badge-primary' : 'badge-neutral'}`}>
                                {row.voucher_no}
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap">
                            <span className={`badge ${isOpening
                              ? 'badge-warning'
                              : isReceipt
                                ? 'badge-success'
                                : 'badge-danger'
                              }`}>
                              {row.voucher_type}
                            </span>
                          </td>
                          <td className="font-medium">
                            {row.ledger_head || '-'}
                          </td>
                          <td className="max-w-xs truncate text-neutral-600" title={row.narration}>
                            {row.narration || '-'}
                          </td>
                          <td className="num whitespace-nowrap font-medium text-accent-700">
                            {row.debit > 0 ? formatCurrency(row.debit) : '-'}
                          </td>
                          <td className="num whitespace-nowrap font-medium text-danger-700">
                            {row.credit > 0 ? formatCurrency(row.credit) : '-'}
                          </td>
                          <td className={`num whitespace-nowrap font-semibold ${row.cash_in_hand < 0 ? 'text-danger-600' : 'text-primary-800'
                            }`}>
                            {formatBalance(row.cash_in_hand)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  {!loading && detailData.length > 0 && (
                    <tfoot>
                      <tr>
                        <td colSpan={6} className="text-right uppercase tracking-wide">
                          Total (Current Period):
                        </td>
                        <td className="num whitespace-nowrap text-accent-800">
                          {formatCurrency(detailTotals.totalDebit)}
                        </td>
                        <td className="num whitespace-nowrap text-danger-800">
                          {formatCurrency(detailTotals.totalCredit)}
                        </td>
                        <td className={`num whitespace-nowrap ${detailTotals.closingBalance < 0 ? 'text-danger-700' : 'text-primary-900'
                          }`}>
                          {formatBalance(detailTotals.closingBalance)}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ReconciliationDashboard;
