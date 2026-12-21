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
            setError("Failed to load staff profile");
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
