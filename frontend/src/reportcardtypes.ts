// Type definitions for Student Report Card component

export interface ClassOption {
    id: number | string;
    class_name: string;
}

export interface SectionOption {
    section: string;
}
 
export interface TestOption {
    test_id: number | string;
    test_name: string;
    display_order?: number;
}

export interface StudentOption {
    id?: number | string;
    student_id?: number | string;
    name?: string;
    student_name?: string;
    roll_no?: number | string;
    father_name?: string;
    admission_no?: string;
}

export interface GradingScaleValue {
    grade: string;
    min: number;
    max: number;
}

export interface GradingScale {
    label: string;
    grades: GradingScaleValue[];
}

export interface DeeniyathDataItem {
    subject: string;
    urduSubject: string;
    totalMarks: number;
    securedMarks: number;
    classMarks: number;
    grade: string;
    color?: string;
}

export interface NonScholasticDataItem {
    subject: string;
    urduSubject?: string;
    totalMarks: number;
    securedMarks: number | string;
    grade: string;
    color?: string;
    subject_order?: number;
    percentage?: number;
}

export interface AcademicPerformanceItem {
    subject: string;
    urduSubject: string;
    totalMarks: number;
    securedMarks: number;
    percentage: number;
    grade: string;
    color: string;
}

export interface MonthlyAttendance {
    month: string;
    total: number;
    present: number;
    absent: number;
}

export interface AttendanceSummary {
    presentCount: number;
    presentPercentage: number;
    absentCount: number;
    absentPercentage: number;
    totalCount: number;
}

export interface Attendance {
    monthly: MonthlyAttendance[];
    summary: AttendanceSummary;
}

export interface StudentDetails {
    studentName: string;
    fathersName: string;
    classSection: string;
    groupRollNo: string;
    branchName: string;
    academicYear: string;
}

export interface AcademicHistoryRecord {
    academic_year: string;
    class: string;
    section: string;
    roll_number?: number | string;
    is_promoted: number | boolean;
    promoted_date?: string;
    enrolled_date?: string;
}

export interface HistoricalSubject {
    subject: string;
    subjectUrdu?: string;
    type: string;
    maxMarks: number;
    securedMarks: number;
    percentage: number;
    isAbsent: boolean;
}

export interface HistoricalTest {
    testName: string;
    subjects: HistoricalSubject[];
    totalMarks: number;
    securedMarks: number;
    overallPercentage?: number;
}

export interface HistoricalPerformance {
    academicYear: string;
    class: string;
    section: string;
    rollNumber?: number | string;
    isPromoted?: boolean;
    promotedDate?: string;
    enrolledDate?: string;
    tests: HistoricalTest[];
    attendance?: {
        total: number;
        present: number;
        absent: number;
        percentage: number;
    };
}

export interface HifzTargetPoint {
    month: number;
    targetParas?: number;
    actualParas?: number;
}

export interface ProgressReportData {
    reportTitle: string;
    student: StudentDetails;
    gradingScales: GradingScale[];
    DeeniyathData: DeeniyathDataItem[];
    academicPerformance: AcademicPerformanceItem[];
    nonScholasticData?: NonScholasticDataItem[];
    /** One section per category the school created itself */
    customCategoryData?: { category: string; rows: NonScholasticDataItem[] }[];
    attendance: Attendance;
    DeeniyathTargetLevel: any[];
    /** Hifz category subjects (schools with Hifz switched on). Same shape as Deeniyath rows. */
    hifzData?: DeeniyathDataItem[];
    /** Hifz progress graph: expected vs actual paras by month. */
    hifzTargetLevel?: HifzTargetPoint[];
    /** The student's target level (name, months and paras), when the school has Hifz on. */
    hifzTarget?: { name: string; totalMonths?: number; totalParas?: number } | null;
    teacherRemark: string;
    academicHistory: AcademicHistoryRecord[];
    historicalPerformance: HistoricalPerformance[];
}
