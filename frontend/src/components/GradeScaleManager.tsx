import React, { useState, useEffect, useMemo } from 'react';
import api from '../api';
import { useSchoolSettings } from '../hooks/useSchoolSettings';
import { Edit, Trash2, Plus, Save, RotateCcw, AlertCircle, Check, X, Copy } from 'lucide-react';
import { EmptyState, notify, confirmDialog } from '../ui';

interface GradeScaleDetail {
    id?: number;
    grade: string;
    min_marks: number;
    max_marks: number;
    description: string;
}

interface SubjectItem {
    id: number;
    subject_name: string;
    subject_type: string;
}

type AppliesMode = 'ALL' | 'SELECTED' | 'GROUP';

const SCALE_FOR_LABELS: Record<string, string> = {
    SUBJECT: 'Subjects',
    ACADEMIC_TOTAL: 'Academic Total',
    DEENIYATH_TOTAL: 'Deeniyath Total',
    NON_SCHOLASTIC_TOTAL: 'Non-Scholastic Total',
    HIFZ_TOTAL: 'Hifz Total',
};

// Which subject category each group-total scale belongs to.
const TOTAL_CATEGORY: Record<string, string> = {
    ACADEMIC_TOTAL: 'Academic',
    DEENIYATH_TOTAL: 'Deeniyath',
    NON_SCHOLASTIC_TOTAL: 'Non-Scholastic',
    HIFZ_TOTAL: 'Hifz',
};

const GradeScaleManager: React.FC = () => {
    // Subject categories this school uses (School Management)
    const { subjectCategories } = useSchoolSettings();
    // Context
    const [academicYear, setAcademicYear] = useState<string>('');
    const [branch, setBranch] = useState<string>('');
    const [location, setLocation] = useState<string>('Hyderabad');
    const [availableClasses, setAvailableClasses] = useState<any[]>([]);
    const [subjects, setSubjects] = useState<SubjectItem[]>([]);

    // Data
    const [scales, setScales] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [missing, setMissing] = useState<any[]>([]);
    const [showCoverage, setShowCoverage] = useState(false);

    // Master form
    const [selectedScaleId, setSelectedScaleId] = useState<number | null>(null);
    const [scaleName, setScaleName] = useState('');
    const [selectedClasses, setSelectedClasses] = useState<number[]>([]);
    const [totalMarks, setTotalMarks] = useState<number>(100);
    const [scaleDescription, setScaleDescription] = useState('');
    const [scaleFor, setScaleFor] = useState<string>('SUBJECT');
    const [appliesMode, setAppliesMode] = useState<AppliesMode>('ALL');
    const [selectedSubjects, setSelectedSubjects] = useState<number[]>([]);
    const [groupType, setGroupType] = useState<string>('Deeniyath');
    const [useForAcademicTotal, setUseForAcademicTotal] = useState<boolean>(false);

    // Details
    const [details, setDetails] = useState<GradeScaleDetail[]>([]);
    const [editingRowIndex, setEditingRowIndex] = useState<number | null>(null);
    const [tempRowData, setTempRowData] = useState<GradeScaleDetail | null>(null);

    // Try-a-mark
    const [tryMark, setTryMark] = useState<string>('');

    // Messages
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);

    // --- Initialization ---
    useEffect(() => {
        const init = async () => {
            try {
                const user = JSON.parse(localStorage.getItem('user') || '{}');
                const storedYear = localStorage.getItem('academicYear');
                const storedBranch = localStorage.getItem('currentBranch') || user.branch;

                const resYears = await api.get('/org/academic-years');
                const yearsList = resYears.data.academic_years || [];
                if (storedYear) {
                    const y = yearsList.find((y: any) => y.name === storedYear || String(y.id) === storedYear);
                    setAcademicYear(y ? y.name : storedYear);
                } else if (yearsList.length > 0) {
                    setAcademicYear(yearsList[0].name);
                }

                const resBranches = await api.get('/branches');
                const branchList = resBranches.data.branches || [];
                if (storedBranch) {
                    const b = branchList.find((br: any) => br.branch_name === storedBranch || String(br.id) === storedBranch);
                    if (b) {
                        setBranch(b.branch_name);
                        setLocation(b.location_name || 'Hyderabad');
                    } else {
                        setBranch(storedBranch);
                    }
                } else if (branchList.length > 0) {
                    setBranch(branchList[0].branch_name);
                }
            } catch (err) {
                console.error('Failed to load context', err);
            }
        };
        init();
    }, []);

    useEffect(() => {
        if (!academicYear || !branch) return;
        fetchScales();
        fetchCoverage();
    }, [academicYear, branch]);

    const fetchScales = async () => {
        setLoading(true);
        try {
            const [resScales, resClasses, resSubjects] = await Promise.all([
                api.get('/grade-scales', { params: { academic_year: academicYear, branch: branch, location: location } }),
                api.get('/classes', { params: { academic_year: academicYear, branch: branch } }),
                api.get('/academic/subjects', { params: { academic_year: academicYear } }),
            ]);
            setScales(resScales.data);
            setAvailableClasses(resClasses.data.classes || []);
            setSubjects((resSubjects.data || []).filter((s: any) => s.is_active !== false).map((s: any) => ({
                id: s.id, subject_name: s.subject_name, subject_type: s.subject_type || 'Academic'
            })));
        } catch (err) {
            console.error('Failed to fetch scales, classes or subjects', err);
        } finally {
            setLoading(false);
        }
    };

    const fetchCoverage = async () => {
        try {
            const res = await api.get('/grade-scales/coverage', { params: { academic_year: academicYear, branch: branch } });
            setMissing(res.data.missing || []);
        } catch (err) {
            setMissing([]);
        }
    };

    // --- Load a scale into the form ---
    const applyLoadedScale = (data: any, asCopy: boolean) => {
        setSelectedScaleId(asCopy ? null : data.id);
        setScaleName(asCopy ? `${data.scale_name} (copy)` : data.scale_name);
        setSelectedClasses(asCopy ? [] : (data.class_ids || []));
        setTotalMarks(data.total_marks || 100);
        setScaleDescription(data.scale_description || '');
        setScaleFor(data.scale_for || 'SUBJECT');
        setUseForAcademicTotal(asCopy ? false : !!data.use_for_academic_total);
        const sids: number[] = data.subject_ids || [];
        setSelectedSubjects(sids);
        setAppliesMode(sids.length > 0 ? 'SELECTED' : 'ALL');
        setDetails((data.details || []).map((d: any) => ({
            grade: d.grade, min_marks: d.min_marks, max_marks: d.max_marks, description: d.description || ''
        })));
    };

    const loadScale = async (id: number, asCopy = false) => {
        setLoading(true);
        setError(null);
        setSuccess(null);
        setEditingRowIndex(null);
        setTempRowData(null);
        try {
            const res = await api.get(`/grade-scales/${id}`);
            applyLoadedScale(res.data, asCopy);
        } catch (err) {
            setError('Failed to load scale details');
        } finally {
            setLoading(false);
        }
    };

    // --- Handlers ---
    const handleReset = () => {
        setSelectedScaleId(null);
        setScaleName('');
        setSelectedClasses([]);
        setTotalMarks(100);
        setScaleDescription('');
        setScaleFor('SUBJECT');
        setUseForAcademicTotal(false);
        setAppliesMode('ALL');
        setSelectedSubjects([]);
        setDetails([]);
        setTryMark('');
        setError(null);
        setSuccess(null);
        setEditingRowIndex(null);
        setTempRowData(null);
    };

    const handleAddDetailRow = () => {
        const newRow = { grade: '', min_marks: 0, max_marks: 0, description: '' };
        const newDetails = [...details, newRow];
        setDetails(newDetails);
        setEditingRowIndex(newDetails.length - 1);
        setTempRowData(newRow);
    };

    const handleStartEdit = (index: number) => {
        setEditingRowIndex(index);
        setTempRowData({ ...details[index] });
    };

    const handleCancelEdit = () => {
        setEditingRowIndex(null);
        setTempRowData(null);
    };

    const handleSaveEdit = () => {
        if (editingRowIndex === null || !tempRowData) return;
        if (!tempRowData.grade.trim()) { notify('Grade cannot be empty', 'warning'); return; }
        if (Number(tempRowData.min_marks) > Number(tempRowData.max_marks)) { notify('Min marks cannot be greater than Max marks', 'warning'); return; }
        if (Number(tempRowData.max_marks) > Number(totalMarks)) { notify(`Max marks cannot exceed Total Marks (${totalMarks})`, 'warning'); return; }
        const newDetails = [...details];
        newDetails[editingRowIndex] = tempRowData;
        setDetails(newDetails);
        setEditingRowIndex(null);
        setTempRowData(null);
    };

    const handleTempChange = (field: keyof GradeScaleDetail, value: any) => {
        if (!tempRowData) return;
        setTempRowData({ ...tempRowData, [field]: value });
    };

    const handleRemoveDetailRow = (index: number) => {
        if (editingRowIndex === index) handleCancelEdit();
        const newDetails = [...details];
        newDetails.splice(index, 1);
        setDetails(newDetails);
        if (editingRowIndex !== null && editingRowIndex > index) setEditingRowIndex(editingRowIndex - 1);
    };

    // Subject ids to send, based on the Applies to choice
    const resolveSubjectIds = (): number[] => {
        if (scaleFor !== 'SUBJECT') return [];
        if (appliesMode === 'ALL') return [];
        if (appliesMode === 'SELECTED') return selectedSubjects;
        return subjects.filter(s => s.subject_type === groupType).map(s => s.id);
    };

    const handleSave = async () => {
        if (!scaleName.trim()) { setError('Scale Name is required'); return; }
        if (!academicYear || !branch) { setError('Context (Academic Year/Branch) is missing'); return; }
        if (editingRowIndex !== null) { setError('Please save or cancel the currently editing row first.'); return; }
        if (selectedClasses.length === 0) { setError('Please select at least one class'); return; }
        if (details.length === 0) { setError('Add at least one grade range'); return; }

        const subjectIds = resolveSubjectIds();
        if (scaleFor === 'SUBJECT' && appliesMode !== 'ALL' && subjectIds.length === 0) {
            setError(appliesMode === 'GROUP'
                ? `No ${groupType} subjects exist for this year`
                : 'Pick at least one subject');
            return;
        }

        for (const d of details) {
            if (!d.grade.trim()) { setError('All rows must have a Grade defined'); return; }
            if (Number(d.min_marks) < 0 || Number(d.max_marks) < 0) { setError('Marks cannot be negative'); return; }
            if (Number(d.min_marks) > Number(d.max_marks)) { setError(`Min marks cannot be greater than Max marks for grade ${d.grade}`); return; }
            if (Number(d.max_marks) > Number(totalMarks)) { setError(`Max marks for grade ${d.grade} cannot exceed Total Marks (${totalMarks})`); return; }
        }
        const sorted = [...details].sort((a, b) => Number(a.min_marks) - Number(b.min_marks));
        for (let i = 0; i < sorted.length - 1; i++) {
            if (Number(sorted[i].max_marks) >= Number(sorted[i + 1].min_marks)) {
                setError(`Overlapping range detected between ${sorted[i].grade} and ${sorted[i + 1].grade}`);
                return;
            }
        }
        if (gaps.length > 0) {
            const gapText = gaps.map(g => (g[0] === g[1] ? `${g[0]}` : `${g[0]}-${g[1]}`)).join(', ');
            if (!(await confirmDialog(`Marks ${gapText} have no grade (they will show "-" on report cards). Save anyway?`))) return;
        }

        if (selectedScaleId) {
            try {
                const imp = await api.get(`/grade-scales/${selectedScaleId}/impact`);
                const n = imp.data.students || 0;
                if (n > 0 && !(await confirmDialog(`This scale affects the grades of ${n} student(s). Report cards will change. Continue?`))) return;
            } catch (e) { /* warning only; continue */ }
        }

        setLoading(true);
        setError(null);
        setSuccess(null);

        const payload = {
            scale_name: scaleName.trim(),
            scale_description: scaleDescription,
            location: location,
            branch: branch,
            academic_year: academicYear,
            total_marks: totalMarks,
            class_ids: selectedClasses,
            scale_for: scaleFor,
            use_for_academic_total: scaleFor === 'SUBJECT' && useForAcademicTotal,
            subject_ids: subjectIds,
            details: details.map(d => ({
                grade: d.grade.trim(),
                min_marks: Number(d.min_marks),
                max_marks: Number(d.max_marks),
                description: d.description || ''
            }))
        };

        try {
            const wasUpdate = !!selectedScaleId;
            if (wasUpdate) {
                await api.put(`/grade-scales/${selectedScaleId}`, payload);
            } else {
                await api.post('/grade-scales', payload);
            }
            handleReset();
            setSuccess(wasUpdate ? 'Grade Scale updated successfully' : 'Grade Scale created successfully');
            fetchScales();
            fetchCoverage();
        } catch (err: any) {
            setError(err.response?.data?.error || 'Failed to save Grade Scale');
        } finally {
            setLoading(false);
        }
    };

    const handleDelete = async (id: number) => {
        if (!(await confirmDialog('Are you sure you want to delete this Grade Scale?', { tone: 'danger' }))) return;
        setLoading(true);
        try {
            await api.delete(`/grade-scales/${id}`);
            if (selectedScaleId === id) handleReset();
            setSuccess('Grade Scale deleted successfully');
            fetchScales();
            fetchCoverage();
        } catch (err: any) {
            setError(err.response?.data?.error || 'Failed to delete Grade Scale');
        } finally {
            setLoading(false);
        }
    };

    // --- Derived: gap check and try-a-mark ---
    const gaps = useMemo(() => {
        const result: [number, number][] = [];
        if (details.length === 0) return result;
        const sorted = [...details].sort((a, b) => Number(a.min_marks) - Number(b.min_marks));
        let cursor = 0;
        for (const d of sorted) {
            const mn = Number(d.min_marks), mx = Number(d.max_marks);
            if (mn > cursor) result.push([cursor, mn - 1]);
            cursor = Math.max(cursor, mx + 1);
        }
        if (cursor <= Number(totalMarks)) result.push([cursor, Number(totalMarks)]);
        return result;
    }, [details, totalMarks]);

    const tryGrade = useMemo(() => {
        if (tryMark.trim() === '') return null;
        const m = Number(tryMark);
        if (isNaN(m)) return null;
        const hit = details.find(d => Number(d.min_marks) <= m && m <= Number(d.max_marks));
        return hit ? hit.grade : '-';
    }, [tryMark, details]);

    const appliesLabel = (s: any) => {
        if (s.scale_for && s.scale_for !== 'SUBJECT') return SCALE_FOR_LABELS[s.scale_for] || s.scale_for;
        if (s.subjects && s.subjects.length > 0) return s.subjects.map((x: any) => x.subject_name).join(', ');
        return 'All subjects';
    };

    const missingByClass = useMemo(() => {
        const map: Record<string, any[]> = {};
        missing.forEach(m => {
            const key = `Class ${m.class_name} - ${m.max_marks} marks`;
            (map[key] = map[key] || []).push(m.subject_name);
        });
        return map;
    }, [missing]);

    return (
        <div className="space-y-4">
            {/* Context Header */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                    <h2 className="section-title">Grade Scales</h2>
                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-neutral-600">
                        <span><strong className="font-semibold text-neutral-800">Academic Year:</strong> {academicYear || 'Loading...'}</span>
                        <span><strong className="font-semibold text-neutral-800">User Branch:</strong> {branch || 'Loading...'}</span>
                        <span className="badge badge-primary">Scope: {location} (All Branches)</span>
                    </div>
                </div>
                <div>
                    {!academicYear || !branch ? <span className="badge badge-danger">Context Missing! Check Header.</span> : null}
                </div>
            </div>

            {/* Missing-scale panel */}
            {missing.length > 0 && (
                <div className="alert alert-warning flex-col gap-2">
                    <button type="button" className="flex items-start gap-2 text-left font-medium" aria-expanded={showCoverage}
                        onClick={() => setShowCoverage(!showCoverage)}>
                        <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                        <span>
                            {missing.length} subject(s) used in tests have no grade scale (they show "-" on report cards)
                            {' '}<span className="text-xs underline">{showCoverage ? 'hide' : 'show'}</span>
                        </span>
                    </button>
                    {showCoverage && (
                        <ul className="list-disc pl-6">
                            {Object.entries(missingByClass).map(([k, v]) => (
                                <li key={k}><strong>{k}:</strong> {v.join(', ')}</li>
                            ))}
                        </ul>
                    )}
                </div>
            )}

            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
                {/* Left Panel */}
                <div className="flex min-w-0 flex-col gap-4 lg:col-span-1">
                    <div className="card">
                        <div className="card-header">
                            <h3 className="section-title">
                                Grade Scale Master {selectedScaleId ? '(editing)' : ''}
                            </h3>
                        </div>

                        <div className="card-body space-y-4">
                            <div>
                                <label htmlFor="gsm-scale-name" className="label label-required">Scale Name</label>
                                <input id="gsm-scale-name" type="text" className="input"
                                    placeholder="e.g. Class 6 Standard" value={scaleName} onChange={e => setScaleName(e.target.value)} />
                            </div>

                            <div role="group" aria-labelledby="gsm-classes-label">
                                <div className="mb-1.5 flex items-center justify-between gap-2">
                                    <span id="gsm-classes-label" className="label label-required mb-0">Classes</span>
                                    <button type="button" className="btn btn-link text-xs"
                                        onClick={() => setSelectedClasses(selectedClasses.length === availableClasses.length ? [] : availableClasses.map(c => c.id))}>
                                        {selectedClasses.length === availableClasses.length && availableClasses.length > 0 ? 'Clear all' : 'Select all'}
                                    </button>
                                </div>
                                <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto rounded-md border border-neutral-200 bg-neutral-50 p-2">
                                    {availableClasses.map(c => (
                                        <label key={c.id} className="flex min-h-[2rem] cursor-pointer items-center gap-2 rounded-md border border-neutral-200 bg-white px-2.5 py-1 hover:bg-neutral-100">
                                            <input type="checkbox"
                                                checked={selectedClasses.includes(c.id)}
                                                onChange={(e) => setSelectedClasses(e.target.checked
                                                    ? [...selectedClasses, c.id]
                                                    : selectedClasses.filter(id => id !== c.id))} />
                                            <span className="text-sm">{c.class_name}</span>
                                        </label>
                                    ))}
                                    {availableClasses.length === 0 && <span className="text-sm text-neutral-500">No classes found.</span>}
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-3 xs:grid-cols-2">
                                <div>
                                    <label htmlFor="gsm-total-marks" className="label label-required">Total Marks</label>
                                    <input id="gsm-total-marks" type="number" inputMode="decimal" className="input"
                                        value={totalMarks} onChange={e => setTotalMarks(Number(e.target.value))} />
                                </div>
                                <div>
                                    <label htmlFor="gsm-scale-for" className="label">Scale for</label>
                                    <select id="gsm-scale-for" className="select" value={scaleFor} onChange={e => setScaleFor(e.target.value)}>
                                        {Object.entries(SCALE_FOR_LABELS)
                                            .filter(([k]) => k === scaleFor || !TOTAL_CATEGORY[k] || subjectCategories.includes(TOTAL_CATEGORY[k]))
                                            .map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                    </select>
                                </div>
                            </div>

                            {scaleFor === 'SUBJECT' && (
                                <div>
                                    <label htmlFor="gsm-applies-to" className="label">Applies to</label>
                                    <select id="gsm-applies-to" className="select mb-2" value={appliesMode}
                                        onChange={e => setAppliesMode(e.target.value as AppliesMode)}>
                                        <option value="ALL">All subjects (class default)</option>
                                        <option value="SELECTED">Selected subjects only</option>
                                        <option value="GROUP">A whole subject group</option>
                                    </select>
                                    {appliesMode === 'SELECTED' && (
                                        <div role="group" aria-label="Subjects" className="flex max-h-40 flex-wrap gap-2 overflow-y-auto rounded-md border border-neutral-200 bg-neutral-50 p-2">
                                            {subjects.map(s => (
                                                <label key={s.id} className="flex min-h-[2rem] cursor-pointer items-center gap-2 rounded-md border border-neutral-200 bg-white px-2.5 py-1 hover:bg-neutral-100">
                                                    <input type="checkbox"
                                                        checked={selectedSubjects.includes(s.id)}
                                                        onChange={(e) => setSelectedSubjects(e.target.checked
                                                            ? [...selectedSubjects, s.id]
                                                            : selectedSubjects.filter(id => id !== s.id))} />
                                                    <span className="text-sm">{s.subject_name}</span>
                                                </label>
                                            ))}
                                            {subjects.length === 0 && <span className="text-sm text-neutral-500">No subjects found.</span>}
                                        </div>
                                    )}
                                    {appliesMode === 'GROUP' && (
                                        <div>
                                            <select className="select" aria-label="Subject group" value={groupType} onChange={e => setGroupType(e.target.value)}>
                                                {subjectCategories.map((c) => <option key={c} value={c}>{c}</option>)}
                                                {!subjectCategories.includes(groupType) && <option value={groupType}>{groupType}</option>}
                                            </select>
                                            <p className="field-hint">
                                                Covers the {subjects.filter(s => s.subject_type === groupType).length} {groupType} subject(s) that exist now.
                                                Subjects added later need the scale edited.
                                            </p>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div>
                                <label htmlFor="gsm-description" className="label">Scale Description</label>
                                <textarea id="gsm-description" className="textarea h-16 resize-none"
                                    placeholder="Enter Description" value={scaleDescription} onChange={e => setScaleDescription(e.target.value)} />
                            </div>

                            {scaleFor === 'SUBJECT' && (
                                <div className="rounded-md border border-neutral-200 bg-neutral-50 p-3">
                                    <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-neutral-700">
                                        <input type="checkbox"
                                            checked={useForAcademicTotal}
                                            onChange={e => setUseForAcademicTotal(e.target.checked)} />
                                        Use for Academic Total
                                    </label>
                                    <p className="field-hint">
                                        The Academic Total percentage (0-100) will be looked up in this scale's ranges.
                                        Only one scale per class can be used for this.
                                    </p>
                                    {useForAcademicTotal && Number(totalMarks) < 100 && (
                                        <p className="mt-1 text-xs text-warning-700">
                                            This scale is out of {totalMarks}. A percentage above {totalMarks} will not match any range and the Total will show "-".
                                        </p>
                                    )}
                                </div>
                            )}

                            {error && (
                                <div role="alert" className="alert alert-danger items-center gap-2 py-2">
                                    <AlertCircle size={14} className="shrink-0" aria-hidden="true" /> {error}
                                </div>
                            )}
                            {success && <div role="status" className="alert alert-success py-2">{success}</div>}

                            <div className="form-actions pt-1">
                                <button type="button" onClick={handleReset} className="btn btn-secondary">
                                    <RotateCcw size={16} aria-hidden="true" /> Reset
                                </button>
                                <button type="button" onClick={handleSave} disabled={loading} className="btn btn-primary">
                                    <Save size={16} aria-hidden="true" /> {selectedScaleId ? 'Update' : 'Save'}
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* List */}
                    <div className="card">
                        <div className="card-header">
                            <h3 className="section-title">Grade Scale List</h3>
                        </div>
                        <div className="card-body">
                            <div className="table-wrap sm:max-h-[400px] sm:overflow-y-auto">
                                <table className="data-table table-compact table-stack">
                                    <thead>
                                        <tr>
                                            <th>Scale Name</th>
                                            <th>Classes</th>
                                            <th>Applies to</th>
                                            <th className="actions">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {scales.length === 0 ? (
                                            <tr><td colSpan={4}><EmptyState title="No scales found." className="py-6" /></td></tr>
                                        ) : (
                                            scales.map((s: any) => (
                                                <tr key={s.id} className={selectedScaleId === s.id ? '!bg-primary-50' : ''}>
                                                    <td data-label="Scale Name" data-primary className="font-medium">
                                                        <div>
                                                            {s.scale_name}<div className="text-xs font-normal text-neutral-500">{s.total_marks} marks</div>
                                                            {s.use_for_academic_total && <span className="badge badge-success">Academic Total</span>}
                                                        </div>
                                                    </td>
                                                    <td data-label="Classes" className="text-xs text-neutral-600 sm:max-w-[110px]"
                                                        title={s.classes?.map((c: any) => c.class_name).join(', ')}>
                                                        {s.classes && s.classes.length > 0
                                                            ? s.classes.map((c: any) => c.class_name).join(', ')
                                                            : <span className="text-warning-700" title="Not linked to any class, so reports do not use it">None (unused)</span>}
                                                    </td>
                                                    <td data-label="Applies to" className="text-xs text-neutral-600 sm:max-w-[120px]" title={appliesLabel(s)}>{appliesLabel(s)}</td>
                                                    <td className="actions">
                                                        <div className="inline-flex justify-end gap-1">
                                                            <button type="button" onClick={() => loadScale(s.id)} className="btn-icon text-primary-700" title="Edit" aria-label={`Edit ${s.scale_name}`}><Edit size={16} aria-hidden="true" /></button>
                                                            <button type="button" onClick={() => loadScale(s.id, true)} className="btn-icon" title="Duplicate (copy ranges into a new scale)" aria-label={`Duplicate ${s.scale_name}`}><Copy size={16} aria-hidden="true" /></button>
                                                            <button type="button" onClick={() => handleDelete(s.id)} className="btn-icon text-danger-600 hover:bg-danger-50 hover:text-danger-700" title="Delete" aria-label={`Delete ${s.scale_name}`}><Trash2 size={16} aria-hidden="true" /></button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Right Panel */}
                <div className="min-w-0 lg:col-span-2">
                    <div className="card">
                        <div className="card-header flex-row items-center justify-between">
                            <h3 className="section-title min-w-0">
                                <span className="break-words">{scaleName || 'Grade Scale Details'}</span>
                                <span className="ml-2 whitespace-nowrap text-sm font-normal text-neutral-500">(Total Marks: {totalMarks})</span>
                            </h3>
                            <button type="button" onClick={handleAddDetailRow} className="btn btn-primary btn-sm shrink-0" title="Add Row">
                                <Plus size={16} aria-hidden="true" /> Add Row
                            </button>
                        </div>

                        <div className="card-body">
                            {/* Gap check + try-a-mark */}
                            {details.length > 0 && (
                                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-sm">
                                    {gaps.length === 0 ? (
                                        <span className="rounded-md bg-accent-50 px-2.5 py-1 text-accent-700">All marks 0 to {totalMarks} are covered</span>
                                    ) : (
                                        <span className="rounded-md bg-warning-50 px-2.5 py-1 text-warning-800">
                                            No grade for marks: {gaps.map(g => (g[0] === g[1] ? `${g[0]}` : `${g[0]}-${g[1]}`)).join(', ')}
                                        </span>
                                    )}
                                    <label className="flex flex-wrap items-center gap-2">
                                        <span className="text-neutral-600">Try a mark:</span>
                                        <input type="number" inputMode="decimal" className="input input-sm w-20 text-center" value={tryMark}
                                            onChange={e => setTryMark(e.target.value)} />
                                        {tryGrade !== null && <span className="font-semibold text-neutral-900">Grade: {tryGrade}</span>}
                                    </label>
                                </div>
                            )}

                            <div className="table-wrap">
                                <table className="data-table table-stack">
                                    <thead>
                                        <tr>
                                            <th className="w-16 text-center">S.No</th>
                                            <th className="w-24 text-center">Grade</th>
                                            <th className="w-24 text-center">Min</th>
                                            <th className="w-24 text-center">Maximum</th>
                                            <th>Description</th>
                                            <th className="w-24 text-center">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {details.length === 0 ? (
                                            <tr>
                                                <td colSpan={6}>
                                                    <EmptyState
                                                        title="No grades added yet."
                                                        description="Click + to add a range, or edit/duplicate a scale from the list."
                                                    />
                                                </td>
                                            </tr>
                                        ) : (
                                            details.map((row, idx) => {
                                                const isEditing = editingRowIndex === idx;
                                                const currentData = isEditing && tempRowData ? tempRowData : row;
                                                return (
                                                    <tr key={idx} className={isEditing ? '!bg-primary-50' : ''}>
                                                        <td data-label="S.No" className="text-neutral-500 sm:text-center">{idx + 1}</td>
                                                        <td data-label="Grade" className="sm:text-center">
                                                            {isEditing ? (
                                                                <input type="text" className="input input-sm inline-block w-20 text-center uppercase" aria-label={`Grade for row ${idx + 1}`}
                                                                    value={currentData.grade} onChange={e => handleTempChange('grade', e.target.value)} placeholder="A1" />
                                                            ) : <span className="font-medium text-neutral-800">{row.grade}</span>}
                                                        </td>
                                                        <td data-label="Min" className="sm:text-center">
                                                            {isEditing ? (
                                                                <input type="number" inputMode="decimal" className="input input-sm inline-block w-20 text-center" aria-label={`Minimum marks for row ${idx + 1}`}
                                                                    value={currentData.min_marks} onChange={e => handleTempChange('min_marks', e.target.value)} />
                                                            ) : <span className="text-neutral-600">{row.min_marks}</span>}
                                                        </td>
                                                        <td data-label="Maximum" className="sm:text-center">
                                                            {isEditing ? (
                                                                <input type="number" inputMode="decimal" className="input input-sm inline-block w-20 text-center" aria-label={`Maximum marks for row ${idx + 1}`}
                                                                    value={currentData.max_marks} onChange={e => handleTempChange('max_marks', e.target.value)} />
                                                            ) : <span className="text-neutral-600">{row.max_marks}</span>}
                                                        </td>
                                                        <td data-label="Description" className="sm:text-left">
                                                            {isEditing ? (
                                                                <input type="text" className="input input-sm w-full min-w-0 text-left sm:min-w-[10rem]" aria-label={`Description for row ${idx + 1}`}
                                                                    value={currentData.description || ''} onChange={e => handleTempChange('description', e.target.value)} placeholder="Grade Description" />
                                                            ) : <span className="text-neutral-600">{row.description}</span>}
                                                        </td>
                                                        <td className="actions sm:!text-center">
                                                            <div className="inline-flex justify-center gap-1">
                                                                {isEditing ? (
                                                                    <>
                                                                        <button type="button" onClick={handleSaveEdit} className="btn-icon bg-accent-600 text-white hover:bg-accent-700 hover:text-white" title="Save Changes" aria-label="Save Changes"><Check size={16} aria-hidden="true" /></button>
                                                                        <button type="button" onClick={handleCancelEdit} className="btn-icon border border-neutral-300 bg-white" title="Cancel Changes" aria-label="Cancel Changes"><X size={16} aria-hidden="true" /></button>
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <button type="button" onClick={() => handleStartEdit(idx)} className="btn-icon text-primary-700" title="Edit Row" aria-label={`Edit row ${idx + 1}`}><Edit size={16} aria-hidden="true" /></button>
                                                                        <button type="button" onClick={() => handleRemoveDetailRow(idx)} className="btn-icon text-danger-600 hover:bg-danger-50 hover:text-danger-700" title="Remove Row" aria-label={`Remove row ${idx + 1}`}><Trash2 size={16} aria-hidden="true" /></button>
                                                                    </>
                                                                )}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default GradeScaleManager;
