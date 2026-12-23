import React, { useState, useEffect, useCallback } from 'react';
import api from '../api';
import { useAuth } from '../contexts/AuthContext';
import StaffProfile from './StaffProfile';
import { EyeIcon, DashboardIcon } from './icons';
import { Alert, EmptyState, LoadingState } from '../ui';

// ─── Types ────────────────────────────────────────────────────────────────────

interface Staff {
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
    joining_date: string | null;
    branch_id: number | null;
    branch_name: string | null;
    school_name: string | null;
}

interface SelectOption {
    id: number;
    label: string;
    [key: string]: any;
}

// ─── Status badge helper ──────────────────────────────────────────────────────

const statusColor: Record<string, string> = {
    ACTIVE: 'badge-success',
    PROBATION: 'badge-warning',
    NOTICE_PERIOD: 'badge-warning',
    SUSPENDED: 'badge-danger',
    RESIGNED: 'badge-neutral',
    TERMINATED: 'badge-danger',
    RETIRED: 'badge-primary',
};

// ─── Component ────────────────────────────────────────────────────────────────

export default function StaffDirectory() {
    const { user, hasPermission } = useAuth();

    const canWrite = hasPermission('hr.hr.staff-master', 'write');

    // ── Available branches for scoping
    // SuperAdmin/Admin see all from allowed_branches; branch-level user sees only their branch
    const currentSchoolId = localStorage.getItem('currentSchoolId') || String(user?.school_id || '');
    const allowedBranches: Array<{ branch_id: number; branch_name: string; branch_code: string }> =
        (user?.allowed_branches ?? [])
            .filter((b: any) => {
                if (currentSchoolId && currentSchoolId !== 'All' && currentSchoolId !== 'null') {
                    return String(b.school_id) === currentSchoolId;
                }
                return true;
            })
            .map((b: any) => ({
                branch_id: b.branch_id,
                branch_name: b.branch_name,
                branch_code: b.branch_code,
            }));

    const isSingleBranch = allowedBranches.length <= 1;

    // ── State ─────────────────────────────────────────────────────────────────
    const [staffList, setStaffList] = useState<Staff[]>([]);
    const [departments, setDepartments] = useState<SelectOption[]>([]);
    const [designations, setDesignations] = useState<SelectOption[]>([]);
    const [shifts, setShifts] = useState<SelectOption[]>([]);
    const [roles, setRoles] = useState<SelectOption[]>([]);
    const [categories, setCategories] = useState<SelectOption[]>([]);
    const [statuses, setStatuses] = useState<SelectOption[]>([]);
    const [managers, setManagers] = useState<SelectOption[]>([]);  // reporting manager dropdown
    const [managerSearch, setManagerSearch] = useState('');
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [showForm, setShowForm] = useState(false);
    const [viewingStaffId, setViewingStaffId] = useState<number | null>(null);

    // ── Advanced Search State
    const [searchBranchId, setSearchBranchId] = useState<string>('');
    const [searchDeptId, setSearchDeptId] = useState<string>('');
    const [searchStatus, setSearchStatus] = useState<string>('');
    const [searchBy, setSearchBy] = useState<string>('staff_code');
    const [searchQuery, setSearchQuery] = useState<string>('');

    const [result, setResult] = useState<{
        success: boolean;
        staff_code?: string;
        employee_id?: string;
        biometric_id?: string;
        message: string;
    } | null>(null);

    // ── Form state ────────────────────────────────────────────────────────────
    const blankForm: any = {
        id: null,
        // Branch
        branch_id: isSingleBranch && allowedBranches[0] ? String(allowedBranches[0].branch_id) : '',
        // Personal
        first_name: '',
        middle_name: '',
        last_name: '',
        gender: 'MALE',
        date_of_birth: '',
        // Contact
        mobile: '',
        email: '',
        address: '',
        city: '',
        state: '',
        country: '',
        pincode: '',
        // Employment
        joining_date: '',
        confirmation_date: '',
        employment_type: 'PERMANENT',
        staff_category_id: '',
        staff_status_id: '',
        department_id: '',
        designation_id: '',
        default_shift_id: '',
        attendance_source: 'MANUAL',
        // System access
        role_id: '',
        // Identifiers
        staff_code: '',
        employee_id: '',
        biometric_id: '',
        reporting_manager_id: '',
    };

    const [form, setForm] = useState(blankForm);

    // ── Filtered designations by selected dept ────────────────────────────────
    const filteredDesignations = form.department_id
        ? designations.filter((d) => d.department_id === Number(form.department_id))
        : designations;

    // ── Data fetching ─────────────────────────────────────────────────────────
    const fetchMasterData = useCallback(async (branchId?: string) => {
        try {
            const params = branchId ? { branch_id: branchId } : {};
            const [deptRes, desigRes, shiftRes, catRes, statusRes, mgrRes] = await Promise.all([
                api.get('/hr/departments', { params }),
                api.get('/hr/designations', { params }),
                api.get('/hr/shifts', { params }),
                api.get('/hr/staff-categories', { params }),
                api.get('/hr/staff-statuses', { params }),
                api.get('/hr/staff/managers', { params }),
            ]);

            setDepartments(
                (deptRes.data || []).map((d: any) => ({
                    id: d.id,
                    // Show numeric code in label so HR knows what code to set in dept master
                    label: d.department_numeric_code
                        ? `${d.department_name} (${d.department_numeric_code})`
                        : d.department_name,
                    numeric_code: d.department_numeric_code,
                }))
            );
            setDesignations(
                (desigRes.data || []).map((d: any) => ({
                    id: d.id,
                    label: d.designation_name,
                    department_id: d.department_id,
                }))
            );
            setShifts(
                (shiftRes.data || []).map((s: any) => ({
                    id: s.id,
                    label: `${s.shift_name} (${s.start_time}–${s.end_time})`,
                }))
            );
            setCategories(
                (catRes.data || []).map((c: any) => ({ id: c.id, label: c.category_name }))
            );
            setStatuses(
                (statusRes.data || []).map((s: any) => ({ id: s.id, label: s.status_name }))
            );
            setManagers(
                (mgrRes.data || []).map((m: any) => ({
                    id: m.id,
                    label: m.display_name,
                    // Extra context for the dropdown option
                    sublabel: [m.designation_name, m.staff_code].filter(Boolean).join(' · '),
                    department_id: m.department_id
                }))
            );
        } catch (e) {
            console.error('Failed to load HR master data', e);
        }
    }, []);


    const fetchData = async () => {
        setLoading(true);
        try {
            const params: any = {};
            if (searchBranchId) params.branch_id = searchBranchId;
            if (searchDeptId) params.department_id = searchDeptId;
            if (searchStatus) params.status = searchStatus;
            if (searchQuery) {
                params.search_by = searchBy;
                params.search_query = searchQuery;
            }

            const staffRes = await api.get('/hr/staff', { params });
            setStaffList(staffRes.data || []);

            try {
                const roleRes = await api.get('/rbac/roles');
                setRoles((roleRes.data?.roles || []).map((r: any) => ({ id: r.id, label: r.name || r.role_name })));
            } catch (roleErr) {
                console.warn('Failed to load roles, ignoring.', roleErr);
            }
        } catch (e) {
            console.error('Failed to load HR data', e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        fetchMasterData(form.branch_id);
    }, [form.branch_id, fetchMasterData]);

    // ── Form helpers ──────────────────────────────────────────────────────────
    const set = (field: string, value: string) =>
        setForm((prev: any) => ({ ...prev, [field]: value }));

    const handleEdit = async (staffId: number) => {
        setResult(null);
        try {
            const res = await api.get(`/hr/staff/${staffId}`);
            const data = res.data;
            setForm({
                id: data.id,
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
                attendance_source: data.attendance_source || 'MANUAL',
                role_id: '', // Exclude role_id when editing
                staff_code: data.staff_code || '',
                employee_id: data.employee_id || '',
                biometric_id: data.biometric_id || '',
                reporting_manager_id: data.reporting_manager_id ? String(data.reporting_manager_id) : '',
            });
            setShowForm(true);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } catch (e) {
            console.error("Failed to load staff details", e);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        setResult(null);
        try {
            const payload = {
                ...form,
                branch_id: form.branch_id ? Number(form.branch_id) : null,
                department_id: form.department_id ? Number(form.department_id) : null,
                designation_id: form.designation_id ? Number(form.designation_id) : null,
                default_shift_id: form.default_shift_id ? Number(form.default_shift_id) : null,
                staff_category_id: form.staff_category_id ? Number(form.staff_category_id) : null,
                staff_status_id: form.staff_status_id ? Number(form.staff_status_id) : null,
                role_id: form.role_id ? Number(form.role_id) : null,
                reporting_manager_id: form.reporting_manager_id ? Number(form.reporting_manager_id) : null,
            };

            let res;
            if (form.id) {
                res = await api.put(`/hr/staff/${form.id}`, payload);
            } else {
                res = await api.post('/hr/staff', payload);
            }

            setResult({
                success: true,
                staff_code: res.data.staff_code,
                employee_id: res.data.employee_id,
                biometric_id: res.data.biometric_id,
                message: res.data.message,
            });
            setForm(blankForm);
            setShowForm(false);
            fetchData();
        } catch (e: any) {
            setResult({
                success: false,
                message: e.response?.data?.error || 'Failed to save staff. Please try again.',
            });
        } finally {
            setSaving(false);
        }
    };

    // ── Filtered list ─────────────────────────────────────────────────────────
    const filteredStaff = staffList;

    // ── Render helpers ────────────────────────────────────────────────────────
    const renderInput = ({ label, field, type = 'text', required = false, placeholder, disabled = false }: { label: string; field: string; type?: string; required?: boolean; placeholder?: string; disabled?: boolean }) => (
        <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1 uppercase tracking-wide">
                {label}{required && <span className="text-red-500 ml-0.5">*</span>}
            </label>
            <input
                type={type}
                className={`w-full text-sm border border-slate-300 rounded-lg px-3 py-2.5 outline-none transition ${disabled ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : 'bg-white focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500'}`}
                value={(form as any)[field] ?? ''}
                onChange={(e) => set(field, e.target.value)}
                required={required}
                placeholder={placeholder}
                disabled={disabled}
            />
        </div>
    );

    const renderSelect = ({
        label, field, options, required = false, placeholder
    }: {
        label: string; field: string; options: SelectOption[]; required?: boolean; placeholder?: string
    }) => (
        <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1 uppercase tracking-wide">
                {label}{required && <span className="text-red-500 ml-0.5">*</span>}
            </label>
            <select
                className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2.5 bg-white focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition"
                value={(form as any)[field] ?? ''}
                onChange={(e) => set(field, e.target.value)}
                required={required}
            >
                <option value="">{placeholder ?? `Select ${label}`}</option>
                {options.map((o) => (
                    <option key={o.id} value={o.id}>{o.label}</option>
                ))}
            </select>
        </div>
    );

    const renderStaticSelect = ({
        label, field, options, required = false
    }: {
        label: string; field: string; options: { value: string; label: string }[]; required?: boolean
    }) => (
        <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1 uppercase tracking-wide">
                {label}{required && <span className="text-red-500 ml-0.5">*</span>}
            </label>
            <select
                className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2.5 bg-white focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition"
                value={(form as any)[field] ?? ''}
                onChange={(e) => set(field, e.target.value)}
                required={required}
            >
                {options.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                ))}
            </select>
        </div>
    );

    // ── JSX ───────────────────────────────────────────────────────────────────
    if (viewingStaffId) {
        return <StaffProfile staffId={viewingStaffId} onBack={() => setViewingStaffId(null)} />;
    }

    return (
        <div>

            {/* ── Page header ──────────────────────────────────────────────── */}
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title">Search for Staff</h2>
                    <p className="page-subtitle">
                        {staffList.length} staff member{staffList.length !== 1 ? 's' : ''} registered
                    </p>
                </div>
            </div>

            <div className="space-y-4">
                {/* ── Result banner ─────────────────────────────────────────────── */}
                {result && (
                    result.success ? (
                        <Alert tone="success" title={result.message}>
                            <div className="mt-1 flex flex-wrap gap-2">
                                {result.staff_code && (
                                    <span className="badge border border-accent-200 bg-white font-mono text-accent-800">
                                        🪪 Staff Code: {result.staff_code}
                                    </span>
                                )}
                                {result.employee_id && (
                                    <span className="badge border border-primary-200 bg-white font-mono text-primary-800">
                                        🔑 Employee ID: {result.employee_id}
                                    </span>
                                )}
                                {result.staff_code && (
                                    <span className="badge badge-warning whitespace-normal text-left">
                                        🔐 Temporary password = Staff Code (must change on first login)
                                    </span>
                                )}
                            </div>
                        </Alert>
                    ) : (
                        <Alert tone="danger">{result.message}</Alert>
                    )
                )}

                {/* ── Add Staff Form ────────────────────────────────────────────── */}
                {/* ── Filters and List (Hidden when editing/adding) ──────────────── */}
                <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-end">
                    {/* Branch Dropdown */}
                    {!isSingleBranch && (
                        <div className="w-full sm:w-44">
                            <label htmlFor="staff-dir-branch" className="label">Branch</label>
                            <select
                                id="staff-dir-branch"
                                className="select"
                                value={searchBranchId}
                                onChange={(e) => setSearchBranchId(e.target.value)}
                            >
                                <option value="">-All Branches-</option>
                                {allowedBranches.map((b) => (
                                    <option key={b.branch_id} value={b.branch_id}>
                                        {b.branch_name}
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}

                    {/* Department Dropdown */}
                    <div className="w-full sm:w-44">
                        <label htmlFor="staff-dir-department" className="label">Department</label>
                        <select
                            id="staff-dir-department"
                            className="select"
                            value={searchDeptId}
                            onChange={(e) => setSearchDeptId(e.target.value)}
                        >
                            <option value="">All Departments</option>
                            {departments.map((d) => (
                                <option key={d.id} value={d.id}>{d.label}</option>
                            ))}
                        </select>
                    </div>

                    {/* Status Dropdown */}
                    <div className="w-full sm:w-36">
                        <label htmlFor="staff-dir-status" className="label">Status</label>
                        <select
                            id="staff-dir-status"
                            className="select"
                            value={searchStatus}
                            onChange={(e) => setSearchStatus(e.target.value)}
                        >
                            <option value="">All</option>
                            <option value="ACTIVE">Active</option>
                            <option value="INACTIVE">Inactive</option>
                        </select>
                    </div>

                    {/* Search By Dropdown */}
                    <div className="w-full sm:w-40">
                        <label htmlFor="staff-dir-search-by" className="label">Search By</label>
                        <select
                            id="staff-dir-search-by"
                            className="select"
                            value={searchBy}
                            onChange={(e) => setSearchBy(e.target.value)}
                        >
                            <option value="staff_code">Staff Code</option>
                            <option value="employee_id">Employee ID</option>
                            <option value="biometric_id">Biometric ID</option>
                            <option value="first_name">Staff Name</option>
                            <option value="mobile">Mobile</option>
                            <option value="email">Email</option>
                        </select>
                    </div>

                    {/* Search Input */}
                    <div className="w-full sm:min-w-[200px] sm:flex-1">
                        <label htmlFor="staff-dir-query" className="label">Search Query</label>
                        <input
                            id="staff-dir-query"
                            type="text"
                            placeholder="Search..."
                            className="input"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && fetchData()}
                        />
                    </div>

                    {/* Search Button */}
                    <div>
                        <button
                            onClick={fetchData}
                            className="btn btn-primary w-full sm:w-auto"
                        >
                            Search
                        </button>
                    </div>
                </div>
                <p className="text-xs text-neutral-500" aria-live="polite">
                    {loading ? 'Loading…' : `${filteredStaff.length} result${filteredStaff.length !== 1 ? 's' : ''}`}
                </p>

                {/* ── Staff Table ───────────────────────────────────────────────── */}
                <div className="table-wrap">
                    <table className="data-table table-stack">
                        <thead>
                            <tr>
                                <th>Employee</th>
                                <th>Category</th>
                                <th>Department / Designation</th>
                                <th>Type</th>
                                <th>School & Branch</th>
                                <th>Status</th>
                                <th>Contact</th>
                                {canWrite && <th className="actions">Actions</th>}
                            </tr>
                        </thead>
                        <tbody>
                            {filteredStaff.map((st) => (
                                <tr key={st.id}>
                                    <td data-label="Employee" data-primary>
                                        <div className="flex min-w-0 items-center gap-3">
                                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-50" aria-hidden="true">
                                                <span className="text-sm font-semibold text-primary-700">
                                                    {st.first_name?.[0] ?? '?'}
                                                </span>
                                            </div>
                                            <div className="min-w-0">
                                                <p className="font-semibold text-neutral-900">{st.display_name}</p>
                                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                                                    <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs font-normal text-neutral-600">
                                                        {st.staff_code}
                                                    </span>
                                                    {st.employee_id && (
                                                        <span className="rounded bg-primary-50 px-1.5 py-0.5 font-mono text-xs font-normal text-primary-700">
                                                            ID: {st.employee_id}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </td>
                                    <td data-label="Category">
                                        <span className="badge badge-neutral whitespace-normal">
                                            {st.staff_category_name ?? '—'}
                                        </span>
                                    </td>
                                    <td data-label="Department / Designation">
                                        <div>
                                            <p className="font-medium text-neutral-800">{st.department_name ?? '—'}</p>
                                            <p className="text-xs text-neutral-500">{st.designation_name ?? ''}</p>
                                        </div>
                                    </td>
                                    <td data-label="Type" className="text-xs capitalize text-neutral-600">
                                        {st.employment_type?.toLowerCase().replace('_', ' ') ?? '—'}
                                    </td>
                                    <td data-label="School & Branch">
                                        <div>
                                            <p className="font-medium text-neutral-800">{st.school_name ?? '—'}</p>
                                            <p className="text-xs text-neutral-500">{st.branch_name ?? '—'}</p>
                                        </div>
                                    </td>
                                    <td data-label="Status">
                                        <span className={`badge badge-dot ${statusColor[st.staff_status_name?.toUpperCase() ?? st.employment_status] ?? 'badge-neutral'}`}>
                                            {st.staff_status_name ?? st.employment_status}
                                        </span>
                                    </td>
                                    <td data-label="Contact" className="text-xs text-neutral-600">
                                        <div className="min-w-0">
                                            <p>{st.mobile ?? '—'}</p>
                                            <p className="max-w-[180px] truncate">{st.email ?? ''}</p>
                                        </div>
                                    </td>
                                    <td className="actions">
                                        <div className="flex justify-end gap-1">
                                            <button
                                                onClick={() => setViewingStaffId(st.id)}
                                                className="btn-icon text-primary-700"
                                                title="View Profile"
                                                aria-label="View Profile"
                                            >
                                                <EyeIcon className="w-5 h-5" />
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                            {filteredStaff.length === 0 && (
                                <tr>
                                    <td colSpan={canWrite ? 8 : 7}>
                                        {loading
                                            ? <LoadingState label="Loading staff…" />
                                            : <EmptyState title="No staff found" description="No staff found. Add your first staff member above." />}
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};

// ─── Section header sub-component ────────────────────────────────────────────

const SectionHeader: React.FC<{ icon: string; title: string; subtitle?: string }> = ({
    icon, title, subtitle
}) => (
    <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
        <span className="text-lg">{icon}</span>
        <div>
            <h4 className="text-sm font-bold text-slate-700">{title}</h4>
            {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
    </div>
);

