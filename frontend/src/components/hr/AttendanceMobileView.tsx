import React, { useMemo, useState } from 'react';
import { ChevronDown, Clock, LogIn, LogOut } from 'lucide-react';
import { Badge } from '../../ui';

/**
 * Phone layout for staff attendance.
 *
 * Presentation only: it renders the records the parent screen has already
 * loaded (same API response, same filters) as a month summary plus a
 * day-by-day list, instead of the wide desktop grid. A staff member checking
 * their own attendance gets their days straight away; when several staff are
 * in the result each one is a collapsible card.
 */

export interface AttendanceDayRecord {
  id: number;
  employee_id: string;
  staff_name: string;
  designation?: string;
  department?: string;
  attendance_date: string;
  first_in: string | null;
  last_out: string | null;
  working_minutes: number;
  late_minutes: number;
  attendance_status: string;
}

interface Props {
  records: AttendanceDayRecord[];
  /** Inclusive range shown by the parent screen, as YYYY-MM-DD. */
  dateFrom: string;
  dateTo: string;
}

type Tone = 'success' | 'danger' | 'warning' | 'primary' | 'neutral';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad = (n: number) => String(n).padStart(2, '0');
const toKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Parse YYYY-MM-DD as a local date (avoids the UTC shift of `new Date(str)`). */
const parseDay = (value: string) => {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

const formatTime = (value: string | null) => {
  if (!value) return '--:--';
  const [h, m] = (value.includes('T') ? value.split('T')[1] : value).split(':');
  let hour = parseInt(h, 10);
  if (Number.isNaN(hour)) return value;
  const suffix = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12 || 12;
  return `${hour}:${m} ${suffix}`;
};

const formatDuration = (minutes: number) => {
  if (!minutes || minutes <= 0) return null;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h > 0 ? `${h}h ${pad(m)}m` : `${m}m`;
};

const statusInfo = (raw: string): { label: string; tone: Tone } => {
  const status = (raw || '').toUpperCase();
  if (status === 'PRESENT') return { label: 'Present', tone: 'success' };
  if (status === 'HALF_DAY') return { label: 'Half day', tone: 'warning' };
  if (status === 'ABSENT') return { label: 'Absent', tone: 'danger' };
  if (status.includes('LEAVE')) return { label: 'Leave', tone: 'danger' };
  if (status === 'WEEKOFF' || status === 'WEEK_OFF') return { label: 'Week off', tone: 'neutral' };
  if (status === 'HOLIDAY') return { label: 'Holiday', tone: 'primary' };
  return { label: raw ? raw.replace(/_/g, ' ').toLowerCase() : 'No record', tone: 'neutral' };
};

interface StaffGroup {
  employee_id: string;
  staff_name: string;
  designation: string;
  byDate: Record<string, AttendanceDayRecord>;
  present: number;
  absent: number;
  weekoffs: number;
  holidays: number;
  late: number;
}

const groupByStaff = (records: AttendanceDayRecord[]): StaffGroup[] => {
  const map = new Map<string, StaffGroup>();
  records.forEach((r) => {
    let staff = map.get(r.employee_id);
    if (!staff) {
      staff = {
        employee_id: r.employee_id,
        staff_name: r.staff_name || '-',
        designation: r.designation || r.department || '',
        byDate: {},
        present: 0,
        absent: 0,
        weekoffs: 0,
        holidays: 0,
        late: 0,
      };
      map.set(r.employee_id, staff);
    }
    staff.byDate[(r.attendance_date || '').slice(0, 10)] = r;

    // Same buckets as the desktop summary tally.
    const status = (r.attendance_status || '').toUpperCase();
    if (status === 'PRESENT' || status === 'HALF_DAY') staff.present++;
    else if (status === 'ABSENT' || status.includes('LEAVE')) staff.absent++;
    else if (status === 'WEEKOFF' || status === 'WEEK_OFF') staff.weekoffs++;
    else if (status === 'HOLIDAY') staff.holidays++;
    if (r.late_minutes > 0) staff.late++;
  });
  return Array.from(map.values());
};

const SummaryTiles: React.FC<{ staff: StaffGroup }> = ({ staff }) => {
  const tiles: { label: string; value: number; cls: string }[] = [
    { label: 'Present', value: staff.present, cls: 'text-accent-700' },
    { label: 'Absent', value: staff.absent, cls: 'text-danger-700' },
    { label: 'Late', value: staff.late, cls: 'text-warning-700' },
    { label: 'Off', value: staff.weekoffs + staff.holidays, cls: 'text-neutral-700' },
  ];
  return (
    <dl className="grid grid-cols-4 divide-x divide-neutral-200 border-y border-neutral-200 bg-neutral-50/60">
      {tiles.map((tile) => (
        <div key={tile.label} className="px-1 py-2.5 text-center">
          <dd className={`text-lg font-semibold leading-none tabular-nums ${tile.cls}`}>{tile.value}</dd>
          <dt className="mt-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">{tile.label}</dt>
        </div>
      ))}
    </dl>
  );
};

const DayList: React.FC<{ staff: StaffGroup; days: string[]; todayKey: string }> = ({ staff, days, todayKey }) => (
  <ul className="divide-y divide-neutral-100">
    {days.map((day) => {
      const record = staff.byDate[day];
      const date = parseDay(day);
      const isToday = day === todayKey;
      const info = record ? statusInfo(record.attendance_status) : { label: 'No record', tone: 'neutral' as Tone };
      const status = (record?.attendance_status || '').toUpperCase();
      const showTimes = !!record && (!!record.first_in || !!record.last_out) && !(status === 'ABSENT' || status.includes('LEAVE'));
      const worked = record ? formatDuration(record.working_minutes) : null;

      return (
        <li key={day} className={`flex items-center gap-3 px-3 py-2.5 ${isToday ? 'bg-primary-50/60' : ''}`}>
          <div
            className={`flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg border ${
              isToday ? 'border-primary-200 bg-white text-primary-800' : 'border-neutral-200 bg-white text-neutral-800'
            }`}
          >
            <span className="text-base font-semibold leading-none tabular-nums">{date.getDate()}</span>
            <span className="mt-0.5 text-[10px] font-medium uppercase leading-none text-neutral-500">{WEEKDAYS[date.getDay()]}</span>
          </div>

          <div className="min-w-0 flex-1">
            {showTimes ? (
              <>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm font-medium tabular-nums text-neutral-900">
                  <span className="inline-flex items-center gap-1">
                    <LogIn className="h-3.5 w-3.5 text-accent-600" aria-hidden="true" />
                    <span className="sr-only">In </span>
                    {formatTime(record!.first_in)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <LogOut className="h-3.5 w-3.5 text-neutral-400" aria-hidden="true" />
                    <span className="sr-only">Out </span>
                    {formatTime(record!.last_out)}
                  </span>
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-neutral-500">
                  {worked && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {worked}
                    </span>
                  )}
                  {record!.late_minutes > 0 && <span className="font-medium text-warning-700">Late {record!.late_minutes} min</span>}
                  {isToday && <span className="font-medium text-primary-700">Today</span>}
                </p>
              </>
            ) : (
              <p className="text-sm text-neutral-500">
                {!record ? 'No attendance recorded' : status === 'WEEKOFF' || status === 'WEEK_OFF' || status === 'HOLIDAY' ? 'Day off' : 'No punch times'}
                {isToday && <span className="ml-2 font-medium text-primary-700">Today</span>}
              </p>
            )}
          </div>

          <Badge tone={info.tone} className="shrink-0 capitalize">
            {info.label}
          </Badge>
        </li>
      );
    })}
  </ul>
);

const AttendanceMobileView: React.FC<Props> = ({ records, dateFrom, dateTo }) => {
  const staffList = useMemo(() => groupByStaff(records), [records]);
  const [openId, setOpenId] = useState<string | null>(null);

  const todayKey = toKey(new Date());

  // Newest day first; days that have not happened yet are left out.
  const days = useMemo(() => {
    const list: string[] = [];
    if (!dateFrom || !dateTo) return list;
    const start = parseDay(dateFrom);
    const today = parseDay(todayKey);
    let cursor = parseDay(dateTo);
    if (cursor > today) cursor = today;
    for (; cursor >= start; cursor.setDate(cursor.getDate() - 1)) list.push(toKey(cursor));
    return list;
  }, [dateFrom, dateTo, todayKey]);

  if (staffList.length === 0) return null;

  const single = staffList.length === 1;

  return (
    <div className="space-y-3">
      {!single && (
        <p className="px-1 text-xs text-neutral-500">
          {staffList.length} staff. Tap a name to see the day-by-day record.
        </p>
      )}

      {staffList.map((staff) => {
        const isOpen = single || openId === staff.employee_id;
        const panelId = `att-days-${staff.employee_id}`;
        const heading = (
          <div className="min-w-0 flex-1 text-left">
            <p className="truncate text-sm font-semibold text-neutral-900">{staff.staff_name}</p>
            <p className="truncate text-xs text-neutral-500">
              {staff.employee_id}
              {staff.designation && staff.designation !== '-' ? ` · ${staff.designation}` : ''}
            </p>
          </div>
        );

        return (
          <section key={staff.employee_id} className="card overflow-hidden">
            {single ? (
              <div className="flex items-center gap-3 px-3 py-3">{heading}</div>
            ) : (
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpenId(isOpen ? null : staff.employee_id)}
                className="flex min-h-[3.25rem] w-full items-center gap-3 px-3 py-2.5"
              >
                {heading}
                <span className="shrink-0 text-xs tabular-nums text-neutral-600">
                  <span className="font-semibold text-accent-700">{staff.present}P</span>
                  <span className="mx-1 text-neutral-300">/</span>
                  <span className="font-semibold text-danger-700">{staff.absent}A</span>
                </span>
                <ChevronDown className={`h-4 w-4 shrink-0 text-neutral-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
            )}

            {isOpen && (
              <div id={panelId}>
                <SummaryTiles staff={staff} />
                <DayList staff={staff} days={days} todayKey={todayKey} />
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
};

export default AttendanceMobileView;
