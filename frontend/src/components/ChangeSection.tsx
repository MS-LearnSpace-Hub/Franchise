import React, { useState, useEffect } from 'react';
import api from '../api';
import { ArrowBackIcon, SearchIcon } from './icons';
import { EmptyState, LoadingState, confirmDialog, notify } from '../ui';

interface ChangeSectionProps {
    onBack?: () => void;
}

const ChangeSection: React.FC<ChangeSectionProps> = ({ onBack }) => {
    // -------------------------------------------------------------
    // Source State 
    // -------------------------------------------------------------
    const [academicYear] = useState(localStorage.getItem('academicYear') || '');
    const [sourceClass, setSourceClass] = useState('');
    const [sourceSection, setSourceSection] = useState('');
    const [sourceStudents, setSourceStudents] = useState<any[]>([]);
    const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);
    const [sourceSearch, setSourceSearch] = useState('');

    // -------------------------------------------------------------
    // Target State
    // -------------------------------------------------------------
    const [targetSection, setTargetSection] = useState('');

    // -------------------------------------------------------------
    // Common Data
    // -------------------------------------------------------------
    const [classes, setClasses] = useState<any[]>([]);
    const [sections, setSections] = useState<string[]>([]);
    const [loadingSource, setLoadingSource] = useState(false);
    const [processing, setProcessing] = useState(false);

    useEffect(() => {
        // Fetch Classes
        api.get('/classes')
            .then(res => setClasses(res.data.classes || []))
            .catch(err => {
                console.error('Failed to fetch classes:', err);
            });
    }, []);

    useEffect(() => {
        if (!sourceClass) {
            setSections([]);
            setSourceSection('');
            return;
        }
        const branch = localStorage.getItem('currentBranch') || 'All';
        api.get('/sections', {
            params: {
                class: sourceClass,
                branch,
                academic_year: academicYear,
            }
        })
            .then(res => setSections(res.data.sections || []))
            .catch(() => setSections([]));
    }, [sourceClass, academicYear]);

    // Fetch Source Students
    useEffect(() => {
        if (!academicYear || !sourceClass || !sourceSection) {
            setSourceStudents([]);
            return;
        }
        setLoadingSource(true);
        const globalBranch = localStorage.getItem('currentBranch') || 'All';

        api.get('/students', {
            params: {
                class: sourceClass,
                section: sourceSection,
                search: sourceSearch,
                branch: globalBranch,
            },
            headers: {
                'X-Academic-Year': academicYear
            }
        })
            .then(res => setSourceStudents(res.data.students || []))
            .catch(err => {
                console.error(err);
                notify("Error fetching students: " + (err.response?.data?.error || err.message), 'error');
            })
            .finally(() => setLoadingSource(false));
    }, [academicYear, sourceClass, sourceSection, sourceSearch]);

    const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.checked) {
            setSelectedStudentIds(sourceStudents.map(s => s.student_id).filter((id): id is number => id !== undefined));
        } else {
            setSelectedStudentIds([]);
        }
    };

    const handleSelectOne = (id: number | undefined) => {
        if (!id) return;
        if (selectedStudentIds.includes(id)) {
            setSelectedStudentIds(selectedStudentIds.filter(i => i !== id));
        } else {
            setSelectedStudentIds([...selectedStudentIds, id]);
        }
    };

    const handleChangeSection = async () => {
        if (selectedStudentIds.length === 0) { notify("Select students to change section", 'warning'); return; }
        if (!targetSection) { notify("Select target section", 'warning'); return; }
        if (sourceSection === targetSection) { notify("Source and Target section cannot be same", 'warning'); return; }

        if (!(await confirmDialog(`Change section for ${selectedStudentIds.length} students to ${sourceClass} - ${targetSection}?`))) return;

        setProcessing(true);
        try {
            await api.post('/students/change-section-bulk', {
                student_ids: selectedStudentIds,
                target_class: sourceClass,
                target_section: targetSection
            }, {
                headers: { 'X-Academic-Year': academicYear }
            });
            notify("Sections changed successfully!", 'success');

            // Refresh source students
            setSourceStudents(prev =>
                prev.filter(s => s.student_id === undefined || !selectedStudentIds.includes(s.student_id))
            );
            setSelectedStudentIds([]);
            setTargetSection('');

        } catch (error: any) {
            console.error(error);
            notify("Failed to change sections: " + (error.response?.data?.error || error.message), 'error');
        } finally {
            setProcessing(false);
        }
    };

    const selectedStudentsList = sourceStudents.filter(s => s.student_id && selectedStudentIds.includes(s.student_id));

    return (
        <div className="space-y-4">
            <div className="page-header mb-0 sm:mb-0">
                <div className="flex min-w-0 items-center gap-3">
                    {onBack && (
                        <button type="button" onClick={onBack} className="btn-icon border border-neutral-200 bg-white" aria-label="Go back">
                            <ArrowBackIcon className="w-5 h-5" aria-hidden="true" />
                        </button>
                    )}
                    <div className="min-w-0">
                        <h2 className="text-lg font-semibold text-neutral-900">Change in Section</h2>
                        <p className="page-subtitle">Move selected students to another section of the same class.</p>
                    </div>
                </div>
                <span className="badge badge-warning self-start px-3 py-1 text-sm sm:self-auto">
                    Academic Year: {academicYear}
                </span>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start">
                {/* ----------------- LEFT PANEL: SOURCE STUDENTS ----------------- */}
                <div className="card flex min-w-0 flex-col overflow-hidden">
                    <div className="space-y-3 border-b border-neutral-200 p-3 sm:p-4">
                        <h3 className="section-title">Students</h3>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                                <label htmlFor="change-section-class" className="label">Class</label>
                                <select
                                    id="change-section-class"
                                    value={sourceClass}
                                    onChange={e => { setSourceClass(e.target.value); setSourceSection(''); }}
                                    className="select"
                                >
                                    <option value="">Select Class</option>
                                    {classes.map(c => <option key={c.id} value={c.class_name}>{c.class_name}</option>)}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="change-section-section" className="label">Section</label>
                                <select
                                    id="change-section-section"
                                    value={sourceSection}
                                    onChange={e => setSourceSection(e.target.value)}
                                    className="select"
                                    disabled={!sourceClass}
                                >
                                    <option value="">Select Section</option>
                                    {sections.map(section => <option key={section} value={section}>{section}</option>)}
                                </select>
                            </div>
                        </div>
                        <div className="relative">
                            <input
                                aria-label="Search students"
                                placeholder="Search students by name or admission no..."
                                className="input pl-9"
                                value={sourceSearch}
                                onChange={e => setSourceSearch(e.target.value)}
                            />
                            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
                        </div>
                    </div>

                    {/* Select-all for the phone card layout, where the table header is hidden */}
                    {!loadingSource && sourceStudents.length > 0 && (
                        <label className="flex items-center gap-2 border-b border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-700 sm:hidden">
                            <input type="checkbox" onChange={handleSelectAll} checked={sourceStudents.filter(s => s.student_id !== undefined).length > 0 && selectedStudentIds.length === sourceStudents.filter(s => s.student_id !== undefined).length} />
                            Select all
                        </label>
                    )}

                    <div className="max-h-[55vh] overflow-auto bg-neutral-50 p-2 sm:bg-white sm:p-0">
                        <table className="data-table table-stack table-sticky">
                            <thead>
                                <tr>
                                    <th className="w-12"><input type="checkbox" aria-label="Select all students" onChange={handleSelectAll} checked={sourceStudents.filter(s => s.student_id !== undefined).length > 0 && selectedStudentIds.length === sourceStudents.filter(s => s.student_id !== undefined).length} /></th>
                                    <th>Admission No</th>
                                    <th>Student Name</th>
                                    <th>Father Name</th>
                                </tr>
                            </thead>
                            <tbody>
                                {loadingSource ? (
                                    <tr><td colSpan={4}><LoadingState label="Loading students..." className="py-8" /></td></tr>
                                ) : sourceStudents.length === 0 ? (
                                    <tr><td colSpan={4}><EmptyState className="py-8" title="No records found." description="Please select class and section." /></td></tr>
                                ) : (
                                    sourceStudents.map((s) => (
                                        <tr key={s.student_id ?? s.admNo ?? s.admission_no} className={s.student_id && selectedStudentIds.includes(s.student_id) ? 'bg-primary-50' : ''}>
                                            <td data-label="Select">
                                                <input
                                                    type="checkbox"
                                                    aria-label={`Select ${s.name}`}
                                                    checked={s.student_id ? selectedStudentIds.includes(s.student_id) : false}
                                                    onChange={() => handleSelectOne(s.student_id)}
                                                />
                                            </td>
                                            <td data-label="Admission No" className="text-neutral-600">{s.admNo || s.admission_no}</td>
                                            <td data-label="Student Name" className="font-semibold text-neutral-900">{s.name}</td>
                                            <td data-label="Father Name" className="text-neutral-600">{s.father}</td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                    <div className="flex items-center justify-between border-t border-neutral-200 bg-neutral-50 px-3 py-2.5 text-sm sm:px-4">
                        <span className="text-neutral-600">Total: <b className="text-neutral-900">{sourceStudents.length}</b></span>
                        <span className="text-neutral-600">Selected: <b className="text-primary-700">{selectedStudentIds.length}</b></span>
                    </div>
                </div>

                {/* ----------------- RIGHT PANEL: SELECTED STUDENTS & ACTION ----------------- */}
                <div className="card flex min-w-0 flex-col overflow-hidden">
                    <div className="space-y-3 border-b border-neutral-200 p-3 sm:p-4">
                        <h3 className="section-title">Selected Students</h3>
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-end lg:flex-col lg:items-stretch 2xl:flex-row 2xl:items-end">
                            <div className="min-w-0 flex-1">
                                <label htmlFor="change-section-target" className="label">Target section</label>
                                <select
                                    id="change-section-target"
                                    value={targetSection}
                                    onChange={e => setTargetSection(e.target.value)}
                                    className="select"
                                >
                                    <option value="">Select Target Section</option>
                                    {sections.filter(s => s !== sourceSection).map(section => <option key={section} value={section}>{section}</option>)}
                                </select>
                            </div>
                            <button
                                type="button"
                                onClick={handleChangeSection}
                                disabled={selectedStudentIds.length === 0 || !targetSection || processing}
                                className="btn btn-primary w-full sm:w-auto lg:w-full 2xl:w-auto"
                            >
                                {processing ? 'Processing...' : 'Click here for change section'}
                            </button>
                        </div>
                    </div>

                    <div className="max-h-[55vh] overflow-auto">
                        <table className="data-table table-sticky">
                            <thead>
                                <tr>
                                    <th>Student Name</th>
                                    <th>Adm No</th>
                                    <th>Father Name</th>
                                </tr>
                            </thead>
                            <tbody>
                                {selectedStudentsList.length === 0 ? (
                                    <tr><td colSpan={3}><EmptyState className="py-8" title="No students selected" description="No students selected from the left panel." /></td></tr>
                                ) : (
                                    selectedStudentsList.map((s) => (
                                        <tr key={s.student_id}>
                                            <td className="font-semibold text-neutral-900">{s.name}</td>
                                            <td className="text-neutral-600">{s.admNo || s.admission_no}</td>
                                            <td className="text-neutral-600">{s.father}</td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                    <div className="flex items-center justify-between border-t border-neutral-200 bg-neutral-50 px-3 py-2.5 text-sm sm:px-4">
                        <span className="text-neutral-600">Selected Count: <b className="text-primary-700">{selectedStudentIds.length}</b></span>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ChangeSection;
