import React from 'react';
import { Page } from '../App';
import {
    UserIcon,
    ControlPanelIcon,
    BuildingOfficeIcon,
    ShieldCheckIcon,
} from './icons';
import { useAuth } from '../contexts/AuthContext';
import { LauncherPage, ModuleGrid } from './ModuleLauncher';

interface ControlPanelProps {
    navigateTo: (page: Page) => void;
}

interface ControlPanelModule {
    id: string;
    name: string;
    icon: React.ReactNode;
    iconBg: string;
    iconColor: string;
    page: Page;
    permission?: string;
}

const ControlPanel: React.FC<ControlPanelProps> = ({ navigateTo }) => {
    const { hasPermission } = useAuth();

    const modules: ControlPanelModule[] = [
        {
            id: 'user-management',
            name: 'User Management',
            icon: <UserIcon className="w-8 h-8" />,
            iconBg: 'bg-blue-50',
            iconColor: 'text-blue-600',
            page: 'user-management',
            permission: 'system.users.management',
        },
        {
            id: 'role-permissions',
            name: 'Role Permissions',
            icon: <ShieldCheckIcon className="w-8 h-8" />,
            iconBg: 'bg-slate-50',
            iconColor: 'text-slate-600',
            page: 'role-permissions',
            permission: 'system.roles.permissions',
        },
        {
            id: 'franchise-management',
            name: 'Franchise Mgmt',
            icon: <BuildingOfficeIcon className="w-8 h-8" />,
            iconBg: 'bg-purple-50',
            iconColor: 'text-purple-600',
            page: 'franchise-management',
            permission: 'system.franchise.management',
        },
        {
            id: 'school-management',
            name: 'School Mgmt',
            icon: <BuildingOfficeIcon className="w-8 h-8" />,
            iconBg: 'bg-emerald-50',
            iconColor: 'text-emerald-600',
            page: 'school-management',
            permission: 'system.school.school-management',
        },
        {
            id: 'audit-logs',
            name: 'Audit Logs',
            icon: <ShieldCheckIcon className="w-8 h-8" />,
            iconBg: 'bg-amber-50',
            iconColor: 'text-amber-600',
            page: 'audit-logs',
            permission: 'system.audit.audit-logs',
        }
    ];

    const handleModuleClick = (module: ControlPanelModule) => {
        if (module.page) {
            navigateTo(module.page);
        }
    };

    const visibleModules = modules.filter(module => {
        return hasPermission(module.permission || '', 'read');
    });

    return (
        <LauncherPage
            title="Control Panel"
            subtitle="Manage system users, roles, and franchises"
            icon={<ControlPanelIcon />}
        >
            <ModuleGrid
                items={visibleModules.map((module) => ({
                    id: module.id,
                    name: module.name,
                    icon: module.icon,
                    iconBg: module.iconBg,
                    iconColor: module.iconColor,
                    onClick: () => handleModuleClick(module),
                }))}
            />
        </LauncherPage>
    );
};

export default ControlPanel;
