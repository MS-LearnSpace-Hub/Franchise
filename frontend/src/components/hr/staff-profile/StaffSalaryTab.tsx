import React, { useState, useEffect } from 'react';
import { StaffProfileData } from '../../StaffProfile';
import api from '../../../api';
import { LoadingState } from '../../../ui';

interface Props {
    profile: StaffProfileData;
}

export const StaffSalaryTab: React.FC<Props> = ({ profile }) => {
    const [salary, setSalary] = useState<any>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchSalary = async () => {
            try {
                const res = await api.get(`/hr/staff/${profile.id}/profile/salary`);
                setSalary(res.data);
            } catch (err) {
                console.error("Failed to fetch salary details", err);
            } finally {
                setLoading(false);
            }
        };
        fetchSalary();
    }, [profile.id]);

    if (loading) return <div className="card"><LoadingState /></div>;

    return (
        <div className="space-y-4">
            <section className="card">
                <div className="card-header">
                    <h3 className="section-title">Current Salary</h3>
                    <button type="button" className="btn btn-ghost btn-sm text-primary-700">Edit Salary Details</button>
                </div>
                <div className="card-body">
                    {salary ? (
                        <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">Salary Type</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{salary.salary_type}</dd>
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">Basic Salary</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">₹ {salary.basic_salary?.toLocaleString() || '-'}</dd>
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">Gross Salary</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">₹ {salary.gross_salary?.toLocaleString() || '-'}</dd>
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">Payment Mode</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{salary.payment_mode}</dd>
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">Effective From</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">
                                    {salary.effective_from ? new Date(salary.effective_from).toLocaleDateString('en-GB') : '-'}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">Payroll Status</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{salary.payroll_status}</dd>
                            </div>
                        </dl>
                    ) : (
                        <p className="text-sm text-neutral-500">No salary details configured.</p>
                    )}
                </div>
            </section>

            <section className="card">
                <div className="card-header">
                    <h3 className="section-title">Payroll Configuration</h3>
                </div>
                <div className="card-body">
                    {salary ? (
                        <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">Gratuity Applicable</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{salary.gratuity_applicable ? 'Yes' : 'No'}</dd>
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">Bonus Applicable</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{salary.bonus_applicable ? 'Yes' : 'No'}</dd>
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">Overtime Applicable</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{salary.overtime_applicable ? 'Yes' : 'No'}</dd>
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">Notice Period (Days)</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{salary.notice_period_days || '-'}</dd>
                            </div>
                            <div className="sm:col-span-2 lg:col-span-3">
                                <dt className="text-xs font-medium text-neutral-500">Remarks</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{salary.payroll_remarks || '-'}</dd>
                            </div>
                        </dl>
                    ) : (
                        <p className="text-sm text-neutral-500">-</p>
                    )}
                </div>
            </section>
        </div>
    );
};
