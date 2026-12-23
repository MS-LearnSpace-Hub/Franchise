import React, { useEffect, useState } from 'react';
import { Save, Search } from 'lucide-react';
import api from '../api';
import { useAuth } from '../contexts/AuthContext';
import { useSchoolSettings } from '../hooks/useSchoolSettings';
import { Alert, Badge, Button, Card, EmptyState, LoadingState, PageHeader, notify } from '../ui';

const PERMISSION = 'academics.hifz.progress-entry';

type ProgressField = 'completed_months' | 'completed_paras';

interface HifzStudent {
  student_id: number;
  admission_no: string | null;
  student_name: string;
  class_name: string | null;
  section: string | null;
  roll_number: string | number | null;
  branch: string | null;
  category: string | null;
  completed_months: number | '';
  completed_paras: number | '';
}

interface ClassOption {
  id: number;
  class_name: string;
}

interface TestOption {
  test_id: number;
  test_name: string;
}

interface Filters {
  className: string;
  section: string;
  category: string;
  testId: string;
}

const HifzProgressEntry: React.FC = () => {
  const { hasPermission } = useAuth();
  const canWrite = hasPermission(PERMISSION, 'write');
  const { admissionCategories } = useSchoolSettings();

  const academicYear = localStorage.getItem('academicYear') || '';
  // Used only to load the class / test dropdowns, the same way Marks Entry does.
  // Students and progress are scoped by the backend from the request headers.
  const branchContext = localStorage.getItem('currentBranch') || 'All';

  const [filters, setFilters] = useState<Filters>({ className: '', section: '', category: '', testId: '' });
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [sections, setSections] = useState<string[]>([]);
  const [tests, setTests] = useState<TestOption[]>([]);

  const [students, setStudents] = useState<HifzStudent[]>([]);
  // The filters the grid was loaded with; saving always uses these, not the
  // dropdowns, which may have been changed since the search.
  const [loaded, setLoaded] = useState<{ testId: string; label: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Classes
  useEffect(() => {
    api
      .get('/classes', { params: { branch: branchContext } })
      .then((res) => {
        const list = res.data?.classes ?? res.data;
        setClasses(Array.isArray(list) ? list : []);
      })
      .catch(() => setClasses([]));
  }, [branchContext]);

  // Sections for the selected class
  useEffect(() => {
    if (!filters.className) {
      setSections([]);
      return;
    }
    let alive = true;
    api
      .get('/sections', { params: { class: filters.className } })
      .then((res) => {
        const list = res.data?.sections;
        if (alive) setSections(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (alive) setSections([]);
      });
    return () => {
      alive = false;
    };
  }, [filters.className]);

  // Tests assigned to the selected class
  useEffect(() => {
    const classId = classes.find((c) => c.class_name === filters.className)?.id;
    if (!classId || !academicYear) {
      setTests([]);
      return;
    }
    let alive = true;
    api
      .get('/class-tests/list', {
        params: { academic_year: academicYear, branch: branchContext, class_id: classId },
      })
      .then((res) => {
        if (alive) setTests(Array.isArray(res.data) ? res.data : []);
      })
      .catch(() => {
        if (alive) setTests([]);
      });
    return () => {
      alive = false;
    };
  }, [filters.className, classes, academicYear, branchContext]);

  const fetchStudents = async () => {
    if (!filters.className || !filters.section) {
      notify.warning('Please select Class and Section.');
      return;
    }

    setLoading(true);
    try {
      const params: Record<string, string> = {
        class_name: filters.className,
        section: filters.section,
      };
      if (filters.category) params.category = filters.category;
      if (filters.testId) params.test_id = filters.testId;

      const res = await api.get('/hifz/students', { params });
      const rows: HifzStudent[] = Array.isArray(res.data) ? res.data : [];
      const testName = tests.find((t) => String(t.test_id) === filters.testId)?.test_name;
      setStudents(rows);
      setLoaded({
        testId: filters.testId,
        label: [
          `${filters.className} - ${filters.section}`,
          filters.category || 'All categories',
          testName || 'No test selected',
        ].join(' · '),
      });
    } catch (err: any) {
      setStudents([]);
      setLoaded(null);
      notify.error(err.response?.data?.message || 'Error fetching students.');
    } finally {
      setLoading(false);
    }
  };

  const handleInputChange = (studentId: number, field: ProgressField, value: string) => {
    let next: number | '' = '';
    if (value !== '') {
      const parsed = field === 'completed_months' ? parseInt(value, 10) : parseFloat(value);
      next = Number.isNaN(parsed) ? '' : parsed;
    }
    setStudents((prev) => prev.map((s) => (s.student_id === studentId ? { ...s, [field]: next } : s)));
  };

  const handleSaveAll = async () => {
    if (!canWrite || !loaded || students.length === 0) return;

    // A row with only one of the two values is skipped by the server, so stop
    // here instead of reporting it as saved.
    const halfFilled = students.findIndex((s) => (s.completed_months === '') !== (s.completed_paras === ''));
    if (halfFilled !== -1) {
      notify.error(`Row ${halfFilled + 1}: enter both paras and months, or leave both empty.`);
      return;
    }

    setSaving(true);
    try {
      // Every row is sent in grid order so "Row N" in a server message matches S.No.
      const res = await api.post('/hifz/bulk-progress', {
        test_id: loaded.testId ? parseInt(loaded.testId, 10) : null,
        entries: students.map((s) => ({
          student_id: s.student_id,
          completed_months: s.completed_months,
          completed_paras: s.completed_paras,
        })),
      });
      const text: string = res.data?.message || 'Progress saved successfully!';
      if (/nothing to save/i.test(text)) notify.info(text);
      else notify.success(text);
    } catch (err: any) {
      notify.error(err.response?.data?.message || 'Failed to save progress.');
    } finally {
      setSaving(false);
    }
  };

  const renderInput = (student: HifzStudent, field: ProgressField, idPrefix: string, className: string) => {
    const isParas = field === 'completed_paras';
    return (
      <input
        id={`${idPrefix}-${field}-${student.student_id}`}
        type="number"
        inputMode={isParas ? 'decimal' : 'numeric'}
        step={isParas ? 0.5 : 1}
        min={0}
        max={isParas ? 30 : 120}
        value={student[field]}
        onChange={(e) => handleInputChange(student.student_id, field, e.target.value)}
        disabled={!canWrite || saving}
        aria-label={`${isParas ? 'No of paras' : 'No of months'} for ${student.student_name}`}
        className={`input text-center ${className}`}
      />
    );
  };

  const text = (value: string | number | null | undefined) =>
    value === null || value === undefined || value === '' ? '—' : value;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Hifz Progress Entry"
        subtitle={
          academicYear
            ? `Academic year ${academicYear}. Enter completed paras and months for each student.`
            : 'Enter completed paras and months for each student.'
        }
      />

      {!canWrite && (
        <Alert tone="info">You have view-only access. Progress cannot be changed.</Alert>
      )}

      {/* Filters */}
      <div className="card card-body space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="hifz-progress-class" className="label">Class</label>
            <select
              id="hifz-progress-class"
              className="select"
              value={filters.className}
              onChange={(e) => setFilters({ ...filters, className: e.target.value, section: '', testId: '' })}
            >
              <option value="">Select Class</option>
              {classes.map((c) => (
                <option key={c.id} value={c.class_name}>{c.class_name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="hifz-progress-section" className="label">Section</label>
            <select
              id="hifz-progress-section"
              className="select"
              value={filters.section}
              onChange={(e) => setFilters({ ...filters, section: e.target.value })}
              disabled={!filters.className}
            >
              <option value="">Select Section</option>
              {sections.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="hifz-progress-category" className="label">Category</label>
            <select
              id="hifz-progress-category"
              className="select"
              value={filters.category}
              onChange={(e) => setFilters({ ...filters, category: e.target.value })}
            >
              <option value="">All categories</option>
              {admissionCategories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="hifz-progress-test" className="label">Test Type (Optional)</label>
            <select
              id="hifz-progress-test"
              className="select"
              value={filters.testId}
              onChange={(e) => setFilters({ ...filters, testId: e.target.value })}
              disabled={!filters.className}
            >
              <option value="">Select Test Type</option>
              {tests.map((t) => (
                <option key={t.test_id} value={t.test_id}>{t.test_name}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex justify-end">
          <Button
            className="w-full sm:w-auto"
            onClick={fetchStudents}
            loading={loading}
            icon={<Search className="h-4 w-4" aria-hidden="true" />}
          >
            {loading ? 'Loading...' : 'Search'}
          </Button>
        </div>
      </div>

      {loading && (
        <div className="card">
          <LoadingState label="Loading students…" />
        </div>
      )}

      {!loading && loaded && students.length === 0 && (
        <div className="card">
          <EmptyState
            title="No students found"
            description={`No active students match ${loaded.label} in this academic year.`}
          />
        </div>
      )}

      {/* Student list */}
      {!loading && loaded && students.length > 0 && (
        <Card
          padded={false}
          title="Enter Progress"
          description={`${loaded.label} · ${students.length} student${students.length === 1 ? '' : 's'}`}
        >
          {/* Phones: one card per student, the two inputs side by side */}
          <ul className="divide-y divide-neutral-200 sm:hidden">
            {students.map((student, idx) => (
              <li key={student.student_id} className="px-4 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold text-neutral-900">
                      {idx + 1}. {student.student_name}
                    </p>
                    <p className="mt-0.5 break-words text-xs text-neutral-500">
                      Adm {text(student.admission_no)} · {text(student.class_name)}-{text(student.section)} · Roll {text(student.roll_number)}
                    </p>
                  </div>
                  {student.category && (
                    <Badge tone="primary" className="shrink-0">{student.category}</Badge>
                  )}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <label htmlFor={`m-completed_paras-${student.student_id}`} className="label">No of Paras</label>
                    {renderInput(student, 'completed_paras', 'm', '')}
                  </div>
                  <div className="min-w-0">
                    <label htmlFor={`m-completed_months-${student.student_id}`} className="label">No of Months</label>
                    {renderInput(student, 'completed_months', 'm', '')}
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {/* Tablet / desktop: grid */}
          <div className="hidden overflow-x-auto sm:block">
            <table className="data-table">
              <thead>
                <tr>
                  <th>S.No</th>
                  <th>Admission No</th>
                  <th>Student Name</th>
                  <th>Class</th>
                  <th>Sec</th>
                  <th>Roll</th>
                  <th>Academic Category</th>
                  <th className="text-center">No of Paras</th>
                  <th className="text-center">No of Months</th>
                </tr>
              </thead>
              <tbody>
                {students.map((student, idx) => (
                  <tr key={student.student_id}>
                    <td>{idx + 1}</td>
                    <td>{text(student.admission_no)}</td>
                    <td className="font-medium text-neutral-900">{student.student_name}</td>
                    <td>{text(student.class_name)}</td>
                    <td>{text(student.section)}</td>
                    <td>{text(student.roll_number)}</td>
                    <td>{student.category ? <Badge tone="primary">{student.category}</Badge> : '—'}</td>
                    <td>{renderInput(student, 'completed_paras', 'd', 'mx-auto h-9 w-24')}</td>
                    <td>{renderInput(student, 'completed_months', 'd', 'mx-auto h-9 w-24')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {canWrite && (
            <div className="sticky bottom-0 z-10 flex rounded-b-xl border-t border-neutral-200 bg-neutral-50 px-4 py-3 sm:justify-end sm:px-5">
              <Button
                variant="success"
                className="w-full sm:w-auto"
                onClick={handleSaveAll}
                loading={saving}
                icon={<Save className="h-4 w-4" aria-hidden="true" />}
              >
                {saving ? 'Saving...' : 'Save All'}
              </Button>
            </div>
          )}
        </Card>
      )}
    </div>
  );
};

export default HifzProgressEntry;
