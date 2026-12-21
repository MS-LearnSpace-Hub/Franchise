import React, { useState, useEffect } from 'react';
import { remittanceApi } from '../api';
import { API_URL } from '../config';
import { Building2, CheckCircle2, Hourglass, IndianRupee, Landmark, Paperclip, Search, ShieldCheck, X } from 'lucide-react';
import { EmptyState, LoadingState, Modal, PageHeader, notify } from '../ui';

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

  const getHeaders = () => {
    const token = localStorage.getItem('token') || '';
    const globalYear = localStorage.getItem('academicYear') || '2024-2025';
    return {
      'Authorization': `Bearer ${token}`,
      'X-Academic-Year': globalYear
    };
  };

  useEffect(() => {
    fetchBranches();
  }, []);

  useEffect(() => {
    fetchRemittances();
  }, [selectedBranch, statusFilter, startDate, endDate]);

  const fetchBranches = async () => {
    try {
      const res = await fetch(`${API_URL}/branches`, { headers: getHeaders() });
      if (res.ok) {
        const data = await res.json();
        setBranches(data.branches || []);
      }
    } catch (e) {
      console.error('Error fetching branches:', e);
    }
  };

  const fetchRemittances = async () => {
    setLoading(true);
    setMessage(null);
    try {
      const params: any = { status: statusFilter };
      if (selectedBranch && selectedBranch !== 'All') {
        params.branch_id = selectedBranch;
      }
      if (startDate) params.start_date = startDate;
      if (endDate) params.end_date = endDate;

      const res = await remittanceApi.listRemittances(params);
      if (res.data && Array.isArray(res.data)) {
        setRemittances(res.data);
      }
    } catch (err: any) {
      console.error('Failed to load remittances:', err);
      setMessage({
        text: err.response?.data?.error || 'Failed to load branch remittances for review.',
        type: 'error'
      });
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = async (id: number, status: 'Approved' | 'Rejected', remarks?: string) => {
    try {
      await remittanceApi.updateStatus(id, status, remarks);
      setMessage({
        text: `Remittance successfully marked as ${status}.`,
        type: 'success'
      });
      setSelectedItem(null);
      setShowRejectModal(false);
      setRejectionRemarks('');
      fetchRemittances();
    } catch (err: any) {
      notify(err.response?.data?.error || 'Error updating status', 'error');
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
  const pendingAmount = remittances.filter(r => r.status === 'Pending').reduce((sum, r) => sum + r.deposit_amount, 0);
  const approvedAmount = remittances.filter(r => r.status === 'Approved').reduce((sum, r) => sum + r.deposit_amount, 0);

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
            <p className="kpi-value">{pendingCount} <span className="text-sm font-medium text-neutral-500">Vouchers</span></p>
          </div>
        </div>

        <div className="kpi">
          <span className="kpi-icon bg-neutral-100 text-neutral-700" aria-hidden="true"><IndianRupee className="h-5 w-5" /></span>
          <div className="min-w-0">
            <p className="kpi-label">Total Pending Cash</p>
            <p className="kpi-value break-words">₹{pendingAmount.toLocaleString()}</p>
          </div>
        </div>

        <div className="kpi">
          <span className="kpi-icon bg-accent-50 text-accent-700" aria-hidden="true"><CheckCircle2 className="h-5 w-5" /></span>
          <div className="min-w-0">
            <p className="kpi-label">Total Authorized Cash</p>
            <p className="kpi-value break-words">₹{approvedAmount.toLocaleString()}</p>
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
        {loading ? (
          <LoadingState label="Loading branch cash remittances..." />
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
                    <td data-label="Remittance ID" data-primary className="font-semibold text-primary-700">{rem.remittance_no}</td>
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
                    <td data-label="System Hand Cash" className="num text-neutral-500">₹{rem.cash_in_hand.toLocaleString()}</td>
                    <td data-label="Deposit Amount" className="num font-semibold">₹{rem.deposit_amount.toLocaleString()}</td>
                    <td data-label="Status">
                      <span className={`badge badge-dot ${rem.status === 'Approved'
                        ? 'badge-success'
                        : rem.status === 'Rejected'
                          ? 'badge-danger'
                          : 'badge-warning'
                        }`}>
                        {rem.status === 'Approved' ? 'Approved' : rem.status === 'Rejected' ? 'Rejected' : 'Pending'}
                      </span>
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
          onClose={() => { setSelectedItem(null); setShowRejectModal(false); }}
          title={<>{selectedItem.remittance_no} &bull; {selectedItem.branch_name}</>}
          description="Remittance Audit Voucher"
        >
            <div className="space-y-4">
              {/* Top Financial Breakdown */}
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3 xs:grid-cols-3 sm:p-4">
                <div>
                  <span className="eyebrow block">System Hand Cash</span>
                  <span className="text-base font-semibold tabular-nums text-neutral-700">₹{selectedItem.cash_in_hand.toLocaleString()}</span>
                </div>
                <div>
                  <span className="eyebrow block">Deposit Amount</span>
                  <span className="text-xl font-semibold tabular-nums text-accent-700">₹{selectedItem.deposit_amount.toLocaleString()}</span>
                </div>
                <div>
                  <span className="eyebrow block">Remaining Balance</span>
                  <span className="text-base font-semibold tabular-nums text-neutral-700">₹{selectedItem.remaining_cash.toLocaleString()}</span>
                </div>
              </div>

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
                      <span className="text-right font-semibold text-neutral-900">{selectedItem.created_by || 'Cashier'}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span>Submission Date:</span>
                      <span className="text-right font-semibold text-neutral-900">{selectedItem.created_at || selectedItem.business_date}</span>
                    </div>
                    {selectedItem.approved_by && (
                      <div className="mt-1 flex justify-between gap-3 border-t border-neutral-200 pt-1">
                        <span>Reviewed By HO:</span>
                        <span className="text-right font-semibold text-neutral-900">{selectedItem.approved_by} on {selectedItem.approved_at}</span>
                      </div>
                    )}
                  </div>
                </div>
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
                        className="btn btn-secondary btn-sm"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => handleStatusChange(selectedItem.id, 'Rejected', rejectionRemarks)}
                        className="btn btn-danger btn-sm"
                      >
                        Confirm Rejection
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="form-actions border-t border-neutral-200 pt-4">
                    <button
                      onClick={() => setShowRejectModal(true)}
                      className="btn btn-danger-outline"
                    >
                      Reject Deposit
                    </button>
                    <button
                      onClick={() => handleStatusChange(selectedItem.id, 'Approved')}
                      className="btn btn-success whitespace-normal py-2 leading-tight"
                    >
                      Authorize &amp; Approve Remittance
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
