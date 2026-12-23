import React, { useMemo, useState } from 'react';
import { CalendarX, ChevronRight, Timer, TrendingUp, Users } from 'lucide-react';
import { Drawer, EmptyState } from '../../ui';
import AttendanceStaffDetail from './AttendanceStaffDetail';
import {
  KIND_STYLE,
  LEGEND_KINDS,
  StaffAttendance,
  WEEKDAYS,
  daysBetween,
  formatClock,
  formatHours,
  formatRate,
  formatTime,
  initialsOf,
  kindOf,
  parseDay,
  rateTone,
  toKey,
} from './attendanceModel';

/**
 * Whole-team attendance for HR: month figures, today's position, the daily
 * trend, and every staff member as a sortable list or a day-by-day grid.
 * Presentation only; it draws the records already loaded by the parent screen.
 */

type View = 'staff' | 'grid' | 'times';
type SortKey = 'name' | 'rate-low' | 'absent' | 'late';

interface Props {
  staffList: StaffAttendance[];
  dateFrom: string;
  dateTo: string;
  /** The classic in / out times table (wide; offered from tablet size up). */
  timesTable: React.ReactNode;
}

const SORTS: { id: SortKey; label: string }[] = [
  { id: 'name', label: 'Name (A to Z)' },
  { id: 'rate-low', label: 'Lowest attendance first' },
  { id: 'absent', label: 'Most absent first' },
  { id: 'late', label: 'Most late first' },
];

const Kpi: React.FC<{ icon: React.ReactNode; tint: string; label: string; value: React.ReactNode; hint?: React.ReactNode }> = ({
  icon,
  tint,
  label,
  value,
  hint,
}) => (
  <div className="flex items-center gap-3 rounded-xl border border-neutral-200 bg-white p-3 shadow-xs sm:p-4">
    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${tint}`}>{icon}</span>
    <div className="min-w-0">
      <p className="truncate text-xs font-medium text-neutral-500 sm:text-[13px]">{label}</p>
      <p className="text-xl font-semibold leading-tight tabular-nums text-neutral-900 sm:text-2xl">{value}</p>
      {hint && <p className="text-[11px] leading-snug text-neutral-500">{hint}</p>}
    </div>
  </div>
);

const RateBar: React.FC<{ rate: number | null; className?: string }> = ({ rate, className = '' }) => {
  const tone = rateTone(rate);
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <div className="h-1.5 min-w-[3rem] flex-1 overflow-hidden rounded-full bg-neutral-100" aria-hidden="true">
        <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${Math.min(100, rate || 0)}%` }} />
      </div>
      <span className={`w-10 shrink-0 text-right text-sm font-semibold tabular-nums ${tone.text}`}>{formatRate(rate)}</span>
    </div>
  );
};

const AttendanceTeamView: React.FC<Props> = ({ staffList, dateFrom, dateTo, timesTable }) => {
  const [view, setView] = useState<View>('staff');
  const [sort, setSort] = useState<SortKey>('name');
  const [department, setDepartment] = useState('ALL');
  const [openId, setOpenId] = useState<string | null>(null);

  const todayKey = toKey(new Date());
  const days = useMemo(() => daysBetween(dateFrom, dateTo), [dateFrom, dateTo]);
  const hasToday = days.includes(todayKey);

  const departments = useMemo(
    () => Array.from(new Set(staffList.map((s) => s.department).filter((d) => d && d !== '-'))).sort(),
    [staffList],
  );

  const visible = useMemo(() => {
    const list = department === 'ALL' ? [...staffList] : staffList.filter((s) => s.department === department);
    const byName = (a: StaffAttendance, b: StaffAttendance) => a.staff_name.localeCompare(b.staff_name);
    if (sort === 'name') list.sort(byName);
    else if (sort === 'rate-low') list.sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101) || byName(a, b));
    else if (sort === 'absent') list.sort((a, b) => b.absent - a.absent || byName(a, b));
    else list.sort((a, b) => b.lateDays - a.lateDays || byName(a, b));
    return list;
  }, [staffList, department, sort]);

  const totals = useMemo(() => {
    let present = 0, absent = 0, lateDays = 0, worked = 0, inSum = 0, inCount = 0;
    visible.forEach((s) => {
      present += s.present;
      absent += s.absent;
      lateDays += s.lateDays;
      worked += s.workedMinutes;
      if (s.avgInMinutes != null) {
        inSum += s.avgInMinutes;
        inCount++;
      }
    });
    const working = present + absent;
    return {
      present,
      absent,
      lateDays,
      worked,
      rate: working > 0 ? (present / working) * 100 : null,
      avgIn: inCount > 0 ? inSum / inCount : null,
    };
  }, [visible]);

  const todayCounts = useMemo(() => {
    const out = { present: 0, absent: 0, off: 0, none: 0, late: 0, stillIn: 0 };
    if (!hasToday) return out;
    visible.forEach((s) => {
      const record = s.byDate[todayKey];
      const kind = kindOf(record?.attendance_status);
      if (kind === 'present' || kind === 'half') {
        out.present++;
        if (record.late_minutes > 0) out.late++;
        if (record.first_in && !record.last_out) out.stillIn++;
      } else if (kind === 'absent' || kind === 'leave') out.absent++;
      else if (kind === 'weekoff' || kind === 'holiday') out.off++;
      else out.none++;
    });
    return out;
  }, [visible, hasToday, todayKey]);

  // Per day: how many were present and how many absent (drawn as the trend strip).
  const trend = useMemo(
    () =>
      days.map((day) => {
        let present = 0, absent = 0, off = 0;
        visible.forEach((s) => {
          const kind = kindOf(s.byDate[day]?.attendance_status);
          if (kind === 'present' || kind === 'half') present++;
          else if (kind === 'absent' || kind === 'leave') absent++;
          else if (kind === 'weekoff' || kind === 'holiday') off++;
        });
        return { day, present, absent, off };
      }),
    [days, visible],
  );
  const trendMax = Math.max(1, ...trend.map((t) => t.present + t.absent));

  const opened = openId ? staffList.find((s) => s.employee_id === openId) : undefined;
  const working = totals.present + totals.absent;

  return (
    <div className="space-y-4">
      {/* Month figures */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          icon={<Users className="h-5 w-5" aria-hidden="true" />}
          tint="bg-primary-50 text-primary-700"
          label="Staff"
          value={visible.length}
          hint={department === 'ALL' ? 'this month' : department}
        />
        <Kpi
          icon={<TrendingUp className="h-5 w-5" aria-hidden="true" />}
          tint="bg-accent-50 text-accent-700"
          label="Attendance"
          value={<span className={rateTone(totals.rate).text}>{formatRate(totals.rate)}</span>}
          hint={working > 0 ? `${totals.present} of ${working} staff-days` : 'No working day yet'}
        />
        <Kpi
          icon={<CalendarX className="h-5 w-5" aria-hidden="true" />}
          tint="bg-danger-50 text-danger-700"
          label="Absent days"
          value={totals.absent}
          hint="absent and leave"
        />
        <Kpi
          icon={<Timer className="h-5 w-5" aria-hidden="true" />}
          tint="bg-warning-50 text-warning-700"
          label="Late arrivals"
          value={totals.lateDays}
          hint={totals.avgIn != null ? `avg. in ${formatClock(totals.avgIn)}` : undefined}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Today */}
        {hasToday && (
          <section className="card p-4" aria-label="Today">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-neutral-900">Today</h3>
              <p className="text-xs text-neutral-500">
                {parseDay(todayKey).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}
              </p>
            </div>
            <div
              className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-neutral-100"
              role="img"
              aria-label={`${todayCounts.present} present, ${todayCounts.absent} absent, ${todayCounts.off} off, ${todayCounts.none} not marked`}
            >
              {visible.length > 0 && (
                <>
                  <div className="bg-accent-500" style={{ width: `${(todayCounts.present / visible.length) * 100}%` }} />
                  <div className="bg-danger-500" style={{ width: `${(todayCounts.absent / visible.length) * 100}%` }} />
                  <div className="bg-neutral-300" style={{ width: `${(todayCounts.off / visible.length) * 100}%` }} />
                </>
              )}
            </div>
            <dl className="mt-3 grid grid-cols-4 gap-2 text-center">
              {[
                { label: 'Present', value: todayCounts.present, cls: 'text-accent-700' },
                { label: 'Absent', value: todayCounts.absent, cls: 'text-danger-700' },
                { label: 'Off', value: todayCounts.off, cls: 'text-neutral-600' },
                { label: 'Not marked', value: todayCounts.none, cls: 'text-neutral-600' },
              ].map((item) => (
                <div key={item.label}>
                  <dd className={`text-xl font-semibold leading-none tabular-nums ${item.cls}`}>{item.value}</dd>
                  <dt className="mt-1 text-[11px] font-medium text-neutral-500">{item.label}</dt>
                </div>
              ))}
            </dl>
            <p className="mt-3 border-t border-neutral-100 pt-2.5 text-xs text-neutral-600">
              <span className="font-semibold text-warning-700">{todayCounts.late}</span> came late
              <span className="mx-2 text-neutral-300">|</span>
              <span className="font-semibold text-neutral-900">{todayCounts.stillIn}</span> not punched out yet
            </p>
          </section>
        )}

        {/* Daily trend */}
        <section className={`card p-4 ${hasToday ? 'lg:col-span-2' : 'lg:col-span-3'}`} aria-label="Daily attendance">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h3 className="text-sm font-semibold text-neutral-900">Day by day</h3>
            <ul className="flex gap-3 text-[11px] text-neutral-600">
              <li className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-accent-500" aria-hidden="true" />Present</li>
              <li className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-danger-400" aria-hidden="true" />Absent</li>
            </ul>
          </div>
          <div className="mt-3">
            <ol className="flex h-28 items-end gap-px sm:gap-[3px]">
              {trend.map(({ day, present, absent, off }) => {
                const date = parseDay(day);
                const future = day > todayKey;
                const total = present + absent;
                const label = `${date.getDate()} ${date.toLocaleDateString('en-US', { month: 'short' })}: ${
                  total > 0 ? `${present} present, ${absent} absent` : off > 0 ? 'day off' : future ? 'not yet' : 'no record'
                }`;
                return (
                  <li key={day} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end" title={label}>
                    <span className="sr-only">{label}</span>
                    <div className="flex w-full flex-1 flex-col justify-end overflow-hidden rounded-sm" aria-hidden="true">
                      {total > 0 ? (
                        <>
                          <div className="w-full bg-danger-400" style={{ height: `${(absent / trendMax) * 100}%` }} />
                          <div className="w-full bg-accent-500" style={{ height: `${(present / trendMax) * 100}%` }} />
                        </>
                      ) : (
                        <div className={`h-1 w-full rounded-sm ${off > 0 ? 'bg-neutral-300' : 'bg-neutral-100'}`} />
                      )}
                    </div>
                    <span
                      className={`mt-1 text-[10px] leading-none tabular-nums ${day === todayKey ? 'font-bold text-primary-700' : 'text-neutral-500'} ${
                        date.getDate() === 1 || date.getDate() % 5 === 0 || day === todayKey ? '' : 'max-sm:invisible'
                      }`}
                      aria-hidden="true"
                    >
                      {date.getDate()}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>
      </div>

      {/* View switch and list tools */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="segmented" role="group" aria-label="Attendance view">
          <button type="button" className="segmented-item" aria-pressed={view === 'staff'} onClick={() => setView('staff')}>Staff</button>
          <button type="button" className="segmented-item" aria-pressed={view === 'grid'} onClick={() => setView('grid')}>Day grid</button>
          <button type="button" className="segmented-item hidden md:inline-block" aria-pressed={view === 'times'} onClick={() => setView('times')}>
            In / out times
          </button>
        </div>
        <div className="ml-auto flex w-full gap-2 sm:w-auto">
          {departments.length > 1 && (
            <select
              aria-label="Department"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="select min-w-0 flex-1 sm:w-44 sm:flex-none"
            >
              <option value="ALL">All departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          )}
          {view === 'staff' && (
            <select
              aria-label="Sort staff"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
              className="select min-w-0 flex-1 sm:w-52 sm:flex-none"
            >
              {SORTS.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="card"><EmptyState title="No staff in this department for the selected period." /></div>
      ) : view === 'staff' ? (
        <>
          {/* Phones: one card per person */}
          <ul className="space-y-2 md:hidden">
            {visible.map((s) => (
              <li key={s.employee_id}>
                <button
                  type="button"
                  onClick={() => setOpenId(s.employee_id)}
                  className="card flex w-full items-center gap-3 p-3 text-left active:bg-neutral-50"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-50 text-sm font-semibold text-primary-700">
                    {initialsOf(s.staff_name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-neutral-900">{s.staff_name}</span>
                    <span className="block truncate text-xs text-neutral-500">
                      {[s.employee_id, s.designation].filter((v) => v && v !== '-').join(' · ')}
                    </span>
                    <RateBar rate={s.rate} className="mt-1.5" />
                    <span className="mt-1 flex gap-3 text-xs tabular-nums text-neutral-600">
                      <span><span className="font-semibold text-accent-700">{s.present}</span> present</span>
                      <span><span className="font-semibold text-danger-700">{s.absent}</span> absent</span>
                      <span><span className="font-semibold text-warning-700">{s.lateDays}</span> late</span>
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>

          {/* Tablet and desktop: table */}
          <div className="table-wrap hidden md:block">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs font-semibold uppercase tracking-wide text-neutral-500">
                <tr>
                  <th scope="col" className="px-4 py-2.5">Staff</th>
                  <th scope="col" className="w-52 px-3 py-2.5">Attendance</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Present</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Half</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Absent</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Late</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Avg in</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Hours</th>
                  {hasToday && <th scope="col" className="px-3 py-2.5">Today</th>}
                  <th scope="col" className="w-8 px-2 py-2.5"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {visible.map((s) => {
                  const today = s.byDate[todayKey];
                  const todayKind = kindOf(today?.attendance_status);
                  return (
                    <tr
                      key={s.employee_id}
                      onClick={() => setOpenId(s.employee_id)}
                      className="cursor-pointer hover:bg-neutral-50"
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-3">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-50 text-xs font-semibold text-primary-700">
                            {initialsOf(s.staff_name)}
                          </span>
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); setOpenId(s.employee_id); }}
                              className="block max-w-[16rem] truncate text-left font-semibold text-neutral-900 hover:underline"
                            >
                              {s.staff_name}
                            </button>
                            <p className="max-w-[16rem] truncate text-xs text-neutral-500">
                              {[s.employee_id, s.designation].filter((v) => v && v !== '-').join(' · ')}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5"><RateBar rate={s.rate} /></td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.present}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-neutral-600">{s.halfDays || '-'}</td>
                      <td className={`px-3 py-2.5 text-right tabular-nums ${s.absent > 0 ? 'font-semibold text-danger-700' : 'text-neutral-400'}`}>{s.absent || '-'}</td>
                      <td className={`px-3 py-2.5 text-right tabular-nums ${s.lateDays > 0 ? 'font-semibold text-warning-700' : 'text-neutral-400'}`}>{s.lateDays || '-'}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-neutral-700">{formatClock(s.avgInMinutes)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-neutral-700">{formatHours(s.workedMinutes)}</td>
                      {hasToday && (
                        <td className="px-3 py-2.5">
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-neutral-700">
                            <span className={`h-2 w-2 rounded-full ${KIND_STYLE[todayKind].dot}`} aria-hidden="true" />
                            {today?.first_in && (todayKind === 'present' || todayKind === 'half')
                              ? formatTime(today.first_in)
                              : todayKind === 'none' ? 'Not marked' : KIND_STYLE[todayKind].label}
                          </span>
                        </td>
                      )}
                      <td className="px-2 py-2.5 text-neutral-400"><ChevronRight className="h-4 w-4" aria-hidden="true" /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : view === 'grid' ? (
        <section className="card overflow-hidden" aria-label="Day grid">
          <div className="max-h-[calc(100dvh-14rem)] min-h-[12rem] overflow-auto">
            <table className="border-separate border-spacing-0 text-xs">
              <thead>
                <tr>
                  <th scope="col" className="sticky left-0 top-0 z-20 min-w-[6.5rem] border-b border-r border-neutral-200 bg-neutral-50 px-2 py-2 text-left font-semibold text-neutral-600 sm:min-w-[13rem] sm:px-3">
                    Staff
                  </th>
                  {days.map((day) => {
                    const date = parseDay(day);
                    return (
                      <th
                        key={day}
                        scope="col"
                        className={`sticky top-0 z-10 border-b border-neutral-200 px-0.5 py-1.5 text-center font-medium ${
                          day === todayKey ? 'bg-primary-50 text-primary-800' : 'bg-neutral-50 text-neutral-600'
                        }`}
                      >
                        <span className="block text-[10px] uppercase leading-none text-neutral-400">{WEEKDAYS[date.getDay()][0]}</span>
                        <span className="mt-0.5 block leading-none tabular-nums">{date.getDate()}</span>
                      </th>
                    );
                  })}
                  <th scope="col" className="sticky top-0 z-10 border-b sm:right-0 sm:z-20 border-l border-neutral-200 bg-neutral-50 px-3 py-2 text-right font-semibold text-neutral-600">%</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((s) => (
                  <tr key={s.employee_id} className="group">
                    <th scope="row" className="sticky left-0 z-10 border-b border-r border-neutral-100 bg-white px-2 py-1.5 text-left font-normal group-hover:bg-neutral-50 sm:px-3">
                      <button type="button" onClick={() => setOpenId(s.employee_id)} className="block max-w-[6rem] truncate text-left text-[13px] font-semibold text-neutral-900 hover:underline sm:max-w-[12rem] sm:text-sm">
                        {s.staff_name}
                      </button>
                      <span className="block max-w-[6rem] truncate text-[11px] text-neutral-500 sm:max-w-[12rem]">{s.employee_id}</span>
                    </th>
                    {days.map((day) => {
                      const record = s.byDate[day];
                      const kind = kindOf(record?.attendance_status);
                      const style = KIND_STYLE[kind];
                      const worked = kind === 'present' || kind === 'half';
                      const date = parseDay(day);
                      const title = `${s.staff_name}, ${date.getDate()} ${date.toLocaleDateString('en-US', { month: 'short' })}: ${style.label}${
                        worked && record ? ` (${formatTime(record.first_in)} to ${formatTime(record.last_out)}${record.late_minutes > 0 ? `, late ${record.late_minutes} min` : ''})` : ''
                      }`;
                      return (
                        <td key={day} className="border-b border-neutral-100 p-0.5 text-center group-hover:bg-neutral-50">
                          <span
                            title={title}
                            className={`relative mx-auto flex h-6 w-6 items-center sm:h-7 sm:w-7 justify-center rounded border text-[11px] font-semibold ${style.cell}`}
                          >
                            <span aria-hidden="true">{style.short}</span>
                            <span className="sr-only">{title}</span>
                            {worked && record && record.late_minutes > 0 && (
                              <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-warning-500 ring-1 ring-white" aria-hidden="true" />
                            )}
                          </span>
                        </td>
                      );
                    })}
                    <td className={`border-b border-l sm:sticky sm:right-0 sm:z-10 border-neutral-100 bg-white px-3 py-1.5 text-right text-sm font-semibold tabular-nums group-hover:bg-neutral-50 ${rateTone(s.rate).text}`}>
                      {formatRate(s.rate)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="flex flex-wrap gap-x-3 gap-y-1.5 border-t border-neutral-100 px-3 py-2.5 text-[11px] text-neutral-600">
            {LEGEND_KINDS.map((kind) => (
              <li key={kind} className="inline-flex items-center gap-1.5">
                <span className={`flex h-4 w-4 items-center justify-center rounded border text-[9px] font-semibold ${KIND_STYLE[kind].cell}`} aria-hidden="true">
                  {KIND_STYLE[kind].short}
                </span>
                {KIND_STYLE[kind].label}
              </li>
            ))}
            <li className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-warning-500" aria-hidden="true" />
              Late
            </li>
          </ul>
        </section>
      ) : (
        timesTable
      )}

      <Drawer
        open={!!opened}
        onClose={() => setOpenId(null)}
        widthClassName="w-full sm:w-[34rem]"
        title={
          opened ? (
            <span className="flex max-w-[calc(92vw-5.5rem)] min-w-0 items-center gap-3 sm:max-w-[27rem]">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-50 text-sm font-semibold text-primary-700">
                {initialsOf(opened.staff_name)}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-neutral-900">{opened.staff_name}</span>
                <span className="block truncate text-xs font-normal text-neutral-500">
                  {[opened.employee_id, opened.designation, opened.branch_name].filter((v) => v && v !== '-').join(' · ')}
                </span>
              </span>
            </span>
          ) : undefined
        }
      >
        {opened && <AttendanceStaffDetail staff={opened} dateFrom={dateFrom} dateTo={dateTo} hideHeader compact />}
      </Drawer>
    </div>
  );
};

export default AttendanceTeamView;
