import React from 'react';
import { Page } from '../App';
import {
    TimeIcon,
    DocumentReportIcon,
    DownloadIcon,
    SearchIcon,
    HomeIcon,
    UserIcon,
    ChartBarIcon,
    DashboardIcon,
    SetupIcon,
    HeadphoneIcon,
} from './icons';
import { useAuth } from '../contexts/AuthContext';
import { LauncherPage, ModuleGrid } from './ModuleLauncher';

interface AdministrationProps {
    navigateTo: (page: Page) => void;
}

interface AdministrationModule {
    id: string;
    name: string;
    icon: React.ReactNode;
    iconBg: string;
    iconColor: string;
    page?: Page;
    comingSoon?: boolean;
    permission?: string | string[];
}

const Administration: React.FC<AdministrationProps> = ({ navigateTo }) => {
    const { hasPermission } = useAuth();

    const administrationModules: AdministrationModule[] = [
        {
            id: 'calendar',
            name: 'Calendar',
            icon: <TimeIcon className="w-8 h-8" />,
            iconBg: 'bg-blue-50',
            iconColor: 'text-blue-600',
            comingSoon: true
        },
        {
            id: 'document',
            name: 'Document',
            icon: <DocumentReportIcon className="w-8 h-8" />,
            iconBg: 'bg-slate-50',
            iconColor: 'text-slate-600',
            comingSoon: false,
            page: 'document-management',
            permission: 'documents.documents.document-management',
        },
        {
            id: 'download',
            name: 'Download',
            icon: <DownloadIcon className="w-8 h-8" />,
            iconBg: 'bg-green-50',
            iconColor: 'text-green-600',
            comingSoon: true
        },
        {
            id: 'inquiry',
            name: 'Inquiry',
            icon: <SearchIcon className="w-8 h-8" />,
            iconBg: 'bg-amber-50',
            iconColor: 'text-amber-600',
            comingSoon: true
        },
        {
            id: 'hostel',
            name: 'Hostel',
            icon: <HomeIcon className="w-8 h-8" />,
            iconBg: 'bg-purple-50',
            iconColor: 'text-purple-600',
            comingSoon: true
        },
        {
            id: 'leave',
            name: 'Leave',
            icon: <TimeIcon className="w-8 h-8" />,
            iconBg: 'bg-orange-50',
            iconColor: 'text-orange-600',
            comingSoon: true
        },
        {
            id: 'library',
            name: 'Library',
            icon: <DocumentReportIcon className="w-8 h-8" />,
            iconBg: 'bg-pink-50',
            iconColor: 'text-pink-600',
            comingSoon: true
        },
        {
            id: 'student-attendance',
            name: 'Student Attendance',
            icon: <ChartBarIcon className="w-8 h-8" />,
            iconBg: 'bg-teal-50',
            iconColor: 'text-teal-600',
            page: 'student-attendance',
            permission: 'attendance.attendance.student-attendance',
        },
        {
            id: 'student',
            name: 'Student',
            icon: <UserIcon className="w-8 h-8" />,
            iconBg: 'bg-indigo-50',
            iconColor: 'text-indigo-600',
            page: 'student-administration',
            permission: 'administration.student.student-administration',
        },
        {
            id: 'summary',
            name: 'Summary',
            icon: <DashboardIcon className="w-8 h-8" />,
            iconBg: 'bg-cyan-50',
            iconColor: 'text-cyan-600',
            comingSoon: true
        },
        {
            id: 'attendance-staff',
            name: 'Attendance(Stf)',
            icon: <UserIcon className="w-8 h-8" />,
            iconBg: 'bg-red-50',
            iconColor: 'text-red-600',
            comingSoon: true
        },
        {
            id: 'team',
            name: 'Team',
            icon: <UserIcon className="w-8 h-8" />,
            iconBg: 'bg-violet-50',
            iconColor: 'text-violet-600',
            comingSoon: true
        },
        {
            id: 'transport',
            name: 'Transport',
            icon: <HomeIcon className="w-8 h-8" />,
            iconBg: 'bg-yellow-50',
            iconColor: 'text-yellow-600',
            comingSoon: true
        },
        {
            id: 'alumni',
            name: 'Alumni',
            icon: <UserIcon className="w-8 h-8" />,
            iconBg: 'bg-lime-50',
            iconColor: 'text-lime-600',
            comingSoon: true
        },
        {
            id: 'post-jobs',
            name: 'Post Jobs',
            icon: <DocumentReportIcon className="w-8 h-8" />,
            iconBg: 'bg-fuchsia-50',
            iconColor: 'text-fuchsia-600',
            comingSoon: true
        },
        {
            id: 'survey',
            name: 'Survey',
            icon: <ChartBarIcon className="w-8 h-8" />,
            iconBg: 'bg-rose-50',
            iconColor: 'text-rose-600',
            comingSoon: true
        },
        {
            id: 'helpdesk',
            name: 'Helpdesk',
            icon: <HeadphoneIcon className="w-8 h-8" />,
            iconBg: 'bg-sky-50',
            iconColor: 'text-sky-600',
            comingSoon: true
        },
        {
            id: 'sms-center',
            name: 'SMS Center',
            icon: <DocumentReportIcon className="w-8 h-8" />,
            iconBg: 'bg-orange-50',
            iconColor: 'text-orange-600',
            page: 'sms-center',
            permission: 'administration.sms.sms-center',
        }
    ];

    const handleModuleClick = (module: AdministrationModule) => {
        if (module.page) {
            navigateTo(module.page);
        }
    };

    const visibleModules = administrationModules
        .filter(module => {
            if (!module.permission) return true;
            if (Array.isArray(module.permission)) {
                return module.permission.some(p => hasPermission(p, 'read'));
            }
            return hasPermission(module.permission, 'read');
        })
        .sort((a, b) => {
            if (a.comingSoon === b.comingSoon) return 0;
            return a.comingSoon ? 1 : -1;
        });

    return (
        <LauncherPage
            title="Administration"
            subtitle="Take control of your school operations"
            icon={<SetupIcon />}
        >
            <ModuleGrid
                items={visibleModules.map((module) => ({
                    id: module.id,
                    name: module.name,
                    icon: module.icon,
                    iconBg: module.iconBg,
                    iconColor: module.iconColor,
                    comingSoon: module.comingSoon,
                    onClick: () => handleModuleClick(module),
                }))}
            />
        </LauncherPage>
    );
};

export default Administration;
