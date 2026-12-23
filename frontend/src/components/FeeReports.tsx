import React, { useState } from 'react';
import {
    TodayCollection,
    DailyReport,
    MonthlyReport,
    ClassWiseReport,
    InstallmentWiseReport,
    DueReport,
    LateFeeDueReport,
    SearchStudentReport
} from './FeeReportComponents';
import FeeDueReports from './FeeDueReports';
import FeeConsolidatedReport from './FeeConsolidatedReport';
import FeeReceipt from './FeeReceipt';
import api from '../api';
import { LoadingState, notify } from '../ui';
import { useAuth } from '../contexts/AuthContext';

const FeeReports: React.FC = () => {
    const { hasPermission } = useAuth();
    const [activeTab, setActiveTab] = useState('today');
    const [receiptData, setReceiptData] = useState<any>(null);
    const [loadingReceipt, setLoadingReceipt] = useState(false);
    const [error, setError] = useState('');

    const handleViewReceipt = async (receiptNo: string, studentIdParam?: number) => {
        try {
            setLoadingReceipt(true);
            setError('');

            // 1. Fetch the raw receipt data (flat list of payments)
            const res = await api.get(`/reports/fees/receipt/${encodeURIComponent(receiptNo)}`, {
                params: typeof studentIdParam === 'number' ? { student_id: studentIdParam } : undefined,
            });
            const payments = res.data.items || [];

            if (payments.length === 0) {
                notify("No items found in this receipt.", 'warning');
                return;
            }

            const studentId = payments[0].student_id;

            // 2. Fetch Student Installments to get SR mapping (Critical for grouping)
            // We need this to know that "April Fee" is SR 1, "May Fee" is SR 2, etc.
            let installments = [];
            try {
                // Determine branch from local storage or cached student data if possible. 
                // For reports, we might not know the student's current branch easily if they transferred.
                // However, the payment record has branch info.
                const branch = payments[0].branch || 'All';
                const branchParam = branch === "All Branches" || branch === "All" ? "All" : branch;

                const instRes = await api.get(`/fees/student-details/${studentId}?branch=${branchParam}`);
                installments = instRes.data.installments || [];
            } catch (instErr) {
                console.error("Failed to fetch student installments for grouping:", instErr);
                // Fallback: Code will run with SR=0 and result in individual lines (safe degradation)
            }

            // 3. Enrich Payments with SR
            const enrichedPayments = payments.map((p: any) => {
                // Match by title (flexible match for "March" vs "March Fee")
                const match = installments.find((i: any) => i.title === p.installment || i.title === `${p.installment} Fee`);
                const paid = parseFloat(p.amount_paid || 0);
                const due = parseFloat(p.due_amount || 0);
                const concession = parseFloat(p.concession_amount || 0);
                const gross = parseFloat(p.previous_due || 0) || (paid + due + concession) || parseFloat(p.gross_amount || 0);
                return {
                    ...p,
                    sr: match ? match.sr : 0,
                    amount: gross,
                    gross_amount: gross,
                    amount_paid: paid,
                    paid: paid,
                    due_amount: due,
                    due: due,
                    concession_amount: concession,
                    concession: concession
                };
            });

            // 4. Group Items
            const groupedItems = groupInstallments(enrichedPayments);

            // 5. Calculate Totals based on the raw payments to ensure accuracy
            const totalPaid = payments.reduce((sum: number, p: any) => sum + parseFloat(p.amount_paid || 0), 0);
            const totalConcession = payments.reduce((sum: number, p: any) => sum + parseFloat(p.concession_amount || 0), 0);
            const totalDue = payments.reduce((sum: number, p: any) => sum + parseFloat(p.due_amount || 0), 0);
            const totalGross = payments.reduce(
                (sum: number, p: any) =>
                    sum +
                    (parseFloat(p.previous_due || 0) ||
                        parseFloat(p.amount_paid || 0) +
                            parseFloat(p.due_amount || 0) +
                            parseFloat(p.concession_amount || 0) ||
                        parseFloat(p.gross_amount || 0)),
                0
            );

            // 6. Construct Receipt Data object
            const formattedData = {
                studentName: res.data.studentName || payments[0]?.name, // Prefer API root property
                fatherName: res.data.fatherName || payments[0]?.fatherName,
                fatherPhone: res.data.fatherPhone || payments[0]?.fatherPhone,
                admissionNo: res.data.admissionNo || payments[0]?.admNo,
                branch: res.data.branch || payments[0]?.branch,
                className: res.data.className || payments[0]?.class,
                receiptNo: receiptNo,
                paymentDate: res.data.paymentDate || payments[0]?.payment_date,
                paymentMode: res.data.paymentMode || payments[0]?.mode,
                paymentNote: res.data.paymentNote || "",
                items: groupedItems.map((g, i) => ({
                    title: g.title,
                    amount: g.amount,
                    payable: g.amount,
                    amount_paid: g.amount_paid !== undefined ? g.amount_paid : g.paid || 0,
                    paid: g.amount_paid !== undefined ? g.amount_paid : g.paid || 0,
                    due_amount: g.due_amount !== undefined ? g.due_amount : g.due || 0,
                    due: g.due_amount !== undefined ? g.due_amount : g.due || 0
                })),
                amount: totalGross,
                concession: totalConcession,
                payable: totalGross - totalConcession,
                paid: totalPaid,
                due: totalDue
            };

            setReceiptData(formattedData);
        } catch (err: any) {
            console.error(err);
            notify(err.response
                ? (err.response.data?.error || 'Failed to load receipt')
                : 'Could not reach the server. Check your connection and try again.', 'error');
        } finally {
            setLoadingReceipt(false);
        }
    };

    const tabs = [
        { id: 'today', label: "Today's Collection" },
        { id: 'daily', label: 'Daily Report' },
        { id: 'monthly', label: 'Monthly Report' },
        { id: 'class', label: 'Class Wise' },
        { id: 'installment', label: 'Installment Wise' },
        { id: 'due', label: 'Due Report' },
        ...(hasPermission('fees.fee.standard-due-report', 'read') ? [{ id: 'standard-due', label: 'Standard Due' }] : []),
        { id: 'late-due', label: 'Late Fee Due' },
        { id: 'search', label: 'Search Student' },
        ...(hasPermission('fees.fee.consolidated-fee-report', 'read') ? [{ id: 'consolidate', label: 'Consolidated' }] : []),
    ];

    return (
        <div className="space-y-4">
            <div className="page-header">
                <div className="flex min-w-0 items-center gap-3">
                    <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700 sm:flex" aria-hidden="true">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                    </span>
                    <div className="min-w-0">
                        <h1 className="page-title truncate">Fee Reports</h1>
                        <p className="page-subtitle">Collections, dues and student-wise fee history</p>
                    </div>
                </div>
            </div>

            {/* Tabs */}
            <div className="tabs" role="tablist" aria-label="Fee reports">
                {tabs.map(tab => (
                    <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={activeTab === tab.id}
                        onClick={() => setActiveTab(tab.id)}
                        className="tab"
                    >
                        {tab.label}
                    </button>
                ))}
            </div>

            {/* Content */}
            <div className="card min-h-[400px]">
                {activeTab === 'today' && <TodayCollection onViewReceipt={handleViewReceipt} />}
                {activeTab === 'daily' && <DailyReport onViewReceipt={handleViewReceipt} />}
                {activeTab === 'monthly' && <MonthlyReport onViewReceipt={handleViewReceipt} />}
                {activeTab === 'class' && <ClassWiseReport onViewReceipt={handleViewReceipt} />}
                {activeTab === 'installment' && <InstallmentWiseReport onViewReceipt={handleViewReceipt} />}
                {activeTab === 'due' && <DueReport />}
                {activeTab === 'standard-due' && <FeeDueReports />}
                {activeTab === 'consolidate' && <FeeConsolidatedReport onViewReceipt={handleViewReceipt} />}
                {activeTab === 'late-due' && <LateFeeDueReport />}
                {activeTab === 'search' && <SearchStudentReport onViewReceipt={handleViewReceipt} />}
            </div>

            {/* Receipt Modal */}
            {loadingReceipt && (
                <div className="modal-overlay !items-center p-4">
                    <div className="card">
                        <LoadingState label="Loading Receipt..." className="!py-6" />
                    </div>
                </div>
            )}

            {receiptData && (
                <FeeReceipt
                    receiptData={receiptData}
                    onClose={() => setReceiptData(null)}
                />
            )}
        </div>
    );
};

// --- Helper Functions (Duplicated from TakeFee.tsx for consistency) ---

const groupInstallments = (items: any[]) => {
    const installmentFees = items.filter(i => i.installment && i.installment !== "One-Time" && i.installment !== "None");
    const otherFees = items.filter(i => !i.installment || i.installment === "One-Time" || i.installment === "None");

    const groups: any[] = [];
    const byType: Record<string, any[]> = {};

    installmentFees.forEach(i => {
        const type = i.fee_type || "Tuition Fee";
        if (!byType[type]) byType[type] = [];
        byType[type].push(i);
    });

    Object.keys(byType).forEach(type => {
        // Sort by sr
        const sorted = byType[type].sort((a, b) => (a.sr || 0) - (b.sr || 0));
        if (sorted.length === 0) return;

        let currentGroup = [sorted[0]];
        for (let i = 1; i < sorted.length; i++) {
            const prev = currentGroup[currentGroup.length - 1];
            const curr = sorted[i];
            const prevSr = prev.sr || 0;
            const currSr = curr.sr || 0;

            if (prevSr > 0 && currSr > 0 && currSr === prevSr + 1) {
                currentGroup.push(curr);
            } else {
                groups.push(createGroupedItem(type, currentGroup));
                currentGroup = [curr];
            }
        }
        if (currentGroup.length > 0) {
            groups.push(createGroupedItem(type, currentGroup));
        }
    });

    otherFees.forEach(f => {
        const paid = parseFloat(f.amount_paid || f.paid || 0);
        const due = parseFloat(f.due_amount || f.due || 0);
        const concession = parseFloat(f.concession_amount || f.concession || 0);
        const gross = parseFloat(f.gross_amount || f.amount || 0) || (paid + due + concession);
        groups.push({
            title: f.fee_type === "General" ? "One-Time Fee" : f.fee_type,
            amount: gross,
            amount_paid: paid,
            paid: paid,
            concession: concession,
            payable: gross,
            due_amount: due,
            due: due,
            originalItems: [f]
        });
    });

    return groups;
};

const createGroupedItem = (type: string, items: any[]) => {
    const start = (items[0].installment || items[0].title || "").replace(" Fee", "");
    const end = (items[items.length - 1].installment || items[items.length - 1].title || "").replace(" Fee", "");

    let title = `${type} - ${start} Fee`;
    if (items.length > 1) {
        title = `Payment for ${start} Fee to ${end} Fee`;
    }

    const totalPaid = items.reduce((sum: number, i: any) => sum + parseFloat(i.amount_paid || i.paid || 0), 0);
    const totalConcession = items.reduce((sum: number, i: any) => sum + parseFloat(i.concession_amount || i.concession || 0), 0);
    const totalDue = items.reduce((sum: number, i: any) => sum + parseFloat(i.due_amount || i.due || 0), 0);
    const totalGross = items.reduce((sum: number, i: any) => sum + parseFloat(i.gross_amount || i.amount || 0), 0) || (totalPaid + totalDue + totalConcession);

    return {
        title,
        amount: totalGross,
        amount_paid: totalPaid,
        paid: totalPaid,
        concession: totalConcession,
        payable: totalGross,
        due_amount: totalDue,
        due: totalDue,
        originalItems: items
    };
};

export default FeeReports;
