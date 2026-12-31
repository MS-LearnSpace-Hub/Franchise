import React, { useState, useEffect } from 'react';
import api from '../api';
import { useAuth } from '../contexts/AuthContext';
import { UserIcon } from './icons';
import { StaffOverviewTab } from './hr/staff-profile/StaffOverviewTab';
import { StaffPersonalTab } from './hr/staff-profile/StaffPersonalTab';
import { StaffEmploymentTab } from './hr/staff-profile/StaffEmploymentTab';
import { StaffBankStatutoryTab } from './hr/staff-profile/StaffBankStatutoryTab';
import { StaffSalaryTab } from './hr/staff-profile/StaffSalaryTab';
import { StaffDocumentsTab } from './hr/staff-profile/StaffDocumentsTab';
import { StaffLoginAccessTab } from './hr/staff-profile/StaffLoginAccessTab';
import { UpdateStaffDetails } from './hr/UpdateStaffDetails';
import { Page } from '../App';
import { Alert, Badge, LoadingState } from '../ui';

export interface StaffProfileData {
    id: number;
    staff_code: string;
    employee_id: string | null;
    biometric_id: string | null;
    first_name: string;
    last_name: string;
    display_name: string;
    department_name: string | null;
    designation_name: string | null;
    staff_category_name: string | null;
    staff_status_name: string | null;
    employment_type: string;
    employment_status: string;
    mobile: string | null;
    email: string | null;
    gender: string;
    date_of_birth: string | null;
    joining_date: string | null;
    blood_group: string;
    nationality: string;
    qualification: string;
    uan_no: string;
    today_attendance?: {
        first_in: string | null;
        last_out: string | null;
        status: string | null;
    } | null;
    school_name: string | null;
    branch_name: string | null;
    role?: string;
    username?: string;
    account_status?: string;
    last_login?: string | null;
}

/** "09:05:00" -> "9:05 AM"; display only. */
const formatPunchTime = (value?: string | null) => {
    if (!value) return '--:--';
    const [h, m] = (value.includes('T') ? value.split('T')[1] : value).split(':');
    let hour = parseInt(h, 10);
    if (Number.isNaN(hour) || m === undefined) return value;
    const suffix = hour >= 12 ? 'PM' : 'AM';
    hour = hour % 12 || 12;
    return `${hour}:${m} ${suffix}`;
};

// Set once per sign-in when a login without a staff record has been sent to the Dashboard.
export const LANDING_KEY = 'staffProfileLandingHandled';

interface StaffProfileProps {
    staffId?: number;
    onBack?: () => void;
    navigateTo?: (page: Page) => void;
}

const StaffProfile: React.FC<StaffProfileProps> = ({ staffId, onBack, navigateTo }) => {
    const { user, hasPermission } = useAuth();
    const [profile, setProfile] = useState<StaffProfileData | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    // True when this login has no staff record behind it (an administrator-only login).
    const [notLinked, setNotLinked] = useState(false);
    const [activeTab, setActiveTab] = useState('overview');
    const [isEditing, setIsEditing] = useState(false);

    const fetchProfile = async () => {
        setLoading(true);
        try {
            const endpoint = staffId ? `/hr/staff/${staffId}/profile` : '/hr/staff/profile';
            const res = await api.get(endpoint);
            setProfile(res.data);
        } catch (err: any) {
            console.error("Failed to load profile", err);
            if (!staffId && err?.response?.status === 404) {
                // Not a failure: the login simply is not a staff member's login.
                setNotLinked(true);
                const canDashboard =
                    hasPermission('home.dashboard.main', 'read') || hasPermission('home.dashboard.dashboard', 'read');
                // Straight after sign-in, take such a login to the Dashboard once
                // instead of leaving it on an empty profile page.
                if (navigateTo && canDashboard && !sessionStorage.getItem(LANDING_KEY)) {
                    sessionStorage.setItem(LANDING_KEY, '1');
                    navigateTo('dashboard');
                    return;
                }
            } else {
                setError("Failed to load staff profile");
            }
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchProfile();
    }, [staffId]);

    if (loading) {
        return (
            <div className="card">
                <LoadingState />
            </div>
        );
    }

    if (notLinked) {
        const canDashboard =
            hasPermission('home.dashboard.main', 'read') || hasPermission('home.dashboard.dashboard', 'read');
        return (
            <Alert tone="info" title="No staff profile for this login">
                <p>
                    This login is not linked to a staff record, so there is no profile or attendance to show here.
                    If you are a staff member, ask HR to link your login from Staff Login Access.
                </p>
                {navigateTo && canDashboard && (
                    <button type="button" className="btn btn-secondary mt-3" onClick={() => navigateTo('dashboard')}>
                        Go to Dashboard
                    </button>
                )}
            </Alert>
        );
    }

    if (error || !profile) {
        return (
            <Alert tone="danger">
                {error || "Profile not found."}
            </Alert>
        );
    }

    const tabs = [
        { id: 'overview', label: 'Overview' },
        { id: 'personal', label: 'Personal' },
        { id: 'employment', label: 'Employment' },
        ...(hasPermission('hr.hr.staff-bank', 'read') || hasPermission('hr.hr.staff-payroll', 'read') ? [{ id: 'bank', label: 'Bank & Statutory' }] : []),
        ...(hasPermission('hr.hr.staff-payroll', 'read') ? [{ id: 'salary', label: 'Salary & Payroll' }] : []),
        ...(hasPermission('hr.hr.staff-documents', 'read') || true ? [{ id: 'documents', label: 'Documents' }] : []),
        ...(hasPermission('hr.hr.staff-login', 'read') || true ? [{ id: 'login', label: 'Login & Access' }] : []),
    ];

    if (isEditing && profile) {
        return (
            <UpdateStaffDetails 
                staffId={profile.id} 
                onClose={() => setIsEditing(false)} 
                onSuccess={() => {
                    setIsEditing(false);
                    fetchProfile();
                }} 
            />
        );
    }

    return (
        <div className="space-y-4">
            {/* Header Area */}
            <div className="card overflow-hidden">
                <div className="flex flex-col gap-4 p-4 sm:p-5 md:flex-row md:items-center md:justify-between">
                    <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary-50 sm:h-16 sm:w-16" aria-hidden="true">
                            <UserIcon className="h-7 w-7 text-primary-600 sm:h-8 sm:w-8" />
                        </div>

                        <div className="min-w-0">
                            <h2 className="page-title break-words uppercase">{profile.display_name}</h2>
                            <p className="page-subtitle">
                                {profile.designation_name ?? 'No Designation'} • {profile.department_name ?? 'No Department'}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                                <span className="badge badge-neutral">
                                    <span aria-hidden="true">🪪</span> {profile.staff_code}
                                </span>
                                {profile.employee_id && (
                                    <span className="badge badge-primary">
                                        ID: {profile.employee_id}
                                    </span>
                                )}
                                <Badge
                                    dot
                                    tone={profile.staff_status_name?.toLowerCase() === 'active' || profile.employment_status.toLowerCase() === 'active'
                                        ? 'success'
                                        : 'neutral'}
                                >
                                    {profile.staff_status_name ?? profile.employment_status}
                                </Badge>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-col gap-2 xs:flex-row md:shrink-0">
                        {onBack && (
                            <button
                                onClick={onBack}
                                className="btn btn-secondary w-full xs:w-auto"
                            >
                                ← Back
                            </button>
                        )}
                        {(hasPermission('hr.hr.staff-update', 'write') || hasPermission('hr.hr.staff-master', 'write')) && (
                            <button
                                onClick={() => setIsEditing(true)}
                                className="btn btn-primary w-full xs:w-auto"
                            >
                                Edit Profile
                            </button>
                        )}
                    </div>
                </div>

                {/* Tab Navigation */}
                <div className="tabs border-b-0 border-t border-neutral-200 px-2 sm:px-3" role="tablist" aria-label="Staff profile sections">
                    {tabs.map((tab) => (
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
            </div>

            {/* Today's attendance (from the profile response), with a shortcut to the full record */}
            {activeTab === 'overview' && profile.today_attendance !== undefined && (
                <section className="card overflow-hidden" aria-label="Today's attendance">
                    <div className="flex items-center justify-between gap-3 px-4 pt-3">
                        <h3 className="section-title">Today</h3>
                        <Badge
                            dot
                            tone={(() => {
                                const s = (profile.today_attendance?.status || '').toUpperCase();
                                if (s === 'PRESENT') return 'success';
                                if (s === 'HALF_DAY') return 'warning';
                                if (s === 'ABSENT' || s.includes('LEAVE')) return 'danger';
                                return 'neutral';
                            })()}
                            className="capitalize"
                        >
                            {profile.today_attendance?.status
                                ? profile.today_attendance.status.replace(/_/g, ' ').toLowerCase()
                                : 'Not marked yet'}
                        </Badge>
                    </div>
                    <dl className="grid grid-cols-2 gap-3 px-4 py-3">
                        <div className="rounded-lg border border-neutral-200 bg-neutral-50/60 px-3 py-2.5">
                            <dt className="text-xs font-medium uppercase tracking-wide text-neutral-500">In</dt>
                            <dd className="mt-0.5 text-lg font-semibold tabular-nums text-neutral-900">{formatPunchTime(profile.today_attendance?.first_in)}</dd>
                        </div>
                        <div className="rounded-lg border border-neutral-200 bg-neutral-50/60 px-3 py-2.5">
                            <dt className="text-xs font-medium uppercase tracking-wide text-neutral-500">Out</dt>
                            <dd className="mt-0.5 text-lg font-semibold tabular-nums text-neutral-900">{formatPunchTime(profile.today_attendance?.last_out)}</dd>
                        </div>
                    </dl>
                    {navigateTo && hasPermission('hr.attendance.summary', 'read') && (
                        <div className="border-t border-neutral-200 p-3">
                            <button
                                type="button"
                                onClick={() => navigateTo('hr-attendance-summary')}
                                className="btn btn-secondary w-full sm:w-auto"
                            >
                                View my attendance
                            </button>
                        </div>
                    )}
                </section>
            )}

            {/* Tab Content Area */}
            <div>
                {activeTab === 'overview' && <StaffOverviewTab profile={profile} />}
                {activeTab === 'personal' && <StaffPersonalTab profile={profile} />}
                {activeTab === 'employment' && <StaffEmploymentTab profile={profile} />}
                {activeTab === 'bank' && <StaffBankStatutoryTab profile={profile} />}
                {activeTab === 'salary' && <StaffSalaryTab profile={profile} />}
                {activeTab === 'documents' && <StaffDocumentsTab profile={profile} />}
                {activeTab === 'login' && <StaffLoginAccessTab profile={profile} />}
            </div>
        </div>
    );
};

export default StaffProfile;
