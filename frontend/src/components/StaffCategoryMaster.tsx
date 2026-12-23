import React, { useState, useEffect, useCallback } from 'react';
import api from '../api';
import { useAuth } from '../contexts/AuthContext';
import { Alert, Badge, EmptyState, LoadingState } from '../ui';

interface Category {
    id: number;
    category_code: string;
    category_name: string;
    description: string | null;
    display_order: number;
    is_active: boolean;
}

export const StaffCategoryMaster: React.FC = () => {
    const { hasPermission } = useAuth();
    const canWrite = hasPermission('hr.hr.staff-categories', 'write');

    const [list, setList]         = useState<Category[]>([]);
    const [loading, setLoading]   = useState(false);
    const [saving, setSaving]     = useState(false);
    const [showForm, setShowForm] = useState(false);
    const [msg, setMsg]           = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [editingId, setEditingId] = useState<number | null>(null);

    const blank = { category_code: '', category_name: '', description: '', display_order: 0, is_active: true };
    const [form, setForm] = useState(blank);

    const fetchData = useCallback(async () => {
        const schoolId = localStorage.getItem('currentSchoolId');
        if (!schoolId || schoolId === 'all') return;
        setLoading(true);
        try {
            const res = await api.get('/hr/staff-categories');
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
                category_code: form.category_code.toUpperCase().trim(),
                display_order: Number(form.display_order),
            };
            if (editingId) {
                await api.put(`/hr/staff-categories/${editingId}`, payload);
                setMsg({ type: 'success', text: `Category "${form.category_name}" updated.` });
            } else {
                await api.post('/hr/staff-categories', payload);
                setMsg({ type: 'success', text: `Category "${form.category_name}" created.` });
            }
            setForm(blank);
            setShowForm(false);
            fetchData();
        } catch (e: any) {
            setMsg({ type: 'error', text: e.response?.data?.error || 'Failed to create category.' });
        } finally {
            setSaving(false);
        }
    };

    const handleEdit = (c: Category) => {
        setEditingId(c.id);
        setForm({
            category_code: c.category_code,
            category_name: c.category_name,
            description: c.description || '',
            display_order: c.display_order || 0,
            is_active: c.is_active
        });
        setShowForm(true);
        window.scrollTo(0, 0);
    };

    const currentSchoolId = localStorage.getItem('currentSchoolId');
    if (!currentSchoolId || currentSchoolId === 'all') {
        return (
            <div className="card">
                <EmptyState
                    title="Staff Categories"
                    description="Please select a specific school from the top navigation to view and manage staff categories."
                />
            </div>
        );
    }

    return (
        <div>
            {/* Header */}
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title">Staff Categories</h2>
                    <p className="page-subtitle">
                        HR classification types — Teaching, Non-Teaching, Menial, etc.
                    </p>
                </div>
                {canWrite && (
                    <button
                        id="btn-add-category"
                        onClick={() => { setShowForm(!showForm); setMsg(null); }}
                        className={`btn w-full sm:w-auto ${showForm ? 'btn-secondary' : 'btn-primary'}`}
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={showForm ? "M6 18L18 6M6 6l12 12" : "M12 4v16m8-8H4"} />
                        </svg>
                        {showForm ? 'Cancel' : 'Add Category'}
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
                            <h3 className="section-title">{editingId ? 'Edit Staff Category' : 'New Staff Category'}</h3>
                        </div>
                        <form onSubmit={handleSubmit} className="card-body space-y-4">
                            <div className="form-grid">
                                <div>
                                    <label htmlFor="cat-code" className="label label-required">Category Code</label>
                                    <input
                                        id="cat-code"
                                        className="input font-mono uppercase disabled:bg-neutral-100"
                                        placeholder="e.g. TEACH"
                                        value={form.category_code}
                                        onChange={e => setForm({ ...form, category_code: e.target.value })}
                                        required
                                        maxLength={20}
                                        disabled={!!editingId}
                                    />
                                    <p className="field-hint">Short unique code. Stored as uppercase.</p>
                                </div>
                                <div>
                                    <label htmlFor="cat-name" className="label label-required">Category Name</label>
                                    <input
                                        id="cat-name"
                                        className="input"
                                        placeholder="e.g. Teaching"
                                        value={form.category_name}
                                        onChange={e => setForm({ ...form, category_name: e.target.value })}
                                        required
                                    />
                                </div>
                                <div>
                                    <label htmlFor="cat-description" className="label">Description</label>
                                    <input
                                        id="cat-description"
                                        className="input"
                                        placeholder="Optional description"
                                        value={form.description}
                                        onChange={e => setForm({ ...form, description: e.target.value })}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="cat-order" className="label">Display Order</label>
                                    <input
                                        id="cat-order"
                                        type="number"
                                        className="input"
                                        value={form.display_order}
                                        onChange={e => setForm({ ...form, display_order: Number(e.target.value) })}
                                        min={0}
                                    />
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
                                    id="btn-save-category"
                                    type="submit"
                                    disabled={saving}
                                    className="btn btn-primary"
                                >
                                    {saving ? 'Saving…' : editingId ? 'Update Category' : 'Save Category'}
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
                                <th>Name</th>
                                <th>Description</th>
                                <th className="num">Order</th>
                                <th>Status</th>
                                {canWrite && <th className="actions">Actions</th>}
                            </tr>
                        </thead>
                        <tbody>
                            {list.map((c) => (
                                <tr key={c.id}>
                                    <td data-label="#" className="text-neutral-500">{c.id}</td>
                                    <td data-label="Code">
                                        <span className="badge badge-primary font-mono">
                                            {c.category_code}
                                        </span>
                                    </td>
                                    <td data-label="Name" data-primary className="font-semibold">{c.category_name}</td>
                                    <td data-label="Description" className="text-neutral-600">{c.description ?? '—'}</td>
                                    <td data-label="Order" className="num">{c.display_order}</td>
                                    <td data-label="Status">
                                        <Badge tone={c.is_active ? 'success' : 'neutral'} dot>
                                            {c.is_active ? 'Active' : 'Inactive'}
                                        </Badge>
                                    </td>
                                    {canWrite && (
                                        <td className="actions">
                                            <button onClick={() => handleEdit(c)} className="btn btn-ghost btn-sm text-primary-700">Edit</button>
                                        </td>
                                    )}
                                </tr>
                            ))}
                            {list.length === 0 && (
                                <tr>
                                    <td colSpan={canWrite ? 7 : 6}>
                                        {loading ? <LoadingState className="py-6" /> : <EmptyState title="No categories found." className="py-8" />}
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
