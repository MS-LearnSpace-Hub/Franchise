import React, { useState, useEffect, useCallback } from 'react';
import api from '../../api';
import { useAuth } from '../../contexts/AuthContext';
import { Alert, Badge, EmptyState, LoadingState } from '../../ui';


interface DocumentType {
    id: number;
    code: string;
    name: string;
    description: string | null;
    is_required: boolean;
    allowed_extensions: string;
    max_file_size: number;
    requires_expiry: boolean;
    requires_document_number: boolean;
    is_active: boolean;
}

export const StaffDocumentTypeMaster: React.FC = () => {
    const { hasPermission } = useAuth();
    const canWrite = hasPermission('hr.hr.staff-document-types', 'write');

    const [list, setList] = useState<DocumentType[]>([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [showForm, setShowForm] = useState(false);
    const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [editingId, setEditingId] = useState<number | null>(null);

    const blank = { 
        code: '', 
        name: '', 
        description: '', 
        is_required: false, 
        allowed_extensions: 'pdf,jpg,jpeg,png', 
        max_file_size: 5242880, 
        requires_expiry: false, 
        requires_document_number: false, 
        is_active: true 
    };
    
    const [form, setForm] = useState(blank);

    const fetchData = useCallback(async () => {
        const schoolId = localStorage.getItem('currentSchoolId');
        if ((!schoolId || schoolId === 'all') && user?.role !== 'SuperAdmin') return;
        setLoading(true);
        try {
            const res = await api.get('/hr/staff-document-types');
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
            if (editingId) {
                await api.put(`/hr/staff-document-types/${editingId}`, form);
                setMsg({ type: 'success', text: 'Document Type updated successfully.' });
            } else {
                await api.post('/hr/staff-document-types', form);
                setMsg({ type: 'success', text: 'Document Type created successfully.' });
            }
            setShowForm(false);
            fetchData();
        } catch (err: any) {
            setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to save Document Type.' });
        } finally {
            setSaving(false);
        }
    };

    const handleEdit = (item: DocumentType) => {
        setForm({ ...item, description: item.description || '' });
        setEditingId(item.id);
        setShowForm(true);
        setMsg(null);
    };

    return (
        <div>
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title">Staff Document Types</h2>
                    <p className="page-subtitle">Document categories collected from staff, with upload rules.</p>
                </div>
                {canWrite && !showForm && (
                    <button
                        onClick={() => { setForm(blank); setEditingId(null); setShowForm(true); setMsg(null); }}
                        className="btn btn-primary w-full sm:w-auto"
                    >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" /></svg>
                        Add Document Type
                    </button>
                )}
            </div>

            <div className="space-y-4">
                {msg && (
                    <Alert tone={msg.type === 'success' ? 'success' : 'danger'}>{msg.text}</Alert>
                )}

                {showForm ? (
                    <section className="card">
                        <div className="card-header">
                            <h3 className="section-title">{editingId ? 'Edit' : 'Add'} Document Type</h3>
                        </div>
                        <form onSubmit={handleSubmit} className="card-body space-y-4">
                            <div className="form-grid">
                                <div>
                                    <label htmlFor="doctype-code" className="label label-required">Type Code</label>
                                    <input
                                        id="doctype-code"
                                        type="text"
                                        required
                                        disabled={!!editingId}
                                        value={form.code}
                                        onChange={e => setForm({ ...form, code: e.target.value.toUpperCase() })}
                                        className="input disabled:bg-neutral-100"
                                        placeholder="e.g. AADHAAR"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="doctype-name" className="label label-required">Type Name</label>
                                    <input
                                        id="doctype-name"
                                        type="text"
                                        required
                                        value={form.name}
                                        onChange={e => setForm({ ...form, name: e.target.value })}
                                        className="input"
                                        placeholder="e.g. Aadhaar Card"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="doctype-description" className="label">Description</label>
                                    <input
                                        id="doctype-description"
                                        type="text"
                                        value={form.description}
                                        onChange={e => setForm({ ...form, description: e.target.value })}
                                        className="input"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="doctype-extensions" className="label">Allowed Extensions</label>
                                    <input
                                        id="doctype-extensions"
                                        type="text"
                                        value={form.allowed_extensions}
                                        onChange={e => setForm({ ...form, allowed_extensions: e.target.value })}
                                        className="input"
                                        placeholder="pdf,jpg,jpeg,png"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="doctype-size" className="label">Max File Size (MB)</label>
                                    <input
                                        id="doctype-size"
                                        type="number"
                                        min="1"
                                        value={Math.round(form.max_file_size / 1048576)}
                                        onChange={e => setForm({ ...form, max_file_size: parseInt(e.target.value) * 1048576 })}
                                        className="input"
                                    />
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-x-6 gap-y-3">
                                <label className="flex min-h-[2.25rem] items-center gap-2 text-sm text-neutral-700">
                                    <input
                                        type="checkbox"
                                        checked={form.is_required}
                                        onChange={e => setForm({ ...form, is_required: e.target.checked })}
                                        className="h-4 w-4 rounded border-neutral-300 text-primary-600 focus:ring-primary-500"
                                    />
                                    Mandatory
                                </label>
                                <label className="flex min-h-[2.25rem] items-center gap-2 text-sm text-neutral-700">
                                    <input
                                        type="checkbox"
                                        checked={form.requires_document_number}
                                        onChange={e => setForm({ ...form, requires_document_number: e.target.checked })}
                                        className="h-4 w-4 rounded border-neutral-300 text-primary-600 focus:ring-primary-500"
                                    />
                                    Requires Number
                                </label>
                                <label className="flex min-h-[2.25rem] items-center gap-2 text-sm text-neutral-700">
                                    <input
                                        type="checkbox"
                                        checked={form.requires_expiry}
                                        onChange={e => setForm({ ...form, requires_expiry: e.target.checked })}
                                        className="h-4 w-4 rounded border-neutral-300 text-primary-600 focus:ring-primary-500"
                                    />
                                    Requires Expiry Date
                                </label>
                                <label className="flex min-h-[2.25rem] items-center gap-2 text-sm text-neutral-700">
                                    <input
                                        type="checkbox"
                                        checked={form.is_active}
                                        onChange={e => setForm({ ...form, is_active: e.target.checked })}
                                        className="h-4 w-4 rounded border-neutral-300 text-primary-600 focus:ring-primary-500"
                                    />
                                    Active
                                </label>
                            </div>
                            <div className="form-actions">
                                <button type="button" onClick={() => setShowForm(false)} className="btn btn-secondary">Cancel</button>
                                <button type="submit" disabled={saving} className="btn btn-primary">
                                    {saving ? 'Saving...' : 'Save'}
                                </button>
                            </div>
                        </form>
                    </section>
                ) : (
                    <div>
                        {loading ? (
                            <div className="card"><LoadingState /></div>
                        ) : list.length === 0 ? (
                            <div className="card"><EmptyState title="No Document Types Found" /></div>
                        ) : (
                            <div className="table-wrap">
                                <table className="data-table table-stack">
                                    <thead>
                                        <tr>
                                            <th>Code</th>
                                            <th>Name</th>
                                            <th>Extensions</th>
                                            <th>Required</th>
                                            <th>Status</th>
                                            {canWrite && <th className="actions">Actions</th>}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {list.map((t) => (
                                            <tr key={t.id}>
                                                <td data-label="Code" className="font-medium">{t.code}</td>
                                                <td data-label="Name" data-primary>
                                                    <div>
                                                        {t.name}
                                                        {t.description && <div className="mt-0.5 text-xs font-normal text-neutral-500">{t.description}</div>}
                                                    </div>
                                                </td>
                                                <td data-label="Extensions">{t.allowed_extensions}</td>
                                                <td data-label="Required">
                                                    {t.is_required ? <span className="font-medium text-danger-600">Yes</span> : <span className="text-neutral-500">No</span>}
                                                </td>
                                                <td data-label="Status">
                                                    <Badge tone={t.is_active ? 'success' : 'danger'} dot>
                                                        {t.is_active ? 'Active' : 'Inactive'}
                                                    </Badge>
                                                </td>
                                                {canWrite && (
                                                    <td className="actions">
                                                        <button onClick={() => handleEdit(t)} className="btn btn-ghost btn-sm text-primary-700" title="Edit">
                                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
                                                            Edit
                                                        </button>
                                                    </td>
                                                )}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};
