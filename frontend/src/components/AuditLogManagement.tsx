import React, { useCallback, useEffect, useState } from 'react';
import { saveAs } from 'file-saver';
import { Database, Download, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import api from '../api';
import { useAuth } from '../contexts/AuthContext';

interface AuditStorageInfo {
  data_mb: number;
  index_mb: number;
  total_mb: number;
}

interface AuditStats {
  days: number;
  cutoff_date: string;
  total_count: number;
  older_count: number;
  recent_count: number;
  oldest_timestamp: string | null;
  newest_timestamp: string | null;
  storage: AuditStorageInfo | null;
  auto_cleanup_enabled: boolean;
  retention_days: number;
  last_auto_cleanup_at: string | null;
  last_auto_deleted_count: number;
}

const AuditLogManagement: React.FC = () => {
  const { hasPermission } = useAuth();
  const canDelete = hasPermission('system.audit.audit-logs', 'delete');
  const canWrite = hasPermission('system.audit.audit-logs', 'write');

  const [days, setDays] = useState<number>(30);
  const [optimizeTable, setOptimizeTable] = useState<boolean>(true);
  const [stats, setStats] = useState<AuditStats | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [exportingScope, setExportingScope] = useState<string | null>(null);
  const [purging, setPurging] = useState<boolean>(false);
  const [savingSettings, setSavingSettings] = useState<boolean>(false);
  const [autoEnabled, setAutoEnabled] = useState<boolean>(false);
  const [autoDays, setAutoDays] = useState<number>(30);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchStats = useCallback(async (targetDays = days) => {
    try {
      setLoading(true);
      const res = await api.get<AuditStats>('/audit-logs/stats', {
        params: { days: targetDays },
      });
      setStats(res.data);
      setAutoEnabled(res.data.auto_cleanup_enabled);
      setAutoDays(res.data.retention_days);
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err?.response?.data?.error || err?.message || 'Failed to load audit log stats.',
      });
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    fetchStats(days);
  }, [fetchStats, days]);

  const handleExport = async (scope: 'recent' | 'older' | 'all') => {
    try {
      setExportingScope(scope);
      setMessage(null);
      const res = await api.get('/audit-logs/export', {
        params: { scope, days },
        responseType: 'blob',
        timeout: 300000,
      });
      const today = new Date().toISOString().slice(0, 10);
      saveAs(res.data, `audit_logs_${scope}_${days}d_${today}.csv`);
      setMessage({
        type: 'success',
        text: `Backup CSV (${scope}) downloaded.`,
      });
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err?.response?.data?.error || err?.message || 'Failed to export audit logs.',
      });
    } finally {
      setExportingScope(null);
    }
  };

  const handlePurge = async () => {
    if (!stats || stats.older_count === 0) return;
    const confirmed = window.confirm(
      `Delete ${stats.older_count.toLocaleString()} audit log record(s) older than ${days} day(s) (before ${stats.cutoff_date})?\n\nMake sure you have downloaded a backup first. This cannot be undone.`
    );
    if (!confirmed) return;

    try {
      setPurging(true);
      setMessage(null);
      const res = await api.post(
        '/audit-logs/purge',
        { days, optimize: optimizeTable },
        { timeout: 300000 }
      );
      setMessage({
        type: 'success',
        text: res.data?.message || 'Old audit logs deleted.',
      });
      await fetchStats(days);
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err?.response?.data?.error || err?.message || 'Failed to delete audit logs.',
      });
    } finally {
      setPurging(false);
    }
  };

  const handleSaveSettings = async (nextEnabled: boolean, nextDays: number) => {
    try {
      setSavingSettings(true);
      setMessage(null);
      await api.post('/audit-logs/settings', {
        auto_cleanup_enabled: nextEnabled,
        retention_days: nextDays,
      });
      setAutoEnabled(nextEnabled);
      setAutoDays(nextDays);
      setMessage({
        type: 'success',
        text: nextEnabled
          ? `Auto-delete enabled: logs older than ${nextDays} day(s) will be purged daily.`
          : 'Auto-delete disabled.',
      });
      await fetchStats(days);
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err?.response?.data?.error || err?.message || 'Failed to save auto-cleanup settings.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="page max-w-5xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-neutral-900">Audit Log Management</h1>
          <p className="text-sm text-neutral-500">
            Back up recent or old audit logs, purge records older than {days} days, or enable automatic daily cleanup.
          </p>
        </div>
        <button
          type="button"
          onClick={() => fetchStats(days)}
          disabled={loading}
          className="btn btn-secondary inline-flex items-center gap-2 self-start"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {message && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            message.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card p-4">
          <div className="text-xs font-medium text-neutral-500 uppercase">Total Records</div>
          <div className="mt-1 text-2xl font-bold text-neutral-900">
            {stats ? stats.total_count.toLocaleString() : '—'}
          </div>
          {stats?.oldest_timestamp && (
            <div className="mt-1 text-xs text-neutral-500">
              Oldest: {new Date(stats.oldest_timestamp).toLocaleDateString()}
            </div>
          )}
        </div>

        <div className="card p-4">
          <div className="text-xs font-medium text-neutral-500 uppercase">Last {days} Days</div>
          <div className="mt-1 text-2xl font-bold text-emerald-700">
            {stats ? stats.recent_count.toLocaleString() : '—'}
          </div>
          <div className="mt-1 text-xs text-neutral-500">Kept after purge</div>
        </div>

        <div className="card p-4">
          <div className="text-xs font-medium text-neutral-500 uppercase">Older Than {days} Days</div>
          <div className="mt-1 text-2xl font-bold text-amber-700">
            {stats ? stats.older_count.toLocaleString() : '—'}
          </div>
          <div className="mt-1 text-xs text-neutral-500">Eligible for deletion</div>
        </div>

        <div className="card p-4">
          <div className="text-xs font-medium text-neutral-500 uppercase flex items-center gap-1">
            <Database className="w-3.5 h-3.5" /> Table Storage
          </div>
          <div className="mt-1 text-2xl font-bold text-neutral-900">
            {stats?.storage ? `${stats.storage.total_mb} MB` : 'N/A'}
          </div>
          {stats?.storage && (
            <div className="mt-1 text-xs text-neutral-500">
              Data {stats.storage.data_mb} MB + Index {stats.storage.index_mb} MB
            </div>
          )}
        </div>
      </div>

      {/* Step 1: Backup */}
      <div className="card p-5 space-y-3">
        <h2 className="text-base font-semibold text-neutral-900">1. Download Backup (CSV)</h2>
        <p className="text-sm text-neutral-600">
          Download a CSV backup before deleting records. Choose the last {days} days, only the older records about to be deleted, or the full table.
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => handleExport('recent')}
            disabled={exportingScope !== null}
            className="btn btn-secondary inline-flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            {exportingScope === 'recent' ? 'Exporting...' : `Backup Last ${days} Days`}
          </button>
          <button
            type="button"
            onClick={() => handleExport('older')}
            disabled={exportingScope !== null}
            className="btn btn-secondary inline-flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            {exportingScope === 'older' ? 'Exporting...' : `Backup Older Than ${days} Days`}
          </button>
          <button
            type="button"
            onClick={() => handleExport('all')}
            disabled={exportingScope !== null}
            className="btn btn-secondary inline-flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            {exportingScope === 'all' ? 'Exporting...' : 'Backup All Logs'}
          </button>
        </div>
      </div>

      {/* Step 2: Manual Purge */}
      <div className="card p-5 space-y-4">
        <div className="flex items-start gap-2">
          <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-semibold text-neutral-900">2. Delete Old Audit Logs</h2>
            <p className="text-sm text-neutral-600">
              Deletes records older than the selected number of days from the current date ({stats?.cutoff_date || '—'}) in safe batches.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="audit-retention-days" className="label">
              Keep last (days)
            </label>
            <input
              id="audit-retention-days"
              type="number"
              min={1}
              max={3650}
              value={days}
              onChange={(e) => setDays(Math.max(1, Number(e.target.value) || 30))}
              className="input w-32"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-sm text-neutral-700 pb-2">
            <input
              type="checkbox"
              checked={optimizeTable}
              onChange={(e) => setOptimizeTable(e.target.checked)}
              className="rounded border-neutral-300"
            />
            Reclaim disk space (OPTIMIZE TABLE on MySQL)
          </label>

          {canDelete && (
            <button
              type="button"
              onClick={handlePurge}
              disabled={purging || !stats || stats.older_count === 0}
              className="btn bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 inline-flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              {purging
                ? 'Deleting...'
                : `Delete ${stats?.older_count?.toLocaleString() ?? 0} Older Records`}
            </button>
          )}
        </div>
      </div>

      {/* Step 3: Auto-Cleanup */}
      <div className="card p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-neutral-900">3. Automatic Daily Cleanup</h2>
          <p className="text-sm text-neutral-600">
            When enabled, the backend automatically deletes audit logs older than the configured retention period once every 24 hours.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <label className="inline-flex items-center gap-2 text-sm font-medium text-neutral-800 pb-2">
            <input
              type="checkbox"
              checked={autoEnabled}
              disabled={!canWrite || savingSettings}
              onChange={(e) => setAutoEnabled(e.target.checked)}
              className="rounded border-neutral-300"
            />
            Enable automatic daily cleanup
          </label>

          <div>
            <label htmlFor="auto-retention-days" className="label">
              Auto-delete older than (days)
            </label>
            <input
              id="auto-retention-days"
              type="number"
              min={1}
              max={3650}
              value={autoDays}
              disabled={!canWrite || savingSettings}
              onChange={(e) => setAutoDays(Math.max(1, Number(e.target.value) || 30))}
              className="input w-32"
            />
          </div>

          {canWrite && (
            <button
              type="button"
              onClick={() => handleSaveSettings(autoEnabled, autoDays)}
              disabled={savingSettings}
              className="btn btn-primary"
            >
              {savingSettings ? 'Saving...' : 'Save Auto-Cleanup Settings'}
            </button>
          )}
        </div>

        {stats?.last_auto_cleanup_at && (
          <p className="text-xs text-neutral-500">
            Last auto-cleanup: {new Date(stats.last_auto_cleanup_at).toLocaleString()} ({stats.last_auto_deleted_count.toLocaleString()} rows deleted)
          </p>
        )}
      </div>
    </div>
  );
};

export default AuditLogManagement;
