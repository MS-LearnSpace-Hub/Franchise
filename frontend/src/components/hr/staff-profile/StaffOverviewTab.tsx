import React from 'react';
import { StaffProfileData } from '../../StaffProfile';

interface Props {
    profile: StaffProfileData;
}

export const StaffOverviewTab: React.FC<Props> = ({ profile }) => {
    return (
        <div>
            {/* Overview sections go here */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                
                {/* Personal Information */}
                <section className="card card-body">
                    <h3 className="section-title mb-3 border-b border-neutral-200 pb-2">Personal Information</h3>
                    <dl className="space-y-2.5 text-sm">
                        <div className="grid grid-cols-3 gap-2">
                            <dt className="text-neutral-500">Full Name</dt>
                            <dd className="col-span-2 break-words font-medium text-neutral-900 uppercase">{profile.display_name}</dd>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            <dt className="text-neutral-500">Gender</dt>
                            <dd className="col-span-2 break-words font-medium text-neutral-900 capitalize">{profile.gender.toLowerCase()}</dd>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            <dt className="text-neutral-500">DOB</dt>
                            <dd className="col-span-2 break-words font-medium text-neutral-900">
                                {profile.date_of_birth ? new Date(profile.date_of_birth).toLocaleDateString('en-GB') : '-'}
                            </dd>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            <dt className="text-neutral-500">Mobile</dt>
                            <dd className="col-span-2 break-words font-medium text-neutral-900">{profile.mobile || '-'}</dd>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            <dt className="text-neutral-500">Email</dt>
                            <dd className="col-span-2 break-words font-medium text-neutral-900">{profile.email || '-'}</dd>
                        </div>
                    </dl>
                </section>

                {/* Employment */}
                <section className="card card-body">
                    <h3 className="section-title mb-3 border-b border-neutral-200 pb-2">Employment</h3>
                    <dl className="space-y-2.5 text-sm">
                        <div className="grid grid-cols-3 gap-2">
                            <dt className="text-neutral-500">Staff Code</dt>
                            <dd className="col-span-2 break-words font-medium text-neutral-900 uppercase">{profile.staff_code}</dd>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            <dt className="text-neutral-500">Employee ID</dt>
                            <dd className="col-span-2 break-words font-medium text-neutral-900 uppercase">{profile.employee_id || '-'}</dd>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            <dt className="text-neutral-500">Department</dt>
                            <dd className="col-span-2 break-words font-medium text-neutral-900 uppercase">{profile.department_name || '-'}</dd>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            <dt className="text-neutral-500">Designation</dt>
                            <dd className="col-span-2 break-words font-medium text-neutral-900 uppercase">{profile.designation_name || '-'}</dd>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            <dt className="text-neutral-500">Status</dt>
                            <dd className="col-span-2 break-words font-medium text-neutral-900 uppercase">{profile.staff_status_name || profile.employment_status}</dd>
                        </div>
                    </dl>
                </section>

                {/* Bank & Statutory Preview */}
                <section className="card card-body">
                    <h3 className="section-title mb-3 border-b border-neutral-200 pb-2">Bank & Statutory (Preview)</h3>
                    <dl className="space-y-2.5 text-sm">
                        <div className="grid grid-cols-3 gap-2">
                            <dt className="text-neutral-500">Bank</dt>
                            <dd className="col-span-2 break-words font-medium text-neutral-900">Setup Pending</dd>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            <dt className="text-neutral-500">A/C Number</dt>
                            <dd className="col-span-2 break-words font-medium text-neutral-900">-</dd>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            <dt className="text-neutral-500">UAN No</dt>
                            <dd className="col-span-2 break-words font-medium text-neutral-900 uppercase">{profile.uan_no || '-'}</dd>
                        </div>
                    </dl>
                </section>

                {/* Documents Preview */}
                <section className="card card-body">
                    <h3 className="section-title mb-3 border-b border-neutral-200 pb-2">Documents (Preview)</h3>
                    <dl className="space-y-2.5 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <dt className="text-neutral-500">Identity Documents</dt>
                            <dd className="font-medium text-primary-700">Check Documents Tab</dd>
                        </div>
                    </dl>
                </section>

            </div>
        </div>
    );
};
