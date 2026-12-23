import React, { useState, useEffect, useCallback } from 'react';
import api from '../api';
import { useAuth } from '../contexts/AuthContext';
import { Alert, Badge, EmptyState, LoadingState } from '../ui';

interface StaffStatus {
    id: number;
    status_code: string;
    status_name: string;
    description: string | null;
    display_order: number;
    is_active: boolean;
    status_type: 'ACTIVE' | 'INACTIVE';
}

const statusBadgeColor: Record<string, string> = {
    ACTIVE: 'badge-success',
    PROBATION: 'badge-warning',
    NOTICE_PERIOD: 'badge-warning',
    SUSPENDED: 'badge-danger',
    RESIGNED: 'badge-neutral',
    TERMINATED: 'badge-danger',
    RETIRED: 'badge-primary',
};

export const StaffStatusMaster: React.FC = () => {
    const { hasPermission } = useAuth();
    const canWrite = hasPermission('hr.hr.staff-statuses', 'write');

    const [list, setList] = useState<StaffStatus[]>([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [showForm, setShowForm] = useState(false);
    const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [editingId, setEditingId] = useState<number | null>(null);

    const blank: any = { status_code: '', status_name: '', description: '', display_order: 0, is_active: true, status_type: 'ACTIVE' };
    const [form, setForm] = useState(blank);

    const fetchData = useCallback(async () => {
        const schoolId = localStorage.getItem('currentSchoolId');
        if (!schoolId || schoolId === 'all') return;
        setLoading(true);
        try {
            const res = await api.get('/hr/staff-statuses');
            setList(res.data || []);
        } catch {
            /* silent */
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        setMsg(null);
        try {
            const payload = {
                ...form,
                status_code: form.status_code.toUpperCase().replace(/\s+/g, '_').trim(),
                display_order: Number(form.display_order),
            };
            if (editingId) {
                await api.put(`/hr/staff-statuses/${editingId}`, payload);
                setMsg({ type: 'success', text: `Status "${form.status_name}" updated.` });
            } else {
                await api.post('/hr/staff-statuses', payload);
                setMsg({ type: 'success', text: `Status "${form.status_name}" created.` });
            }
            setForm(blank);
            setShowForm(false);
            fetchData();
        } catch (e: any) {
            setMsg({ type: 'error', text: e.response?.data?.error || 'Failed to create status.' });
        } finally {
            setSaving(false);
        }
    };

    const handleEdit = (s: StaffStatus) => {
        setEditingId(s.id);
        setForm({
            status_code: s.status_code,
            status_name: s.status_name,
            description: s.description || '',
            display_order: s.display_order || 0,
            is_active: s.is_active
        });
        setShowForm(true);
        window.scrollTo(0, 0);
    };

    const currentSchoolId = localStorage.getItem('currentSchoolId');
    if (!currentSchoolId || currentSchoolId === 'all') {
        return (
            <div className="card">
                <EmptyState
                    title="Staff Status Master"
                    description="Please select a specific school from the top navigation to view and manage staff statuses."
                />
            </div>
        );
    }

    return (
        <div>
            {/* Header */}
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title">Staff Status Master</h2>
                    <p className="page-subtitle">
                        Employment statuses — Active, Probation, Notice Period, etc.
                    </p>
                </div>
                {canWrite && (
                    <button
                        id="btn-add-status"
                        onClick={() => { setShowForm(!showForm); setMsg(null); }}
                        className={`btn w-full sm:w-auto ${showForm ? 'btn-secondary' : 'btn-primary'}`}
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={showForm ? "M6 18L18 6M6 6l12 12" : "M12 4v16m8-8H4"} />
                        </svg>
                        {showForm ? 'Cancel' : 'Add Status'}
                    </button>
                )}
            </div>

            <div className="space-y-4">
                {/* Message */}
                {msg && (
                    <Alert tone={msg.type === 'success' ? 'success' : 'danger'}>{msg.text}</Alert>
                )}

                {/* Form */}
                {showForm && canWrite && (
                    <section className="card">
                        <div className="card-header">
                            <h3 className="section-title">{editingId ? 'Edit Employment Status' : 'New Employment Status'}</h3>
                        </div>
                        <form onSubmit={handleSubmit} className="card-body space-y-4">
                            <div className="form-grid">
                                <div>
                                    <label htmlFor="status-code" className="label label-required">Status Code</label>
                                    <input
                                        id="status-code"
                                        className="input font-mono uppercase"
                                        placeholder="e.g. NOTICE_PERIOD"
                                        value={form.status_code}
                                        onChange={e => setForm({ ...form, status_code: e.target.value })}
                                        required
                                        maxLength={30}
                                    />
                                    <p className="field-hint">Use UPPER_SNAKE_CASE. Spaces auto-converted to underscores.</p>
                                </div>
                                <div>
                                    <label htmlFor="status-name" className="label label-required">Status Name</label>
                                    <input
                                        id="status-name"
                                        className="input"
                                        placeholder="e.g. Notice Period"
                                        value={form.status_name}
                                        onChange={e => setForm({ ...form, status_name: e.target.value })}
                                        required
                                    />
                                </div>
                                <div>
                                    <label htmlFor="status-description" className="label">Description</label>
                                    <input
                                        id="status-description"
                                        className="input"
                                        placeholder="Optional description"
                                        value={form.description}
                                        onChange={e => setForm({ ...form, description: e.target.value })}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="status-order" className="label">Display Order</label>
                                    <input
                                        id="status-order"
                                        type="number"
                                        className="input"
                                        value={form.display_order}
                                        onChange={e => setForm({ ...form, display_order: Number(e.target.value) })}
                                        min={0}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="status-type" className="label">Status Type</label>
                                    <select
                                        id="status-type"
                                        className="select"
                                        value={form.status_type}
                                        onChange={e => setForm({ ...form, status_type: e.target.value as 'ACTIVE' | 'INACTIVE' })}
                                    >
                                        <option value="ACTIVE">Active (Credentials Work)</option>
                                        <option value="INACTIVE">Inactive (Credentials Disabled)</option>
                                    </select>
                                </div>
                            </div>
                            <div className="form-actions">
                                <button type="button" onClick={() => setShowForm(false)} className="btn btn-secondary">
                                    Cancel
                                </button>
                                {editingId && (
                                    <button type="button" onClick={() => { setEditingId(null); setForm(blank); setShowForm(false); }} className="btn btn-secondary">Cancel</button>
                                )}
                                <button
                                    id="btn-save-status"
                                    type="submit"
                                    disabled={saving}
                                    className="btn btn-primary"
                                >
                                    {saving ? 'Saving…' : editingId ? 'Update Status' : 'Save Status'}
                                </button>
                            </div>
                        </form>
                    </section>
                )}

                {/* Table */}
                <div className="table-wrap">
                    <table className="data-table table-stack">
                        <thead>
                            <tr>
                                <th>#</th>
                                <th>Code</th>
                                <th>Status Name</th>
                                <th>Description</th>
                                <th className="num">Order</th>
                                <th>Type</th>
                                <th>Active</th>
                                {canWrite && <th className="actions">Actions</th>}
                            </tr>
                        </thead>
                        <tbody>
                            {list.map((s) => (
                                <tr key={s.id}>
                                    <td data-label="#" className="text-neutral-500">{s.id}</td>
                                    <td data-label="Code">
                                        <span className={`badge font-mono ${statusBadgeColor[s.status_code] ?? 'badge-neutral'}`}>
                                            {s.status_code}
                                        </span>
                                    </td>
                                    <td data-label="Status Name" data-primary className="font-semibold">{s.status_name}</td>
                                    <td data-label="Description" className="text-neutral-600">{s.description ?? '—'}</td>
                                    <td data-label="Order" className="num">{s.display_order}</td>
                                    <td data-label="Type">
                                        <Badge tone={s.status_type === 'ACTIVE' ? 'primary' : 'warning'}>
                                            {s.status_type}
                                        </Badge>
                                    </td>
                                    <td data-label="Active">
                                        <Badge tone={s.is_active ? 'success' : 'neutral'} dot>
                                            {s.is_active ? 'Active' : 'Inactive'}
                                        </Badge>
                                    </td>
                                    {canWrite && (
                                        <td className="actions">
                                            <button onClick={() => handleEdit(s)} className="btn btn-ghost btn-sm text-primary-700">Edit</button>
                                        </td>
                                    )}
                                </tr>
                            ))}
                            {list.length === 0 && (
                                <tr>
                                    <td colSpan={canWrite ? 8 : 7}>
                                        {loading ? <LoadingState className="py-6" /> : <EmptyState title="No statuses found." className="py-8" />}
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
