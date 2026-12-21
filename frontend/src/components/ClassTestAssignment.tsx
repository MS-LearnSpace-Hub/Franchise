import React, { useEffect, useState, useRef } from "react";
import api from "../api";
import { AlertTriangle } from "lucide-react";
import { EmptyState, LoadingState, notify } from "../ui";

interface ClassItem {
    id: number;
    name: string;
}

interface TestType {
    id: number; 
    name: string;
}

interface Assignment { 
    class_id: number;
    test_id: number;
    test_order: number;
    status: boolean;
}

interface BranchOption {
    id: number | string;
    name: string;
    location_name: string;
}

interface AcademicYearOption {
    id: number;
    name: string;
}
const ClassTestAssignment: React.FC = () => {
    // --- Metadata State ---
    const [academicYears, setAcademicYears] = useState<AcademicYearOption[]>([]);
    const [branches, setBranches] = useState<BranchOption[]>([]); // Primarily to map names if needed, or unused if strictly readonly

    // --- Selection State ---
    const [selectedYear, setSelectedYear] = useState<string>(""); // Name
    const [selectedBranch, setSelectedBranch] = useState<string>(""); // Name
    const [selectedLocation, setSelectedLocation] = useState<string>(""); // Captured from branch selection logic
    const [isAllBranchesMode, setIsAllBranchesMode] = useState(false);

    // --- Matrix Data State ---
    const [classes, setClasses] = useState<ClassItem[]>([]);
    const [testTypes, setTestTypes] = useState<TestType[]>([]);

    // Map: Key = `${class_id}-${test_id}` -> Assignment
    const [assignmentMap, setAssignmentMap] = useState<Map<string, Assignment>>(new Map());
    const [initialAssignmentMap, setInitialAssignmentMap] = useState<Map<string, Assignment>>(new Map());

    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);

    // --- Copy Feature State ---
    const [copyTargets, setCopyTargets] = useState<Set<string>>(new Set()); // Set of "BranchName|LocationName" strings
    const [isCopyDropdownOpen, setIsCopyDropdownOpen] = useState(false);
    const copyDropdownRef = useRef<HTMLDivElement>(null);
    const [copying, setCopying] = useState(false);

    // --- Initial Load ---
    useEffect(() => {
        const fetchMetadata = async () => {
            try {
                const user = JSON.parse(localStorage.getItem('user') || '{}');
                const storedYear = localStorage.getItem("academicYear");
                const storedBranch = localStorage.getItem("currentBranch");
                const storedLocation = localStorage.getItem("currentLocation");

                // Strictly rely on Global Context
                if (storedBranch === "All Branches" || storedBranch === "All" || !storedBranch) {
                    setIsAllBranchesMode(true);
                    // Even if All Branches, we might need to load metadata to show context, but user can't create.
                    // Actually, if All Branches, we usually just show the warning and stop.
                } else {
                    setIsAllBranchesMode(false);
                    setSelectedBranch(storedBranch);
                    setSelectedLocation(storedLocation || "Hyderabad"); // Default if missing
                }

                // 2. Fetch Academic Years
                const resYears = await api.get("/org/academic-years");
                const yearsList = resYears.data.academic_years || resYears.data || [];
                setAcademicYears(yearsList.map((y: any) => ({ id: y.id, name: y.name })));

                if (storedYear) {
                    const foundYear = yearsList.find((y: any) => y.name === storedYear);
                    if (foundYear) setSelectedYear(foundYear.name);
                    else if (yearsList.length > 0) setSelectedYear(yearsList[0].name);
                } else if (yearsList.length > 0) {
                    setSelectedYear(yearsList[0].name);
                }

                // Fetch branches solely for Copy targets (excluding current)
                const resBranches = await api.get("/branches");
                const branchList = resBranches.data.branches || resBranches.data || [];
                setBranches(branchList.map((b: any) => ({
                    id: b.id,
                    name: b.branch_name,
                    location_name: b.location_name || "Unknown"
                })));

            } catch (err) {
                console.error("Error loading metadata", err);
            }
        };
        fetchMetadata();

        // Click outside listener for copy dropdown
        function handleClickOutside(event: MouseEvent) {
            if (copyDropdownRef.current && !copyDropdownRef.current.contains(event.target as Node)) {
                setIsCopyDropdownOpen(false);
            }
        }
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);


    // --- Fetch Matrix Data ---
    const fetchMatrix = async () => {
        if (!selectedYear || !selectedBranch || isAllBranchesMode) return;
        setLoading(true);
        try {
            const res = await api.get("/class-tests/matrix", {
                params: {
                    academic_year: selectedYear,
                    branch: selectedBranch
                }
            });

            setClasses(res.data.classes);
            setTestTypes(res.data.test_types);

            const newMap = new Map<string, Assignment>();
            res.data.assignments.forEach((a: Assignment) => {
                newMap.set(`${a.class_id}-${a.test_id}`, a);
            });
            setAssignmentMap(newMap);
            // Deep copy for initial state tracking
            const initialMap = new Map<string, Assignment>();
            res.data.assignments.forEach((a: Assignment) => {
                initialMap.set(`${a.class_id}-${a.test_id}`, { ...a });
            });
            setInitialAssignmentMap(initialMap);

        } catch (e) {
            console.error("Error fetching matrix", e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchMatrix();
    }, [selectedYear, selectedBranch, isAllBranchesMode]);


    // --- Handlers ---

    // Helper: Get next available order for a class
    const getNextOrder = (classId: number, currentMap: Map<string, Assignment>) => {
        let maxOrder = 0;
        for (const [key, val] of currentMap.entries()) {
            if (key.startsWith(`${classId}-`) && val.status) {
                if (val.test_order > maxOrder) maxOrder = val.test_order;
            }
        }
        return maxOrder + 1;
    };

    const handleCheck = (classId: number, testId: number, checked: boolean) => {
        const key = `${classId}-${testId}`;
        const newMap = new Map(assignmentMap);

        if (checked) {
            // Assigning
            const existing = newMap.get(key);
            if (existing) {
                newMap.set(key, { ...existing, status: true });
            } else {
                const nextOrder = getNextOrder(classId, newMap);
                newMap.set(key, {
                    class_id: classId,
                    test_id: testId,
                    test_order: nextOrder,
                    status: true
                });
            }
        } else {
            // Unassigning
            const existing = newMap.get(key);
            if (existing) {
                newMap.set(key, { ...existing, status: false });
            }
        }
        setAssignmentMap(newMap);
    };

    // Toggle Column (Test Type)
    const toggleColumn = (testId: number) => {
        const newMap = new Map(assignmentMap);
        let allChecked = true;

        // Check current state
        for (const cls of classes) {
            const key = `${cls.id}-${testId}`;
            const entry = newMap.get(key);
            if (!entry || !entry.status) {
                allChecked = false;
                break;
            }
        }

        // Toggle
        classes.forEach(cls => {
            const key = `${cls.id}-${testId}`;
            if (allChecked) {
                // Uncheck all
                const existing = newMap.get(key);
                if (existing) newMap.set(key, { ...existing, status: false });
            } else {
                // Check all
                const existing = newMap.get(key);
                if (existing) {
                    if (!existing.status) newMap.set(key, { ...existing, status: true });
                } else {
                    const nextOrder = getNextOrder(cls.id, newMap);
                    newMap.set(key, {
                        class_id: cls.id,
                        test_id: testId,
                        test_order: nextOrder,
                        status: true
                    });
                }
            }
        });
        setAssignmentMap(newMap);
    };

    // Toggle Row (Class)
    const toggleRow = (classId: number) => {
        const newMap = new Map(assignmentMap);
        let allChecked = true;

        for (const t of testTypes) {
            const key = `${classId}-${t.id}`;
            const entry = newMap.get(key);
            if (!entry || !entry.status) {
                allChecked = false;
                break;
            }
        }

        testTypes.forEach(t => {
            const key = `${classId}-${t.id}`;
            if (allChecked) {
                // Uncheck all
                const existing = newMap.get(key);
                if (existing) newMap.set(key, { ...existing, status: false });
            } else {
                // Check all
                const existing = newMap.get(key);
                if (existing) {
                    if (!existing.status) newMap.set(key, { ...existing, status: true });
                } else {
                    // Need to be careful about getNextOrder in loop. 
                    // Since we are modifying newMap in place, getNextOrder should see previous additions if we calculate correctly.
                    // But getNextOrder iterates newMap. So it should work!
                    const nextOrder = getNextOrder(classId, newMap);
                    newMap.set(key, {
                        class_id: classId,
                        test_id: t.id,
                        test_order: nextOrder,
                        status: true
                    });
                }
            }
        });
        setAssignmentMap(newMap);
    };


    const handleOrderChange = (classId: number, testId: number, order: number) => {
        const key = `${classId}-${testId}`;
        const newMap = new Map(assignmentMap);
        const existing = newMap.get(key);
        if (existing) {
            newMap.set(key, { ...existing, test_order: order });
            setAssignmentMap(newMap);
        }
    };

    const handleSave = async () => {
        if (!selectedYear || !selectedBranch) return;
        setSaving(true);

        const promises: Promise<any>[] = [];

        // Check for duplicate orders in a class
        for (const cls of classes) {
            const orders = new Set<number>();
            for (const test of testTypes) {
                const key = `${cls.id}-${test.id}`;
                const item = assignmentMap.get(key);
                if (item && item.status) {
                    if (orders.has(item.test_order)) {
                        notify(`Duplicate order number ${item.test_order} in Class ${cls.name}. Please fix before saving.`, "warning");
                        setSaving(false);
                        return;
                    }
                    orders.add(item.test_order);
                }
            }
        }

        // Identify changes
        assignmentMap.forEach((val, key) => {
            const initial = initialAssignmentMap.get(key);
            let hasChanged = false;
            if (!initial) {
                // New item
                if (val.status) hasChanged = true;
            } else {
                // Existing item
                if (initial.status !== val.status || initial.test_order !== val.test_order) {
                    hasChanged = true;
                }
            }

            if (hasChanged) {
                promises.push(api.post('/class-tests/assign', {
                    academic_year: selectedYear,
                    branch: selectedBranch,
                    location: selectedLocation,
                    class_id: val.class_id,
                    test_id: val.test_id,
                    test_order: val.test_order,
                    status: val.status
                }));
            }
        });

        try {
            await Promise.all(promises);
            notify("Assignments saved successfully", "success");
            fetchMatrix(); // Refresh
        } catch (e: any) {
            console.error("Save error", e);
            notify("Error saving: " + (e.response?.data?.error || e.message), "error");
        } finally {
            setSaving(false);
        }
    };

    // --- Copy Logic ---
    const branchesByLocation: { [key: string]: BranchOption[] } = {};
    branches.filter(b => b.name !== selectedBranch && b.name !== 'All Branches').forEach(b => {
        if (!branchesByLocation[b.location_name]) branchesByLocation[b.location_name] = [];
        branchesByLocation[b.location_name].push(b);
    });

    const handleCopy = async () => {
        if (copyTargets.size === 0) { notify("Select target branches", "warning"); return; }
        if (!confirm(`Copy assignments to ${copyTargets.size} branches?`)) return;

        setCopying(true);
        try {
            for (const targetKey of Array.from(copyTargets)) {
                // targetKey is "BranchName|LocationName" - we need both
                const [targetBranch, targetLocation] = targetKey.split('|');

                await api.post('/class-tests/copy', {
                    from_branch: selectedBranch,
                    to_branch: targetBranch,
                    to_location: targetLocation,
                    academic_year: selectedYear
                });
            }
            notify("Copy successful", "success");
            setIsCopyDropdownOpen(false);
            setCopyTargets(new Set());
        } catch (e: any) {
            notify("Copy failed: " + e.message, "error");
        } finally {
            setCopying(false);
        }
    };

    if (isAllBranchesMode) {
        return (
            <div className="space-y-4">
                <div className="alert alert-warning">
                    <AlertTriangle className="mt-0.5 shrink-0" size={20} aria-hidden="true" />
                    <div className="min-w-0">
                        <h3 className="font-semibold">Cannot create tests in "All Branches" mode.</h3>
                        <p className="mt-0.5">Please select a specific branch from the header to create or modify assignments.</p>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title">Assign Tests to Classes</h2>
                    <p className="page-subtitle">Tick the tests each class takes and set their order.</p>
                </div>
            </div>

            {/* Filters */}
            <div className="card card-body">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:max-w-2xl">
                    <div className="min-w-0">
                        <span className="label">Academic Year</span>
                        <div className="flex h-10 items-center rounded-md border border-neutral-200 bg-neutral-100 px-3 text-sm font-medium text-neutral-700">
                            <span className="truncate">{selectedYear || "Loading..."}</span>
                        </div>
                    </div>
                    <div className="min-w-0">
                        <span className="label">Branch</span>
                        <div className="flex h-10 items-center rounded-md border border-neutral-200 bg-neutral-100 px-3 text-sm font-medium text-neutral-700">
                            <span className="truncate">{selectedBranch || "Loading..."}</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Matrix */}
            <div className="table-wrap">
                <table className="data-table">
                    <thead>
                        <tr>
                            <th className="sticky left-0 z-10 border-r border-neutral-200">Class</th>
                            {testTypes.map(t => (
                                <th key={t.id} className="min-w-[100px] border-r border-neutral-200 text-center">
                                    <div>{t.name}</div>
                                    <input
                                        type="checkbox"
                                        className="mt-1 h-4 w-4 cursor-pointer accent-primary-600"
                                        title={`Assign ${t.name} to all classes`}
                                        aria-label={`Assign ${t.name} to all classes`}
                                        onClick={(e) => { e.stopPropagation(); toggleColumn(t.id); }}
                                    />
                                </th>
                            ))}
                            <th className="min-w-[50px] text-center">
                                All
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {classes.map(cls => (
                            <tr key={cls.id}>
                                <td className="sticky left-0 z-[1] whitespace-nowrap border-r border-neutral-200 !bg-neutral-50 font-semibold">{cls.name}</td>
                                {testTypes.map(t => {
                                    const key = `${cls.id}-${t.id}`;
                                    const entry = assignmentMap.get(key);
                                    const isChecked = entry?.status || false;
                                    const order = entry?.test_order;

                                    return (
                                        <td key={t.id} className="border-r border-neutral-100 text-center">
                                            <div className="flex items-center justify-center gap-2">
                                                <input
                                                    type="checkbox"
                                                    checked={isChecked}
                                                    onChange={e => handleCheck(cls.id, t.id, e.target.checked)}
                                                    className="h-4 w-4 cursor-pointer accent-primary-600"
                                                    aria-label={`${t.name} for ${cls.name}`}
                                                />
                                                {isChecked && (
                                                    <div className="flex items-center">
                                                        <span className="mr-1 text-xs text-neutral-500" aria-hidden="true">(</span>
                                                        <input
                                                            type="number"
                                                            inputMode="numeric"
                                                            value={order || ''}
                                                            onChange={e => handleOrderChange(cls.id, t.id, parseInt(e.target.value) || 0)}
                                                            className="input-compact no-spinner h-7 w-10 rounded border border-neutral-300 p-0.5 text-center text-xs"
                                                            aria-label={`Order of ${t.name} for ${cls.name}`}
                                                        />
                                                        <span className="ml-1 text-xs text-neutral-500" aria-hidden="true">)</span>
                                                    </div>
                                                )}
                                            </div>
                                        </td>
                                    );
                                })}
                                {/* Row Check All */}
                                <td className="text-center">
                                    <input
                                        type="checkbox"
                                        className="h-4 w-4 cursor-pointer accent-primary-600"
                                        title={`Assign all tests to ${cls.name}`}
                                        aria-label={`Assign all tests to ${cls.name}`}
                                        onClick={(e) => { e.stopPropagation(); toggleRow(cls.id); }}
                                    />
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {loading && <LoadingState label="Loading..." />}
                {!loading && classes.length === 0 && (
                    <EmptyState title="No data" description="No data. Please verify Academic Year and Branch selection." />
                )}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                {/* Copy Button */}
                <div className="relative w-full sm:w-auto" ref={copyDropdownRef}>
                    <button
                        onClick={() => setIsCopyDropdownOpen(!isCopyDropdownOpen)}
                        className="btn btn-secondary w-full sm:w-auto"
                        aria-haspopup="dialog"
                        aria-expanded={isCopyDropdownOpen}
                    >
                        Copy to Branches ▼
                    </button>
                    {isCopyDropdownOpen && (
                        <div className="absolute bottom-full left-0 z-20 mb-1.5 flex max-h-80 w-full flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-lg sm:w-72">
                            <div className="border-b border-neutral-200 bg-neutral-50 px-3 py-2.5 text-sm font-semibold text-neutral-800">Select Target Branches</div>
                            <div className="min-h-0 flex-1 overflow-y-auto">
                                {Object.keys(branchesByLocation).map(loc => (
                                    <div key={loc}>
                                        <div className="bg-neutral-100 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-600">{loc}</div>
                                        {branchesByLocation[loc].map(b => {
                                            const compositeKey = `${b.name}|${b.location_name}`;
                                            return (
                                                <label key={b.id} className="flex min-h-[2.5rem] cursor-pointer items-center gap-3 px-3 py-2 hover:bg-primary-50">
                                                    <input
                                                        type="checkbox"
                                                        className="h-4 w-4 shrink-0 accent-primary-600"
                                                        checked={copyTargets.has(compositeKey)}
                                                        onChange={() => {
                                                            const s = new Set(copyTargets);
                                                            if (s.has(compositeKey)) s.delete(compositeKey);
                                                            else s.add(compositeKey);
                                                            setCopyTargets(s);
                                                        }}
                                                    />
                                                    <span className="min-w-0 break-words text-sm">{b.name}</span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                ))}
                            </div>
                            <div className="flex justify-end border-t border-neutral-200 px-3 py-2.5">
                                <button
                                    onClick={handleCopy}
                                    disabled={copying || copyTargets.size === 0}
                                    className="btn btn-primary btn-sm"
                                >
                                    {copying ? 'Copying...' : 'Confirm'}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
                <div className="form-actions">
                    <button
                        onClick={() => fetchMatrix()}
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
                        {saving ? 'Saving...' : 'Save Test'}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default ClassTestAssignment;
