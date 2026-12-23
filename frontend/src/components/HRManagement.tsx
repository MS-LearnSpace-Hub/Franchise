import React, { useState } from 'react';
import { Page } from '../App';
import { useAuth } from '../contexts/AuthContext';
import { ModuleGrid } from './ModuleLauncher';
import { UserIcon, HomeIcon, TimeIcon, DocumentIcon, DashboardIcon, ChartBarIcon } from './icons';

interface HRManagementProps {
    navigateTo?: (page: Page) => void;
}

type MainCategory = 'hr_master' | 'employee_details' | 'attendance' | null;

const HRManagement: React.FC<HRManagementProps> = ({ navigateTo }) => {
    const { user, hasPermission } = useAuth();
    const [activeCategory, setActiveCategory] = useState<MainCategory>(null);

    const canAccess = (permission?: string) => {
        if (!permission) return true;
        return hasPermission(permission, 'read');
    };

    const categories = [
        {
            id: 'hr_master' as MainCategory,
            name: 'HR Master',
            icon: <DocumentIcon className="w-8 h-8" />,
            iconBg: 'bg-blue-50',
            iconColor: 'text-blue-600',
        },
        {
            id: 'employee_details' as MainCategory,
            name: 'Employee Details',
            icon: <UserIcon className="w-8 h-8" />,
            iconBg: 'bg-emerald-50',
            iconColor: 'text-emerald-600',
        },
        {
            id: 'attendance' as MainCategory,
            name: 'Attendance',
            icon: <ChartBarIcon className="w-8 h-8" />,
            iconBg: 'bg-orange-50',
            iconColor: 'text-orange-600',
        }
    ];

    const hrModules = [
        {
            id: 'departments',
            name: 'Departments',
            icon: <HomeIcon className="w-8 h-8" />,
            iconBg: 'bg-blue-50',
            iconColor: 'text-blue-600',
            page: 'hr-departments' as Page,
            permission: 'hr.hr.departments',
            category: 'hr_master'
        },
        {
            id: 'staff-categories',
            name: 'Staff Categories',
            icon: <DocumentIcon className="w-8 h-8" />,
            iconBg: 'bg-pink-50',
            iconColor: 'text-pink-600',
            page: 'hr-staff-categories' as Page,
            permission: 'hr.hr.staff-categories',
            category: 'hr_master'
        },
        {
            id: 'staff-document-types',
            name: 'Document Types',
            icon: <DocumentIcon className="w-8 h-8" />,
            iconBg: 'bg-indigo-50',
            iconColor: 'text-indigo-600',
            page: 'hr-staff-document-types' as Page,
            permission: 'hr.hr.staff-document-types',
            category: 'hr_master'
        },
        {
            id: 'staff-statuses',
            name: 'Staff Statuses',
            icon: <DocumentIcon className="w-8 h-8" />,
            iconBg: 'bg-purple-50',
            iconColor: 'text-purple-600',
            page: 'hr-staff-statuses' as Page,
            permission: 'hr.hr.staff-statuses',
            category: 'hr_master'
        },
        {
            id: 'designations',
            name: 'Designations',
            icon: <UserIcon className="w-8 h-8" />,
            iconBg: 'bg-indigo-50',
            iconColor: 'text-indigo-600',
            page: 'hr-designations' as Page,
            permission: 'hr.hr.designations',
            category: 'hr_master'
        },
        {
            id: 'shifts',
            name: 'Shifts',
            icon: <TimeIcon className="w-8 h-8" />,
            iconBg: 'bg-orange-50',
            iconColor: 'text-orange-600',
            page: 'hr-shifts' as Page,
            permission: 'hr.hr.shifts',
            category: 'hr_master'
        },
        {
            id: 'staff-master',
            name: 'Staff Master',
            icon: <UserIcon className="w-8 h-8" />,
            iconBg: 'bg-emerald-50',
            iconColor: 'text-emerald-600',
            page: 'hr-staff-master' as Page,
            permission: 'hr.hr.staff-master',
            category: 'employee_details'
        },
        {
            id: 'staff-profile-list',
            name: 'Staff Profile',
            icon: <UserIcon className="w-8 h-8" />,
            iconBg: 'bg-teal-50',
            iconColor: 'text-teal-600',
            page: hasPermission('hr.hr.staff-master', 'read') ? 'hr-staff-profile-list' as Page : 'staff-profile' as Page,
            permission: 'hr.hr.staff-profile',
            category: 'employee_details'
        },
        {
            id: 'staff-update-list',
            name: 'Staff Update',
            icon: <UserIcon className="w-8 h-8" />,
            iconBg: 'bg-amber-50',
            iconColor: 'text-amber-600',
            page: 'hr-staff-update-list' as Page,
            permission: 'hr.hr.staff-update',
            category: 'employee_details'
        },

        {
            id: 'attendance-summary',
            name: 'Attendance Summary',
            icon: <ChartBarIcon className="w-8 h-8" />,
            iconBg: 'bg-slate-50',
            iconColor: 'text-slate-600',
            page: 'hr-attendance-summary' as Page,
            permission: 'hr.attendance.summary',
            category: 'attendance'
        },
        {
            id: 'punch-log',
            name: 'Punch Log',
            icon: <TimeIcon className="w-8 h-8" />,
            iconBg: 'bg-slate-50',
            iconColor: 'text-slate-600',
            page: 'hr-punch-log' as Page,
            permission: 'hr.attendance.punch-log',
            category: 'attendance',
            comingSoon: true
        }
    ];

    const visibleModules = hrModules.filter(module => 
        module.category === activeCategory && canAccess(module.permission)
    );

    const activeCategoryName = categories.find((category) => category.id === activeCategory)?.name;

    return (
        <div>
            {activeCategory && (
                <div className="mb-4 flex items-center gap-3">
                    <button
                        type="button"
                        onClick={() => setActiveCategory(null)}
                        className="btn btn-secondary btn-sm"
                    >
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                        </svg>
                        Back to Categories
                    </button>
                    {activeCategoryName && <h2 className="section-title">{activeCategoryName}</h2>}
                </div>
            )}

            {!activeCategory ? (
                <ModuleGrid
                    items={categories.map((category) => ({
                        id: category.id as string,
                        name: category.name,
                        icon: category.icon,
                        iconBg: category.iconBg,
                        iconColor: category.iconColor,
                        onClick: () => setActiveCategory(category.id),
                    }))}
                />
            ) : (
                <ModuleGrid
                    items={visibleModules.map((module) => ({
                        id: module.id,
                        name: module.name,
                        icon: module.icon,
                        iconBg: module.iconBg,
                        iconColor: module.iconColor,
                        comingSoon: module.comingSoon,
                        onClick: () => {
                            if (!module.comingSoon && navigateTo && module.page) {
                                navigateTo(module.page);
                            }
                        },
                    }))}
                />
            )}
        </div>
    );
};

export default HRManagement;
