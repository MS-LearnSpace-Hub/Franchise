import React, { useState, useEffect } from 'react';
import api from '../api';
import {
  ClassOption,
  SectionOption,
  TestOption,
  StudentOption,
  ProgressReportData,
  AcademicHistoryRecord, 
  HistoricalPerformance
} from '../reportcardtypes';
import ReportCard from './ReportCard';
import HifzReportCard from './HifzReportCard';
import { Filter, RotateCcw, FileText, Printer, Info } from 'lucide-react';
import { Alert, EmptyState, LoadingState } from '../ui';

// Import the reusable component

// API_BASE_URL is now handled by the api instance

interface StudentReportCardProps {
  /**
   * Which report card template to print.
   *  - 'standard' (default): the Academics report card, used by every school.
   *  - 'hifz': the Hifz report card, opened only from the Hifz Academic module.
   * The two are separate templates and are never mixed.
   */
  template?: 'standard' | 'hifz';
}

const StudentReportCard: React.FC<StudentReportCardProps> = ({ template = 'standard' }) => {
  const Card = template === 'hifz' ? HifzReportCard : ReportCard;
  // ============== PRINT STYLES ==============
  React.useEffect(() => {
    // Add print-specific styles
    const style = document.createElement('style');
    style.id = 'student-report-print-styles';
    style.textContent = `
  @media print {
    @page {
      margin: 8mm;
      size: A4;
    }

    /* ── 1. Kill the Dashboard layout scrollbar (the culprit) ── */
    .flex.h-screen.overflow-hidden,
    .flex.flex-col.flex-1.overflow-y-auto,
    .flex.flex-col.flex-1.overflow-x-hidden {
      overflow: visible !important;
      height: auto !important;
    }

    /* ── 2. Reset html/body ── */
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      height: auto !important;
      width: 100% !important;
      overflow: visible !important;
      background: white !important;
    }

    /* ── 3. Kill ALL scrollbars from every element ── */
    * {
      scrollbar-width: none !important;
    }
    *::-webkit-scrollbar {
      display: none !important;
      width: 0 !important;
      height: 0 !important;
    }

    /* ── 4. Hide UI chrome ── */
    .no-print,
    aside,
    nav,
    header,
    .sidebar {
      display: none !important;
    }

    /* ── 5. Main content area ── */
    main.flex-1 {
      overflow: visible !important;
      height: auto !important;
      padding: 0 !important;
    }

    /* ── 6. Student reports wrapper ── */
    .student-reports-wrapper {
      padding: 0 !important;
      margin: 0 !important;
      overflow: visible !important;
      height: auto !important;
      width: 100% !important;
    }

    /* ── 7. Report card container ── */
    .report-card-container {
      width: 100% !important;
      margin: 0 !important;
      padding: 0 !important;
      box-shadow: none !important;
      border: 1px solid #1e3a5f !important;
      zoom: 0.9 !important;
      display: block !important;
      overflow: visible !important;
    }

    /* ── 8. Page breaks — NOT after last report ── */
    .report-card-container:not(:last-child) {
      page-break-after: always !important;
      break-after: page !important;
    }
    .report-card-container:last-child {
      page-break-after: avoid !important;
      break-after: avoid !important;
    }

    /* ── 9. Prevent content cutting inside rows ── */
    .report-card-container table {
      page-break-inside: auto !important;
    }
    .report-card-container tr {
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }

    /* ── 10. Hide recharts tooltip ── */
    .recharts-tooltip-wrapper {
      display: none !important;
      visibility: hidden !important;
    }

    /* ── 11. SVG / images ── */
    svg, img {
      max-width: 100% !important;
      overflow: visible !important;
      display: block !important;
    }

    /* ── 12. All reports container ── */
    .all-reports-container {
      overflow: visible !important;
      width: 100% !important;
      height: auto !important;
    }
  }
`;
    document.head.appendChild(style);

    return () => {
      const existingStyle = document.getElementById('student-report-print-styles');
      if (existingStyle) {
        existingStyle.remove();
      }
    };
  }, []);

  // ============== CONTEXT STATE (from localStorage like MarksEntry) ==============
  const [academicYear, setAcademicYear] = useState<string>("");
  const [branches, setBranches] = useState<any[]>([]);
  const [selectedBranch, setSelectedBranch] = useState<string>("");

  // ============== DROPDOWN OPTIONS STATE ==============
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [sections, setSections] = useState<string[]>([]);
  const [tests, setTests] = useState<TestOption[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);

  // ============== SELECTED VALUES STATE ==============
  const [selectedClass, setSelectedClass] = useState<string>("");
  const [selectedSection, setSelectedSection] = useState<string>("");
  const [selectedTestId, setSelectedTestId] = useState<string>("");
  const [selectedStudentId, setSelectedStudentId] = useState<string>("");
  const [selectAllStudents, setSelectAllStudents] = useState<boolean>(false);

  // ============== LOADING STATES ==============
  const [loadingClasses, setLoadingClasses] = useState<boolean>(false);
  const [loadingSections, setLoadingSections] = useState<boolean>(false);
  const [loadingTests, setLoadingTests] = useState<boolean>(false);
  const [loadingStudents, setLoadingStudents] = useState<boolean>(false);
  const [loadingReport, setLoadingReport] = useState<boolean>(false);
  const [loadingAllReports, setLoadingAllReports] = useState<boolean>(false);

  // ============== MESSAGE STATE ==============
  const [message, setMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null);

  // ============== REPORT DATA STATE ==============
  const [data, setData] = useState<ProgressReportData | null>(null);
  const [allStudentsData, setAllStudentsData] = useState<ProgressReportData[]>([]);

  // ============== PRINT HANDLER ==============
  const handlePrint = () => {
    window.print();
  };

  // ============== GET ALL STUDENTS REPORTS HANDLER ==============
  const handleGetAllStudentsReports = async () => {
    if (!selectedTestId || students.length === 0) {
      setMessage({ type: 'error', text: 'Please select Test and ensure students are loaded' });
      return;
    }

    setLoadingAllReports(true);
    setMessage(null);
    const reportsData: ProgressReportData[] = [];

    try {
      // Fetch reports for all students
      for (const student of students) {
        const studentId = student.student_id || student.id;
        const response = await api.get('/report/student', {
          params: {
            student_id: studentId,
            test_id: selectedTestId,
            academic_year: academicYear,
            branch: selectedBranch,
            class_id: selectedClass,
            section: selectedSection
          }
        });
        reportsData.push(response.data);
      }

      setAllStudentsData(reportsData);
      setMessage({ type: 'success', text: `Successfully loaded ${reportsData.length} student reports! You can now print.` });

    } catch (err: any) {
      console.error('Error fetching all student reports:', err);
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to load all student reports' });
    } finally {
      setLoadingAllReports(false);
    }
  };

  // ============== INITIALIZATION ==============
  useEffect(() => {
    const storedYear = localStorage.getItem("academicYear") || "";
    const userStr = localStorage.getItem("user");
    let storedBranch = "All";

    if (userStr) {
      try {
        const selected = localStorage.getItem("currentBranch");
        if (selected && selected !== "All Locations") {
            storedBranch = selected;
        }
      } catch (e) {
        console.error("Error parsing user", e);
      }
    }

    setAcademicYear(storedYear);
    setSelectedBranch(storedBranch);
    setBranches([{ branch_name: storedBranch, branch_code: storedBranch }]);
  }, []);

  // ============== FETCH CLASSES ==============
  useEffect(() => {
    if (!selectedBranch) return;

    setLoadingClasses(true);
    api.get('/classes', {
      params: { branch: selectedBranch }
    })
      .then(res => {
        const classData = res.data.classes || res.data || [];
        setClasses(classData);
      })
      .catch(err => {
        console.error('Error fetching classes:', err);
        setMessage({ type: 'error', text: 'Failed to load classes' });
      })
      .finally(() => setLoadingClasses(false));
  }, [selectedBranch]);

  // ============== FETCH SECTIONS ==============
  useEffect(() => {
    const clsObj = classes.find(c => String(c.id) === selectedClass);
    if (!clsObj) {
      setSections([]);
      setSelectedSection('');
      return;
    }

    setLoadingSections(true);
    api.get('/sections', {
      params: { class: clsObj.class_name }
    })
      .then(res => {
        const sectionData = res.data.sections || res.data || [];
        setSections(sectionData);
      })
      .catch(err => {
        console.error('Error fetching sections:', err);
        setSections([]);
      })
      .finally(() => setLoadingSections(false));
  }, [selectedClass, classes]);

  // ============== FETCH TESTS ==============
  useEffect(() => {
    if (!selectedClass || !academicYear) {
      setTests([]);
      setSelectedTestId('');
      return;
    }

    setLoadingTests(true);
    api.get('/class-tests/list', {
      params: {
        academic_year: academicYear,
        branch: selectedBranch,
        class_id: selectedClass
      }
    })
      .then(res => {
        const testData = res.data || [];
        setTests(testData);
      })
      .catch(err => {
        console.error('Error fetching tests:', err);
        setTests([]);
      })
      .finally(() => setLoadingTests(false));
  }, [selectedClass, academicYear, selectedBranch]);

  // ============== FETCH STUDENTS ==============
  useEffect(() => {
    if (!selectedClass || !selectedSection) {
      setStudents([]);
      setSelectedStudentId('');
      return;
    }

    const clsObj = classes.find(c => String(c.id) === selectedClass);
    if (!clsObj) return;

    setLoadingStudents(true);
    api.get('/students', {
      params: {
        branch: selectedBranch,
        class: clsObj.class_name,
        section: selectedSection,
        academic_year: academicYear
      }
    })
      .then(res => {
        const studentData = res.data.students || res.data || [];
        setStudents(studentData);
      })
      .catch(err => {
        console.error('Error fetching students:', err);
        setStudents([]);
      })
      .finally(() => setLoadingStudents(false));
  }, [selectedClass, selectedSection, selectedBranch, academicYear, classes]);

  // ============== FETCH REPORT DATA ==============
  const handleGetReport = () => {
    if (!selectedStudentId || !selectedTestId) {
      setMessage({ type: 'error', text: 'Please select Test and Student' });
      return;
    }

    setLoadingReport(true);
    setMessage(null);
    setData(null);

    api.get('/report/student', {
      params: {
        student_id: selectedStudentId,
        test_id: selectedTestId,
        academic_year: academicYear,
        branch: selectedBranch,
        class_id: selectedClass,
        section: selectedSection
      }
    })
      .then(res => {
        setData(res.data);
        setMessage({ type: 'success', text: 'Report loaded successfully!' });
      })
      .catch(err => {
        console.error('Error fetching report:', err);
        setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to load report' });
      })
      .finally(() => setLoadingReport(false));
  };

  // ============== HANDLE DROPDOWN CHANGES ==============
  const handleBranchChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedBranch(e.target.value);
    setSelectedClass('');
    setSelectedSection('');
    setSelectedTestId('');
    setSelectedStudentId('');
    setData(null);
  };

  const handleClassChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedClass(e.target.value);
    setSelectedSection('');
    setSelectedTestId('');
    setSelectedStudentId('');
    setData(null);
  };

  const handleSectionChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedSection(e.target.value);
    setSelectedStudentId('');
    setData(null);
  };

  const handleTestChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedTestId(e.target.value);
    setData(null);
  };

  const handleStudentChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedStudentId(e.target.value);
    setData(null);
  };

  // ============== RESET FILTERS ==============
  const handleReset = () => {
    setSelectedClass('');
    setSelectedSection('');
    setSelectedTestId('');
    setSelectedStudentId('');
    setSections([]);
    setTests([]);
    setStudents([]);
    setData(null);
    setMessage(null);
  };

  // ============== RENDER FILTER SECTION ==============
  const selectSpinner = (
    <span className="pointer-events-none absolute right-8 top-1/2 flex -translate-y-1/2 text-primary-600">
      <span className="spinner" aria-hidden="true" />
    </span>
  );

  const renderFilterSection = () => (
    <div className="card mb-4">
      <div className="card-header flex-row items-center justify-between">
        <h3 className="section-title flex items-center gap-2">
          <Filter className="h-4 w-4 text-neutral-500" aria-hidden="true" />
          Select Report Filters
        </h3>
        <button
          type="button"
          onClick={handleReset}
          className="btn btn-ghost btn-sm"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          Reset
        </button>
      </div>

      <div className="card-body space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
          {/* Branch */}
          <div>
            <label htmlFor="src-branch" className="label label-required">
              Branch
            </label>
            <select
              id="src-branch"
              value={selectedBranch}
              onChange={handleBranchChange}
              disabled={branches.length <= 1}
              className="select"
            >
              {branches.map(b => (
                <option key={b.branch_code} value={b.branch_code}>{b.branch_name}</option>
              ))}
            </select>
          </div>

          {/* Class */}
          <div>
            <label htmlFor="src-class" className="label label-required">
              Class
            </label>
            <div className="relative">
              <select
                id="src-class"
                value={selectedClass}
                onChange={handleClassChange}
                disabled={loadingClasses}
                className="select"
              >
                <option value="">
                  {loadingClasses ? 'Loading...' : 'Select Class'}
                </option>
                {classes.map(c => (
                  <option key={c.id} value={c.id}>{c.class_name}</option>
                ))}
              </select>
              {loadingClasses && selectSpinner}
            </div>
          </div>

          {/* Section */}
          <div>
            <label htmlFor="src-section" className="label label-required">
              Section
            </label>
            <div className="relative">
              <select
                id="src-section"
                value={selectedSection}
                onChange={handleSectionChange}
                disabled={!selectedClass || loadingSections}
                className="select"
              >
                <option value="">
                  {!selectedClass ? 'Select Class First' : loadingSections ? 'Loading...' : 'Select Section'}
                </option>
                {sections.map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              {loadingSections && selectSpinner}
            </div>
          </div>

          {/* Test */}
          <div>
            <label htmlFor="src-test" className="label label-required">
              Test/Exam
            </label>
            <div className="relative">
              <select
                id="src-test"
                value={selectedTestId}
                onChange={handleTestChange}
                disabled={!selectedClass || loadingTests}
                className="select"
              >
                <option value="">
                  {!selectedClass ? 'Select Class First' : loadingTests ? 'Loading...' : 'Select Test'}
                </option>
                {tests.map(t => (
                  <option key={t.test_id} value={t.test_id}>{t.test_name}</option>
                ))}
              </select>
              {loadingTests && selectSpinner}
            </div>
          </div>

          {/* Student */}
          <div>
            <label htmlFor="src-student" className="label label-required">
              Student
            </label>
            <div className="space-y-2">
              <div className="relative">
                <select
                  id="src-student"
                  value={selectAllStudents ? "all" : selectedStudentId}
                  onChange={handleStudentChange}
                  disabled={!selectedSection || loadingStudents || selectAllStudents}
                  className="select"
                >
                  <option value="">
                    {!selectedSection
                      ? 'Select Section First'
                      : loadingStudents
                        ? 'Loading...'
                        : `Select Student (${students.length})`}
                  </option>
                  {students.map(s => (
                    <option key={s.student_id || s.id} value={s.student_id || s.id}>
                      {s.roll_number} - {s.name || s.student_name}
                    </option>
                  ))}
                </select>
                {loadingStudents && selectSpinner}
              </div>
              {students.length > 0 && (
                <label className="flex min-h-[2rem] cursor-pointer items-center gap-2 text-sm text-neutral-700">
                  <input
                    type="checkbox"
                    checked={selectAllStudents}
                    onChange={(e) => {
                      setSelectAllStudents(e.target.checked);
                      if (e.target.checked) {
                        setSelectedStudentId('');
                        setData(null);
                      }
                    }}
                  />
                  <span className="font-medium">Select All Students ({students.length})</span>
                </label>
              )}
            </div>
          </div>
        </div>

        {/* Get Report Button */}
        <div className="flex flex-col gap-3 border-t border-neutral-200 pt-4 sm:flex-row sm:flex-wrap sm:items-center">
          {!selectAllStudents ? (
            <button
              type="button"
              onClick={handleGetReport}
              disabled={loadingReport || !selectedTestId || !selectedStudentId}
              className="btn btn-primary w-full sm:w-auto"
            >
              {loadingReport ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  Loading Report...
                </>
              ) : (
                <>
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  Get Report
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleGetAllStudentsReports}
              disabled={loadingAllReports || !selectedTestId || students.length === 0}
              className="btn btn-primary w-full sm:w-auto"
            >
              {loadingAllReports ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  Loading {students.length} Reports...
                </>
              ) : (
                <>
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  Get Reports ({students.length})
                </>
              )}
            </button>
          )}

          {/* Print Button (shown when reports are loaded) */}
          {(data || allStudentsData.length > 0) && (
            <button
              type="button"
              onClick={handlePrint}
              className="btn btn-secondary w-full sm:w-auto"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              {allStudentsData.length > 0 ? `Print All Reports (${allStudentsData.length})` : 'Print Report'}
            </button>
          )}

          {/* Selection Tags */}
          {(selectedClass || selectedSection || selectedTestId || selectedStudentId || selectAllStudents) && (
            <div className="flex min-w-0 flex-wrap gap-2">
              {selectedClass && (
                <span className="badge badge-primary">
                  Class: {classes.find(c => String(c.id) === selectedClass)?.class_name}
                </span>
              )}
              {selectedSection && (
                <span className="badge badge-primary">
                  Section: {selectedSection}
                </span>
              )}
              {selectedTestId && (
                <span className="badge badge-neutral max-w-full whitespace-normal">
                  Test: {tests.find(t => String(t.test_id) === selectedTestId)?.test_name}
                </span>
              )}
              {selectAllStudents && (
                <span className="badge badge-neutral">
                  All Students ({students.length})
                </span>
              )}
              {selectedStudentId && !selectAllStudents && (
                <span className="badge badge-neutral max-w-full whitespace-normal">
                  Student: {students.find(s => String(s.student_id || s.id) === selectedStudentId)?.name ||
                    students.find(s => String(s.student_id || s.id) === selectedStudentId)?.student_name}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  // ============== RENDER EMPTY STATE ==============
  const renderEmptyState = () => (
    <div className="card border-dashed">
      <EmptyState
        icon={<FileText className="h-6 w-6" />}
        title="No Report Selected"
        description={'Please select Class, Section, Test, and Student from the filters above, then click "Get Report" to view the progress report.'}
        action={
          <span className="inline-flex items-center gap-2 text-sm text-primary-700">
            <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Tip: All filters are required to generate the report</span>
          </span>
        }
      />
    </div>
  );

  // ============== RENDER LOADING STATE ==============
  const renderLoadingState = () => (
    <div className="card">
      <LoadingState label="Loading Report Data..." />
      <p className="-mt-8 pb-8 text-center text-sm text-neutral-500">Please wait while we fetch the student report</p>
    </div>
  );

  // ============== RENDER HISTORICAL PERFORMANCE ==============
  const renderHistoricalPerformance = () => {
    if (!data?.historicalPerformance || data.historicalPerformance.length <= 1) return null;

    const previousYears = data.historicalPerformance.filter(
      (hp: HistoricalPerformance) => hp.academicYear !== data.student.academicYear
    );

    if (previousYears.length === 0) return null;

    return (
      <div className="mb-4 no-print">
        <div className="card overflow-hidden">
          <div className="card-header">
            <h3 className="section-title">Previous Year Performance</h3>
          </div>
          <div className="card-body">
            <div className="space-y-4">
              {previousYears.map((yearData: HistoricalPerformance, idx: number) => (
                <div key={idx} className="overflow-hidden rounded-lg border border-neutral-200">
                  <div className="flex items-center justify-between bg-neutral-50 px-4 py-2">
                    <span className="text-sm font-semibold text-neutral-800">
                      {yearData.academicYear} - Class {yearData.class} {yearData.section}
                    </span>
                  </div>
                  <div className="p-3">
                    {yearData.tests.map((test, tIdx: number) => (
                      <div key={tIdx} className="mb-3 last:mb-0">
                        <h5 className="mb-2 text-sm font-medium text-primary-700">{test.testName}</h5>
                        <div className="grid grid-cols-1 gap-2 xs:grid-cols-2 md:grid-cols-4">
                          {test.subjects.map((subj, sIdx: number) => (
                            <div key={sIdx} className={`flex items-center justify-between gap-2 rounded p-2 text-xs
                              ${subj.isAbsent ? 'bg-danger-50 text-danger-700' : 'bg-accent-50 text-accent-700'}`}>
                              <span className="min-w-0 break-words font-medium">{subj.subject}</span>
                              <span className="shrink-0 tabular-nums">
                                {subj.isAbsent ? 'AB' : `${subj.securedMarks}/${subj.maxMarks}`}
                              </span>
                            </div>
                          ))}
                        </div>
                        <div className="mt-2 text-right text-sm">
                          <span className="font-medium">Total: </span>
                          <span className="text-primary-700">
                            {test.securedMarks}/{test.totalMarks}
                            ({test.totalMarks > 0 ? Math.round((test.securedMarks / test.totalMarks) * 100) : 0}%)
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  };

  // ============== MAIN RENDER ==============
  return (
    <div className="student-reports-wrapper">
      <div className="no-print mb-4">
        <h2 className="text-lg font-semibold tracking-tight text-neutral-900">Student Progress Report</h2>
        <p className="page-subtitle">Pick a class, section, test and student to view or print the report card.</p>
      </div>

      {/* Filter Section */}
      <div className="no-print">
        {renderFilterSection()}
      </div>

      {/* Message Display */}
      {message && (
        <Alert tone={message.type === 'error' ? 'danger' : 'success'} className="no-print mb-4">
          {message.text}
        </Alert>
      )}

      {/* Report Card Container */}
      {loadingReport || loadingAllReports ? (
        renderLoadingState()
      ) : !data && allStudentsData.length === 0 ? (
        renderEmptyState()
      ) : (
        /* On screens narrower than the document, the preview scrolls sideways instead of
           being squeezed; the min-width is screen-only so print output is unchanged. */
        <div className="all-reports-container overflow-x-auto [@media_screen_and_(max-width:767px)]:[&>.report-card-container]:min-w-[760px]">
          {/* Historical Performance (only for single student) */}
          {data && renderHistoricalPerformance()}

          {/* Render single student report */}
          {data && (
            <Card data={data} />
          )}

          {/* Render all students reports */}
          {allStudentsData.length > 0 && allStudentsData.map((studentData, index) => (
            <Card key={index} data={studentData} />
          ))}
        </div>
      )}
    </div>
  );
};

export default StudentReportCard;
