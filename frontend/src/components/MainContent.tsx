import React, { useMemo } from 'react';
import { ArrowRight } from 'lucide-react';
import { Page } from '../App';
import SummaryBar from './SummaryBar';
import { useAuth } from '../contexts/AuthContext';
import { getVisibleSections, leafPage, useNavFeatures } from '../navigation';

interface MainContentProps {
    navigateTo: (page: Page) => void;
}

const greeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
};

const MainContent: React.FC<MainContentProps> = ({ navigateTo }) => {
    const { hasPermission } = useAuth();

    const savedUser = localStorage.getItem('user');
    const user = savedUser ? JSON.parse(savedUser) : null;

    // Shortcuts into the modules this user is allowed to open.
    const navFeatures = useNavFeatures();
    const sections = useMemo(
        () => getVisibleSections(hasPermission).filter((section) => section.id !== 'dashboard' && section.placement === 'main'),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [hasPermission, navFeatures]
    );

    const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

    return (
        <div className="page space-y-4 sm:space-y-6">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                <div className="min-w-0">
                    <h1 className="page-title truncate">
                        {greeting()}, {user?.username || 'User'}
                    </h1>
                    <p className="page-subtitle">Here is an overview of your school today.</p>
                </div>
                <p className="text-sm text-neutral-500">{today}</p>
            </div>

            <SummaryBar />

            {sections.length > 0 && (
                <section aria-labelledby="quick-access-title">
                    <h2 id="quick-access-title" className="section-title mb-3">Quick access</h2>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
                        {sections.map((section) => {
                            const Icon = section.icon;
                            const links = section.groups.flatMap((group) => group.items).slice(0, 4);
                            return (
                                <div key={section.id} className="card flex flex-col">
                                    <button
                                        type="button"
                                        onClick={() => navigateTo(section.page)}
                                        className="group flex items-center gap-3 rounded-t-xl px-4 py-3.5 text-left hover:bg-neutral-50"
                                    >
                                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700" aria-hidden="true">
                                            <Icon className="h-5 w-5" strokeWidth={1.9} />
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-sm font-semibold text-neutral-900">{section.title}</span>
                                            <span className="block text-xs text-neutral-500">Open module</span>
                                        </span>
                                        <ArrowRight className="h-4 w-4 shrink-0 text-neutral-400 transition-transform group-hover:translate-x-0.5 group-hover:text-primary-600" aria-hidden="true" />
                                    </button>
                                    {links.length > 0 && (
                                        <ul className="flex flex-wrap gap-1.5 border-t border-neutral-100 px-4 py-3">
                                            {links.map((leaf) => (
                                                <li key={leaf.id}>
                                                    <button
                                                        type="button"
                                                        onClick={() => navigateTo(leafPage(leaf, hasPermission))}
                                                        className="inline-flex min-h-[1.875rem] items-center rounded-full border border-neutral-200 bg-white px-2.5 text-xs font-medium text-neutral-700 hover:border-primary-200 hover:bg-primary-50 hover:text-primary-800"
                                                    >
                                                        {leaf.title}
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </section>
            )}
        </div>
    );
};

export default MainContent;
