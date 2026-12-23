/**
 * Shared, presentation-only helpers for the staff attendance screens.
 *
 * Everything here works on the records the attendance summary API already
 * returns. Nothing is saved and no rule of the attendance engine is changed:
 * the day buckets (present / absent / off) are the same ones the screen has
 * always counted.
 */

export interface AttendanceDayRecord {
  id: number;
  employee_id: string;
  staff_name: string;
  branch_name?: string;
  designation?: string;
  department?: string;
  attendance_date: string;
  first_in: string | null;
  last_out: string | null;
  working_minutes: number;
  late_minutes: number;
  attendance_status: string;
  source?: string;
}

export type DayKind = 'present' | 'half' | 'absent' | 'leave' | 'weekoff' | 'holiday' | 'none';
export type Tone = 'success' | 'danger' | 'warning' | 'primary' | 'neutral';

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad = (n: number) => String(n).padStart(2, '0');
export const toKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Parse YYYY-MM-DD as a local date (avoids the UTC shift of `new Date(str)`). */
export const parseDay = (value: string) => {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

export const kindOf = (raw?: string | null): DayKind => {
  const status = (raw || '').toUpperCase();
  if (status === 'PRESENT') return 'present';
  if (status === 'HALF_DAY') return 'half';
  if (status === 'ABSENT') return 'absent';
  if (status.includes('LEAVE')) return 'leave';
  if (status === 'WEEKOFF' || status === 'WEEK_OFF') return 'weekoff';
  if (status === 'HOLIDAY') return 'holiday';
  return 'none';
};

/** One look per kind of day, used by the calendar, the day grid and the legends. */
export const KIND_STYLE: Record<DayKind, { label: string; short: string; tone: Tone; cell: string; dot: string }> = {
  present: { label: 'Present', short: 'P', tone: 'success', cell: 'bg-accent-100 text-accent-800 border-accent-200', dot: 'bg-accent-500' },
  half: { label: 'Half day', short: '½', tone: 'warning', cell: 'bg-warning-100 text-warning-800 border-warning-200', dot: 'bg-warning-500' },
  absent: { label: 'Absent', short: 'A', tone: 'danger', cell: 'bg-danger-100 text-danger-800 border-danger-200', dot: 'bg-danger-500' },
  leave: { label: 'Leave', short: 'L', tone: 'danger', cell: 'bg-danger-50 text-danger-700 border-danger-200 border-dashed', dot: 'bg-danger-300' },
  weekoff: { label: 'Week off', short: 'W', tone: 'neutral', cell: 'bg-neutral-100 text-neutral-500 border-neutral-200', dot: 'bg-neutral-300' },
  holiday: { label: 'Holiday', short: 'H', tone: 'primary', cell: 'bg-primary-50 text-primary-700 border-primary-200', dot: 'bg-primary-400' },
  none: { label: 'No record', short: '·', tone: 'neutral', cell: 'bg-white text-neutral-300 border-neutral-200', dot: 'bg-neutral-200' },
};

export const LEGEND_KINDS: DayKind[] = ['present', 'half', 'absent', 'leave', 'weekoff', 'holiday'];

/** "14:05" or an ISO date-time -> "2:05 PM". */
export const formatTime = (value: string | null | undefined, empty = '--:--') => {
  if (!value) return empty;
  const [h, m] = (value.includes('T') ? value.split('T')[1] : value).split(':');
  let hour = parseInt(h, 10);
  if (Number.isNaN(hour)) return value;
  const suffix = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12 || 12;
  return `${hour}:${m} ${suffix}`;
};

const minutesOfDay = (value: string | null | undefined) => {
  if (!value) return null;
  const [h, m] = (value.includes('T') ? value.split('T')[1] : value).split(':').map(Number);
  return Number.isNaN(h) || Number.isNaN(m) ? null : h * 60 + m;
};

export const formatClock = (minutes: number | null) => {
  if (minutes == null) return '--:--';
  const rounded = Math.round(minutes);
  return formatTime(`${pad(Math.floor(rounded / 60))}:${pad(rounded % 60)}`);
};

export const formatDuration = (minutes: number | null | undefined, empty: string | null = null) => {
  if (!minutes || minutes <= 0) return empty;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h > 0 ? `${h}h ${pad(m)}m` : `${m}m`;
};

export const formatHours = (minutes: number) => {
  if (!minutes || minutes <= 0) return '0h';
  const hours = minutes / 60;
  return `${hours >= 100 ? Math.round(hours) : hours.toFixed(1).replace(/\.0$/, '')}h`;
};

export const initialsOf = (name: string) =>
  (name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || '?';

export interface StaffAttendance {
  employee_id: string;
  staff_name: string;
  designation: string;
  department: string;
  branch_name: string;
  byDate: Record<string, AttendanceDayRecord>;
  /** PRESENT only. */
  fullDays: number;
  halfDays: number;
  /** Present + half day: the "present" count this screen has always used. */
  present: number;
  absentOnly: number;
  leave: number;
  /** Absent + leave: the "absent" count this screen has always used. */
  absent: number;
  weekoffs: number;
  holidays: number;
  lateDays: number;
  lateMinutes: number;
  workedMinutes: number;
  /** Average first punch of the days that have one, in minutes after midnight. */
  avgInMinutes: number | null;
  /** present / (present + absent) as 0-100, or null when there is no working day yet. */
  rate: number | null;
}

export const groupByStaff = (records: AttendanceDayRecord[]): StaffAttendance[] => {
  const map = new Map<string, StaffAttendance & { inSum: number; inCount: number }>();
  records.forEach((r) => {
    let staff = map.get(r.employee_id);
    if (!staff) {
      staff = {
        employee_id: r.employee_id,
        staff_name: r.staff_name || '-',
        designation: r.designation || '',
        department: r.department || '',
        branch_name: r.branch_name || '',
        byDate: {},
        fullDays: 0,
        halfDays: 0,
        present: 0,
        absentOnly: 0,
        leave: 0,
        absent: 0,
        weekoffs: 0,
        holidays: 0,
        lateDays: 0,
        lateMinutes: 0,
        workedMinutes: 0,
        avgInMinutes: null,
        rate: null,
        inSum: 0,
        inCount: 0,
      };
      map.set(r.employee_id, staff);
    }
    staff.byDate[(r.attendance_date || '').slice(0, 10)] = r;

    const kind = kindOf(r.attendance_status);
    if (kind === 'present') staff.fullDays++;
    else if (kind === 'half') staff.halfDays++;
    else if (kind === 'absent') staff.absentOnly++;
    else if (kind === 'leave') staff.leave++;
    else if (kind === 'weekoff') staff.weekoffs++;
    else if (kind === 'holiday') staff.holidays++;

    if (kind === 'present' || kind === 'half') {
      if (r.late_minutes > 0) {
        staff.lateDays++;
        staff.lateMinutes += r.late_minutes;
      }
      staff.workedMinutes += r.working_minutes || 0;
      const punchedIn = minutesOfDay(r.first_in);
      if (punchedIn != null) {
        staff.inSum += punchedIn;
        staff.inCount++;
      }
    }
  });

  return Array.from(map.values()).map(({ inSum, inCount, ...staff }) => {
    staff.present = staff.fullDays + staff.halfDays;
    staff.absent = staff.absentOnly + staff.leave;
    staff.avgInMinutes = inCount > 0 ? inSum / inCount : null;
    const working = staff.present + staff.absent;
    staff.rate = working > 0 ? (staff.present / working) * 100 : null;
    return staff;
  });
};

/** Every day of the range, oldest first. */
export const daysBetween = (dateFrom: string, dateTo: string): string[] => {
  const list: string[] = [];
  if (!dateFrom || !dateTo) return list;
  const end = parseDay(dateTo);
  for (const cursor = parseDay(dateFrom); cursor <= end; cursor.setDate(cursor.getDate() + 1)) list.push(toKey(cursor));
  return list;
};

export const rateTone = (rate: number | null): { text: string; bar: string } => {
  if (rate == null) return { text: 'text-neutral-400', bar: 'bg-neutral-300' };
  if (rate >= 90) return { text: 'text-accent-700', bar: 'bg-accent-500' };
  if (rate >= 75) return { text: 'text-warning-700', bar: 'bg-warning-500' };
  return { text: 'text-danger-700', bar: 'bg-danger-500' };
};

export const formatRate = (rate: number | null) => (rate == null ? '--' : `${Math.round(rate)}%`);
