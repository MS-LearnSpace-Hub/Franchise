import React, { useState, useEffect, useCallback } from 'react';
import api from '../api';
import { canWrite, canRead } from '../utils/permissions';
import { useAuth } from '../contexts/AuthContext';
import { EmptyState, LoadingState, Modal, confirmDialog } from '../ui';

interface SchoolOption { id: number; school_name: string; }
interface BranchOption { id: number; branch_name: string; branch_code: string; school_id: number | null; }
interface UserRow {
  user_id: number;
  username: string;
  useremail: string;
  role: string;
  role_id: number | null;
  role_name?: string;
  is_active: boolean;
  school_id: number | null;
  school_name: string | null;
  branch_id: number | null;
  branch_name: string | null;
  branch_ids?: number[];
}
interface RoleOption { id: number; name: string; is_active: boolean; }

const ROLES = ['SuperAdmin', 'Admin', 'User'];

const ROLE_COLORS: Record<string, string> = {
  SuperAdmin: 'bg-purple-100 text-purple-700',
  Admin: 'bg-blue-100 text-blue-700',
  User: 'bg-green-100 text-green-700',
};

const UserManagement: React.FC = () => {
  const { user: currentUser } = useAuth();
  const canManageUsersGlobal = canWrite(currentUser, 'system.franchise.franchise-management');
  // If they can manage franchise, they act like a SuperAdmin in the UI context (see all schools)
  const isGlobalManager = canManageUsersGlobal;

  // Data
  const [users, setUsers] = useState<UserRow[]>([]);
  const [schools, setSchools] = useState<SchoolOption[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'basic' | 'roles' | 'schools' | 'branches'>('basic');

  // Form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<{
    username: string;
    password: string;
    useremail: string;
    role: string;
    role_id: string;
    school_id: string;
    school_ids: number[];
    branch_id: string;
    branch_ids: number[];
  }>({
    username: '',
    password: '',
    useremail: '',
    role: 'User',
    role_id: '',
    school_id: '',
    school_ids: [],
    branch_id: '',
    branch_ids: [],
  });

  // Filter state
  const [filterSchool, setFilterSchool] = useState('');
  const [filterRole, setFilterRole] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // ── Fetch ──────────────────────────────────────────────────────────────────

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/users');
      setUsers(res.data.users || []);
    } catch (err: any) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to load users' });
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchSchools = useCallback(async () => {
    try {
      const res = await api.get('/schools');
      setSchools(res.data.schools || []);
    } catch { /* silent */ }
  }, []);

  const fetchBranches = useCallback(async () => {
    try {
      const res = await api.get('/branches');
      setBranches(res.data.branches || []);
    } catch { /* silent */ }
  }, []);

  const fetchRoles = useCallback(async () => {
    try {
      const res = await api.get('/rbac/roles');
      setRoles(res.data.roles || []);
    } catch { /* silent */ }
  }, []);

  useEffect(() => {
    fetchUsers();
    fetchSchools();
    fetchBranches();
    fetchRoles();
  }, [fetchUsers, fetchSchools, fetchBranches, fetchRoles]);

  useEffect(() => {
    if (!form.role_id && roles.length > 0) {
      const match = roles.find(r => r.name === form.role);
      if (match) setForm(f => ({ ...f, role_id: String(match.id) }));
    }
  }, [roles, form.role, form.role_id]);

  // ── Filtered branches (by selected school in form) ─────────────────────────
  const filteredBranches = form.school_ids && form.school_ids.length > 0
    ? branches.filter(b => b.school_id !== null && form.school_ids.includes(b.school_id))
    : form.school_id
    ? branches.filter(b => String(b.school_id) === form.school_id)
    : branches;

  // ── Form Helpers ───────────────────────────────────────────────────────────

  const resetForm = () => {
    const userRole = roles.find(r => r.name === 'User');
    setForm({ username: '', password: '', useremail: '', role: 'User', role_id: userRole ? String(userRole.id) : '', school_id: '', school_ids: [], branch_id: '', branch_ids: [] });
    setEditingId(null);
    setActiveTab('basic');
    setShowForm(false);
    setMessage(null);
  };

  const openCreate = () => {
    resetForm();
    setShowForm(true);
  };

  const openEdit = (u: any) => {
    setForm({
      username: u.username,
      password: '',
      useremail: u.useremail || '',
      role: u.role,
      role_id: u.role_id ? String(u.role_id) : '',
      school_id: u.school_id ? String(u.school_id) : '',
      school_ids: u.school_ids || [],
      branch_id: u.branch_id ? String(u.branch_id) : '',
      branch_ids: u.branch_ids || [],
    });
    setEditingId(u.user_id);
    setActiveTab('basic');
    setShowForm(true);
    setMessage(null);
  };

  // ── Save ────────────────────────────────────────────────────────────────────

  const handleSave = async () => {
    if (!form.username) { setMessage({ type: 'error', text: 'Username is required' }); return; }
    if (!editingId && !form.password) { setMessage({ type: 'error', text: 'Password is required for new users' }); return; }
    if (!form.useremail) { setMessage({ type: 'error', text: 'Email is required' }); return; }

    setMessage(null);
    try {
      if (editingId) {
        // Update existing user
        const payload: any = {
          role: form.role,
          role_id: form.role_id ? Number(form.role_id) : null,
          useremail: form.useremail,
          branch_id: form.branch_id ? Number(form.branch_id) : null,
          branch_ids: form.branch_ids,
        };
        if (isGlobalManager) {
          payload.school_id = form.school_id ? Number(form.school_id) : null;
          payload.school_ids = form.school_ids;
        }
        await api.put(`/users/${editingId}`, payload);
        setMessage({ type: 'success', text: 'User updated successfully' });
      } else {
        // Create new user
        const payload: any = {
          username: form.username,
          password: form.password,
          useremail: form.useremail,
          role: form.role,
          role_id: form.role_id ? Number(form.role_id) : undefined,
          branch_id: form.branch_id ? Number(form.branch_id) : undefined,
          school_id: form.school_id ? Number(form.school_id) : undefined,
          school_ids: form.school_ids,
          branch_ids: form.branch_ids,
        };
        await api.post('/users/add', payload);
        setMessage({ type: 'success', text: 'User created successfully' });
      }
      fetchUsers();
      const userRole = roles.find(r => r.name === 'User');
      setForm({ username: '', password: '', useremail: '', role: 'User', role_id: userRole ? String(userRole.id) : '', school_id: '', school_ids: [], branch_id: '', branch_ids: [] });
      setEditingId(null);
      setShowForm(false);
      // Don't clear message here so success banner shows
    } catch (err: any) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to save user' });
    }
  };

  // ── Deactivate / Reactivate ──────────────────────────────────────────────────

  const handleToggleActive = async (u: UserRow) => {
    const action = u.is_active ? 'deactivate' : 'reactivate';
    if (!(await confirmDialog(`Are you sure you want to ${action} "${u.username}"?`))) return;
    try {
      if (u.is_active) {
        await api.delete(`/users/${u.user_id}`);
      } else {
        await api.put(`/users/${u.user_id}`, { is_active: true });
      }
      fetchUsers();
    } catch (err: any) {
      setMessage({ type: 'error', text: err.response?.data?.error || `Failed to ${action} user` });
    }
  };

  // ── Display Filtering ────────────────────────────────────────────────────────

  const displayedUsers = users.filter(u => {
    if (filterSchool && String(u.school_id) !== filterSchool) return false;
    if (filterRole && u.role !== filterRole) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return u.username.toLowerCase().includes(q) || (u.useremail || '').toLowerCase().includes(q);
    }
    return true;
  });

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="page">
      {/* Header */}
      <div className="page-header">
        <div className="min-w-0">
          <h1 className="page-title">User Management</h1>
          <p className="page-subtitle">
            {isGlobalManager ? 'Manage all users across all schools' : 'Manage users in your school'}
          </p>
        </div>
        <button
          onClick={openCreate}
          className="btn btn-primary w-full sm:w-auto"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
          Add User
        </button>
      </div>

      {/* Global Message */}
      {message && !showForm && (
        <div
          role={message.type === 'success' ? 'status' : 'alert'}
          className={`alert mb-4 ${message.type === 'success' ? 'alert-success' : 'alert-danger'}`}
        >
          {message.text}
        </div>
      )}

      {/* ── Create / Edit Form Modal ─────────────────────────────────────────── */}
      <Modal
        open={showForm}
        onClose={resetForm}
        closeOnBackdrop={false}
        title={editingId ? 'Edit User' : 'Create New User'}
        bodyClassName="!p-0"
        footer={
          <>
            <button
              onClick={resetForm}
              className="btn btn-secondary w-full sm:w-auto"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              className="btn btn-primary w-full sm:w-auto"
              id="um-save-btn"
            >
              {editingId ? 'Update User' : 'Create User'}
            </button>
          </>
        }
      >
            {/* Tabs Header */}
            <div className="tabs sticky top-0 z-10 bg-white px-4 sm:px-5" role="tablist" aria-label="User details">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'basic'}
                onClick={() => setActiveTab('basic')}
                className="tab"
              >
                Basic Info
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'roles'}
                onClick={() => setActiveTab('roles')}
                className="tab"
              >
                Roles
              </button>
              {isGlobalManager && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'schools'}
                  onClick={() => setActiveTab('schools')}
                  className="tab"
                >
                  Schools
                </button>
              )}
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'branches'}
                onClick={() => setActiveTab('branches')}
                className="tab"
              >
                Branches
              </button>
            </div>

            <div className="space-y-4 px-4 py-4 sm:px-5">
              {message && (
                <div
                  role={message.type === 'success' ? 'status' : 'alert'}
                  className={`alert ${message.type === 'success' ? 'alert-success' : 'alert-danger'}`}
                >
                  {message.text}
                </div>
              )}

              {/* TAB 1: BASIC INFO */}
              {activeTab === 'basic' && (
                <div className="space-y-4">
                  {/* Username (only when creating) */}
                  {!editingId ? (
                    <div>
                      <label htmlFor="um-username" className="label label-required">Username</label>
                      <input
                        type="text"
                        value={form.username}
                        onChange={e => setForm(f => ({ ...f, username: e.target.value }))}
                        className="input"
                        placeholder="e.g. vizag_admin"
                        id="um-username"
                        autoComplete="off"
                      />
                    </div>
                  ) : (
                    <div>
                      <span className="label">Username</span>
                      <div className="flex min-h-[2.5rem] w-full items-center break-all rounded-md border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm font-semibold text-neutral-700">
                        {form.username}
                      </div>
                    </div>
                  )}

                  {/* Email */}
                  <div>
                    <label htmlFor="um-email" className="label label-required">Email</label>
                    <input
                      type="email"
                      value={form.useremail}
                      onChange={e => setForm(f => ({ ...f, useremail: e.target.value }))}
                      className="input"
                      placeholder="user@school.com"
                      id="um-email"
                    />
                  </div>

                  {/* Password (only when creating) */}
                  {!editingId && (
                    <div>
                      <label htmlFor="um-password" className="label label-required">Password</label>
                      <input
                        type="password"
                        value={form.password}
                        onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                        className="input"
                        placeholder="Min 8 characters"
                        id="um-password"
                        autoComplete="new-password"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: ROLES */}
              {activeTab === 'roles' && (
                <div>
                  <label htmlFor="um-role" className="label label-required">Assigned Role</label>
                  <select
                    value={form.role_id || (roles.find(r => r.name === form.role)?.id ?? form.role)}
                    onChange={e => {
                      const selected = roles.find(r => String(r.id) === e.target.value);
                      setForm(f => ({
                        ...f,
                        role_id: selected ? String(selected.id) : '',
                        role: selected ? selected.name : e.target.value,
                      }));
                    }}
                    className="select"
                    id="um-role"
                  >
                    {roles.length > 0 ? (
                      <>
                        {roles
                          .filter(r => r.is_active && (canWrite(currentUser, 'system.roles.role-permissions') || r.name !== 'SuperAdmin'))
                          .map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                        {!roles.some(r => r.id === Number(form.role_id) || r.name === form.role) && form.role && (
                          <option value={form.role_id || form.role}>{form.role}</option>
                        )}
                      </>
                    ) : (
                      ROLES.filter(r => canWrite(currentUser, 'system.roles.role-permissions') || r !== 'SuperAdmin').map(r => (
                        <option key={r} value={r}>{r}</option>
                      ))
                    )}
                  </select>
                  <p className="field-hint">
                    Roles define user permissions across the platform. Changing roles may affect which modules are accessible.
                  </p>
                </div>
              )}

              {/* TAB 3: SCHOOL ACCESS */}
              {activeTab === 'schools' && isGlobalManager && (
                <div className="space-y-4">
                  <div>
                    <label htmlFor="um-school" className="label">Primary School</label>
                    <select
                      value={form.school_id}
                      onChange={e => setForm(f => ({ ...f, school_id: e.target.value }))}
                      className="select"
                      id="um-school"
                    >
                      <option value="">-- Select School --</option>
                      {schools.map(s => (
                        <option key={s.id} value={s.id}>{s.school_name}</option>
                      ))}
                    </select>
                  </div>

                  <div role="group" aria-labelledby="um-schools-label">
                    <span id="um-schools-label" className="label">Assigned Schools</span>
                    <div className="grid max-h-48 grid-cols-1 gap-1 overflow-y-auto rounded-md border border-neutral-200 bg-neutral-50 p-2">
                      {schools.length === 0 ? (
                        <span className="p-2 text-[13px] text-neutral-500">No schools available</span>
                      ) : (
                        schools.map(s => {
                          const isChecked = form.school_ids.includes(s.id);
                          return (
                            <label key={s.id} className="flex min-h-[2.5rem] cursor-pointer items-center gap-3 rounded px-2 py-1.5 text-sm text-neutral-700 transition-colors hover:bg-neutral-100">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => {
                                  setForm(f => {
                                    const newSchoolIds = f.school_ids.includes(s.id)
                                      ? f.school_ids.filter(id => id !== s.id)
                                      : [...f.school_ids, s.id];
                                    return {
                                      ...f,
                                      school_ids: newSchoolIds,
                                      // Auto-set primary if empty
                                      school_id: f.school_id ? f.school_id : (newSchoolIds.length > 0 ? String(newSchoolIds[0]) : '')
                                    };
                                  });
                                }}
                                className="h-4 w-4 shrink-0 rounded border-neutral-300 text-primary-600 focus:ring-primary-500"
                              />
                              <span className="min-w-0 break-words font-medium text-neutral-900">{s.school_name}</span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: BRANCH ACCESS */}
              {activeTab === 'branches' && (
                <div className="space-y-4">
                  <div role="group" aria-labelledby="um-branches-label">
                    <span id="um-branches-label" className="label">Assigned Branches</span>
                    <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto rounded-md border border-neutral-200 bg-neutral-50 p-2">
                      {filteredBranches.length === 0 ? (
                        <span className="p-2 text-[13px] text-neutral-500">No branches available for the selected school(s)</span>
                      ) : (
                        filteredBranches.map(b => {
                          const isChecked = form.branch_ids.includes(b.id);
                          return (
                            <label key={b.id} className="flex min-h-[2.5rem] cursor-pointer items-center gap-3 rounded px-2 py-1.5 text-sm text-neutral-700 transition-colors hover:bg-neutral-100">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => {
                                  setForm(f => {
                                    const newBranchIds = f.branch_ids.includes(b.id)
                                      ? f.branch_ids.filter(id => id !== b.id)
                                      : [...f.branch_ids, b.id];
                                    return {
                                      ...f,
                                      branch_ids: newBranchIds,
                                      branch_id: newBranchIds.length > 0 ? String(newBranchIds[0]) : '',
                                    };
                                  });
                                }}
                                className="h-4 w-4 shrink-0 rounded border-neutral-300 text-primary-600 focus:ring-primary-500"
                              />
                              <div className="flex min-w-0 flex-col">
                                <span className="break-words font-medium text-neutral-900">{b.branch_name}</span>
                                <span className="text-xs text-neutral-500">({b.branch_code})</span>
                              </div>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
      </Modal>

      {/* ── Filters ──────────────────────────────────────────────────────────── */}
      <div className="card card-body mb-4 flex flex-col gap-3 sm:flex-row">
        <input
          type="text"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="Search by username or email..."
          aria-label="Search by username or email"
          className="input min-w-0 sm:flex-1"
          id="um-search"
        />
        {isGlobalManager && (
          <select
            value={filterSchool}
            onChange={e => setFilterSchool(e.target.value)}
            aria-label="Filter by school"
            className="select sm:w-52"
          >
            <option value="">All Schools</option>
            {schools.map(s => (
              <option key={s.id} value={s.id}>{s.school_name}</option>
            ))}
          </select>
        )}
        <select
          value={filterRole}
          onChange={e => setFilterRole(e.target.value)}
          aria-label="Filter by role"
          className="select sm:w-44"
        >
          <option value="">All Roles</option>
          {roles.length > 0
            ? roles.map(r => <option key={r.id} value={r.name}>{r.name}</option>)
            : ROLES.map(r => <option key={r} value={r}>{r}</option>)
          }
        </select>
      </div>

      {/* ── Users Table ──────────────────────────────────────────────────────── */}
      <div>
        {loading ? (
          <div className="card">
            <LoadingState label="Loading users..." />
          </div>
        ) : displayedUsers.length === 0 ? (
          <div className="card">
            <EmptyState title="No users found" />
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table table-stack">
              <thead>
                <tr>
                  <th>#</th>
                  <th>User</th>
                  <th>Role</th>
                  {isGlobalManager && (
                    <th>School</th>
                  )}
                  <th>Branch</th>
                  <th>Status</th>
                  <th className="actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {displayedUsers.map((u, idx) => (
                  <tr key={u.user_id} className={!u.is_active ? 'opacity-60' : ''}>
                    <td data-label="#" className="text-neutral-500">{idx + 1}</td>
                    <td data-label="User" data-primary>
                      <div className="min-w-0">
                        <div className="break-words font-semibold text-neutral-900">{u.username}</div>
                        <div className="break-all text-xs font-normal text-neutral-500">{u.useremail}</div>
                      </div>
                    </td>
                    <td data-label="Role">
                      <span className={`badge ${ROLE_COLORS[u.role] || 'badge-neutral'}`}>
                        {u.role}
                      </span>
                    </td>
                    {isGlobalManager && (
                      <td data-label="School" className="text-[13px] text-neutral-600">{u.school_name || '—'}</td>
                    )}
                    <td data-label="Branch" className="text-[13px] text-neutral-600">{u.branch_name || '—'}</td>
                    <td data-label="Status">
                      <span className={`badge badge-dot ${u.is_active ? 'badge-success' : 'badge-danger'}`}>
                        {u.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="actions">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => openEdit(u)}
                          className="btn-icon text-primary-600 hover:bg-primary-50 hover:text-primary-700"
                          title="Edit"
                          aria-label={`Edit ${u.username}`}
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                          </svg>
                        </button>
                        {u.user_id !== currentUser?.user_id && (
                          <button
                            onClick={() => handleToggleActive(u)}
                            className={`btn-icon ${u.is_active
                              ? 'text-danger-600 hover:bg-danger-50 hover:text-danger-700'
                              : 'text-accent-600 hover:bg-accent-50 hover:text-accent-700'}`}
                            title={u.is_active ? 'Deactivate' : 'Reactivate'}
                            aria-label={`${u.is_active ? 'Deactivate' : 'Reactivate'} ${u.username}`}
                          >
                            {u.is_active ? (
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                              </svg>
                            ) : (
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                              </svg>
                            )}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {/* Footer */}
        <div className="mt-3 text-xs text-neutral-500">
          Showing {displayedUsers.length} of {users.length} users
        </div>
      </div>
    </div>
  );
};

export default UserManagement;
