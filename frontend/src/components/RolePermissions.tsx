import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../api';
import { LoadingState } from '../ui';
interface Permission {
  id: number;
  dashboard: string;
  module: string;
  component: string;
  code: string;
  description?: string;
}
interface Role {
  id: number;
  name: string;
  description?: string;
  is_active: boolean;
  is_system: boolean;
}
interface RolePermission {
  permission_id: number;
  can_read: boolean;
  can_write: boolean;
  can_append: boolean;
  can_delete: boolean;
}
const NEW_ROLE_VALUE = 'new';
const emptyPermission = (permissionId: number): RolePermission => ({
  permission_id: permissionId,
  can_read: false,
  can_write: false,
  can_append: false,
  can_delete: false,
});
const RolePermissions: React.FC = () => {
  const [roles, setRoles] = useState<Role[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [selectedRoleValue, setSelectedRoleValue] = useState<string>('');
  const [matrix, setMatrix] = useState<Record<number, RolePermission>>({});
  const [roleForm, setRoleForm] = useState({ name: '', description: '', is_active: true });
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const selectedRoleId = selectedRoleValue && selectedRoleValue !== NEW_ROLE_VALUE ? Number(selectedRoleValue) : null;
  const selectedRole = roles.find(role => role.id === selectedRoleId);
  const isNewRole = selectedRoleValue === NEW_ROLE_VALUE;
  const groupedPermissions = useMemo(() => {
    return permissions.reduce<Record<string, { dashboard: string; rows: Permission[] }>>((acc, permission) => {
      const key = permission.dashboard || 'Other';
      if (!acc[key]) {
        acc[key] = { dashboard: permission.dashboard || 'Other', rows: [] };
      }
      acc[key].rows.push(permission);
      return acc;
    }, {});
  }, [permissions]);
  const resetMatrix = useCallback((mode: 'empty' | 'full' = 'empty') => {
    const next: Record<number, RolePermission> = {};
    permissions.forEach(permission => {
      next[permission.id] = {
        permission_id: permission.id,
        can_read: mode === 'full',
        can_write: mode === 'full',
        can_append: mode === 'full',
        can_delete: mode === 'full',
      };
    });
    setMatrix(next);
  }, [permissions]);
  const fetchBaseData = useCallback(async () => {
    setLoading(true);
    try {
      const [roleRes, permissionRes] = await Promise.all([
        api.get('/rbac/roles'),
        api.get('/rbac/permissions'),
      ]);
      const loadedRoles: Role[] = roleRes.data.roles || [];
      setRoles(loadedRoles);
      setPermissions(permissionRes.data.permissions || []);
      if (!selectedRoleValue && loadedRoles.length > 0) {
        setSelectedRoleValue(String(loadedRoles[0].id));
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to load role permissions' });
    } finally {
      setLoading(false);
    }
  }, [selectedRoleValue]);
  const fetchRolePermissions = useCallback(async (roleId: number) => {
    try {
      const res = await api.get(`/rbac/roles/${roleId}`);
      const rows: RolePermission[] = res.data.role?.permissions || [];
      const next: Record<number, RolePermission> = {};
      permissions.forEach(permission => {
        next[permission.id] = emptyPermission(permission.id);
      });
      rows.forEach(row => {
        next[row.permission_id] = row;
      });
      setMatrix(next);
      setRoleForm({
        name: res.data.role.name || '',
        description: res.data.role.description || '',
        is_active: Boolean(res.data.role.is_active),
      });
    } catch (err: any) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to load selected role' });
    }
  }, [permissions]);
  useEffect(() => {
    fetchBaseData();
  }, [fetchBaseData]);
  useEffect(() => {
    if (selectedRoleId && permissions.length > 0) {
      fetchRolePermissions(selectedRoleId);
    }
    if (isNewRole && permissions.length > 0) {
      setRoleForm({ name: '', description: '', is_active: true });
      resetMatrix('empty');
    }
  }, [selectedRoleId, isNewRole, permissions.length, fetchRolePermissions, resetMatrix]);
  const handleRoleChange = (value: string) => {
    setSelectedRoleValue(value);
    setMessage(null);
    if (value === NEW_ROLE_VALUE) {
      setRoleForm({ name: '', description: '', is_active: true });
      resetMatrix('empty');
    }
  };
  const togglePermission = (permissionId: number, checked: boolean) => {
    setMatrix(prev => ({
      ...prev,
      [permissionId]: {
        permission_id: permissionId,
        can_read: checked,
        can_write: checked,
        can_append: checked,
        can_delete: checked,
      }
    }));
  };
  const toggleGroup = (rows: Permission[], checked: boolean) => {
    setMatrix(prev => {
      const next = { ...prev };
      rows.forEach(permission => {
        next[permission.id] = {
          permission_id: permission.id,
          can_read: checked,
          can_write: checked,
          can_append: checked,
          can_delete: checked,
        };
      });
      return next;
    });
  };
  const isPermissionChecked = (permissionId: number) => {
    const row = matrix[permissionId];
    return row ? (row.can_read || row.can_write || row.can_append || row.can_delete) : false;
  };
  const isGroupChecked = (rows: Permission[]) => {
    return rows.length > 0 && rows.every(p => isPermissionChecked(p.id));
  };
  const saveRole = async () => {
    if (!roleForm.name.trim()) {
      setMessage({ type: 'error', text: 'Role name is required' });
      return;
    }

    setSaving(true);
    setMessage(null);
    try {
      const payload = {
        ...roleForm,
        permissions: permissions.map(permission => {
          const isChecked = isPermissionChecked(permission.id);
          return {
            permission_id: permission.id,
            can_read: isChecked,
            can_write: isChecked,
            can_append: isChecked,
            can_delete: isChecked,
          };
        }),
      };

      if (selectedRoleId) {
        await api.put(`/rbac/roles/${selectedRoleId}`, payload);
        setMessage({ type: 'success', text: 'Role permissions updated' });
        await fetchRolePermissions(selectedRoleId);
      } else {
        const res = await api.post('/rbac/roles', payload);
        const newRoleId = res.data?.role?.id;
        if (newRoleId) {
          setSelectedRoleValue(String(newRoleId));
        }
        setMessage({ type: 'success', text: 'Role created' });
      }
      await fetchBaseData();
    } catch (err: any) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to save role' });
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="page">
      <div className="page-header">
        <div className="min-w-0">
          <h1 className="page-title">Role Permissions</h1>
          <p className="page-subtitle">Select a role and allow access by modules.</p>
        </div>
      </div>
      {message && (
        <div
          role={message.type === 'success' ? 'status' : 'alert'}
          className={`alert mb-4 ${message.type === 'success' ? 'alert-success' : 'alert-danger'}`}
        >
          {message.text}
        </div>
      )}
      <div className="card">
        <div className="card-body border-b border-neutral-200">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto] lg:items-end">
            <div>
              <label htmlFor="role-permissions-role" className="label">User Type</label>
              <select
                id="role-permissions-role"
                value={selectedRoleValue}
                onChange={event => handleRoleChange(event.target.value)}
                className="select"
              >
                {roles.map(role => (
                  <option key={role.id} value={role.id}>{role.name}</option>
                ))}
                <option value={NEW_ROLE_VALUE}>+ Add New UserType</option>
              </select>
            </div>
            <div>
              <label htmlFor="role-permissions-name" className="label label-required">User Type Name</label>
              <input
                id="role-permissions-name"
                value={roleForm.name}
                onChange={event => setRoleForm(form => ({ ...form, name: event.target.value }))}
                disabled={Boolean(selectedRole?.is_system)}
                placeholder="Role name"
                className="input disabled:bg-neutral-100"
              />
            </div>
            <div>
              <label htmlFor="role-permissions-description" className="label">User Type Display Text</label>
              <input
                id="role-permissions-description"
                value={roleForm.description}
                onChange={event => setRoleForm(form => ({ ...form, description: event.target.value }))}
                placeholder="Display text"
                className="input"
              />
            </div>
            <label className="inline-flex min-h-[2.5rem] items-center gap-2 whitespace-nowrap text-sm font-medium text-neutral-700">
              <input
                type="checkbox"
                checked={roleForm.is_active}
                onChange={event => setRoleForm(form => ({ ...form, is_active: event.target.checked }))}
                disabled={selectedRole?.name === 'SuperAdmin'}
                className="h-4 w-4 rounded border-neutral-300 text-primary-600 focus:ring-primary-500"
              />
              Active
            </label>
          </div>
        </div>
        <div className="card-body">
          <h2 className="section-title mb-3">Modules</h2>
          {loading ? (
            <LoadingState label="Loading permission matrix..." />
          ) : (
            <div className="space-y-4">
              {Object.values(groupedPermissions).map(group => (
                <div key={group.dashboard} className="overflow-hidden rounded-lg border border-neutral-200">
                  <label className="flex min-h-[2.75rem] cursor-pointer items-center gap-3 border-b border-neutral-200 bg-neutral-50 px-3 py-2">
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 rounded border-neutral-300 text-primary-600 focus:ring-2 focus:ring-primary-500"
                      checked={isGroupChecked(group.rows)}
                      onChange={(e) => toggleGroup(group.rows, e.target.checked)}
                    />
                    <span className="min-w-0 break-words text-[13px] font-semibold uppercase tracking-wide text-neutral-900">
                      {group.dashboard}
                    </span>
                  </label>
                  <div className="grid grid-cols-1 gap-x-4 p-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
                    {group.rows.map(permission => (
                      <label key={permission.id} className="flex min-h-[2.5rem] cursor-pointer items-start gap-2.5 rounded-md px-2 py-2 text-sm text-neutral-700 hover:bg-neutral-50 hover:text-neutral-900">
                        <input
                          type="checkbox"
                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-neutral-300 text-primary-600 focus:ring-2 focus:ring-primary-500"
                          checked={isPermissionChecked(permission.id)}
                          onChange={(e) => togglePermission(permission.id, e.target.checked)}
                        />
                        <span className="min-w-0 break-words leading-snug">{permission.component}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-col-reverse gap-2 rounded-b-xl border-t border-neutral-200 bg-neutral-50 px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
          <button
            onClick={() => resetMatrix('empty')}
            className="btn btn-secondary w-full sm:w-auto"
          >
            Clear All
          </button>
          <button
            onClick={() => resetMatrix('full')}
            className="btn btn-secondary w-full sm:w-auto"
          >
            Select All
          </button>
          <button
            onClick={saveRole}
            disabled={saving}
            className="btn btn-primary w-full sm:w-auto"
          >
            {saving ? 'Saving...' : selectedRoleId ? 'Save Role' : 'Create Role'}
          </button>
        </div>
      </div>
    </div>
  );
};
export default RolePermissions;
