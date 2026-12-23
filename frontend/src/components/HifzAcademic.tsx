import React, { Suspense, lazy, useMemo, useState } from 'react';
import { BookOpenCheck, ChevronRight, FileText, Gift, Target } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useSchoolSettings } from '../hooks/useSchoolSettings';
import { EmptyState, LoadingState, Tabs } from '../ui';

const HifzProgressEntry = lazy(() => import('./HifzProgressEntry'));
const HifzTargetSettings = lazy(() => import('./HifzTargetSettings'));
const HifzRewards = lazy(() => import('./HifzRewards'));
const StudentReportCard = lazy(() => import('./StudentReportCard'));

type HifzView = 'progress' | 'targets' | 'rewards' | 'report';

/**
 * Hifz Academic — separate from Academics, so the two never collide.
 * Shown only for schools that have "Hifz school" switched on in School
 * Management. Each tab is gated by its own permission.
 */
const HifzAcademic: React.FC = () => {
    const { hasPermission } = useAuth();
    const { hifzEnabled, loaded } = useSchoolSettings();

    const tabs = useMemo(() => {
        const list: Array<{ id: HifzView; label: string; icon: React.ReactNode }> = [];
        if (hasPermission('academics.hifz.progress-entry', 'read')) {
            list.push({ id: 'progress', label: 'Progress Entry', icon: <BookOpenCheck size={16} aria-hidden="true" /> });
        }
        if (hasPermission('academics.hifz.rewards', 'read') || hasPermission('academics.hifz.reward-settings', 'read')) {
            list.push({ id: 'rewards', label: 'Hifz Rewards', icon: <Gift size={16} aria-hidden="true" /> });
        }
        if (hasPermission('academics.hifz.target-settings', 'read')) {
            list.push({ id: 'targets', label: 'Target Settings', icon: <Target size={16} aria-hidden="true" /> });
        }
        if (hasPermission('academics.hifz.report-card', 'read')) {
            list.push({ id: 'report', label: 'Hifz Report Card', icon: <FileText size={16} aria-hidden="true" /> });
        }
        return list;
    }, [hasPermission]);

    const [view, setView] = useState<HifzView | null>(null);
    const active = view && tabs.some((t) => t.id === view) ? view : tabs[0]?.id ?? null;
    const activeLabel = tabs.find((t) => t.id === active)?.label;

    if (!loaded) {
        return <div className="p-3 sm:p-6"><LoadingState /></div>;
    }

    if (!hifzEnabled) {
        return (
            <div className="p-3 sm:p-6">
                <div className="card">
                    <EmptyState
                        icon={<BookOpenCheck size={24} />}
                        title="Hifz is not switched on for this school"
                        description="Select a Hifz school in the top bar, or switch on “Hifz school” for this school in School Management."
                    />
                </div>
            </div>
        );
    }

    if (!active) {
        return (
            <div className="p-3 sm:p-6">
                <div className="card">
                    <EmptyState
                        icon={<BookOpenCheck size={24} />}
                        title="No access"
                        description="Your role does not have access to any Hifz Academic screen."
                    />
                </div>
            </div>
        );
    }

    return (
        <div className="flex min-w-0 flex-col">
            <div className="no-print px-3 pt-3 sm:px-6 sm:pt-6">
                <nav aria-label="Breadcrumb" className="mb-3 min-w-0">
                    <ol className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-sm text-neutral-500">
                        <li>
                            <a href="#academic" className="rounded hover:text-neutral-900 hover:underline">Academic</a>
                        </li>
                        <li className="flex items-center gap-1">
                            <ChevronRight size={14} className="shrink-0 text-neutral-400" aria-hidden="true" />
                            <span>Hifz Academic</span>
                        </li>
                        <li className="flex min-w-0 items-center gap-1">
                            <ChevronRight size={14} className="shrink-0 text-neutral-400" aria-hidden="true" />
                            <span aria-current="page" className="truncate font-semibold text-neutral-900">{activeLabel}</span>
                        </li>
                    </ol>
                </nav>
                <Tabs<HifzView> items={tabs} value={active} onChange={setView} ariaLabel="Hifz Academic" />
            </div>

            <div className="min-w-0 p-3 sm:p-6">
                <Suspense fallback={<div className="p-3 sm:p-6"><LoadingState /></div>}>
                    {active === 'progress' && <HifzProgressEntry />}
                    {active === 'rewards' && <HifzRewards />}
                    {active === 'targets' && <HifzTargetSettings />}
                    {/* The Hifz template only; the Academics report card is a separate screen. */}
                    {active === 'report' && <StudentReportCard template="hifz" />}
                </Suspense>
            </div>
        </div>
    );
};

export default HifzAcademic;
