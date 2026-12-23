import React from 'react';
import { StaffProfileData } from '../../StaffProfile';

interface Props {
    profile: StaffProfileData;
}

export const StaffLoginAccessTab: React.FC<Props> = ({ profile }) => {
    return (
        <div className="max-w-3xl space-y-4">
            <section className="card">
                <div className="card-header">
                    <h3 className="section-title">Login Account</h3>
                    <button type="button" className="btn btn-ghost btn-sm text-primary-700">Reset Password</button>
                </div>
                <div className="card-body">
                    <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Username</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">
                                {profile.username || (profile.email ? profile.email.split('@')[0] : (profile.first_name + '.' + (profile.last_name || '')).toLowerCase())}
                            </dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Email</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{profile.email || '-'}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Account Status</dt>
                            <dd className={`mt-0.5 text-sm font-semibold ${profile.account_status === 'Active' ? 'text-accent-700' : 'text-danger-600'}`}>
                                ● {profile.account_status || 'Unknown'}
                            </dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Last Login</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{profile.last_login || 'Not available'}</dd>
                        </div>
                    </dl>
                </div>
            </section>

            <section className="card">
                <div className="card-header">
                    <h3 className="section-title">System Role</h3>
                    <button type="button" className="btn btn-ghost btn-sm text-primary-700">Change Role</button>
                </div>
                <div className="card-body">
                    <div className="mb-3">
                        <p className="mb-1.5 text-xs font-medium text-neutral-500">Current Role</p>
                        <div className="badge badge-primary px-3 py-1 text-sm">
                            {profile.role || 'Staff / Employee'}
                        </div>
                    </div>
                    <p className="field-hint">Role changes are restricted based on your organizational hierarchy.</p>
                </div>
            </section>
        </div>
    );
};
