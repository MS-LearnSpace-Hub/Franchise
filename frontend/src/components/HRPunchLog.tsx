import React, { useState, useEffect, useCallback } from 'react';
import { hr } from '../api';
import { Alert, EmptyState, LoadingState } from '../ui';
import AttendanceMobileView from './hr/AttendanceMobileView';

const generateMonthOptions = () => {
  const options = [];
  const currentDate = new Date();

  for (let i = 0; i < 12; i++) {
    const d = new Date(currentDate.getFullYear(), currentDate.getMonth() - i, 1);
    const year = d.getFullYear();
    const month = d.getMonth();

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    const monthNameFull = d.toLocaleDateString('en-US', { month: 'long' });
    const monthNameShort = d.toLocaleDateString('en-US', { month: 'short' });

    const value = `${year}-${String(month + 1).padStart(2, '0')}`;
    const firstDayStr = `01 ${monthNameShort} ${year}`;
    const lastDayStr = `${String(lastDay.getDate()).padStart(2, '0')} ${monthNameShort} ${year}`;

    const label = `${monthNameFull}-${year}(${firstDayStr} To ${lastDayStr})`;

    const localFirstDayStr = new Date(firstDay.getTime() - (firstDay.getTimezoneOffset() * 60000)).toISOString().split('T')[0];
    const localLastDayStr = new Date(lastDay.getTime() - (lastDay.getTimezoneOffset() * 60000)).toISOString().split('T')[0];

    options.push({ value, label, firstDay: localFirstDayStr, lastDay: localLastDayStr });
  }

  return options;
};

interface AttendanceRecord {
  id: number;
  employee_id: string;
  staff_name: string;
  branch_name: string;
  department: string;
  attendance_date: string;
  first_in: string | null;
  last_out: string | null;
  working_minutes: number;
  late_minutes: number;
  attendance_status: string;
  source: string;
  designation?: string;
}

const HRPunchLog: React.FC = () => {
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const monthOptions = React.useMemo(() => generateMonthOptions(), []);
  const [selectedMonth, setSelectedMonth] = useState(monthOptions[0].value);

  // Filters state
  const [filters, setFilters] = useState({
    date_from: monthOptions[0].firstDay,
    date_to: monthOptions[0].lastDay,
    employee: '',
    status: 'ALL'
  });

  const handleMonthChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setSelectedMonth(val);
    const selectedOpt = monthOptions.find(o => o.value === val);
    if (selectedOpt) {
      setFilters(prev => ({
        ...prev,
        date_from: selectedOpt.firstDay,
        date_to: selectedOpt.lastDay
      }));
    }
  };

  const fetchAttendance = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const queryParams: any = {};
      if (filters.date_from) queryParams.date_from = filters.date_from;
      if (filters.date_to) queryParams.date_to = filters.date_to;
      if (filters.employee) queryParams.employee = filters.employee;
      if (filters.status && filters.status !== 'ALL') queryParams.status = filters.status;

      const response = await hr.getStaffAttendanceSummary(queryParams);
      if (response.data) {
        setRecords(response.data as AttendanceRecord[]);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to fetch attendance data');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    fetchAttendance();
  }, [fetchAttendance]);

  const handleFilterChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFilters(prev => ({
      ...prev,
      [e.target.name]: e.target.value
    }));
  };

  // Helper functions for deriving table states
  const getDayOfWeek = (dateString: string) => {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return days[new Date(dateString).getDay()];
  };

  const isLateWithin15 = (lateMinutes: number) => lateMinutes > 0 && lateMinutes <= 15 ? 'Yes' : 'No';
  const isLateAfter15 = (lateMinutes: number) => lateMinutes > 15 ? 'Yes' : 'No';
  const isEarlyLeaveWithin5 = (status: string) => 'No'; // We don't have early leave minutes yet
  const isEarlyLeaveBefore5 = (status: string) => 'No'; // Mocked

  const isLeave = (status: string) => status === 'LEAVE' ? 'Yes' : 'No';
  const isWeekoff = (status: string) => status === 'WEEK_OFF' ? 'Yes' : 'No';
  const isHoliday = (status: string) => status === 'HOLIDAY' ? 'Yes' : 'No';

  const getAttendancePoints = (status: string) => {
    if (status === 'PRESENT') return '1.00';
    if (status === 'HALF_DAY') return '0.50';
    return '0.00';
  };

  const getSessionState = (inTime: string | null, outTime: string | null, status: string, isMorning: boolean) => {
    if (status === 'WEEK_OFF') return 'W';
    if (status === 'HOLIDAY') return 'H';
    if (status === 'LEAVE') return 'L';
    if (status === 'ABSENT') return 'A';

    // Simplistic mockup for Session state
    if (status === 'PRESENT') return 'P';
    if (status === 'HALF_DAY') {
      if (isMorning && inTime && inTime < '13:00') return 'P';
      if (!isMorning && outTime && outTime > '13:00') return 'P';
      return 'A';
    }
    return 'A';
  };

  const renderSessionCell = (val: string) => {
    if (val === 'P') return <span className="block w-full h-full text-center text-gray-700 bg-white pt-2 pb-2">P</span>;
    if (val === 'A') return <span className="block w-full h-full text-center text-red-600 bg-red-200 font-medium pt-2 pb-2">A</span>;
    if (val === 'W') return <span className="block w-full h-full text-center text-white bg-[#ef6e4d] font-medium pt-2 pb-2">W</span>;
    if (val === 'H') return <span className="block w-full h-full text-center text-white bg-blue-500 font-medium pt-2 pb-2">H</span>;
    if (val === 'L') return <span className="block w-full h-full text-center text-white bg-yellow-500 font-medium pt-2 pb-2">L</span>;
    return <span>{val}</span>;
  };

  const renderYesNo = (val: string) => {
    if (val === 'Yes') return <span className="block text-center text-red-600 bg-red-100 text-xs px-1 rounded-sm mx-auto">{val}</span>;
    return <span className="block text-center text-gray-700 text-xs">{val}</span>;
  };

  const renderWeekoffHoliday = (val: string) => {
    if (val === 'Yes') return <span className="block text-center text-white bg-[#d19c4c] text-xs px-2 py-0.5 rounded-sm mx-auto">{val}</span>;
    return <span className="block text-center text-gray-700 text-xs">No</span>;
  }

  return (
    <div>
      <div className="page-header">
        <div className="min-w-0">
          <h1 className="page-title">Punch Log</h1>
          <p className="page-subtitle">Day-by-day punch timings for each staff member.</p>
        </div>
        <div className="flex flex-col gap-2 xs:flex-row">
          <button
            onClick={async () => {
              try {
                setIsSyncing(true);
                await hr.processAttendanceSync();
                await fetchAttendance();
              } catch (err: any) {
                setError(err.message || 'Failed to process sync');
              } finally {
                setIsSyncing(false);
              }
            }}
            disabled={isSyncing || loading}
            className="btn btn-primary w-full xs:w-auto"
          >
            {isSyncing ? 'Processing...' : 'Process & Refresh'}
          </button>
        </div>
      </div>

      <div className="space-y-4">
        {/* Filters */}
        <div className="card grid grid-cols-2 gap-3 p-3 sm:p-4 lg:grid-cols-3">
          <div className="col-span-2 lg:col-span-1">
            <label htmlFor="punch-log-month" className="label">-Select- Month</label>
            <select id="punch-log-month" value={selectedMonth} onChange={handleMonthChange} className="select">
              <option value="">-Select-</option>
              {monthOptions.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="punch-log-employee" className="label">Employee Search</label>
            <input id="punch-log-employee" type="text" name="employee" placeholder="Name or ID..." value={filters.employee} onChange={handleFilterChange} className="input" />
          </div>
          <div>
            <label htmlFor="punch-log-status" className="label">Status</label>
            <select id="punch-log-status" name="status" value={filters.status} onChange={handleFilterChange} className="select">
              <option value="ALL">All Statuses</option>
              <option value="PRESENT">Present</option>
              <option value="ABSENT">Absent</option>
              <option value="HALF_DAY">Half Day</option>
            </select>
          </div>
        </div>

        {/* Main Grid Table */}
        <div>
          {loading ? (
            <div className="card"><LoadingState label="Loading attendance data..." /></div>
          ) : error ? (
            <Alert tone="danger">{error}</Alert>
          ) : records.length === 0 ? (
            <div className="card"><EmptyState title="No attendance records found for the selected period." /></div>
          ) : (
            <>
            {/* Phones: month summary and day-by-day list */}
            <div className="md:hidden">
              <AttendanceMobileView records={records} dateFrom={filters.date_from} dateTo={filters.date_to} />
            </div>
            {/* Tablet and desktop: full table */}
            <div className="table-wrap hidden max-h-[calc(100dvh-15rem)] min-h-[16rem] overflow-y-auto md:block">
              <table className="data-table table-compact table-sticky whitespace-nowrap" style={{ minWidth: '960px' }}>
                <thead>
                  <tr>
                    <th className="num w-12">S.No</th>
                    <th>Employee ID</th>
                    <th>Staff Name</th>
                    <th>Department</th>
                    <th>Designation</th>
                    <th>Date</th>
                    <th>Day</th>

                    <th>Punching Timings</th>
                    <th>In Time</th>
                    <th>Out Time</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((r, idx) => {
                    const dayOfWeek = getDayOfWeek(r.attendance_date);
                    const attPoints = getAttendancePoints(r.attendance_status);

                    const formatTime12h = (t: string | null) => {
                      if (!t) return '';
                      const [h, m] = t.split(':');
                      const hour = parseInt(h);
                      const ampm = hour >= 12 ? 'PM' : 'AM';
                      const hour12 = hour % 12 || 12;
                      return `${hour12}:${m}${ampm}`;
                    };

                    const punches = [formatTime12h(r.first_in), formatTime12h(r.last_out)].filter(Boolean).join(' ,');

                    const morningState = getSessionState(r.first_in, r.last_out, r.attendance_status, true);
                    const afternoonState = getSessionState(r.first_in, r.last_out, r.attendance_status, false);

                    const dateObj = new Date(r.attendance_date);
                    const formattedDate = dateObj.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

                    const isRowWoff = isWeekoff(r.attendance_status) === 'Yes';
                    const isRowHoliday = isHoliday(r.attendance_status) === 'Yes';
                    const rowClass = isRowWoff || isRowHoliday ? 'bg-warning-50' : (idx % 2 === 0 ? 'bg-white' : 'bg-neutral-50');

                    return (
                      <tr key={r.id} className={rowClass}>
                        <td className="num">{idx + 1}</td>
                        <td>{r.employee_id || '-'}</td>
                        <td className="font-semibold truncate max-w-[180px]" title={r.staff_name || ''}>{r.staff_name || '-'}</td>
                        <td className="truncate max-w-[150px]" title={r.department || ''}>{r.department || '-'}</td>
                        <td className="truncate max-w-[150px]" title={r.designation || ''}>{r.designation || '-'}</td>
                        <td className="font-medium tabular-nums">{formattedDate}</td>
                        <td>{dayOfWeek}</td>


                        <td className="text-xs tabular-nums">{punches}</td>
                        <td className="text-xs tabular-nums">{formatTime12h(r.first_in)}</td>
                        <td className="text-xs tabular-nums">{formatTime12h(r.last_out)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default HRPunchLog;
