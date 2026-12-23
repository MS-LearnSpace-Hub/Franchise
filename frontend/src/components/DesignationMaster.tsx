import React, { useState, useEffect, useCallback } from 'react';
import api from '../api';
import { Alert, Badge, EmptyState, LoadingState } from '../ui';

interface Designation {
    id: number;
    department_id: number;
    department_name: string;
    designation_code: string;
    designation_name: string;
    description: string;
    display_order: number;
    status: string;
}

export const DesignationMaster: React.FC = () => {
    const [designations, setDesignations] = useState<Designation[]>([]);
    const [departments, setDepartments] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [msg, setMsg] = useState<{ type: 'success' | 'error', text: string } | null>(null);
    const [editingId, setEditingId] = useState<number | null>(null);

    const [form, setForm] = useState({
        department_id: '',
        designation_code: '',
        designation_name: '',
        description: '',
        display_order: 0,
        status: 'ACTIVE'
    });

    const fetchData = useCallback(async () => {
        const schoolId = localStorage.getItem('currentSchoolId');
        if (!schoolId || schoolId === 'all') return;
        setLoading(true);
        try {
            const [desigRes, deptRes] = await Promise.all([
                api.get('/hr/designations'),
                api.get('/hr/departments')
            ]);
            setDesignations(desigRes.data || []);
            setDepartments(deptRes.data || []);
        } catch (e: any) {
            console.error('Failed to load data', e);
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
            const payload = {
                ...form,
                department_id: Number(form.department_id)
            };
            if (editingId) {
                await api.put(`/hr/designations/${editingId}`, payload);
                setMsg({ type: 'success', text: 'Designation updated successfully' });
            } else {
                await api.post('/hr/designations', payload);
                setMsg({ type: 'success', text: 'Designation created successfully' });
            }
            setForm({ department_id: '', designation_code: '', designation_name: '', description: '', display_order: 0, status: 'ACTIVE' });
            setEditingId(null);
            fetchData();
        } catch (e: any) {
            setMsg({ type: 'error', text: e.response?.data?.error || `Failed to ${editingId ? 'update' : 'create'} designation` });
        }
    };

    const handleEdit = (d: Designation) => {
        setEditingId(d.id);
        setForm({
            department_id: String(d.department_id),
            designation_code: d.designation_code,
            designation_name: d.designation_name,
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
                    title="Designation Master"
                    description="Please select a specific school from the top navigation to view and manage designations."
                />
            </div>
        );
    }

    return (
        <div>
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title">Designation Master</h2>
                    <p className="page-subtitle">Job titles, grouped by department.</p>
                </div>
            </div>

            <div className="space-y-4">
                {msg && (
                    <Alert tone={msg.type === 'success' ? 'success' : 'danger'}>{msg.text}</Alert>
                )}

                <section className="card">
                    <div className="card-header">
                        <h3 className="section-title">{editingId ? 'Edit Designation' : 'New Designation'}</h3>
                    </div>
                    <form onSubmit={handleSubmit} className="card-body space-y-4">
                        <div className="form-grid">
                            <div>
                                <label htmlFor="desig-department" className="label label-required">Department</label>
                                <select id="desig-department" required value={form.department_id} onChange={e => setForm({ ...form, department_id: e.target.value })} className="select">
                                    <option value="">Select Department</option>
                                    {departments.map(d => <option key={d.id} value={d.id}>{d.department_name}</option>)}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="desig-code" className="label label-required">Code</label>
                                <input id="desig-code" type="text" required value={form.designation_code} onChange={e => setForm({ ...form, designation_code: e.target.value.replace(/^0+/, '') })} disabled={!!editingId} className="input disabled:bg-neutral-100" />
                            </div>
                            <div>
                                <label htmlFor="desig-name" className="label label-required">Name</label>
                                <input id="desig-name" type="text" required value={form.designation_name} onChange={e => setForm({ ...form, designation_name: e.target.value })} className="input" />
                            </div>
                        </div>
                        <div className="form-actions">
                            {editingId && (
                                <button type="button" onClick={() => { setEditingId(null); setForm({ department_id: '', designation_code: '', designation_name: '', description: '', display_order: 0, status: 'ACTIVE' }); }} className="btn btn-secondary">Cancel</button>
                            )}
                            <button type="submit" className="btn btn-primary">{editingId ? 'Update' : 'Save'} Designation</button>
                        </div>
                    </form>
                </section>

                <div className="table-wrap">
                    <table className="data-table table-stack">
                        <thead>
                            <tr>
                                <th>Department</th>
                                <th>Code</th>
                                <th>Name</th>
                                <th>Status</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading ? <tr><td colSpan={4}><LoadingState className="py-6" /></td></tr> :
                                designations.map(d => (
                                    <tr key={d.id}>
                                        <td data-label="Department">{d.department_name}</td>
                                        <td data-label="Code">{d.designation_code}</td>
                                        <td data-label="Name" data-primary>{d.designation_name}</td>
                                        <td data-label="Status">
                                            <Badge tone={d.status === 'ACTIVE' ? 'success' : 'danger'} dot>
                                                {d.status}
                                            </Badge>
                                        </td>
                                    </tr>
                                ))
                            }
                            {!loading && designations.length === 0 && (
                                <tr><td colSpan={4}><EmptyState title="No designations found" className="py-8" /></td></tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};

export default DesignationMaster;
