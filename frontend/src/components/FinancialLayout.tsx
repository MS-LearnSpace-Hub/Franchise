import React, { useState } from 'react';
import { Page } from '../App';
import { ChevronDownIcon, DashboardIcon, FinancialIcon, DocumentIcon, UserIcon, ReceiptIcon, CurrencyRupeeIcon, TimeIcon, SchoolIcon, ChartBarIcon, DiscountIcon, TrashIcon, RefreshIcon, DocumentReportIcon } from './icons';
import { useAuth } from '../contexts/AuthContext';
import { ModuleGrid } from './ModuleLauncher';

interface FinancialLayoutProps {
    children: React.ReactNode;
    currentPage: Page;
    navigateTo: (page: Page) => void;
}

const FinancialLayout: React.FC<FinancialLayoutProps> = ({ children, currentPage, navigateTo }) => {
    const [activeTab, setActiveTab] = useState<string>('Dashboard');
    const { user, hasPermission } = useAuth();
    const canAccess = (permission?: string) => {
        if (!permission) return true;
        // Several codes separated by commas: any one grants access (same rule as navigation.tsx).
        return permission.split(',').some((code) => hasPermission(code.trim(), 'read'));
    };

    const menuItems = [
        { name: 'Dashboard', page: 'fee' as Page, icon: <DashboardIcon className="w-5 h-5" />, permission: 'fees.fee.fee-dashboard' },
        {
            name: 'Fee Masters',
            id: 'feeMasters',
            icon: <FinancialIcon className="w-5 h-5" />,
            permission: 'fees.fee.fee-type', // Requires at least some fee master permission, we'll filter subItems
            subItems: [
                { name: 'Fee Type', page: 'fee-type' as Page, icon: <ReceiptIcon className="w-4 h-4" />, permission: 'fees.fee.fee-type' },
                { name: 'Fee Installments', page: 'fee-installments' as Page, icon: <TimeIcon className="w-4 h-4" />, permission: 'fees.fee.fee-installments' },
                { name: 'Assign Special Fee Type', page: 'assign-special-fee' as Page, icon: <UserIcon className="w-4 h-4" />, permission: 'fees.fee.assign-special-fee' },
                { name: 'Create Class Fee Structure', page: 'class-fee-structure' as Page, icon: <SchoolIcon className="w-4 h-4" />, permission: 'fees.fee.class-fee-structure' },
                { name: 'Update Student Fee Structure', page: 'update-student-fee-structure' as Page, icon: <UserIcon className="w-4 h-4" />, permission: 'fees.fee.update-student-fee-structure' },
                { name: 'Update Rebate Date', page: 'update-rebate-date' as Page, icon: <TimeIcon className="w-4 h-4" />, permission: 'fees.fee.update-rebate-date' },
                { name: 'Delete Fee Receipt', page: 'delete-fee-receipt' as Page, icon: <TrashIcon className="w-4 h-4" />, permission: 'fees.fee.delete-fee-receipt' },
            ]
        },
        {
            name: 'Fee Reports',
            id: 'reports',
            icon: <DocumentIcon className="w-5 h-5" />,
            permission: 'fees.fee.fee-reports',
            subItems: [
                { name: 'Standard Reports', page: 'fee-reports' as Page, icon: <ChartBarIcon className="w-4 h-4" />, permission: 'fees.fee.fee-report-components' },
                { name: 'Fee Concession Report', page: 'fee-concession-report' as Page, icon: <DiscountIcon className="w-4 h-4" />, permission: 'fees.fee.fee-concession-report' },
                { name: 'Deleted Receipts', page: 'deleted-receipts' as Page, icon: <TrashIcon className="w-4 h-4" />, permission: 'fees.fee.deleted-receipts' },
                { name: 'Adjust Fee Report', page: 'adjust-fee-report' as Page, icon: <RefreshIcon className="w-4 h-4" />, permission: 'fees.fee.adjust-fee-report' },
                { name: 'Petty-Cash Report', page: 'petty-cash-report' as Page, icon: <DocumentReportIcon className="w-4 h-4" />, permission: 'fees.fee.petty-cash-report' },
            ]
        },
        {
            name: 'Cash Management',
            id: 'cash-management',
            icon: <FinancialIcon className="w-5 h-5" />,
            subItems: [
                { name: 'Petty Cash Entry', page: 'petty-cash' as Page, icon: <ReceiptIcon className="w-4 h-4" />, permission: 'fees.fee.petty-cash' },
                { name: 'Cash Remittance Deposit', page: 'remittance-deposit' as Page, icon: <ReceiptIcon className="w-4 h-4" />, permission: 'fees.fee.remittance-deposit' },
                { name: 'Remittance Approvals', page: 'remittance-approvals' as Page, icon: <DocumentReportIcon className="w-4 h-4" />, permission: 'fees.fee.remittance-approvals' },
                { name: 'Fund Allocation', page: 'fund-allocation' as Page, icon: <DocumentIcon className="w-4 h-4" />, permission: 'fees.fee.petty-cash-fund-allocation' },
                { name: 'Month Wise Ledger', page: 'month-wise-ledger' as Page, icon: <ChartBarIcon className="w-4 h-4" />, permission: 'fees.fee.petty-cash-monthly-expenses' },
                { name: 'Petty Cash Approval', page: 'petty-cash-approval' as Page, icon: <DocumentReportIcon className="w-4 h-4" />, permission: 'fees.fee.petty-cash-approval' },
                { name: 'Reconciliation Dashboard', page: 'reconciliation-dashboard' as Page, icon: <ChartBarIcon className="w-4 h-4" />, permission: 'fees.fee.reconciliation-dashboard' },
                { name: 'Fee Reconciliation Audit', page: 'fee-reconciliation-audit' as Page, icon: <DocumentReportIcon className="w-4 h-4" />, permission: 'fees.fee.fee-reconciliation-audit' },
            ]
        },
        {
            name: 'Concessions',
            id: 'concessions',
            icon: <UserIcon className="w-5 h-5" />,
            permission: 'fees.fee.concession-master,fees.fee.concession-approval',
            subItems: [
                { name: 'Concession Template', page: 'concession-master' as Page, icon: <DocumentIcon className="w-4 h-4" />, permission: 'fees.fee.concession-master' },
                { name: 'Set Student Concession', page: 'student-concession' as Page, icon: <UserIcon className="w-4 h-4" />, permission: 'administration.student.student-concession' },
                { name: 'Approve Concession', page: 'approve-concession' as Page, icon: <DocumentReportIcon className="w-4 h-4" />, permission: 'fees.fee.concession-approval' },
            ]
        }
    ];

    const activeMenu = menuItems.find(item => item.name === activeTab);

    // When inside an actual component page, hide the Financial Header completely
    if (currentPage !== 'fee') {
        return (
            <div className="flex h-full flex-col overflow-hidden">
                <div key={currentPage} className="relative flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-6">
                    {children}
                </div>
            </div>
        );
    }

    const visibleTabs = menuItems.filter((item) => {
        if (!canAccess(item.permission)) {
            return false;
        }
        // Filter subItems to check if the main tab should still be visible
        const visibleSubItems = item.subItems?.filter(sub => canAccess(sub.permission));
        if (item.subItems && (!visibleSubItems || visibleSubItems.length === 0)) {
            return false; // Hide parent if all sub-modules are restricted
        }
        return true;
    });

    return (
        <div className="flex h-full flex-col overflow-hidden">
            {/* Financial Header */}
            <div className="relative z-20 shrink-0 border-b border-neutral-200 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3 pt-4 sm:px-6">
                    <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-lg font-semibold text-primary-700" aria-hidden="true">₹</span>
                        <div className="min-w-0">
                            <h1 className="page-title truncate">Financial Administration</h1>
                            <p className="page-subtitle hidden sm:block">Fees, reports, concessions and cash management</p>
                        </div>
                    </div>
                    <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => navigateTo('take-fee')}
                    >
                        Collect Fee
                    </button>
                </div>

                {/* Main Navigation Tabs */}
                <div role="tablist" aria-label="Financial sections" className="tabs border-b-0 px-2 sm:px-4">
                    {visibleTabs.map((item, idx) => {
                        const isActive = activeTab === item.name;

                        return (
                            <button
                                key={idx}
                                type="button"
                                role="tab"
                                aria-selected={isActive}
                                onClick={() => {
                                    if (item.subItems && item.subItems.length > 0) {
                                        setActiveTab(item.name);
                                    } else if (item.page) {
                                        navigateTo(item.page as Page);
                                    }
                                }}
                                className="tab"
                            >
                                <span className={`[&>svg]:h-4 [&>svg]:w-4 ${isActive ? 'text-primary-600' : 'text-neutral-400'}`} aria-hidden="true">
                                    {item.icon}
                                </span>
                                {item.name}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Content */}
            <div className="relative flex-1 overflow-y-auto p-3 sm:p-6">
                {activeTab === 'Dashboard' ? (
                    children
                ) : (
                    <div className="mx-auto max-w-[1600px]">
                        <h2 className="section-title mb-3 flex items-center gap-2">
                            <span className="text-primary-600 [&>svg]:h-5 [&>svg]:w-5" aria-hidden="true">{activeMenu?.icon}</span>
                            {activeTab} Modules
                        </h2>
                        <ModuleGrid
                            items={(activeMenu?.subItems ?? []).filter(sub => canAccess(sub.permission)).map((sub) => ({
                                id: sub.page,
                                name: sub.name,
                                icon: sub.icon,
                                onClick: () => navigateTo(sub.page),
                            }))}
                        />
                    </div>
                )}
            </div>
        </div>
    );
};

export default FinancialLayout;
