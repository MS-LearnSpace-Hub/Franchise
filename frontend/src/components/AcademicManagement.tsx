import React from 'react';
import { Page } from '../App';
import {
    AcademicIcon,
    ChartBarIcon,
    DocumentReportIcon,
    TimeIcon,
    DashboardIcon,
    PencilIcon,
    UserIcon, 
} from './icons';
import { LauncherPage, ModuleGrid } from './ModuleLauncher';
import { useSchoolSettings } from '../hooks/useSchoolSettings';
import { useAuth } from '../contexts/AuthContext';

interface AcademicManagementProps {
    navigateTo: (page: Page) => void;
}

interface AcademicModule {
    id: string;
    name: string;
    icon: React.ReactNode;
    iconBg: string;
    iconColor: string;
    page?: Page;
    comingSoon?: boolean;
}

const HIFZ_PERMISSIONS = [
    'academics.hifz.hifz-academic',
    'academics.hifz.progress-entry',
    'academics.hifz.rewards',
    'academics.hifz.target-settings',
    'academics.hifz.reward-settings',
];

const AcademicManagement: React.FC<AcademicManagementProps> = ({ navigateTo }) => {
    // Hifz Academic is shown only for schools with Hifz switched on.
    const { hifzEnabled } = useSchoolSettings();
    const { hasPermission } = useAuth();
    const showHifz = hifzEnabled && HIFZ_PERMISSIONS.some((code) => hasPermission(code, 'read'));

    const academicModules: AcademicModule[] = [
        {
            id: 'academic',
            name: 'Academic',
            icon: <AcademicIcon className="w-8 h-8" />,
            iconBg: 'bg-blue-50',
            iconColor: 'text-blue-600',
            page: 'academics'
        },
        ...(showHifz ? [{
            id: 'hifz-academic',
            name: 'Hifz Academic',
            icon: <DocumentReportIcon className="w-8 h-8" />,
            iconBg: 'bg-emerald-50',
            iconColor: 'text-emerald-600',
            page: 'hifz-academic' as Page,
        }] : []),
        {
            id: 'classwork',
            name: 'Classwork',
            icon: <ChartBarIcon className="w-8 h-8" />,
            iconBg: 'bg-purple-50',
            iconColor: 'text-purple-600',
            comingSoon: true
        },
        {
            id: 'homework',
            name: 'Homework',
            icon: <DocumentReportIcon className="w-8 h-8" />,
            iconBg: 'bg-orange-50',
            iconColor: 'text-orange-600',
            comingSoon: true
        },
        {
            id: 'lesson-plan',
            name: 'Lesson Plan',
            icon: <PencilIcon className="w-8 h-8" />,
            iconBg: 'bg-amber-50',
            iconColor: 'text-amber-600',
            comingSoon: true
        },
        {
            id: 'time-table',
            name: 'Time Table',
            icon: <TimeIcon className="w-8 h-8" />,
            iconBg: 'bg-teal-50',
            iconColor: 'text-teal-600',
            page: 'timetable'
        },
        {
            id: 'online-exam',
            name: 'Online Exam',
            icon: <DocumentReportIcon className="w-8 h-8" />,
            iconBg: 'bg-pink-50',
            iconColor: 'text-pink-600',
            comingSoon: true
        },
        {
            id: 'academic-content',
            name: 'Academic Content',
            icon: <DashboardIcon className="w-8 h-8" />,
            iconBg: 'bg-indigo-50',
            iconColor: 'text-indigo-600',
            comingSoon: true
        },
        {
            id: 'assessment',
            name: 'Assessment',
            icon: <ChartBarIcon className="w-8 h-8" />,
            iconBg: 'bg-red-50',
            iconColor: 'text-red-600',
            comingSoon: true
        },
                {
            id: 'online-class',
            name: 'Online Class',
            icon: <UserIcon className="w-8 h-8" />,
            iconBg: 'bg-cyan-50',
            iconColor: 'text-cyan-600',
            page: 'online-class'
        },
        {
            id: 'activity-planner',
            name: 'Activity Planner',
            icon: <PencilIcon className="w-8 h-8" />,
            iconBg: 'bg-emerald-50',
            iconColor: 'text-emerald-600',
            comingSoon: true
        }
    ];

    const handleModuleClick = (module: AcademicModule) => {
        if (module.page) {
            navigateTo(module.page);
        } else if (module.comingSoon) {
            // Silent coming soon - professional apps don't use alerts
        }
    };

    return (
        <LauncherPage
            title="Academic Management"
            subtitle="Manage all academic activities and resources"
            icon={<AcademicIcon />}
        >
            <ModuleGrid
                items={academicModules.map((module) => ({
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

export default AcademicManagement;
