import React, { useState, useEffect, useCallback, useRef } from 'react';
import api from '../api';
import { canWrite } from '../utils/permissions';
import { useAuth } from '../contexts/AuthContext';
import { EmptyState, LoadingState, Modal, confirmDialog } from '../ui';

interface School {
  id: number; school_name: string; school_code: string | null;
  logo_url: string | null; address: string | null; phone: string | null;
  email: string | null; theme_color: string | null; subscription_plan: string | null;
  is_active: boolean; branch_count: number;
  branches: Array<{ id: number; branch_name: string; branch_code: string }>;
}

interface Location {
  code: string;
  name: string;
}

interface BranchForm { branch_name: string; branch_code: string; location_code: string; }

const FranchiseManagement: React.FC = () => {
  const { user } = useAuth();
  const isSuperAdmin = canWrite(user, 'system.franchise.franchise-management');

  const [activeTab, setActiveTab] = useState<'schools' | 'locations'>('schools');
  const [schools, setSchools] = useState<School[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Location form
  const [showLocForm, setShowLocForm] = useState(false);
  const [locForm, setLocForm] = useState({ name: '', code: '' });

  // School form
  const [showSchoolForm, setShowSchoolForm] = useState(false);
  const [editingSchoolId, setEditingSchoolId] = useState<number | null>(null);
  const [schoolForm, setSchoolForm] = useState({
    school_name: '', school_code: '', address: '', phone: '', email: '',
    theme_color: '#009746', subscription_plan: '',
  });
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Branch form
  const [activeBranchSchoolId, setActiveBranchSchoolId] = useState<number | null>(null);
  const [branchForm, setBranchForm] = useState<BranchForm>({ branch_name: '', branch_code: '', location_code: '' });
  const [savingBranch, setSavingBranch] = useState(false);

  // Use relative URLs so Vite proxy forwards /static/* to Flask (port 5001)
  const API_BASE = '';

  const fetchSchools = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/schools');
      setSchools(res.data.schools || []);
    } catch (e: any) {
      setMsg({ type: 'error', text: e.response?.data?.error || 'Failed to load schools' });
    } finally { setLoading(false); }
  }, []);

  const fetchLocations = useCallback(async () => {
    try {
      const res = await api.get('/org/locations');
      setLocations(res.data.locations || []);
    } catch (e: any) {
      console.error('Failed to load locations:', e);
    }
  }, []);

  useEffect(() => {
    fetchSchools();
    fetchLocations();
  }, [fetchSchools, fetchLocations]);

  // ── School CRUD ──────────────────────────────────────────────────────────

  const openCreateSchool = () => {
    setSchoolForm({ school_name: '', school_code: '', address: '', phone: '', email: '', theme_color: '#009746', subscription_plan: '' });
    setLogoFile(null); setLogoPreview(null); setEditingSchoolId(null);
    setShowSchoolForm(true); setMsg(null);
  };

  const openEditSchool = (s: School) => {
    setSchoolForm({
      school_name: s.school_name, school_code: s.school_code || '',
      address: s.address || '', phone: s.phone || '', email: s.email || '',
      theme_color: s.theme_color || '#009746', subscription_plan: s.subscription_plan || '',
    });
    setLogoPreview(s.logo_url ? (s.logo_url.startsWith('/') ? `${API_BASE}${s.logo_url}` : s.logo_url) : null);
    setLogoFile(null); setEditingSchoolId(s.id);
    setShowSchoolForm(true); setMsg(null);
  };

  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setLogoFile(f);
    // Revoke previous blob URL to prevent memory leak
    if (logoPreview && logoPreview.startsWith('blob:')) {
      URL.revokeObjectURL(logoPreview);
    }
    setLogoPreview(URL.createObjectURL(f));
  };

  const handleSaveSchool = async () => {
    if (!schoolForm.school_name.trim()) { setMsg({ type: 'error', text: 'School name is required' }); return; }
    setMsg(null);
    try {
      let schoolId = editingSchoolId;
      if (editingSchoolId) {
        await api.put(`/schools/${editingSchoolId}`, schoolForm);
      } else {
        const res = await api.post('/schools', schoolForm);
        schoolId = res.data.school_id;
      }
      // Upload logo if selected
      if (logoFile && schoolId) {
        const fd = new FormData();
        fd.append('logo', logoFile);
        await api.post(`/schools/${schoolId}/logo`, fd, {
          headers: {
            'Content-Type': 'multipart/form-data'
          }
        });
      }
      setMsg({ type: 'success', text: editingSchoolId ? 'School updated!' : 'School created!' });
      setShowSchoolForm(false); fetchSchools();
    } catch (e: any) {
      setMsg({ type: 'error', text: e.response?.data?.error || 'Failed to save school' });
    }
  };

  const handleDeleteSchool = async (id: number, name: string) => {
    if (!(await confirmDialog(`Deactivate school "${name}"?`))) return;
    try {
      await api.delete(`/schools/${id}`);
      fetchSchools();
    } catch (e: any) {
      setMsg({ type: 'error', text: e.response?.data?.error || 'Failed to delete school' });
    }
  };

  // ── Location CRUD ────────────────────────────────────────────────────────

  const handleSaveLocation = async () => {
    if (!locForm.name || !locForm.code) {
      setMsg({ type: 'error', text: 'Location name and code (3 letters) are required' });
      return;
    }
    try {
      await api.post('/org/locations', locForm);
      setMsg({ type: 'success', text: 'Location created!' });
      setLocForm({ name: '', code: '' });
      setShowLocForm(false);
      fetchLocations();
    } catch (e: any) {
      setMsg({ type: 'error', text: e.response?.data?.error || 'Failed to create location' });
    }
  };

  // ── Branch CRUD ──────────────────────────────────────────────────────────

  const handleSaveBranch = async (schoolId: number) => {
    if (!branchForm.branch_name.trim() || !branchForm.branch_code.trim() || !branchForm.location_code) {
      setMsg({ type: 'error', text: 'Branch name, code, and location are required' }); return;
    }
    setSavingBranch(true); setMsg(null);
    try {
      await api.post('/branches', { ...branchForm, school_id: schoolId });
      setBranchForm({ branch_name: '', branch_code: '', location_code: '' });
      setActiveBranchSchoolId(null);
      setMsg({ type: 'success', text: 'Branch added!' });
      fetchSchools();
    } catch (e: any) {
      setMsg({ type: 'error', text: e.response?.data?.error || 'Failed to add branch' });
    } finally { setSavingBranch(false); }
  };

  const handleDeleteBranch = async (branchId: number) => {
    if (!(await confirmDialog('Remove this branch?'))) return;
    try {
      await api.delete(`/branches/${branchId}`);
      fetchSchools();
    } catch (e: any) {
      setMsg({ type: 'error', text: 'Failed to remove branch' });
    }
  };

  // ── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="page">
      {/* Page Header */}
      <div className="page-header">
        <div className="min-w-0">
          <h1 className="page-title">Franchise Management</h1>
          <p className="page-subtitle">Manage schools, locations, and branches</p>
        </div>

        {isSuperAdmin && activeTab === 'schools' && (
          <button onClick={openCreateSchool}
            className="btn btn-primary w-full sm:w-auto">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            New School
          </button>
        )}

        {isSuperAdmin && activeTab === 'locations' && (
          <button onClick={() => { setShowLocForm(true); setMsg(null); }}
            className="btn btn-primary w-full sm:w-auto">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            New Location
          </button>
        )}
      </div>

      <div className="tabs mb-4" role="tablist" aria-label="Franchise sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'schools'}
          onClick={() => setActiveTab('schools')}
          className="tab"
        >
          Schools
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'locations'}
          onClick={() => setActiveTab('locations')}
          className="tab"
        >
          Locations (Cities)
        </button>
      </div>

      {msg && !showSchoolForm && (
        <div
          role={msg.type === 'success' ? 'status' : 'alert'}
          className={`alert mb-4 ${msg.type === 'success' ? 'alert-success' : 'alert-danger'}`}
        >
          {msg.text}
        </div>
      )}

      {/* ── School Form Modal ──────────────────────────────────────────────── */}
      <Modal
        open={showSchoolForm}
        onClose={() => setShowSchoolForm(false)}
        closeOnBackdrop={false}
        title={editingSchoolId ? 'Edit School' : 'New School'}
        footer={
          <>
            <button onClick={() => setShowSchoolForm(false)}
              className="btn btn-secondary w-full sm:w-auto">
              Cancel
            </button>
            <button onClick={handleSaveSchool}
              className="btn btn-primary w-full sm:w-auto">
              {editingSchoolId ? 'Update School' : 'Create School'}
            </button>
          </>
        }
      >
            <div className="space-y-4">
              {msg && (
                <div
                  role={msg.type === 'success' ? 'status' : 'alert'}
                  className={`alert ${msg.type === 'success' ? 'alert-success' : 'alert-danger'}`}
                >
                  {msg.text}
                </div>
              )}

              {/* Logo Upload */}
              <div className="flex items-center gap-4">
                <button type="button"
                  aria-label="Upload school logo"
                  className="flex h-20 w-20 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border-2 border-dashed border-neutral-300 bg-neutral-50 transition-colors hover:border-primary-400"
                  onClick={() => fileRef.current?.click()}>
                  {logoPreview
                    ? <img src={logoPreview} alt="Logo" className="w-full h-full object-contain" />
                    : <svg className="h-8 w-8 text-neutral-300" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                  }
                </button>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-neutral-800">School Logo</p>
                  <p className="mb-2 text-xs text-neutral-500">PNG, JPG, WebP (click to upload)</p>
                  <button type="button" onClick={() => fileRef.current?.click()}
                    className="btn btn-secondary btn-sm">
                    Choose File
                  </button>
                  <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleLogoChange} />
                </div>
              </div>

              {[
                { label: 'School Name', required: true, key: 'school_name', type: 'text', placeholder: 'e.g. Madhuri Vidyalaya' },
                { label: 'School Code', required: false, key: 'school_code', type: 'text', placeholder: 'e.g. MV001' },
                { label: 'Email', required: false, key: 'email', type: 'email', placeholder: 'school@example.com' },
                { label: 'Phone', required: false, key: 'phone', type: 'text', placeholder: '+91 99999 99999' },
                { label: 'Address', required: false, key: 'address', type: 'text', placeholder: 'Full address' },
                { label: 'Subscription Plan', required: false, key: 'subscription_plan', type: 'text', placeholder: 'e.g. Enterprise, Basic' },
              ].map(({ label, required, key, type, placeholder }) => (
                <div key={key}>
                  <label htmlFor={`franchise-school-${key}`} className={`label ${required ? 'label-required' : ''}`}>{label}</label>
                  <input id={`franchise-school-${key}`} type={type} value={(schoolForm as any)[key]}
                    onChange={e => setSchoolForm(f => ({ ...f, [key]: e.target.value }))}
                    placeholder={placeholder}
                    className="input" />
                </div>
              ))}

              <div>
                <label htmlFor="franchise-school-theme-color" className="label">Theme Color</label>
                <div className="flex items-center gap-3">
                  <input id="franchise-school-theme-color" type="color" value={schoolForm.theme_color}
                    onChange={e => setSchoolForm(f => ({ ...f, theme_color: e.target.value }))}
                    className="h-10 w-12 cursor-pointer rounded-md border border-neutral-300 bg-white p-1" />
                  <span className="font-mono text-sm text-neutral-600">{schoolForm.theme_color}</span>
                </div>
              </div>
            </div>
      </Modal>

      {/* ── Location Form Modal ──────────────────────────────────────────────── */}
      <Modal
        open={showLocForm}
        onClose={() => setShowLocForm(false)}
        closeOnBackdrop={false}
        title="New Location"
        footer={
          <>
            <button onClick={() => setShowLocForm(false)} className="btn btn-secondary w-full sm:w-auto">Cancel</button>
            <button onClick={handleSaveLocation} className="btn btn-primary w-full sm:w-auto">Create Location</button>
          </>
        }
      >
            <div className="space-y-4">
              {msg && (
                <div
                  role={msg.type === 'success' ? 'status' : 'alert'}
                  className={`alert ${msg.type === 'success' ? 'alert-success' : 'alert-danger'}`}
                >
                  {msg.text}
                </div>
              )}
              <div>
                <label htmlFor="franchise-location-name" className="label label-required">City/Location Name</label>
                <input id="franchise-location-name" type="text" value={locForm.name} onChange={e => setLocForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Hyderabad" className="input" />
              </div>
              <div>
                <label htmlFor="franchise-location-code" className="label label-required">Short Code (3 letters)</label>
                <input id="franchise-location-code" type="text" value={locForm.code} onChange={e => setLocForm(f => ({ ...f, code: e.target.value.toUpperCase().slice(0, 3) }))}
                  placeholder="e.g. HYD" className="input" />
              </div>
            </div>
      </Modal>

      {/* ── Tabs Content ───────────────────────────────────────────────────── */}
      {activeTab === 'locations' ? (
        <div className="card card-body">
          <h2 className="section-title mb-3">Existing Locations</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {locations.map(loc => (
              <div key={loc.code} className="flex items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold text-neutral-900">{loc.name}</p>
                  <p className="font-mono text-xs text-neutral-500">{loc.code}</p>
                </div>
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-50 text-xs font-semibold text-primary-700" aria-hidden="true">
                  {loc.code}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>
          {loading ? (
            <div className="card">
              <LoadingState label="Loading schools..." />
            </div>
          ) : schools.length === 0 ? (
            <div className="card">
              <EmptyState
                title="No schools found"
                description="Create your first school to get started."
                icon={
                  <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                  </svg>
                }
              />
            </div>
          ) : (
            <div className="space-y-4">
              {schools.map(school => (
                <div key={school.id} className="card overflow-hidden">
                  {/* School Header */}
                  <div className="flex items-center justify-between gap-3 border-b border-neutral-200 px-4 py-3 sm:px-5">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-neutral-200 bg-white">
                        {school.logo_url
                          ? <img src={school.logo_url.startsWith('/') ? `${API_BASE}${school.logo_url}` : school.logo_url} alt={school.school_name}
                            className="w-full h-full object-contain"
                            onError={(e) => { console.error("Logo failed:", e.currentTarget.src); }} />
                          : <span className="text-xl font-semibold text-primary-300">{school.school_name[0]}</span>
                        }
                      </div>
                      <div className="min-w-0">
                        <h2 className="section-title break-words">{school.school_name}</h2>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          {school.school_code && (
                            <span className="badge badge-primary">{school.school_code}</span>
                          )}
                          <span className="text-xs text-neutral-500">{school.branch_count} branch{school.branch_count !== 1 ? 'es' : ''}</span>
                          {school.subscription_plan && (
                            <span className="badge badge-warning">{school.subscription_plan}</span>
                          )}
                        </div>
                      </div>
                    </div>
                    {isSuperAdmin && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button onClick={() => openEditSchool(school)}
                          className="btn-icon text-primary-600 hover:bg-primary-50 hover:text-primary-700" title="Edit" aria-label={`Edit ${school.school_name}`}>
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                          </svg>
                        </button>
                        <button onClick={() => handleDeleteSchool(school.id, school.school_name)}
                          className="btn-icon text-danger-600 hover:bg-danger-50 hover:text-danger-700" title="Deactivate" aria-label={`Deactivate ${school.school_name}`}>
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Branches */}
                  <div className="card-body">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-neutral-800">Branches</h3>
                      <button onClick={() => { setActiveBranchSchoolId(school.id); setBranchForm({ branch_name: '', branch_code: '', location_code: '' }); setMsg(null); }}
                        className="btn btn-ghost btn-sm text-primary-700">
                        <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                        </svg>
                        Add Branch
                      </button>
                    </div>

                    {/* Inline Add Branch Form */}
                    {activeBranchSchoolId === school.id && (
                      <div className="mb-4 rounded-lg border border-neutral-200 bg-neutral-50 p-3 sm:p-4">
                        <p className="eyebrow mb-3">New Branch</p>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <input value={branchForm.branch_name} onChange={e => setBranchForm(f => ({ ...f, branch_name: e.target.value }))}
                            placeholder="Branch Name *" aria-label="Branch name" className="input" />
                          <input value={branchForm.branch_code} onChange={e => setBranchForm(f => ({ ...f, branch_code: e.target.value }))}
                            placeholder="Code * (e.g. VZG01)" aria-label="Branch code" className="input" />

                          <select
                            value={branchForm.location_code}
                            onChange={e => setBranchForm(f => ({ ...f, location_code: e.target.value }))}
                            aria-label="Branch location"
                            className="select"
                          >
                            <option value="">-- Select Location --</option>
                            {locations.map(loc => (
                              <option key={loc.code} value={loc.code}>{loc.name} ({loc.code})</option>
                            ))}
                          </select>
                        </div>
                        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                          <button onClick={() => handleSaveBranch(school.id)} disabled={savingBranch}
                            className="btn btn-primary w-full sm:w-auto">
                            {savingBranch ? 'Saving...' : 'Save Branch'}
                          </button>
                          <button onClick={() => setActiveBranchSchoolId(null)}
                            className="btn btn-secondary w-full sm:w-auto">
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Branch List */}
                    {school.branches.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-neutral-300 bg-neutral-50 py-4 text-center text-sm text-neutral-500">No branches yet</p>
                    ) : (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {school.branches.map(b => (
                          <div key={b.id} className="flex items-center justify-between gap-2 rounded-lg border border-neutral-200 bg-neutral-50 py-1.5 pl-3 pr-1.5">
                            <div className="min-w-0">
                              <p className="break-words text-sm font-medium text-neutral-900">{b.branch_name}</p>
                              <p className="font-mono text-xs text-neutral-500">{b.branch_code}</p>
                            </div>
                            <button onClick={() => handleDeleteBranch(b.id)}
                              title="Remove branch"
                              aria-label={`Remove branch ${b.branch_name}`}
                              className="btn-icon text-neutral-400 hover:bg-danger-50 hover:text-danger-600">
                              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                              </svg>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default FranchiseManagement;
