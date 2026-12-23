import React, { useEffect, useState, useRef } from "react";
import api from "../api";
import { useSchoolSettings } from "../hooks/useSchoolSettings";
import { canWrite } from "../utils/permissions";
import { EmptyState, LoadingState, notify } from "../ui";

interface Option {
    id: number | string;
    name: string;
}

interface BranchOption extends Option {
    location_name: string;
} 

interface Subject {
    id: number;
    name: string;
    type: string; // 'Academic' or 'Deeniyath' 
}

interface ClassItem {
    id: number;
    name: string;
}

const ClassSubjectAssignment: React.FC = () => {
    // Subject categories this school uses (School Management)
    const { subjectCategories } = useSchoolSettings();
    // Dropdown Data
    const [classes, setClasses] = useState<ClassItem[]>([]);
    const [subjects, setSubjects] = useState<Subject[]>([]);
    const [branches, setBranches] = useState<BranchOption[]>([]);
    const [academicYears, setAcademicYears] = useState<Option[]>([]);

    // Selections
    const [selectedBranch, setSelectedBranch] = useState<string>("");
    const [selectedYear, setSelectedYear] = useState<string>("");
    const [selectedSubjectType, setSelectedSubjectType] = useState<string>("Academic");

    // Matrix Data: map of "classId-subjectId" -> boolean
    const [assignments, setAssignments] = useState<Set<string>>(new Set());
    const [loading, setLoading] = useState(false);

    // Copy Feature State
    const [copyTargets, setCopyTargets] = useState<Set<string>>(new Set());
    const [isCopyDropdownOpen, setIsCopyDropdownOpen] = useState(false);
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


    // Initial Load
    useEffect(() => {
        const fetchMetadata = async () => {
            try {
                // Get user from localStorage
                const user = JSON.parse(localStorage.getItem('user') || '{}');

                // Auto-populate from Header (LocalStorage)
                const storedYear = localStorage.getItem("academicYear");
                let storedBranch = localStorage.getItem("currentBranch");

                // Fallback: If no storedBranch but user has a branch, use user.branch
                if (!storedBranch && user.branch) {
                    storedBranch = user.branch;
                }

                // Fetch Classes
                const resClasses = await api.get("/classes");
                const classList = resClasses.data.classes || resClasses.data || [];
                setClasses(classList.map((c: any) => ({ id: c.id, name: c.class_name })));



                // Fetch Branches (And Filter based on Context)
                const resBranches = await api.get("/branches");
                const branchList = resBranches.data.branches || resBranches.data || [];

                let formattedBranches: BranchOption[] = Array.isArray(branchList) ? branchList.map((b: any) => ({
                    id: b.id,
                    name: b.branch_name,
                    branch_name: b.branch_name,
                    branch_code: b.branch_code,
                    location_name: b.location_name || "Unknown Location"
                })) : [];

                // Check user role
                const isAdmin = canWrite(user, 'academic.management.class-subject-assignment');

                // Find the branch that matches storedBranch from Header
                const matchedBranch = formattedBranches.find((b: any) =>
                    b.name === storedBranch ||
                    b.branch_name === storedBranch ||
                    b.branch_code === storedBranch
                );

                if (isAdmin) {
                    // Admin: Show All option + all branches
                    // We keep 'All' for the main dropdown, but for Copy destinations we exclude 'All'
                    const allOption = {
                        id: "All",
                        name: "All Branches",
                        branch_name: "All Branches",
                        branch_code: "ALL",
                        location_name: "Global"
                    };
                    setBranches([allOption, ...formattedBranches]);

                    if (storedBranch === "All" || storedBranch === "All Branches") {
                        setSelectedBranch("All");
                    } else if (matchedBranch) {
                        setSelectedBranch(String(matchedBranch.id));
                    } else {
                        setSelectedBranch("All");
                    }
                } else {
                    // Non-Admin: Show only their branch
                    if (matchedBranch) {
                        setBranches([matchedBranch]);
                        setSelectedBranch(String(matchedBranch.id));
                    } else {
                        console.warn("User branch not found in branch list:", storedBranch);
                        setBranches(formattedBranches);
                        if (formattedBranches.length > 0) {
                            setSelectedBranch(String(formattedBranches[0].id));
                        }
                    }
                }

                // Academic Years
                const resAcademicYears = await api.get("/org/academic-years");
                const academicYearsList = resAcademicYears.data.academic_years || resAcademicYears.data || [];
                setAcademicYears(academicYearsList.map((y: any) => ({ id: y.id, name: y.name })));

                if (storedYear) {
                    const foundYear = academicYearsList.find((y: any) => y.name.trim() === storedYear.trim());
                    if (foundYear) {
                        setSelectedYear(foundYear.id.toString());
                    } else if (academicYearsList.length > 0) {
                        setSelectedYear(academicYearsList[0].id.toString());
                    }
                } else if (academicYearsList.length > 0) {
                    setSelectedYear(academicYearsList[0].id.toString());
                }
            } catch (err) {
                console.error("Error loading metadata", err);
            }
        };
        fetchMetadata();
    }, []);

    // Fetch Subjects when Academic Year changes
    useEffect(() => {
        const fetchSubjects = async () => {
            if (!selectedYear) {
                setSubjects([]);
                return;
            }

            // Resolve Year Name
            const yearObj = academicYears.find(y => String(y.id) === String(selectedYear));
            const academicYearName = yearObj ? yearObj.name : "";

            try {
                // Fetch subjects specific to this academic year
                // Note: The backend logic creates subjects with an academic_year string.
                const resSubjects = await api.get("/academic/subjects", {
                    params: { academic_year: academicYearName }
                });

                setSubjects(resSubjects.data.map((s: any) => ({
                    id: s.id,
                    name: s.subject_name,
                    type: s.subject_type || "Academic"
                })));
            } catch (err) {
                console.error("Error loading subjects", err);
                setSubjects([]);
            }
        };

        // Only fetch if we have academic years loaded
        if (academicYears.length > 0) {
            fetchSubjects();
        }
    }, [selectedYear, academicYears]);

    // Fetch Existing Assignments for Matrix (Load Initial State)
    useEffect(() => {
        const fetchMatrixData = async () => {
            if (!selectedYear || !selectedBranch) return;

            setLoading(true);
            try {
                const res = await api.get("/academic/assigned-subjects", {
                    params: {
                        academic_year_id: selectedYear,
                        branch_id: selectedBranch === "All" ? undefined : selectedBranch
                    }
                });

                const assignmentSet = new Set<string>();
                res.data.forEach((a: any) => {
                    const subj = subjects.find(s => s.name === a.subject_name);
                    if (subj) {
                        assignmentSet.add(`${a.class_id}-${subj.id}`);
                    }
                });
                setAssignments(assignmentSet);
                setInitialAssignments(new Set(assignmentSet));

            } catch (error) {
                console.error("Failed to fetch matrix data", error);
            } finally {
                setLoading(false);
            }
        };

        if (subjects.length > 0) {
            fetchMatrixData();
        }
    }, [selectedYear, selectedBranch, subjects]);


    // Local State Toggle (Sync with local Set only)
    const handleToggle = (classId: number, subjectId: number) => {
        const key = `${classId}-${subjectId}`;
        const newSet = new Set(assignments);
        if (newSet.has(key)) {
            newSet.delete(key);
        } else {
            newSet.add(key);
        }
        setAssignments(newSet);
    };

    // Check All for a Subject Row (Horizontal)
    const handleCheckAllRow = (subjectId: number) => {
        const newSet = new Set(assignments);
        let allChecked = true;

        // Check if all visible classes are already checked
        for (const cls of classes) {
            if (!newSet.has(`${cls.id}-${subjectId}`)) {
                allChecked = false;
                break;
            }
        }

        // Toggle: If all checked, uncheck all. Else check all.
        classes.forEach(cls => {
            const key = `${cls.id}-${subjectId}`;
            if (allChecked) {
                newSet.delete(key); // Uncheck all
            } else {
                newSet.add(key); // Check all
            }
        });
        setAssignments(newSet);
    };

    // NEW: Check All for a Class Column (Vertical)
    const handleCheckAllColumn = (classId: number) => {
        const newSet = new Set(assignments);
        let allChecked = true;

        // Check if all visible subjects are already checked for this class
        for (const subj of filteredSubjects) {
            if (!newSet.has(`${classId}-${subj.id}`)) {
                allChecked = false;
                break;
            }
        }

        // Toggle: If all checked, uncheck all. Else check all.
        filteredSubjects.forEach(subj => {
            const key = `${classId}-${subj.id}`;
            if (allChecked) {
                newSet.delete(key); // Uncheck all
            } else {
                newSet.add(key); // Check all
            }
        });
        setAssignments(newSet);
    };

    // Filter Subjects by Type
    const filteredSubjects = subjects.filter(s =>
        selectedSubjectType === "All" || s.type === selectedSubjectType
    );

    // Save Changes
    const [saving, setSaving] = useState(false);
    const [initialAssignments, setInitialAssignments] = useState<Set<string>>(new Set());

    const handleSave = async () => {
        if (!selectedYear || !selectedBranch) return;
        setSaving(true);

        // Calculate Diff
        const updates: any[] = [];

        // 1. Find Added (Present in Current NOT in Initial)
        assignments.forEach(key => {
            if (!initialAssignments.has(key)) {
                const [cId, sId] = key.split('-');
                updates.push({ class_id: parseInt(cId), subject_id: parseInt(sId), action: "assign" });
            }
        });

        // 2. Find Removed (Present in Initial NOT in Current)
        initialAssignments.forEach(key => {
            if (!assignments.has(key)) {
                const [cId, sId] = key.split('-');
                updates.push({ class_id: parseInt(cId), subject_id: parseInt(sId), action: "remove" });
            }
        });

        if (updates.length === 0) {
            notify("No changes to save.", "info");
            setSaving(false);
            return;
        }

        try {
            await api.post("/academic/manage-subject-assignment/bulk", {
                updates: updates,
                academic_year_id: selectedYear,
                branch_id: selectedBranch,
                location_id: 1
            });

            // On success, update Initial to match Current
            setInitialAssignments(new Set(assignments));
            notify("Assignments saved successfully!", "success");
        } catch (error: any) {
            console.error("Failed to save assignments", error);
            let alertMessage = "Failed to save assignments. Please check the console for details.";

            if (error.response && error.response.data) {
                // Check for the specific "in use by students" message
                const inUseMessages = error.response.data.details && Array.isArray(error.response.data.details)
                    ? error.response.data.details.filter((detail: string) => detail.includes("is assigned to students"))
                    : [];

                if (inUseMessages.length > 0) {
                    alertMessage = "Students assigned to this subject. Unable to unassign.";
                    // If there are multiple specific messages, append them
                } else if (error.response.data.error) {
                    alertMessage = error.response.data.error;
                }
            }
            notify(alertMessage, "error");
            setAssignments(new Set(initialAssignments)); // Revert state to initial on save failure
        } finally {
            setSaving(false);
        }
    };

    // Copy Targets Logic
    const toggleCopyTarget = (branchId: string) => {
        const newTargets = new Set(copyTargets);
        if (newTargets.has(branchId)) {
            newTargets.delete(branchId);
        } else {
            newTargets.add(branchId);
        }
        setCopyTargets(newTargets);
    };

    // Group Available Branches by Location
    // Exclude currently selected branch and "All"
    const availableBranches = branches.filter(b => b.id !== "All" && String(b.id) !== selectedBranch);

    const branchesByLocation: { [key: string]: BranchOption[] } = {};
    availableBranches.forEach(b => {
        if (!branchesByLocation[b.location_name]) {
            branchesByLocation[b.location_name] = [];
        }
        branchesByLocation[b.location_name].push(b);
    });

    const [copying, setCopying] = useState(false);

    const handleCopy = async () => {
        if (copyTargets.size === 0) {
            notify("Please select at least one branch to copy to.", "warning");
            return;
        }

        if (!confirm(`Are you sure you want to copy assignments to ${copyTargets.size} branches?\n(Merge Mode: Only missing assignments will be added)`)) {
            return;
        }

        setCopying(true);
        try {
            await api.post("/academic/copy-subject-assignments", {
                source_branch_id: selectedBranch,
                target_branch_ids: Array.from(copyTargets),
                academic_year_id: selectedYear
            });
            notify("Assignments copied successfully!", "success");
            setCopyTargets(new Set()); // Reset selections
            setIsCopyDropdownOpen(false);
        } catch (error: any) {
            console.error("Copy failed", error);
            notify(error.response?.data?.error || "Failed to copy assignments.", "error");
        } finally {
            setCopying(false);
        }
    };

    return (
        <div className="space-y-4">
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title">Class-Subject Assignment</h2>
                    <p className="page-subtitle">Tick the subjects taught in each class.</p>
                </div>
            </div>

            {/* Filters */}
            <div className="card card-body">
                <div className="form-grid">
                    <div>
                        <label htmlFor="csa-year" className="label">Academic Year</label>
                        <select
                            id="csa-year"
                            className="select"
                            value={selectedYear}
                            disabled={true}
                            onChange={e => setSelectedYear(e.target.value)}
                        >
                            <option value="">Select Year</option>
                            {academicYears.map(y => <option key={y.id} value={y.id}>{y.name}</option>)}
                        </select>
                    </div>

                    <div>
                        <label htmlFor="csa-branch" className="label">Branch</label>
                        <select
                            id="csa-branch"
                            className="select"
                            value={selectedBranch}
                            disabled={true}
                            onChange={e => setSelectedBranch(e.target.value)}
                        >
                            <option value="">Select Branch</option>
                            {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                        </select>
                    </div>

                    <div>
                        <label htmlFor="csa-group" className="label">Subject Group</label>
                        <select
                            id="csa-group"
                            className="select"
                            value={selectedSubjectType}
                            onChange={e => setSelectedSubjectType(e.target.value)}
                        >
                            {subjectCategories.map((c) => <option key={c} value={c}>{c}</option>)}
                            <option value="All">All Types</option>
                        </select>
                    </div>
                </div>
            </div>

            {/* Matrix Table */}
            <div className="table-wrap">
                <table className="data-table">
                    <thead>
                        <tr>
                            <th className="sticky left-0 z-10 min-w-[150px] border-r border-neutral-200">Subjects \ Classes</th>
                            {classes.map(c => (
                                <th key={c.id} className="min-w-[60px] border-r border-neutral-200 text-center">
                                    <div className="flex flex-col items-center gap-1">
                                        <span>{c.name}</span>
                                        <button
                                            onClick={() => handleCheckAllColumn(c.id)}
                                            className="rounded bg-primary-100 px-2 py-1 text-xs font-medium normal-case tracking-normal text-primary-700 hover:bg-primary-200"
                                            title="Check/Uncheck all subjects for this class"
                                            aria-label={`Check or uncheck all subjects for ${c.name}`}
                                        >
                                            ✓ All
                                        </button>
                                    </div>
                                </th>
                            ))}
                            <th className="min-w-[80px] text-center">Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading && assignments.size === 0 ? (
                            <tr><td colSpan={classes.length + 2}><LoadingState label="Loading Assignments..." /></td></tr>
                        ) : filteredSubjects.map(s => (
                            <tr key={s.id}>
                                <td className="sticky left-0 z-[1] border-r border-neutral-200 !bg-neutral-50 font-medium">
                                    {s.name}
                                </td>
                                {classes.map(c => {
                                    const key = `${c.id}-${s.id}`;
                                    const isAssigned = assignments.has(key);

                                    return (
                                        <td key={c.id} className="border-r border-neutral-100 text-center">
                                            <div className="flex h-full items-center justify-center">
                                                <input
                                                    type="checkbox"
                                                    checked={isAssigned}
                                                    onChange={() => handleToggle(c.id, s.id)}
                                                    className="h-5 w-5 cursor-pointer accent-primary-600"
                                                    aria-label={`${s.name} for ${c.name}`}
                                                />
                                            </div>
                                        </td>
                                    );
                                })}
                                {/* Action Column: Check All Row */}
                                <td className="text-center">
                                    <button
                                        onClick={() => handleCheckAllRow(s.id)}
                                        className="btn btn-secondary btn-sm"
                                        title="Toggle All Classes for this Subject"
                                    >
                                        Check/Uncheck All
                                    </button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {filteredSubjects.length === 0 && (
                    <EmptyState title="No subjects found" description="No subjects found for selected group." />
                )}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                {/* Copy Section Button */}
                <div className="w-full sm:w-auto">
                    {selectedBranch && selectedBranch !== "All" && (
                        <div className="relative" ref={copyDropdownRef}>
                            <button
                                className="btn btn-secondary w-full sm:w-auto"
                                onClick={() => setIsCopyDropdownOpen(!isCopyDropdownOpen)}
                                aria-haspopup="dialog"
                                aria-expanded={isCopyDropdownOpen}
                            >
                                <span>Copy to Branches</span>
                                <span className="text-xs" aria-hidden="true">▼</span>
                            </button>
                            {/* Grouped Dropdown */}
                            {isCopyDropdownOpen && (
                                <div className="absolute bottom-full left-0 z-20 mb-1.5 flex max-h-80 w-full flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-lg sm:w-72">
                                    <div className="border-b border-neutral-200 px-3 py-2.5 text-sm font-semibold text-neutral-800">
                                        Select Target Branches
                                    </div>
                                    <div className="min-h-0 flex-1 overflow-y-auto">
                                        {Object.keys(branchesByLocation).length === 0 ? (
                                            <div className="p-4 text-center text-sm text-neutral-500">No other branches available</div>
                                        ) : (
                                            Object.keys(branchesByLocation).map(loc => (
                                                <div key={loc}>
                                                    {/* Header - Clean & Bold */}
                                                    <div className="border-b border-neutral-100 bg-neutral-50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-neutral-600">
                                                        {loc}
                                                    </div>
                                                    {/* Items - Indented */}
                                                    <div className="py-1">
                                                        {branchesByLocation[loc].map(b => (
                                                            <label key={b.id} className="flex min-h-[2.5rem] cursor-pointer items-center gap-3 px-4 py-2 transition-colors hover:bg-primary-50">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={copyTargets.has(String(b.id))}
                                                                    onChange={() => toggleCopyTarget(String(b.id))}
                                                                    className="h-4 w-4 shrink-0 accent-primary-600"
                                                                />
                                                                <span className="min-w-0 break-words text-sm text-neutral-700">{b.name}</span>
                                                            </label>
                                                        ))}
                                                    </div>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                    <div className="flex items-center justify-between gap-2 border-t border-neutral-200 bg-white px-3 py-2.5">
                                        <span className="text-xs text-neutral-500">{copyTargets.size} selected</span>
                                        <button
                                            onClick={handleCopy}
                                            disabled={copying || copyTargets.size === 0}
                                            className="btn btn-primary btn-sm"
                                        >
                                            {copying ? "Copying..." : "Confirm Copy"}
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                <div className="form-actions">
                    <button
                        onClick={() => {
                            // Reset to initial assignments
                            setAssignments(new Set(initialAssignments));
                        }}
                        disabled={saving}
                        className="btn btn-secondary w-full sm:w-auto"
                    >
                        Cancel
                    </button>

                    <button
                        onClick={handleSave}
                        disabled={saving}
                        className="btn btn-primary w-full sm:w-auto"
                    >
                        {saving ? "Saving..." : "Save Assignments"}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default ClassSubjectAssignment;