import React from 'react';
import { StaffProfileData } from '../../StaffProfile';

interface Props {
    profile: StaffProfileData;
}

export const StaffPersonalTab: React.FC<Props> = ({ profile }) => {
    return (
        <div className="space-y-4">
            <section className="card">
                <div className="card-header">
                    <h3 className="section-title">Personal Information</h3>
                </div>
                <div className="card-body">
                    <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">First Name</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{profile.first_name}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Last Name</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{profile.last_name || '-'}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Gender</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 capitalize">{profile.gender.toLowerCase()}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Date of Birth</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">
                                {profile.date_of_birth ? new Date(profile.date_of_birth).toLocaleDateString('en-GB') : '-'}
                            </dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Blood Group</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{profile.blood_group || '-'}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Nationality</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{profile.nationality || '-'}</dd>
                        </div>
                    </dl>
                </div>
            </section>

            <section className="card">
                <div className="card-header">
                    <h3 className="section-title">Contact Information</h3>
                </div>
                <div className="card-body">
                    <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Mobile</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{profile.mobile || '-'}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Email</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{profile.email || '-'}</dd>
                        </div>
                    </dl>
                </div>
            </section>
        </div>
    );
};
