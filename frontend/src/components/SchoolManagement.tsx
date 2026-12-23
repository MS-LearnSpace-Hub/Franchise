import React, { useState, useEffect, useCallback, useRef } from 'react';
import api from '../api';
import { refreshSchoolSettings } from '../hooks/useSchoolSettings';
import { canWrite } from '../utils/permissions';
import { useAuth } from '../contexts/AuthContext';
import { BuildingOfficeIcon, UserIcon, ShieldCheckIcon } from './icons';
import { LoadingState, Modal } from '../ui';

// Hifz is not ticked here: it follows the "Hifz school" switch.
const SUBJECT_CATEGORY_OPTIONS = ['Academic', 'Deeniyath', 'Non-Scholastic'];
const DEFAULT_SUBJECT_CATEGORIES = ['Deeniyath', 'Academic', 'Non-Scholastic'];

interface Branch {
  id: number;
  branch_name: string;
  branch_code: string;
}

interface School {
  id: number;
  school_name: string;
  school_code: string | null;
  logo_url: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  theme_color: string | null;
  hifz_enabled?: boolean;
  subject_categories?: string[];
  admission_categories?: string[];
  subscription_plan: string | null;
  is_active: boolean;
  branch_count: number;
  branches: Branch[];
}

interface Location {
  code: string;
  name: string;
}

const SchoolManagement: React.FC = () => {
  const { user } = useAuth();
  // Categories the school being edited created itself (kept when the form is saved)
  const [ownCategories, setOwnCategories] = useState<string[]>([]);
  // Use PBAC instead of Admin role check for actions
  const canManageSchools = canWrite(user, 'setup.school-setup.setup-school');
  const isGlobalManager = canWrite(user, 'system.franchise.franchise-management');

  const [schools, setSchools] = useState<School[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // School modal/form states
  const [showSchoolForm, setShowSchoolForm] = useState(false);
  const [editingSchoolId, setEditingSchoolId] = useState<number | null>(null);
  const [schoolForm, setSchoolForm] = useState({
    school_name: '',
    school_code: '',
    address: '',
    phone: '',
    email: '',
    theme_color: '#4f46e5',
    subscription_plan: 'Standard',
    hifz_enabled: false,
    subject_categories: DEFAULT_SUBJECT_CATEGORIES,
    admission_categories: '',
  });

  // Branch form states
  const [activeBranchSchoolId, setActiveBranchSchoolId] = useState<number | null>(null);
  const [branchForm, setBranchForm] = useState({
    branch_name: '',
    branch_code: '',
    location_code: '',
  });

  const fetchSchools = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/schools');
      setSchools(res.data.schools || []);
    } catch (e: any) {
      setMsg({ type: 'error', text: e.response?.data?.error || 'Failed to load schools' });
    } finally {
      setLoading(false);
    }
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

  const handleSaveSchool = async () => {
    if (!schoolForm.school_name.trim()) {
      setMsg({ type: 'error', text: 'School name is required' });
      return;
    }
    try {
      if (editingSchoolId) {
        await api.put(`/schools/${editingSchoolId}`, schoolForm);
      } else {
        await api.post('/schools', schoolForm);
      }
      setMsg({ type: 'success', text: editingSchoolId ? 'School updated successfully!' : 'School created successfully!' });
      setShowSchoolForm(false);
      fetchSchools();
      refreshSchoolSettings();
    } catch (e: any) {
      setMsg({ type: 'error', text: e.response?.data?.error || 'Failed to save school' });
    }
  };

  const handleSaveBranch = async () => {
    if (!branchForm.branch_name.trim() || !branchForm.branch_code.trim() || !branchForm.location_code) {
      setMsg({ type: 'error', text: 'All branch fields are required' });
      return;
    }
    try {
      await api.post(`/schools/${activeBranchSchoolId}/branches`, branchForm);
      setMsg({ type: 'success', text: 'Branch added successfully!' });
      setActiveBranchSchoolId(null);
      setBranchForm({ branch_name: '', branch_code: '', location_code: '' });
      fetchSchools();
    } catch (e: any) {
      setMsg({ type: 'error', text: e.response?.data?.error || 'Failed to add branch' });
    }
  };

  return (
    <div className="page">
      {/* Header */}
      <div className="page-header">
        <div className="min-w-0">
          <h1 className="page-title">School Management</h1>
          <p className="page-subtitle">
            {isGlobalManager ? 'Full administration of all schools and branches' : 'Manage your assigned schools and branches'}
          </p>
        </div>
        {canManageSchools && (
          <button
            onClick={() => {
              setOwnCategories([]); setSchoolForm({ school_name: '', school_code: '', address: '', phone: '', email: '', theme_color: '#4f46e5', subscription_plan: 'Standard', hifz_enabled: false, subject_categories: DEFAULT_SUBJECT_CATEGORIES, admission_categories: '' });
              setEditingSchoolId(null);
              setShowSchoolForm(true);
              setMsg(null);
            }}
            className="btn btn-primary w-full sm:w-auto"
          >
            Create School
          </button>
        )}
      </div>

      {/* Messages */}
      {msg && (
        <div
          role={msg.type === 'success' ? 'status' : 'alert'}
          className={`alert mb-4 ${msg.type === 'success' ? 'alert-success' : 'alert-danger'}`}
        >
          {msg.text}
        </div>
      )}

      {/* Loading state */}
      {loading ? (
        <div className="card">
          <LoadingState label="Loading schools & branches..." />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {schools.map(school => (
            <div key={school.id} className="card flex min-w-0 flex-col overflow-hidden">
              {/* School Info Block */}
              <div className="flex items-start justify-between gap-3 border-b border-neutral-200 px-4 py-3 sm:px-5">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg font-semibold text-white" style={{ backgroundColor: school.theme_color || '#4f46e5' }} aria-hidden="true">
                    {school.school_name.charAt(0)}
                  </div>
                  <div className="min-w-0">
                    <h2 className="section-title break-words">{school.school_name}</h2>
                    <span className="badge badge-neutral mt-1">
                      Code: {school.school_code || 'N/A'}
                    </span>
                  </div>
                </div>
                {canManageSchools && (
                  <div className="flex shrink-0 gap-2">
                    <button
                      onClick={() => {
                        setSchoolForm({
                          school_name: school.school_name,
                          school_code: school.school_code || '',
                          address: school.address || '',
                          phone: school.phone || '',
                          email: school.email || '',
                          theme_color: school.theme_color || '#4f46e5',
                          subscription_plan: school.subscription_plan || 'Standard',
                          hifz_enabled: !!school.hifz_enabled,
                          subject_categories: (school.subject_categories || DEFAULT_SUBJECT_CATEGORIES).filter(c => c !== 'Hifz'),
                          admission_categories: (school.admission_categories || []).join(', '),
                        });
                        setOwnCategories((school.subject_categories || []).filter(c => c !== 'Hifz' && !SUBJECT_CATEGORY_OPTIONS.includes(c)));
                        setEditingSchoolId(school.id);
                        setShowSchoolForm(true);
                        setMsg(null);
                      }}
                      className="btn btn-secondary btn-sm"
                      title="Edit School"
                    >
                      Edit
                    </button>
                  </div>
                )}
              </div>

              {/* School Details */}
              <div className="grid grid-cols-1 gap-x-4 gap-y-2 border-b border-neutral-200 bg-neutral-50 px-4 py-3 text-[13px] text-neutral-700 sm:grid-cols-2 sm:px-5">
                <div className="min-w-0 break-words">
                  <span className="font-semibold text-neutral-500">Phone:</span> {school.phone || 'N/A'}
                </div>
                <div className="min-w-0 break-all">
                  <span className="font-semibold text-neutral-500">Email:</span> {school.email || 'N/A'}
                </div>
                <div className="min-w-0 break-words sm:col-span-2">
                  <span className="font-semibold text-neutral-500">Address:</span> {school.address || 'N/A'}
                </div>
              </div>

              {/* Branches Block */}
              <div className="card-body flex flex-1 flex-col">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-neutral-800">Branches ({school.branches.length})</h3>
                  {canManageSchools && (
                    <button
                      onClick={() => {
                        setActiveBranchSchoolId(school.id);
                        setBranchForm({ branch_name: '', branch_code: '', location_code: '' });
                        setMsg(null);
                      }}
                      className="btn btn-ghost btn-sm text-primary-700"
                    >
                      + Add Branch
                    </button>
                  )}
                </div>

                <div className="flex-1 space-y-2">
                  {school.branches.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-neutral-300 bg-neutral-50 py-5 text-center text-sm text-neutral-500">
                      No branches assigned/created.
                    </div>
                  ) : (
                    school.branches.map(branch => (
                      <div key={branch.id} className="flex items-center justify-between rounded-lg border border-neutral-200 bg-white px-3 py-2.5">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-neutral-100 text-sm font-semibold text-neutral-600" aria-hidden="true">
                            {branch.branch_name.charAt(0)}
                          </div>
                          <div className="min-w-0">
                            <span className="block break-words text-sm font-medium text-neutral-900">{branch.branch_name}</span>
                            <span className="text-xs text-neutral-500">Code: {branch.branch_code}</span>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* School Form Dialog */}
      <Modal
        open={showSchoolForm}
        onClose={() => setShowSchoolForm(false)}
        closeOnBackdrop={false}
        title={editingSchoolId ? 'Edit School Details' : 'Create New School'}
        footer={
          <>
            <button onClick={() => setShowSchoolForm(false)} className="btn btn-secondary w-full sm:w-auto">
              Cancel
            </button>
            <button onClick={handleSaveSchool} className="btn btn-primary w-full sm:w-auto">
              Save School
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
              <div>
                <label htmlFor="school-form-name" className="label label-required">School Name</label>
                <input
                  id="school-form-name"
                  type="text"
                  value={schoolForm.school_name}
                  onChange={e => setSchoolForm(f => ({ ...f, school_name: e.target.value }))}
                  className="input"
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="school-form-code" className="label">School Code</label>
                  <input
                    id="school-form-code"
                    type="text"
                    value={schoolForm.school_code}
                    onChange={e => setSchoolForm(f => ({ ...f, school_code: e.target.value }))}
                    className="input"
                  />
                </div>
                <div>
                  <label htmlFor="school-form-plan" className="label">Subscription Plan</label>
                  <input
                    id="school-form-plan"
                    type="text"
                    value={schoolForm.subscription_plan}
                    onChange={e => setSchoolForm(f => ({ ...f, subscription_plan: e.target.value }))}
                    className="input"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="school-form-theme-color" className="label">Theme Color</label>
                <div className="flex items-center gap-3">
                  <input
                    id="school-form-theme-color"
                    type="color"
                    value={schoolForm.theme_color}
                    onChange={e => setSchoolForm(f => ({ ...f, theme_color: e.target.value }))}
                    className="h-10 w-12 cursor-pointer rounded-md border border-neutral-300 bg-white p-1"
                  />
                  <span className="font-mono text-sm text-neutral-600">{schoolForm.theme_color}</span>
                </div>
              </div>
              <div className="rounded-lg border border-neutral-200 p-3">
                <p className="label !mb-2">Subject categories</p>
                <div className="flex flex-wrap gap-x-5 gap-y-1">
                  {/* Built-in categories, then any the school created itself */}
                  {[...SUBJECT_CATEGORY_OPTIONS, ...ownCategories].map(c => (
                    <label key={c} className="flex min-h-[2.25rem] cursor-pointer items-center gap-2 text-sm text-neutral-800">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-primary-600"
                        checked={schoolForm.subject_categories.includes(c)}
                        onChange={e => setSchoolForm(f => ({
                          ...f,
                          subject_categories: e.target.checked
                            ? [...f.subject_categories, c]
                            : f.subject_categories.filter(x => x !== c),
                        }))}
                      />
                      {c}
                    </label>
                  ))}
                </div>
                <p className="field-hint">Only the ticked categories are offered in Subject Master and marks screens for this school.</p>

                <label className="mt-3 flex min-h-[2.25rem] cursor-pointer items-center gap-2 text-sm font-medium text-neutral-900">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-primary-600"
                    checked={schoolForm.hifz_enabled}
                    onChange={e => setSchoolForm(f => ({ ...f, hifz_enabled: e.target.checked }))}
                  />
                  Hifz school
                </label>
                <p className="field-hint">Switches on Hifz Academic (targets, progress entry, rewards) and the Hifz subject category for this school only.</p>

                <label htmlFor="school-form-admission-categories" className="label mt-3">Admission categories</label>
                <input
                  id="school-form-admission-categories"
                  type="text"
                  value={schoolForm.admission_categories}
                  onChange={e => setSchoolForm(f => ({ ...f, admission_categories: e.target.value }))}
                  className="input"
                  placeholder={schoolForm.hifz_enabled ? 'Hifz, Hifz+Nazira' : 'Regular, Day-Scholar'}
                />
                <p className="field-hint">Separate with commas. Leave empty to use {schoolForm.hifz_enabled ? 'Hifz, Hifz+Nazira' : 'Regular, Day-Scholar'}.</p>
              </div>
              <div>
                <label htmlFor="school-form-email" className="label">Email</label>
                <input
                  id="school-form-email"
                  type="email"
                  value={schoolForm.email}
                  onChange={e => setSchoolForm(f => ({ ...f, email: e.target.value }))}
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="school-form-phone" className="label">Phone</label>
                <input
                  id="school-form-phone"
                  type="text"
                  inputMode="tel"
                  value={schoolForm.phone}
                  onChange={e => setSchoolForm(f => ({ ...f, phone: e.target.value }))}
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="school-form-address" className="label">Address</label>
                <textarea
                  id="school-form-address"
                  value={schoolForm.address}
                  onChange={e => setSchoolForm(f => ({ ...f, address: e.target.value }))}
                  className="textarea"
                />
              </div>
            </div>
      </Modal>

      {/* Branch Form Dialog */}
      <Modal
        open={activeBranchSchoolId !== null}
        onClose={() => setActiveBranchSchoolId(null)}
        closeOnBackdrop={false}
        title="Add New Branch"
        footer={
          <>
            <button onClick={() => setActiveBranchSchoolId(null)} className="btn btn-secondary w-full sm:w-auto">
              Cancel
            </button>
            <button onClick={handleSaveBranch} className="btn btn-primary w-full sm:w-auto">
              Save Branch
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
              <div>
                <label htmlFor="branch-form-name" className="label label-required">Branch Name</label>
                <input
                  id="branch-form-name"
                  type="text"
                  placeholder="e.g. Hyderabad Branch"
                  value={branchForm.branch_name}
                  onChange={e => setBranchForm(f => ({ ...f, branch_name: e.target.value }))}
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="branch-form-code" className="label label-required">Branch Code</label>
                <input
                  id="branch-form-code"
                  type="text"
                  placeholder="e.g. HYD"
                  value={branchForm.branch_code}
                  onChange={e => setBranchForm(f => ({ ...f, branch_code: e.target.value }))}
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="branch-form-location" className="label label-required">Location Code</label>
                <select
                  id="branch-form-location"
                  value={branchForm.location_code}
                  onChange={e => setBranchForm(f => ({ ...f, location_code: e.target.value }))}
                  className="select"
                >
                  <option value="">-- Select Location --</option>
                  {locations.map(loc => (
                    <option key={loc.code} value={loc.code}>{loc.name} ({loc.code})</option>
                  ))}
                </select>
              </div>
            </div>
      </Modal>
    </div>
  );
};

export default SchoolManagement;
