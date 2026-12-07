import React, { useState, useEffect, useMemo } from 'react';
import api from '../api';
import { Edit, Trash2, Plus, Save, RotateCcw, AlertCircle, Check, X, Copy } from 'lucide-react';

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
};

const GradeScaleManager: React.FC = () => {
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
        if (!tempRowData.grade.trim()) { alert('Grade cannot be empty'); return; }
        if (Number(tempRowData.min_marks) > Number(tempRowData.max_marks)) { alert('Min marks cannot be greater than Max marks'); return; }
        if (Number(tempRowData.max_marks) > Number(totalMarks)) { alert(`Max marks cannot exceed Total Marks (${totalMarks})`); return; }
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
            if (!window.confirm(`Marks ${gapText} have no grade (they will show "-" on report cards). Save anyway?`)) return;
        }

        if (selectedScaleId) {
            try {
                const imp = await api.get(`/grade-scales/${selectedScaleId}/impact`);
                const n = imp.data.students || 0;
                if (n > 0 && !window.confirm(`This scale affects the grades of ${n} student(s). Report cards will change. Continue?`)) return;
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
        if (!confirm('Are you sure you want to delete this Grade Scale?')) return;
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
        <div className="flex flex-col gap-6 h-full">
            {/* Context Header */}
            <div className="bg-blue-50 p-4 rounded border border-blue-100 flex justify-between items-center text-sm text-blue-800">
                <div className="flex gap-6">
                    <span><strong>Academic Year:</strong> {academicYear || 'Loading...'}</span>
                    <span><strong>User Branch:</strong> {branch || 'Loading...'}</span>
                    <span className="bg-blue-200 px-2 py-0.5 rounded text-blue-900 font-bold">Scope: {location} (All Branches)</span>
                </div>
                <div>
                    {!academicYear || !branch ? <span className="text-red-500 font-bold">Context Missing! Check Header.</span> : null}
                </div>
            </div>

            {/* Missing-scale panel */}
            {missing.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded p-3 text-sm text-amber-900">
                    <button className="flex items-center gap-2 font-medium" onClick={() => setShowCoverage(!showCoverage)}>
                        <AlertCircle size={16} />
                        {missing.length} subject(s) used in tests have no grade scale (they show "-" on report cards)
                        <span className="text-xs underline">{showCoverage ? 'hide' : 'show'}</span>
                    </button>
                    {showCoverage && (
                        <ul className="mt-2 list-disc pl-6">
                            {Object.entries(missingByClass).map(([k, v]) => (
                                <li key={k}><strong>{k}:</strong> {v.join(', ')}</li>
                            ))}
                        </ul>
                    )}
                </div>
            )}

            <div className="flex flex-col md:flex-row gap-6 items-start h-full">
                {/* Left Panel */}
                <div className="w-full md:w-1/3 flex flex-col gap-6">
                    <div className="bg-white p-5 rounded shadow border">
                        <h3 className="font-semibold text-gray-700 mb-4">
                            Grade Scale Master {selectedScaleId ? '(editing)' : ''}
                        </h3>

                        <div className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Scale Name <span className="text-red-500">*</span></label>
                                <input type="text" className="w-full border p-2 rounded focus:ring-2 focus:ring-blue-500 outline-none"
                                    placeholder="e.g. Class 6 Standard" value={scaleName} onChange={e => setScaleName(e.target.value)} />
                            </div>

                            <div>
                                <div className="flex justify-between items-center mb-1">
                                    <label className="block text-sm font-medium text-gray-700">Classes <span className="text-red-500">*</span></label>
                                    <button type="button" className="text-xs text-blue-600 hover:underline"
                                        onClick={() => setSelectedClasses(selectedClasses.length === availableClasses.length ? [] : availableClasses.map(c => c.id))}>
                                        {selectedClasses.length === availableClasses.length && availableClasses.length > 0 ? 'Clear all' : 'Select all'}
                                    </button>
                                </div>
                                <div className="border rounded p-2 max-h-32 overflow-y-auto bg-gray-50 flex flex-wrap gap-2">
                                    {availableClasses.map(c => (
                                        <label key={c.id} className="flex items-center space-x-2 bg-white px-2 py-1 rounded border shadow-sm cursor-pointer hover:bg-gray-100">
                                            <input type="checkbox" className="rounded text-blue-600 focus:ring-blue-500"
                                                checked={selectedClasses.includes(c.id)}
                                                onChange={(e) => setSelectedClasses(e.target.checked
                                                    ? [...selectedClasses, c.id]
                                                    : selectedClasses.filter(id => id !== c.id))} />
                                            <span className="text-sm">{c.class_name}</span>
                                        </label>
                                    ))}
                                    {availableClasses.length === 0 && <span className="text-sm text-gray-500">No classes found.</span>}
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Total Marks <span className="text-red-500">*</span></label>
                                    <input type="number" className="w-full border p-2 rounded focus:ring-2 focus:ring-blue-500 outline-none"
                                        value={totalMarks} onChange={e => setTotalMarks(Number(e.target.value))} />
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Scale for</label>
                                    <select className="w-full border p-2 rounded" value={scaleFor} onChange={e => setScaleFor(e.target.value)}>
                                        {Object.entries(SCALE_FOR_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                    </select>
                                </div>
                            </div>

                            {scaleFor === 'SUBJECT' && (
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Applies to</label>
                                    <select className="w-full border p-2 rounded mb-2" value={appliesMode}
                                        onChange={e => setAppliesMode(e.target.value as AppliesMode)}>
                                        <option value="ALL">All subjects (class default)</option>
                                        <option value="SELECTED">Selected subjects only</option>
                                        <option value="GROUP">A whole subject group</option>
                                    </select>
                                    {appliesMode === 'SELECTED' && (
                                        <div className="border rounded p-2 max-h-32 overflow-y-auto bg-gray-50 flex flex-wrap gap-2">
                                            {subjects.map(s => (
                                                <label key={s.id} className="flex items-center space-x-2 bg-white px-2 py-1 rounded border shadow-sm cursor-pointer hover:bg-gray-100">
                                                    <input type="checkbox" className="rounded text-blue-600"
                                                        checked={selectedSubjects.includes(s.id)}
                                                        onChange={(e) => setSelectedSubjects(e.target.checked
                                                            ? [...selectedSubjects, s.id]
                                                            : selectedSubjects.filter(id => id !== s.id))} />
                                                    <span className="text-sm">{s.subject_name}</span>
                                                </label>
                                            ))}
                                            {subjects.length === 0 && <span className="text-sm text-gray-500">No subjects found.</span>}
                                        </div>
                                    )}
                                    {appliesMode === 'GROUP' && (
                                        <div>
                                            <select className="w-full border p-2 rounded" value={groupType} onChange={e => setGroupType(e.target.value)}>
                                                <option value="Academic">Academic</option>
                                                <option value="Deeniyath">Deeniyath</option>
                                                <option value="Non-Scholastic">Non-Scholastic</option>
                                            </select>
                                            <p className="text-xs text-gray-500 mt-1">
                                                Covers the {subjects.filter(s => s.subject_type === groupType).length} {groupType} subject(s) that exist now.
                                                Subjects added later need the scale edited.
                                            </p>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Scale Description</label>
                                <textarea className="w-full border p-2 rounded focus:ring-2 focus:ring-blue-500 outline-none h-16 resize-none"
                                    placeholder="Enter Description" value={scaleDescription} onChange={e => setScaleDescription(e.target.value)} />
                            </div>

                            {scaleFor === 'SUBJECT' && (
                                <div className="border rounded p-2 bg-gray-50">
                                    <label className="flex items-center gap-2 text-sm font-medium text-gray-700 cursor-pointer">
                                        <input type="checkbox" className="rounded text-blue-600"
                                            checked={useForAcademicTotal}
                                            onChange={e => setUseForAcademicTotal(e.target.checked)} />
                                        Use for Academic Total
                                    </label>
                                    <p className="text-xs text-gray-500 mt-1">
                                        The Academic Total percentage (0-100) will be looked up in this scale's ranges.
                                        Only one scale per class can be used for this.
                                    </p>
                                    {useForAcademicTotal && Number(totalMarks) < 100 && (
                                        <p className="text-xs text-amber-700 mt-1">
                                            This scale is out of {totalMarks}. A percentage above {totalMarks} will not match any range and the Total will show "-".
                                        </p>
                                    )}
                                </div>
                            )}

                            {error && (
                                <div className="p-2 bg-red-50 text-red-600 text-sm rounded flex items-center gap-2">
                                    <AlertCircle size={14} /> {error}
                                </div>
                            )}
                            {success && <div className="p-2 bg-green-50 text-green-600 text-sm rounded">{success}</div>}

                            <div className="flex gap-2 justify-end pt-2">
                                <button onClick={handleSave} disabled={loading}
                                    className="bg-[#337ab7] text-white px-4 py-2 rounded text-sm font-medium hover:bg-blue-600 flex items-center gap-2">
                                    <Save size={16} /> {selectedScaleId ? 'Update' : 'Save'}
                                </button>
                                <button onClick={handleReset}
                                    className="bg-gray-100 text-gray-700 px-4 py-2 rounded text-sm font-medium hover:bg-gray-200 border flex items-center gap-2">
                                    <RotateCcw size={16} /> Reset
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* List */}
                    <div className="bg-white p-5 rounded shadow border flex-1">
                        <h3 className="font-semibold text-gray-700 mb-4 pb-2 border-b">Grade Scale List</h3>
                        <div className="overflow-auto max-h-[400px]">
                            <table className="w-full text-sm">
                                <thead className="bg-gray-50 text-gray-600">
                                    <tr>
                                        <th className="p-2 text-left">Scale Name</th>
                                        <th className="p-2 text-left">Classes</th>
                                        <th className="p-2 text-left">Applies to</th>
                                        <th className="p-2 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {scales.length === 0 ? (
                                        <tr><td colSpan={4} className="p-4 text-center text-gray-500">No scales found.</td></tr>
                                    ) : (
                                        scales.map((s: any) => (
                                            <tr key={s.id} className={`border-b hover:bg-gray-50 ${selectedScaleId === s.id ? 'bg-blue-50' : ''}`}>
                                                <td className="p-2 font-medium">{s.scale_name}<div className="text-xs text-gray-400">{s.total_marks} marks</div>
                                                    {s.use_for_academic_total && <span className="text-[10px] bg-green-100 text-green-700 px-1 rounded">Academic Total</span>}
                                                </td>
                                                <td className="p-2 text-xs text-gray-600 max-w-[110px]"
                                                    title={s.classes?.map((c: any) => c.class_name).join(', ')}>
                                                    {s.classes && s.classes.length > 0
                                                        ? s.classes.map((c: any) => c.class_name).join(', ')
                                                        : <span className="text-amber-600" title="Not linked to any class, so reports do not use it">None (unused)</span>}
                                                </td>
                                                <td className="p-2 text-xs text-gray-600 max-w-[120px]" title={appliesLabel(s)}>{appliesLabel(s)}</td>
                                                <td className="p-2 flex justify-end gap-1">
                                                    <button onClick={() => loadScale(s.id)} className="p-1 bg-blue-100 text-blue-600 rounded hover:bg-blue-200" title="Edit"><Edit size={14} /></button>
                                                    <button onClick={() => loadScale(s.id, true)} className="p-1 bg-purple-100 text-purple-600 rounded hover:bg-purple-200" title="Duplicate (copy ranges into a new scale)"><Copy size={14} /></button>
                                                    <button onClick={() => handleDelete(s.id)} className="p-1 bg-red-100 text-red-600 rounded hover:bg-red-200" title="Delete"><Trash2 size={14} /></button>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>

                {/* Right Panel */}
                <div className="w-full md:w-2/3">
                    <div className="bg-white p-5 rounded shadow border min-h-[500px]">
                        <div className="flex justify-between items-center mb-4">
                            <h3 className="font-semibold text-gray-700 flex items-center gap-2">
                                <span className="w-2 h-6 bg-gray-600 rounded-sm"></span>
                                {scaleName || 'Grade Scale Details'}
                                <span className="text-sm text-gray-500 font-normal ml-2">(Total Marks: {totalMarks})</span>
                            </h3>
                            <button onClick={handleAddDetailRow} className="p-1 text-white rounded bg-purple-600 hover:bg-purple-700" title="Add Row">
                                <Plus size={20} />
                            </button>
                        </div>

                        {/* Gap check + try-a-mark */}
                        {details.length > 0 && (
                            <div className="flex flex-wrap items-center justify-between gap-3 mb-4 text-sm">
                                {gaps.length === 0 ? (
                                    <span className="text-green-700 bg-green-50 px-2 py-1 rounded">All marks 0 to {totalMarks} are covered</span>
                                ) : (
                                    <span className="text-amber-800 bg-amber-50 px-2 py-1 rounded">
                                        No grade for marks: {gaps.map(g => (g[0] === g[1] ? `${g[0]}` : `${g[0]}-${g[1]}`)).join(', ')}
                                    </span>
                                )}
                                <label className="flex items-center gap-2">
                                    <span className="text-gray-600">Try a mark:</span>
                                    <input type="number" className="border p-1 rounded w-20 text-center" value={tryMark}
                                        onChange={e => setTryMark(e.target.value)} />
                                    {tryGrade !== null && <span className="font-bold text-gray-800">Grade: {tryGrade}</span>}
                                </label>
                            </div>
                        )}

                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-gray-50 text-gray-600 uppercase text-xs">
                                    <tr>
                                        <th className="p-3 text-center w-16">S.No</th>
                                        <th className="p-3 text-center w-24">Grade</th>
                                        <th className="p-3 text-center w-24">Min</th>
                                        <th className="p-3 text-center w-24">Maximum</th>
                                        <th className="p-3 text-left">Description</th>
                                        <th className="p-3 text-center w-20">Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {details.length === 0 ? (
                                        <tr>
                                            <td colSpan={6} className="p-8 text-center text-gray-400">
                                                No grades added yet. Click + to add a range, or edit/duplicate a scale from the list.
                                            </td>
                                        </tr>
                                    ) : (
                                        details.map((row, idx) => {
                                            const isEditing = editingRowIndex === idx;
                                            const currentData = isEditing && tempRowData ? tempRowData : row;
                                            return (
                                                <tr key={idx} className={`border-b hover:bg-gray-50 ${isEditing ? 'bg-blue-50' : ''}`}>
                                                    <td className="p-2 text-center text-gray-500">{idx + 1}</td>
                                                    <td className="p-2 text-center">
                                                        {isEditing ? (
                                                            <input type="text" className="border p-1 rounded w-16 text-center uppercase focus:ring-2 focus:ring-blue-500 outline-none"
                                                                value={currentData.grade} onChange={e => handleTempChange('grade', e.target.value)} placeholder="A1" />
                                                        ) : <span className="font-medium text-gray-700">{row.grade}</span>}
                                                    </td>
                                                    <td className="p-2 text-center">
                                                        {isEditing ? (
                                                            <input type="number" className="border p-1 rounded w-20 text-center focus:ring-2 focus:ring-blue-500 outline-none"
                                                                value={currentData.min_marks} onChange={e => handleTempChange('min_marks', e.target.value)} />
                                                        ) : <span className="text-gray-600">{row.min_marks}</span>}
                                                    </td>
                                                    <td className="p-2 text-center">
                                                        {isEditing ? (
                                                            <input type="number" className="border p-1 rounded w-20 text-center focus:ring-2 focus:ring-blue-500 outline-none"
                                                                value={currentData.max_marks} onChange={e => handleTempChange('max_marks', e.target.value)} />
                                                        ) : <span className="text-gray-600">{row.max_marks}</span>}
                                                    </td>
                                                    <td className="p-2 text-left">
                                                        {isEditing ? (
                                                            <input type="text" className="border p-1 rounded w-full text-left focus:ring-2 focus:ring-blue-500 outline-none"
                                                                value={currentData.description || ''} onChange={e => handleTempChange('description', e.target.value)} placeholder="Grade Description" />
                                                        ) : <span className="text-gray-600">{row.description}</span>}
                                                    </td>
                                                    <td className="p-2 text-center flex justify-center gap-2">
                                                        {isEditing ? (
                                                            <>
                                                                <button onClick={handleSaveEdit} className="p-1 bg-green-500 text-white rounded hover:bg-green-600" title="Save Changes"><Check size={16} /></button>
                                                                <button onClick={handleCancelEdit} className="p-1 bg-red-500 text-white rounded hover:bg-red-600" title="Cancel Changes"><X size={16} /></button>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <button onClick={() => handleStartEdit(idx)} className="p-1 bg-blue-100 text-blue-600 rounded hover:bg-blue-200" title="Edit Row"><Edit size={14} /></button>
                                                                <button onClick={() => handleRemoveDetailRow(idx)} className="p-1 bg-red-100 text-red-600 rounded hover:bg-red-200" title="Remove Row"><Trash2 size={14} /></button>
                                                            </>
                                                        )}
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
    );
};

export default GradeScaleManager;