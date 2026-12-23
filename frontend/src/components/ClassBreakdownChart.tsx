import React, { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Student } from '../types';

type Metric = 'students' | 'dues';

interface ClassBreakdownChartProps {
  /** Already filtered to the active branch by the caller. */
  students: Student[];
}

const formatNumber = (value: number) => value.toLocaleString('en-IN');

const compactNumber = (value: number) =>
  new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(value);

/**
 * Per-class view of the student list that is already loaded for the
 * dashboard totals. Purely presentational: no extra requests.
 */
const ClassBreakdownChart: React.FC<ClassBreakdownChartProps> = ({ students }) => {
  const [metric, setMetric] = useState<Metric>('students');

  const data = useMemo(() => {
    const byClass = new Map<string, { name: string; students: number; dues: number }>();
    for (const student of students) {
      const name = (student.class || 'Unassigned').toString().trim() || 'Unassigned';
      const row = byClass.get(name) ?? { name, students: 0, dues: 0 };
      row.students += 1;
      row.dues += Number((student as Student & { total_due?: number }).total_due) || 0;
      byClass.set(name, row);
    }
    return Array.from(byClass.values()).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  }, [students]);

  if (data.length === 0) return null;

  const hasDues = data.some((row) => row.dues > 0);
  const activeMetric: Metric = metric === 'dues' && !hasDues ? 'students' : metric;
  const label = activeMetric === 'students' ? 'Students' : 'Fee dues';
  const color = activeMetric === 'students' ? '#4562c2' : '#d64e45';
  // Keep bars readable on phones: scroll sideways rather than squeezing labels.
  const minWidth = Math.max(320, data.length * 56);

  return (
    <section className="card" aria-labelledby="class-breakdown-title">
      <header className="card-header">
        <div>
          <h2 id="class-breakdown-title" className="section-title">{label} by class</h2>
          <p className="mt-0.5 text-sm text-neutral-500">
            {data.length} {data.length === 1 ? 'class' : 'classes'} in the selected branch
          </p>
        </div>
        {hasDues && (
          <div className="segmented self-start" role="group" aria-label="Chart metric">
            <button
              type="button"
              className={`segmented-item ${activeMetric === 'students' ? 'segmented-item-active' : ''}`}
              aria-pressed={activeMetric === 'students'}
              onClick={() => setMetric('students')}
            >
              Students
            </button>
            <button
              type="button"
              className={`segmented-item ${activeMetric === 'dues' ? 'segmented-item-active' : ''}`}
              aria-pressed={activeMetric === 'dues'}
              onClick={() => setMetric('dues')}
            >
              Fee dues
            </button>
          </div>
        )}
      </header>
      <div className="overflow-x-auto px-2 pb-3 pt-4 sm:px-4">
        <div style={{ minWidth }} className="h-64 sm:h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="28%">
              <CartesianGrid vertical={false} stroke="#eff1f4" />
              <XAxis dataKey="name" tickLine={false} axisLine={{ stroke: '#e3e6eb' }} tick={{ fontSize: 12, fill: '#6a7381' }} interval={0} />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={44}
                allowDecimals={false}
                tick={{ fontSize: 12, fill: '#6a7381' }}
                tickFormatter={compactNumber}
              />
              <Tooltip
                cursor={{ fill: 'rgba(69, 98, 194, 0.06)' }}
                formatter={(value) => [formatNumber(Number(value)), label]}
                labelFormatter={(name) => `Class ${name}`}
                contentStyle={{ borderRadius: 8, border: '1px solid #e3e6eb', boxShadow: '0 4px 12px rgb(16 24 40 / 0.08)', fontSize: 13 }}
              />
              <Bar dataKey={activeMetric} name={label} fill={color} radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
};

export default ClassBreakdownChart;
