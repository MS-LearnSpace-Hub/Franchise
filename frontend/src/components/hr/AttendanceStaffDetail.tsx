import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, CalendarX, Clock, LogIn, LogOut, Timer, TrendingUp } from 'lucide-react';
import { Badge } from '../../ui';
import {
  KIND_STYLE,
  LEGEND_KINDS,
  StaffAttendance,
  WEEKDAYS,
  daysBetween,
  formatClock,
  formatDuration,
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
 * One person's attendance for the selected month: the view a staff member gets
 * for their own attendance, and the view HR gets after picking someone.
 * Presentation only; it draws the records already loaded by the parent screen.
 */

interface Props {
  staff: StaffAttendance;
  /** Inclusive range shown by the parent screen, as YYYY-MM-DD. */
  dateFrom: string;
  dateTo: string;
  /** Hide the name header when the surrounding panel already shows it. */
  hideHeader?: boolean;
  /** Stack everything in one column (used inside the HR side panel). */
  compact?: boolean;
}

const Tile: React.FC<{ icon: React.ReactNode; tint: string; label: string; value: React.ReactNode; hint?: React.ReactNode }> = ({
  icon,
  tint,
  label,
  value,
  hint,
}) => (
  <div className="flex items-center gap-3 rounded-xl border border-neutral-200 bg-white p-3 shadow-xs">
    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${tint}`}>{icon}</span>
    <div className="min-w-0">
      <p className="truncate text-xs font-medium text-neutral-500">{label}</p>
      <p className="text-lg font-semibold leading-tight tabular-nums text-neutral-900">{value}</p>
      {hint && <p className="text-[11px] leading-snug text-neutral-500">{hint}</p>}
    </div>
  </div>
);

const AttendanceStaffDetail: React.FC<Props> = ({ staff, dateFrom, dateTo, hideHeader = false, compact = false }) => {
  const todayKey = toKey(new Date());
  const days = useMemo(() => daysBetween(dateFrom, dateTo), [dateFrom, dateTo]);
  const pastDays = useMemo(() => days.filter((d) => d <= todayKey).reverse(), [days, todayKey]);

  const defaultDay = days.includes(todayKey) ? todayKey : pastDays[0] || days[0] || '';
  const [selected, setSelected] = useState(defaultDay);
  useEffect(() => setSelected(defaultDay), [defaultDay, staff.employee_id]);

  const leadingBlanks = days.length ? parseDay(days[0]).getDay() : 0;
  const tone = rateTone(staff.rate);
  const working = staff.present + staff.absent;
  const today = days.includes(todayKey) ? staff.byDate[todayKey] : undefined;
  const todayKind = kindOf(today?.attendance_status);

  const selectedRecord = selected ? staff.byDate[selected] : undefined;
  const selectedKind = kindOf(selectedRecord?.attendance_status);
  const selectedDate = selected ? parseDay(selected) : null;

  return (
    <div className="space-y-4">
      {!hideHeader && (
        <div className="card flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary-50 text-base font-semibold text-primary-700">
            {initialsOf(staff.staff_name)}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold text-neutral-900">{staff.staff_name}</h2>
            <p className="truncate text-sm text-neutral-500">
              {[staff.employee_id, staff.designation, staff.branch_name].filter((v) => v && v !== '-').join(' · ')}
            </p>
          </div>
          {days.includes(todayKey) && (
            <div className="flex w-full items-center gap-3 rounded-lg bg-neutral-50 px-3 py-2 sm:w-auto">
              <div className="min-w-0 flex-1 sm:flex-none">
                <p className="text-[11px] font-medium uppercase tracking-wide text-neutral-500">Today</p>
                <p className="text-sm font-medium tabular-nums text-neutral-900">
                  {today && today.first_in ? (
                    <>
                      In {formatTime(today.first_in)}
                      <span className="mx-1.5 text-neutral-300">|</span>
                      {today.last_out ? `Out ${formatTime(today.last_out)}` : 'Not out yet'}
                    </>
                  ) : today ? (
                    KIND_STYLE[todayKind].label
                  ) : (
                    'Not marked yet'
                  )}
                </p>
              </div>
              <Badge tone={KIND_STYLE[todayKind].tone} className="shrink-0">
                {KIND_STYLE[todayKind].label}
              </Badge>
            </div>
          )}
        </div>
      )}

      <div className={`grid grid-cols-2 gap-3 ${compact ? '' : 'lg:grid-cols-4'}`}>
        <div className={`col-span-2 flex items-center gap-4 rounded-xl border border-neutral-200 bg-white p-3 shadow-xs ${compact ? '' : 'lg:col-span-2'}`}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700">
            <TrendingUp className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-xs font-medium text-neutral-500">Attendance</p>
              <p className={`text-lg font-semibold leading-tight tabular-nums ${tone.text}`}>{formatRate(staff.rate)}</p>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-neutral-100" aria-hidden="true">
              <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${Math.min(100, staff.rate || 0)}%` }} />
            </div>
            <p className="mt-1 text-[11px] text-neutral-500">
              {working > 0 ? `${staff.present} of ${working} working days` : 'No working day recorded yet'}
            </p>
          </div>
        </div>
        <Tile
          icon={<CalendarCheck className="h-4 w-4" aria-hidden="true" />}
          tint="bg-accent-50 text-accent-700"
          label="Present"
          value={staff.present}
          hint={staff.halfDays > 0 ? `${staff.halfDays} half day${staff.halfDays > 1 ? 's' : ''} included` : 'days'}
        />
        <Tile
          icon={<CalendarX className="h-4 w-4" aria-hidden="true" />}
          tint="bg-danger-50 text-danger-700"
          label="Absent"
          value={staff.absent}
          hint={staff.leave > 0 ? `${staff.leave} leave included` : 'days'}
        />
        <Tile
          icon={<Timer className="h-4 w-4" aria-hidden="true" />}
          tint="bg-warning-50 text-warning-700"
          label="Late arrivals"
          value={staff.lateDays}
          hint={staff.lateMinutes > 0 ? `${formatDuration(staff.lateMinutes)} in total` : 'days'}
        />
        <Tile
          icon={<LogIn className="h-4 w-4" aria-hidden="true" />}
          tint="bg-neutral-100 text-neutral-700"
          label="Average in"
          value={formatClock(staff.avgInMinutes)}
        />
        <Tile
          icon={<Clock className="h-4 w-4" aria-hidden="true" />}
          tint="bg-neutral-100 text-neutral-700"
          label="Hours worked"
          value={formatHours(staff.workedMinutes)}
          hint={staff.present > 0 ? `${formatDuration(staff.workedMinutes / staff.present, '0m')} a day` : undefined}
        />
        <Tile
          icon={<CalendarCheck className="h-4 w-4" aria-hidden="true" />}
          tint="bg-primary-50 text-primary-700"
          label="Days off"
          value={staff.weekoffs + staff.holidays}
          hint={`${staff.weekoffs} week off, ${staff.holidays} holiday`}
        />
      </div>

      <div className={`grid gap-4 ${compact ? '' : 'lg:grid-cols-5'}`}>
        {/* Month calendar */}
        <section className={`card p-3 sm:p-4 ${compact ? '' : 'lg:col-span-3'}`} aria-label="Month calendar">
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {WEEKDAYS.map((name) => (
              <div key={name} className="pb-1 text-center text-[11px] font-medium uppercase tracking-wide text-neutral-500">
                {name}
              </div>
            ))}
            {Array.from({ length: leadingBlanks }).map((_, i) => (
              <div key={`blank-${i}`} aria-hidden="true" />
            ))}
            {days.map((day) => {
              const record = staff.byDate[day];
              const kind = kindOf(record?.attendance_status);
              const style = KIND_STYLE[kind];
              const future = day > todayKey;
              const isSelected = day === selected;
              const date = parseDay(day);
              const worked = kind === 'present' || kind === 'half';
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => setSelected(day)}
                  aria-pressed={isSelected}
                  aria-label={`${date.getDate()} ${date.toLocaleDateString('en-US', { month: 'long' })}: ${style.label}`}
                  className={`relative flex aspect-square min-h-[2.75rem] flex-col items-center justify-center rounded-lg border text-center transition-shadow sm:aspect-auto sm:min-h-[3.75rem] ${
                    future && !record ? 'border-dashed border-neutral-200 bg-white text-neutral-300' : style.cell
                  } ${isSelected ? 'ring-2 ring-primary-500 ring-offset-1' : 'hover:shadow-sm'}`}
                >
                  <span className={`text-sm font-semibold leading-none tabular-nums ${day === todayKey ? 'underline underline-offset-2' : ''}`}>
                    {date.getDate()}
                  </span>
                  <span className="mt-1 hidden text-[10px] font-medium leading-none tabular-nums sm:block">
                    {worked && record?.first_in ? formatTime(record.first_in).replace(' ', '') : record ? style.label : ''}
                  </span>
                  <span className="mt-0.5 text-[10px] font-semibold leading-none sm:hidden">{record ? style.short : ''}</span>
                  {record && record.late_minutes > 0 && worked && (
                    <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-warning-500" title="Late" />
                  )}
                </button>
              );
            })}
          </div>

          <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5 border-t border-neutral-100 pt-3 text-[11px] text-neutral-600">
            {LEGEND_KINDS.map((kind) => (
              <li key={kind} className="inline-flex items-center gap-1.5">
                <span className={`h-2.5 w-2.5 rounded-sm border ${KIND_STYLE[kind].cell}`} aria-hidden="true" />
                {KIND_STYLE[kind].label}
              </li>
            ))}
            <li className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-warning-500" aria-hidden="true" />
              Late
            </li>
          </ul>
        </section>

        <div className={`space-y-4 ${compact ? '' : 'lg:col-span-2'}`}>
          {/* Selected day */}
          {selectedDate && (
            <section className="card p-4" aria-live="polite">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
                    {selected === todayKey ? 'Today' : selectedDate.toLocaleDateString('en-US', { weekday: 'long' })}
                  </p>
                  <p className="text-base font-semibold text-neutral-900">
                    {selectedDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
                  </p>
                </div>
                <Badge tone={KIND_STYLE[selectedKind].tone}>{KIND_STYLE[selectedKind].label}</Badge>
              </div>
              {selectedRecord && (selectedKind === 'present' || selectedKind === 'half') ? (
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  <div>
                    <dt className="flex items-center gap-1.5 text-xs text-neutral-500">
                      <LogIn className="h-3.5 w-3.5 text-accent-600" aria-hidden="true" /> In
                    </dt>
                    <dd className="font-semibold tabular-nums text-neutral-900">{formatTime(selectedRecord.first_in)}</dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1.5 text-xs text-neutral-500">
                      <LogOut className="h-3.5 w-3.5 text-neutral-400" aria-hidden="true" /> Out
                    </dt>
                    <dd className="font-semibold tabular-nums text-neutral-900">{selectedRecord.last_out ? formatTime(selectedRecord.last_out) : 'Not out yet'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-neutral-500">Worked</dt>
                    <dd className="font-semibold tabular-nums text-neutral-900">{formatDuration(selectedRecord.working_minutes, '--')}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-neutral-500">Late by</dt>
                    <dd className={`font-semibold tabular-nums ${selectedRecord.late_minutes > 0 ? 'text-warning-700' : 'text-neutral-900'}`}>
                      {selectedRecord.late_minutes > 0 ? `${selectedRecord.late_minutes} min` : 'On time'}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-3 text-sm text-neutral-500">
                  {!selectedRecord
                    ? selected > todayKey
                      ? 'This day has not come yet.'
                      : 'No attendance was recorded for this day.'
                    : selectedKind === 'weekoff' || selectedKind === 'holiday'
                      ? 'Day off.'
                      : 'No punch times for this day.'}
                </p>
              )}
            </section>
          )}

          {/* Day by day, newest first */}
          <section className="card overflow-hidden" aria-label="Day by day">
            <h3 className="border-b border-neutral-100 px-4 py-2.5 text-sm font-semibold text-neutral-900">Day by day</h3>
            {pastDays.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-neutral-500">No days to show yet.</p>
            ) : (
              <ul className={`divide-y divide-neutral-100 overflow-y-auto ${compact ? '' : 'lg:max-h-[22rem]'}`}>
                {pastDays.map((day) => {
                  const record = staff.byDate[day];
                  const kind = kindOf(record?.attendance_status);
                  const date = parseDay(day);
                  const worked = kind === 'present' || kind === 'half';
                  const duration = record ? formatDuration(record.working_minutes) : null;
                  return (
                    <li key={day}>
                      <button
                        type="button"
                        onClick={() => setSelected(day)}
                        className={`flex w-full items-center gap-3 px-3 py-2.5 text-left ${day === selected ? 'bg-primary-50/60' : 'hover:bg-neutral-50'}`}
                      >
                        <span className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-lg border border-neutral-200 bg-white">
                          <span className="text-sm font-semibold leading-none tabular-nums text-neutral-900">{date.getDate()}</span>
                          <span className="mt-0.5 text-[10px] font-medium uppercase leading-none text-neutral-500">{WEEKDAYS[date.getDay()]}</span>
                        </span>
                        <span className="min-w-0 flex-1">
                          {worked && record ? (
                            <>
                              <span className="block text-sm font-medium tabular-nums text-neutral-900">
                                {formatTime(record.first_in)}
                                {record.last_out && (
                                  <>
                                    {' '}<span className="text-neutral-400">to</span> {formatTime(record.last_out)}
                                  </>
                                )}
                              </span>
                              <span className="block text-xs text-neutral-500">
                                {duration || (record.last_out ? '' : 'Not out yet')}
                                {record.late_minutes > 0 && <span className="ml-2 font-medium text-warning-700">Late {record.late_minutes} min</span>}
                              </span>
                            </>
                          ) : (
                            <span className="block text-sm text-neutral-500">
                              {!record ? 'No attendance recorded' : kind === 'weekoff' || kind === 'holiday' ? 'Day off' : 'No punch times'}
                            </span>
                          )}
                        </span>
                        <Badge tone={KIND_STYLE[kind].tone} className="shrink-0">
                          {KIND_STYLE[kind].label}
                        </Badge>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};

export default AttendanceStaffDetail;
