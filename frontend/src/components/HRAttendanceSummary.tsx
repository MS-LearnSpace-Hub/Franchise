import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { hr } from '../api';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { useAuth } from '../contexts/AuthContext';
import { Alert, EmptyState, LoadingState } from '../ui';
import AttendanceStaffDetail from './hr/AttendanceStaffDetail';
import AttendanceTeamView from './hr/AttendanceTeamView';
import { groupByStaff } from './hr/attendanceModel';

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
  designation?: string;
  attendance_date: string;
  first_in: string | null;
  last_out: string | null;
  working_minutes: number;
  late_minutes: number;
  attendance_status: string;
  source: string;
}

interface StaffMonthlyData {
  employee_id: string;
  staff_name: string;
  branch_name: string;
  department: string;
  designation: string;
  total_days: number;
  weekoffs: number;
  holidays: number;
  present: number;
  absent: number;
  daily_records: Record<string, AttendanceRecord>;
}

const HRAttendanceSummary: React.FC = () => {
  {/*const { user } = useAuth();
  const isManager = ['SuperAdmin', 'Admin', 'HR', 'Principal', 'Management'].includes(user?.role || '');*/}
  const { user, hasPermission } = useAuth();
  const isManager = hasPermission('hr.attendance.summary', 'write');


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
    employee: isManager ? '' : (user?.username || ''),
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

  const handleFilterChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFilters(prev => ({
      ...prev,
      [e.target.name]: e.target.value
    }));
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

  // Derive dates array
  const datesInMonth = useMemo(() => {
    const dates: string[] = [];
    const [sy, sm, sd] = filters.date_from.split('-').map(Number);
    const [ey, em, ed] = filters.date_to.split('-').map(Number);
    for (let d = new Date(sy, sm - 1, sd); d <= new Date(ey, em - 1, ed); d.setDate(d.getDate() + 1)) {
      dates.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    }
    return dates;
  }, [filters.date_from, filters.date_to]);

  const monthDisplayFormat = (dateStr: string) => {
    const d = new Date(dateStr);
    return `${d.getDate()}-${d.toLocaleDateString('en-US', { month: 'short' })}-${String(d.getFullYear()).slice(-2)}`;
  };
  //Excel Report of Employee Punches

  const exportToExcel = () => {
    const excelData: any[] = [];

    groupedData.forEach((staff, index) => {
      const row: any = {
        Sno: index + 1,
        EmployeeID: staff.employee_id,
        EmployeeName: staff.staff_name,
        Designation: staff.designation,
      };

      datesInMonth.forEach((date) => {
        const record = staff.daily_records[date];

        if (!record) {
          row[`${monthDisplayFormat(date)} In`] = '-';
          row[`${monthDisplayFormat(date)} Out`] = '-';
          return;
        }

        const status = (record.attendance_status || '').toUpperCase();

        if (status.includes('ABSENT') || status.includes('LEAVE')) {
          row[`${monthDisplayFormat(date)} In`] = 'Absent';
          row[`${monthDisplayFormat(date)} Out`] = 'Absent';
        } else if (status === 'HALF_DAY') {
          row[`${monthDisplayFormat(date)} In`] = formatTime12h(record.first_in);
          row[`${monthDisplayFormat(date)} Out`] = '0.5 Day';
        } else {
          row[`${monthDisplayFormat(date)} In`] = formatTime12h(record.first_in);
          row[`${monthDisplayFormat(date)} Out`] = formatTime12h(record.last_out);
        }
      });

      excelData.push(row);
    });

    const worksheet = XLSX.utils.json_to_sheet(excelData);

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      worksheet,
      'Attendance Summary'
    );

    const excelBuffer = XLSX.write(workbook, {
      bookType: 'xlsx',
      type: 'array',
    });

    const file = new Blob(
      [excelBuffer],
      {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }
    );

    saveAs(
      file,
      `AttendanceSummary_${selectedMonth}.xlsx`
    );
  };
  // Group records by employee
  const groupedData = useMemo(() => {
    const map = new Map<string, StaffMonthlyData>();

    records.forEach(r => {
      if (!map.has(r.employee_id)) {
        map.set(r.employee_id, {
          employee_id: r.employee_id,
          staff_name: r.staff_name || '-',
          branch_name: r.branch_name || '-',
          department: r.department || '-',
          designation: r.designation || '-',
          total_days: datesInMonth.length,
          weekoffs: 0,
          holidays: 0,
          present: 0,
          absent: 0,
          daily_records: {}
        });
      }

      const staff = map.get(r.employee_id)!;
      staff.daily_records[r.attendance_date] = r;

      // Tally stats based on attendance_status
      const status = (r.attendance_status || '').toUpperCase();
      if (status === 'PRESENT' || status === 'HALF_DAY') staff.present++;
      else if (status === 'ABSENT' || status === 'LEAVE' || status.includes('LEAVE')) staff.absent++;
      else if (status === 'WEEKOFF' || status === 'WEEK_OFF') staff.weekoffs++;
      else if (status === 'HOLIDAY') staff.holidays++;
    });

    return Array.from(map.values());
  }, [records, datesInMonth.length]);

  // Per-person month figures for the summary views (same records, nothing refetched).
  const staffList = useMemo(() => groupByStaff(records), [records]);

  const formatTime12h = (timeStr: string | null) => {
    if (!timeStr) return '-';
    const [h, m] = timeStr.split(':');
    let hour = parseInt(h, 10);
    const ampm = hour >= 12 ? 'PM' : 'AM';
    hour = hour % 12 || 12;
    return `${hour}:${m}${ampm}`;
  };

  const getCellColorClass = (status: string) => {
    status = (status || '').toUpperCase();
    if (status === 'ABSENT' || status.includes('LEAVE')) return 'bg-[#d8a87b] text-white'; // Tan color like screenshot
    return '';
  };

  // The classic wide table: one In and one Out column per day.
  const timesTable = (
            <div className="table-wrap max-h-[calc(100dvh-15rem)] min-h-[16rem] overflow-y-auto">
              <table className="w-full text-xs text-center whitespace-nowrap table-fixed border-collapse" style={{ minWidth: 'max-content' }}>
                <thead className="bg-neutral-50 text-neutral-800 font-bold border-b border-neutral-300 sticky top-0 z-10">
                  <tr>
                    <th rowSpan={2} className="px-2 py-2 border border-neutral-300 md:sticky md:left-0 bg-neutral-50 z-20 w-10 border-r-2">Sno</th>
                    <th rowSpan={2} className="px-3 py-2 border border-neutral-300 md:sticky md:left-[40px] bg-neutral-50 z-20 w-32 border-r-2">Staff Employee Id</th>
                    <th rowSpan={2} className="px-3 py-2 border border-neutral-300 sticky left-0 md:left-[168px] bg-neutral-50 z-20 w-36 md:w-48 text-left border-r-2">Staff name</th>
                    <th rowSpan={2} className="px-3 py-2 border border-neutral-300 md:sticky md:left-[360px] bg-neutral-50 z-20 w-40 text-left border-r-4 md:shadow-[4px_0_10px_-5px_rgba(0,0,0,0.1)]">Designation</th>
                    {/* 
                    <th rowSpan={2} className="px-2 py-2 border border-gray-300 w-16">Total days</th>
                    <th rowSpan={2} className="px-2 py-2 border border-gray-300 w-16">WeekOff</th>
                    <th rowSpan={2} className="px-2 py-2 border border-gray-300 w-16">Holidays</th>
                    <th rowSpan={2} className="px-2 py-2 border border-gray-300 w-16">Present</th>
                    <th rowSpan={2} className="px-2 py-2 border border-gray-300 w-16 border-r-4">Absent</th>*/}

                    {datesInMonth.map(date => (
                      <th key={date} colSpan={2} className="px-2 py-1 border border-neutral-300 bg-neutral-100 font-bold text-xs w-[200px] min-w-[200px]">
                        {monthDisplayFormat(date)}
                      </th>
                    ))}
                  </tr>
                  <tr>
                    {datesInMonth.map(date => (
                      <React.Fragment key={`${date}-sub`}>
                        <th className="px-2 py-2 border border-neutral-300 bg-white font-semibold text-xs w-[100px] min-w-[100px]">In Time</th>
                        <th className="px-2 py-2 border border-neutral-300 bg-white font-semibold text-xs w-[100px] min-w-[100px]">Out Time</th>
                      </React.Fragment>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200">
                  {groupedData.map((staff, index) => (
                    <tr key={staff.employee_id} className="hover:bg-neutral-50 transition-colors">
                      <td className="px-2 py-2 border border-neutral-300 md:sticky md:left-0 bg-white z-10 border-r-2 tabular-nums">{index + 1}</td>
                      <td className="px-3 py-2 border border-neutral-300 md:sticky md:left-[40px] bg-white z-10 border-r-2">{staff.employee_id}</td>
                      <td className="px-3 py-2 border border-neutral-300 sticky left-0 md:left-[168px] bg-white z-10 text-left font-semibold truncate max-w-[144px] md:max-w-[192px] border-r-2" title={staff.staff_name}>{staff.staff_name}</td>
                      <td className="px-3 py-2 border border-neutral-300 md:sticky md:left-[360px] bg-white z-10 text-left truncate max-w-[160px] border-r-4 md:shadow-[4px_0_10px_-5px_rgba(0,0,0,0.1)]" title={staff.designation}>{staff.designation}</td>

                      {/*<td className="px-2 py-2 border border-gray-300 font-medium">{staff.total_days}</td>
                      <td className="px-2 py-2 border border-gray-300">{staff.weekoffs}</td>
                      <td className="px-2 py-2 border border-gray-300">{staff.holidays}</td>
                      <td className="px-2 py-2 border border-gray-300 font-medium">{staff.present}</td>
                      <td className="px-2 py-2 border border-gray-300 font-medium text-red-500 border-r-4">{staff.absent}</td>*/}

                      {datesInMonth.map(date => {
                        const record = staff.daily_records[date];
                        if (!record) {
                          return (
                            <React.Fragment key={`${date}-empty`}>
                              <td className="px-2 py-2 border border-neutral-300 text-neutral-400">-</td>
                              <td className="px-2 py-2 border border-neutral-300 text-neutral-400">-</td>
                            </React.Fragment>
                          );
                        }

                        const status = (record.attendance_status || '').toUpperCase();
                        const colorClass = getCellColorClass(status);

                        // If absent/leave, show a spanned block or single block with '1'
                        if (['ABSENT', 'LEAVE'].some(s => status.includes(s))) {
                          return (
                            <td key={`${date}-absent`} colSpan={2} className={`px-2 py-2 border border-neutral-300 font-bold ${colorClass}`}>
                              1
                            </td>
                          );
                        }

                        if (status === 'HALF_DAY') {
                          return (
                            <React.Fragment key={`${date}-half`}>
                              <td className="px-2 py-2 border border-neutral-300 tabular-nums">{formatTime12h(record.first_in)}</td>
                              <td className={`px-2 py-2 border border-neutral-300 font-bold ${getCellColorClass('ABSENT')}`}>0.5</td>
                            </React.Fragment>
                          );
                        }

                        // Regular punch data
                        return (
                          <React.Fragment key={`${date}-punch`}>
                            <td className={`px-2 py-2 border border-neutral-300 tabular-nums ${colorClass}`}>
                              {formatTime12h(record.first_in)}
                            </td>
                            <td className={`px-2 py-2 border border-neutral-300 tabular-nums ${colorClass}`}>
                              {formatTime12h(record.last_out)}
                            </td>
                          </React.Fragment>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
  );

  return (
    <div>
      <div className="page-header">
        <div className="min-w-0">
          <h1 className="page-title">{isManager ? 'Attendance Summary' : 'My Attendance'}</h1>
          <p className="page-subtitle">
            {isManager
              ? 'Month figures, today\'s position and day-by-day attendance for every staff member.'
              : 'Your attendance, in and out times and working hours for the selected month.'}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <button
            onClick={exportToExcel}
            disabled={loading || groupedData.length === 0}
            className="btn btn-secondary w-full sm:w-auto"
          >
            Download Excel
          </button>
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
            className="btn btn-primary w-full sm:w-auto"
          >
            {isSyncing ? 'Processing...' : 'Process & Refresh'}
          </button>
        </div>
      </div>

      <div className="space-y-4">
        {/* Filters */}
        <div className={`card grid grid-cols-2 gap-3 p-3 sm:p-4 ${isManager ? 'lg:grid-cols-3' : ''}`}>
          <div className={isManager ? 'col-span-2 lg:col-span-1' : ''}>
            <label htmlFor="att-summary-month" className="label">Month</label>
            <select id="att-summary-month" value={selectedMonth} onChange={handleMonthChange} className="select">
              <option value="">-Select-</option>
              {monthOptions.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          {/* Staff viewing their own attendance cannot change this field, so it is left out. */}
          <div className={!isManager ? 'hidden' : 'max-xs:col-span-2'}>
            <label htmlFor="att-summary-employee" className="label">Employee Search</label>
            <input id="att-summary-employee" type="text" name="employee" placeholder="Name or ID..." value={filters.employee} onChange={handleFilterChange} disabled={!isManager} className={`input ${!isManager ? 'bg-neutral-100 cursor-not-allowed' : ''}`} />
          </div>
          <div>
            <label htmlFor="att-summary-status" className="label">Status</label>
            <select id="att-summary-status" name="status" value={filters.status} onChange={handleFilterChange} className="select">
              <option value="ALL">All Statuses</option>
              <option value="PRESENT">Present</option>
              <option value="ABSENT">Absent</option>
              <option value="HALF_DAY">Half Day</option>
            </select>
          </div>
        </div>

        {/* Main Grid Table */}
        <div className="space-y-4">
          {loading ? (
            <div className="card"><LoadingState label="Loading attendance data..." /></div>
          ) : error ? (
            <Alert tone="danger">{error}</Alert>
          ) : groupedData.length === 0 ? (
            <div className="card"><EmptyState title="No attendance records found for the selected period." /></div>
          ) : (
            <>
              {filters.status !== 'ALL' && (
                <Alert tone="warning">
                  Only {filters.status.replace('_', ' ').toLowerCase()} days are loaded, so the figures below count those days only.
                  Choose "All Statuses" for the full month.
                </Alert>
              )}
              {isManager ? (
                <AttendanceTeamView
                  staffList={staffList}
                  dateFrom={filters.date_from}
                  dateTo={filters.date_to}
                  timesTable={timesTable}
                />
              ) : (
                <div className="space-y-6">
                  {staffList.map((staff) => (
                    <AttendanceStaffDetail key={staff.employee_id} staff={staff} dateFrom={filters.date_from} dateTo={filters.date_to} />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default HRAttendanceSummary;
