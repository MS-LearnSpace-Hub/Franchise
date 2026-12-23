import React, { useState, useEffect, useRef } from 'react';
import api, { remittanceApi } from '../api';
import { AlertTriangle, Building2, History, IndianRupee, Landmark, Lock, Paperclip, Plus, Printer, RefreshCw, Save, Upload, X } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState, Modal, PageHeader, notify } from '../ui';

interface DenominationRow {
  denomination: number;
  quantity: string;
  amount: number;
}

const DEFAULT_DENOMINATIONS = [500, 200, 100, 50, 20, 10, 5, 2, 1];

interface UnremittedReceipt {
  payment_id: number;
  receipt_no: string | null;
  student_name: string;
  class_name: string | null;
  payment_mode: string | null;
  payment_date: string;
  amount: number;
}

interface CashPosition {
  cash_in_hand: number;
  opening_balance: number;
  fy_opening_balance: number;
  today_collection: number;
  today_cancelled: number;
  today_remitted: number;
  total_cash_collected: number;
  total_cash_cancelled: number;
  total_remitted: number;
  fy_cash_collected: number;
  fy_cash_cancelled: number;
  fy_net_cash_collected: number;
  fy_remitted: number;
  academic_year: string;
  fy_start: string;
  fy_end: string;
  unremitted_receipts: UnremittedReceipt[];
  branch_name: string;
}

const EMPTY_POSITION: CashPosition = {
  cash_in_hand: 0,
  opening_balance: 0,
  fy_opening_balance: 0,
  today_collection: 0,
  today_cancelled: 0,
  today_remitted: 0,
  total_cash_collected: 0,
  total_cash_cancelled: 0,
  total_remitted: 0,
  fy_cash_collected: 0,
  fy_cash_cancelled: 0,
  fy_net_cash_collected: 0,
  fy_remitted: 0,
  academic_year: '',
  fy_start: '',
  fy_end: '',
  unremitted_receipts: [],
  branch_name: ''
};

const toNum = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Rupee amount; negatives keep their sign. */
const inr = (v: unknown): string => {
  const n = toNum(v);
  const text = Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return n < 0 ? `-₹${text}` : `₹${text}`;
};

const requestError = (err: any, fallback: string): string => {
  if (err?.response) return err.response.data?.error || err.response.data?.message || fallback;
  return 'Could not reach the server. Check your connection and try again.';
};

const RemittanceDeposit: React.FC = () => {
  const [branches, setBranches] = useState<any[]>([]);
  const [selectedBranch, setSelectedBranch] = useState<string>('');
  const selectedBranchRef = useRef<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // Read-only system calculated cash position
  const [cashPosition, setCashPosition] = useState<CashPosition>(EMPTY_POSITION);
  // The figures are only trustworthy after a successful load for the selected branch.
  const [positionLoaded, setPositionLoaded] = useState<boolean>(false);
  const [positionError, setPositionError] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [receiptsModal, setReceiptsModal] = useState<any | null>(null);

  // Form State
  const [businessDate, setBusinessDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [depositAmount, setDepositAmount] = useState<string>('');
  const [remarks, setRemarks] = useState<string>('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const [depositType, setDepositType] = useState<'Corporate Office' | 'Bank'>('Corporate Office');
  const [bankName, setBankName] = useState<string>('');
  const [accountNumber, setAccountNumber] = useState<string>('');
  const [referenceNo, setReferenceNo] = useState<string>('');
  const [printModalData, setPrintModalData] = useState<any | null>(null);

  const [denominations, setDenominations] = useState<DenominationRow[]>(
    DEFAULT_DENOMINATIONS.map(d => ({ denomination: d, quantity: '', amount: 0 }))
  );

  // Recent Submissions
  const [recentRemittances, setRecentRemittances] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'deposit' | 'history'>('deposit');

  useEffect(() => {
    fetchBranches();
  }, []);

  useEffect(() => {
    selectedBranchRef.current = selectedBranch;
    setCashPosition(EMPTY_POSITION);
    setPositionLoaded(false);
    setPositionError(null);
    setRecentRemittances([]);
    setHistoryError(null);
    if (selectedBranch) {
      const controller = new AbortController();
      fetchCashPosition(selectedBranch, controller.signal);
      fetchRecentRemittances(selectedBranch, controller.signal);
      return () => {
        controller.abort();
      };
    }
  }, [selectedBranch]);

  const fetchBranches = async () => {
    try {
      const res = await api.get('/branches');
      const branchList = res.data?.branches || [];
      setBranches(branchList);

      const storedBranch = localStorage.getItem('currentBranch') || '';
      if (storedBranch && storedBranch !== 'All') {
        const found = branchList.find((b: any) => b.branch_name === storedBranch || b.id.toString() === storedBranch);
        if (found) {
          setSelectedBranch(found.id.toString());
          return;
        }
      }
      if (branchList.length > 0) {
        setSelectedBranch(branchList[0].id.toString());
      }
    } catch (e: any) {
      console.error('Error fetching branches:', e);
      setMessage({
        text: e.response?.data?.error || e.message || 'Failed to fetch branches. Please verify your connection and login status.',
        type: 'error'
      });
    }
  };

  const fetchCashPosition = async (branchToFetch = selectedBranch, signal?: AbortSignal) => {
    if (!branchToFetch) return;
    setLoading(true);
    setPositionError(null);
    try {
      const res = await remittanceApi.getCashPosition({ branch_id: branchToFetch }, { signal });
      if (branchToFetch !== selectedBranchRef.current) return;
      const d = res.data;
      if (!d || typeof d !== 'object' || d.cash_in_hand === undefined) {
        throw { response: { data: { error: 'Unexpected cash position response from the server.' } } };
      }
      setCashPosition({
        cash_in_hand: toNum(d.cash_in_hand),
        opening_balance: toNum(d.opening_balance),
        fy_opening_balance: toNum(d.fy_opening_balance),
        today_collection: toNum(d.today_collection),
        today_cancelled: toNum(d.today_cancelled),
        today_remitted: toNum(d.today_remitted),
        total_cash_collected: toNum(d.total_cash_collected),
        total_cash_cancelled: toNum(d.total_cash_cancelled),
        total_remitted: toNum(d.total_remitted),
        fy_cash_collected: toNum(d.fy_cash_collected),
        fy_cash_cancelled: toNum(d.fy_cash_cancelled),
        fy_net_cash_collected: toNum(d.fy_net_cash_collected),
        fy_remitted: toNum(d.fy_remitted),
        academic_year: d.academic_year || '',
        fy_start: d.fy_start || '',
        fy_end: d.fy_end || '',
        unremitted_receipts: Array.isArray(d.unremitted_receipts) ? d.unremitted_receipts : [],
        branch_name: d.branch_name || ''
      });
      setPositionLoaded(true);
    } catch (err: any) {
      if (err.name === 'CanceledError' || err.code === 'ERR_CANCELED' || err.message === 'canceled') return;
      if (branchToFetch !== selectedBranchRef.current) return;
      console.error('Failed to fetch cash position:', err);
      setCashPosition(EMPTY_POSITION);
      setPositionLoaded(false);
      setPositionError(requestError(err, 'Failed to fetch the cash position from the system.'));
    } finally {
      if (branchToFetch === selectedBranchRef.current) {
        setLoading(false);
      }
    }
  };

  const fetchRecentRemittances = async (branchToFetch = selectedBranch, signal?: AbortSignal) => {
    if (!branchToFetch) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await remittanceApi.listRemittances({ branch_id: branchToFetch }, { signal });
      if (branchToFetch !== selectedBranchRef.current) return;
      if (!Array.isArray(res.data)) {
        throw { response: { data: { error: 'Unexpected remittance list response from the server.' } } };
      }
      setRecentRemittances(res.data);
    } catch (e: any) {
      if (e.name === 'CanceledError' || e.code === 'ERR_CANCELED' || e.message === 'canceled') return;
      if (branchToFetch !== selectedBranchRef.current) return;
      console.error('Error fetching recent remittances:', e);
      setRecentRemittances([]);
      setHistoryError(requestError(e, 'Failed to load the remittance history.'));
    } finally {
      if (branchToFetch === selectedBranchRef.current) setHistoryLoading(false);
    }
  };

  const handleDenomChange = (index: number, qtyStr: string) => {
    const val = parseInt(qtyStr, 10);
    const validQty = isNaN(val) || val < 0 ? 0 : val;

    const updated = [...denominations];
    updated[index].quantity = qtyStr;
    updated[index].amount = updated[index].denomination * validQty;
    setDenominations(updated);
  };

  const totalDenomValue = denominations.reduce((sum, row) => sum + row.amount, 0);
  const depositVal = parseFloat(depositAmount) || 0;
  const remainingCash = cashPosition.cash_in_hand - depositVal;
  const isDenomMatch = Math.abs(totalDenomValue - depositVal) < 0.01;
  const exceedsCash = positionLoaded && depositVal > cashPosition.cash_in_hand;
  const canSubmit = positionLoaded && !submitting && !loading && depositVal > 0 && !exceedsCash && isDenomMatch;

  const handleSubmit = async (e: React.FormEvent, shouldPrint: boolean = false) => {
    e.preventDefault();
    setMessage(null);

    if (!positionLoaded) {
      setMessage({ text: 'The cash position has not loaded for this branch. Refresh and try again before depositing.', type: 'error' });
      return;
    }

    if (depositVal <= 0) {
      setMessage({ text: 'Please enter a valid deposit amount greater than zero.', type: 'error' });
      return;
    }

    if (depositVal > cashPosition.cash_in_hand) {
      setMessage({
        text: `Deposit Amount (${inr(depositVal)}) cannot exceed available system Cash in Hand (${inr(cashPosition.cash_in_hand)}).`,
        type: 'error'
      });
      return;
    }

    if (!isDenomMatch) {
      setMessage({
        text: `Denomination breakdown total (${inr(totalDenomValue)}) must exactly match Deposit Amount (${inr(depositVal)}).`,
        type: 'error'
      });
      return;
    }

    if (depositType === 'Bank' && (!bankName.trim() || !accountNumber.trim() || !referenceNo.trim())) {
      setMessage({
        text: 'For Bank Deposit, Bank Name, Account Number, and Slip/Challan Reference No are mandatory.',
        type: 'error'
      });
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('branch_id', selectedBranch);
      formData.append('business_date', businessDate);
      formData.append('deposit_amount', depositVal.toString());
      formData.append('deposit_type', depositType);
      if (depositType === 'Bank') {
        formData.append('bank_name', bankName);
        formData.append('account_number', accountNumber);
        formData.append('reference_no', referenceNo);
      } else {
        formData.append('reference_no', referenceNo);
      }
      formData.append('remarks', remarks);

      const activeDenoms = denominations
        .filter(d => parseInt(d.quantity, 10) > 0)
        .map(d => ({ denomination: d.denomination, quantity: parseInt(d.quantity, 10) }));
      formData.append('denominations', JSON.stringify(activeDenoms));

      if (attachment) {
        formData.append('attachment', attachment);
      }

      const res = await remittanceApi.createRemittance(formData);
      // `status` is the request outcome ("success"); the remittance state is `remittance_status`.
      if (!res.data || res.data.status !== 'success' || !res.data.remittance_no) {
        throw { response: { data: { error: res.data?.error || res.data?.message || 'The server did not confirm the remittance. Check the history before retrying.' } } };
      }
      const remittanceState: string = res.data.remittance_status || res.data.remittance?.status || 'Pending';
      setMessage({
        text: `Remittance ${res.data.remittance_no} submitted. Status: ${remittanceState === 'Pending' ? 'Pending Head Office review' : remittanceState}.`,
        type: 'success'
      });

      const fullRemittance = res.data.remittance || {
        ...res.data,
        status: remittanceState,
        branch_name: branches.find((b: any) => b.id.toString() === selectedBranch)?.branch_name || selectedBranch,
        business_date: businessDate,
        deposit_type: depositType,
        bank_name: bankName,
        account_number: accountNumber,
        reference_no: referenceNo,
        remarks: remarks,
        deposit_amount: depositVal,
        cash_in_hand: cashPosition.cash_in_hand,
        remaining_cash: remainingCash,
        denominations: activeDenoms,
        created_at: new Date().toLocaleString()
      };
      // Reset form
      setDepositAmount('');
      setRemarks('');
      setAttachment(null);
      setBankName('');
      setAccountNumber('');
      setReferenceNo('');
      setDenominations(DEFAULT_DENOMINATIONS.map(d => ({ denomination: d, quantity: '', amount: 0 })));

      // Reload real-time position and history
      fetchCashPosition();
      fetchRecentRemittances();
      setActiveTab('history');

      if (shouldPrint) {
        setPrintModalData(fullRemittance);
      }
    } catch (err: any) {
      console.error('Submission failed:', err);
      const body = err.response?.data;
      if (body?.error_code === 'DEPOSIT_EXCEEDS_CASH_IN_HAND') {
        const serverCash = body.cash_in_hand;
        setMessage({
          text: `Deposit rejected: the amount (${inr(depositVal)}) is more than the cash in hand the server now holds for this branch`
            + `${serverCash !== undefined && serverCash !== null ? ` (${inr(serverCash)})` : ''}. The cash position has been refreshed; correct the amount and submit again.`,
          type: 'error'
        });
        fetchCashPosition();
        fetchRecentRemittances();
      } else {
        setMessage({
          text: requestError(err, 'Failed to submit remittance deposit.'),
          type: 'error'
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const printReceipt = () => {
    setTimeout(() => {
      const content = document.getElementById('printable-remittance-receipt');
      if (!content) return window.print();

      const printWindow = window.open('', '_blank', 'width=900,height=750');
      if (!printWindow) return window.print();

      const head = Array.from(
        document.querySelectorAll('link[rel="stylesheet"], style')
      )
        .map((el) => el.outerHTML)
        .join('');
      printWindow.document.open();
      printWindow.document.write(`<!doctype html><html><head>${head}<style>body{margin:0;padding:24px;font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial;}</style></head><body>${content.innerHTML}</body></html>`);
      printWindow.document.close();
      printWindow.onload = () => {
        printWindow.focus();
        printWindow.print();
        printWindow.onafterprint = () => printWindow.close();
      };
    }, 500);
  };

  const handleDownloadAttachment = async (id: number, remittance_no: string) => {
    try {
      const url = remittanceApi.getAttachmentUrl(id);
      const token = localStorage.getItem('token') || '';
      const response = await fetch(url, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!response.ok) {
        throw new Error('Could not fetch attachment');
      }
      const blob = await response.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = downloadUrl;
      const extension = blob.type.split('/')[1] || 'png';
      a.download = `Deposit_Slip_${remittance_no}.${extension}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(downloadUrl);
    } catch (e) {
      notify('Failed to download deposit slip attachment. File may not exist.', 'error');
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      {/* Top Header */}
      <PageHeader
        title="Cash Remittance Deposit & Day Closing"
        subtitle={<>Audit-Proof Financial Workflow &bull; Direct Remittance to Corporate Office</>}
        icon={<IndianRupee className="h-5 w-5" />}
        actions={
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <label htmlFor="rdp-branch" className="shrink-0 text-[13px] font-medium text-neutral-700">Branch:</label>
            <select
              id="rdp-branch"
              value={selectedBranch}
              onChange={(e) => setSelectedBranch(e.target.value)}
              className="select min-w-0 flex-1 sm:w-56 sm:flex-none"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.branch_name}
                </option>
              ))}
            </select>
            <button
              onClick={() => { fetchCashPosition(); fetchRecentRemittances(); }}
              className="btn btn-secondary shrink-0 px-3"
              title="Refresh System Calculations"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span className="hidden xs:inline">Refresh</span>
              <span className="sr-only xs:hidden">Refresh</span>
            </button>
          </div>
        }
      />

      {message && (
        <div role={message.type === 'success' ? 'status' : 'alert'} className={`alert ${message.type === 'success'
          ? 'alert-success'
          : 'alert-danger'
          }`}>
          <span className="min-w-0 flex-1 font-medium">{message.text}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setMessage(null)} className="-m-1 rounded p-1 opacity-70 hover:opacity-100">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="tabs" role="tablist" aria-label="Remittance views">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'deposit'}
          onClick={() => setActiveTab('deposit')}
          className="tab"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Create New Remittance Deposit
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'history'}
          onClick={() => setActiveTab('history')}
          className="tab"
        >
          <History className="h-4 w-4" aria-hidden="true" />
          Remittance History & Status
          {recentRemittances.filter(r => r.status === 'Pending').length > 0 && (
            <span className="badge badge-warning">
              {recentRemittances.filter(r => r.status === 'Pending').length} Pending
            </span>
          )}
        </button>
      </div>

      {activeTab === 'deposit' ? (
        <div className="space-y-4">
          {/* Cash position (financial year) */}
          {positionError && (
            <div className="card">
              <ErrorState
                title="Could not load the cash position"
                description={`${positionError} A deposit cannot be submitted until the cash position loads.`}
                onRetry={() => fetchCashPosition()}
              />
            </div>
          )}
          {!positionError && !positionLoaded && (
            <div className="card"><LoadingState label="Loading cash position..." /></div>
          )}
          {positionLoaded && (
            <>
              <div className="grid grid-cols-1 gap-3 xs:grid-cols-2 lg:grid-cols-5">
                <div className="card flex flex-col justify-between p-4">
                  <span className="kpi-label">FY Opening Balance</span>
                  <span className={`kpi-value mt-2 break-words ${cashPosition.fy_opening_balance < 0 ? '!text-danger-600' : ''}`}>{inr(cashPosition.fy_opening_balance)}</span>
                  <p className="mt-1 text-xs text-neutral-500">Brought forward{cashPosition.fy_start ? ` on ${cashPosition.fy_start}` : ''}</p>
                </div>

                <div className="card flex flex-col justify-between p-4">
                  <span className="kpi-label">Cash Collected</span>
                  <span className="kpi-value mt-2 break-words">{inr(cashPosition.fy_cash_collected)}</span>
                  <p className="mt-1 text-xs text-neutral-500">This year · Today {inr(cashPosition.today_collection)}</p>
                </div>

                <div className="card flex flex-col justify-between p-4">
                  <span className="kpi-label">Cash Receipts Cancelled</span>
                  <span className={`kpi-value mt-2 break-words ${cashPosition.fy_cash_cancelled > 0 ? '!text-warning-700' : ''}`}>{inr(cashPosition.fy_cash_cancelled)}</span>
                  <p className="mt-1 text-xs text-neutral-500">This year · Today {inr(cashPosition.today_cancelled)}</p>
                </div>

                <div className="card flex flex-col justify-between p-4">
                  <span className="kpi-label">Remitted</span>
                  <span className="kpi-value mt-2 break-words">{inr(cashPosition.fy_remitted)}</span>
                  <p className="mt-1 text-xs text-neutral-500">Pending + Approved · Today {inr(cashPosition.today_remitted)}</p>
                </div>

                <div className={`card flex flex-col justify-between p-4 xs:col-span-2 lg:col-span-1 ${cashPosition.cash_in_hand < 0 ? 'border-danger-300 bg-danger-50' : 'border-warning-300 bg-warning-50'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`kpi-label ${cashPosition.cash_in_hand < 0 ? '!text-danger-800' : '!text-warning-800'}`}>Cash in Hand</span>
                    <span className={`badge text-white ${cashPosition.cash_in_hand < 0 ? 'bg-danger-600' : 'bg-warning-500'}`}>
                      <Lock className="h-3 w-3" aria-hidden="true" /> System
                    </span>
                  </div>
                  <span className={`kpi-value mt-2 break-words ${cashPosition.cash_in_hand < 0 ? '!text-danger-700' : '!text-warning-900'}`}>{inr(cashPosition.cash_in_hand)}</span>
                  <p className={`mt-1 text-xs font-medium ${cashPosition.cash_in_hand < 0 ? 'text-danger-800' : 'text-warning-800'}`}>
                    Opening + Collected − Cancelled − Remitted
                  </p>
                </div>
              </div>
              <p className="text-xs text-neutral-500">
                Financial year {cashPosition.academic_year || '—'}
                {cashPosition.fy_start && cashPosition.fy_end ? ` (${cashPosition.fy_start} to ${cashPosition.fy_end})` : ''}
                {' · '}Balance at start of today: {inr(cashPosition.opening_balance)}
              </p>
              {cashPosition.cash_in_hand < 0 && (
                <div role="alert" className="alert alert-danger">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    Cash in hand is negative ({inr(cashPosition.cash_in_hand)}). This happens when a receipt is cancelled after its cash was already remitted. No deposit can be made until the balance is positive.
                  </span>
                </div>
              )}
            </>
          )}

          {/* Form & Denomination Grid */}
          <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left Column: Deposit Parameters */}
            <div className="card flex flex-col justify-between lg:col-span-6">
              <div>
                <div className="card-header">
                  <h2 className="section-title">Deposit Instructions & Details</h2>
                </div>

                <div className="card-body space-y-4">
                  <div>
                    <label htmlFor="rdp-business-date" className="label label-required">Business Date</label>
                    <input
                      id="rdp-business-date"
                      type="date"
                      value={businessDate}
                      onChange={(e) => setBusinessDate(e.target.value)}
                      className="input"
                      required
                    />
                  </div>

                  <div>
                    <label htmlFor="rdp-deposit-amount" className="label label-required">
                      Deposit Amount (₹)
                    </label>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-semibold text-neutral-400" aria-hidden="true">₹</span>
                      <input
                        id="rdp-deposit-amount"
                        type="number"
                        inputMode="numeric"
                        step="1"
                        placeholder="0"
                        value={depositAmount}
                        onChange={(e) => setDepositAmount(e.target.value)}
                        aria-invalid={exceedsCash ? true : undefined}
                        className={`input h-11 pl-8 text-lg font-semibold ${exceedsCash ? 'bg-danger-50 text-danger-700' : ''
                          }`}
                        required
                      />
                    </div>
                    {exceedsCash && (
                      <p className="field-error">
                        Cannot deposit more than current system Cash in Hand ({inr(cashPosition.cash_in_hand)}).
                      </p>
                    )}
                  </div>

                  {/* Remaining Cash Preview Banner */}
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-3">
                    <span className="eyebrow">Projected Remaining Cash:</span>
                    <span className={`text-lg font-semibold tabular-nums ${remainingCash < 0 ? 'text-danger-600' : 'text-accent-700'}`}>
                      {!positionLoaded || isNaN(remainingCash) ? '—' : inr(remainingCash)}
                    </span>
                  </div>

                  <div role="group" aria-labelledby="rdp-deposit-type-label">
                    <span id="rdp-deposit-type-label" className="label">Deposit Destination Type</span>
                    <div className="grid grid-cols-1 gap-2 xs:grid-cols-2">
                      <button
                        type="button"
                        aria-pressed={depositType === 'Corporate Office'}
                        onClick={() => setDepositType('Corporate Office')}
                        className={`btn ${depositType === 'Corporate Office'
                          ? 'border-primary-600 bg-primary-50 text-primary-800'
                          : 'btn-secondary'
                          }`}
                      >
                        <Building2 className="h-4 w-4" aria-hidden="true" /> Corporate Office
                      </button>
                      <button
                        type="button"
                        aria-pressed={depositType === 'Bank'}
                        onClick={() => setDepositType('Bank')}
                        className={`btn ${depositType === 'Bank'
                          ? 'border-primary-600 bg-primary-50 text-primary-800'
                          : 'btn-secondary'
                          }`}
                      >
                        <Landmark className="h-4 w-4" aria-hidden="true" /> Bank Deposit
                      </button>
                    </div>
                  </div>

                  {depositType === 'Bank' ? (
                    <div className="space-y-4 rounded-lg border border-neutral-200 bg-neutral-50 p-3 sm:p-4">
                      <div className="eyebrow flex items-center gap-1.5">
                        <Landmark className="h-3.5 w-3.5" aria-hidden="true" /> Bank Account Details
                      </div>
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div>
                          <label htmlFor="rdp-bank-name" className="label label-required">Bank Name</label>
                          <input
                            id="rdp-bank-name"
                            type="text"
                            placeholder="e.g. State Bank of India, HDFC"
                            value={bankName}
                            onChange={(e) => setBankName(e.target.value)}
                            className="input"
                            required={depositType === 'Bank'}
                          />
                        </div>
                        <div>
                          <label htmlFor="rdp-account-number" className="label label-required">Account Number / Name</label>
                          <input
                            id="rdp-account-number"
                            type="text"
                            placeholder="e.g. A/C xxx1234"
                            value={accountNumber}
                            onChange={(e) => setAccountNumber(e.target.value)}
                            className="input"
                            required={depositType === 'Bank'}
                          />
                        </div>
                      </div>
                      <div>
                        <label htmlFor="rdp-bank-reference" className="label label-required">Bank Deposit Slip / Challan Reference No</label>
                        <input
                          id="rdp-bank-reference"
                          type="text"
                          placeholder="Enter Bank Challan or Deposit Slip Ref Number..."
                          value={referenceNo}
                          onChange={(e) => setReferenceNo(e.target.value)}
                          className="input"
                          required={depositType === 'Bank'}
                        />
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label htmlFor="rdp-messenger-reference" className="label">Messenger Name / Reference Number</label>
                      <input
                        id="rdp-messenger-reference"
                        type="text"
                        placeholder="Enter staff/messenger name carrying physical cash to Corporate Office..."
                        value={referenceNo}
                        onChange={(e) => setReferenceNo(e.target.value)}
                        className="input"
                      />
                    </div>
                  )}

                  <div>
                    <span className="label">
                      {depositType === 'Bank' ? 'Upload Bank Deposit Slip / Challan Photo (Recommended)' : 'Upload Deposit Voucher / Proof (Optional)'}
                    </span>
                    <div className="relative rounded-lg border-2 border-dashed border-neutral-300 bg-neutral-50 text-center transition-colors hover:bg-neutral-100 focus-within:border-primary-500">
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg"
                        id="slip-upload"
                        onChange={(e) => setAttachment(e.target.files ? e.target.files[0] : null)}
                        className="sr-only"
                      />
                      <label htmlFor="slip-upload" className="block cursor-pointer break-words p-3 text-sm font-medium text-primary-700 hover:text-primary-800">
                        {attachment ? (
                          <span className="flex items-center justify-center gap-2 font-semibold text-accent-700">
                            <Paperclip className="h-4 w-4 shrink-0" aria-hidden="true" /> <span className="min-w-0 break-all">Selected: {attachment.name}</span>
                          </span>
                        ) : (
                          <span className="flex items-center justify-center gap-2"><Upload className="h-4 w-4 shrink-0" aria-hidden="true" /> Click to Upload Deposit Proof (JPG / PNG / PDF)</span>
                        )}
                      </label>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="rdp-remarks" className="label">Remarks / Notes</label>
                    <textarea
                      id="rdp-remarks"
                      rows={2}
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      placeholder="Enter any optional notes or instructions..."
                      className="textarea"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2 border-t border-neutral-200 px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
                <button
                  type="button"
                  onClick={(e) => handleSubmit(e, false)}
                  disabled={!canSubmit}
                  className="btn btn-secondary btn-lg w-full sm:w-auto"
                >
                  {submitting ? 'Submitting...' : <><Save className="h-4 w-4" aria-hidden="true" /> Save Deposit Only</>}
                </button>
                <button
                  type="button"
                  onClick={(e) => handleSubmit(e, true)}
                  disabled={!canSubmit}
                  className="btn btn-primary btn-lg w-full sm:w-auto"
                >
                  {submitting ? 'Submitting...' : <><Printer className="h-4 w-4" aria-hidden="true" /> Save & Print Receipt</>}
                </button>
              </div>
            </div>

            {/* Right Column: Denomination Breakdown */}
            <div className="card self-start overflow-hidden lg:col-span-6">
              <div className="card-header !flex-row items-center justify-between">
                <h2 className="section-title">Currency Denomination Counter</h2>
                <span className={`badge badge-dot ${isDenomMatch && depositVal > 0 ? 'badge-success' : 'badge-warning'}`}>
                  {isDenomMatch && depositVal > 0 ? 'Balanced' : 'Requires Balance'}
                </span>
              </div>

              <div className="table-wrap rounded-none border-0">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Note / Coin</th>
                      <th className="text-center">Quantity</th>
                      <th className="num">Value (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {denominations.map((row, idx) => (
                      <tr key={row.denomination}>
                        <td className="whitespace-nowrap font-semibold">
                          ₹ {row.denomination}
                        </td>
                        <td className="text-center">
                          <input
                            type="number"
                            inputMode="numeric"
                            min="0"
                            placeholder="0"
                            aria-label={`Quantity of ₹${row.denomination}`}
                            value={row.quantity}
                            onChange={(e) => handleDenomChange(idx, e.target.value)}
                            className="input input-sm mx-auto w-20 text-center font-semibold sm:w-24"
                          />
                        </td>
                        <td className="num whitespace-nowrap font-semibold">
                          ₹ {row.amount.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={2} className="text-right">Total Denomination Value:</td>
                      <td className={`num whitespace-nowrap text-base ${isDenomMatch ? '!text-accent-700' : '!text-danger-600'}`}>
                        ₹ {totalDenomValue.toLocaleString()}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              {depositVal > 0 && !isDenomMatch && (
                <p role="alert" className="field-error px-4 pb-3 sm:px-5">
                  Denomination total ({inr(totalDenomValue)}) must equal the deposit amount ({inr(depositVal)}). Difference: {inr(depositVal - totalDenomValue)}.
                </p>
              )}
            </div>
          </form>

          {/* Unremitted cash receipts (read only) */}
          {positionLoaded && (
            <div className="card overflow-hidden">
              <div className="card-header">
                <div className="min-w-0">
                  <h2 className="section-title">Cash receipts not yet remitted ({cashPosition.unremitted_receipts.length})</h2>
                  <p className="mt-0.5 text-xs text-neutral-500">
                    Active cash receipts not fully covered by a Pending or Approved remittance, oldest first. A deposit is matched to these in this order.
                  </p>
                </div>
              </div>
              {cashPosition.unremitted_receipts.length === 0 ? (
                <EmptyState title="No unremitted cash receipts" description="Every active cash receipt of this branch is covered by a remittance." />
              ) : (
                <div className="table-wrap rounded-none border-0 p-3 sm:max-h-96 sm:overflow-y-auto sm:p-0">
                  <table className="data-table table-stack">
                    <thead>
                      <tr>
                        <th>Receipt No</th>
                        <th>Student</th>
                        <th>Class</th>
                        <th>Payment Date</th>
                        <th className="num">Unremitted Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cashPosition.unremitted_receipts.map((rec) => (
                        <tr key={rec.payment_id}>
                          <td data-label="Receipt No" data-primary className="font-semibold text-primary-700">{rec.receipt_no || `#${rec.payment_id}`}</td>
                          <td data-label="Student">{rec.student_name || '-'}</td>
                          <td data-label="Class">{rec.class_name || '-'}</td>
                          <td data-label="Payment Date" className="whitespace-nowrap">{rec.payment_date || 'Undated'}</td>
                          <td data-label="Unremitted Amount" className="num font-semibold">{inr(rec.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={4} className="text-right">Total not yet remitted:</td>
                        <td data-label="Total" className="num">{inr(cashPosition.unremitted_receipts.reduce((sum, r) => sum + toNum(r.amount), 0))}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* History Tab */
        <div className="card overflow-hidden">
          <div className="card-header !flex-row items-center justify-between">
            <h2 className="section-title">Branch Remittance History</h2>
            <button
              onClick={() => fetchRecentRemittances()}
              className="btn btn-secondary btn-sm"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Refresh List
            </button>
          </div>

          {historyLoading && recentRemittances.length === 0 ? (
            <LoadingState label="Loading remittance history..." />
          ) : historyError ? (
            <ErrorState title="Could not load the remittance history" description={historyError} onRetry={() => fetchRecentRemittances()} />
          ) : recentRemittances.length === 0 ? (
            <EmptyState title="No cash remittances found for this branch." />
          ) : (
            <div className="table-wrap rounded-none border-0 p-3 sm:p-0">
              <table className="data-table table-stack">
                <thead>
                  <tr>
                    <th>Remittance No</th>
                    <th>Type & Details</th>
                    <th>Business Date</th>
                    <th className="num">Deposit Amount</th>
                    <th className="num">Remaining Cash</th>
                    <th>Status</th>
                    <th className="actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {recentRemittances.map((rem) => (
                    <tr key={rem.id}>
                      <td data-label="Remittance No" data-primary className="font-semibold text-primary-700">
                        {rem.remittance_no}
                        {rem.academic_year && <div className="text-xs font-normal text-neutral-500">FY {rem.academic_year}</div>}
                        {rem.has_cancelled_receipts && (
                          <button
                            type="button"
                            onClick={() => setReceiptsModal(rem)}
                            className="badge badge-danger mt-1 whitespace-normal text-left"
                            title="This remittance includes a receipt that was cancelled afterwards. Click to see the receipts."
                          >
                            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" /> Cancelled receipt inside: {inr(rem.cancelled_linked_amount)}
                          </button>
                        )}
                      </td>
                      <td data-label="Type & Details" className="text-xs">
                        <div className="flex flex-col items-end gap-0.5 sm:items-start">
                        <span className={`badge ${rem.deposit_type === 'Bank' ? 'badge-success' : 'badge-primary'
                          }`}>
                          {rem.deposit_type === 'Bank' ? <><Landmark className="h-3 w-3" aria-hidden="true" /> Bank</> : <><Building2 className="h-3 w-3" aria-hidden="true" /> Corporate Office</>}
                        </span>
                        {rem.deposit_type === 'Bank' && rem.bank_name && (
                          <div className="text-neutral-600">
                            {rem.bank_name} {rem.account_number ? `(••••${String(rem.account_number).slice(-4)})` : ''}
                          </div>
                        )}
                        {rem.reference_no && (
                          <div className="max-w-[150px] truncate text-neutral-500" title={rem.reference_no}>
                            Ref: {rem.reference_no}
                          </div>
                        )}
                        </div>
                      </td>
                      <td data-label="Business Date" className="whitespace-nowrap">{rem.business_date}</td>
                      <td data-label="Deposit Amount" className="num font-semibold">{inr(rem.deposit_amount)}</td>
                      <td data-label="Remaining Cash" className={`num ${toNum(rem.remaining_cash) < 0 ? 'text-danger-600' : 'text-neutral-600'}`}>{inr(rem.remaining_cash)}</td>
                      <td data-label="Status">
                        <span className={`badge badge-dot ${rem.status === 'Approved'
                          ? 'badge-success'
                          : rem.status === 'Rejected'
                            ? 'badge-danger'
                            : 'badge-warning'
                          }`}>
                          {rem.status === 'Approved' ? 'Approved' : rem.status === 'Rejected' ? 'Rejected' : 'Pending HO Review'}
                        </span>
                        <div className="mt-1 text-xs text-neutral-500">
                          {rem.created_by_name && <div>By: {rem.created_by_name}</div>}
                          {rem.status !== 'Pending' && rem.approved_by_name && (
                            <div>{rem.status === 'Rejected' ? 'Rejected' : 'Approved'} by: {rem.approved_by_name}</div>
                          )}
                        </div>
                      </td>
                      <td className="actions space-x-1.5">
                        {Array.isArray(rem.receipts) && rem.receipts.length > 0 && (
                          <button
                            onClick={() => setReceiptsModal(rem)}
                            className="btn btn-secondary btn-sm"
                            title="Receipts matched to this remittance"
                          >
                            Receipts ({rem.receipts.length})
                          </button>
                        )}
                        {rem.attachment_path && (
                          <button
                            onClick={() => handleDownloadAttachment(rem.id, rem.remittance_no)}
                            className="btn btn-secondary btn-sm"
                            title="View / Download Deposit Slip"
                          >
                            <Paperclip className="h-3.5 w-3.5" aria-hidden="true" /> Slip
                          </button>
                        )}
                        <button
                          onClick={() => setPrintModalData(rem)}
                          className="btn btn-secondary btn-sm"
                          title="Print Remittance Receipt"
                        >
                          <Printer className="h-3.5 w-3.5" aria-hidden="true" /> Print
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <Modal
        open={Boolean(receiptsModal)}
        onClose={() => setReceiptsModal(null)}
        title={receiptsModal ? `Receipts in ${receiptsModal.remittance_no}` : ''}
        size="lg"
        footer={<button type="button" className="btn btn-secondary" onClick={() => setReceiptsModal(null)}>Close</button>}
      >
        {receiptsModal && (
          <div className="space-y-3">
            {receiptsModal.has_cancelled_receipts && (
              <div role="alert" className="alert alert-danger">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  {inr(receiptsModal.cancelled_linked_amount)} of this remittance is matched to receipts that were cancelled afterwards.
                </span>
              </div>
            )}
            <div className="table-wrap">
              <table className="data-table table-stack">
                <thead>
                  <tr>
                    <th>Receipt No</th>
                    <th>Status</th>
                    <th>Cancellation</th>
                    <th className="num">Matched Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {(receiptsModal.receipts || []).map((rc: any, i: number) => (
                    <tr key={`${rc.fee_receipt_id}-${i}`}>
                      <td data-label="Receipt No" data-primary className="font-semibold">{rc.receipt_no}</td>
                      <td data-label="Status">
                        <span className={`badge badge-dot ${rc.status === 'I' ? 'badge-danger' : 'badge-success'}`}>
                          {rc.status === 'I' ? 'Cancelled' : 'Active'}
                        </span>
                      </td>
                      <td data-label="Cancellation" className="text-xs">
                        {rc.status === 'I' ? (
                          <div>
                            <div>{rc.cancelled_at || 'Date not recorded'}</div>
                            <div className="break-words text-neutral-600">{rc.cancel_reason || 'No reason provided'}</div>
                          </div>
                        ) : '-'}
                      </td>
                      <td data-label="Matched Amount" className="num font-semibold">{inr(rc.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      {printModalData && (
        <div className="modal-overlay no-print">
          <div role="dialog" aria-modal="true" aria-labelledby="rdp-print-title" className="modal-panel modal-panel-md">
            <div className="modal-header no-print">
              <h2 id="rdp-print-title" className="modal-title flex items-center gap-2">
                <Printer className="h-4 w-4 text-neutral-500" aria-hidden="true" /> Remittance Deposit Voucher Preview
              </h2>
              <button type="button" aria-label="Close dialog" onClick={() => setPrintModalData(null)} className="btn-icon -mr-1.5 -mt-1"><X className="h-5 w-5" aria-hidden="true" /></button>
            </div>

            <div className="p-8 overflow-y-auto space-y-6 text-slate-800" id="printable-remittance-receipt">
              <div className="text-center border-b-2 border-slate-800 pb-4">
                <h1 className="text-2xl font-black uppercase tracking-wider text-slate-900">MS HIFZ EDU ERP</h1>
                <p className="text-sm font-bold text-slate-600 mt-0.5">CASH REMITTANCE DEPOSIT VOUCHER</p>
                <span className="inline-block mt-2 px-3 py-1 bg-slate-100 border border-slate-300 font-black text-xs uppercase tracking-widest rounded text-slate-800">
                  {printModalData.deposit_type === 'Bank' ? '🏦 Bank Deposit Copy' : '🏢 Corporate Office Copy'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-4 text-sm bg-slate-50 p-4 rounded-lg border border-slate-200">
                <div>
                  <p><span className="text-slate-500 font-semibold text-xs block">VOUCHER NO:</span> <strong className="text-blue-700 text-base font-black">{printModalData.remittance_no}</strong></p>
                  <p className="mt-2"><span className="text-slate-500 font-semibold text-xs block">BRANCH:</span> <strong className="text-slate-900">{printModalData.branch_name || branches.find((b: any) => b.id.toString() === selectedBranch)?.branch_name || '—'}</strong></p>
                </div>
                <div className="text-right">
                  <p><span className="text-slate-500 font-semibold text-xs block">BUSINESS DATE:</span> <strong className="text-slate-900">{printModalData.business_date}</strong></p>
                  <p className="mt-2"><span className="text-slate-500 font-semibold text-xs block">STATUS:</span> <strong className="text-slate-900 uppercase font-bold">{printModalData.status || 'Pending'}</strong></p>
                </div>
              </div>

              {printModalData.deposit_type === 'Bank' && (
                <div className="bg-emerald-50 p-4 rounded-lg border border-emerald-300 text-sm">
                  <h4 className="font-extrabold text-emerald-900 text-xs uppercase mb-2 border-b border-emerald-200 pb-1">Bank Deposit Information</h4>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <span className="text-emerald-700 font-semibold block">Bank Name:</span>
                      <strong className="text-emerald-950 text-sm">{printModalData.bank_name || 'N/A'}</strong>
                    </div>
                    <div>
                      <span className="text-emerald-700 font-semibold block">Account Number:</span>
                      <strong className="text-emerald-950 text-sm">{printModalData.account_number || 'N/A'}</strong>
                    </div>
                    <div>
                      <span className="text-emerald-700 font-semibold block">Slip / Challan Ref:</span>
                      <strong className="text-emerald-950 text-sm">{printModalData.reference_no || 'N/A'}</strong>
                    </div>
                  </div>
                </div>
              )}

              {printModalData.deposit_type !== 'Bank' && printModalData.reference_no && (
                <div className="bg-blue-50 p-3 rounded-lg border border-blue-200 text-xs">
                  <span className="text-blue-700 font-semibold block">Messenger / Reference Info:</span>
                  <strong className="text-blue-950 text-sm">{printModalData.reference_no}</strong>
                </div>
              )}

              <div className="border border-slate-300 rounded-lg overflow-hidden text-sm">
                <div className="bg-slate-100 px-4 py-2 font-black text-slate-700 text-xs uppercase border-b border-slate-300 flex justify-between">
                  <span>Financial Summary</span>
                  <span>Amount (₹)</span>
                </div>
                <div className="p-4 space-y-2 divide-y divide-slate-100 font-medium">
                  <div className="flex justify-between py-1">
                    <span className="text-slate-600">Available Cash in Hand Before Deposit:</span>
                    <span className="font-bold">₹{(printModalData.cash_in_hand || 0).toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between py-2 bg-emerald-50/60 px-2 rounded text-base">
                    <span className="font-extrabold text-slate-900">DEPOSIT AMOUNT REMITTED:</span>
                    <span className="font-black text-emerald-800 text-lg">₹{(printModalData.deposit_amount || 0).toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between py-1 pt-2 text-slate-600">
                    <span>Carry-Forward Remaining Cash in Hand:</span>
                    <span className="font-bold text-slate-800">₹{(printModalData.remaining_cash || 0).toLocaleString()}</span>
                  </div>
                </div>
              </div>

              {printModalData.denominations && printModalData.denominations.length > 0 && (
                <div>
                  <h4 className="font-bold text-xs uppercase tracking-wider text-slate-600 mb-2">Currency Denominations Submitted</h4>
                  <table className="w-full text-xs border-collapse border border-slate-300">
                    <thead>
                      <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-300">
                        <th className="p-2 text-left border-r border-slate-300">Note / Coin</th>
                        <th className="p-2 text-center border-r border-slate-300">Quantity</th>
                        <th className="p-2 text-right">Value (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-semibold">
                      {printModalData.denominations.map((d: any, i: number) => (
                        <tr key={i} className="hover:bg-slate-50">
                          <td className="p-2 border-r border-slate-200 font-bold">₹ {d.denomination}</td>
                          <td className="p-2 text-center border-r border-slate-200">{d.quantity}</td>
                          <td className="p-2 text-right font-black">₹ {(d.amount || d.denomination * d.quantity).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-100 font-black border-t-2 border-slate-300">
                        <td colSpan={2} className="p-2 text-right">Total Value:</td>
                        <td className="p-2 text-right text-sm text-slate-900">₹ {(printModalData.deposit_amount || 0).toLocaleString()}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              {printModalData.remarks && (
                <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded border">
                  <span className="font-bold uppercase text-slate-500 block mb-1">Remarks / Notes:</span>
                  <p>{printModalData.remarks}</p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-8 pt-12 text-center text-xs text-slate-700">
                <div>
                  <div className="border-t border-slate-400 pt-2 w-48 mx-auto font-extrabold uppercase">
                    Cashier / Branch Manager
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">Prepared & Verified</p>
                </div>
                <div>
                  <div className="border-t border-slate-400 pt-2 w-48 mx-auto font-extrabold uppercase">
                    Corporate Office / Finance
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">Received & Confirmed</p>
                </div>
              </div>
            </div>

            <div className="modal-footer no-print">
              <button
                type="button"
                onClick={() => setPrintModalData(null)}
                className="btn btn-secondary"
              >
                Close
              </button>
              <button
                type="button"
                onClick={printReceipt}
                className="btn btn-primary"
              >
                <Printer className="h-4 w-4" aria-hidden="true" /> Print Voucher Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RemittanceDeposit;
