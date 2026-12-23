import React, { useState, useEffect, useCallback, useMemo } from 'react';
import api from '../api';
import { useAuth } from '../contexts/AuthContext';
import { OnlineClassItem } from '../types';
import { Alert, Badge, EmptyState, LoadingState, Modal, PageHeader, confirmDialog, notify } from '../ui';

// start_datetime is stored as a plain wall-clock string (e.g. "2026-09-01T12:55:00")
// representing the time in the class's own `timezone` field — not the viewer's.
// We show those exact numbers as-is and always label the timezone, so it's
// never mistaken for the viewer's own local time.
const formatClassDateTime = (isoString: string, timezone?: string | null) => {
  if (!isoString) return '-';
  const [datePart, timePart] = isoString.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [hour, minute] = (timePart || '00:00:00').split(':').map(Number);
  const d = new Date(year, (month || 1) - 1, day || 1, hour || 0, minute || 0);
  const formatted = d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${formatted} (${timezone || 'Asia/Kolkata'})`;
};

const getLocalDateString = (d: Date = new Date()) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const shiftDay = (isoDate: string, delta: number) => {
  const d = new Date(isoDate + 'T00:00:00');
  d.setDate(d.getDate() + delta);
  return getLocalDateString(d);
};

const OnlineClass: React.FC = () => {
    const { hasPermission } = useAuth();
  const canWrite = hasPermission('academics.online-class.online-class', 'write');
    const canManageZoomSettings = hasPermission('academics.online-class.zoom-settings', 'write');
  const [showZoomSettings, setShowZoomSettings] = useState(false);
  const [googleStatus, setGoogleStatus] = useState<{ connected: boolean; google_email?: string | null; reason?: string } | null>(null);
  const [googleConnecting, setGoogleConnecting] = useState(false);

  useEffect(() => {
    api.get('/online-classes/google/status')
      .then((res) => setGoogleStatus(res.data))
      .catch(() => setGoogleStatus(null));
  }, []);

  const handleGoogleConnect = async () => {
    setGoogleConnecting(true);
    try {
      const res = await api.get('/online-classes/google/connect');
      if (res.data?.authorization_url) {
        window.location.href = res.data.authorization_url;
      }
    } catch (e: any) {
      setError(e.response?.data?.error || 'Failed to start Google connection');
      setGoogleConnecting(false);
    }
  };

  const handleGoogleDisconnect = async () => {
    if (!(await confirmDialog("Disconnect your Google account? You won't be able to schedule new Google Meet classes until you reconnect."))) return;
    try {
      await api.delete('/online-classes/google/disconnect');
      setGoogleStatus({ connected: false });
    } catch (e: any) {
      setError(e.response?.data?.error || 'Failed to disconnect Google account');
    }
  };

    const [classes, setClasses] = useState<OnlineClassItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<OnlineClassItem | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<OnlineClassItem | null>(null);
  const [joiningId, setJoiningId] = useState<number | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

    const [statusFilter, setStatusFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [calendarDate, setCalendarDate] = useState(() => getLocalDateString());

    const fetchClasses = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | number> = {};
      if (statusFilter) params.status = statusFilter;
      if (viewMode === 'calendar') {
        params.from_date = calendarDate;
        params.to_date = calendarDate;
        params.page_size = 200;
      } else {
        if (fromDate) params.from_date = fromDate;
        if (toDate) params.to_date = toDate;
        params.page = page;
        params.page_size = 50;
      }
      const res = await api.get('/online-classes', { params });
      setClasses(res.data?.items || []);
      setTotalPages(res.data?.total_pages || 1);
      setTotalCount(res.data?.total || 0);
    } catch (e: any) {
      setError(e.response?.data?.error || 'Failed to load online classes');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, fromDate, toDate, page, viewMode, calendarDate]);

  useEffect(() => {
    fetchClasses();
  }, [fetchClasses]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, fromDate, toDate]);

  // Teacher/title search is done here in the browser, on top of whatever the
  // backend already filtered by status/date — the backend has no text-search
  // endpoint yet, so this keeps things simple without adding a new API.
  const displayedClasses = classes.filter((c) => {
    if (!searchText.trim()) return true;
    const q = searchText.trim().toLowerCase();
    return c.title.toLowerCase().includes(q) || (c.teacher_name || '').toLowerCase().includes(q);
  });

  const handleJoin = async (c: OnlineClassItem) => {
    setRowError(null);
    setJoiningId(c.id);
    try {
      const res = await api.get(`/online-classes/${c.id}/join`);
      const url = res.data?.join_url;
      if (url) {
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        setRowError('No join link is available for this class yet.');
      }
    } catch (e: any) {
      setRowError(e.response?.data?.error || 'Unable to join this class.');
    } finally {
      setJoiningId(null);
    }
  };

  return (
    <div className="page">
      <PageHeader
        title="Online Classes"
        subtitle="Schedule and manage Zoom / Google Meet classes"
        actions={
          <>
            {googleStatus && !googleStatus.reason && (
              googleStatus.connected ? (
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span className="min-w-0 break-all text-neutral-600">Google: <span className="font-medium text-neutral-800">{googleStatus.google_email || 'Connected'}</span></span>
                  <button type="button" onClick={handleGoogleDisconnect} className="btn btn-link text-danger-600">Disconnect</button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleGoogleConnect}
                  disabled={googleConnecting}
                  className="btn btn-secondary w-full sm:w-auto"
                >
                  {googleConnecting ? 'Redirecting...' : 'Connect Google Account'}
                </button>
              )
            )}
            {canManageZoomSettings && (
              <button
                type="button"
                onClick={() => setShowZoomSettings(true)}
                className="btn btn-secondary w-full sm:w-auto"
              >
                Zoom Settings
              </button>
            )}
            {canWrite && (
              <button
                type="button"
                onClick={() => setShowScheduleModal(true)}
                className="btn btn-primary w-full sm:w-auto"
              >
                + Schedule Class
              </button>
            )}
          </>
        }
      />

      {error && <Alert tone="danger" className="mb-4">{error}</Alert>}
      {rowError && (
        <Alert tone="danger" className="mb-4" onDismiss={() => setRowError(null)}>{rowError}</Alert>
      )}

      <div className="card mb-4 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
          <div className="sm:col-span-2 lg:col-span-1">
            <label htmlFor="oc-search" className="label">Search (title or teacher)</label>
            <input
              id="oc-search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="input"
              placeholder="e.g. Ravi Kumar, Algebra"
            />
          </div>
          <div>
            <label htmlFor="oc-status" className="label">Status</label>
            <select
              id="oc-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="select"
            >
              <option value="">All</option>
              <option value="SCHEDULED">Scheduled</option>
              <option value="CANCELLED">Cancelled</option>
              <option value="COMPLETED">Completed</option>
            </select>
          </div>
          <div>
            <label htmlFor="oc-from" className="label">From</label>
            <input id="oc-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="input" />
          </div>
          <div>
            <label htmlFor="oc-to" className="label">To</label>
            <input id="oc-to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="input" />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="segmented" role="group" aria-label="View mode">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              className="segmented-item"
            >List</button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              aria-pressed={viewMode === 'calendar'}
              className="segmented-item"
            >Calendar</button>
          </div>
          {(statusFilter || fromDate || toDate || searchText) && (
            <button
              type="button"
              onClick={() => { setStatusFilter(''); setFromDate(''); setToDate(''); setSearchText(''); }}
              className="btn btn-ghost btn-sm"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {viewMode === 'calendar' && (
        <div className="card mb-4 flex flex-wrap items-center gap-2 p-3">
          <button type="button" onClick={() => setCalendarDate((d) => shiftDay(d, -1))} className="btn btn-secondary btn-sm">‹ Prev</button>
          <input type="date" aria-label="Calendar date" value={calendarDate} onChange={(e) => setCalendarDate(e.target.value)} className="input min-w-0 flex-1 sm:w-auto sm:flex-none" />
          <button type="button" onClick={() => setCalendarDate((d) => shiftDay(d, 1))} className="btn btn-secondary btn-sm">Next ›</button>
          <button type="button" onClick={() => setCalendarDate(getLocalDateString())} className="btn btn-ghost btn-sm text-primary-700">Today</button>
        </div>
      )}

      {viewMode === 'list' && (
      <div className="table-wrap">
        <table className="data-table table-stack">
          <thead>
            <tr>
              <th>Title</th>
              <th>Teacher</th>
              <th>Platform</th>
              <th>Start</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={6}><LoadingState className="w-full py-8" /></td></tr>
            ) : displayedClasses.length === 0 ? (
              <tr><td colSpan={6}><EmptyState className="w-full py-10" title="No online classes found." /></td></tr>
            ) : (
              displayedClasses.map((c) => (
                <tr key={c.id}>
                  <td data-label="Title" data-primary className="font-medium text-neutral-900">{c.title}</td>
                  <td data-label="Teacher">{c.teacher_name || '-'}</td>
                  <td data-label="Platform" className="capitalize">{c.platform.replace('_', ' ')}</td>
                  <td data-label="Start">{formatClassDateTime(c.start_datetime, c.timezone)}</td>
                  <td data-label="Status">
                    <Badge
                      dot
                      tone={c.status === 'SCHEDULED' ? 'success' : c.status === 'CANCELLED' ? 'danger' : 'neutral'}
                    >{c.status}</Badge>
                  </td>
                  <td data-label="Actions">
                    {c.status === 'SCHEDULED' ? (
                      <div className="flex flex-wrap items-center justify-end gap-2 sm:justify-start">
                        <button
                          type="button"
                          onClick={() => handleJoin(c)}
                          disabled={joiningId === c.id}
                          className="btn btn-success btn-sm"
                        >
                          {joiningId === c.id ? 'Joining...' : 'Join'}
                        </button>
                        {canWrite && (
                          <>
                            <button
                              type="button"
                              onClick={() => setRescheduleTarget(c)}
                              className="btn btn-secondary btn-sm"
                            >
                              Reschedule
                            </button>
                            <button
                              type="button"
                              onClick={() => setCancelTarget(c)}
                              className="btn btn-danger-outline btn-sm"
                            >
                              Cancel
                            </button>
                          </>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-neutral-500">
                        {c.status === 'CANCELLED' && c.cancel_reason ? `Cancelled: ${c.cancel_reason}` : '—'}
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      )}

      {viewMode === 'list' && totalPages > 1 && (
        <div className="mt-4 flex flex-col items-center gap-3 text-sm text-neutral-600 sm:flex-row sm:justify-between">
          <span>Page {page} of {totalPages} ({totalCount} classes)</span>
          <div className="flex gap-2">
            <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} className="btn btn-secondary btn-sm">Previous</button>
            <button type="button" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages} className="btn btn-secondary btn-sm">Next</button>
          </div>
        </div>
      )}

      {viewMode === 'calendar' && (
        <DayCalendarView
          day={calendarDate}
          classes={displayedClasses}
          canWrite={canWrite}
          joiningId={joiningId}
          onJoin={handleJoin}
          onReschedule={setRescheduleTarget}
          onCancel={setCancelTarget}
        />
      )}

      {showScheduleModal && (
        <ScheduleClassModal
          onClose={() => setShowScheduleModal(false)}
          onScheduled={() => { setShowScheduleModal(false); fetchClasses(); }}
        />
      )}

      {cancelTarget && (
        <CancelClassModal
          classItem={cancelTarget}
          onClose={() => setCancelTarget(null)}
          onCancelled={() => { setCancelTarget(null); fetchClasses(); }}
        />
      )}

            {rescheduleTarget && (
        <RescheduleClassModal
          classItem={rescheduleTarget}
          onClose={() => setRescheduleTarget(null)}
          onRescheduled={() => { setRescheduleTarget(null); fetchClasses(); }}
        />
      )}

      {showZoomSettings && (
        <ZoomSettingsModal onClose={() => setShowZoomSettings(false)} />
      )}
    </div>
  );
};

const DAY_START_HOUR = 7;
const DAY_END_HOUR = 20;

const DayCalendarView: React.FC<{
  day: string;
  classes: OnlineClassItem[];
  canWrite: boolean;
  joiningId: number | null;
  onJoin: (c: OnlineClassItem) => void;
  onReschedule: (c: OnlineClassItem) => void;
  onCancel: (c: OnlineClassItem) => void;
}> = ({ day, classes, canWrite, joiningId, onJoin, onReschedule, onCancel }) => {
  const dayClasses = classes.filter((c) => c.start_datetime.startsWith(day));
  const totalMinutes = (DAY_END_HOUR - DAY_START_HOUR) * 60;
  const hours = Array.from({ length: DAY_END_HOUR - DAY_START_HOUR + 1 }, (_, i) => DAY_START_HOUR + i);

  const topPct = (c: OnlineClassItem) => {
    const [, timePart] = c.start_datetime.split('T');
    const [h, m] = (timePart || '00:00').split(':').map(Number);
    const minutesFromStart = (h - DAY_START_HOUR) * 60 + m;
    return Math.max(0, Math.min(100, (minutesFromStart / totalMinutes) * 100));
  };
  const heightPct = (c: OnlineClassItem) => Math.max(3, (c.duration_minutes / totalMinutes) * 100);

  const statusColor = (s: string) =>
    s === 'SCHEDULED' ? 'bg-primary-100 border-primary-400 text-primary-800' :
    s === 'CANCELLED' ? 'bg-danger-50 border-danger-300 text-danger-700 line-through' :
    'bg-neutral-100 border-neutral-300 text-neutral-600';

  return (
    <div className="card p-3 sm:p-4">
      {dayClasses.length === 0 ? (
        <EmptyState title="No online classes scheduled on this day." />
      ) : (
        <div className="relative flex" style={{ height: `${(DAY_END_HOUR - DAY_START_HOUR) * 56}px` }}>
          <div className="relative w-16 flex-shrink-0 text-xs text-neutral-500">
            {hours.map((h) => (
              <div key={h} className="absolute -translate-y-2" style={{ top: `${((h - DAY_START_HOUR) / (DAY_END_HOUR - DAY_START_HOUR)) * 100}%` }}>
                {h % 12 === 0 ? 12 : h % 12}:00 {h < 12 ? 'AM' : 'PM'}
              </div>
            ))}
          </div>
          <div className="relative min-w-0 flex-1 border-l border-neutral-200">
            {hours.map((h) => (
              <div key={h} className="absolute w-full border-t border-neutral-100" style={{ top: `${((h - DAY_START_HOUR) / (DAY_END_HOUR - DAY_START_HOUR)) * 100}%` }} />
            ))}
            {dayClasses.map((c) => (
              <div key={c.id} className={`absolute left-1 right-1 rounded-md border px-2 py-1 text-xs overflow-hidden ${statusColor(c.status)}`}
                   style={{ top: `${topPct(c)}%`, height: `${heightPct(c)}%`, minHeight: '28px' }}>
                <div className="font-semibold truncate">{c.title}</div>
                <div className="truncate">{c.teacher_name} · {c.platform.replace('_', ' ')}</div>
                {c.status === 'SCHEDULED' && (
                  <div className="mt-0.5 flex gap-2">
                    <button type="button" onClick={() => onJoin(c)} disabled={joiningId === c.id} className="underline hover:no-underline">Join</button>
                    {canWrite && (<>
                      <button type="button" onClick={() => onReschedule(c)} className="underline hover:no-underline">Reschedule</button>
                      <button type="button" onClick={() => onCancel(c)} className="underline hover:no-underline">Cancel</button>
                    </>)}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

interface ScheduleClassModalProps {
  onClose: () => void;
  onScheduled: () => void;
}

const ScheduleClassModal: React.FC<ScheduleClassModalProps> = ({ onClose, onScheduled }) => {
  const [title, setTitle] = useState('');
  const [platform, setPlatform] = useState<'zoom' | 'google_meet'>('zoom');
  const [teacherId, setTeacherId] = useState('');
  const [startDatetime, setStartDatetime] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceDays, setRecurrenceDays] = useState<string[]>([]);
  const [recurrenceEndDate, setRecurrenceEndDate] = useState('');
    const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<string[] | null>(null);
  const [teachers, setTeachers] = useState<{ id: number; name: string }[]>([]);
  const [teachersLoading, setTeachersLoading] = useState(false);
  const [teacherSearch, setTeacherSearch] = useState('');
  const [showTeacherDropdown, setShowTeacherDropdown] = useState(false);
    const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [classes, setClassOptions] = useState<{ id: number; class_name: string; sections: { id: number; name: string }[] }[]>([]);
  const [subjects, setSubjects] = useState<{ id: number; subject_name: string }[]>([]);
  const [myAssignments, setMyAssignments] = useState<{ class_id: number; class_name: string; section_id: number; section_name: string; subject_id: number; subject_name: string }[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const { hasPermission } = useAuth();
  const canBrowseTeachers = hasPermission('hr.hr.staff-master', 'read');

  useEffect(() => {
    const loadOptions = async () => {
      setOptionsLoading(true);
      try {
        if (canBrowseTeachers) {
          // Admin / anyone with HR-level access: browse every class/section/subject in the school.
          const [classRes, subjectRes] = await Promise.all([
            api.get('/classes/summary'),
            api.get('/academic/subjects'),
          ]);
          setClassOptions(classRes.data || []);
          setSubjects(subjectRes.data || []);
        } else {
          // Teacher-locked users: only what they're actually assigned to teach,
          // from Subject-Teacher Assignment — not the full school-wide list.
          const res = await api.get('/online-classes/my-assignments');
          setMyAssignments(res.data || []);
        }
      } catch (e: any) {
        console.error('Failed to load class/subject options:', e.response?.data || e.message);
      } finally {
        setOptionsLoading(false);
      }
    };
    loadOptions();
  }, [canBrowseTeachers]);

  // Derived, teacher-locked versions of the class/section/subject lists,
  // built from myAssignments instead of the full school-wide master data.
  const myClasses = useMemo(() => {
    const map = new Map<number, { id: number; class_name: string; sections: Map<number, { id: number; name: string }> }>();
    myAssignments.forEach((a) => {
      if (!map.has(a.class_id)) {
        map.set(a.class_id, { id: a.class_id, class_name: a.class_name, sections: new Map() });
      }
      map.get(a.class_id)!.sections.set(a.section_id, { id: a.section_id, name: a.section_name });
    });
    return Array.from(map.values()).map((c) => ({ id: c.id, class_name: c.class_name, sections: Array.from(c.sections.values()) }));
  }, [myAssignments]);

  const mySubjectsForSelection = useMemo(() => {
    if (!classId || !sectionId) return [];
    const seen = new Set<number>();
    return myAssignments
      .filter((a) => String(a.class_id) === classId && String(a.section_id) === sectionId)
      .filter((a) => (seen.has(a.subject_id) ? false : (seen.add(a.subject_id), true)))
      .map((a) => ({ id: a.subject_id, subject_name: a.subject_name }));
  }, [myAssignments, classId, sectionId]);

  const effectiveClasses = canBrowseTeachers ? classes : myClasses;
  const effectiveSubjects = canBrowseTeachers ? subjects : mySubjectsForSelection;

      const [selfTeacher, setSelfTeacher] = useState<{ is_teacher: boolean; staff_id: number | null; name: string | null } | null>(null);

  useEffect(() => {
    const init = async () => {
      setTeachersLoading(true);
      try {
        if (canBrowseTeachers) {
          const res = await api.get('/hr/staff', { params: { status: 'ACTIVE' } });
          const list = (res.data || []).map((s: any) => ({
            id: s.id,
            name: s.display_name || `${s.first_name} ${s.last_name || ''}`.trim(),
          }));
          setTeachers(list);
        } else {
          const res = await api.get('/online-classes/me-as-teacher');
          setSelfTeacher(res.data);
          if (res.data?.is_teacher) {
            setTeacherId(String(res.data.staff_id));
            setTeacherSearch(res.data.name || '');
          }
        }
      } catch (e: any) {
        console.error('Failed to load teacher info:', e.response?.data || e.message);
      } finally {
        setTeachersLoading(false);
      }
    };
    init();
  }, [canBrowseTeachers]);

    const handleSubmit = async (force = false) => {
    if (!title.trim() || !teacherId || !startDatetime) {
      setError('Title, Teacher ID and Start date/time are required.');
      return;
    }
    if (isRecurring && recurrenceDays.length === 0) {
      setError('Select at least one day of the week for the recurring class.');
      return;
    }
    if (isRecurring && !recurrenceEndDate) {
      setError('Pick an end date for the recurring class.');
      return;
    }
    setSaving(true);
    setError(null);
    setConflicts(null);
    try {
            await api.post('/online-classes', {
        title,
        platform,
        teacher_id: Number(teacherId),
        start_datetime: startDatetime.length === 16 ? `${startDatetime}:00` : startDatetime,
        duration_minutes: durationMinutes,
        class_id: classId ? Number(classId) : undefined,
        section_id: sectionId ? Number(sectionId) : undefined,
        subject_id: subjectId ? Number(subjectId) : undefined,
        is_recurring: isRecurring,
        recurrence_days: isRecurring ? recurrenceDays : undefined,
        recurrence_end_date: isRecurring ? recurrenceEndDate : undefined,
        force,
      });
      onScheduled();
    } catch (e: any) {
      const data = e.response?.data;
      if (data?.conflicts) {
        setConflicts(data.conflicts);
        setError(data.error);
      } else {
        setError(data?.error || 'Failed to schedule class');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Schedule Online Class"
      size="md"
      closeOnBackdrop={false}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary">Cancel</button>
          {conflicts && (
            <button type="button" onClick={() => handleSubmit(true)} disabled={saving} className="btn bg-warning-600 text-white hover:bg-warning-700">
              Schedule Anyway
            </button>
          )}
          <button
            type="button"
            onClick={() => handleSubmit(false)}
            disabled={saving}
            className="btn btn-primary"
          >
            {saving ? 'Scheduling...' : 'Schedule'}
          </button>
        </>
      }
    >
        <div className="space-y-4">
          {error && (
            <Alert tone="danger">
              {error}
              {conflicts && (
                <ul className="mt-1 list-disc pl-5">
                  {conflicts.map((c, i) => <li key={i}>{c}</li>)}
                </ul>
              )}
            </Alert>
          )}

          <div>
            <label htmlFor="oc-sch-title" className="label label-required">Title</label>
            <input id="oc-sch-title" value={title} onChange={(e) => setTitle(e.target.value)} className="input" placeholder="e.g. Algebra Basics" />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="oc-sch-platform" className="label label-required">Platform</label>
              <select id="oc-sch-platform" value={platform} onChange={(e) => setPlatform(e.target.value as any)} className="select">
                <option value="zoom">Zoom</option>
                <option value="google_meet">Google Meet</option>
              </select>
            </div>
            <div className="relative">
              <label htmlFor="oc-sch-teacher" className="label label-required">Teacher</label>
              {canBrowseTeachers ? (
                <>
                  <input
                    id="oc-sch-teacher"
                    value={teacherSearch}
                    onChange={(e) => {
                      setTeacherSearch(e.target.value);
                      setTeacherId('');
                      setShowTeacherDropdown(true);
                    }}
                    onFocus={() => setShowTeacherDropdown(true)}
                    onBlur={() => setTimeout(() => setShowTeacherDropdown(false), 150)}
                    className="input"
                    placeholder={teachersLoading ? 'Loading...' : 'Type a name...'}
                    disabled={teachersLoading}
                    autoComplete="off"
                  />
                  {showTeacherDropdown && teacherSearch.trim() && (
                    <div className="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-neutral-200 bg-white py-1 shadow-lg">
                      {teachers
                        .filter((t) => t.name.toLowerCase().includes(teacherSearch.trim().toLowerCase()))
                        .slice(0, 20)
                        .map((t) => (
                          <button
                            type="button"
                            key={t.id}
                            onClick={() => {
                              setTeacherId(String(t.id));
                              setTeacherSearch(t.name);
                              setShowTeacherDropdown(false);
                            }}
                            className="menu-item"
                          >
                            {t.name}
                          </button>
                        ))}
                      {teachers.filter((t) => t.name.toLowerCase().includes(teacherSearch.trim().toLowerCase())).length === 0 && (
                        <div className="px-3 py-2 text-sm text-neutral-500">No match found</div>
                      )}
                    </div>
                  )}
                </>
              ) : teachersLoading ? (
                <div className="flex min-h-[2.5rem] w-full items-center rounded-md border border-neutral-200 bg-neutral-50 px-3 text-sm text-neutral-500">Loading...</div>
              ) : selfTeacher?.is_teacher ? (
                <div className="flex min-h-[2.5rem] w-full items-center gap-1 rounded-md border border-neutral-200 bg-neutral-50 px-3 text-sm text-neutral-700">
                  {selfTeacher.name} <span className="text-xs text-neutral-500">(you)</span>
                </div>
              ) : (
                <div className="w-full rounded-md border border-danger-200 bg-danger-50 px-3 py-2 text-sm text-danger-700">
                  You don't have permission to assign a teacher. Contact your admin.
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="oc-sch-class" className="label">Class</label>
              <select
                id="oc-sch-class"
                value={classId}
                onChange={(e) => { setClassId(e.target.value); setSectionId(''); }}
                className="select"
                disabled={optionsLoading}
              >
                <option value="">{optionsLoading ? 'Loading...' : canBrowseTeachers ? 'Any class' : 'Select class'}</option>
                {effectiveClasses.map((c) => (
                  <option key={c.id} value={c.id}>{c.class_name}</option>
                ))}
              </select>
              {!canBrowseTeachers && !optionsLoading && effectiveClasses.length === 0 && (
                <p className="field-error">No subject/class assignments found — contact your admin.</p>
              )}
            </div>
            <div>
              <label htmlFor="oc-sch-section" className="label">Section</label>
              <select
                id="oc-sch-section"
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
                className="select"
                disabled={!classId}
              >
                <option value="">{classId ? (canBrowseTeachers ? 'Any section' : 'Select section') : 'Select class first'}</option>
                {(effectiveClasses.find((c) => String(c.id) === classId)?.sections || []).map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="oc-sch-subject" className="label">Subject</label>
              <select
                id="oc-sch-subject"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="select"
                disabled={optionsLoading || (!canBrowseTeachers && (!classId || !sectionId))}
              >
                <option value="">{canBrowseTeachers ? 'Any subject' : (!classId || !sectionId) ? 'Select class & section first' : 'Select subject'}</option>
                {effectiveSubjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.subject_name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="oc-sch-start" className="label label-required">Start Date & Time</label>
              <input
                id="oc-sch-start"
                type="datetime-local"
                value={startDatetime}
                onChange={(e) => setStartDatetime(e.target.value)}
                className="input"
              />
            </div>
            <div>
              <label htmlFor="oc-sch-duration" className="label">Duration (minutes)</label>
              <input id="oc-sch-duration" type="number" inputMode="numeric" value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))} className="input" min={5} />
            </div>
          </div>

          <div className="border-t border-neutral-200 pt-3">
            <label className="flex min-h-[2.25rem] items-center gap-2 text-sm font-medium text-neutral-700">
              <input
                type="checkbox"
                checked={isRecurring}
                onChange={(e) => setIsRecurring(e.target.checked)}
              />
              Repeat this class weekly
            </label>

            {isRecurring && (
              <div className="mt-3 space-y-3 pl-1">
                <div>
                  <span id="oc-sch-days-label" className="label label-required">Repeat on</span>
                  <div className="flex flex-wrap gap-2" role="group" aria-labelledby="oc-sch-days-label">
                    {['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'].map((day) => (
                      <button
                        type="button"
                        key={day}
                        onClick={() =>
                          setRecurrenceDays((prev) =>
                            prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
                          )
                        }
                        aria-pressed={recurrenceDays.includes(day)}
                        className={`btn btn-sm rounded-full ${
                          recurrenceDays.includes(day)
                            ? 'btn-primary'
                            : 'btn-secondary'
                        }`}
                      >
                        {day}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label htmlFor="oc-sch-until" className="label label-required">Repeat until</label>
                  <input
                    id="oc-sch-until"
                    type="date"
                    value={recurrenceEndDate}
                    onChange={(e) => setRecurrenceEndDate(e.target.value)}
                    className="input"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// Cancel Class Modal
// ---------------------------------------------------------------------------

interface CancelClassModalProps {
  classItem: OnlineClassItem;
  onClose: () => void;
  onCancelled: () => void;
}

const CancelClassModal: React.FC<CancelClassModalProps> = ({ classItem, onClose, onCancelled }) => {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

    const handleCancel = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await api.post(`/online-classes/${classItem.id}/cancel`, { reason: reason.trim() || undefined });
      if (res.data?.warning) {
        notify(res.data.warning, 'warning');
      }
      onCancelled();
    } catch (e: any) {
      setError(e.response?.data?.error || 'Failed to cancel class');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Cancel Online Class"
      closeOnBackdrop={false}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Keep Class
          </button>
          <button
            type="button"
            onClick={handleCancel}
            disabled={saving}
            className="btn btn-danger"
          >
            {saving ? 'Cancelling...' : 'Cancel Class'}
          </button>
        </>
      }
    >
        <div className="space-y-4">
          {error && (
            <Alert tone="danger">{error}</Alert>
          )}
          <p className="text-sm text-neutral-600">
            You're about to cancel <span className="font-medium text-neutral-900">"{classItem.title}"</span> scheduled for{' '}
            {formatClassDateTime(classItem.start_datetime, classItem.timezone)}. Students and the teacher will no longer be able to join.
          </p>
          <div>
            <label htmlFor="oc-cancel-reason" className="label">Reason (optional)</label>
            <textarea
              id="oc-cancel-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="textarea"
              rows={3}
              placeholder="e.g. Teacher unavailable, rescheduling later"
            />
          </div>
        </div>
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// Reschedule Class Modal
// ---------------------------------------------------------------------------

interface RescheduleClassModalProps {
  classItem: OnlineClassItem;
  onClose: () => void;
  onRescheduled: () => void;
}

const toDatetimeLocalValue = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const RescheduleClassModal: React.FC<RescheduleClassModalProps> = ({ classItem, onClose, onRescheduled }) => {
  const [startDatetime, setStartDatetime] = useState(toDatetimeLocalValue(classItem.start_datetime));
  const [durationMinutes, setDurationMinutes] = useState(classItem.duration_minutes);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<string[] | null>(null);

  const handleSubmit = async (force = false) => {
    setSaving(true);
    setError(null);
    setConflicts(null);
    try {
      await api.put(`/online-classes/${classItem.id}`, {
        start_datetime: startDatetime.length === 16 ? `${startDatetime}:00` : startDatetime,
        duration_minutes: durationMinutes,
        force,
      });
      onRescheduled();
    } catch (e: any) {
      const data = e.response?.data;
      if (data?.conflicts) {
        setConflicts(data.conflicts);
        setError(data.error);
      } else {
        setError(data?.error || 'Failed to reschedule class');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Reschedule Class"
      closeOnBackdrop={false}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          {conflicts && (
            <button
              type="button"
              onClick={() => handleSubmit(true)}
              disabled={saving}
              className="btn bg-warning-600 text-white hover:bg-warning-700"
            >
              Reschedule Anyway
            </button>
          )}
          <button
            type="button"
            onClick={() => handleSubmit(false)}
            disabled={saving}
            className="btn btn-primary"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </>
      }
    >
        <div className="space-y-4">
          {error && (
            <Alert tone="danger">
              {error}
              {conflicts && (
                <ul className="mt-1 list-disc pl-5">
                  {conflicts.map((c, i) => <li key={i}>{c}</li>)}
                </ul>
              )}
            </Alert>
          )}
          <p className="text-sm text-neutral-600">
            Rescheduling <span className="font-medium text-neutral-900">"{classItem.title}"</span>
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="oc-res-start" className="label label-required">New Date & Time</label>
              <input
                id="oc-res-start"
                type="datetime-local"
                value={startDatetime}
                onChange={(e) => setStartDatetime(e.target.value)}
                className="input"
              />
            </div>
            <div>
              <label htmlFor="oc-res-duration" className="label">Duration (minutes)</label>
              <input
                id="oc-res-duration"
                type="number"
                inputMode="numeric"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="input"
                min={5}
              />
            </div>
          </div>
        </div>
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// Zoom Settings Modal
// ---------------------------------------------------------------------------

interface ZoomSettingsModalProps {
  onClose: () => void;
}

interface ZoomCredentialRow {
  id: number;
  school_id: number;
  branch_id: number | null;
  scope: string;
  default_host_email: string;
}

const ZoomSettingsModal: React.FC<ZoomSettingsModalProps> = ({ onClose }) => {
  const { user } = useAuth();
  const currentBranchId = localStorage.getItem('currentBranchId');
  const currentBranchName = localStorage.getItem('currentBranch');
  const hasSpecificBranch = !!currentBranchId && currentBranchName !== 'All';
  // "Shared" only makes sense if this user's own access spans more than one branch —
  // an unset/empty allowed_branches list means unrestricted (e.g. SuperAdmin).
  const branchCount = user?.allowed_branches?.length ?? 0;
  const canSetShared = branchCount === 0 || branchCount > 1;

  const [existing, setExisting] = useState<ZoomCredentialRow[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [scopeType, setScopeType] = useState<'branch' | 'shared'>(hasSpecificBranch ? 'branch' : 'shared');
  const [accountId, setAccountId] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [defaultHostEmail, setDefaultHostEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setAccountId('');
    setClientId('');
    setClientSecret('');
    setDefaultHostEmail('');
  };

  const handleEditClick = async (row: ZoomCredentialRow) => {
    setError(null);
    setSuccess(null);
    try {
      const res = await api.get(`/online-classes/settings/zoom/${row.id}`);
      const cred = res.data;
      setEditingId(cred.id);
      setAccountId(cred.account_id || '');
      setClientId(cred.client_id || '');
      setClientSecret(''); // never prefilled — blank means "keep existing" on save
      setDefaultHostEmail(cred.default_host_email || '');
      setScopeType(cred.branch_id ? 'branch' : 'shared');
    } catch (e: any) {
      setError(e.response?.data?.error || 'Failed to load Zoom configuration for editing');
    }
  };

  const handleDeactivate = async (row: ZoomCredentialRow) => {
    if (!window.confirm(`Deactivate the Zoom configuration for ${row.default_host_email}? Classes relying on it will stop being schedulable until a new one is set up.`)) {
      return;
    }
    setDeletingId(row.id);
    setError(null);
    setSuccess(null);
    try {
      await api.delete(`/online-classes/settings/zoom/${row.id}`);
      setSuccess('Zoom configuration deactivated.');
      if (editingId === row.id) resetForm();
      loadExisting();
    } catch (e: any) {
      setError(e.response?.data?.error || 'Failed to deactivate Zoom configuration');
    } finally {
      setDeletingId(null);
    }
  };

    const loadExisting = async () => {
    setLoadingList(true);
    try {
      const res = await api.get('/online-classes/settings/zoom', {
        params: currentBranchId ? { branch_id: Number(currentBranchId) } : {},
      });
      setExisting(res.data || []);
    } catch (e: any) {
      console.error('Failed to load Zoom settings:', e.response?.data || e.message);
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    loadExisting();
  }, []);

  const handleSave = async () => {
    const isEditing = editingId !== null;
    // On create, the secret is mandatory. On edit, a blank secret means "keep the existing one".
    if (!accountId.trim() || !clientId.trim() || !defaultHostEmail.trim() || (!isEditing && !clientSecret.trim())) {
      setError('All fields are required.');
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      if (isEditing) {
        const payload: Record<string, any> = {
          account_id: accountId.trim(),
          client_id: clientId.trim(),
          default_host_email: defaultHostEmail.trim(),
        };
        if (clientSecret.trim()) {
          payload.client_secret = clientSecret.trim();
        }
        await api.put(`/online-classes/settings/zoom/${editingId}`, payload);
        setSuccess('Zoom configuration updated successfully.');
      } else {
        const payload: Record<string, any> = {
          account_id: accountId.trim(),
          client_id: clientId.trim(),
          client_secret: clientSecret.trim(),
          default_host_email: defaultHostEmail.trim(),
        };
        if (scopeType === 'branch' && currentBranchId) {
          payload.branch_id = Number(currentBranchId);
        }
        // scopeType === 'shared' -> branch_id omitted entirely -> backend treats as school-wide
        await api.post('/online-classes/settings/zoom', payload);
        setSuccess('Zoom credentials saved successfully.');
      }
      resetForm();
      loadExisting();
    } catch (e: any) {
      setError(e.response?.data?.error || 'Failed to save Zoom credentials');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Zoom Settings"
      size="md"
      closeOnBackdrop={false}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary">Close</button>
          {editingId !== null && (
            <button type="button" onClick={resetForm} className="btn btn-secondary">Cancel Edit</button>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="btn btn-primary"
          >
            {saving ? 'Saving...' : editingId !== null ? 'Save Changes' : 'Save Zoom Account'}
          </button>
        </>
      }
    >
        <div className="space-y-4">
          {error && (
            <Alert tone="danger">{error}</Alert>
          )}
          {success && (
            <Alert tone="success">{success}</Alert>
          )}

          <div>
            <h3 className="section-title mb-2 text-sm">Configured Accounts</h3>
            {loadingList ? (
              <LoadingState className="py-4" />
            ) : existing.length === 0 ? (
              <p className="text-sm text-neutral-500">No Zoom account configured yet.</p>
            ) : (
              <div className="divide-y divide-neutral-200 rounded-lg border border-neutral-200">
                {existing.map((r) => (
                  <div key={r.id} className="flex flex-col gap-2 px-3 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="break-all text-neutral-800">{r.default_host_email}</div>
                      <div className="text-xs text-neutral-500">{r.scope}</div>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        onClick={() => handleEditClick(r)}
                        className="btn btn-secondary btn-sm"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeactivate(r)}
                        disabled={deletingId === r.id}
                        className="btn btn-danger-outline btn-sm"
                      >
                        {deletingId === r.id ? 'Deactivating...' : 'Deactivate'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="divider" />

          <h3 className="section-title text-sm">
            {editingId !== null ? 'Edit Zoom Account' : 'Add Zoom Account'}
          </h3>

          <div>
            <label htmlFor="oc-zoom-scope" className="label">Scope</label>
            <select
              id="oc-zoom-scope"
              value={scopeType}
              onChange={(e) => setScopeType(e.target.value as 'branch' | 'shared')}
              disabled={editingId !== null}
              className="select"
            >
              <option value="branch" disabled={!hasSpecificBranch}>
                This branch only {!hasSpecificBranch ? '(select a branch first)' : `(${currentBranchName})`}
              </option>
              <option value="shared" disabled={!canSetShared}>
                Shared across whole school {!canSetShared ? '(requires access to more than one branch)' : ''}
              </option>
            </select>
            {editingId !== null && (
              <p className="field-hint">Scope can't be changed on an existing configuration — deactivate this one and create a new one instead if it's under the wrong branch/shared scope.</p>
            )}
            {editingId === null && !hasSpecificBranch && (
              <p className="field-hint">You're viewing "All Branches" — pick a specific branch from the top bar to configure branch-only Zoom credentials.</p>
            )}
            {editingId === null && !canSetShared && (
              <p className="field-hint">Your account only has access to one branch, so you can only configure branch-specific Zoom settings.</p>
            )}
          </div>

          <div>
            <label htmlFor="oc-zoom-account" className="label label-required">Zoom Account ID</label>
            <input id="oc-zoom-account" value={accountId} onChange={(e) => setAccountId(e.target.value)} className="input" autoComplete="off" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="oc-zoom-client-id" className="label label-required">Client ID</label>
              <input id="oc-zoom-client-id" value={clientId} onChange={(e) => setClientId(e.target.value)} className="input" autoComplete="off" />
            </div>
            <div>
              <label htmlFor="oc-zoom-client-secret" className={`label ${editingId !== null ? '' : 'label-required'}`}>
                Client Secret
              </label>
              <input
                id="oc-zoom-client-secret"
                type="password"
                autoComplete="new-password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                className="input"
                placeholder={editingId !== null ? '•••••• (leave blank to keep existing)' : ''}
              />
            </div>
          </div>
          <div>
            <label htmlFor="oc-zoom-host-email" className="label label-required">Default Host Email</label>
            <input id="oc-zoom-host-email" inputMode="email" autoComplete="off" value={defaultHostEmail} onChange={(e) => setDefaultHostEmail(e.target.value)} className="input" placeholder="e.g. admin@school.com" />
          </div>
        </div>
    </Modal>
  );
};

export default OnlineClass;