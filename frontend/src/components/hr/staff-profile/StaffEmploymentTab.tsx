import React from 'react';
import { StaffProfileData } from '../../StaffProfile';

interface Props {
    profile: StaffProfileData;
}

export const StaffEmploymentTab: React.FC<Props> = ({ profile }) => {
    return (
        <div className="space-y-4">
            <section className="card">
                <div className="card-header">
                    <h3 className="section-title">Organization</h3>
                </div>
                <div className="card-body">
                    <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Branch</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{profile.branch_name || '-'}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Staff Code</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{profile.staff_code}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Employee ID</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{profile.employee_id || '-'}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Biometric ID</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{profile.biometric_id || '-'}</dd>
                        </div>
                    </dl>
                </div>
            </section>

            <section className="card">
                <div className="card-header">
                    <h3 className="section-title">Job Details</h3>
                </div>
                <div className="card-body">
                    <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Department</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{profile.department_name || '-'}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Designation</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{profile.designation_name || '-'}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Joining Date</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">
                                {profile.joining_date ? new Date(profile.joining_date).toLocaleDateString('en-GB') : '-'}
                            </dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Employment Type</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{profile.employment_type || '-'}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Staff Category</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{profile.staff_category_name || '-'}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Status</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{profile.staff_status_name || profile.employment_status}</dd>
                        </div>
                    </dl>
                </div>
            </section>
        </div>
    );
};
