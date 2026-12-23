import React, { useState, useEffect, useRef } from 'react';
import api from '../api';
import axios from "axios";
import { Check, ChevronDown, Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { EmptyState, notify, confirmDialog } from '../ui';

interface FeeType {
    id?: number;
    fee_type: string;
    category: string;
    fee_type_group: string;
    type: string;
    display_name: string;
    is_refundable: boolean;
    description?: string;
    branch?: string;
    academic_year?: string;
}

interface BranchOption {
    id: number | string;
    name: string;
    location_name: string;
}

const FeeTypeManagement: React.FC = () => {
    const [feeTypes, setFeeTypes] = useState<FeeType[]>([]);
    const [showForm, setShowForm] = useState(false);
    const [formData, setFormData] = useState<FeeType>({
        fee_type: '',
        category: '',
        fee_type_group: '',
        type: 'Installment',
        display_name: '',
        is_refundable: false,
        description: '',
        branch: 'All',
        academic_year: localStorage.getItem('academicYear') || ''
    });
    const [editingId, setEditingId] = useState<number | null>(null);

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

    // Fetch fee types on component mount
    useEffect(() => {
        const user = JSON.parse(localStorage.getItem('user') || '{}');
        let globalBranch = localStorage.getItem('currentBranch') || 'All';

        setFormData(prev => ({ ...prev, branch: globalBranch }));
        fetchFeeTypes();

        // Fetch Branches for Copy Logic
        if (globalBranch && globalBranch !== 'All' && globalBranch !== 'All Branches') {
            api.get('/branches').then(res => {
                const branchList = res.data.branches || res.data || [];
                const mappedBranches = branchList.map((b: any) => ({
                    id: b.id,
                    name: b.branch_name,
                    location_name: b.location_name || 'Unknown Location'
                }));
                setAllBranches(mappedBranches);

                const b = branchList.find((br: any) => br.branch_name.toLowerCase() === globalBranch.toLowerCase());
                if (b) {
                    setSourceBranchId(b.id);
                }
            }).catch(err => console.error("Error fetching branches:", err));
        }

    }, []);

    // ... (keep existing functions fetchFeeTypes, handleInputChange, handleSubmit, handleEdit, handleDelete, resetForm)
    const fetchFeeTypes = async () => {
        try {
            const response = await api.get('/fee-types');
            const data = response.data;
            const allTypes = Array.isArray(data) ? data : data.fee_types || [];

            let globalBranch = localStorage.getItem('currentBranch') || 'All';

            const filtered = globalBranch === 'All' || globalBranch === 'All Branches'
                ? allTypes
                : allTypes.filter((ft: FeeType) => !ft.branch || ft.branch === 'All' || ft.branch === globalBranch);

            setFeeTypes(filtered);
        } catch (error) {
            console.error('Error fetching fee types:', error);
        }
    };

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
        const { name, value, type } = e.target;

        if (type === 'checkbox') {
            const checked = (e.target as HTMLInputElement).checked;
            setFormData(prev => ({ ...prev, [name]: checked }));
        } else {
            setFormData(prev => ({ ...prev, [name]: value }));
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        try {
            const globalBranch = localStorage.getItem("currentBranch") || "All";

            const payload = {
                ...formData,
                branch: formData.branch || globalBranch || "All",
            };

            if (editingId) {
                await api.put(`/fee-types/${editingId}`, payload);
                notify("Fee Type updated successfully.", 'success');
            } else {
                await api.post("/fee-types", payload);
                notify("Fee Type created successfully.", 'success');
            }

            resetForm();
            fetchFeeTypes();

        } catch (error: unknown) {
            console.error("Error saving fee type:", error);

            let errorMessage = "Error saving fee type. Please try again.";

            if (axios.isAxiosError(error)) {
                errorMessage =
                    error.response?.data?.error ||
                    error.response?.data?.message ||
                    error.message;
            } else if (error instanceof Error) {
                errorMessage = error.message;
            }

            notify(errorMessage, 'error');
        }
    };
    const handleEdit = (feeType: FeeType) => {
        setFormData(feeType);
        setEditingId(feeType.id || null);
        setShowForm(true);
    };

    const handleDelete = async (id: number) => {
        if (await confirmDialog('Are you sure you want to delete this fee type?')) {
            try {
                await api.delete(`/fee-types/${id}`);
                fetchFeeTypes();
            } catch (error) {
                console.error('Error deleting fee type:', error);
                notify('Error deleting fee type. Please try again.', 'error');
            }
        }
    };

    const resetForm = () => {
        setFormData({
            fee_type: '',
            category: '',
            fee_type_group: '',
            type: 'Installment',
            display_name: '',
            is_refundable: false,
            description: '',
            branch: localStorage.getItem('currentBranch') || 'All',
            academic_year: localStorage.getItem('academicYear') || ''
        });
        setEditingId(null);
        setShowForm(false);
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

    const handleCopy = async () => {
        if (copyTargets.size === 0) {
            notify("Please select at least one branch to copy to.", 'warning');
            return;
        }

        if (!confirm(`Are you sure you want to copy Fee Types to ${copyTargets.size} branches?`)) {
            return;
        }

        setCopying(true);
        try {
            await api.post("/fees/copy-fee-types", {
                source_branch_id: sourceBranchId,
                target_branch_ids: Array.from(copyTargets),
                academic_year: localStorage.getItem('academicYear') || ''
            });
            notify("Fee Types copied successfully!", 'success');
            setCopyTargets(new Set());
            setIsCopyDropdownOpen(false);
        } catch (error: any) {
            console.error("Copy failed", error);
            notify(error.response?.data?.error || "Failed to copy fee types.", 'error');
        } finally {
            setCopying(false);
        }
    };

    // Group Branches
    const availableBranches = allBranches.filter(b => String(b.id) !== String(sourceBranchId) && b.name !== 'All Branches' && b.name !== 'All');
    const branchesByLocation: { [key: string]: BranchOption[] } = {};
    availableBranches.forEach(b => {
        if (!branchesByLocation[b.location_name]) {
            branchesByLocation[b.location_name] = [];
        }
        branchesByLocation[b.location_name].push(b);
    });

    const currentBranch = localStorage.getItem('currentBranch');
    const isSpecificBranch = currentBranch && currentBranch !== 'All' && currentBranch !== 'All Branches';

    return (
        <div className="space-y-4">
            {/* Header */}
            <div className="page-header">
                <div className="min-w-0">
                    <h1 className="page-title">Fee Types</h1>
                    <p className="page-subtitle">Define the fee heads used in fee structures and receipts.</p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                    {/* Copy Button */}
                    {isSpecificBranch && (
                        <div className="relative" ref={copyDropdownRef}>
                            <button
                                type="button"
                                className="btn btn-secondary w-full sm:w-auto"
                                aria-haspopup="dialog"
                                aria-expanded={isCopyDropdownOpen}
                                onClick={() => setIsCopyDropdownOpen(!isCopyDropdownOpen)}
                            >
                                <Copy className="h-4 w-4" aria-hidden="true" />
                                <span>Copy to Branches</span>
                                <ChevronDown className="h-4 w-4" aria-hidden="true" />
                            </button>
                            {isCopyDropdownOpen && (
                                <div className="menu absolute left-0 top-full mt-1.5 max-h-96 w-full overflow-y-auto p-2 sm:left-auto sm:right-0 sm:w-80">
                                    <div className="mb-2 border-b border-neutral-200 pb-2 text-sm font-semibold text-neutral-700">
                                        Select Target Branches
                                    </div>
                                    {Object.keys(branchesByLocation).length === 0 ? (
                                        <div className="p-4 text-center text-sm text-neutral-500">No other branches available</div>
                                    ) : (
                                        Object.keys(branchesByLocation).map(loc => (
                                            <div key={loc} className="mb-1">
                                                <div className="rounded bg-neutral-50 px-3 py-2 text-sm font-semibold text-neutral-900">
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
                                        ))
                                    )}
                                    <div className="sticky bottom-0 mt-2 flex items-center justify-between gap-2 border-t border-neutral-200 bg-white pt-2">
                                        <span className="text-xs text-neutral-500">{copyTargets.size} selected</span>
                                        <button
                                            type="button"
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

                    <button
                        type="button"
                        onClick={() => setShowForm(!showForm)}
                        className="btn btn-primary w-full sm:w-auto"
                    >
                        <Plus className="h-4 w-4" aria-hidden="true" /> Add New Fee Type
                    </button>
                </div>
            </div>

            {/* Add/Edit Form */}
            {showForm && (
                <div className="card">
                    <div className="card-header">
                        <h2 className="section-title">
                            {editingId ? 'Edit Fee Type' : 'Add New Fee Type'}
                        </h2>
                    </div>

                    <form onSubmit={handleSubmit} className="card-body space-y-4">
                        <div className="form-grid">
                            {/* Fee Type */}
                            <div>
                                <label htmlFor="ft-fee-type" className="label label-required">
                                    Fee Type
                                </label>
                                <input
                                    id="ft-fee-type"
                                    type="text"
                                    name="fee_type"
                                    value={formData.fee_type}
                                    onChange={handleInputChange}
                                    required
                                    className="input"
                                    placeholder="e.g., Transport Fee"
                                />
                            </div>

                            {/* Fee Category */}
                            <div>
                                <label htmlFor="ft-category" className="label">
                                    Fee Category
                                </label>
                                <select
                                    id="ft-category"
                                    name="category"
                                    value={formData.category}
                                    onChange={handleInputChange}
                                    className="select"
                                >
                                    <option value="">Select Fee category</option>
                                    <option value="Academic">Academic</option>
                                    <option value="Tuition">Tuition</option>
                                    <option value="Transport">Transport</option>
                                    <option value="Hostel">Hostel</option>
                                    <option value="Library">Library</option>
                                    <option value="Sports">Sports</option>
                                    <option value="Examination">Examination</option>
                                    <option value="Other">Other</option>
                                </select>
                            </div>


                            {/* Branch Selection */}
                            <div>
                                <label htmlFor="ft-branch" className="label">
                                    Branch
                                </label>
                                <input
                                    id="ft-branch"
                                    type="text"
                                    name="branch"
                                    value={formData.branch}
                                    readOnly
                                    className="input cursor-not-allowed bg-neutral-100"
                                />
                            </div>

                            {/* Academic Year Selection */}
                            <div>
                                <label htmlFor="ft-academic-year" className="label">
                                    Academic Year
                                </label>
                                <input
                                    id="ft-academic-year"
                                    type="text"
                                    name="academic_year"
                                    value={formData.academic_year}
                                    readOnly
                                    className="input cursor-not-allowed bg-neutral-100"
                                />
                            </div>

                            {/* Fee Type Group */}
                            <div>
                                <label htmlFor="ft-group" className="label">
                                    Fee Type Group
                                </label>
                                <select
                                    id="ft-group"
                                    name="fee_type_group"
                                    value={formData.fee_type_group}
                                    onChange={handleInputChange}
                                    className="select"
                                >
                                    <option value="">Select Fee Type Group</option>
                                    <option value="Standard">Standard</option>
                                    <option value="Special">Special</option>
                                </select>
                            </div>

                            {/* Display Name */}
                            <div>
                                <label htmlFor="ft-display-name" className="label">
                                    Display Name
                                </label>
                                <input
                                    id="ft-display-name"
                                    type="text"
                                    name="display_name"
                                    value={formData.display_name}
                                    onChange={handleInputChange}
                                    className="input"
                                    placeholder="Display name for receipts"
                                />
                            </div>

                            {/* Type */}
                            <div>
                                <label htmlFor="ft-type" className="label">
                                    Type
                                </label>
                                <select
                                    id="ft-type"
                                    name="type"
                                    value={formData.type}
                                    onChange={handleInputChange}
                                    className="select"
                                >
                                    <option value="Installment">Installment</option>
                                    <option value="One-Time">One-Time</option>
                                </select>
                            </div>
                        </div>

                        {/* Is Fee Refundable Checkbox */}
                        <div className="flex min-h-[2.25rem] items-center">
                            <input
                                type="checkbox"
                                name="is_refundable"
                                id="is_refundable"
                                checked={formData.is_refundable}
                                onChange={handleInputChange}
                                className="h-4 w-4 rounded border-neutral-300 accent-primary-600"
                            />
                            <label htmlFor="is_refundable" className="ml-2 text-sm text-neutral-700">
                                Is Fee Refundable?
                            </label>
                        </div>

                        {/* Description */}
                        <div>
                            <label htmlFor="ft-description" className="label">
                                Description
                            </label>
                            <textarea
                                id="ft-description"
                                name="description"
                                value={formData.description}
                                onChange={handleInputChange}
                                rows={3}
                                className="textarea"
                                placeholder="Optional description"
                            />
                        </div>

                        {/* Form Buttons */}
                        <div className="form-actions">
                            <button
                                type="button"
                                onClick={resetForm}
                                className="btn btn-secondary"
                            >
                                Reset
                            </button>
                            <button
                                type="submit"
                                className="btn btn-primary"
                            >
                                <Check className="h-4 w-4" aria-hidden="true" /> Save Fee Type
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Fee Types Table */}
            <div className="table-wrap">
                <table className="data-table table-stack">
                    <thead>
                        <tr>
                            <th>Fee Type</th>
                            <th>Branch</th>
                            <th>Category</th>
                            <th>Fee Type Group</th>
                            <th>Type</th>
                            <th>Display Name</th>
                            <th>Fee Refundable</th>
                            <th className="actions">Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        {feeTypes.length === 0 ? (
                            <tr>
                                <td colSpan={8}>
                                    <EmptyState
                                        title="No fee types found"
                                        description={'Click "Add New Fee Type" to create one.'}
                                    />
                                </td>
                            </tr>
                        ) : (
                            feeTypes.map((feeType) => (
                                <tr key={feeType.id}>
                                    <td data-label="Fee Type" data-primary className="font-medium text-neutral-900">
                                        {feeType.fee_type}
                                    </td>
                                    <td data-label="Branch">
                                        <span className={`badge ${!feeType.branch || feeType.branch === 'All'
                                            ? 'badge-primary'
                                            : 'badge-neutral'
                                            }`}>
                                            {feeType.branch || 'All'}
                                        </span>
                                    </td>
                                    <td data-label="Category">
                                        {feeType.category || '-'}
                                    </td>
                                    <td data-label="Fee Type Group">
                                        {feeType.fee_type_group || '-'}
                                    </td>
                                    <td data-label="Type">
                                        <span className="badge badge-neutral">
                                            {feeType.type}
                                        </span>
                                    </td>
                                    <td data-label="Display Name">
                                        {feeType.display_name || '-'}
                                    </td>
                                    <td data-label="Fee Refundable">
                                        <span className={`badge ${feeType.is_refundable
                                            ? 'badge-success'
                                            : 'badge-warning'
                                            }`}>
                                            {feeType.is_refundable ? 'Yes' : 'No'}
                                        </span>
                                    </td>
                                    <td className="actions">
                                        <div className="flex justify-end gap-2">
                                            <button
                                                type="button"
                                                onClick={() => handleEdit(feeType)}
                                                className="btn btn-secondary btn-sm"
                                            >
                                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => feeType.id && handleDelete(feeType.id)}
                                                className="btn btn-danger-outline btn-sm"
                                            >
                                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

export default FeeTypeManagement;
