import React, { useEffect, useState } from 'react';
import { Edit2, Eye, Plus, Save, Trash2 } from 'lucide-react';
import api from '../api';
import { useAuth } from '../contexts/AuthContext';
import { Alert, Button, EmptyState, LoadingState, Modal, PageHeader, confirmDialog, notify } from '../ui';

const PERMISSION = 'academics.hifz.target-settings';
const MAX_PARAS = 30;
const PREVIEW_HEAD_ROWS = 7;

interface Program {
  id: number;
  program_name: string;
  total_months: number;
  total_paras: number;
}

interface FormData {
  program_name: string;
  total_months: string;
  total_paras: string;
}

const EMPTY_FORM: FormData = { program_name: '', total_months: '24', total_paras: '30' };

const paceOf = (paras: number, months: number) => (months > 0 ? paras / months : 0);

const HifzTargetSettings: React.FC = () => {
  const { hasPermission } = useAuth();
  const canWrite = hasPermission(PERMISSION, 'write');
  const canDelete = hasPermission(PERMISSION, 'delete');

  const [programs, setPrograms] = useState<Program[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Program | null>(null); // null = creating
  const [formData, setFormData] = useState<FormData>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const fetchPrograms = async () => {
    setLoading(true);
    try {
      const res = await api.get('/hifz/programs');
      setPrograms(Array.isArray(res.data) ? res.data : []);
      setLoadError(null);
    } catch (err: any) {
      setLoadError(err.response?.data?.message || 'Unable to load target levels.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPrograms();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setFormData(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openProgram = (prog: Program) => {
    setEditing(prog);
    setFormData({
      program_name: prog.program_name,
      total_months: String(prog.total_months),
      total_paras: String(prog.total_paras),
    });
    setFormError(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    if (!saving) setModalOpen(false);
  };

  const handleSave = async () => {
    if (!canWrite) return;
    const name = formData.program_name.trim();
    if (!name || !formData.total_months || !formData.total_paras) {
      setFormError('All fields are required.');
      return;
    }

    const months = Number(formData.total_months);
    const paras = Number(formData.total_paras);
    if (!Number.isInteger(months) || !Number.isInteger(paras)) {
      setFormError('Months and Paras must be whole numbers.');
      return;
    }
    if (months <= 0 || paras <= 0) {
      setFormError('Months and Paras must be positive numbers.');
      return;
    }
    if (paras > MAX_PARAS) {
      setFormError(`Total paras cannot be more than ${MAX_PARAS}.`);
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const payload = { program_name: name, total_months: months, total_paras: paras };
      if (editing) {
        await api.put(`/hifz/programs/${editing.id}`, payload);
        notify.success('Target Level updated successfully!');
      } else {
        await api.post('/hifz/programs', payload);
        notify.success('Target Level created successfully!');
      }
      setModalOpen(false);
      await fetchPrograms();
    } catch (err: any) {
      setFormError(err.response?.data?.message || 'Error saving.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (prog: Program) => {
    if (!canDelete) return;
    const ok = await confirmDialog(`Are you sure you want to delete the target level "${prog.program_name}"?`, {
      title: 'Delete target level',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;

    setDeletingId(prog.id);
    try {
      await api.delete(`/hifz/programs/${prog.id}`);
      notify.success('Target level deleted.');
      await fetchPrograms();
    } catch (err: any) {
      notify.error(err.response?.data?.message || 'Error deleting target level.');
    } finally {
      setDeletingId(null);
    }
  };

  // Live preview of the expected (standard) line
  const previewMonths = Math.max(parseInt(formData.total_months, 10) || 24, 1);
  const previewParas = Math.max(parseInt(formData.total_paras, 10) || 30, 1);
  const pace = paceOf(previewParas, previewMonths);
  const expectedAt = (month: number) => Math.min(Number((pace * month).toFixed(1)), previewParas);
  // Months 0..previewMonths: the first few rows, a gap, then the final month.
  const headCount = Math.min(PREVIEW_HEAD_ROWS, previewMonths);
  const hiddenCount = previewMonths - headCount;

  const readOnly = !canWrite;
  const modalTitle = readOnly ? 'Target Level' : editing ? 'Edit Target Level' : 'Create New Target Level';

  return (
    <div className="space-y-4">
      <PageHeader
        title="Hifz Target Level Master"
        subtitle="Target levels set the expected pace (paras per month) drawn on the Hifz report card."
        actions={
          canWrite ? (
            <Button
              className="w-full sm:w-auto"
              onClick={openCreate}
              icon={<Plus className="h-4 w-4" aria-hidden="true" />}
            >
              Add Target Level
            </Button>
          ) : undefined
        }
      />

      {loadError && <Alert tone="danger">{loadError}</Alert>}

      {loading && programs.length === 0 ? (
        <div className="card">
          <LoadingState label="Loading target levels…" />
        </div>
      ) : programs.length === 0 ? (
        !loadError && (
          <div className="card">
            <EmptyState
              title="No target levels found"
              description={canWrite ? 'Create a target level to set the expected Hifz pace.' : undefined}
              action={
                canWrite ? (
                  <Button size="sm" onClick={openCreate} icon={<Plus className="h-4 w-4" aria-hidden="true" />}>
                    Add Target Level
                  </Button>
                ) : undefined
              }
            />
          </div>
        )
      ) : (
        <div className="table-wrap">
          <table className="data-table table-stack">
            <thead>
              <tr>
                <th>Target Level</th>
                <th className="num">Total Months</th>
                <th className="num">Total Paras</th>
                <th className="num">Paras / Month</th>
                <th className="actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {programs.map((p) => (
                <tr key={p.id}>
                  <td data-label="Target Level" data-primary>
                    <span className="break-words">{p.program_name}</span>
                  </td>
                  <td data-label="Total Months" className="num">{p.total_months}</td>
                  <td data-label="Total Paras" className="num">{p.total_paras}</td>
                  <td data-label="Paras / Month" className="num">
                    {paceOf(p.total_paras, p.total_months).toFixed(2)}
                  </td>
                  <td className="actions">
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openProgram(p)}
                        icon={
                          canWrite ? (
                            <Edit2 className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )
                        }
                      >
                        {canWrite ? 'Edit' : 'View'}
                      </Button>
                      {canDelete && (
                        <Button
                          variant="danger-outline"
                          size="sm"
                          onClick={() => handleDelete(p)}
                          loading={deletingId === p.id}
                          disabled={deletingId !== null}
                          icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                        >
                          Delete
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={closeModal}
        title={modalTitle}
        size="md"
        closeOnBackdrop={false}
        footer={
          readOnly ? (
            <Button variant="secondary" onClick={closeModal}>Close</Button>
          ) : (
            <>
              <Button variant="secondary" onClick={closeModal} disabled={saving}>Cancel</Button>
              <Button onClick={handleSave} loading={saving} icon={<Save className="h-4 w-4" aria-hidden="true" />}>
                {saving ? 'Saving...' : 'Save Target Level'}
              </Button>
            </>
          )
        }
      >
        <div className="space-y-5">
          {formError && <Alert tone="danger">{formError}</Alert>}

          <div className="form-grid">
            <div className="sm:col-span-2 lg:col-span-1">
              <label htmlFor="hifz-target-name" className="label label-required">Target Level Name</label>
              <input
                id="hifz-target-name"
                type="text"
                className="input"
                maxLength={100}
                value={formData.program_name}
                onChange={(e) => setFormData({ ...formData, program_name: e.target.value })}
                placeholder="e.g. Hifz + Nazira"
                disabled={readOnly || saving}
                data-autofocus
              />
            </div>
            <div>
              <label htmlFor="hifz-target-months" className="label label-required">Total Target Months</label>
              <input
                id="hifz-target-months"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                className="input"
                value={formData.total_months}
                onChange={(e) => setFormData({ ...formData, total_months: e.target.value })}
                disabled={readOnly || saving}
              />
            </div>
            <div>
              <label htmlFor="hifz-target-paras" className="label label-required">Total Target Paras</label>
              <input
                id="hifz-target-paras"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_PARAS}
                step={1}
                className="input"
                value={formData.total_paras}
                onChange={(e) => setFormData({ ...formData, total_paras: e.target.value })}
                disabled={readOnly || saving}
              />
            </div>
          </div>

          <div>
            <h3 className="section-title">Standard Graph Preview</h3>
            <p className="mb-3 mt-1 text-sm text-neutral-600">
              Based on these settings, students in this target level are expected to complete{' '}
              <strong className="text-primary-700">{pace.toFixed(2)} paras per month</strong>. This standard line
              will be drawn on their report card.
            </p>
            <div className="table-wrap">
              <table className="data-table table-compact">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th className="num">Expected Paras Completed</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: headCount }, (_, month) => (
                    <tr key={month}>
                      <td>Month {month}</td>
                      <td className="num font-medium">{expectedAt(month)}</td>
                    </tr>
                  ))}
                  {hiddenCount > 0 && (
                    <tr>
                      <td colSpan={2} className="text-center text-neutral-400">
                        ... {hiddenCount} more month{hiddenCount === 1 ? '' : 's'} ...
                      </td>
                    </tr>
                  )}
                  <tr className="bg-primary-50/40">
                    <td>Month {previewMonths} (Final)</td>
                    <td className="num font-bold text-primary-700">{expectedAt(previewMonths)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default HifzTargetSettings;
