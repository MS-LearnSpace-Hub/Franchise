import React, { useState, useEffect } from 'react';
import { StaffProfileData } from '../../StaffProfile';
import api from '../../../api';
import { LoadingState } from '../../../ui';

interface Props {
    profile: StaffProfileData;
}

export const StaffBankStatutoryTab: React.FC<Props> = ({ profile }) => {
    const [account, setAccount] = useState<any>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchAccount = async () => {
            try {
                const res = await api.get(`/hr/staff/${profile.id}/profile/account`);
                if (res.data && Object.keys(res.data).length > 0) {
                    setAccount(res.data);
                }
            } catch (err) {
                console.error("Failed to fetch bank account details", err);
            } finally {
                setLoading(false);
            }
        };
        fetchAccount();
    }, [profile.id]);

    if (loading) return <div className="card"><LoadingState /></div>;

    return (
        <div className="space-y-4">
            <section className="card">
                <div className="card-header">
                    <h3 className="section-title">Bank Account</h3>
                    <button type="button" className="btn btn-ghost btn-sm text-primary-700">Edit Bank Details</button>
                </div>
                <div className="card-body">
                    {account ? (
                        <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">Account Holder Name</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{account.account_holder_name}</dd>
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">Bank Name</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{account.bank_name}</dd>
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">Branch Name</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{account.branch_name || '-'}</dd>
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">Account Number</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 font-mono uppercase">
                                    {account.account_number ? '••••' + account.account_number.slice(-4) : '-'}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">IFSC Code</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{account.ifsc_code}</dd>
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">Account Type</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{account.account_type}</dd>
                            </div>
                            <div>
                                <dt className="text-xs font-medium text-neutral-500">UPI ID</dt>
                                <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{account.upi_id || '-'}</dd>
                            </div>
                        </dl>
                    ) : (
                        <p className="text-sm text-neutral-500">No bank account details configured.</p>
                    )}
                </div>
            </section>

            <section className="card">
                <div className="card-header">
                    <h3 className="section-title">Statutory Information</h3>
                    <button type="button" className="btn btn-ghost btn-sm text-primary-700">Edit Statutory Info</button>
                </div>
                <div className="card-body">
                    <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">PAN Number</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 font-mono uppercase">{account?.pan_number || '-'}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">Aadhaar Number</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 font-mono">
                                {account?.aadhaar_number ? '•••• •••• ' + account.aadhaar_number.slice(-4) : '-'}
                            </dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">UAN Number</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{profile.uan_no || '-'}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">PF Applicable</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{account?.pf_applicable ? 'Yes' : 'No'}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">ESI Number</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900 uppercase">{account?.esi_number || '-'}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">ESI Applicable</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{account?.esi_applicable ? 'Yes' : 'No'}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">PT Applicable</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{account?.pt_applicable ? 'Yes' : 'No'}</dd>
                        </div>
                        <div>
                            <dt className="text-xs font-medium text-neutral-500">TDS Applicable</dt>
                            <dd className="mt-0.5 break-words text-sm font-medium text-neutral-900">{account?.tds_applicable ? 'Yes' : 'No'}</dd>
                        </div>
                    </dl>
                </div>
            </section>
        </div>
    );
};
