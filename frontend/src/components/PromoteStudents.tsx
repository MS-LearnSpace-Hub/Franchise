import React, { useState, useEffect } from 'react';
import api from '../api';
import { Student } from '../types';
import { EmptyState, LoadingState, confirmDialog, notify } from '../ui';

interface PromoteStudentsProps {
    onBack?: () => void;
}

const PromoteStudents: React.FC<PromoteStudentsProps> = ({ onBack }) => {
    // -------------------------------------------------------------
    // Source State 
    // -------------------------------------------------------------
    const [sourceYear, setSourceYear] = useState(localStorage.getItem('academicYear') || '');
    const [sourceClass, setSourceClass] = useState('');
    const [sourceSection, setSourceSection] = useState('');
    const [sourceStudents, setSourceStudents] = useState<Student[]>([]);
    const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);
    const [sourceSearch, setSourceSearch] = useState('');

    // -------------------------------------------------------------
    // Target State
    // -------------------------------------------------------------
    const [targetYear, setTargetYear] = useState('');
    const [targetClass, setTargetClass] = useState('');
    const [targetSection, setTargetSection] = useState('');
    const [targetStudents, setTargetStudents] = useState<Student[]>([]); // To show who is already there

    // -------------------------------------------------------------
    // Common Data
    // -------------------------------------------------------------
    const [years, setYears] = useState<string[]>([]);
    const [classes, setClasses] = useState<any[]>([]);
    const [sourceSections, setSourceSections] = useState<string[]>([]);
    const [targetSections, setTargetSections] = useState<string[]>([]);
    const [loadingSource, setLoadingSource] = useState(false);
    const [loadingTarget, setLoadingTarget] = useState(false);
    const [processing, setProcessing] = useState(false);

    useEffect(() => {
        // Fetch Metadata
        api.get('/classes').then(res => setClasses(res.data.classes || []));
        api.get('/org/academic-years').then(res => {
            const y = res.data.academic_years?.map((item: any) => item.name) || [];
            setYears(y);
        });
    }, []);

    useEffect(() => {
        if (!sourceClass) {
            setSourceSections([]);
            setSourceSection('');
            return;
        }
        const branch = localStorage.getItem('currentBranch') || 'All';
        api.get('/sections', {
            params: {
                class: sourceClass,
                branch,
                academic_year: sourceYear,
            }
        })
            .then(res => setSourceSections(res.data.sections || []))
            .catch(() => setSourceSections([]));
    }, [sourceClass, sourceYear]);

    useEffect(() => {
        if (!targetClass) {
            setTargetSections([]);
            setTargetSection('');
            return;
        }
        const branch = localStorage.getItem('currentBranch') || 'All';
        api.get('/sections', {
            params: {
                class: targetClass,
                branch,
                academic_year: targetYear,
            }
        })
            .then(res => setTargetSections(res.data.sections || []))
            .catch(() => setTargetSections([]));
    }, [targetClass, targetYear]);

    // Fetch Source Students
    useEffect(() => {
        if (!sourceYear || !sourceClass) return;
        setLoadingSource(true);
        const globalBranch = localStorage.getItem('currentBranch') || 'All';

        // We need a way to fetch students BY ACADEMIC YEAR (History)
        // Check if our /students endpoint supports 'academic_year' explicitly, 
        // or we rely on the Header 'X-Academic-Year' which usually drives global state.
        // But here we might want to override.
        // Assuming we update /students to accept `academic_year` param specifically or we use the Header trick.
        // Let's try passing param first.

        api.get('/students', {
            params: {
                class: sourceClass,
                section: sourceSection,
                search: sourceSearch,
                branch: globalBranch,
                include_fee_due: true,
                // We need to tell backend we want THIS specific year's data
                // If backend relies solely on Header, we might need to swap header or update backend.
                // Assuming we updated backend to look for ANY year if provided (we need to verify this).
            },
            headers: {
                'X-Academic-Year': sourceYear // Override header for this request
            }
        })
            .then(res => setSourceStudents(res.data.students || []))
            .catch(err => {
                console.error(err);
                notify("Error fetching source students: " + (err.response?.data?.error || err.message), 'error');
            })
            .finally(() => setLoadingSource(false));
    }, [sourceYear, sourceClass, sourceSection, sourceSearch]);

    // Fetch Target Students (to see availability)
    useEffect(() => {
        if (!targetYear || !targetClass) return;
        setLoadingTarget(true);
        const globalBranch = localStorage.getItem('currentBranch') || 'All';

        api.get('/students', {
            params: {
                class: targetClass,
                section: targetSection,
                branch: globalBranch
            },
            headers: {
                'X-Academic-Year': targetYear
            }
        })
            .then(res => setTargetStudents(res.data.students || []))
            .catch(err => console.error(err))
            .finally(() => setLoadingTarget(false));
    }, [targetYear, targetClass, targetSection]);


    const eligibleStudents = sourceStudents.filter(s => !s.total_due || s.total_due <= 0);

    const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.checked) {
            setSelectedStudentIds(eligibleStudents.map(s => s.student_id).filter((id): id is number => id !== undefined));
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

    const handleUpgrade = async () => {
        if (selectedStudentIds.length === 0) { notify("Select students to upgrade", 'warning'); return; }
        if (!targetYear || !targetClass) { notify("Select Target Year and Class", 'warning'); return; }
        if (sourceYear === targetYear) { notify("Source and Target Year cannot be same", 'warning'); return; }

        if (!(await confirmDialog(`Promote ${selectedStudentIds.length} students to Class ${targetClass} (${targetYear})?`))) return;

        setProcessing(true);
        try {
            await api.post('/students/promote-bulk', {
                student_ids: selectedStudentIds,
                target_year: targetYear,
                target_class: targetClass,
                target_section: targetSection
            });
            notify("Students Promoted Successfully!", 'success');
            // Refresh
            setSourceStudents(prev =>
                prev.filter(s => s.student_id === undefined || !selectedStudentIds.includes(s.student_id))
            ); // Remove locally or refresh
            setSelectedStudentIds([]);

            // Reload target list
            const globalBranch = localStorage.getItem('currentBranch') || 'All';
            const res = await api.get('/students', {
                params: { class: targetClass, section: targetSection, branch: globalBranch },
                headers: { 'X-Academic-Year': targetYear }
            });
            setTargetStudents(res.data.students || []);

        } catch (error) {
            console.error(error);
            notify("Failed to promote students Please Check If students are already in targeted class and Academic Year", 'error');
        } finally {
            setProcessing(false);
        }
    };

    return (
        <div className="space-y-4">
            <div className="page-header mb-0 sm:mb-0">
                <div className="min-w-0">
                    <h2 className="text-lg font-semibold text-neutral-900">Bulk Student Upgrade</h2>
                    <p className="page-subtitle">Select students in the source class, then promote them to the target year and class.</p>
                </div>
                {onBack && <button type="button" onClick={onBack} className="btn btn-secondary w-full sm:w-auto">Back</button>}
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] xl:items-start">
                {/* ----------------- SOURCE PANEL ----------------- */}
                <div className="card flex min-w-0 flex-col overflow-hidden">
                    <div className="space-y-3 border-b border-neutral-200 p-3 sm:p-4">
                        <h3 className="section-title">Source (Current State)</h3>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                                <label htmlFor="promote-source-year" className="label">Academic year</label>
                                <select id="promote-source-year" value={sourceYear} onChange={e => setSourceYear(e.target.value)} className="select">
                                    {years.map(y => <option key={y} value={y}>{y}</option>)}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="promote-source-class" className="label">Class</label>
                                <select id="promote-source-class" value={sourceClass} onChange={e => setSourceClass(e.target.value)} className="select">
                                    <option value="">Select Class</option>
                                    {classes.map(c => <option key={c.id} value={c.class_name}>{c.class_name}</option>)}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="promote-source-section" className="label">Section</label>
                                <select id="promote-source-section" value={sourceSection} onChange={e => setSourceSection(e.target.value)} className="select">
                                    <option value="">All Sec</option>
                                    {sourceSections.map(section => <option key={section} value={section}>{section}</option>)}
                                </select>
                            </div>
                        </div>
                        <input
                            aria-label="Search source students"
                            placeholder="Search Source Students..."
                            className="input"
                            value={sourceSearch}
                            onChange={e => setSourceSearch(e.target.value)}
                        />
                    </div>

                    <div className="flex items-center justify-between gap-3 border-b border-neutral-200 bg-neutral-50 px-3 py-2 sm:px-4">
                        <h4 className="text-sm font-semibold text-neutral-900">{sourceStudents.length} Students Found</h4>
                        {/* Select-all for the phone card layout, where the table header is hidden */}
                        <label className="flex items-center gap-2 text-sm text-neutral-700 sm:hidden">
                            <input type="checkbox" onChange={handleSelectAll} checked={eligibleStudents.length > 0 && selectedStudentIds.length === eligibleStudents.length} />
                            Select all
                        </label>
                    </div>

                    <div className="max-h-[60vh] overflow-auto bg-neutral-50 p-2 sm:bg-white sm:p-0">
                        <table className="data-table table-stack table-sticky">
                            <thead>
                                <tr>
                                    <th className="w-10"><input type="checkbox" aria-label="Select all eligible students" onChange={handleSelectAll} checked={eligibleStudents.length > 0 && selectedStudentIds.length === eligibleStudents.length} /></th>
                                    <th>Adm No</th>
                                    <th>Name</th>
                                    <th>Class</th>
                                    <th className="num">Total Due</th>
                                </tr>
                            </thead>
                            <tbody>
                                {loadingSource ? <tr><td colSpan={5}><LoadingState className="py-6" /></td></tr> :
                                    sourceStudents.map((s) => {
                                        const hasDue = s.total_due && s.total_due > 0;
                                        return (
                                            <tr key={s.student_id}>
                                                <td data-label="Select">
                                                    <input
                                                        type="checkbox"
                                                        aria-label={`Select ${s.first_name || s.name} ${s.last_name || ''}`}
                                                        checked={s.student_id ? selectedStudentIds.includes(s.student_id) : false}
                                                        onChange={() => {
                                                            if (hasDue) {
                                                                notify(`Cannot select student. Pending due: ₹${s.total_due}`, 'warning');
                                                                return;
                                                            }
                                                            handleSelectOne(s.student_id);
                                                        }}
                                                        disabled={Boolean(hasDue)}
                                                        title={hasDue ? 'Clear dues to promote' : undefined}
                                                    />
                                                </td>
                                                <td data-label="Adm No">{s.admNo}</td>
                                                <td data-label="Name" className="font-medium">{s.first_name || s.name} {s.last_name || ''}</td>
                                                <td data-label="Class">{s.class} {s.section}</td>
                                                <td data-label="Total Due" className={`num ${hasDue ? 'text-danger-600 font-semibold' : 'text-accent-700'}`}>
                                                    ₹{s.total_due || 0}
                                                </td>
                                            </tr>
                                        )
                                    })}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* ----------------- ACTION CENTER ----------------- */}
                <div className="flex flex-col items-stretch justify-center gap-2 xl:w-32 xl:self-center">
                    <button
                        type="button"
                        onClick={handleUpgrade}
                        disabled={selectedStudentIds.length === 0 || processing}
                        className="btn btn-primary btn-lg w-full"
                    >
                        {processing ? '...' : 'Upgrade >>'}
                    </button>
                    <div className="text-xs text-center text-neutral-500" role="status">
                        {selectedStudentIds.length} Selected
                    </div>
                </div>

                {/* ----------------- TARGET PANEL ----------------- */}
                <div className="card flex min-w-0 flex-col overflow-hidden">
                    <div className="space-y-3 border-b border-neutral-200 p-3 sm:p-4">
                        <h3 className="section-title">Target (Promote To)</h3>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                                <label htmlFor="promote-target-year" className="label">Academic year</label>
                                <select id="promote-target-year" value={targetYear} onChange={e => setTargetYear(e.target.value)} className="select">
                                    {years.map(y => <option key={y} value={y}>{y}</option>)}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="promote-target-class" className="label">Class</label>
                                <select id="promote-target-class" value={targetClass} onChange={e => setTargetClass(e.target.value)} className="select">
                                    <option value="">Select Class</option>
                                    {classes.map(c => <option key={c.id} value={c.class_name}>{c.class_name}</option>)}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="promote-target-section" className="label">Section</label>
                                <select id="promote-target-section" value={targetSection} onChange={e => setTargetSection(e.target.value)} className="select">
                                    <option value="">All Sec</option>
                                    {targetSections.map(section => <option key={section} value={section}>{section}</option>)}
                                </select>
                            </div>
                        </div>
                    </div>

                    <div className="border-b border-neutral-200 bg-neutral-50 px-3 py-2 sm:px-4">
                        <h4 className="text-sm font-semibold text-neutral-900">{targetStudents.length} Students Already in Target</h4>
                    </div>

                    <div className="max-h-[60vh] overflow-auto">
                        <table className="data-table table-sticky">
                            <thead>
                                <tr>
                                    <th>Adm No</th>
                                    <th>Name</th>
                                    <th>Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {loadingTarget ? <tr><td colSpan={3}><LoadingState className="py-6" /></td></tr> :
                                    targetStudents.map((s) => (
                                        <tr key={s.student_id}>
                                            <td>{s.admNo}</td>
                                            <td>{s.first_name || s.name}</td>
                                            <td><span className="badge badge-success">Promoted</span></td>
                                        </tr>
                                    ))}
                                {targetStudents.length === 0 && !loadingTarget && (
                                    <tr><td colSpan={3}><EmptyState className="py-6" title="No Records Found" /></td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default PromoteStudents;