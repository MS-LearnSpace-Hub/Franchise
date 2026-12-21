import React, { useState, useEffect, useRef } from 'react';
import api from '../api';
import { BadgePercent, ChevronDown, Copy } from 'lucide-react';
import { EmptyState, PageHeader, confirmDialog, notify } from '../ui';

interface FeeType {
    id: number;
    fee_type: string;
    category: string;
}

interface ConcessionItem {
    id: number;
    fee_type_id: number;
    fee_type_name: string;
    percentage: number;
}

interface ConcessionGroup {
    title: string;
    description: string;
    academic_year: string;
    is_percentage: boolean;
    show_in_payment: boolean;
    items: ConcessionItem[];
    branch?: string;
}

interface BranchOption {
    id: number | string;
    name: string;
    location_name: string;
}

const ConcessionMaster: React.FC = () => {
    const [feeTypes, setFeeTypes] = useState<FeeType[]>([]);
    const [concessions, setConcessions] = useState<ConcessionGroup[]>([]);
    const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

    // Form State
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [academicYear, setAcademicYear] = useState(localStorage.getItem('academicYear') || '');
    const [branch, setBranch] = useState('All');
    const [showInPayment, setShowInPayment] = useState(false);
    const [globalAmount, setGlobalAmount] = useState('');
    const [concessionItems, setConcessionItems] = useState<Record<number, number | string>>({});

    // Edit Mode State
    const [isEditing, setIsEditing] = useState(false);

    const [originalTitle, setOriginalTitle] = useState('');
    const [originalYear, setOriginalYear] = useState('');

    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState('');

    // Copy Feature State
    const [allBranches, setAllBranches] = useState<BranchOption[]>([]);
    const [sourceBranchId, setSourceBranchId] = useState<string | number>('');
    const [copyTargets, setCopyTargets] = useState<Set<string>>(new Set());
    const [isCopyDropdownOpen, setIsCopyDropdownOpen] = useState(false);
    const [copying, setCopying] = useState(false);
    const copyDropdownRef = useRef<HTMLDivElement>(null);

    // Close dropdown on outside click
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (copyDropdownRef.current && !copyDropdownRef.current.contains(event.target as Node)) {
                setIsCopyDropdownOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
        };
    }, []);


    // Fetch Data on load
    useEffect(() => {
        let initialBranch = localStorage.getItem('currentBranch') || 'All';


        setBranch(initialBranch);

        // Fetch Branches for Copy Feature
        if (initialBranch !== 'All' && initialBranch !== 'All Branches') {

            api.get('/branches').then(res => {
                const branchList = res.data.branches || [];
                const mappedBranches = branchList.map((b: any) => ({
                    id: b.id,
                    name: b.branch_name,
                    location_name: b.location_name || 'Unknown Location'
                }));
                setAllBranches(mappedBranches);

                const b = branchList.find((br: any) => br.branch_name.toLowerCase() === initialBranch.toLowerCase());
                if (b) {
                    setSourceBranchId(b.id);
                }
            }).catch(err => console.error("Error fetching branch info:", err));
        }

        fetchFeeTypes();
        fetchConcessions();
    }, []);

    const fetchFeeTypes = async () => {
        try {

            const response = await api.get('/fee-types');
            setFeeTypes(response.data.fee_types);
            resetItems(response.data.fee_types);
        } catch (error) {
            console.error("Error fetching fee types:", error);
        }
    };

    const fetchConcessions = async () => {
        try {

            const response = await api.get('/concessions');

            const globalBranch = localStorage.getItem('currentBranch') || 'All';
            const user = JSON.parse(localStorage.getItem('user') || '{}');
            const allConcessions = response.data.concessions;

            // Filter by branch
            // If Admin: Filter by globalBranch (selected in header)
            // If User: Show all returned (Backend filters strictly)

            let filtered = allConcessions;
            filtered = globalBranch === 'All' || globalBranch === 'All Branches' || globalBranch === 'All Locations'
                ? allConcessions
                : allConcessions.filter((c: ConcessionGroup) => c.branch === globalBranch || c.branch === 'All');

            setConcessions(filtered);
        } catch (error) {
            console.error("Error fetching concessions:", error);
        }
    };

    const resetItems = (types: FeeType[]) => {
        const initialItems: Record<number, number | string> = {};
        types.forEach(ft => {
            initialItems[ft.id] = '';
        });
        setConcessionItems(initialItems);
    };

    // Copy Logic
    const toggleCopyTarget = (branchId: string) => {
        const newTargets = new Set(copyTargets);
        if (newTargets.has(branchId)) {
            newTargets.delete(branchId);
        } else {
            newTargets.add(branchId);
        }
        setCopyTargets(newTargets);
    };

    const handleCopyConcessions = async () => {
        if (copyTargets.size === 0) {
            notify("Please select at least one branch to copy to.", 'warning');
            return;
        }

        // Native confirm on purpose: the copy popover closes on any outside
        // mousedown, which an in-app dialog would trigger.
        if (!confirm(`Are you sure you want to copy all concessions to ${copyTargets.size} branches? Duplicates will be skipped.`)) {
            return;
        }

        setCopying(true);
        try {

            await api.post('/fees/copy-concessions', {
                source_branch_id: sourceBranchId,
                target_branch_ids: Array.from(copyTargets),
                academic_year: academicYear
            });
            notify("Concessions copied successfully!", 'success');
            setCopyTargets(new Set());
            setIsCopyDropdownOpen(false);
        } catch (error: any) {
            console.error("Copy failed", error);
            notify(error.response?.data?.error || "Failed to copy concessions.", 'error');
        } finally {
            setCopying(false);
        }
    };

    const handleCopy = () => {
        if (!globalAmount) return;
        const val = parseFloat(globalAmount);
        if (isNaN(val)) return;

        const newItems = { ...concessionItems };
        feeTypes.forEach(ft => {
            newItems[ft.id] = val;
        });
        setConcessionItems(newItems);
    };

    const handleItemChange = (id: number, val: string) => {
        if (val === '') {
            setConcessionItems(prev => ({ ...prev, [id]: '' }));
            return;
        }
        setConcessionItems(prev => ({ ...prev, [id]: val }));
    };

    const handleEdit = (concession: ConcessionGroup) => {
        setTitle(concession.title);
        setDescription(concession.description || '');
        setAcademicYear(concession.academic_year);
        setBranch(concession.branch || 'All');
        setShowInPayment(concession.show_in_payment || false);

        // Populate items
        const newItems: Record<number, number | string> = {};
        // First reset to ''
        feeTypes.forEach(ft => newItems[ft.id] = '');
        // Then fill with existing data
        concession.items.forEach(item => {
            newItems[item.fee_type_id] = item.percentage;
        });
        setConcessionItems(newItems);

        // Set Edit Mode
        setIsEditing(true);
        setOriginalTitle(concession.title);
        setOriginalYear(concession.academic_year);

        // Scroll to top
        window.scrollTo({ top: 0, behavior: 'smooth' });
        setMessage("Editing mode enabled. Make changes and click Update.");
    };

    const handleDelete = async (title: string, year: string) => {
        if (!(await confirmDialog(`Are you sure you want to delete "${title}" for ${year}?`))) return;

        try {

            await api.delete(`/concessions/${encodeURIComponent(title)}/${encodeURIComponent(year)}`);
            setMessage("Concession deleted successfully");
            fetchConcessions();
        } catch (error: any) {
            console.error("Error deleting concession:", error);
            notify("Student record exist for this concession,Cannot delete", 'error');
        }
    };

    const handleSave = async () => {
        if (!title || !academicYear) {
            notify("Please fill Title and Academic Year", 'warning');
            return;
        }

        setLoading(true);
        setMessage('');

        try {


            const items = Object.keys(concessionItems).map(key => ({
                fee_type_id: parseInt(key),
                percentage: parseFloat(concessionItems[parseInt(key)] as string) || 0
            }));

            const payload = {
                title,
                description,
                academic_year: academicYear,
                branch,
                is_percentage: false,
                show_in_payment: showInPayment,
                items
            };

            if (isEditing) {
                // UPDATE
                await api.put(`/concessions/${encodeURIComponent(originalTitle)}/${encodeURIComponent(originalYear)}`, payload);
                setMessage("Concession updated successfully!");
            } else {
                // CREATE
                await api.post('/concessions', payload);
                setMessage("Concession created successfully!");
            }

            // Reset form
            handleReset();
            fetchConcessions();

        } catch (error: any) {
            console.error("Error saving concession:", error);
            setMessage(`Error: ${error.response?.data?.error || error.message}`);
        } finally {
            setLoading(false);
        }
    };

    const handleReset = () => {
        setTitle('');
        setDescription('');
        setGlobalAmount('');
        setAcademicYear(localStorage.getItem('academicYear') || '');

        setBranch(localStorage.getItem('currentBranch') || 'All');

        setShowInPayment(false);
        setIsEditing(false);
        setOriginalTitle('');
        setOriginalYear('');
        resetItems(feeTypes);
    };

    return (
        <div>
            <div className="mx-auto max-w-4xl space-y-4">

                <PageHeader
                    title="Concession Master"
                    subtitle="Define concession types and the amount waived per fee type"
                    icon={<BadgePercent className="h-5 w-5" />}
                    actions={
                        /* Copy Button */
                        allBranches.length > 0 && sourceBranchId ? (
                        <div className="relative w-full sm:w-auto" ref={copyDropdownRef}>
                            <button
                                className="btn btn-secondary w-full sm:w-auto"
                                aria-haspopup="true"
                                aria-expanded={isCopyDropdownOpen}
                                onClick={() => setIsCopyDropdownOpen(!isCopyDropdownOpen)}
                            >
                                <Copy className="h-4 w-4" aria-hidden="true" />
                                <span>Copy to Branches</span>
                                <ChevronDown className="h-4 w-4" aria-hidden="true" />
                            </button>
                            {isCopyDropdownOpen && (
                                <div className="menu absolute right-0 top-full mt-1.5 max-h-96 w-80 max-w-[calc(100vw-2rem)] overflow-y-auto p-2">
                                    <div className="mb-2 border-b border-neutral-200 px-2 pb-2 text-sm font-semibold text-neutral-800">
                                        Select Target Branches
                                    </div>
                                    {/* Copy Grouping Logic Inline or we can compute above. Let's compute inline to save lines in helper */}
                                    {(() => {
                                        const availableBranches = allBranches.filter(b => String(b.id) !== String(sourceBranchId) && b.name !== 'All Branches' && b.name !== 'All');
                                        const branchesByLocation: { [key: string]: BranchOption[] } = {};
                                        availableBranches.forEach(b => {
                                            if (!branchesByLocation[b.location_name]) {
                                                branchesByLocation[b.location_name] = [];
                                            }
                                            branchesByLocation[b.location_name].push(b);
                                        });

                                        if (Object.keys(branchesByLocation).length === 0) {
                                            return <div className="p-4 text-center text-sm text-neutral-500">No other branches available</div>
                                        }
                                        return Object.keys(branchesByLocation).map(loc => (
                                            <div key={loc} className="mb-1">
                                                <div className="eyebrow rounded bg-neutral-50 px-3 py-2">
                                                    {loc}
                                                </div>
                                                <div className="py-1">
                                                    {branchesByLocation[loc].map(b => (
                                                        <label key={b.id} className="flex min-h-[2.25rem] cursor-pointer items-center gap-3 rounded px-4 py-2 pl-6 transition-colors hover:bg-primary-50">
                                                            <input
                                                                type="checkbox"
                                                                checked={copyTargets.has(String(b.id))}
                                                                onChange={() => toggleCopyTarget(String(b.id))}
                                                                className="h-4 w-4 rounded border-neutral-300 accent-primary-600"
                                                            />
                                                            <span className="text-sm text-neutral-700">{b.name}</span>
                                                        </label>
                                                    ))}
                                                </div>
                                            </div>
                                        ));
                                    })()}

                                    <div className="sticky bottom-0 mt-2 flex items-center justify-between border-t border-neutral-200 bg-white p-1 pt-2">
                                        <span className="text-xs text-neutral-500">{copyTargets.size} selected</span>
                                        <button
                                            onClick={handleCopyConcessions}
                                            disabled={copying || copyTargets.size === 0}
                                            className="btn btn-primary btn-sm"
                                        >
                                            {copying ? "Copying..." : "Confirm Copy"}
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                        ) : undefined
                    }
                />

                {/* FORM SECTION */}
                <section className="card">
                    <header className="card-header">
                        <h2 className="section-title">
                            {isEditing ? 'Edit Concession Type' : 'Add Concession Type'}
                        </h2>
                    </header>

                    <div className="card-body space-y-4">
                        <div>
                            <label htmlFor="cm-title" className="label label-required">Title</label>
                            <input
                                id="cm-title"
                                type="text"
                                className="input"
                                value={title}
                                onChange={e => setTitle(e.target.value)}
                                placeholder="e.g. Sibling Discount"
                            />
                        </div>

                        <div>
                            <label htmlFor="cm-description" className="label">Description</label>
                            <input
                                id="cm-description"
                                type="text"
                                className="input"
                                value={description}
                                onChange={e => setDescription(e.target.value)}
                            />
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <div>
                                <label htmlFor="cm-academic-year" className="label">Academic Year</label>
                                <input
                                    id="cm-academic-year"
                                    type="text"
                                    className="input cursor-not-allowed bg-neutral-100"
                                    value={academicYear}
                                    readOnly
                                />
                            </div>
                            <div>
                                <label htmlFor="cm-branch" className="label">Branch</label>
                                <input
                                    id="cm-branch"
                                    type="text"
                                    className="input cursor-not-allowed bg-neutral-100"
                                    value={branch}
                                    readOnly
                                />
                            </div>
                        </div>

                        <div className="flex flex-col gap-2 rounded-lg border border-neutral-200 bg-neutral-50 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
                            <label htmlFor="cm-global-amount" className="text-sm font-medium text-neutral-800">Set Global Concession Amount</label>

                            <div className="flex items-center gap-2">
                                <input
                                    id="cm-global-amount"
                                    type="number"
                                    inputMode="decimal"
                                    className="input min-w-0 flex-1 sm:w-40 sm:flex-none"
                                    placeholder="Enter Amount"
                                    value={globalAmount}
                                    onChange={e => setGlobalAmount(e.target.value)}
                                />
                                <button
                                    onClick={handleCopy}
                                    className="btn btn-secondary shrink-0"
                                >
                                    Copy
                                </button>
                            </div>
                        </div>

                        <div className="flex items-center gap-2">
                            <input
                                type="checkbox"
                                id="showInPayment"
                                className="h-5 w-5 shrink-0 rounded accent-primary-600"
                                checked={showInPayment}
                                onChange={e => setShowInPayment(e.target.checked)}
                            />
                            <label htmlFor="showInPayment" className="cursor-pointer text-sm font-medium text-neutral-800">
                                Show in Fee Payment Dropdown?
                            </label>
                        </div>

                    {/* Table */}
                    <div className="table-wrap">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th className="w-10">
                                        <input
                                            type="checkbox"
                                            aria-label="Select all fee types"
                                            className="rounded"
                                            checked={feeTypes.length > 0 && feeTypes.every(ft => selectedIds.has(ft.id))}
                                            onChange={e => {
                                                if (e.target.checked) {
                                                    setSelectedIds(new Set(feeTypes.map(ft => ft.id)));
                                                } else {
                                                    setSelectedIds(new Set());
                                                }
                                            }}
                                        />
                                    </th>
                                    <th>
                                        Fee Type
                                    </th>
                                    <th>
                                        Concession Amount
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {feeTypes.map(ft => (
                                    <tr key={ft.id}>
                                        <td>
                                            <input
                                                type="checkbox"
                                                aria-label={`Select ${ft.fee_type}`}
                                                className="rounded"
                                                checked={selectedIds.has(ft.id)}
                                                onChange={e => {
                                                    const next = new Set(selectedIds);
                                                    if (e.target.checked) next.add(ft.id);
                                                    else next.delete(ft.id);
                                                    setSelectedIds(next);
                                                }}
                                            />
                                        </td>
                                        <td className="font-medium">
                                            {ft.fee_type}
                                        </td>
                                        <td>
                                            <input
                                                type="number"
                                                inputMode="decimal"
                                                aria-label={`Concession amount for ${ft.fee_type}`}
                                                className="input input-sm min-w-[6rem]"
                                                value={concessionItems[ft.id] !== undefined ? concessionItems[ft.id] : ''}
                                                onChange={e => handleItemChange(ft.id, e.target.value)}
                                            />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {message && (
                        <div role="status" className={`alert ${message.includes('Error') ? 'alert-danger' : 'alert-success'}`}>
                            {message}
                        </div>
                    )}
                    </div>

                    <div className="form-actions border-t border-neutral-200 px-4 py-3 sm:px-5">
                        <button
                            onClick={handleReset}
                            className="btn btn-secondary"
                        >
                            {isEditing ? 'Cancel Edit' : 'Reset'}
                        </button>
                        <button
                            onClick={handleSave}
                            disabled={loading}
                            className="btn btn-primary"
                        >
                            {loading ? 'Saving...' : (isEditing ? 'Update Concession' : 'Save Concession')}
                        </button>
                    </div>
                </section>

                {/* LIST SECTION */}
                <section className="card overflow-hidden">
                    <header className="card-header">
                        <h2 className="section-title">Existing Concessions</h2>
                    </header>

                    {concessions.length === 0 ? (
                        <EmptyState title="No concessions found." />
                    ) : (
                        <div className="table-wrap rounded-none border-0 p-3 sm:p-0">
                            <table className="data-table table-stack">
                                <thead>
                                    <tr>
                                        <th>Title</th>
                                        <th>Academic Year</th>
                                        <th>Branch</th>
                                        <th>Show in Payment</th>
                                        <th>Description</th>
                                        <th className="actions">Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {concessions.map((c, idx) => (
                                        <tr key={idx}>
                                            <td data-label="Title" data-primary className="font-medium">{c.title}</td>
                                            <td data-label="Academic Year" className="whitespace-nowrap">{c.academic_year}</td>
                                            <td data-label="Branch">
                                                <span className={`badge ${!c.branch || c.branch === 'All' ? 'badge-primary' : 'badge-neutral'}`}>
                                                    {c.branch || 'All'}
                                                </span>
                                            </td>
                                            <td data-label="Show in Payment">
                                                {c.show_in_payment ? (
                                                    <span className="badge badge-success">Yes</span>
                                                ) : (
                                                    <span className="badge badge-neutral">No</span>
                                                )}
                                            </td>
                                            <td data-label="Description" className="text-neutral-600">{c.description}</td>
                                            <td className="actions space-x-2">
                                                <button
                                                    onClick={() => handleEdit(c)}
                                                    className="btn btn-secondary btn-sm"
                                                >
                                                    Edit
                                                </button>
                                                <button
                                                    onClick={() => handleDelete(c.title, c.academic_year)}
                                                    className="btn btn-danger-outline btn-sm"
                                                >
                                                    Delete
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
};

export default ConcessionMaster;
