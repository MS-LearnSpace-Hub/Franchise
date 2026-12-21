import React, { useState, useEffect, useCallback } from 'react';
import api from '../api';
import { Alert, Badge, EmptyState, LoadingState } from '../ui';

interface Shift {
    id: number;
    shift_code: string;
    shift_name: string;
    start_time: string;
    end_time: string;
    grace_in_minutes: number;
    grace_out_minutes: number;
    status: string;
}

export const ShiftMaster: React.FC = () => {
    const [shifts, setShifts] = useState<Shift[]>([]);
    const [loading, setLoading] = useState(false);
    const [msg, setMsg] = useState<{ type: 'success' | 'error', text: string } | null>(null);
    const [editingId, setEditingId] = useState<number | null>(null);

    const [form, setForm] = useState({
        shift_code: '',
        shift_name: '',
        start_time: '',
        end_time: '',
        grace_in_minutes: 0,
        grace_out_minutes: 0,
        status: 'ACTIVE'
    });

    const fetchShifts = useCallback(async () => {
        const schoolId = localStorage.getItem('currentSchoolId');
        if (!schoolId || schoolId === 'all') return;
        setLoading(true);
        try {
            const res = await api.get('/hr/shifts');
            setShifts(res.data || []);
        } catch (e: any) {
            console.error('Failed to load shifts', e);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchShifts();
    }, [fetchShifts]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            if (editingId) {
                await api.put(`/hr/shifts/${editingId}`, form);
                setMsg({ type: 'success', text: 'Shift updated successfully' });
            } else {
                await api.post('/hr/shifts', form);
                setMsg({ type: 'success', text: 'Shift created successfully' });
            }
            setForm({ shift_code: '', shift_name: '', start_time: '', end_time: '', grace_in_minutes: 0, grace_out_minutes: 0, status: 'ACTIVE' });
            setEditingId(null);
            fetchShifts();
        } catch (e: any) {
            setMsg({ type: 'error', text: e.response?.data?.error || `Failed to ${editingId ? 'update' : 'create'} shift` });
        }
    };

    const handleEdit = (s: Shift) => {
        setEditingId(s.id);
        setForm({
            shift_code: s.shift_code,
            shift_name: s.shift_name,
            start_time: s.start_time,
            end_time: s.end_time,
            grace_in_minutes: s.grace_in_minutes || 0,
            grace_out_minutes: s.grace_out_minutes || 0,
            status: s.status || 'ACTIVE'
        });
    };

    const currentSchoolId = localStorage.getItem('currentSchoolId');
    if (!currentSchoolId || currentSchoolId === 'all') {
        return (
            <div className="card">
                <EmptyState
                    title="Shift Master"
                    description="Please select a specific school from the top navigation to view and manage shifts."
                />
            </div>
        );
    }

    return (
        <div>
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title">Shift Master</h2>
                    <p className="page-subtitle">Working shifts, timings and grace periods.</p>
                </div>
            </div>

            <div className="space-y-4">
                {msg && (
                    <Alert tone={msg.type === 'success' ? 'success' : 'danger'}>{msg.text}</Alert>
                )}

                <section className="card">
                    <div className="card-header">
                        <h3 className="section-title">{editingId ? 'Edit Shift' : 'New Shift'}</h3>
                    </div>
                    <form onSubmit={handleSubmit} className="card-body space-y-4">
                        <div className="form-grid">
                            <div>
                                <label htmlFor="shift-code" className="label label-required">Code</label>
                                <input id="shift-code" type="text" required value={form.shift_code} onChange={e => setForm({...form, shift_code: e.target.value})} disabled={!!editingId} className="input disabled:bg-neutral-100" />
                            </div>
                            <div>
                                <label htmlFor="shift-name" className="label label-required">Name</label>
                                <input id="shift-name" type="text" required value={form.shift_name} onChange={e => setForm({...form, shift_name: e.target.value})} className="input" />
                            </div>
                            <div>
                                <label htmlFor="shift-start" className="label label-required">Start Time</label>
                                <input id="shift-start" type="time" required value={form.start_time} onChange={e => setForm({...form, start_time: e.target.value})} className="input" />
                            </div>
                            <div>
                                <label htmlFor="shift-end" className="label label-required">End Time</label>
                                <input id="shift-end" type="time" required value={form.end_time} onChange={e => setForm({...form, end_time: e.target.value})} className="input" />
                            </div>
                            <div>
                                <label htmlFor="shift-grace-in" className="label">Grace In (mins)</label>
                                <input id="shift-grace-in" type="number" value={form.grace_in_minutes} onChange={e => setForm({...form, grace_in_minutes: Number(e.target.value)})} className="input" />
                            </div>
                            <div>
                                <label htmlFor="shift-grace-out" className="label">Grace Out (mins)</label>
                                <input id="shift-grace-out" type="number" value={form.grace_out_minutes} onChange={e => setForm({...form, grace_out_minutes: Number(e.target.value)})} className="input" />
                            </div>
                        </div>
                        <div className="form-actions">
                            {editingId && (
                                <button type="button" onClick={() => { setEditingId(null); setForm({ shift_code: '', shift_name: '', start_time: '', end_time: '', grace_in_minutes: 0, grace_out_minutes: 0, status: 'ACTIVE' }); }} className="btn btn-secondary">Cancel</button>
                            )}
                            <button type="submit" className="btn btn-primary">{editingId ? 'Update' : 'Save'} Shift</button>
                        </div>
                    </form>
                </section>

                <div className="table-wrap">
                    <table className="data-table table-stack">
                        <thead>
                            <tr>
                                <th>Code</th>
                                <th>Name</th>
                                <th>Timings</th>
                                <th>Status</th>
                                <th className="actions">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading ? <tr><td colSpan={5}><LoadingState className="py-6" /></td></tr> :
                                shifts.map(s => (
                                    <tr key={s.id}>
                                        <td data-label="Code">{s.shift_code}</td>
                                        <td data-label="Name" data-primary>{s.shift_name}</td>
                                        <td data-label="Timings">{s.start_time} - {s.end_time}</td>
                                        <td data-label="Status">
                                            <Badge tone={s.status === 'ACTIVE' ? 'success' : 'danger'} dot>
                                                {s.status}
                                            </Badge>
                                        </td>
                                        <td className="actions">
                                            <button onClick={() => handleEdit(s)} className="btn btn-ghost btn-sm text-primary-700">Edit</button>
                                        </td>
                                    </tr>
                                ))
                            }
                            {!loading && shifts.length === 0 && (
                                <tr><td colSpan={5}><EmptyState title="No shifts found" className="py-8" /></td></tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};

export default ShiftMaster;
