import React, { useState, useEffect } from 'react';
import api, { remittanceApi } from '../api';
import { AlertTriangle, Building2, CheckCircle2, Hourglass, IndianRupee, Landmark, Paperclip, Search, ShieldCheck, X } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState, Modal, PageHeader, notify } from '../ui';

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

const formatStamp = (value?: string | null): string => {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString('en-IN');
};

const RemittanceApprovals: React.FC = () => {
  const [branches, setBranches] = useState<any[]>([]);
  const [selectedBranch, setSelectedBranch] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('Pending');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');

  const [remittances, setRemittances] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // Modal inspection state
  const [selectedItem, setSelectedItem] = useState<any | null>(null);
  const [rejectionRemarks, setRejectionRemarks] = useState<string>('');
  const [showRejectModal, setShowRejectModal] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<boolean>(false);

  useEffect(() => {
    fetchBranches();
  }, []);

  useEffect(() => {
    fetchRemittances();
  }, [selectedBranch, statusFilter, startDate, endDate]);

  const fetchBranches = async () => {
    try {
      const res = await api.get('/branches');
      setBranches(res.data?.branches || []);
    } catch (e) {
      console.error('Error fetching branches:', e);
    }
  };

  const fetchRemittances = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const params: any = { status: statusFilter };
      if (selectedBranch && selectedBranch !== 'All') {
        params.branch_id = selectedBranch;
      }
      if (startDate) params.start_date = startDate;
      if (endDate) params.end_date = endDate;

      const res = await remittanceApi.listRemittances(params);
      if (!Array.isArray(res.data)) {
        throw { response: { data: { error: 'Unexpected remittance list response from the server.' } } };
      }
      setRemittances(res.data);
    } catch (err: any) {
      console.error('Failed to load remittances:', err);
      setRemittances([]);
      setLoadError(requestError(err, 'Failed to load branch remittances for review.'));
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = async (id: number, status: 'Approved' | 'Rejected', remarks?: string) => {
    if (deciding) return;
    setDeciding(true);
    setMessage(null);
    try {
      const res = await remittanceApi.updateStatus(id, status, remarks);
      // `status` is the request outcome ("success"); the remittance state is `remittance_status`.
      if (!res.data || res.data.status !== 'success') {
        throw { response: { data: { error: res.data?.error || res.data?.message || 'The server did not confirm the decision.' } } };
      }
      const finalState = res.data.remittance_status || status;
      setMessage({
        text: res.data.message || `Remittance marked as ${finalState}.`,
        type: 'success'
      });
      setSelectedItem(null);
      setShowRejectModal(false);
      setRejectionRemarks('');
      fetchRemittances();
    } catch (err: any) {
      const body = err.response?.data;
      if (err.response?.status === 409 || body?.error_code === 'REMITTANCE_ALREADY_FINALIZED') {
        // Someone else decided this remittance first: nothing was changed by this request.
        setMessage({
          text: `${body?.error || body?.message || 'This remittance was already decided.'} Your ${status === 'Approved' ? 'approval' : 'rejection'} was not applied. The list has been reloaded.`,
          type: 'error'
        });
        setSelectedItem(null);
        setShowRejectModal(false);
        setRejectionRemarks('');
        fetchRemittances();
      } else {
        notify(requestError(err, 'Error updating status'), 'error');
      }
    } finally {
      setDeciding(false);
    }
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
      a.download = `Slip_${remittance_no}.${extension}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(downloadUrl);
    } catch (e) {
      notify('Failed to view attachment. The file may have been moved or unassigned.', 'error');
    }
  };

  const pendingCount = remittances.filter(r => r.status === 'Pending').length;
  const pendingAmount = remittances.filter(r => r.status === 'Pending').reduce((sum, r) => sum + toNum(r.deposit_amount), 0);
  const approvedAmount = remittances.filter(r => r.status === 'Approved').reduce((sum, r) => sum + toNum(r.deposit_amount), 0);
  const flaggedCount = remittances.filter(r => r.has_cancelled_receipts).length;

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      {/* Header */}
      <PageHeader
        title="Head Office Remittance Approvals"
        subtitle={<>Audit Review &amp; Authorization of Branch Daily Cash Deposits &amp; Bank Slips</>}
        icon={<ShieldCheck className="h-5 w-5" />}
        actions={
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <label htmlFor="ra-branch" className="shrink-0 text-[13px] font-medium text-neutral-700">Branch:</label>
            <select
              id="ra-branch"
              value={selectedBranch}
              onChange={(e) => setSelectedBranch(e.target.value)}
              className="select min-w-0 flex-1 sm:w-56 sm:flex-none"
            >
              <option value="All">All Branches</option>
              {branches.map(b => (
                <option key={b.id} value={b.id}>{b.branch_name}</option>
              ))}
            </select>
          </div>
        }
      />

      {message && (
        <div role={message.type === 'success' ? 'status' : 'alert'} className={`alert ${message.type === 'success' ? 'alert-success' : 'alert-danger'}`}>
          <span className="min-w-0 flex-1 font-medium">{message.text}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setMessage(null)} className="-m-1 rounded p-1 opacity-70 hover:opacity-100">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* KPI Stats Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="kpi">
          <span className="kpi-icon bg-warning-50 text-warning-700" aria-hidden="true"><Hourglass className="h-5 w-5" /></span>
          <div className="min-w-0">
            <p className="kpi-label">Awaiting HO Review</p>
            <p className="kpi-value">{loadError ? '—' : pendingCount} <span className="text-sm font-medium text-neutral-500">Vouchers</span></p>
          </div>
        </div>

        <div className="kpi">
          <span className="kpi-icon bg-neutral-100 text-neutral-700" aria-hidden="true"><IndianRupee className="h-5 w-5" /></span>
          <div className="min-w-0">
            <p className="kpi-label">Total Pending Cash</p>
            <p className="kpi-value break-words">{loadError ? '—' : inr(pendingAmount)}</p>
          </div>
        </div>

        <div className="kpi">
          <span className="kpi-icon bg-accent-50 text-accent-700" aria-hidden="true"><CheckCircle2 className="h-5 w-5" /></span>
          <div className="min-w-0">
            <p className="kpi-label">Total Authorized Cash</p>
            <p className="kpi-value break-words">{loadError ? '—' : inr(approvedAmount)}</p>
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="card flex flex-col gap-4 p-4 lg:flex-row lg:items-end lg:justify-between">
        <div role="group" aria-labelledby="ra-status-label">
          <span id="ra-status-label" className="label">Status</span>
          <div className="flex flex-wrap gap-2">
            {['Pending', 'Approved', 'Rejected', 'All'].map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={statusFilter === s}
                onClick={() => setStatusFilter(s)}
                className={`btn btn-sm ${statusFilter === s ? 'btn-primary' : 'btn-secondary'}`}
              >
                {s === 'Pending' ? 'Pending Review' : s === 'Approved' ? 'Approved' : s === 'Rejected' ? 'Rejected' : 'All Vouchers'}
              </button>
            ))}
          </div>
        </div>

        <div role="group" aria-labelledby="ra-range-label">
          <span id="ra-range-label" className="label">Date Range</span>
          <div className="flex flex-col gap-2 xs:flex-row xs:items-center">
            <input
              type="date"
              aria-label="From date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="input xs:w-40"
            />
            <span className="hidden text-sm text-neutral-500 xs:inline">to</span>
            <input
              type="date"
              aria-label="To date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="input xs:w-40"
            />
            {(startDate || endDate) && (
              <button
                type="button"
                onClick={() => { setStartDate(''); setEndDate(''); }}
                className="btn btn-ghost btn-sm text-danger-600"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Approvals Table */}
      <div className="card overflow-hidden">
        {!loading && !loadError && flaggedCount > 0 && (
          <div role="alert" className="alert alert-danger m-3 sm:m-4">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              {flaggedCount} remittance{flaggedCount === 1 ? '' : 's'} in this list contain{flaggedCount === 1 ? 's' : ''} a receipt that was cancelled after the deposit was made. They are marked below.
            </span>
          </div>
        )}
        {loading ? (
          <LoadingState label="Loading branch cash remittances..." />
        ) : loadError ? (
          <ErrorState title="Could not load remittances" description={loadError} onRetry={fetchRemittances} />
        ) : remittances.length === 0 ? (
          <EmptyState title="No remittances found" description="No remittances found matching your filters." />
        ) : (
          <div className="table-wrap rounded-none border-0 p-3 sm:p-0">
            <table className="data-table table-stack">
              <thead>
                <tr>
                  <th>Remittance ID</th>
                  <th>Branch</th>
                  <th>Date</th>
                  <th>Type & Details</th>
                  <th className="num">System Hand Cash</th>
                  <th className="num">Deposit Amount</th>
                  <th>Status</th>
                  <th>Deposit Slip</th>
                  <th className="actions">Audit Actions</th>
                </tr>
              </thead>
              <tbody>
                {remittances.map((rem) => (
                  <tr key={rem.id}>
                    <td data-label="Remittance ID" data-primary className="font-semibold text-primary-700">
                      {rem.remittance_no}
                      {rem.academic_year && <div className="text-xs font-normal text-neutral-500">FY {rem.academic_year}</div>}
                      {rem.has_cancelled_receipts && (
                        <div className="mt-1">
                          <span className="badge badge-danger whitespace-normal text-left" title="A receipt matched to this remittance was cancelled afterwards">
                            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" /> Cancelled receipt inside: {inr(rem.cancelled_linked_amount)}
                          </span>
                        </div>
                      )}
                    </td>
                    <td data-label="Branch" className="font-medium">{rem.branch_name}</td>
                    <td data-label="Date" className="whitespace-nowrap">{rem.business_date}</td>
                    <td data-label="Type & Details">
                      {rem.deposit_type === 'Bank' ? (
                        <div className="flex flex-col items-end gap-0.5 text-xs sm:items-start">
                          <span className="badge badge-success"><Landmark className="h-3 w-3" aria-hidden="true" /> Bank Deposit</span>
                          <span className="text-neutral-600">{rem.bank_name || 'N/A'} • {rem.account_number || 'N/A'}</span>
                          {rem.reference_no && <span className="text-neutral-500">Ref: {rem.reference_no}</span>}
                        </div>
                      ) : (
                        <div className="flex flex-col items-end gap-0.5 text-xs sm:items-start">
                          <span className="badge badge-primary"><Building2 className="h-3 w-3" aria-hidden="true" /> Corporate Office</span>
                          {rem.reference_no && <span className="text-neutral-600">Slip: {rem.reference_no}</span>}
                        </div>
                      )}
                    </td>
                    <td data-label="System Hand Cash" className={`num ${toNum(rem.cash_in_hand) < 0 ? 'text-danger-600' : 'text-neutral-500'}`}>{inr(rem.cash_in_hand)}</td>
                    <td data-label="Deposit Amount" className="num font-semibold">{inr(rem.deposit_amount)}</td>
                    <td data-label="Status">
                      <span className={`badge badge-dot ${rem.status === 'Approved'
                        ? 'badge-success'
                        : rem.status === 'Rejected'
                          ? 'badge-danger'
                          : 'badge-warning'
                        }`}>
                        {rem.status === 'Approved' ? 'Approved' : rem.status === 'Rejected' ? 'Rejected' : 'Pending'}
                      </span>
                      <div className="mt-1 text-xs text-neutral-500">
                        {rem.created_by_name && <div>By: {rem.created_by_name}</div>}
                        {rem.status !== 'Pending' && rem.approved_by_name && (
                          <div>{rem.status === 'Rejected' ? 'Rejected' : 'Approved'} by: {rem.approved_by_name}</div>
                        )}
                      </div>
                    </td>
                    <td data-label="Deposit Slip">
                      {rem.attachment_path ? (
                        <button
                          onClick={() => handleDownloadAttachment(rem.id, rem.remittance_no)}
                          className="btn btn-secondary btn-sm"
                        >
                          <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>View Slip</span>
                        </button>
                      ) : (
                        <span className="text-xs italic text-neutral-400">No Attachment</span>
                      )}
                    </td>
                    <td className="actions">
                      <button
                        onClick={() => setSelectedItem(rem)}
                        className="btn btn-primary btn-sm"
                      >
                        <Search className="h-3.5 w-3.5" aria-hidden="true" /> Inspect &amp; Review
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detailed Review & Denomination Modal */}
      {selectedItem && (
        <Modal
          open
          size="md"
          onClose={() => { if (deciding) return; setSelectedItem(null); setShowRejectModal(false); }}
          title={<>{selectedItem.remittance_no} &bull; {selectedItem.branch_name}</>}
          description={`Remittance Audit Voucher${selectedItem.academic_year ? ` · FY ${selectedItem.academic_year}` : ''} · ${selectedItem.business_date}`}
        >
            <div className="space-y-4">
              {/* Top Financial Breakdown */}
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3 xs:grid-cols-3 sm:p-4">
                <div>
                  <span className="eyebrow block">System Hand Cash</span>
                  <span className={`text-base font-semibold tabular-nums ${toNum(selectedItem.cash_in_hand) < 0 ? 'text-danger-600' : 'text-neutral-700'}`}>{inr(selectedItem.cash_in_hand)}</span>
                </div>
                <div>
                  <span className="eyebrow block">Deposit Amount</span>
                  <span className="text-xl font-semibold tabular-nums text-accent-700">{inr(selectedItem.deposit_amount)}</span>
                </div>
                <div>
                  <span className="eyebrow block">Remaining Balance</span>
                  <span className={`text-base font-semibold tabular-nums ${toNum(selectedItem.remaining_cash) < 0 ? 'text-danger-600' : 'text-neutral-700'}`}>{inr(selectedItem.remaining_cash)}</span>
                </div>
              </div>
              <p className="-mt-2 text-xs text-neutral-500">System hand cash and remaining balance are the figures recorded when the deposit was submitted.</p>

              {selectedItem.has_cancelled_receipts && (
                <div role="alert" className="alert alert-danger">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    {inr(selectedItem.cancelled_linked_amount)} of this remittance is matched to receipts that were cancelled afterwards. See the receipts below.
                  </span>
                </div>
              )}

              {/* Deposit Type & Details */}
              <div className="flex flex-col items-start justify-between gap-3 rounded-lg border border-neutral-200 p-3 sm:flex-row sm:items-center sm:p-4">
                <div className="flex items-center gap-3">
                  <span className={`kpi-icon ${selectedItem.deposit_type === 'Bank' ? 'bg-accent-50 text-accent-700' : 'bg-primary-50 text-primary-700'}`} aria-hidden="true">
                    {selectedItem.deposit_type === 'Bank' ? <Landmark className="h-5 w-5" /> : <Building2 className="h-5 w-5" />}
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-neutral-900">
                      {selectedItem.deposit_type === 'Bank' ? 'Bank Deposit' : 'Corporate Office Deposit'}
                    </h3>
                    <p className="mt-0.5 text-xs text-neutral-600">
                      {selectedItem.deposit_type === 'Bank' ? (
                        <>
                          <span className="block">Bank: {selectedItem.bank_name || 'N/A'}</span>
                          <span className="block">Account: {selectedItem.account_number || 'N/A'}</span>
                        </>
                      ) : (
                        <span>Direct cash handover to Corporate Office</span>
                      )}
                    </p>
                  </div>
                </div>
                <div className="sm:text-right">
                  <span className="eyebrow block">Reference / Slip No</span>
                  <span className="text-sm font-semibold text-neutral-900">{selectedItem.reference_no || 'N/A'}</span>
                </div>
              </div>

              {/* Denominations & Receipts Row */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {/* Denominations */}
                <div>
                  <h4 className="mb-2 text-sm font-semibold text-neutral-900">
                    Submitted Denomination Breakdown
                  </h4>
                  {selectedItem.denominations && selectedItem.denominations.length > 0 ? (
                    <div className="table-wrap">
                    <table className="data-table table-compact">
                      <thead>
                        <tr>
                          <th>Note</th>
                          <th className="num">Qty</th>
                          <th className="num">Amount (₹)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedItem.denominations.map((d: any, i: number) => (
                          <tr key={i}>
                            <td className="font-medium">₹ {d.denomination}</td>
                            <td className="num">{d.quantity}</td>
                            <td className="num font-semibold">₹ {(d.amount || (d.denomination * d.quantity)).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </div>
                  ) : (
                    <p className="text-xs italic text-neutral-400">No note breakdown entered.</p>
                  )}
                </div>

                {/* Audit Details */}
                <div className="space-y-4">
                  <div>
                    <h4 className="mb-2 text-sm font-semibold text-neutral-900">
                      Cashier Remarks / Reference
                    </h4>
                    <p className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-700">
                      {selectedItem.remarks || 'No notes provided by cashier.'}
                    </p>
                  </div>

                  <div className="space-y-1 rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-600">
                    <div className="flex justify-between gap-3">
                      <span>Submitted By:</span>
                      <span className="text-right font-semibold text-neutral-900">{selectedItem.created_by_name || (selectedItem.created_by ? `User #${selectedItem.created_by}` : 'Not recorded')}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span>Submission Date:</span>
                      <span className="text-right font-semibold text-neutral-900">{formatStamp(selectedItem.created_at) || selectedItem.business_date}</span>
                    </div>
                    {selectedItem.approved_by && (
                      <div className="mt-1 flex justify-between gap-3 border-t border-neutral-200 pt-1">
                        <span>Reviewed By HO:</span>
                        <span className="text-right font-semibold text-neutral-900">{selectedItem.approved_by_name || `User #${selectedItem.approved_by}`}{selectedItem.approved_at ? ` on ${formatStamp(selectedItem.approved_at)}` : ''}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Receipts matched to this remittance */}
              <div>
                <h4 className="mb-2 text-sm font-semibold text-neutral-900">
                  Receipts matched to this remittance ({(selectedItem.receipts || []).length})
                </h4>
                {selectedItem.receipts && selectedItem.receipts.length > 0 ? (
                  <div className="table-wrap sm:max-h-64 sm:overflow-y-auto">
                    <table className="data-table table-compact table-stack">
                      <thead>
                        <tr>
                          <th>Receipt No</th>
                          <th>Status</th>
                          <th>Cancellation</th>
                          <th className="num">Matched Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedItem.receipts.map((rc: any, i: number) => (
                          <tr key={`${rc.fee_receipt_id}-${i}`} className={rc.status === 'I' ? 'bg-danger-50/50' : ''}>
                            <td data-label="Receipt No" data-primary className="font-medium">{rc.receipt_no}</td>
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
                ) : (
                  <p className="text-xs italic text-neutral-400">No receipts are matched to this remittance.</p>
                )}
              </div>

              {/* Action Toolbar */}
              {selectedItem.status === 'Pending' ? (
                showRejectModal ? (
                  <div className="space-y-3 rounded-lg border border-danger-200 bg-danger-50 p-3 sm:p-4">
                    <label htmlFor="ra-reject-remarks" className="block text-sm font-semibold text-danger-900">Specify Rejection Reason &amp; Audit Note</label>
                    <textarea
                      id="ra-reject-remarks"
                      value={rejectionRemarks}
                      onChange={(e) => setRejectionRemarks(e.target.value)}
                      placeholder="e.g. Denomination mismatch with deposit slip image, or unreadable receipt attachment..."
                      rows={2}
                      className="textarea"
                    />
                    <div className="form-actions">
                      <button
                        onClick={() => setShowRejectModal(false)}
                        disabled={deciding}
                        className="btn btn-secondary btn-sm"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => handleStatusChange(selectedItem.id, 'Rejected', rejectionRemarks)}
                        disabled={deciding}
                        className="btn btn-danger btn-sm"
                      >
                        {deciding ? 'Saving...' : 'Confirm Rejection'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="form-actions border-t border-neutral-200 pt-4">
                    <button
                      onClick={() => setShowRejectModal(true)}
                      disabled={deciding}
                      className="btn btn-danger-outline"
                    >
                      Reject Deposit
                    </button>
                    <button
                      onClick={() => handleStatusChange(selectedItem.id, 'Approved')}
                      disabled={deciding}
                      className="btn btn-success whitespace-normal py-2 leading-tight"
                    >
                      {deciding ? 'Saving...' : <>Authorize &amp; Approve Remittance</>}
                    </button>
                  </div>
                )
              ) : (
                <div className="rounded-lg border border-neutral-200 bg-neutral-100 p-3 text-center text-sm font-medium text-neutral-600">
                  This voucher has already been decided and marked as <span className="font-bold uppercase underline">{selectedItem.status}</span>.
                </div>
              )}
            </div>
        </Modal>
      )}
    </div>
  );
};

export default RemittanceApprovals;
