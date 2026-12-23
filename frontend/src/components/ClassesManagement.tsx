import React, { useState, useEffect, useRef } from 'react';
import api from '../api';
import { EmptyState, LoadingState, Modal, notify } from '../ui';

interface Branch {
    id: number;
    branch_name: string;
    branch_code: string;
    location_name?: string;
}

interface SectionDetail {
    id: number;
    name: string;
    strength: number;
    branch_id: number;
}

interface ClassData {
    id: number;
    class_name: string;
    class_teacher?: string;
    class_monitor?: string;
    total_students?: number;
    section?: string;
    sections?: SectionDetail[];
}

interface SectionData {
    id: number;
    name: string;
    studentStrength: string;
}

interface ClassesManagementProps {
    navigateTo?: (page: any) => void;
}

const ClassesManagement: React.FC<ClassesManagementProps> = ({ navigateTo }) => {
    const [viewMode, setViewMode] = useState<'list' | 'create'>('list');
    const [selectedClass, setSelectedClass] = useState<string>('all');
    const [selectedSection, setSelectedSection] = useState<string>('all');
    const [classes, setClasses] = useState<ClassData[]>([]);
    const [newClassName, setNewClassName] = useState('');
    const [selectedBranch, setSelectedBranch] = useState('');
    const [classSummary, setClassSummary] = useState<ClassData[]>([]); // For Create View Summary
    const [branches, setBranches] = useState<Branch[]>([]);
    const [masterClasses, setMasterClasses] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);

    // Form State
    const [sections, setSections] = useState<SectionData[]>([{ id: 1, name: '', studentStrength: '' }]);

    // Copy Feature State
    const [copyTargets, setCopyTargets] = useState<Set<string>>(new Set());
    const [isCopyDropdownOpen, setIsCopyDropdownOpen] = useState(false);
    const copyDropdownRef = useRef<HTMLDivElement>(null);
    const [copying, setCopying] = useState(false);

    // Order Modal State
    const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
    const [orderBranchId, setOrderBranchId] = useState('');
    const [orderClasses, setOrderClasses] = useState<any[]>([]);
    const [savingOrder, setSavingOrder] = useState(false);

    useEffect(() => {
        let cancelled = false;

        if (isOrderModalOpen && orderBranchId && orderBranchId !== 'all') {
            api.get(`/classes?branch=${orderBranchId}`).then(res => {
                if (!cancelled && res.data && res.data.classes) {
                    setOrderClasses(res.data.classes);
                }
            }).catch(console.error);
        } else {
            setOrderClasses([]);
        }

        return () => {
            cancelled = true;
        };
    }, [isOrderModalOpen, orderBranchId]);
    const moveOrder = (index: number, direction: 'up' | 'down') => {
        const newClasses = [...orderClasses];
        if (direction === 'up' && index > 0) {
            [newClasses[index - 1], newClasses[index]] = [newClasses[index], newClasses[index - 1]];
        } else if (direction === 'down' && index < newClasses.length - 1) {
            [newClasses[index + 1], newClasses[index]] = [newClasses[index], newClasses[index + 1]];
        }
        setOrderClasses(newClasses);
    };

    const setSpecificOrder = (currentIndex: number, newIndexStr: string) => {
        if (!newIndexStr) return;
        let newIndex = parseInt(newIndexStr, 10) - 1;
        if (isNaN(newIndex)) return;
        if (newIndex < 0) newIndex = 0;
        if (newIndex >= orderClasses.length) newIndex = orderClasses.length - 1;

        if (newIndex === currentIndex) return;

        const newClasses = [...orderClasses];
        const [movedItem] = newClasses.splice(currentIndex, 1);
        newClasses.splice(newIndex, 0, movedItem);
        setOrderClasses(newClasses);
    };

    const handleSaveOrder = async () => {
        if (!orderBranchId || orderBranchId === 'all') {
            notify("Please select a valid branch", "warning");
            return;
        }
        setSavingOrder(true);
        try {
            await api.post('/classes/reorder', {
                branch_id: parseInt(orderBranchId),
                class_ids: orderClasses.map(c => c.id)
            });
            notify("Display order saved successfully!", "success");
            setIsOrderModalOpen(false);
            fetchMasterClasses();
            fetchClassSummary();
        } catch (error: any) {
            console.error("Save order failed", error);
            notify(error.response?.data?.error || "Failed to save order", "error");
        } finally {
            setSavingOrder(false);
        }
    };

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

    // Mock data for list view
    const mockClasses: ClassData[] = [

    ];


    useEffect(() => {
        setClasses(mockClasses);
        fetchBranches();
        fetchMasterClasses();
    }, []);

    // Effect to set default branch from localStorage and fetch summary
    useEffect(() => {
        if (branches.length > 0) {
            const storedBranchName = localStorage.getItem('currentBranch');
            if (storedBranchName && storedBranchName !== 'All') {
                const matchingBranch = branches.find(b => b.branch_name === storedBranchName);
                if (matchingBranch) {
                    setSelectedBranch(matchingBranch.id.toString());
                    fetchClassSummary(matchingBranch.id.toString());
                } else {
                    fetchClassSummary(); // Fetch all if active branch mapping fails
                }
            } else {
                fetchClassSummary(); // Fetch all
            }
        }
    }, [branches]);


    const fetchMasterClasses = async () => {
        try {
            const res = await api.get('/classes');
            if (res.data && res.data.classes) {
                setMasterClasses(res.data.classes);
            }
        } catch (error) {
            console.error("Failed to fetch master classes", error);
        }
    };

    const fetchBranches = async () => {
        try {
            const res = await api.get('/branches');
            if (res.data && res.data.branches) {
                setBranches(res.data.branches);
            }
        } catch (error) {
            console.error("Failed to fetch branches", error);
        }
    };

    const fetchClassSummary = async (branchId?: string) => {
        try {
            setLoading(true);
            const academicYear = localStorage.getItem('academicYear') || "2026-2027";
            let url = `/classes/summary?academic_year=${academicYear}`;

            // If branchId is passed, use it. Otherwise use state or default.
            // Note: State might not be updated yet if called from effect, so prefer arg.
            const bid = branchId || selectedBranch;
            if (bid) {
                url += `&branch_id=${bid}`;
            }

            const res = await api.get(url);
            if (res.data) {
                setClassSummary(res.data);
            }
        } catch (error) {
            console.error("Failed to fetch class summary", error);
        } finally {
            setLoading(false);
        }
    };


    const filteredClasses = classes.filter(cls => {
        const classMatch = selectedClass === 'all' || cls.class_name.includes(selectedClass);
        const sectionMatch = selectedSection === 'all' || cls.section === selectedSection;
        return classMatch && sectionMatch;
    });

    const addSection = () => {
        const newSection: SectionData = {
            id: sections.length + 1,
            name: '',
            studentStrength: ''
        };
        setSections([...sections, newSection]);
    };

    const removeSection = (id: number) => {
        if (sections.length > 1) {
            setSections(sections.filter(section => section.id !== id));
        }
    };

    const updateSection = (id: number, field: 'name' | 'studentStrength', value: string) => {
        setSections(sections.map(section =>
            section.id === id ? { ...section, [field]: value } : section
        ));
    };

    const handleSaveClass = async () => {
        if (!newClassName.trim()) {
            notify("Class Name is required", "warning");
            return;
        }
        if (!selectedBranch) {
            notify("Please select a branch", "warning");
            return;
        }

        const sectionsPayload = sections.map(s => ({
            name: s.name,
            strength: parseInt(s.studentStrength) || 0
        })).filter(s => s.name && s.strength > 0);

        if (sectionsPayload.length === 0) {
            notify("Please add at least one valid section with strength", "warning");
            return;
        }

        const payload = {
            class_name: newClassName,
            branch_id: parseInt(selectedBranch),
            academic_year: localStorage.getItem('academicYear') || "2025-26",
            sections: sectionsPayload
        };

        try {
            await api.post('/classes/create_with_sections', payload);
            notify("Class saved successfully!", "success");
            handleReset();
            // Refresh summary with current selection
            fetchClassSummary();
        } catch (error: any) {
            console.error("Save failed", error);
            notify(error.response?.data?.error || "Failed to save class", "error");
        }
    };

    const handleReset = () => {
        setNewClassName('');
        //setSelectedBranch('');
        setSections([{ id: 1, name: '', studentStrength: '' }]);
    };

    const handleEditClass = (cls: ClassData) => {
        setNewClassName(cls.class_name);
        if (cls.sections && cls.sections.length > 0) {
            const formSections: SectionData[] = cls.sections.map((s, index) => ({
                id: index + 1,
                name: s.name,
                studentStrength: s.strength.toString()
            }));
            setSections(formSections);

            if (cls.sections[0].branch_id) {
                setSelectedBranch(cls.sections[0].branch_id.toString());
            }
        } else {
            setSections([{ id: 1, name: '', studentStrength: '' }]);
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

    const handleCopyBranchStructure = async () => {
        if (!selectedBranch || selectedBranch === 'all' || selectedBranch === '') {
            notify("Please select a specific Source Branch first (not 'All').", "warning");
            return;
        }

        if (copyTargets.size === 0) {
            notify("Please select at least one target branch.", "warning");
            return;
        }

        if (!confirm(`Are you sure you want to copy ALL classes and sections from the current branch to ${copyTargets.size} other branches?`)) {
            return;
        }

        setCopying(true);
        try {
            const payload = {
                source_branch_id: selectedBranch,
                target_branch_ids: Array.from(copyTargets),
                academic_year: localStorage.getItem('academicYear') || "2026-2027"
            };

            const res = await api.post('/classes/copy_branch_structure', payload);
            notify(`Copy Successful!\nCopied Sections: ${res.data.copied_sections}\nSkipped (Existing): ${res.data.skipped_sections}`, "success");
            setCopyTargets(new Set());
            setIsCopyDropdownOpen(false);
            // Refresh to show changes if we copied to a branch we might switch to? 
            // Doesn't affect current view much unless we switch.
        } catch (error: any) {
            console.error("Copy failed", error);
            notify(error.response?.data?.error || "Failed to copy branch structure", "error");
        } finally {
            setCopying(false);
        }
    };

    // Group Branches for Copy Dropdown
    const availableBranches = branches.filter(b => String(b.id) !== selectedBranch && String(b.id) !== 'All'); // Exclude current and 'All'
    const branchesByLocation: { [key: string]: Branch[] } = {};
    availableBranches.forEach(b => {
        const loc = b.location_name || "Other";
        if (!branchesByLocation[loc]) {
            branchesByLocation[loc] = [];
        }
        branchesByLocation[loc].push(b);
    });


    // Removed unused userRole
    // List View - First screen
    if (viewMode === 'list') {
        return (
            <div className="page">
                <div className="w-full">
                    {/* Header Section */}
                    <div className="page-header">
                        <div className="flex min-w-0 items-center gap-3">
                            <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700 sm:flex" aria-hidden="true">
                                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                                </svg>
                            </span>
                            <h1 className="page-title">Classes</h1>
                            <button className="btn btn-link text-sm">
                                Get Help
                            </button>
                        </div>
                        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                            <button className="btn btn-secondary w-full sm:w-auto">
                                Assign Class Teachers
                            </button>
                            <button
                                onClick={() => {
                                    setOrderBranchId(selectedBranch || (branches.length > 0 ? branches[0].id.toString() : ''));
                                    setIsOrderModalOpen(true);
                                }}
                                className="btn btn-secondary w-full sm:w-auto"
                            >
                                Assign Display Order
                            </button>
                            <button
                                onClick={() => setViewMode('create')}
                                className="btn btn-primary w-full sm:w-auto"
                            >
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                                </svg>
                                Add/Edit Class
                            </button>
                        </div>
                    </div>

                    {/* Filters Section */}
                    <div className="card card-body mb-4">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                            <div className="min-w-0 sm:flex-1">
                                <label htmlFor="classes-filter-class" className="label">
                                    Class Selection
                                </label>
                                <select
                                    id="classes-filter-class"
                                    value={selectedClass}
                                    onChange={(e) => setSelectedClass(e.target.value)}
                                    className="select"
                                >
                                    <option value="all">All classes</option>

                                </select>
                            </div>
                            <div className="min-w-0 sm:flex-1">
                                <label htmlFor="classes-filter-section" className="label">
                                    Section Selection
                                </label>
                                <select
                                    id="classes-filter-section"
                                    value={selectedSection}
                                    onChange={(e) => setSelectedSection(e.target.value)}
                                    className="select"
                                >
                                    <option value="all">Class Group</option>

                                </select>
                            </div>
                            <div className="flex items-end">
                                <button className="btn btn-secondary w-full sm:w-auto" aria-label="Search classes">
                                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                                    </svg>
                                    <span className="sm:hidden">Search</span>
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Table Section */}
                    <div>
                        <div className="table-wrap">
                            <table className="data-table table-stack">
                                <thead>
                                    <tr>
                                        <th>Class Name</th>
                                        <th>Class Teacher</th>
                                        <th>Class Monitor</th>
                                        <th className="num">Total Students</th>
                                        <th className="actions">Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredClasses.map((cls) => (
                                        <tr
                                            key={cls.id}
                                        >
                                            <td data-label="Class Name" data-primary className="font-medium text-neutral-900">{cls.class_name}</td>
                                            <td data-label="Class Teacher">
                                                {cls.class_teacher || '-'}
                                            </td>
                                            <td data-label="Class Monitor">
                                                {cls.class_monitor || '-'}
                                            </td>
                                            <td data-label="Total Students" className="num font-medium text-neutral-900">{cls.total_students}</td>
                                            <td className="actions">
                                                <div className="flex flex-wrap justify-end gap-2">
                                                    <button className="btn btn-secondary btn-sm">
                                                        Assign Roll No
                                                    </button>
                                                    <button className="btn btn-secondary btn-sm">
                                                        Assign Subject Teacher
                                                    </button>
                                                    <button className="btn btn-secondary btn-sm">
                                                        Assign Class Monitor
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        {filteredClasses.length === 0 && (
                            <div className="card mt-3">
                                <EmptyState
                                    title="No classes found"
                                    description="Get started by adding a new class."
                                />
                            </div>
                        )}
                    </div>
                </div>

                {/* Display Order Modal */}
                <Modal
                    open={isOrderModalOpen}
                    onClose={() => setIsOrderModalOpen(false)}
                    closeOnBackdrop={false}
                    title="Assign Display Order"
                    footer={
                        <>
                            <button onClick={() => setIsOrderModalOpen(false)} className="btn btn-secondary w-full sm:w-auto">Cancel</button>
                            <button
                                onClick={handleSaveOrder}
                                disabled={savingOrder || orderClasses.length === 0}
                                className="btn btn-primary w-full sm:w-auto"
                            >
                                {savingOrder ? 'Saving...' : 'Save Order'}
                            </button>
                        </>
                    }
                >
                            <div className="space-y-4">
                                <div>
                                    <label htmlFor="classes-order-branch" className="label">Select Branch</label>
                                    <select
                                        id="classes-order-branch"
                                        value={orderBranchId}
                                        onChange={(e) => setOrderBranchId(e.target.value)}
                                        className="select"
                                    >
                                        <option value="">- Select Branch -</option>
                                        {branches.map(b => (
                                            <option key={b.id} value={b.id}>{b.branch_name}</option>
                                        ))}
                                    </select>
                                </div>
                                {orderBranchId && (
                                    <div className="rounded-lg border border-neutral-200">
                                        {orderClasses.length === 0 ? (
                                            <div className="p-4 text-center text-sm text-neutral-500">No classes found</div>
                                        ) : (
                                            <ul className="divide-y divide-neutral-100">
                                                {orderClasses.map((cls, idx) => (
                                                    <li key={cls.id} className="flex items-center justify-between gap-2 px-3 py-2">
                                                        <div className="flex min-w-0 items-center gap-3">
                                                            <input
                                                                type="number"
                                                                min="1"
                                                                max={orderClasses.length}
                                                                value={idx + 1}
                                                                onChange={() => { }} // React controlled warning fix, real change handled on blur or change with caution.
                                                                onBlur={(e) => setSpecificOrder(idx, e.target.value)}
                                                                onKeyDown={(e) => {
                                                                    if (e.key === 'Enter') {
                                                                        setSpecificOrder(idx, e.currentTarget.value);
                                                                    }
                                                                }}
                                                                className="input w-16 shrink-0 px-2 text-center"
                                                                title="Type a number and press Enter or click outside to move"
                                                                aria-label={`Display position of ${cls.class_name}`}
                                                            />
                                                            <span className="min-w-0 break-words text-sm font-medium text-neutral-800">{cls.class_name}</span>
                                                        </div>
                                                        <div className="flex shrink-0 gap-1">
                                                            <button
                                                                onClick={() => moveOrder(idx, 'up')}
                                                                disabled={idx === 0}
                                                                aria-label={`Move ${cls.class_name} up`}
                                                                className={`btn-icon ${idx === 0 ? 'cursor-not-allowed text-neutral-300 hover:bg-transparent hover:text-neutral-300' : 'text-primary-600 hover:bg-primary-50 hover:text-primary-700'}`}
                                                            >
                                                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" /></svg>
                                                            </button>
                                                            <button
                                                                onClick={() => moveOrder(idx, 'down')}
                                                                disabled={idx === orderClasses.length - 1}
                                                                aria-label={`Move ${cls.class_name} down`}
                                                                className={`btn-icon ${idx === orderClasses.length - 1 ? 'cursor-not-allowed text-neutral-300 hover:bg-transparent hover:text-neutral-300' : 'text-primary-600 hover:bg-primary-50 hover:text-primary-700'}`}
                                                            >
                                                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                                                            </button>
                                                        </div>
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                    </div>
                                )}
                            </div>
                </Modal>

            </div>
        );
    }

    // Create/Edit View - Second screen
    return (
        <div className="page">
            {/* Header */}
            <div className="page-header">
                <div className="flex min-w-0 items-center gap-3">
                    <button
                        onClick={() => setViewMode('list')}
                        className="btn btn-secondary btn-sm shrink-0"
                    >
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                        </svg>
                        Back
                    </button>
                    <h1 className="page-title min-w-0">Create Class and Section</h1>
                </div>
            </div>

            {/* Main Content - Two Column Layout */}
            <div>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {/* Left Column - Class Summary */}
                    <div className="card min-w-0">
                        <div className="flex items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3 sm:px-5">
                            <div className="flex min-w-0 items-center gap-2">
                                <h2 className="section-title">Class Summary</h2>
                            </div>
                            <div className="flex items-center gap-2">

                                {/* Copy Structure Button (Header) */}
                                <div className="relative" ref={copyDropdownRef}>
                                    <button
                                        onClick={() => setIsCopyDropdownOpen(!isCopyDropdownOpen)}
                                        className="btn btn-secondary btn-sm"
                                        title="Copy all classes to other branches"
                                        aria-haspopup="true"
                                        aria-expanded={isCopyDropdownOpen}
                                    >
                                        <span>Copy Structure</span>
                                        <svg className={`w-4 h-4 transition-transform ${isCopyDropdownOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                        </svg>
                                    </button>

                                    {isCopyDropdownOpen && (
                                        <div className="absolute right-0 top-full z-50 mt-2 max-h-80 w-72 max-w-[calc(100vw-3rem)] overflow-y-auto rounded-lg border border-neutral-200 bg-white shadow-lg">
                                            <div className="eyebrow sticky top-0 border-b border-neutral-200 bg-neutral-50 px-3 py-2">
                                                Target Branches
                                            </div>

                                            {Object.keys(branchesByLocation).length === 0 ? (
                                                <div className="p-3 text-center text-sm text-neutral-500">
                                                    {(selectedBranch === 'all' || !selectedBranch)
                                                        ? "Please select a source branch first."
                                                        : "No other branches available"}
                                                </div>
                                            ) : (
                                                Object.keys(branchesByLocation).map(loc => (
                                                    <div key={loc}>
                                                        <div className="bg-neutral-100 px-3 py-1 text-xs font-semibold text-neutral-600">
                                                            {loc}
                                                        </div>
                                                        {branchesByLocation[loc].map(b => (
                                                            <label key={b.id} className="flex min-h-[2.5rem] cursor-pointer items-center gap-2 px-3 py-2 hover:bg-neutral-50">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={copyTargets.has(String(b.id))}
                                                                    onChange={() => toggleCopyTarget(String(b.id))}
                                                                    className="h-4 w-4 shrink-0 rounded border-neutral-300 text-primary-600 focus:ring-primary-500"
                                                                />
                                                                <span className="min-w-0 break-words text-sm text-neutral-700">{b.branch_name}</span>
                                                            </label>
                                                        ))}
                                                    </div>
                                                ))
                                            )}

                                            <div className="sticky bottom-0 flex items-center justify-between gap-2 border-t border-neutral-200 bg-white p-2">
                                                <span className="text-xs text-neutral-500">{copyTargets.size} selected</span>
                                                <button
                                                    onClick={handleCopyBranchStructure}
                                                    disabled={copying || copyTargets.size === 0}
                                                    className="btn btn-primary btn-sm"
                                                >
                                                    {copying ? "Copying..." : "Confirm Copy"}
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>

                        <div className="p-3 sm:p-4">
                        <div className="table-wrap">
                            <table className="data-table table-stack">
                                <thead>
                                    <tr>
                                        <th>Class</th>
                                        <th>Section</th>
                                        <th className="actions">Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {loading ? (
                                        <tr>
                                            <td colSpan={3}>
                                                <LoadingState label="Loading classes..." className="w-full py-6" />
                                            </td>
                                        </tr>
                                    ) : classSummary.length === 0 ? (
                                        <tr>
                                            <td colSpan={3}>
                                                <EmptyState title="No classes found for this branch/year." className="w-full py-6" />
                                            </td>
                                        </tr>
                                    ) : (
                                        classSummary.map((cls) => (
                                            <tr key={cls.id}>
                                                <td data-label="Class" data-primary className="font-medium text-neutral-900">{cls.class_name}</td>
                                                <td data-label="Section">
                                                    {cls.sections?.map(s => s.name).join(', ') || '-'}
                                                </td>
                                                <td className="actions">
                                                    <div className="flex justify-end gap-2">
                                                        <button
                                                            onClick={() => handleEditClass(cls)}
                                                            title="Edit"
                                                            aria-label={`Edit class ${cls.class_name}`}
                                                            className="btn-icon text-primary-600 hover:bg-primary-50 hover:text-primary-700"
                                                        >
                                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                                            </svg>
                                                        </button>

                                                    </div>
                                                </td>
                                            </tr>
                                        )))}
                                </tbody>
                            </table>
                        </div>
                        </div>
                    </div>

                    {/* Right Column - Create Class Form */}
                    <div className="card min-w-0">
                        <div className="border-b border-neutral-200 px-4 py-3 sm:px-5">
                            <h2 className="section-title">Create Class</h2>
                        </div>

                        <div className="card-body space-y-4">
                            {/* Class Input */}
                            <div>
                                <label htmlFor="classes-new-class-name" className="label label-required">
                                    Class
                                </label>
                                <input
                                    id="classes-new-class-name"
                                    type="text"
                                    list="master-classes-list"
                                    value={newClassName}
                                    onChange={(e) => setNewClassName(e.target.value)}
                                    placeholder="5"
                                    className="input"
                                />
                                <datalist id="master-classes-list">
                                    {masterClasses.map((c) => (
                                        <option key={c.id} value={c.class_name} />
                                    ))}
                                </datalist>
                            </div>


                            {/* Section Management */}
                            <div>
                                <div className="mb-2 flex items-center justify-between gap-2">
                                    <span className="text-[13px] font-medium text-neutral-700">Section</span>
                                    <button
                                        onClick={addSection}
                                        className="btn btn-secondary btn-sm"
                                    >
                                        <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M12 4v16m8-8H4" />
                                        </svg>
                                        Add Section
                                    </button>

                                </div>

                                <div className="table-wrap">
                                    <table className="data-table table-compact">
                                        <thead>
                                            <tr>
                                                <th>Section Name</th>
                                                <th>Student Strength</th>
                                                <th className="actions">Action</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {sections.map((section) => (
                                                <tr key={section.id}>
                                                    <td>
                                                        <input
                                                            type="text"
                                                            value={section.name}
                                                            onChange={(e) => updateSection(section.id, 'name', e.target.value)}
                                                            placeholder="Section Name"
                                                            aria-label="Section name"
                                                            className="input min-w-[6rem]"
                                                        />
                                                    </td>
                                                    <td>
                                                        <input
                                                            type="text"
                                                            inputMode="numeric"
                                                            value={section.studentStrength}
                                                            onChange={(e) => updateSection(section.id, 'studentStrength', e.target.value)}
                                                            placeholder="Student Strength"
                                                            aria-label="Student strength"
                                                            className="input min-w-[5rem]"
                                                        />
                                                    </td>
                                                    <td className="actions">
                                                        <button
                                                            onClick={() => removeSection(section.id)}
                                                            disabled={sections.length === 1}
                                                            title="Remove section"
                                                            aria-label="Remove section"
                                                            className={`btn-icon text-danger-600 hover:bg-danger-50 hover:text-danger-700 ${sections.length === 1 ? 'opacity-50 cursor-not-allowed' : ''}`}
                                                        >
                                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                                            </svg>
                                                        </button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                            {/* Branch Selection */}
                            <div>
                                <label htmlFor="classes-new-class-branch" className="label label-required">
                                    Assign to the Branch
                                </label>
                                <select
                                    id="classes-new-class-branch"
                                    disabled // This makes it read-only
                                    value={selectedBranch}
                                    className="select cursor-not-allowed bg-neutral-100"
                                >
                                    <option value="">- Select-Branch -</option>
                                    {branches.map(b => (
                                        <option key={b.id} value={b.id}>{b.branch_name}</option>
                                    ))}
                                </select>
                            </div>

                            {/* Action Buttons */}
                            <div className="form-actions pt-2">
                                <button
                                    onClick={handleReset}
                                    className="btn btn-secondary w-full sm:w-auto"
                                >
                                    Reset
                                </button>
                                <button
                                    onClick={handleSaveClass}
                                    className="btn btn-primary w-full sm:w-auto"
                                >
                                    Save
                                </button>
                            </div>

                            {/* Copy logic moved to Header */}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ClassesManagement;
