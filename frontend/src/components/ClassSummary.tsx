import * as XLSX from 'xlsx';
import React, { useState, useEffect } from 'react';
import api from '../api';
  import { SearchIcon } from './icons'; 
import CreateStudent from './CreateStudent';
import { EmptyState, LoadingState } from '../ui';

// ---------------------------------------------------------------------------
// Types
// -------------------------------------- -----      --------------------------------
interface SectionStats {
    name: string;
    count: number;
}

interface ClassStats {
    name: string;
    count: number;
    sections: SectionStats[];
}

interface SummaryStats {
    total: number;
    by_status: { [key: string]: number };
}

interface SummaryResponse {
    stats: SummaryStats;
    structure: ClassStats[];
}

interface StudentMinimal {
    name: string;
    admNo: string;
    rollNo: number;
    class: string;
    section: string;
    father: string; // FatherName
    fatherMobile: string;
    status: string;
    id: number;
    student_id: number;
    gender?: string;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
const ClassSummary: React.FC<{ onBack: () => void }> = ({ onBack }) => {

    // State
    const [summary, setSummary] = useState<SummaryResponse | null>(null);
    const [loading, setLoading] = useState(false);

    // Filters
    const [statusFilter, setStatusFilter] = useState('All'); // All, Active, Inactive, TC
    const [selectedClass, setSelectedClass] = useState<string | null>(null); // Class Name
    const [selectedSection, setSelectedSection] = useState<string | null>(null); // Section Name

    // Students List
    const [students, setStudents] = useState<StudentMinimal[]>([]);
    const [studentLoading, setStudentLoading] = useState(false);
    const [search, setSearch] = useState('');

    // Additional UI State
    const [viewMode, setViewMode] = useState<'summary' | 'create'>('summary');

    // Calculate Gender Stats
    const totalMales = students.filter(s => s.gender === 'Male').length;
    const totalFemales = students.filter(s => s.gender === 'Female').length;

    const exportToExcel = () => {
        const dataToExport = students.map((s, index) => ({
            "S.No": index + 1,
            "Roll No": s.rollNo,
            "Admission No": s.admNo,
            "Name": s.name,
            "Gender": s.gender,
            "Class": s.class,
            "Section": s.section,
            "Father Name": s.father,
            "Phone Number": s.fatherMobile,
            "Status": s.status
        }));

        const ws = XLSX.utils.json_to_sheet(dataToExport);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Class Summary");
        XLSX.writeFile(wb, `ClassSummary_${selectedClass || 'All'}_${selectedSection || 'All'}.xlsx`);
    };

    const handlePrint = () => {
        window.print();
    };

    // Initial Load
    useEffect(() => {
        fetchSummary();
    }, []);

    // Fetch Students when filters change
    useEffect(() => {
        if (selectedClass) {
            fetchStudents();
        } else {
            setStudents([]);
        }
    }, [selectedClass, selectedSection, statusFilter, search]);

    const fetchSummary = async () => {
        try {
            setLoading(true);
            const globalBranch = localStorage.getItem('currentBranch');
            const res = await api.get('/students/summary', {
                headers: { 'X-Branch': globalBranch || 'All' }
            });
            setSummary(res.data);

            // Auto-select first class if available
            if (res.data.structure && res.data.structure.length > 0) {
                // setSelectedClass(res.data.structure[0].name); 
                // Dont auto select, let user choose? 
                // The UI screenshot shows "All" selected in left dropdown, and a class "6 HK 2" selected.
            }
        } catch (e) {
            console.error("Failed to fetch summary", e);
        } finally {
            setLoading(false);
        }
    };

    const fetchStudents = async () => {
        try {
            setStudentLoading(true);
            const globalBranch = localStorage.getItem('currentBranch');
            const res = await api.get('/students', {
                params: {
                    class: selectedClass,
                    section: selectedSection,
                    search: search,
                    include_inactive: 'true', // We filter on frontend or backend? Using backend filter.
                    // But wait, our backend /students endpoint filters by status=Active unless include_inactive=true.
                    // If we want specific status (like "Inactive"), we need to handle that.
                    // The backend currently supports include_inactive=true (shows all) or false (Active only).
                    // It does NOT support status="Inactive".
                    // I might need to filter client side or update backend. 
                    // For now, I'll fetch 'include_inactive=true' and filter client side if status is not 'All' or 'Active'.
                },
                headers: { 'X-Branch': globalBranch || 'All' }
            });

            let data = res.data.students || [];

            // Client-side filtering for strict status (since backend is loose)
            if (statusFilter !== 'All') {
                data = data.filter((s: any) => s.status === statusFilter);
            }

            setStudents(data);

        } catch (e) {
            console.error("Failed to fetch students", e);
        } finally {
            setStudentLoading(false);
        }
    };

    // Helper to get selected class object
    const selectedClassObject = summary?.structure.find(c => c.name === selectedClass);

    // Helper to get total count for displayed section or class
    // If section selected -> section count
    // Else if class selected -> class count
    // Else -> total count
    const recordCount = students.length;

    const renderLeftSidebar = () => {
        if (!summary) return <div className="card"><LoadingState label="Loading inputs..." /></div>;

        const filters = ['All', 'Active', 'Inactive', 'TC'];

        const statusRow = (active: boolean) =>
            `flex w-full items-center justify-between px-3 py-2 text-left text-sm ${active
                ? 'bg-primary-600 font-semibold text-white'
                : 'bg-white text-neutral-700 hover:bg-neutral-50'}`;

        return (
            <div className="card flex flex-col overflow-hidden print:hidden">
                {/* Status Dropdown / List */}
                <div className="space-y-2 border-b border-neutral-200 p-3">
                    {/* Dropdown for Status */}
                    <div>
                        <label htmlFor="class-summary-status" className="label">Status</label>
                        <select
                            id="class-summary-status"
                            className="select"
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                        >
                            {filters.map(f => <option key={f} value={f}>{f}</option>)}
                        </select>
                    </div>

                    {/* Status Summary List */}
                    <div className="overflow-hidden rounded-md border border-neutral-200 divide-y divide-neutral-200">
                        <button
                            type="button"
                            className={statusRow(statusFilter === 'All')}
                            aria-pressed={statusFilter === 'All'}
                            onClick={() => setStatusFilter('All')}
                        >
                            <span>All</span>
                            <span className="font-semibold tabular-nums">{summary.stats.total}</span>
                        </button>
                        <button type="button" className={statusRow(statusFilter === 'Active')} aria-pressed={statusFilter === 'Active'} onClick={() => setStatusFilter('Active')}>
                            <span>Active</span>
                            <span className="tabular-nums">{summary.stats.by_status['Active'] || 0}</span>
                        </button>
                        <button type="button" className={statusRow(statusFilter === 'Inactive')} aria-pressed={statusFilter === 'Inactive'} onClick={() => setStatusFilter('Inactive')}>
                            <span>Inactive</span>
                            <span className="tabular-nums">{summary.stats.by_status['Inactive'] || 0}</span>
                        </button>
                        <button type="button" className={statusRow(statusFilter === 'TC')} aria-pressed={statusFilter === 'TC'} onClick={() => setStatusFilter('TC')}>
                            <span>TC</span>
                            <span className="tabular-nums">{summary.stats.by_status['TC'] || 0}</span>
                        </button>
                    </div>
                </div>

                {/* Class List Header */}
                <div className="eyebrow flex justify-between border-b border-neutral-200 bg-neutral-50 px-3 py-2">
                    <span>Class</span>
                    <span>Total</span>
                </div>

                {/* Class List */}
                <ul className="max-h-60 divide-y divide-neutral-100 overflow-y-auto lg:max-h-[calc(100dvh-30rem)] lg:min-h-[12rem]">
                    {summary.structure.map(c => (
                        <li key={c.name}>
                            <button
                                type="button"
                                aria-pressed={selectedClass === c.name}
                                onClick={() => { setSelectedClass(c.name); setSelectedSection(null); }}
                                className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm ${selectedClass === c.name ? 'bg-primary-50 text-primary-700' : 'text-neutral-700 hover:bg-neutral-50'}`}
                            >
                                <span className="min-w-0 break-words font-medium">{c.name}</span>
                                <span className="font-semibold tabular-nums text-primary-700">{c.count}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            </div>
        );
    };

    const renderMiddleSidebar = () => {
        if (!selectedClass || !selectedClassObject) return (
            <div className="card flex min-h-[4rem] items-center justify-center p-4 text-center text-sm text-neutral-400 print:hidden">
                <span>Select Class</span>
            </div>
        );

        return (
            <div className="card flex flex-col overflow-hidden print:hidden">
                <div className="flex items-center justify-between border-b border-neutral-200 px-3 py-2">
                    <div className="flex items-center gap-2 text-neutral-900">
                        <svg className="w-5 h-5 text-accent-600" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                        <span className="section-title">Section</span>
                    </div>

                    {/* Refresh Icon */}
                    <button type="button" className="btn-icon" title="Refresh" aria-label="Refresh">
                        <svg className="w-4 h-4" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                    </button>
                </div>

                {/* Total */}
                <div className="eyebrow flex justify-between border-b border-neutral-200 bg-neutral-50 px-3 py-2">
                    <span>Total</span>
                    <span>{selectedClassObject.count}</span>
                </div>

                <ul className="max-h-60 divide-y divide-neutral-100 overflow-y-auto lg:max-h-[calc(100dvh-18rem)]">
                    <li>
                        <button
                            type="button"
                            aria-pressed={selectedSection === null}
                            onClick={() => setSelectedSection(null)}
                            className={`flex w-full items-center justify-between gap-2 border-l-4 px-3 py-2.5 text-left text-sm ${selectedSection === null ? 'border-accent-500 bg-accent-50' : 'border-transparent hover:bg-neutral-50'}`}
                        >
                            <span className="font-medium text-neutral-700">All</span>
                            <span className="tabular-nums text-neutral-600">{selectedClassObject.count}</span>
                        </button>
                    </li>
                    {selectedClassObject.sections.map(s => (
                        <li key={s.name}>
                            <button
                                type="button"
                                aria-pressed={selectedSection === s.name}
                                onClick={() => setSelectedSection(s.name)}
                                className={`flex w-full items-center justify-between gap-2 border-l-4 px-3 py-2.5 text-left text-sm ${selectedSection === s.name ? 'border-accent-500 bg-accent-50' : 'border-transparent hover:bg-neutral-50'}`}
                            >
                                <span className="min-w-0 break-words font-semibold text-neutral-700">{s.name}</span>
                                <span className="font-semibold tabular-nums text-primary-700">{s.count}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            </div>
        );
    };

    // Pagination placeholder (Functional in logic but not connected to backend for now)
    const renderPagination = () => (
        <div className="flex items-center gap-1">
            <button className="p-1 w-8 h-8 flex items-center justify-center bg-green-500 text-white rounded hover:bg-green-600 font-bold text-xs" title="First">«</button>
            <button className="p-1 w-8 h-8 flex items-center justify-center bg-orange-400 text-white rounded hover:bg-orange-500 font-bold text-xs" title="Prev">‹ 1</button>
            <div className="flex items-center justify-center w-8 h-8 bg-yellow-100 text-yellow-700 rounded-full text-xs font-bold border border-yellow-300">10</div>
            <button className="p-1 w-8 h-8 flex items-center justify-center bg-green-500 text-white rounded hover:bg-green-600 font-bold text-xs" title="Next">N</button>
            <button className="p-1 w-8 h-8 flex items-center justify-center bg-orange-300 text-white rounded hover:bg-orange-400 font-bold text-xs" title="PerPage">10</button>
        </div>
    );

    const renderStudentList = () => {
        if (viewMode === 'create') {
            return (
                <div className="card card-body">
                    <button type="button" onClick={() => setViewMode('summary')} className="btn btn-link mb-4">← Back to List</button>
                    <CreateStudent mode="create" onSave={() => { setViewMode('summary'); fetchStudents(); fetchSummary(); }} onCancel={() => setViewMode('summary')} />
                </div>
            )
        }

        return (
            <div className="flex flex-col gap-4 print:h-auto print:block">

                {/* Main Content Card */}
                <div className="card flex flex-col overflow-hidden print:border-0 print:shadow-none print:h-auto">
                    {/* Sub Header */}
                    <div className="p-3 bg-neutral-50 border-b border-neutral-200 flex justify-between items-center flex-wrap gap-2 print:bg-white print:border-none">
                        <div className="font-bold text-gray-800 text-lg flex items-center gap-2">
                            {selectedClass || "All Classes"} {selectedSection || ""}
                            <span className="text-gray-500 font-normal text-base ml-2">Records : {recordCount}</span>
                        </div>

                        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto print:hidden">
                            {/* Gender Stats instead of Pagination */}
                            <div className="flex items-center gap-2">
                                <span className="badge badge-primary">
                                    Males: {totalMales}
                                </span>
                                <span className="badge badge-warning">
                                    Females: {totalFemales}
                                </span>
                            </div>

                            <div className="ml-auto flex items-center gap-1 sm:ml-2">
                                <button type="button" title="Excel" aria-label="Export to Excel" onClick={exportToExcel} className="btn-icon text-accent-700"><svg className="w-5 h-5" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg></button>
                                <button type="button" title="PDF" aria-label="Print or save as PDF" onClick={handlePrint} className="btn-icon text-danger-600"><svg className="w-5 h-5" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" /></svg></button>
                            </div>

                            <div className="relative w-full sm:w-48">
                                <input
                                    className="input"
                                    aria-label="Search students"
                                    placeholder="Search"
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                />
                            </div>
                        </div>
                    </div>

                    {/* Table */}
                    <div className="flex-1 overflow-auto print:overflow-visible">
                        <table className="min-w-full text-sm divide-y divide-gray-200">
                            <thead className="bg-gray-50 text-gray-500 font-semibold print:bg-white print:border-b-2 print:border-black">
                                <tr>
                                    <th className="px-4 py-3 text-left w-12 text-gray-700">#</th>
                                    <th className="px-4 py-3 text-left">Roll</th>
                                    <th className="px-4 py-3 text-left">Status</th>
                                    <th className="px-4 py-3 text-left">Name</th>
                                    <th className="px-4 py-3 text-left">Class</th>
                                    <th className="px-4 py-3 text-left">Adm.No.</th>
                                    <th className="px-4 py-3 text-left">Father Name</th>
                                    <th className="px-4 py-3 text-left">PhoneNumber</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 bg-white">
                                {studentLoading ? (
                                    <tr><td colSpan={8}><LoadingState label="Loading students data..." /></td></tr>
                                ) : students.length === 0 ? (
                                    <tr><td colSpan={8}>
                                        <EmptyState title="No students found" description="Try adjusting filters or search" />
                                    </td></tr>
                                ) : (
                                    students.map((s, index) => (
                                        <tr key={s.id} className="hover:bg-blue-50 group transition-colors">
                                            <td className="px-4 py-3 font-mono text-gray-500">{index + 1}</td>
                                            <td className="px-4 py-3 text-gray-600 font-medium">{s.rollNo || '-'}</td>
                                            <td className="px-4 py-3">
                                                {/* Squares for Status (P/N/etc) */}
                                                {s.status === 'Active' ? (
                                                    <span className="inline-flex items-center justify-center w-6 h-6 rounded shadow-sm bg-orange-400 text-white text-xs font-bold" title="Present/Active">P</span>
                                                ) : s.status === 'Inactive' ? (
                                                    <span className="inline-flex items-center justify-center w-6 h-6 rounded shadow-sm bg-red-500 text-white text-xs font-bold" title="Inactive">I</span>
                                                ) : (
                                                    <span className="inline-flex items-center justify-center w-6 h-6 rounded shadow-sm bg-green-500 text-white text-xs font-bold" title={s.status}>{s.status?.[0]}</span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3">
                                                <div className="font-medium text-blue-600 group-hover:underline cursor-pointer">{s.name}</div>
                                                {s.status === 'Inactive' && <div className="text-xs text-red-500 mt-0.5">(InActive)</div>}
                                            </td>
                                            <td className="px-4 py-3 text-gray-700 font-semibold">{s.class} {s.section}</td>
                                            <td className="px-4 py-3 text-gray-600 font-mono text-xs">{s.admNo}</td>
                                            <td className="px-4 py-3 text-gray-700">{s.father}</td>
                                            <td className="px-4 py-3 text-gray-600 text-sm">{s.fatherMobile}</td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        );
    };

    return (
        <div>
            <div className="page-header print:hidden">
                <div className="min-w-0">
                    <h2 className="text-lg font-semibold text-neutral-900">Class Summary</h2>
                    <p className="page-subtitle">Student strength by class and section</p>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(200px,20%)_minmax(150px,15%)_minmax(0,1fr)] lg:items-start print:block print:bg-white print:p-0 print:h-auto print:overflow-visible">
                {/* Left Sidebar - 20% */}
                <div className="min-w-0 print:hidden">
                    {renderLeftSidebar()}
                </div>

                {/* Middle Sidebar - 15% */}
                <div className="min-w-0 print:hidden">
                    {renderMiddleSidebar()}
                </div>

                {/* Main Content - Rest */}
                <div className="min-w-0 sm:col-span-2 lg:col-span-1 print:w-full">
                    {renderStudentList()}
                </div>
            </div>
        </div>
    );
};

export default ClassSummary;
