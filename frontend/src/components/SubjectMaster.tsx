import React, { useEffect, useState, useRef } from "react";
import api from "../api";
import { useSchoolSettings, refreshSchoolSettings } from "../hooks/useSchoolSettings";
import { useAuth } from "../contexts/AuthContext";
import { confirmDialog, notify } from "../ui";

// A built-in category or one the school created itself
type SubjectType = string;
const BUILT_IN_CATEGORIES = ["Academic", "Deeniyath", "Non-Scholastic", "Hifz"];

interface Subject {
    id: number;
    subject_name: string;
    subject_type: SubjectType;
    academic_year: string;
    is_active: boolean;
}

interface BranchOption {
    id: number | string;
    name: string;
    location_name: string;
}

const SubjectMaster: React.FC = () => {
    // Subject categories this school uses (School Management)
    const { subjectCategories } = useSchoolSettings();
    const { hasPermission } = useAuth();
    const canManageCategories = hasPermission('academics.academic.subject-categories', 'write');
    const [newCategory, setNewCategory] = useState("");
    const [savingCategories, setSavingCategories] = useState(false);

    // Saves the school's whole category list. Hifz is left out: it follows the school's Hifz switch.
    const saveCategories = async (next: string[], done: string) => {
        setSavingCategories(true);
        try {
            await api.put('/school-settings/subject-categories', {
                subject_categories: next.filter((c) => c !== 'Hifz'),
            });
            refreshSchoolSettings();
            notify(done, 'success');
            return true;
        } catch (err: any) {
            notify(err.response
                ? (err.response.data?.error || 'Could not save subject categories')
                : 'Could not reach the server. Check your connection and try again.', 'error');
            return false;
        } finally {
            setSavingCategories(false);
        }
    };

    const addCategory = async () => {
        const name = newCategory.trim().replace(/\s+/g, ' ');
        if (!name) return;
        if (subjectCategories.some((c) => c.toLowerCase() === name.toLowerCase())) {
            notify(`'${name}' is already a category of this school.`, 'error');
            return;
        }
        if (await saveCategories([...subjectCategories, name], `Category '${name}' created.`)) setNewCategory("");
    };

    const removeCategory = async (name: string) => {
        const ok = await confirmDialog(
            `Remove category '${name}'? It will no longer be offered for this school. A category that still has subjects cannot be removed.`
        );
        if (!ok) return;
        await saveCategories(subjectCategories.filter((c) => c !== name), `Category '${name}' removed.`);
    };
    // Context from Storage (Shared Header State)
    const academicYear = localStorage.getItem("academicYear") || "2024-2025";
    const currentBranch = localStorage.getItem('currentBranch');
    const isSpecificBranch = currentBranch && currentBranch !== 'All' && currentBranch !== 'All Branches';

    const [subjects, setSubjects] = useState<Subject[]>([]);
    const [name, setName] = useState("");
    const [group, setGroup] = useState<SubjectType>("Academic");

    // Editing states
    const [editingId, setEditingId] = useState<number | null>(null);
    const [editName, setEditName] = useState("");
    const [editGroup, setEditGroup] = useState<SubjectType>("Academic");

    // Copy Feature State
    const [allBranches, setAllBranches] = useState<BranchOption[]>([]);
    const [sourceBranchId, setSourceBranchId] = useState<string | number>('');
    const [copyTargets, setCopyTargets] = useState<Set<string>>(new Set());
    const [isCopyDropdownOpen, setIsCopyDropdownOpen] = useState(false);
    const [copying, setCopying] = useState(false);
    const copyDropdownRef = useRef<HTMLDivElement>(null);

    // Close dropdown on outside click
    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (copyDropdownRef.current && !copyDropdownRef.current.contains(event.target as Node)) {
                setIsCopyDropdownOpen(false);
            }
        }
        document.addEventListener("mousedown", handleClickOutside);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
        };
    }, []);

    const loadSubjects = async () => {
        try {
            const res = await api.get("/academic/subjects", {
                params: { academic_year: academicYear }
            });

            const sortedSubjects = [...res.data].sort(
                (a, b) => a.subject_name.localeCompare(b.subject_name)
            );

            setSubjects(sortedSubjects);
        } catch (error) {
            console.error("Failed to load subjects:", error);
        }
    };


    const addSubject = async () => {
        if (!name.trim()) return;

        try {
            await api.post("/academic/subjects", {
                subject_name: name,
                subject_type: group,
                academic_year: academicYear,
                is_active: true
            });
            setName("");
            setGroup("Academic"); // Reset to default
            loadSubjects();
        } catch (error: any) {
            console.error("Failed to add subject:", error);
            const errorMsg = error.response?.data?.error || error.message || "Failed to add subject. Please try again.";
            notify(errorMsg, "error");
        }
    };

    const updateSubject = async (id: number) => {
        if (!editName.trim()) return;

        try {
            await api.put(`/academic/subjects/${id}`, {
                subject_name: editName,
                subject_type: editGroup
            });
            setEditingId(null);
            loadSubjects();
        } catch (error) {
            console.error("Failed to update subject:", error);
            notify("Failed to update subject. Please try again.", "error");
        }
    };

    const toggleStatus = async (id: number, currentStatus: boolean) => {
        try {
            await api.put(`/academic/subjects/${id}`, {
                is_active: !currentStatus
            });
            loadSubjects();
        } catch (error) {
            console.error("Failed to update status:", error);
            notify("Failed to update status.", "error");
        }
    };

    const deleteSubject = async (id: number) => {
        if (!(await confirmDialog("Are you sure you want to delete this subject?"))) return;

        try {
            await api.delete(`/academic/subjects/${id}`);
            loadSubjects();
        } catch (error: any) {
            console.error("Failed to delete subject:", error);
            const errorMsg = error.response?.data?.error || error.message || "Failed to delete subject. Please try again.";
            notify(errorMsg, "error");
        }
    };

    // Fetch Branches for Copy Logic
    useEffect(() => {
        if (currentBranch && currentBranch !== 'All' && currentBranch !== 'All Branches') {
            api.get('/branches').then(res => {
                const branchList = res.data.branches || res.data || [];
                const mappedBranches = branchList.map((b: any) => ({
                    id: b.id,
                    name: b.branch_name,
                    location_name: b.location_name || 'Unknown Location'
                }));
                setAllBranches(mappedBranches);

                const b = branchList.find((br: any) => br.branch_name.toLowerCase() === currentBranch.toLowerCase());
                if (b) {
                    setSourceBranchId(b.id);
                }
            }).catch(err => console.error("Error fetching branches:", err));
        }
    }, [currentBranch]);

    useEffect(() => {
        loadSubjects();
    }, [academicYear]); // Reload if context changes (though unlikely without page reload)

    const toggleCopyTarget = (id: string) => {
        setCopyTargets(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const handleCopySubjects = async () => {
        if (copyTargets.size === 0) {
            notify("Please select at least one branch to copy to.", "warning");
            return;
        }

        if (!confirm(`Are you sure you want to copy subjects to ${copyTargets.size} branches?`)) return;

        setCopying(true);
        try {
            await api.post('/academic/copy-subjects', {
                source_branch_id: sourceBranchId,
                target_branch_ids: Array.from(copyTargets),
                academic_year: academicYear
            });
            notify("Subjects copied successfully!", "success");
            setCopyTargets(new Set());
            setIsCopyDropdownOpen(false);
        } catch (error: any) {
            console.error('Copy failed', error);
            notify(error.response?.data?.error || "Failed to copy subjects.", "error");
        } finally {
            setCopying(false);
        }
    };

    // Prepare Grouped Branches for Copy
    const availableBranches = allBranches.filter(b => String(b.id) !== String(sourceBranchId) && b.name !== 'All Branches' && b.name !== 'All');
    const branchesByLocation: { [key: string]: BranchOption[] } = {};
    availableBranches.forEach(b => {
        if (!branchesByLocation[b.location_name]) {
            branchesByLocation[b.location_name] = [];
        }
        branchesByLocation[b.location_name].push(b);
    });

    return (
        <div className="space-y-4">
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title flex flex-wrap items-center gap-2">
                        <span>Subject Master</span>
                        <span className="badge badge-neutral">
                            Scope: {academicYear}
                        </span>
                    </h2>
                    <p className="page-subtitle">Subjects available for the selected academic year.</p>
                </div>

                {isSpecificBranch && (
                    <div className="relative w-full sm:w-auto" ref={copyDropdownRef}>
                        <button
                            className="btn btn-secondary w-full sm:w-auto"
                            onClick={() => setIsCopyDropdownOpen(!isCopyDropdownOpen)}
                            aria-haspopup="dialog"
                            aria-expanded={isCopyDropdownOpen}
                        >
                            <span>Copy to Branches</span>
                            <span className="text-xs" aria-hidden="true">▼</span>
                        </button>
                        {isCopyDropdownOpen && (
                            <div className="absolute right-0 top-full z-50 mt-1.5 flex max-h-96 w-full flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-lg sm:w-80">
                                <div className="border-b border-neutral-200 px-3 py-2.5 text-sm font-semibold text-neutral-800">
                                    Select Target Branches
                                </div>
                                <div className="min-h-0 flex-1 overflow-y-auto">
                                    {Object.keys(branchesByLocation).length === 0 ? (
                                        <div className="p-4 text-center text-sm text-neutral-500">No other branches available</div>
                                    ) : (
                                        Object.keys(branchesByLocation).map(loc => (
                                            <div key={loc}>
                                                <div className="border-b border-neutral-100 bg-neutral-50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-neutral-600">
                                                    {loc}
                                                </div>
                                                <div className="py-1">
                                                    {branchesByLocation[loc].map(b => (
                                                        <label key={b.id} className="flex min-h-[2.5rem] cursor-pointer items-center gap-3 px-4 py-2 transition-colors hover:bg-primary-50">
                                                            <input
                                                                type="checkbox"
                                                                checked={copyTargets.has(String(b.id))}
                                                                onChange={() => toggleCopyTarget(String(b.id))}
                                                                className="h-4 w-4 shrink-0 accent-primary-600"
                                                            />
                                                            <span className="min-w-0 select-none break-words text-sm font-medium text-neutral-800">{b.name}</span>
                                                        </label>
                                                    ))}
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>
                                <div className="flex justify-end gap-2 border-t border-neutral-200 bg-white px-3 py-2.5">
                                    <button
                                        className="btn btn-ghost btn-sm"
                                        onClick={() => setIsCopyDropdownOpen(false)}
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        className="btn btn-primary btn-sm"
                                        onClick={handleCopySubjects}
                                        disabled={copyTargets.size === 0 || copying}
                                    >
                                        {copying ? 'Copying...' : `Copy to ${copyTargets.size} branch${copyTargets.size !== 1 ? 'es' : ''}`}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Subject categories of this school */}
            {canManageCategories && (
                <div className="card card-body">
                    <h3 className="text-base font-semibold text-neutral-900">Subject categories</h3>
                    <p className="field-hint !mt-0.5">
                        Categories this school uses. Create your own, then choose it as the group when adding a subject.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                        {subjectCategories.map((c) => (
                            <span key={c} className="inline-flex min-h-[2rem] items-center gap-1.5 rounded-full border border-neutral-200 bg-neutral-50 px-3 text-sm text-neutral-800">
                                {c}
                                {!BUILT_IN_CATEGORIES.includes(c) && <span className="badge badge-info">Own</span>}
                                {c !== 'Hifz' && subjectCategories.filter((x) => x !== 'Hifz').length > 1 && (
                                    <button
                                        type="button"
                                        className="-mr-1 inline-flex h-6 w-6 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-200 hover:text-neutral-900"
                                        onClick={() => removeCategory(c)}
                                        disabled={savingCategories}
                                        aria-label={`Remove category ${c}`}
                                    >
                                        ×
                                    </button>
                                )}
                            </span>
                        ))}
                    </div>
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                        <div className="w-full sm:w-64">
                            <label htmlFor="subject-master-new-category" className="label">New category</label>
                            <input
                                id="subject-master-new-category"
                                value={newCategory}
                                onChange={(e) => setNewCategory(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter') addCategory(); }}
                                className="input"
                                maxLength={30}
                                placeholder="For example Languages"
                            />
                        </div>
                        <button
                            type="button"
                            className="btn btn-secondary w-full sm:w-auto"
                            onClick={addCategory}
                            disabled={savingCategories || !newCategory.trim()}
                        >
                            {savingCategories ? 'Saving...' : 'Create category'}
                        </button>
                    </div>
                </div>
            )}

            {/* Add Subject */}
            {!isSpecificBranch ? (
                <div className="alert alert-warning">
                    <p className="font-medium">Please select a specific branch from the top menu to add subjects.</p>
                </div>
            ) : (
                <div className="card card-body">
                    <div className="toolbar">
                        <div className="w-full sm:w-64">
                            <label htmlFor="subject-master-name" className="label">Subject Name</label>
                            <input
                                id="subject-master-name"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                className="input"
                                placeholder="Enter subject name"
                            />
                        </div>

                        <div className="w-full sm:w-44">
                            <label htmlFor="subject-master-group" className="label">Group</label>
                            <select
                                id="subject-master-group"
                                value={group}
                                onChange={(e) => setGroup(e.target.value as SubjectType)}
                                className="select"
                            >
                                {subjectCategories.map((c) => <option key={c} value={c}>{c}</option>)}
                            </select>
                        </div>

                        <button
                            onClick={addSubject}
                            className="btn btn-primary w-full sm:w-auto"
                        >
                            Add Subject
                        </button>
                    </div>
                </div>
            )}

            {/* Subject Table */}
            <div className="table-wrap">
                <table className="data-table table-stack">
                    <thead>
                        <tr>
                            <th>Subject Name</th>
                            <th>Group</th>
                            <th className="w-24 text-center">Status</th>
                            <th>Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        {subjects.map((s) => (
                            <tr key={s.id} className={!s.is_active ? 'bg-neutral-50' : ''}>
                                <td data-label="Subject Name" data-primary>
                                    {editingId === s.id ? (
                                        <input
                                            value={editName}
                                            onChange={(e) => setEditName(e.target.value)}
                                            className="input h-9"
                                            aria-label="Subject name"
                                        />
                                    ) : (
                                        <span className={!s.is_active ? 'text-neutral-400' : ''}>{s.subject_name}</span>
                                    )}
                                </td>

                                <td data-label="Group">
                                    {editingId === s.id ? (
                                        <select
                                            value={editGroup}
                                            onChange={(e) => setEditGroup(e.target.value as SubjectType)}
                                            className="select h-9"
                                            aria-label="Group"
                                        >
                                            {subjectCategories.map((c) => <option key={c} value={c}>{c}</option>)}
                                            {!subjectCategories.includes(editGroup) && <option value={editGroup}>{editGroup}</option>}
                                        </select>
                                    ) : (
                                        <span className={`badge ${s.subject_type === 'Deeniyath' ? 'badge-success' : s.subject_type === 'Non-Scholastic' ? 'badge-warning' : s.subject_type === 'Hifz' ? 'badge-neutral' : 'badge-primary'
                                            }`}>
                                            {s.subject_type || 'Academic'}
                                        </span>
                                    )}
                                </td>

                                {/* Status Toggle */}
                                <td data-label="Status" className="sm:text-center">
                                    <button
                                        onClick={() => toggleStatus(s.id, s.is_active)}
                                        className={`inline-flex h-6 w-11 items-center rounded-full p-1 transition-colors ${s.is_active ? 'bg-accent-500' : 'bg-neutral-300'
                                            }`}
                                        title={s.is_active ? "Click to Deactivate" : "Click to Activate"}
                                        role="switch"
                                        aria-checked={s.is_active}
                                        aria-label={`${s.subject_name} active`}
                                    >
                                        <span className={`block h-4 w-4 transform rounded-full bg-white shadow-md transition-transform ${s.is_active ? 'translate-x-5' : 'translate-x-0'
                                            }`} />
                                    </button>
                                </td>

                                <td className="actions">
                                    <div className="flex flex-wrap gap-2 sm:justify-start">
                                        {editingId === s.id ? (
                                            <>
                                                <button
                                                    className="btn btn-primary btn-sm"
                                                    onClick={() => updateSubject(s.id)}
                                                >
                                                    Save
                                                </button>
                                                <button
                                                    className="btn btn-ghost btn-sm"
                                                    onClick={() => setEditingId(null)}
                                                >
                                                    Cancel
                                                </button>
                                            </>
                                        ) : (
                                            <>
                                                <button
                                                    className="btn btn-secondary btn-sm"
                                                    onClick={() => {
                                                        setEditingId(s.id);
                                                        setEditName(s.subject_name);
                                                        setEditGroup(s.subject_type || "Academic");
                                                    }}
                                                >
                                                    Edit
                                                </button>
                                                <button
                                                    className="btn btn-danger-outline btn-sm"
                                                    onClick={() => deleteSubject(s.id)}
                                                >
                                                    Delete
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

export default SubjectMaster;
