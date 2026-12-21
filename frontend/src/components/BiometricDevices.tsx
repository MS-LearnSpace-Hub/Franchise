import React, { useState, useEffect, useCallback } from 'react';
import api from '../api';
import { Alert, Badge, EmptyState, LoadingState } from '../ui';

interface BiometricDevice {
    id: number;
    device_code: string;
    device_name: string;
    device_model: string;
    manufacturer: string;
    serial_number: string;
    ip_address: string;
    port: number;
    communication_type: string;
    communication_password?: string;
    sync_mode: string;
    sync_interval_minutes: number;
    timezone: string;
    status: string;
    last_seen: string | null;
    last_punch: string | null;
    firmware_version: string | null;
    sync_status: string | null;
    last_successful_sync: string | null;
    pending_punches: number | null;
}

export const BiometricDevices: React.FC = () => {
    const [devices, setDevices] = useState<BiometricDevice[]>([]);
    const [loading, setLoading] = useState(false);
    const [msg, setMsg] = useState<{ type: 'success' | 'error', text: string } | null>(null);
    const [editingId, setEditingId] = useState<number | null>(null);
    const currentSchoolId = localStorage.getItem('currentSchoolId');
    const branchId = localStorage.getItem('currentBranchId');

    const [form, setForm] = useState({
        device_code: '',
        device_name: '',
        device_model: '',
        manufacturer: '',
        serial_number: '',
        ip_address: '',
        port: 5005,
        communication_type: 'TCP',
        communication_password: '',
        sync_mode: 'AUTO',
        sync_interval_minutes: 5,
        timezone: 'Asia/Kolkata',
        status: 'ACTIVE'
    });

    const fetchDevices = useCallback(async () => {
        if (!currentSchoolId || currentSchoolId === 'all') return;
        setLoading(true);
        try {
            const res = await api.get(`/biometric/devices?branch_id=${branchId || 'all'}`);
            setDevices(res.data || []);
        } catch (e: any) {
            console.error('Failed to load devices', e);
        } finally {
            setLoading(false);
        }
    }, [currentSchoolId, branchId]);

    useEffect(() => {
        fetchDevices();
    }, [fetchDevices]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            if (editingId) {
                await api.put(`/biometric/devices/${editingId}`, form);
                setMsg({ type: 'success', text: 'Device updated successfully' });
            } else {
                await api.post('/biometric/devices', { ...form, branch_id: branchId });
                setMsg({ type: 'success', text: 'Device created successfully' });
            }
            setForm({
                device_code: '', device_name: '', device_model: '', manufacturer: '', serial_number: '',
                ip_address: '', port: 5005, communication_type: 'TCP', communication_password: '',
                sync_mode: 'AUTO', sync_interval_minutes: 5, timezone: 'Asia/Kolkata', status: 'ACTIVE'
            });
            setEditingId(null);
            fetchDevices();
        } catch (e: any) {
            setMsg({ type: 'error', text: e.response?.data?.error || `Failed to ${editingId ? 'update' : 'create'} device` });
        }
    };

    const handleEdit = (d: BiometricDevice) => {
        setEditingId(d.id);
        setForm({
            device_code: d.device_code,
            device_name: d.device_name,
            device_model: d.device_model || '',
            manufacturer: d.manufacturer || '',
            serial_number: d.serial_number || '',
            ip_address: d.ip_address || '',
            port: d.port || 5005,
            communication_type: d.communication_type || 'TCP',
            communication_password: d.communication_password || '',
            sync_mode: d.sync_mode || 'AUTO',
            sync_interval_minutes: d.sync_interval_minutes || 5,
            timezone: d.timezone || 'Asia/Kolkata',
            status: d.status || 'ACTIVE'
        });
    };

    if (!currentSchoolId || currentSchoolId === 'all') {
        return (
            <div className="card">
                <EmptyState
                    title="Biometric Devices"
                    description="Please select a specific school from the top navigation to view and manage devices."
                />
            </div>
        );
    }

    return (
        <div>
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title">Biometric Devices</h2>
                    <p className="page-subtitle">Attendance devices, their network settings and sync health.</p>
                </div>
            </div>

            <div className="space-y-4">
                {msg && (
                    <Alert tone={msg.type === 'success' ? 'success' : 'danger'}>{msg.text}</Alert>
                )}

                <section className="card">
                    <div className="card-header">
                        <h3 className="section-title">{editingId ? 'Edit Device' : 'New Device'}</h3>
                    </div>
                    <form onSubmit={handleSubmit} className="card-body space-y-5">
                        <div className="form-section">
                            <p className="eyebrow mb-3">Device</p>
                            <div className="form-grid">
                                <div>
                                    <label htmlFor="bio-code" className="label label-required">Device Code</label>
                                    <input id="bio-code" type="text" value={form.device_code} onChange={e => setForm({...form, device_code: e.target.value})} required className="input disabled:bg-neutral-100" disabled={!!editingId} />
                                </div>
                                <div>
                                    <label htmlFor="bio-name" className="label label-required">Device Name</label>
                                    <input id="bio-name" type="text" value={form.device_name} onChange={e => setForm({...form, device_name: e.target.value})} required className="input" />
                                </div>
                                <div>
                                    <label htmlFor="bio-serial" className="label">Serial Number</label>
                                    <input id="bio-serial" type="text" value={form.serial_number} onChange={e => setForm({...form, serial_number: e.target.value})} className="input" />
                                </div>
                                <div>
                                    <label htmlFor="bio-status" className="label">Status</label>
                                    <select id="bio-status" value={form.status} onChange={e => setForm({...form, status: e.target.value})} className="select">
                                        <option value="ACTIVE">Active</option>
                                        <option value="INACTIVE">Inactive</option>
                                        <option value="MAINTENANCE">Maintenance</option>
                                    </select>
                                </div>
                            </div>
                        </div>
                        <div className="form-section">
                            <p className="eyebrow mb-3">Connection &amp; sync</p>
                            <div className="form-grid">
                                <div>
                                    <label htmlFor="bio-comm-type" className="label">Comm Type</label>
                                    <select id="bio-comm-type" value={form.communication_type} onChange={e => setForm({...form, communication_type: e.target.value})} className="select">
                                        <option value="TCP">TCP/IP (Listener)</option>
                                        <option value="HTTP">HTTP/API (Push)</option>
                                        <option value="ADMS">ADMS</option>
                                        <option value="SDK">SDK/Polling</option>
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="bio-ip" className="label">IP Address</label>
                                    <input id="bio-ip" type="text" value={form.ip_address} onChange={e => setForm({...form, ip_address: e.target.value})} className="input" />
                                </div>
                                <div>
                                    <label htmlFor="bio-port" className="label">Port</label>
                                    <input id="bio-port" type="number" value={form.port} onChange={e => setForm({...form, port: parseInt(e.target.value)})} className="input" />
                                </div>
                                <div>
                                    <label htmlFor="bio-comm-password" className="label">Comm Password</label>
                                    <input id="bio-comm-password" type="text" autoComplete="off" value={form.communication_password} onChange={e => setForm({...form, communication_password: e.target.value})} className="input" />
                                </div>
                                <div>
                                    <label htmlFor="bio-sync-mode" className="label">Sync Mode</label>
                                    <select id="bio-sync-mode" value={form.sync_mode} onChange={e => setForm({...form, sync_mode: e.target.value})} className="select">
                                        <option value="AUTO">Auto</option>
                                        <option value="MANUAL">Manual</option>
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="bio-sync-interval" className="label">Sync Interval (Mins)</label>
                                    <input id="bio-sync-interval" type="number" value={form.sync_interval_minutes} onChange={e => setForm({...form, sync_interval_minutes: parseInt(e.target.value)})} className="input" />
                                </div>
                            </div>
                        </div>
                        <div className="form-actions">
                            {editingId && (
                                <button type="button" onClick={() => {
                                    setEditingId(null);
                                    setForm({
                                        device_code: '', device_name: '', device_model: '', manufacturer: '', serial_number: '',
                                        ip_address: '', port: 5005, communication_type: 'TCP', communication_password: '',
                                        sync_mode: 'AUTO', sync_interval_minutes: 5, timezone: 'Asia/Kolkata', status: 'ACTIVE'
                                    });
                                }} className="btn btn-secondary">
                                    Cancel
                                </button>
                            )}
                            <button type="submit" className="btn btn-primary">
                                {editingId ? 'Update Device' : 'Add Device'}
                            </button>
                        </div>
                    </form>
                </section>

                {loading ? (
                    <div className="card"><LoadingState label="Loading devices..." /></div>
                ) : (
                    <div className="table-wrap">
                        <table className="data-table table-stack">
                            <thead>
                                <tr>
                                    <th>Code / Name</th>
                                    <th>Network Info</th>
                                    <th>Sync Info</th>
                                    <th>Health</th>
                                    <th>Status</th>
                                    <th className="actions">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {devices.length === 0 ? (
                                    <tr>
                                        <td colSpan={6}><EmptyState title="No devices found" className="py-8" /></td>
                                    </tr>
                                ) : (
                                    devices.map(d => (
                                        <tr key={d.id}>
                                            <td data-label="Code / Name" data-primary>
                                                <div>
                                                    <div className="font-medium text-neutral-900">{d.device_name}</div>
                                                    <div className="text-xs font-normal text-neutral-500">{d.device_code} {d.serial_number ? `| SN: ${d.serial_number}` : ''}</div>
                                                </div>
                                            </td>
                                            <td data-label="Network Info">
                                                <div>
                                                    <div>{d.ip_address}:{d.port}</div>
                                                    <div className="text-xs text-neutral-500">{d.communication_type}</div>
                                                </div>
                                            </td>
                                            <td data-label="Sync Info">
                                                <div>
                                                    <div>{d.sync_mode} (Every {d.sync_interval_minutes}m)</div>
                                                    <div className="text-xs text-neutral-500">Last: {d.last_successful_sync || 'Never'}</div>
                                                </div>
                                            </td>
                                            <td data-label="Health">
                                                <div className="text-xs text-neutral-700">
                                                    <div>Last Seen: {d.last_seen || '-'}</div>
                                                    <div>Pending: {d.pending_punches || 0}</div>
                                                </div>
                                            </td>
                                            <td data-label="Status">
                                                <Badge tone={d.status === 'ACTIVE' ? 'success' : 'danger'} dot>
                                                    {d.status}
                                                </Badge>
                                            </td>
                                            <td className="actions">
                                                <button onClick={() => handleEdit(d)} className="btn btn-ghost btn-sm text-primary-700">Edit</button>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
};
