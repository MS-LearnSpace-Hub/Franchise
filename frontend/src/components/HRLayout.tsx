import React, { useState } from 'react';
import { Page } from '../App';
import { 
    DashboardIcon, 
    UserIcon, 
    TimeIcon, 
    DocumentIcon,
    HomeIcon,
    ChartBarIcon
} from './icons';
import { useAuth } from '../contexts/AuthContext';

interface HRLayoutProps {
    children: React.ReactNode;
    currentPage: Page;
    navigateTo: (page: Page) => void;
}

const HRLayout: React.FC<HRLayoutProps> = ({ children, currentPage, navigateTo }) => {
    const [activeTab, setActiveTab] = useState<string>('Dashboard');
    const { hasPermission } = useAuth();
    
    const canAccess = (permission?: string) => {
        if (!permission) return true;
        return hasPermission(permission, 'read');
    };

    const menuItems = [
        { 
            name: 'Dashboard', 
            page: 'hr-management' as Page, 
            icon: <DashboardIcon className="w-5 h-5" />, 
            permission: 'hr.hr.hr-management' 
        },
        {
            name: 'HR Masters',
            id: 'hrMasters',
            icon: <DocumentIcon className="w-5 h-5" />,
            permission: 'hr.hr.departments', // Base permission
            subItems: [
                { name: 'Departments',      page: 'hr-departments'      as Page, icon: <HomeIcon className="w-4 h-4" />,  permission: 'hr.hr.departments' },
                { name: 'Designations',     page: 'hr-designations'     as Page, icon: <UserIcon className="w-4 h-4" />,  permission: 'hr.hr.designations' },
                { name: 'Shifts',           page: 'hr-shifts'           as Page, icon: <TimeIcon className="w-4 h-4" />,  permission: 'hr.hr.shifts' },
                { name: 'Staff Categories', page: 'hr-staff-categories' as Page, icon: <DocumentIcon className="w-4 h-4" />, permission: 'hr.hr.staff-categories' },
                { name: 'Staff Statuses',   page: 'hr-staff-statuses'   as Page, icon: <DocumentIcon className="w-4 h-4" />, permission: 'hr.hr.staff-statuses' },
            ]
        },
        {
            name: 'Staff Directory',
            id: 'staffDirectory',
            page: 'hr-staff-directory' as Page,
            icon: <UserIcon className="w-5 h-5" />,
            permission: 'hr.hr.staff-directory', // Or whatever general view permission you have
        },
        {
            name: 'Staff Master',
            id: 'staffMaster',
            page: 'hr-staff-master' as Page,
            icon: <DocumentIcon className="w-5 h-5" />,
            permission: 'hr.hr.staff-master',
        },
        {
            name: 'My Profile',
            id: 'myStaffProfile',
            page: 'staff-profile' as Page,
            icon: <UserIcon className="w-5 h-5" />,
            permission: 'hr.hr.staff-profile',
        },

        {
            name: 'Attendance',
            id: 'attendance',
            icon: <ChartBarIcon className="w-5 h-5" />,
            subItems: [
                { name: 'Attendance Summary', page: 'hr-attendance-summary' as Page, icon: <ChartBarIcon className="w-4 h-4" />, permission: 'hr.attendance.summary' },
                { name: 'Punch Log', page: 'hr-punch-log' as Page, icon: <TimeIcon className="w-4 h-4" />, permission: 'hr.attendance.punch-log' },
            ]
        }
    ];

    const activeMenu = menuItems.find(item => 
        item.page === currentPage || 
        (item.subItems && item.subItems.some(sub => sub.page === currentPage))
    ) || menuItems[0];

    const handleTabClick = (item: typeof menuItems[0]) => {
        if (item.page) {
            navigateTo(item.page);
        } else if (item.subItems && item.subItems.length > 0) {
            const firstAccessible = item.subItems.find(sub => canAccess(sub.permission));
            if (firstAccessible) {
                navigateTo(firstAccessible.page);
            }
        }
    };

    const visibleSubItems = (activeMenu.subItems ?? []).filter((sub) => canAccess(sub.permission));

    return (
        <div className="flex h-full flex-col overflow-hidden">
            {/* HR Header */}
            <div className="relative z-20 shrink-0 border-b border-neutral-200 bg-white">
                <div className="flex items-center gap-3 px-4 py-3 sm:px-6">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-50 text-accent-700" aria-hidden="true">
                        <UserIcon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                        <h1 className="page-title truncate">HR &amp; Staff Management</h1>
                    </div>
                </div>

                {/* Sub-navigation Menu for Active Tab */}
                {visibleSubItems.length > 0 && (
                    <div role="tablist" aria-label={`${activeMenu.name} pages`} className="tabs border-b-0 px-2 sm:px-4">
                        {visibleSubItems.map(sub => (
                            <button
                                key={sub.name}
                                type="button"
                                role="tab"
                                aria-selected={currentPage === sub.page}
                                onClick={() => navigateTo(sub.page)}
                                className="tab"
                            >
                                <span className="[&>svg]:h-4 [&>svg]:w-4" aria-hidden="true">{sub.icon}</span>
                                <span>{sub.name}</span>
                            </button>
                        ))}
                    </div>
                )}
            </div>

            <div className="relative flex-1 overflow-hidden">
                <div key={currentPage} className="absolute inset-0 overflow-y-auto overflow-x-hidden p-3 sm:p-6">
                    {children}
                </div>
            </div>
        </div>
    );
};

export default HRLayout;
