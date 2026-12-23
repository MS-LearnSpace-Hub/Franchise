import React, { useState, useEffect, useCallback } from 'react';
import api from '../api';
import { Alert, Badge, EmptyState, LoadingState } from '../ui';

interface Department {
    id: number;
    department_code: string;
    department_name: string;
    description: string;
    display_order: number;
    status: string;
}

export const DepartmentMaster: React.FC = () => {
    const [departments, setDepartments] = useState<Department[]>([]);
    const [loading, setLoading] = useState(false);
    const [msg, setMsg] = useState<{ type: 'success' | 'error', text: string } | null>(null);
    const [editingId, setEditingId] = useState<number | null>(null);


    const [form, setForm] = useState({
        department_code: '',
        department_name: '',
        description: '',
        display_order: 0,
        status: 'ACTIVE'
    });

    const fetchData = useCallback(async () => {
        const schoolId = localStorage.getItem('currentSchoolId');
        if (!schoolId || schoolId === 'all') return;
        setLoading(true);
        try {
            const res = await api.get('/hr/departments');
            setDepartments(res.data || []);
        } catch (e: any) {
            console.error('Failed to load departments', e);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            if (editingId) {
                await api.put(`/hr/departments/${editingId}`, form);
                setMsg({ type: 'success', text: 'Department updated successfully' });
            } else {
                await api.post('/hr/departments', form);
            }
            setForm({ department_code: '', department_name: '', description: '', display_order: 0, status: 'ACTIVE' });
            setEditingId(null);
            fetchData();
            setMsg({ type: 'success', text: editingId ? 'Department updated successfully' : 'Department created successfully' });
        } catch (e: any) {
            setMsg({ type: 'error', text: e.response?.data?.error || `Failed to ${editingId ? 'update' : 'create'} department` });
        }
    };

    const handleEdit = (d: Department) => {
        setEditingId(d.id);
        setForm({
            department_code: d.department_code,
            department_name: d.department_name,
            description: d.description || '',
            display_order: d.display_order || 0,
            status: d.status || 'ACTIVE'
        });
    };

    const currentSchoolId = localStorage.getItem('currentSchoolId');
    if (!currentSchoolId || currentSchoolId === 'all') {
        return (
            <div className="card">
                <EmptyState
                    title="Department Master"
                    description="Please select a specific school from the top navigation to view and manage departments."
                />
            </div>
        );
    }

    return (
        <div>
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title">Department Master</h2>
                    <p className="page-subtitle">Departments used to group staff and designations.</p>
                </div>
            </div>

            <div className="space-y-4">
                {msg && (
                    <Alert tone={msg.type === 'success' ? 'success' : 'danger'}>{msg.text}</Alert>
                )}

                <section className="card">
                    <div className="card-header">
                        <h3 className="section-title">{editingId ? 'Edit Department' : 'New Department'}</h3>
                    </div>
                    <form onSubmit={handleSubmit} className="card-body space-y-4">
                        <div className="form-grid">
                            <div>
                                <label htmlFor="dept-code" className="label label-required">Code</label>
                                <input id="dept-code" type="text" inputMode="numeric" required value={form.department_code} onChange={e => setForm({ ...form, department_code: e.target.value.replace(/\D/g, '').replace(/^0+/, '') })} disabled={!!editingId} className="input disabled:bg-neutral-100" />
                            </div>
                            <div>
                                <label htmlFor="dept-name" className="label label-required">Name</label>
                                <input id="dept-name" type="text" required value={form.department_name} onChange={e => setForm({ ...form, department_name: e.target.value })} className="input" />
                            </div>
                            <div className="sm:col-span-2 lg:col-span-1">
                                <label htmlFor="dept-description" className="label">Description</label>
                                <input id="dept-description" type="text" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} className="input" />
                            </div>
                        </div>
                        <div className="form-actions">
                            {editingId && (
                                <button type="button" onClick={() => { setEditingId(null); setForm({ department_code: '', department_name: '', description: '', display_order: 0, status: 'ACTIVE' }); }} className="btn btn-secondary">Cancel</button>
                            )}
                            <button type="submit" className="btn btn-primary">{editingId ? 'Update' : 'Save'} Department</button>
                        </div>
                    </form>
                </section>

                <div className="table-wrap">
                    <table className="data-table table-stack">
                        <thead>
                            <tr>
                                <th>Code</th>
                                <th>Name</th>
                                <th>Status</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading ? <tr><td colSpan={3}><LoadingState className="py-6" /></td></tr> :
                                departments.map(d => (
                                    <tr key={d.id}>
                                        <td data-label="Code">{d.department_code}</td>
                                        <td data-label="Name" data-primary>{d.department_name}</td>
                                        <td data-label="Status">
                                            <Badge tone={d.status === 'ACTIVE' ? 'success' : 'danger'} dot>
                                                {d.status}
                                            </Badge>
                                        </td>
                                    </tr>
                                ))
                            }
                            {!loading && departments.length === 0 && (
                                <tr><td colSpan={3}><EmptyState title="No departments found" className="py-8" /></td></tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};

export default DepartmentMaster;
