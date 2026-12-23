import React, { useState, useEffect } from 'react';
import api from '../api';
import { hasPermission } from '../utils/permissions';
import { ArrowDownCircle, ArrowUpCircle, ChevronDown, Wallet, X } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState, Modal, PageHeader, notify } from '../ui';


interface Ledger {
  id: number;
  ledger_name: string;
  ledger_type: string;
}

interface PettyCashItem {
  item_name: string;
  amount: number | string;
}

interface PettyCashTxn {
  id?: number;
  branch_id?: number | string;
  transaction_date: string;
  voucher_name: string;
  voucher_type: string;
  ledger_id: number | string;
  ledger_name?: string;
  ledger_type?: string;
  paid_to: string;
  amount: number | string;
  payment_mode: string;
  academic_year?: string;
  description?: string;
  created_by?: string;
  approved_by?: string;
  approval_status?: string;
  approved_at?: string;
  items?: PettyCashItem[];
}

const PettyCash: React.FC = () => {
  const [transactions, setTransactions] = useState<PettyCashTxn[]>([]);
  const [ledgers, setLedgers] = useState<Ledger[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [showLedgerModal, setShowLedgerModal] = useState(false);
  const [newLedger, setNewLedger] = useState({ ledger_name: '', ledger_type: 'Indirect' });

  const [selectedReceipt, setSelectedReceipt] = useState<PettyCashTxn | null>(null);

  // Accordion state - group by month
  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>({});
  const [summary, setSummary] = useState({ total_allocated: 0, total_payment: 0, net_amount: 0 });

  let user: any = {};
  try {
    user = JSON.parse(localStorage.getItem('user') || '{}');
  } catch {
    console.warn('Invalid user data in localStorage');
  }
  const isAccountant = hasPermission(user, 'fees.fee.petty-cash', 'write');
  const [formData, setFormData] = useState<PettyCashTxn & { items: PettyCashItem[] }>({
    transaction_date: new Date().toISOString().split('T')[0],
    voucher_name: '',
    voucher_type: 'Payment',
    ledger_id: '',
    paid_to: '',
    amount: '',
    items: [{ item_name: '', amount: '' }],
    payment_mode: 'Cash',
    description: '',
    approved_by: '',
  });

  // Need to track ledger type for the form to filter ledgers
  const [selectedLedgerType, setSelectedLedgerType] = useState('Indirect');

  const fetchLedgers = async () => {
    try {
      const response = await api.get('/petty-cash/ledgers');
      setLedgers(response.data);
    } catch (err: any) {
      console.error('Error fetching ledgers', err);
      setError('Failed to load ledgers. Please refresh the page.');
    }
  };

  const fetchTransactions = async () => {
    setLoading(true);
    try {
      const response = await api.get('/petty-cash');
      setTransactions(response.data);

      const summaryResponse = await api.get('/petty-cash/summary');
      setSummary(summaryResponse.data);

      // Auto-expand current month
      const currentMonth = new Date().toLocaleString('default', { month: 'long', year: 'numeric' });
      setExpandedMonths(prev => ({ ...prev, [currentMonth]: true }));
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to load data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLedgers();
    fetchTransactions();
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData({ ...formData, [name]: value });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/petty-cash', formData);
      notify('Transaction saved successfully', 'success');
      // Reset form
      setFormData({
        ...formData,
        voucher_name: '',
        paid_to: '',
        amount: '',
        items: [{ item_name: '', amount: '' }],
        ledger_id: '',
        description: '',
        approved_by: '',
      });
      fetchTransactions();
    } catch (err: any) {
      notify(err.response?.data?.message || 'Failed to save transaction', 'error');
    }
  };

  const handleCreateLedger = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/petty-cash/ledgers', newLedger);
      notify('Ledger created successfully', 'success');
      setShowLedgerModal(false);
      setNewLedger({ ledger_name: '', ledger_type: 'Indirect' });
      fetchLedgers();
    } catch (err: any) {
      notify(err.response?.data?.message || 'Failed to create ledger', 'error');
    }
  };

  const toggleMonth = (monthStr: string) => {
    setExpandedMonths(prev => ({ ...prev, [monthStr]: !prev[monthStr] }));
  };

  const handlePrint = (txn: PettyCashTxn) => {
    setSelectedReceipt(txn);
  };

  // Group transactions by month-year
  const groupedTransactions: Record<string, PettyCashTxn[]> = {};
  transactions.forEach(txn => {
    const dateObj = new Date(txn.transaction_date);
    const monthYear = dateObj.toLocaleString('default', { month: 'long', year: 'numeric' });
    if (!groupedTransactions[monthYear]) {
      groupedTransactions[monthYear] = [];
    }
    groupedTransactions[monthYear].push(txn);
  });

  const filteredLedgers = ledgers.filter(l => l.ledger_type === selectedLedgerType);
  const grandTotal = formData.items.reduce((sum, item) => sum + (parseFloat(item.amount as string) || 0), 0);

  return (
    <div className="space-y-4">
      <PageHeader
        className="print:hidden"
        title="Petty Cash"
        subtitle="Record petty cash vouchers and review transaction history"
        icon={<Wallet className="h-5 w-5" />}
      />
      {/* Cash In Hand Summary Section */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 print:hidden">
        <div className="kpi">
          <span className="kpi-icon bg-primary-50 text-primary-700" aria-hidden="true">
            <Wallet className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="kpi-label">Cash In Hand</p>
            <p className={`kpi-value break-words ${summary.net_amount < 0 ? '!text-danger-600' : ''}`}>
              ₹ {summary.net_amount?.toFixed(2) ?? '0.00'}
            </p>
          </div>
        </div>
        <div className="kpi">
          <span className="kpi-icon bg-accent-50 text-accent-700" aria-hidden="true">
            <ArrowDownCircle className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="kpi-label">Allocated</p>
            <p className="kpi-value break-words">₹ {summary.total_allocated?.toFixed(2) || '0.00'}</p>
          </div>
        </div>
        <div className="kpi">
          <span className="kpi-icon bg-danger-50 text-danger-600" aria-hidden="true">
            <ArrowUpCircle className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="kpi-label">Spent</p>
            <p className="kpi-value break-words">₹ {summary.total_payment?.toFixed(2) || '0.00'}</p>
          </div>
        </div>
      </div>
      {/* Form Section */}
      <section className="card print:hidden">
        <header className="card-header">
          <h2 className="section-title">New Petty Cash Entry</h2>
        </header>

        <form onSubmit={handleSubmit} className="card-body grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">

          <div>
            <label htmlFor="pc-date" className="label label-required">Date</label>
            <input id="pc-date" type="date" name="transaction_date" value={formData.transaction_date} onChange={handleInputChange} max={new Date().toISOString().split('T')[0]} className="input" required />
          </div>

          <div>
            <label htmlFor="pc-voucher-name" className="label label-required">Voucher Name</label>
            <input id="pc-voucher-name" type="text" name="voucher_name" value={formData.voucher_name} onChange={handleInputChange} className="input" placeholder="e.g. Purchase of stationery" required />
          </div>

          <div>
            <label htmlFor="pc-voucher-type" className="label label-required">Voucher Type</label>
            <select id="pc-voucher-type" name="voucher_type" value={formData.voucher_type} onChange={handleInputChange} className="select" required>
              <option value="Payment">Payment</option>
              <option value="Received">Received</option>
            </select>
          </div>

          <div>
            <label htmlFor="pc-ledger-type" className="label">Ledger Type</label>
            <select
              id="pc-ledger-type"
              value={selectedLedgerType}
              onChange={(e) => {
                setSelectedLedgerType(e.target.value);
                setFormData({ ...formData, ledger_id: '' }); // Reset ledger selection
              }}
              className="select"
            >
              <option value="Direct">Direct</option>
              <option value="Indirect">Indirect</option>
            </select>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor="pc-ledger" className="label label-required mb-0">Ledger</label>
              {isAccountant && (
                <button type="button" onClick={() => setShowLedgerModal(true)} className="text-xs font-medium text-primary-700 hover:underline">+ Add Ledger</button>
              )}
            </div>
            <select id="pc-ledger" name="ledger_id" value={formData.ledger_id} onChange={handleInputChange} className="select" required>
              <option value="">Select Ledger</option>
              {filteredLedgers.map(l => (
                <option key={l.id} value={l.id}>{l.ledger_name}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="pc-paid-to" className="label">Paid To / Received From</label>
            <input id="pc-paid-to" type="text" name="paid_to" value={formData.paid_to} onChange={handleInputChange} className="input" placeholder="Name" />
          </div>

          <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 sm:col-span-2 sm:p-4 lg:col-span-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="section-title">Items to Add</span>
              <button
                type="button"
                onClick={() => setFormData({ ...formData, items: [...formData.items, { item_name: '', amount: '' }] })}
                className="btn btn-secondary btn-sm"
              >
                + Add Item
              </button>
            </div>

            <div className="space-y-2">
              {formData.items.map((item, index) => (
                <div key={index} className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label={`Item ${index + 1} name`}
                    value={item.item_name}
                    onChange={(e) => {
                      const newItems = [...formData.items];
                      newItems[index].item_name = e.target.value;
                      setFormData({ ...formData, items: newItems });
                    }}
                    placeholder={`Item ${index + 1}`}
                    className="input min-w-0 flex-1"
                    required
                  />
                  <input
                    type="number"
                    inputMode="decimal"
                    aria-label={`Item ${index + 1} amount`}
                    step="0.01"
                    min="0"
                    value={item.amount}
                    onChange={(e) => {
                      const newItems = [...formData.items];
                      newItems[index].amount = e.target.value;
                      setFormData({ ...formData, items: newItems });
                    }}
                    placeholder="Amount"
                    className="input w-24 shrink-0 text-right sm:w-32"
                    required
                  />
                  {formData.items.length > 1 && (
                    <button type="button" aria-label={`Remove item ${index + 1}`} onClick={() => {
                      const newItems = formData.items.filter((_, i) => i !== index);
                      setFormData({ ...formData, items: newItems });
                    }} className="btn-icon text-danger-600 hover:bg-danger-50 hover:text-danger-700">
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="mt-4 flex items-center justify-end gap-4 border-t border-neutral-200 pt-3">
              <span className="eyebrow">Total Amount</span>
              <span className="text-xl font-semibold tabular-nums text-neutral-900">
                ₹{grandTotal.toFixed(2)}
              </span>
            </div>
          </div>

          <div>
            <label htmlFor="pc-description" className="label">Description</label>
            <textarea id="pc-description" name="description" value={formData.description} onChange={handleInputChange} className="textarea h-10 min-h-[2.5rem]" placeholder="Details"></textarea>
          </div>

          <div>
            <label htmlFor="pc-created-by" className="label">Created By</label>
            <input id="pc-created-by" type="text" value={user.username || 'Current User'} readOnly className="input cursor-not-allowed bg-neutral-100 text-neutral-500" />
          </div>

          <div role="group" aria-labelledby="pc-approved-by-label">
            <span id="pc-approved-by-label" className="label">Approved By</span>
            <div className="flex h-10 items-center gap-4 rounded-md border border-neutral-300 bg-white px-3">
              <label className="flex items-center text-sm">
                <input
                  type="checkbox"
                  value="Principal"
                  checked={formData.approved_by?.includes('Principal')}
                  onChange={(e) => {
                    let arr = formData.approved_by ? formData.approved_by.split(',') : [];
                    if (e.target.checked) arr.push('Principal');
                    else arr = arr.filter(a => a !== 'Principal');
                    setFormData({ ...formData, approved_by: arr.join(',') });
                  }}
                  className="mr-2"
                />
                Principal
              </label>
              <label className="flex items-center text-sm">
                <input
                  type="checkbox"
                  value="Director"
                  checked={formData.approved_by?.includes('Director')}
                  onChange={(e) => {
                    let arr = formData.approved_by ? formData.approved_by.split(',') : [];
                    if (e.target.checked) arr.push('Director');
                    else arr = arr.filter(a => a !== 'Director');
                    setFormData({ ...formData, approved_by: arr.join(',') });
                  }}
                  className="mr-2"
                />
                Director
              </label>
            </div>
          </div>

          <div>
            <label htmlFor="pc-payment-mode" className="label label-required">Payment Mode</label>
            <select id="pc-payment-mode" name="payment_mode" value={formData.payment_mode} onChange={handleInputChange} className="select" required>
              <option value="Cash">Cash</option>
              <option value="UPI">UPI</option>
            </select>
          </div>

          <div className="form-actions sm:col-span-2 lg:col-span-4">
            <button type="submit" className="btn btn-primary w-full sm:w-auto">Save Transaction</button>
          </div>

        </form>
      </section>

      {/* Accordion List */}
      <section className="card overflow-hidden print:hidden">
        <header className="card-header">
          <h2 className="section-title">Petty Cash Transactions History</h2>
        </header>

        {loading ? (
          <LoadingState label="Loading transactions..." />
        ) : error ? (
          <ErrorState title={error} />
        ) : Object.keys(groupedTransactions).length === 0 ? (
          <EmptyState title="No transactions found" description="No transactions found for the current branch and academic year." />
        ) : (
          <div className="divide-y divide-neutral-200">
            {Object.entries(groupedTransactions).map(([monthYear, txns]) => (
              <div key={monthYear} className="w-full">
                <button
                  type="button"
                  aria-expanded={!!expandedMonths[monthYear]}
                  onClick={() => toggleMonth(monthYear)}
                  className="flex w-full items-center justify-between gap-3 bg-neutral-50 px-4 py-3 text-left hover:bg-neutral-100 sm:px-5"
                >
                  <span className="font-semibold text-neutral-800">{monthYear}</span>
                  <span className="flex items-center gap-3">
                    <span className="badge badge-neutral">{txns.length} entries</span>
                    <ChevronDown className={`h-4 w-4 text-neutral-400 transition-transform ${expandedMonths[monthYear] ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </span>
                </button>

                {expandedMonths[monthYear] && (
                  <div className="p-3 sm:p-4">
                    <div className="table-wrap">
                    <table className="data-table table-stack">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Voucher Name</th>
                          <th>Type</th>
                          <th>Ledger</th>
                          <th>Paid To</th>
                          <th>Mode</th>
                          <th className="num">Amount</th>
                          <th>Status</th>
                          <th className="actions">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {txns.map(t => (
                          <tr key={t.id}>
                            <td data-label="Date" className="whitespace-nowrap">{t.transaction_date}</td>
                            <td data-label="Voucher Name" data-primary>{t.voucher_name}</td>
                            <td data-label="Type">
                              <span className={`badge ${t.voucher_type === 'Received' ? 'badge-success' : 'badge-danger'}`}>
                                {t.voucher_type}
                              </span>
                            </td>
                            <td data-label="Ledger">{t.ledger_name}</td>
                            <td data-label="Paid To">{t.paid_to || '-'}</td>
                            <td data-label="Mode">{t.payment_mode}</td>
                            <td data-label="Amount" className="num font-medium">₹{Number(t.amount).toFixed(2)}</td>
                            <td data-label="Status">
                              <span className={`badge badge-dot ${
                                t.approval_status === 'Approved' ? 'badge-success' :
                                t.approval_status === 'Rejected' ? 'badge-danger' :
                                'badge-warning'
                              }`}>
                                {t.approval_status || 'Pending'}
                              </span>
                            </td>
                            <td className="actions">
                              <button onClick={() => setSelectedReceipt(t)} className="btn btn-secondary btn-sm" title="View Details">
                                View Details
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Ledger Modal */}
      <Modal
        open={showLedgerModal}
        onClose={() => setShowLedgerModal(false)}
        title="Add New Ledger"
        footer={
          <>
            <button type="button" onClick={() => setShowLedgerModal(false)} className="btn btn-secondary">Cancel</button>
            <button type="submit" form="pc-ledger-form" className="btn btn-primary">Save Ledger</button>
          </>
        }
      >
        <form id="pc-ledger-form" onSubmit={handleCreateLedger} className="space-y-4">
          <div>
            <label htmlFor="pc-new-ledger-name" className="label label-required">Ledger Name</label>
            <input
              id="pc-new-ledger-name"
              type="text"
              value={newLedger.ledger_name}
              onChange={(e) => setNewLedger({ ...newLedger, ledger_name: e.target.value })}
              className="input"
              required
            />
          </div>
          <div>
            <label htmlFor="pc-new-ledger-type" className="label">Ledger Type</label>
            <select
              id="pc-new-ledger-type"
              value={newLedger.ledger_type}
              onChange={(e) => setNewLedger({ ...newLedger, ledger_type: e.target.value })}
              className="select"
            >
              <option value="Direct">Direct</option>
              <option value="Indirect">Indirect</option>
            </select>
          </div>
        </form>
      </Modal>

      {/* View Details Modal */}
      {selectedReceipt && (
        <div role="dialog" aria-modal="true" aria-labelledby="pc-receipt-title" className="fixed inset-0 bg-neutral-950/50 flex items-end sm:items-center justify-center z-modal sm:p-4 print:absolute print:inset-0 print:bg-white print:p-0 print:z-auto print:items-center">
          <div className="bg-white rounded-t-2xl sm:rounded-xl shadow-2xl w-full max-w-3xl max-h-[92dvh] sm:max-h-[90vh] overflow-hidden flex flex-col print:shadow-none print:max-h-none print:rounded-none">
            {/* Header */}
            <div className="border-b border-neutral-200 px-6 py-4 flex justify-between items-center text-neutral-900 print:bg-none print:bg-white print:text-black print:border-b-2 print:border-gray-800">
              <h3 id="pc-receipt-title" className="text-xl font-bold tracking-wide">Transaction Overview</h3>
              <button type="button" aria-label="Close dialog" onClick={() => setSelectedReceipt(null)} className="btn-icon print:hidden"><X className="h-5 w-5" aria-hidden="true" /></button>
            </div>

            {/* Content Body */}
            <div className="p-6 overflow-y-auto print:overflow-visible">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">

                <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100 shadow-sm hover:shadow-md transition-shadow">
                  <span className="text-blue-600 font-semibold block text-xs uppercase tracking-wider mb-1">Date</span>
                  <span className="font-bold text-gray-800 text-base">{selectedReceipt.transaction_date}</span>
                </div>

                <div className="bg-indigo-50/50 p-4 rounded-xl border border-indigo-100 shadow-sm hover:shadow-md transition-shadow">
                  <span className="text-indigo-600 font-semibold block text-xs uppercase tracking-wider mb-1">Voucher Name</span>
                  <span className="font-bold text-gray-800 text-base">{selectedReceipt.voucher_name}</span>
                </div>

                <div className="bg-gray-50 p-4 rounded-xl border shadow-sm hover:shadow-md transition-shadow flex flex-col justify-center">
                  <span className="text-gray-500 font-semibold block text-xs uppercase tracking-wider mb-1">Voucher Type</span>
                  <div>
                    <span className={`inline-block px-3 py-1 rounded-full text-xs font-bold ${selectedReceipt.voucher_type === 'Received' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                      {selectedReceipt.voucher_type}
                    </span>
                  </div>
                </div>

                <div className="bg-gray-50 p-4 rounded-xl border shadow-sm hover:shadow-md transition-shadow">
                  <span className="text-gray-500 font-semibold block text-xs uppercase tracking-wider mb-1">Ledger</span>
                  <span className="font-bold text-gray-800 text-base">{selectedReceipt.ledger_name}</span>
                </div>

                <div className="bg-gray-50 p-4 rounded-xl border shadow-sm hover:shadow-md transition-shadow">
                  <span className="text-gray-500 font-semibold block text-xs uppercase tracking-wider mb-1">Ledger Type</span>
                  <span className="font-bold text-gray-800 text-base">{selectedReceipt.ledger_type || '-'}</span>
                </div>

                <div className="bg-gray-50 p-4 rounded-xl border shadow-sm hover:shadow-md transition-shadow">
                  <span className="text-gray-500 font-semibold block text-xs uppercase tracking-wider mb-1">Paid To / Received From</span>
                  <span className="font-bold text-gray-800 text-base">{selectedReceipt.paid_to || '-'}</span>
                </div>

                <div className="bg-gray-50 p-4 rounded-xl border shadow-sm hover:shadow-md transition-shadow flex flex-col justify-center">
                  <span className="text-gray-500 font-semibold block text-xs uppercase tracking-wider mb-1">Payment Mode</span>
                  <div>
                    {selectedReceipt.payment_mode === 'Cash' ? <span className="bg-orange-100 text-orange-700 font-bold px-3 py-1 rounded-full text-xs">CASH</span> : <span className="bg-purple-100 text-purple-700 font-bold px-3 py-1 rounded-full text-xs">UPI</span>}
                  </div>
                </div>

                <div className="bg-gray-50 p-4 rounded-xl border shadow-sm hover:shadow-md transition-shadow md:col-span-2">
                  <span className="text-gray-500 font-semibold block text-xs uppercase tracking-wider mb-2">Items</span>
                  {selectedReceipt.items && selectedReceipt.items.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-gray-100 text-gray-600 border-b border-gray-200">
                          <tr>
                            <th className="px-4 py-2 font-medium">Item Name</th>
                            <th className="px-4 py-2 font-medium text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedReceipt.items.map((item, idx) => (
                            <tr key={idx} className="border-b border-gray-100 last:border-0 hover:bg-white transition-colors">
                              <td className="px-4 py-2 text-gray-800">{item.item_name}</td>
                              <td className="px-4 py-2 text-right font-medium text-gray-700">₹{Number(item.amount).toFixed(2)}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="bg-gray-50 border-t border-gray-200">
                          <tr>
                            <td className="px-4 py-2 font-bold text-gray-800 text-right uppercase text-xs tracking-wider">Total</td>
                            <td className="px-4 py-2 font-bold text-emerald-700 text-right text-base">₹{Number(selectedReceipt.amount).toFixed(2)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  ) : (
                    <span className="text-gray-500 italic">No items recorded.</span>
                  )}
                </div>

                <div className="bg-gray-50 p-4 rounded-xl border shadow-sm hover:shadow-md transition-shadow md:col-span-2">
                  <span className="text-gray-500 font-semibold block text-xs uppercase tracking-wider mb-1">Description</span>
                  <span className="font-medium text-gray-700 whitespace-pre-wrap">{selectedReceipt.description || '-'}</span>
                </div>

                <div className="bg-gray-50 p-4 rounded-xl border shadow-sm hover:shadow-md transition-shadow">
                  <span className="text-gray-500 font-semibold block text-xs uppercase tracking-wider mb-1">Created By</span>
                  <span className="font-bold text-gray-800 text-base">{selectedReceipt.created_by || '-'}</span>
                </div>

                <div className="bg-amber-50 p-4 rounded-xl border border-amber-100 shadow-sm hover:shadow-md transition-shadow">
                  <span className="text-amber-700 font-semibold block text-xs uppercase tracking-wider mb-1">Approved By</span>
                  <span className="font-bold text-amber-900 text-base">{selectedReceipt.approved_by || '-'}</span>
                </div>

                <div className="bg-gray-50 p-4 rounded-xl border shadow-sm hover:shadow-md transition-shadow md:col-span-2">
                  <span className="text-gray-500 font-semibold block text-xs uppercase tracking-wider mb-1">Academic Year</span>
                  <span className="font-bold text-gray-800 text-base">{selectedReceipt.academic_year || '-'}</span>
                </div>
              </div>

              {/* Signatures for Print */}
              <div className="hidden print:flex justify-between items-end mt-24 mb-8 px-8 w-full">
                <div className="text-center">
                  <div className="border-t-2 border-gray-800 w-48 mb-2"></div>
                  <span className="font-semibold text-gray-800">Principal Signature</span>
                </div>
                <div className="text-center">
                  <div className="border-t-2 border-gray-800 w-48 mb-2"></div>
                  <span className="font-semibold text-gray-800">Director Signature</span>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="modal-footer print:hidden">
              <button onClick={() => setSelectedReceipt(null)} className="btn btn-secondary">
                Close Details
              </button>
              <button onClick={() => window.print()} className="btn btn-primary">
                Print Receipt
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default PettyCash;
