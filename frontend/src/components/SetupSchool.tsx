import React from 'react';
import { Page } from '../App';
import { LauncherPage } from './ModuleLauncher';

interface SetupSchoolProps {
    navigateTo?: (page: Page) => void;
}

const SetupSchool: React.FC<SetupSchoolProps> = ({ navigateTo }) => {
    const modules = [
        {
            id: 'classes',
            title: 'Classes',
            description: 'Manage class divisions, sections, and class-specific configurations',
            icon: (
                <svg className="w-16 h-16" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <rect x="8" y="12" width="48" height="32" rx="2" fill="#E8F4F8" stroke="#3B82F6" strokeWidth="2" />
                    <path d="M16 20 L24 20 M16 26 L28 26 M16 32 L22 32" stroke="#3B82F6" strokeWidth="2" strokeLinecap="round" />
                    <circle cx="44" cy="26" r="6" fill="#F97316" />
                    <path d="M44 32 Q38 38 32 40 Q44 38 56 40 Q50 38 44 32" fill="#F97316" />
                    <circle cx="24" cy="48" r="4" fill="#3B82F6" />
                    <rect x="20" y="52" width="8" height="8" rx="1" fill="#3B82F6" />
                </svg>
            ),
            color: 'from-blue-500 to-blue-600',
            bgColor: 'bg-blue-50',
            hoverColor: 'hover:shadow-blue-200',
            onClick: () => {
                navigateTo?.('classes-management');
            }
        },
        {
            id: 'configuration',
            title: 'Configuration',
            description: 'System settings, preferences, and general configurations',
            icon: (
                <svg className="w-16 h-16" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <circle cx="32" cy="32" r="12" fill="#E8F4F8" stroke="#8B5CF6" strokeWidth="2" />
                    <circle cx="32" cy="32" r="6" fill="#8B5CF6" />
                    {[0, 60, 120, 180, 240, 300].map((angle, i) => {
                        const rad = (angle * Math.PI) / 180;
                        const x1 = 32 + Math.cos(rad) * 16;
                        const y1 = 32 + Math.sin(rad) * 16;
                        const x2 = 32 + Math.cos(rad) * 24;
                        const y2 = 32 + Math.sin(rad) * 24;
                        return (
                            <g key={i}>
                                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#8B5CF6" strokeWidth="3" strokeLinecap="round" />
                                <circle cx={x2} cy={y2} r="3" fill="#8B5CF6" />
                            </g>
                        );
                    })}
                </svg>
            ),
            color: 'from-purple-500 to-purple-600',
            bgColor: 'bg-purple-50',
            hoverColor: 'hover:shadow-purple-200',
            onClick: () => {
                navigateTo?.('configuration');
            }
        }
    ];

    return (
        <LauncherPage
            title="Setup your School"
            subtitle="Configure your institution's core modules and settings"
            icon={
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
            }
        >
            <div className="grid max-w-4xl grid-cols-1 gap-4 md:grid-cols-2">
                {modules.map((module) => (
                    <button
                        key={module.id}
                        type="button"
                        onClick={module.onClick}
                        className="card card-interactive group flex items-start gap-4 p-5 text-left"
                    >
                        <span className={`${module.bgColor} flex h-14 w-14 shrink-0 items-center justify-center rounded-xl [&>svg]:h-9 [&>svg]:w-9`} aria-hidden="true">
                            {module.icon}
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className="block text-base font-semibold text-neutral-900">{module.title}</span>
                            <span className="mt-1 block text-sm leading-relaxed text-neutral-600">{module.description}</span>
                            <span className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-primary-700">
                                Configure
                                <svg className="h-4 w-4 transition-transform group-hover:translate-x-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 8l4 4m0 0l-4 4m4-4H3" />
                                </svg>
                            </span>
                        </span>
                    </button>
                ))}
            </div>

            <div className="alert alert-info mt-6 max-w-4xl">
                <svg className="mt-0.5 h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <div>
                    <p className="font-semibold">Getting Started</p>
                    <p className="mt-0.5 leading-relaxed">
                        Start by configuring your <span className="font-medium">Classes</span> to organize students into different grades and sections.
                        Then, use the <span className="font-medium">Configuration</span> module to set up system-wide preferences,
                        academic years, and other essential settings.
                    </p>
                </div>
            </div>
        </LauncherPage>
    );
};

export default SetupSchool;
