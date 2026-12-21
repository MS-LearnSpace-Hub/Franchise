import React, { useState, useEffect, useRef } from 'react';
import api from '../../api';
import { useAuth } from '../../contexts/AuthContext';
import { StaffDocuments } from './StaffDocuments';
import { LoadingState } from '../../ui';

interface SelectOption {
    id: number;
    label: string;
    [key: string]: any;
}

interface Props {
    staffId: number;
    onClose: () => void;
    onSuccess: () => void;
}

export const UpdateStaffDetails: React.FC<Props> = ({ staffId, onClose, onSuccess }) => {
    const { user, hasPermission } = useAuth();

    const allowedBranches = (user?.allowed_branches ?? []).map((b) => ({
        branch_id: b.branch_id,
        branch_name: b.branch_name,
        branch_code: b.branch_code,
    }));

    // Permissions
    const showBankTab = hasPermission('hr.hr.staff-bank', 'write') || hasPermission('hr.hr.staff-payroll', 'write');
    const showSalaryTab = hasPermission('hr.hr.staff-payroll', 'write');
    const showDocumentsTab = hasPermission('hr.hr.staff-documents', 'write') || true;
    const showLoginTab = hasPermission('hr.hr.staff-login', 'write') || true;

    const [activeTab, setActiveTab] = useState('personal');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [departments, setDepartments] = useState<SelectOption[]>([]);
    const [designations, setDesignations] = useState<SelectOption[]>([]);
    const [shifts, setShifts] = useState<SelectOption[]>([]);
    const [categories, setCategories] = useState<SelectOption[]>([]);
    const [statuses, setStatuses] = useState<SelectOption[]>([]);
    const [managers, setManagers] = useState<SelectOption[]>([]);
    const [roles, setRoles] = useState<SelectOption[]>([]);

    const [form, setForm] = useState<any>({
        branch_id: '',
        first_name: '', middle_name: '', last_name: '',
        gender: 'MALE', date_of_birth: '',
        mobile: '', email: '',
        address: '', city: '', state: '', country: '', pincode: '',
        joining_date: '', confirmation_date: '',
        employment_type: 'PERMANENT',
        staff_category_id: '', staff_status_id: '',
        department_id: '', designation_id: '', default_shift_id: '',
        reporting_manager_id: '',
        attendance_source: 'MANUAL',
    });

    const [bankForm, setBankForm] = useState({
        account_holder_name: '', bank_name: '', branch_name: '',
        account_number: '', ifsc_code: '', account_type: 'SAVINGS',
        upi_id: '', pan_number: '', aadhaar_number: '',
        pf_applicable: false, pf_number: '',
        esi_applicable: false, esi_number: '',
        pt_applicable: false, tds_applicable: false
    });

    const [salaryForm, setSalaryForm] = useState({
        salary_type: 'MONTHLY', basic_salary: '', gross_salary: '',
        payment_mode: 'BANK_TRANSFER', effective_from: '',
        payroll_status: 'ACTIVE', gratuity_applicable: false,
        bonus_applicable: false, overtime_applicable: false,
        notice_period_days: '30', payroll_remarks: ''
    });

    const [roleId, setRoleId] = useState<string>('');

    useEffect(() => {
        const fetchInitialData = async () => {
            try {
                // Fetch staff details
                const res = await api.get(`/hr/staff/${staffId}`);
                const data = res.data;

                setForm({
                    branch_id: data.branch_id ? String(data.branch_id) : '',
                    first_name: data.first_name || '',
                    middle_name: data.middle_name || '',
                    last_name: data.last_name || '',
                    gender: data.gender || 'MALE',
                    date_of_birth: data.date_of_birth || '',
                    mobile: data.mobile || '',
                    email: data.email || '',
                    address: data.address || '',
                    city: data.city || '',
                    state: data.state || '',
                    country: data.country || '',
                    pincode: data.pincode || '',
                    joining_date: data.joining_date || '',
                    confirmation_date: data.confirmation_date || '',
                    employment_type: data.employment_type || 'PERMANENT',
                    staff_category_id: data.staff_category_id ? String(data.staff_category_id) : '',
                    staff_status_id: data.staff_status_id ? String(data.staff_status_id) : '',
                    department_id: data.department_id ? String(data.department_id) : '',
                    designation_id: data.designation_id ? String(data.designation_id) : '',
                    default_shift_id: data.default_shift_id ? String(data.default_shift_id) : '',
                    reporting_manager_id: data.reporting_manager_id ? String(data.reporting_manager_id) : '',
                    attendance_source: data.attendance_source || 'MANUAL',
                });

                if (showBankTab || showSalaryTab) {
                    try {
                        const [bankRes, salaryRes] = await Promise.all([
                            api.get(`/hr/staff/${staffId}/profile/account`),
                            api.get(`/hr/staff/${staffId}/profile/salary`)
                        ]);

                        if (bankRes.data && Object.keys(bankRes.data).length > 0) {
                            setBankForm(prev => ({ ...prev, ...bankRes.data }));
                        }
                        if (salaryRes.data && Object.keys(salaryRes.data).length > 0) {
                            setSalaryForm(prev => ({ ...prev, ...salaryRes.data }));
                        }
                    } catch (e) {
                        console.error("Failed to load payroll data", e);
                    }
                }

                // Fetch masters
                const params = data.branch_id ? { branch_id: data.branch_id } : {};
                const [deptRes, desigRes, shiftRes, catRes, statusRes, mgrRes, rolesRes] = await Promise.all([
                    api.get('/hr/departments', { params }),
                    api.get('/hr/designations', { params }),
                    api.get('/hr/shifts', { params }),
                    api.get('/hr/staff-categories', { params }),
                    api.get('/hr/staff-statuses', { params }),
                    api.get('/hr/staff/managers', { params }),
                    api.get('/rbac/roles')
                ]);

                setDepartments((deptRes.data || []).map((d: any) => ({ id: d.id, label: d.department_name })));
                setDesignations((desigRes.data || []).map((d: any) => ({ id: d.id, label: d.designation_name, department_id: d.department_id })));
                setShifts((shiftRes.data || []).map((s: any) => ({ id: s.id, label: s.shift_name })));
                setCategories((catRes.data || []).map((c: any) => ({ id: c.id, label: c.category_name })));
                setStatuses((statusRes.data || []).map((s: any) => ({ id: s.id, label: s.status_name })));
                setManagers((mgrRes.data || []).map((m: any) => ({ id: m.id, label: `${m.display_name} (${m.staff_code})` })));
                setRoles((rolesRes.data?.roles || []).map((r: any) => ({ id: r.id, label: r.name || r.role_name })));

            } catch (e: any) {
                console.error(e);
                setError("Failed to load staff details for editing.");
            } finally {
                setLoading(false);
            }
        };

        fetchInitialData();
    }, [staffId, showBankTab, showSalaryTab, showDocumentsTab]);

    const filteredDesignations = form.department_id
        ? designations.filter((d) => d.department_id === Number(form.department_id))
        : designations;

    // file inputs handled by StaffDocuments now

    const handleSubmit = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();

        if (!form.first_name || !form.joining_date || !form.department_id || !form.designation_id || !form.staff_status_id || !form.branch_id) {
            setError('Please fill all mandatory fields (First Name, Joining Date, Department, Designation, Status, Branch) in Personal & Employment Details.');
            setActiveTab('employment');
            return;
        }

        setSaving(true);
        setError(null);
        try {
            const payload = {
                ...form,
                branch_id: form.branch_id ? Number(form.branch_id) : null,
                department_id: form.department_id ? Number(form.department_id) : null,
                designation_id: form.designation_id ? Number(form.designation_id) : null,
                default_shift_id: form.default_shift_id ? Number(form.default_shift_id) : null,
                staff_category_id: form.staff_category_id ? Number(form.staff_category_id) : null,
                staff_status_id: form.staff_status_id ? Number(form.staff_status_id) : null,
                reporting_manager_id: form.reporting_manager_id ? Number(form.reporting_manager_id) : null,
                role_id: roleId ? Number(roleId) : undefined
            };

            await api.put(`/hr/staff/${staffId}`, payload);

            if (showBankTab && (bankForm.account_number || bankForm.pan_number || bankForm.aadhaar_number)) {
                await api.put(`/hr/staff/${staffId}/profile/account`, bankForm);
            }
            if (showSalaryTab && (salaryForm.basic_salary || salaryForm.gross_salary)) {
                await api.put(`/hr/staff/${staffId}/profile/salary`, {
                    ...salaryForm,
                    basic_salary: Number(salaryForm.basic_salary) || null,
                    gross_salary: Number(salaryForm.gross_salary) || null,
                    notice_period_days: Number(salaryForm.notice_period_days) || 0
                });
            }

            // Documents upload handled by StaffDocuments component

            onSuccess();
        } catch (e: any) {
            setError(e.response?.data?.error || 'Failed to update staff details.');
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="card">
                <LoadingState />
            </div>
        );
    }

    const tabs = [
        { id: 'personal', label: '1. Personal' },
        { id: 'employment', label: '2. Employment' },
        ...(showBankTab ? [{ id: 'bank', label: '3. Bank & Statutory' }] : []),
        ...(showSalaryTab ? [{ id: 'salary', label: '4. Salary & Payroll' }] : []),
        ...(showDocumentsTab ? [{ id: 'documents', label: '5. Documents' }] : []),
        ...(showLoginTab ? [{ id: 'login', label: '6. Login & Access' }] : []),
    ];

    const activeIndex = tabs.findIndex(t => t.id === activeTab);

    return (
        <div className="card mx-auto max-w-6xl overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-neutral-200 px-4 py-3 sm:px-5">
                <div className="min-w-0">
                    <h2 className="page-title truncate">Update Staff Details</h2>
                    <p className="page-subtitle">Step {activeIndex + 1} of {tabs.length}</p>
                </div>
                <button type="button" onClick={onClose} className="btn-icon" aria-label="Close">
                    <span aria-hidden="true">✕</span>
                </button>
            </div>

            <ol className="flex gap-1 overflow-x-auto border-b border-neutral-200 px-2 scrollbar-none sm:px-3" aria-label="Steps">
                {tabs.map((tab, index) => {
                    const isActive = activeTab === tab.id;
                    return (
                        <li key={tab.id} className="shrink-0">
                            <button
                                type="button"
                                aria-current={isActive ? 'step' : undefined}
                                aria-label={tab.label}
                                className={`-mb-px flex min-h-[2.75rem] items-center gap-2 whitespace-nowrap border-b-2 px-2.5 text-sm font-medium transition-colors ${isActive ? 'border-primary-600 text-primary-700' : 'border-transparent text-neutral-600 hover:text-neutral-900'}`}
                                onClick={() => setActiveTab(tab.id)}
                            >
                                <span
                                    aria-hidden="true"
                                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${isActive ? 'bg-primary-600 text-white' : index < activeIndex ? 'bg-accent-100 text-accent-700' : 'bg-neutral-100 text-neutral-600'}`}
                                >
                                    {index + 1}
                                </span>
                                <span aria-hidden="true" className={isActive ? undefined : 'hidden sm:inline'}>{tab.label.replace(/^\d+\.\s*/, '')}</span>
                            </button>
                        </li>
                    );
                })}
            </ol>

            <div className="p-4 sm:p-5">
                {error && <div role="alert" className="alert alert-danger mb-4">{error}</div>}

                {/* Tab: Personal */}
                {activeTab === 'personal' && (
                    <div className="space-y-5">
                        <div className="form-section">
                            <h3 className="section-title mb-3">Personal Information</h3>
                            <div className="form-grid">
                                <div>
                                    <label htmlFor="usd-first-name" className="label label-required">First Name</label>
                                    <input id="usd-first-name" type="text" className="input uppercase"
                                        value={form.first_name} onChange={e => setForm({ ...form, first_name: e.target.value.toUpperCase() })} />
                                </div>
                                <div>
                                    <label htmlFor="usd-middle-name" className="label">Middle Name</label>
                                    <input id="usd-middle-name" type="text" className="input uppercase"
                                        value={form.middle_name} onChange={e => setForm({ ...form, middle_name: e.target.value.toUpperCase() })} />
                                </div>
                                <div>
                                    <label htmlFor="usd-last-name" className="label">Last Name</label>
                                    <input id="usd-last-name" type="text" className="input uppercase"
                                        value={form.last_name} onChange={e => setForm({ ...form, last_name: e.target.value.toUpperCase() })} />
                                </div>
                                <div>
                                    <label htmlFor="usd-gender" className="label">Gender *</label>
                                    <select id="usd-gender" className="select"
                                        value={form.gender} onChange={e => setForm({ ...form, gender: e.target.value })}>
                                        <option value="MALE">Male</option>
                                        <option value="FEMALE">Female</option>
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="usd-date-of-birth" className="label">Date of Birth</label>
                                    <input id="usd-date-of-birth" type="date" className="input"
                                        value={form.date_of_birth} onChange={e => setForm({ ...form, date_of_birth: e.target.value })} />
                                </div>
                            </div>
                        </div>
                        <div className="form-section">
                            <h3 className="section-title mb-3">Contact & Address</h3>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div>
                                    <label htmlFor="usd-mobile" className="label">Mobile Number</label>
                                    <input id="usd-mobile" type="text" className="input"
                                        value={form.mobile} onChange={e => setForm({ ...form, mobile: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="usd-email" className="label">Email Address</label>
                                    <input id="usd-email" type="email" className="input"
                                        value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} />
                                </div>
                                <div className="sm:col-span-2">
                                    <label htmlFor="usd-address" className="label">Address</label>
                                    <input id="usd-address" type="text" className="input"
                                        value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="usd-city" className="label">City</label>
                                    <input id="usd-city" type="text" className="input"
                                        value={form.city} onChange={e => setForm({ ...form, city: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="usd-state" className="label">State</label>
                                    <input id="usd-state" type="text" className="input"
                                        value={form.state} onChange={e => setForm({ ...form, state: e.target.value })} />
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Tab: Employment */}
                {activeTab === 'employment' && (
                    <div className="space-y-5">
                        <div className="form-section">
                            <h3 className="section-title mb-3">Employment Information</h3>
                            <div className="form-grid">
                                <div>
                                    <label htmlFor="usd-branch-id" className="label label-required">Branch</label>
                                    <select id="usd-branch-id" className="select bg-neutral-100"
                                        value={form.branch_id} onChange={e => setForm({ ...form, branch_id: e.target.value })} disabled>
                                        <option value="">Select Branch</option>
                                        {allowedBranches.map(b => <option key={b.branch_id} value={b.branch_id}>{b.branch_name}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="usd-joining-date" className="label label-required">Joining Date</label>
                                    <input id="usd-joining-date" type="date" className="input"
                                        value={form.joining_date} onChange={e => setForm({ ...form, joining_date: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="usd-employment-type" className="label">Employment Type *</label>
                                    <select id="usd-employment-type" className="select"
                                        value={form.employment_type} onChange={e => setForm({ ...form, employment_type: e.target.value })}>
                                        <option value="PERMANENT">Permanent</option>
                                        <option value="CONTRACT">Contract</option>
                                        <option value="PROBATION">Probation</option>
                                        <option value="INTERN">Intern</option>
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="usd-department-id" className="label label-required">Department</label>
                                    <select id="usd-department-id" className="select"
                                        value={form.department_id} onChange={e => setForm({ ...form, department_id: e.target.value })}>
                                        <option value="">Select Department</option>
                                        {departments.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="usd-designation-id" className="label label-required">Designation</label>
                                    <select id="usd-designation-id" className="select"
                                        value={form.designation_id} onChange={e => setForm({ ...form, designation_id: e.target.value })} disabled={!form.department_id}>
                                        <option value="">Select Designation</option>
                                        {filteredDesignations.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="usd-staff-category-id" className="label">Staff Category *</label>
                                    <select id="usd-staff-category-id" className="select"
                                        value={form.staff_category_id} onChange={e => setForm({ ...form, staff_category_id: e.target.value })}>
                                        <option value="">Select Category</option>
                                        {categories.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="usd-staff-status-id" className="label label-required">Status</label>
                                    <select id="usd-staff-status-id" className="select"
                                        value={form.staff_status_id} onChange={e => setForm({ ...form, staff_status_id: e.target.value })}>
                                        <option value="">Select Status</option>
                                        {statuses.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="usd-default-shift-id" className="label">Default Shift</label>
                                    <select id="usd-default-shift-id" className="select"
                                        value={form.default_shift_id} onChange={e => setForm({ ...form, default_shift_id: e.target.value })}>
                                        <option value="">Select Shift</option>
                                        {shifts.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="usd-reporting-manager-id" className="label">Reporting Manager</label>
                                    <select id="usd-reporting-manager-id" className="select"
                                        value={form.reporting_manager_id} onChange={e => setForm({ ...form, reporting_manager_id: e.target.value })}>
                                        <option value="">Select Manager</option>
                                        {managers.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                                    </select>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Tab: Bank & Statutory */}
                {activeTab === 'bank' && showBankTab && (
                    <div className="space-y-5">
                        <div className="form-section">
                            <h3 className="section-title mb-3">Bank Details</h3>
                            <div className="form-grid">
                                <div>
                                    <label htmlFor="usd-bank-account-number" className="label">Account Number</label>
                                    <input id="usd-bank-account-number" type="text" className="input"
                                        value={bankForm.account_number} onChange={e => setBankForm({ ...bankForm, account_number: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="usd-bank-ifsc-code" className="label">IFSC Code</label>
                                    <input id="usd-bank-ifsc-code" type="text" className="input uppercase"
                                        value={bankForm.ifsc_code} onChange={e => setBankForm({ ...bankForm, ifsc_code: e.target.value.toUpperCase() })} />
                                </div>
                                <div>
                                    <label htmlFor="usd-bank-bank-name" className="label">Bank Name</label>
                                    <input id="usd-bank-bank-name" type="text" className="input"
                                        value={bankForm.bank_name} onChange={e => setBankForm({ ...bankForm, bank_name: e.target.value })} />
                                </div>
                            </div>
                        </div>
                        <div className="form-section">
                            <h3 className="section-title mb-3">Statutory Details</h3>
                            <div className="form-grid">
                                <div>
                                    <label htmlFor="usd-bank-pan-number" className="label">PAN Number</label>
                                    <input id="usd-bank-pan-number" type="text" className="input uppercase"
                                        value={bankForm.pan_number} onChange={e => setBankForm({ ...bankForm, pan_number: e.target.value.toUpperCase() })} />
                                </div>
                                <div>
                                    <label htmlFor="usd-bank-aadhaar-number" className="label">Aadhaar Number</label>
                                    <input id="usd-bank-aadhaar-number" type="text" className="input"
                                        value={bankForm.aadhaar_number} onChange={e => setBankForm({ ...bankForm, aadhaar_number: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="usd-bank-pf-number" className="label">UAN / PF Number</label>
                                    <input id="usd-bank-pf-number" type="text" className="input"
                                        value={bankForm.pf_number} onChange={e => setBankForm({ ...bankForm, pf_number: e.target.value })} />
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Tab: Salary & Payroll */}
                {activeTab === 'salary' && showSalaryTab && (
                    <div className="space-y-5">
                        <div className="form-section">
                            <h3 className="section-title mb-3">Salary Details</h3>
                            <div className="form-grid">
                                <div>
                                    <label htmlFor="usd-salary-basic-salary" className="label">Basic Salary</label>
                                    <input id="usd-salary-basic-salary" type="number" className="input"
                                        value={salaryForm.basic_salary} onChange={e => setSalaryForm({ ...salaryForm, basic_salary: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="usd-salary-gross-salary" className="label">Gross Salary</label>
                                    <input id="usd-salary-gross-salary" type="number" className="input"
                                        value={salaryForm.gross_salary} onChange={e => setSalaryForm({ ...salaryForm, gross_salary: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="usd-salary-effective-from" className="label">Effective From</label>
                                    <input id="usd-salary-effective-from" type="date" className="input"
                                        value={salaryForm.effective_from} onChange={e => setSalaryForm({ ...salaryForm, effective_from: e.target.value })} />
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Tab: Documents */}
                {activeTab === 'documents' && showDocumentsTab && (
                    <StaffDocuments staffId={staffId} mode="edit" />
                )}

                {/* Tab: Login & Access */}
                {activeTab === 'login' && showLoginTab && (
                    <div className="space-y-5">
                        <div>
                            <label htmlFor="usd-roleId" className="label">Update Role Assignment</label>
                            <select id="usd-roleId" className="select max-w-md"
                                value={roleId} onChange={e => setRoleId(e.target.value)}>
                                <option value="">No Change</option>
                                {roles.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
                            </select>
                        </div>
                    </div>
                )}

                {/* Footer Controls */}
                <div className="mt-6 flex flex-col-reverse gap-2 border-t border-neutral-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
                    <button type="button" onClick={onClose} disabled={saving} className="btn btn-ghost w-full sm:w-auto">
                        Cancel
                    </button>
                    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
                        {activeIndex > 0 && (
                            <button
                                type="button"
                                onClick={() => setActiveTab(tabs[activeIndex - 1].id)}
                                className="btn btn-secondary w-full sm:w-auto"
                            >
                                ← Back
                            </button>
                        )}
                        {tabs.findIndex(t => t.id === activeTab) < tabs.length - 1 && (
                            <button
                                type="button"
                                onClick={() => setActiveTab(tabs[tabs.findIndex(t => t.id === activeTab) + 1].id)}
                                className="btn btn-secondary w-full sm:w-auto"
                            >
                                Next Step →
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={handleSubmit}
                            disabled={saving}
                            className="btn btn-primary w-full sm:w-auto"
                        >
                            {saving ? 'Updating...' : 'Save & Update Staff'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
