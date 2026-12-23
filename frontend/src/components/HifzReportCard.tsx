import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  PieChart, Pie, Cell, LineChart, Line,
} from 'recharts';
import { ProgressReportData, DeeniyathDataItem, AcademicPerformanceItem } from '../reportcardtypes';
import api from '../api';
import ReceiptLogo from '../images/Receiptlogo.png';
import RightLogo from '../images/MSEA.png';

/**
 * Report card for schools with Hifz switched on.
 *
 * Its own template (the MS Hifz Edu layout): Hifz / Nazira report, Deeniyath,
 * student (academic) performance, attendance and the Hifz target level graph
 * (target level pace vs the paras the student has completed).
 *
 * Schools without Hifz keep using ReportCard.tsx, which is not touched by this file.
 */

interface HifzReportCardProps {
  data: ProgressReportData;
}

type MarkRow = (DeeniyathDataItem | AcademicPerformanceItem) & {
  subject_order?: number;
  securedMarks: number | string;
};

const PIE_COLORS = ['#7c3aed', '#16a34a', '#ea580c', '#2563eb', '#dc2626', '#0d9488', '#ca8a04', '#db2777'];
const CHART_HEIGHT = 215;

const HDR_PURPLE = '#4a235a';
const HDR_BLUE = '#1a5276';

const gradeBg = (grade?: string) => {
  const g = (grade || '').toUpperCase();
  if (g.startsWith('A')) return '#16a34a';
  if (g.startsWith('B')) return '#f59e0b';
  if (g.startsWith('C')) return '#ea580c';
  return '#ef4444';
};

/** Subjects in their saved order, with the Total/Grade row always last. */
const orderRows = <T extends MarkRow>(rows?: T[]): { subjects: T[]; total?: T; all: T[] } => {
  const present = (rows ?? []).filter(r => r && r.subject && r.subject !== '');
  const subjects = present
    .filter(r => r.subject !== 'Total/Grade')
    .sort((a, b) => (a.subject_order ?? 999) - (b.subject_order ?? 999));
  const total = present.find(r => r.subject === 'Total/Grade');
  return { subjects, total, all: total ? [...subjects, total] : subjects };
};

const pctOf = (secured: number | string, total: number) =>
  total > 0 ? Math.round(((Number(secured) || 0) / total) * 100) : 0;

/** Recharts needs a pixel width to print reliably, so the plot area is measured. */
function useMeasuredWidth(ref: React.RefObject<HTMLDivElement | null>) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w > 0) setWidth(w);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener('beforeprint', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('beforeprint', update);
    };
  }, [ref]);
  return width;
}

const Panel: React.FC<{ title: string; urdu?: string; color: string; children: React.ReactNode; className?: string }> = ({
  title, urdu, color, children, className,
}) => (
  <div className={`border border-indigo-900 rounded-lg overflow-hidden flex flex-col min-w-0 ${className ?? ''}`}>
    <div className="text-white px-3 py-1.5 text-xs font-semibold flex justify-between items-center uppercase tracking-wide"
      style={{ backgroundColor: color }}>
      <span>{title}</span>
      {urdu && <span dir="rtl" className="hifz-urdu normal-case">{urdu}</span>}
    </div>
    {children}
  </div>
);

const MarksTable: React.FC<{ rows: MarkRow[] }> = ({ rows }) => (
  <table className="w-full text-xs">
    <thead className="bg-gray-100 border-b border-indigo-900">
      <tr>
        <th className="px-2 py-1.5 text-left hifz-urdu font-bold text-gray-800">گریڈ<span className="block text-[9px] font-semibold text-gray-500">Grade</span></th>
        <th className="px-2 py-1.5 text-left hifz-urdu font-bold text-gray-800">حاصل شدہ نمبرات<span className="block text-[9px] font-semibold text-gray-500">Secured</span></th>
        <th className="px-2 py-1.5 text-left hifz-urdu font-bold text-gray-800">کل نمبرات<span className="block text-[9px] font-semibold text-gray-500">Total</span></th>
        <th className="px-2 py-1.5 text-right hifz-urdu font-bold text-gray-800">مضامین<span className="block text-[9px] font-semibold text-gray-500">Subjects</span></th>
      </tr>
    </thead>
    <tbody>
      {rows.map((r, idx) => {
        const isTotal = r.subject === 'Total/Grade';
        return (
          <tr key={idx}
            className={isTotal ? 'border-t-2 border-indigo-900 bg-gray-50 font-bold' : 'border-b border-gray-200'}>
            <td className="px-2 py-1.5">
              {r.grade && r.grade !== '-' ? (
                <span className="inline-flex w-7 h-7 rounded-full items-center justify-center text-[10px] text-white font-bold"
                  style={{ backgroundColor: gradeBg(r.grade) }}>
                  {r.grade}
                </span>
              ) : (
                <span className="text-gray-400">-</span>
              )}
            </td>
            <td className="px-2 py-1.5 font-semibold text-gray-900">{r.securedMarks ?? 0}</td>
            <td className="px-2 py-1.5 font-medium text-gray-700">{r.totalMarks ?? 0}</td>
            <td className="px-2 py-1.5 text-right font-bold text-gray-900">
              {r.urduSubject ? (
                <span className="block text-[11px] text-gray-600 hifz-urdu" dir="rtl">{r.urduSubject}</span>
              ) : null}
              {isTotal ? 'Total / Grade' : r.subject}
            </td>
          </tr>
        );
      })}
    </tbody>
  </table>
);

const HifzReportCard: React.FC<HifzReportCardProps> = ({ data }) => {
  // School logo of the student's branch (same source as the fee receipt), with a local fallback.
  const [leftLogoUrl, setLeftLogoUrl] = useState<string>(ReceiptLogo);
  const branchName = data?.student?.branchName;
  useEffect(() => {
    if (!branchName) return;
    let alive = true;
    api.get('/branches')
      .then(res => {
        const branches: any[] = res.data.branches || [];
        const logo = branches.find(b => b.branch_name === branchName)?.school_logo || ReceiptLogo;
        const resolved = typeof logo === 'string' && logo.startsWith('/') ? `${window.location.origin}${logo}` : logo;
        if (alive) setLeftLogoUrl(resolved);
      })
      .catch(() => { if (alive) setLeftLogoUrl(ReceiptLogo); });
    return () => { alive = false; };
  }, [branchName]);

  const hifzBarRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<HTMLDivElement>(null);
  const hifzBarWidth = useMeasuredWidth(hifzBarRef);
  const targetWidth = useMeasuredWidth(targetRef);

  if (!data) {
    return <div className="report-card-container p-8 text-center text-gray-500">No report data available</div>;
  }

  const hifz = orderRows(data.hifzData as MarkRow[] | undefined);
  const deeniyath = orderRows(data.DeeniyathData as MarkRow[] | undefined);
  const nonScholastic = orderRows(data.nonScholasticData as MarkRow[] | undefined);
  // Categories the school created itself: one panel each
  const ownSections = (data.customCategoryData ?? [])
    .map(s => ({ title: s.category, rows: orderRows(s.rows as MarkRow[]) }))
    .filter(s => s.rows.subjects.length > 0);
  const academic = orderRows(data.academicPerformance as MarkRow[] | undefined);

  const hifzBarData = hifz.subjects.map(h => ({
    name: h.subject,
    'Secured Marks': Number(h.securedMarks) || 0,
    'Total Marks': h.totalMarks || 0,
  }));

  const academicPie = academic.subjects.map((ap, i) => ({
    name: ap.subject,
    value: (ap as AcademicPerformanceItem).percentage ?? pctOf(ap.securedMarks, ap.totalMarks),
    color: ap.color || PIE_COLORS[i % PIE_COLORS.length],
  }));

  const gradingRows = (data.gradingScales ?? []).filter(gs => gs?.grades && gs.grades.length > 0);

  // Hifz target level: pace of the target level vs the paras the student has completed
  const targetPoints = data.hifzTargetLevel ?? [];
  const hasTarget = targetPoints.some(p => typeof p.targetParas === 'number');
  const hasActual = targetPoints.some(p => typeof p.actualParas === 'number');
  const target = data.hifzTarget;
  const targetName = target?.name || 'Target';
  const maxMonth = Math.max(target?.totalMonths ?? 0, ...targetPoints.map(p => p.month), 6);
  const maxParas = Math.max(target?.totalParas ?? 0, 30);
  const monthStep = maxMonth > 36 ? 6 : 3;
  const monthTicks = Array.from({ length: Math.floor(maxMonth / monthStep) + 1 }, (_, i) => i * monthStep);
  const paraTicks = Array.from({ length: Math.floor(maxParas / 5) + 1 }, (_, i) => i * 5);
  const latest = [...targetPoints].reverse().find(p => typeof p.actualParas === 'number');
  const expectedNow = latest
    ? targetPoints.find(p => p.month === latest.month && typeof p.targetParas === 'number')?.targetParas
    : undefined;

  const att = data.attendance;
  const titleParts = (data.reportTitle ?? '').split(' OF ');
  const testName = titleParts.slice(1).join(' OF ');

  return (
    <div className="report-card-container hifz-report-card mx-auto w-full bg-white rounded-lg border-2 border-indigo-900 p-2"
      style={{ maxWidth: '920px', fontFamily: "'Segoe UI', Tahoma, Geneva, sans-serif" }}>
      <style>{`
        .hifz-report-card .hifz-urdu {
          font-family: 'Noto Nastaliq Urdu', 'Noto Naskh Arabic', 'Noto Sans Arabic', 'Arial Unicode MS', 'Traditional Arabic', Arial, sans-serif;
          font-weight: 600;
          line-height: 1.7;
        }
        @media print {
          .hifz-report-card, .hifz-report-card * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .hifz-report-card { border-radius: 0; }
          .hifz-report-card .recharts-wrapper, .hifz-report-card svg.recharts-surface { max-width: 100% !important; }
        }
      `}</style>

      {/* Header: school logo, title, right logo */}
      <div className="flex justify-between items-center mb-1 px-1 gap-2">
        <img src={leftLogoUrl} alt="School logo" style={{ maxWidth: '190px', maxHeight: '55px', objectFit: 'contain' }}
          onError={e => { e.currentTarget.style.display = 'none'; }} />
        <img src={RightLogo} alt="" style={{ maxWidth: '170px', maxHeight: '45px', objectFit: 'contain' }}
          onError={e => { e.currentTarget.style.display = 'none'; }} />
      </div>
      <div className="bg-red-700 text-white text-center py-1.5 font-bold tracking-widest text-base mb-1 uppercase">
        Student Progress Report{testName ? ` - ${testName}` : ''}
      </div>

      {/* Student detail + grading scale */}
      <div className="grid grid-cols-2 gap-2 mb-2">
        <Panel title="Student Detail" color={HDR_PURPLE}>
          <div className="p-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs font-semibold">
            {([
              ['Student Name', data.student?.studentName],
              ["Father's Name", data.student?.fathersName],
              ['Class / Section', data.student?.classSection],
              ['Roll No', data.student?.groupRollNo],
              ['Branch Name', data.student?.branchName],
              ['Academic Year', data.student?.academicYear],
              ['Target Level', hasTarget ? targetName : undefined],
            ] as [string, string | undefined][]).filter(([, v]) => v !== undefined).map(([label, value]) => (
              <React.Fragment key={label}>
                <span className="text-gray-700 whitespace-nowrap">{label}</span>
                <span className="text-gray-900">: {value || 'N/A'}</span>
              </React.Fragment>
            ))}
          </div>
        </Panel>

        <Panel title="Grading Scale" color={HDR_BLUE}>
          <div className="p-2 flex flex-col gap-1.5">
            {gradingRows.length === 0 ? (
              <div className="text-center p-2 text-gray-500 text-xs">Grading scale not available</div>
            ) : gradingRows.map((scale, si) => {
              const grades = [...scale.grades].sort((a, b) => a.min - b.min);
              return (
                <table key={si} className="w-full text-[10px] border-collapse" style={{ tableLayout: 'fixed' }}>
                  <thead>
                    <tr>
                      <th className="border border-white bg-gray-700 text-white p-0.5" style={{ width: '62px' }}>{scale.label}</th>
                      {grades.map(g => (
                        <th key={g.grade} className="border border-white text-white p-0.5" style={{ backgroundColor: gradeBg(g.grade) }}>
                          {g.grade}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="border border-gray-300 bg-gray-100 p-0.5 text-center font-semibold">Marks</td>
                      {grades.map(g => (
                        <td key={g.grade} className="border border-gray-300 p-0.5 text-center">
                          {g.min === g.max ? g.max : `${g.min}-${g.max}`}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              );
            })}
          </div>
        </Panel>
      </div>

      {/* Hifz / Nazira */}
      {hifz.subjects.length > 0 ? (
        <div className="grid grid-cols-2 gap-2 mb-2">
          <Panel title="Hifz / Nazira" urdu="حفظ قرآن رپورٹ" color={HDR_PURPLE}>
            <div ref={hifzBarRef} className="p-2 flex-1 flex items-center justify-center" style={{ minHeight: CHART_HEIGHT }}>
              {hifzBarWidth > 0 && (
                <BarChart width={hifzBarWidth - 16} height={CHART_HEIGHT - 15} data={hifzBarData} barSize={26}
                  margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" fontSize={10} interval={0} />
                  <YAxis fontSize={10} />
                  <Tooltip />
                  <Legend iconType="rect" wrapperStyle={{ fontSize: '10px' }} />
                  <Bar dataKey="Secured Marks" fill="#38bdf8" isAnimationActive={false} />
                  <Bar dataKey="Total Marks" fill="#22c55e" isAnimationActive={false} />
                </BarChart>
              )}
            </div>
          </Panel>
          <Panel title="Hifz / Nazira Report" urdu="حفظ قرآن رپورٹ" color={HDR_BLUE}>
            <MarksTable rows={hifz.all} />
          </Panel>
        </div>
      ) : (
        <div className="border border-indigo-900 rounded-lg p-3 mb-2 text-center text-gray-500 text-xs">
          No Hifz marks entered for this test
        </div>
      )}

      {/* Deeniyath (only when the class has Deeniyath subjects) */}
      {deeniyath.subjects.length > 0 && (
        <div className="mb-2">
          <Panel title="Deeniyath Report" urdu="دینیات رپورٹ" color={HDR_PURPLE}>
            <MarksTable rows={deeniyath.all} />
          </Panel>
        </div>
      )}

      {/* Non-Scholastic (only when the class has Non-Scholastic subjects) */}
      {nonScholastic.subjects.length > 0 && (
        <div className="mb-2">
          <Panel title="Non-Scholastic Report" urdu="غیر نصابی سرگرمیاں" color={HDR_BLUE}>
            <MarksTable rows={nonScholastic.all} />
          </Panel>
        </div>
      )}

      {ownSections.map(s => (
        <div className="mb-2" key={s.title}>
          <Panel title={`${s.title} Report`} urdu="" color={HDR_PURPLE}>
            <MarksTable rows={s.rows.all} />
          </Panel>
        </div>
      ))}

      {/* Academic performance */}
      {academic.subjects.length > 0 && (
        <div className="grid grid-cols-2 gap-2 mb-2">
          <Panel title="Student Performance" urdu="طلبہ کا مظاہرہ" color={HDR_PURPLE}>
            <div className="p-2 flex-1 flex flex-col items-center justify-between">
              <PieChart width={230} height={170}>
                <Pie data={academicPie} cx={115} cy={85} innerRadius={28} outerRadius={80} startAngle={90} endAngle={-270}
                  dataKey="value" isAnimationActive={false}>
                  {academicPie.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                </Pie>
                <Tooltip formatter={(v: any) => `${v}%`} />
              </PieChart>
              <div className="w-full pt-1.5 border-t border-gray-200 flex flex-wrap justify-center gap-x-3 gap-y-1">
                {academicPie.map((entry, i) => (
                  <span key={i} className="flex items-center gap-1 text-[10px] font-semibold text-gray-800 whitespace-nowrap">
                    <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: entry.color }} />
                    {entry.name}: {entry.value}%
                  </span>
                ))}
              </div>
            </div>
          </Panel>
          <Panel title="Student Performance" urdu="طلبہ کا مظاہرہ" color={HDR_BLUE}>
            <MarksTable rows={academic.all} />
          </Panel>
        </div>
      )}

      {/* Attendance + Hifz target level */}
      <div className="grid grid-cols-2 gap-2 mb-2">
        <Panel title="Attendance" color={HDR_PURPLE}>
          <div className="p-2 flex-1 flex flex-col justify-between">
            {att?.monthly && att.monthly.length > 0 ? (
              <table className="w-full text-[10px] border border-indigo-200">
                <thead>
                  <tr className="bg-indigo-100">
                    <th className="border border-indigo-200 p-1" />
                    {att.monthly.map((m, i) => (
                      <th key={i} className="border border-indigo-200 p-1 text-center font-bold text-indigo-950">{m.month}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(['total', 'present', 'absent'] as const).map(key => (
                    <tr key={key}>
                      <td className="border border-indigo-200 p-1 font-bold bg-gray-50 uppercase text-gray-800 text-center">{key}</td>
                      {att.monthly.map((m, i) => (
                        <td key={i} className={`border border-indigo-200 p-1 text-center font-bold ${
                          key === 'present' ? 'text-green-700' : key === 'absent' ? 'text-red-700' : 'text-gray-900'}`}>
                          {m[key] ?? '-'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-gray-400 text-center text-xs py-4">No attendance data available</p>
            )}
            <div className="flex flex-wrap justify-center items-center gap-3 text-[10px] font-bold mt-2 pt-2 border-t border-gray-200">
              <span className="flex items-center gap-1 text-green-800">
                <span className="w-3 h-3 bg-green-500 rounded-sm inline-block" />
                PRESENT : {att?.summary?.presentCount || 0} ({att?.summary?.presentPercentage || 0}%)
              </span>
              <span className="flex items-center gap-1 text-red-800">
                <span className="w-3 h-3 bg-red-500 rounded-sm inline-block" />
                ABSENT : {att?.summary?.absentCount || 0} ({att?.summary?.absentPercentage || 0}%)
              </span>
              <span className="text-indigo-950">TOTAL : {att?.summary?.totalCount || 0}</span>
            </div>
          </div>
        </Panel>

        <Panel title={`Hifz Target Level${hasTarget ? ` - ${targetName}` : ''}`} color={HDR_BLUE}>
          <div className="p-2 min-w-0 flex-1 flex flex-col justify-center">
            {hasTarget || hasActual ? (
              <>
                <div ref={targetRef} className="w-full min-w-0" style={{ height: CHART_HEIGHT }}>
                  {targetWidth > 0 && (
                    <LineChart width={targetWidth} height={CHART_HEIGHT} data={targetPoints}
                      margin={{ top: 8, right: 20, left: 0, bottom: 24 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
                      <XAxis type="number" dataKey="month" domain={[0, maxMonth]} ticks={monthTicks} allowDecimals={false}
                        tickMargin={4} fontSize={9}
                        label={{ value: 'MONTHS', position: 'insideBottom', offset: -2, fontSize: 9, fill: '#4b5563' }} />
                      <YAxis width={36} domain={[0, maxParas]} ticks={paraTicks} interval={0} allowDecimals={false} fontSize={9}
                        label={{ value: 'PARAS', angle: -90, position: 'insideLeft', offset: 10, fontSize: 9, style: { textAnchor: 'middle' } }} />
                      <Tooltip />
                      <Legend iconType="circle" verticalAlign="bottom" wrapperStyle={{ fontSize: '10px', paddingTop: 16 }} />
                      <Line type="monotone" dataKey="targetParas" name={`${targetName} (target)`} stroke="#22c55e" strokeWidth={2}
                        dot={false} connectNulls isAnimationActive={false} />
                      <Line type="monotone" dataKey="actualParas" name="Student (completed paras)" stroke="#ef4444" strokeWidth={2}
                        dot={{ r: 2.5 }} connectNulls isAnimationActive={false} />
                    </LineChart>
                  )}
                </div>
                {latest && (
                  <div className="text-[10px] font-semibold text-gray-700 text-center pt-1 border-t border-gray-200">
                    Completed {latest.actualParas} of {maxParas} paras in {latest.month} months
                    {typeof expectedNow === 'number' ? ` (target by now: ${expectedNow})` : ''}
                  </div>
                )}
              </>
            ) : (
              <div className="flex items-center justify-center text-gray-400 text-xs" style={{ height: CHART_HEIGHT - 25 }}>
                No target level or progress entered
              </div>
            )}
          </div>
        </Panel>
      </div>

      {/* Teacher's remark */}
      <div className="border border-gray-300 rounded p-2 mb-2 bg-gray-50">
        <div className="flex justify-between items-center">
          <span className="font-bold text-xs">Teacher's Remark :</span>
          <span dir="rtl" className="hifz-urdu text-green-700 text-xs">معلم تاثرات</span>
        </div>
        <div className="text-gray-700 italic text-xs mt-1" style={{ minHeight: '34px' }}>{data.teacherRemark || ''}</div>
      </div>

      {/* Signatures */}
      <div className="grid grid-cols-3 gap-4 px-8 pt-2 pb-1">
        {['Signature of Parent', 'Signature of Teacher', 'Signature of Principal'].map(label => (
          <div key={label} className="text-center">
            <div style={{ borderBottom: '1.5px dotted #94a3b8', height: '34px', marginBottom: '6px' }} />
            <span className="font-bold text-[11px] text-indigo-900">{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export default HifzReportCard;
