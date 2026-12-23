import React, { useState, useEffect, useRef } from 'react';
import api from '../api';
import { canWrite } from '../utils/permissions';
import { Pencil, Trash2 } from 'lucide-react';
import { EmptyState, notify, confirmDialog } from '../ui';

interface FeeType {
    id: number;
    fee_type: string;
    type: string;
    branch?: string;
}

interface Installment {
    id?: number;
    installment_no: number;
    title: string;
    start_date: string;
    end_date: string;
    last_pay_date: string;
    is_admission: boolean;
    description?: string;
    fee_type_id?: number | null;
    fee_type_name?: string;
    branch?: string;
    location?: string;
    academic_year?: string;
}

interface BranchOption {
    id: number | string;
    name: string;
    location_name: string;
}

interface BulkConfig {
    fee_type_id: string;
    count: number;
    start_month_idx: number;
    year: number;
    start_installment_no: number;
    branch: string;
    location: string;
    academic_year: string;
    cutoff_day: number;
}

// ─── Bulk Preview Component ───────────────────────────────────────────────────
const BulkPreview: React.FC<{ bulkConfig: BulkConfig; MONTHS: string[] }> = ({ bulkConfig, MONTHS }) => {
    const count = parseInt(bulkConfig.count.toString()) || 0;
    const startIdx = parseInt(bulkConfig.start_month_idx.toString()) || 0;
    const year = parseInt(bulkConfig.year.toString()) || new Date().getFullYear();
    const cutoffDay = parseInt((bulkConfig.cutoff_day ?? 5).toString());

    if (!count || count < 1) return null;

    const preview = [];
    for (let i = 0; i < Math.min(count, 6); i++) {
        const monthIdx = (startIdx + i) % 12;
        const calMonth = (monthIdx + 3) % 12;
        const yearOffset = Math.floor((startIdx + 3 + i) / 12);
        const actualYear = year + yearOffset - Math.floor((startIdx + 3) / 12);
        const lastDay = new Date(actualYear, calMonth + 1, 0).getDate();
        const safeCutoff = Math.min(cutoffDay, lastDay);

        preview.push({
            title: `${MONTHS[monthIdx]} Fee`,
            start: `01/${String(calMonth + 1).padStart(2, '0')}/${actualYear}`,
            end: `${String(lastDay).padStart(2, '0')}/${String(calMonth + 1).padStart(2, '0')}/${actualYear}`,
            cutoff: `${String(safeCutoff).padStart(2, '0')}/${String(calMonth + 1).padStart(2, '0')}/${actualYear}`
        });
    }

    return (
        <div className="mt-4 overflow-hidden rounded-lg border border-neutral-200 bg-white">
            <div className="border-b border-neutral-200 bg-neutral-50 px-3 py-2 text-sm font-medium text-neutral-800">
                Preview — first {Math.min(count, 6)} of {count} installments
            </div>
            <div className="overflow-x-auto">
                <table className="data-table table-compact">
                    <thead>
                        <tr>
                            <th>Title</th>
                            <th>Start</th>
                            <th>End</th>
                            <th>Cut-off</th>
                        </tr>
                    </thead>
                    <tbody>
                        {preview.map((p, i) => (
                            <tr key={i}>
                                <td className="font-medium text-neutral-900">{p.title}</td>
                                <td className="whitespace-nowrap tabular-nums">{p.start}</td>
                                <td className="whitespace-nowrap tabular-nums">{p.end}</td>
                                <td className="whitespace-nowrap font-medium tabular-nums text-primary-700">{p.cutoff}</td>
                            </tr>
                        ))}
                        {count > 6 && (
                            <tr>
                                <td colSpan={4} className="text-center text-xs text-neutral-500">
                                    + {count - 6} more months…
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

// ─── Main Component ───────────────────────────────────────────────────────────
const FeeInstallments: React.FC = () => {
    const [installments, setInstallments] = useState<Installment[]>([]);
    const [feeTypes, setFeeTypes] = useState<FeeType[]>([]);
    const [academicYearOptions, setAcademicYearOptions] = useState<string[]>([]);

    const [formData, setFormData] = useState<Installment>({
        installment_no: 1,
        title: '',
        start_date: '',
        end_date: '',
        last_pay_date: '',
        is_admission: false,
        description: '',
        fee_type_id: null,
        branch: '',
        location: '',
        academic_year: ''
    });

    // Bulk Generation State
    const [bulkMode, setBulkMode] = useState(false);
    const [bulkConfig, setBulkConfig] = useState<BulkConfig>({
        fee_type_id: '',
        count: 12,
        start_month_idx: 1,
        year: new Date().getFullYear() + 1,
        start_installment_no: 3,
        branch: '',
        location: '',
        academic_year: '',
        cutoff_day: 5
    });

    const [editingId, setEditingId] = useState<number | null>(null);


    const MONTHS = [
        'April', 'May', 'June', 'July', 'August', 'September',
        'October', 'November', 'December', 'January', 'February', 'March'
    ];

    const [selectedLocation, setSelectedLocation] = useState('All');

    // Copy Feature State
    const [allBranches, setAllBranches] = useState<BranchOption[]>([]);
    const [sourceBranchId, setSourceBranchId] = useState<string | number>('');
    const [copyTargets, setCopyTargets] = useState<Set<string>>(new Set());
    const [isCopyDropdownOpen, setIsCopyDropdownOpen] = useState(false);
    const [copying, setCopying] = useState(false);
    const [selectedCopyFeeTypeId, setSelectedCopyFeeTypeId] = useState<number | string>('');
    const copyDropdownRef = useRef<HTMLDivElement>(null);

    // Close dropdown on outside click
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (copyDropdownRef.current && !copyDropdownRef.current.contains(event.target as Node)) {
                setIsCopyDropdownOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    useEffect(() => {
        const user = JSON.parse(localStorage.getItem('user') || '{}');
        const isAdminUser = canWrite(user, 'setup.school-setup.setup-school');

        let globalBranch = localStorage.getItem('currentBranch') || 'All';

        const storedLocation = localStorage.getItem('currentLocation');
        const initialLocation = user.location || 'Hyderabad';
        const isGlobal = globalBranch === 'All' || globalBranch === 'All Branches';
        let viewLoc = 'All';

        if (isGlobal) {
            viewLoc = (storedLocation && storedLocation !== 'All') ? storedLocation : 'All';
        } else {
            viewLoc = initialLocation;
        }

        setSelectedLocation(viewLoc);

        const currentAcademicYear = localStorage.getItem('academicYear') || '';

        setFormData(prev => ({
            ...prev,
            branch: globalBranch,
            location: viewLoc === 'All' ? 'Hyderabad' : viewLoc,
            academic_year: currentAcademicYear
        }));
        setBulkConfig(prev => ({
            ...prev,
            branch: globalBranch,
            location: viewLoc === 'All' ? 'Hyderabad' : viewLoc,
            academic_year: currentAcademicYear
        }));

        if (!isGlobal) {
            api.get('/branches').then(res => {
                const branchList = res.data.branches || [];
                const mappedBranches = branchList.map((b: any) => ({
                    id: b.id,
                    name: b.branch_name,
                    location_name: b.location_name || 'Unknown Location'
                }));
                setAllBranches(mappedBranches);

                const b = branchList.find(
                    (br: any) => br.branch_name.toLowerCase() === globalBranch.toLowerCase()
                );
                if (b) {
                    const locMap: { [key: string]: string } = { HYD: 'Hyderabad', MUM: 'Mumbai' };
                    const code = (b.location_code || '').toUpperCase();
                    const resolvedLoc = locMap[code] || initialLocation;
                    setSelectedLocation(resolvedLoc);
                    setFormData(prev => ({ ...prev, location: resolvedLoc }));
                    setSourceBranchId(b.id);
                }
            }).catch(err => console.error('Error fetching branch info:', err));
        } else {
            setSelectedLocation('All');
            setFormData(prev => ({ ...prev, location: 'All' }));
            setBulkConfig(prev => ({ ...prev, location: 'All' }));
        }
    }, []);

    useEffect(() => { fetchInstallments(); }, [selectedLocation]);
    useEffect(() => { fetchFeeTypes(); fetchAcademicYears(); }, []);

    // Auto-update installment number in add mode
    useEffect(() => {
        if (!editingId) {
            setFormData(prev => ({ ...prev, installment_no: installments.length + 1 }));
        }
    }, [installments, editingId]);

    // ── Fetchers ────────────────────────────────────────────────────────────────
    const fetchAcademicYears = async () => {
        try {
            const res = await api.get('/org/academic-years');
            const years = res.data.academic_years?.map((y: any) => y.name) || [];
            setAcademicYearOptions(years);
        } catch (error) {
            console.error('Error fetching academic years:', error);
            setAcademicYearOptions([]);
        }
    };

    const fetchInstallments = async () => {
        try {
            let globalBranch = localStorage.getItem('currentBranch') || 'All';
            const branchParam = globalBranch === 'All Branches' || globalBranch === 'All' ? 'All' : globalBranch;
            const response = await api.get('/installment-schedule', {
                params: { branch: branchParam, location: selectedLocation }
            });
            setInstallments(response.data.installments || []);
        } catch (error) {
            console.error('Error fetching installments:', error);
        }
    };

    const fetchFeeTypes = async () => {
        try {
            const response = await api.get('/fee-types');
            setFeeTypes(response.data.fee_types || []);
        } catch (error) {
            console.error('Error fetching fee types:', error);
        }
    };

    // ── Handlers ────────────────────────────────────────────────────────────────
    const handleInputChange = (
        e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
    ) => {
        const { name, value, type } = e.target;
        const { checked } = e.target as HTMLInputElement;
        setFormData(prev => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
    };

    const handleBulkChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        const numericFields = ['count', 'start_month_idx', 'year', 'start_installment_no', 'cutoff_day'];
        const coercedValue = numericFields.includes(name) ? (parseInt(value) || 0) : value;
        setBulkConfig(prev => ({ ...prev, [name]: coercedValue }));
    };

    // ── Date helper ─────────────────────────────────────────────────────────────
    const formatDate = (d: Date): string => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    };

    // ── Bulk Generate ───────────────────────────────────────────────────────────
    const generateBulkInstallments = async () => {
        if (!bulkConfig.fee_type_id) {
            notify('Please select a Fee Type', 'warning');
            return;
        }

        const count = parseInt(bulkConfig.count.toString());
        const startIdx = parseInt(bulkConfig.start_month_idx.toString());
        const year = parseInt(bulkConfig.year.toString());
        const startNo = parseInt(bulkConfig.start_installment_no.toString());
        const cutoffDay = parseInt((bulkConfig.cutoff_day ?? 5).toString());
        const globalBranch = localStorage.getItem('currentBranch') || 'All';

        const newInstallments = [];

        for (let i = 0; i < count; i++) {
            // MONTHS: April=0 … March=11; map to JS calendar month (Jan=0)
            const monthIdx = (startIdx + i) % 12;
            const monthName = MONTHS[monthIdx];
            const calMonth = (monthIdx + 3) % 12; // 0-based JS month

            // Correct year rollover for any starting month
            const yearOffset = Math.floor((startIdx + 3 + i) / 12);
            const actualYear = year + yearOffset - Math.floor((startIdx + 3) / 12);

            const startDate = new Date(actualYear, calMonth, 1);
            const endDate = new Date(actualYear, calMonth + 1, 0); // last day of month

            // Clamp cutoff day to actual last day of that month (e.g. Feb 28/29)
            const safeCutoff = Math.min(cutoffDay, endDate.getDate());
            const cutoffDate = new Date(actualYear, calMonth, safeCutoff);

            newInstallments.push({
                installment_no: startNo + i,
                title: `${monthName} Fee`,
                start_date: formatDate(startDate),
                end_date: formatDate(endDate),
                last_pay_date: formatDate(cutoffDate),
                is_admission: false,
                description: `Monthly installment for ${monthName}`,
                fee_type_id: parseInt(bulkConfig.fee_type_id),
                branch: bulkConfig.branch || globalBranch || 'All',
                location: bulkConfig.location || 'Hyderabad',
                academic_year: bulkConfig.academic_year || ''
            });
        }

        try {
            await api.post('/installment-schedule', newInstallments);
            notify(`Successfully generated ${count} installments!`, 'success');
            fetchInstallments();
            setBulkMode(false);
        } catch (error) {
            console.error('Error generating bulk installments:', error);
            notify('Failed to generate installments', 'error');
        }
    };

    // ── Single Form Submit ───────────────────────────────────────────────────────
    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!formData.title || !formData.start_date || !formData.end_date || !formData.last_pay_date) {
            notify('Please fill all required fields', 'warning');
            return;
        }

        const globalBranch = localStorage.getItem('currentBranch') || 'All';
        const payload = {
            ...formData,
            installment_no: parseInt(formData.installment_no.toString()),
            fee_type_id: formData.fee_type_id ? parseInt(formData.fee_type_id.toString()) : null,
            branch: formData.branch || globalBranch || 'All',
            location: formData.location || 'Hyderabad',
            academic_year: formData.academic_year || ''
        };

        try {
            if (editingId) {
                await api.put(`/installment-schedule/${editingId}`, payload);
                notify('Installment updated successfully!', 'success');
            } else {
                await api.post('/installment-schedule', payload);
                notify('Installment created successfully!', 'success');
            }
            fetchInstallments();
            handleReset();
        } catch (error) {
            console.error('Error saving installment:', error);
            notify('Failed to save installment', 'error');
        }
    };

    const handleEdit = (installment: Installment) => {
        setFormData({
            installment_no: installment.installment_no,
            title: installment.title,
            start_date: installment.start_date,
            end_date: installment.end_date,
            last_pay_date: installment.last_pay_date,
            is_admission: installment.is_admission,
            description: installment.description || '',
            fee_type_id: installment.fee_type_id || null,
            branch: installment.branch || 'All',
            location: installment.location || 'Hyderabad',
            academic_year: installment.academic_year || ''
        });
        setEditingId(installment.id || null);
        setBulkMode(false);
    };

    const handleDelete = async (id: number) => {
        if (!(await confirmDialog('Are you sure you want to delete this installment?'))) return;
        try {
            await api.delete(`/installment-schedule/${id}`);
            notify('Installment deleted successfully!', 'success');
            fetchInstallments();
        } catch (error) {
            console.error('Error deleting installment:', error);
            notify('Failed to delete installment', 'error');
        }
    };

    const handleReset = () => {
        setFormData({
            installment_no: installments.length + 1,
            title: '',
            start_date: '',
            end_date: '',
            last_pay_date: '',
            is_admission: false,
            description: '',
            fee_type_id: null,
            branch: localStorage.getItem('currentBranch') || 'All',
            location: 'Hyderabad',
            academic_year: ''
        });
        setEditingId(null);
    };

    // ── Copy Logic ──────────────────────────────────────────────────────────────
    const toggleCopyTarget = (branchId: string) => {
        const newTargets = new Set(copyTargets);
        if (newTargets.has(branchId)) newTargets.delete(branchId);
        else newTargets.add(branchId);
        setCopyTargets(newTargets);
    };

    const handleCopy = async () => {
        if (copyTargets.size === 0) {
            notify('Please select at least one branch to copy to.', 'warning');
            return;
        }
        if (!selectedCopyFeeTypeId) {
            notify('Please select a Fee Type to copy installments for.', 'warning');
            return;
        }
        if (!confirm(`Are you sure you want to copy installments for the selected fee type to ${copyTargets.size} branches?`)) return;

        setCopying(true);
        try {
            await api.post('/fees/copy-installments', {
                source_branch_id: sourceBranchId,
                target_branch_ids: Array.from(copyTargets),
                source_fee_type_id: selectedCopyFeeTypeId,
                academic_year: localStorage.getItem('academicYear') || ''
            });
            notify('Installments copied successfully!', 'success');
            setCopyTargets(new Set());
            setSelectedCopyFeeTypeId('');
            setIsCopyDropdownOpen(false);
        } catch (error: any) {
            console.error('Copy failed', error);
            notify(error.response?.data?.error || 'Failed to copy installments.', 'error');
        } finally {
            setCopying(false);
        }
    };

    // ── Derived Values ──────────────────────────────────────────────────────────
    const currentBranch = localStorage.getItem('currentBranch');
    const isSpecificBranch = currentBranch && currentBranch !== 'All' && currentBranch !== 'All Branches';

    const availableBranches = allBranches.filter(
        b => String(b.id) !== String(sourceBranchId) && b.name !== 'All Branches' && b.name !== 'All'
    );
    const branchesByLocation: { [key: string]: BranchOption[] } = {};
    availableBranches.forEach(b => {
        if (!branchesByLocation[b.location_name]) branchesByLocation[b.location_name] = [];
        branchesByLocation[b.location_name].push(b);
    });

    const copyableFeeTypes = feeTypes.filter(ft => ft.branch === 'All' || ft.branch === currentBranch);

    // ── Render ──────────────────────────────────────────────────────────────────
    return (
        <div className="space-y-4">

            {/* ── Header ── */}
            <div className="page-header">
                <div className="min-w-0">
                    <h1 className="page-title">Fee Installments</h1>
                    <p className="page-subtitle">Define the installment schedule (start, end and cut-off dates) for each fee type.</p>
                </div>

                {/* Copy to Branches Button */}
                {isSpecificBranch && (
                    <div className="relative" ref={copyDropdownRef}>
                        <button
                            type="button"
                            className="btn btn-secondary w-full sm:w-auto"
                            aria-haspopup="dialog"
                            aria-expanded={isCopyDropdownOpen}
                            onClick={() => setIsCopyDropdownOpen(!isCopyDropdownOpen)}
                        >
                            <span>Copy to Branches</span>
                            <span className="text-xs" aria-hidden="true">▼</span>
                        </button>

                        {isCopyDropdownOpen && (
                            <div className="menu absolute left-0 top-full mt-1.5 max-h-96 w-full overflow-y-auto p-2 sm:left-auto sm:right-0 sm:w-80">
                                <div className="mb-2 rounded bg-neutral-50 p-2">
                                    <label htmlFor="fi-copy-fee-type" className="label">
                                        Select Fee Type to Copy:
                                    </label>
                                    <select
                                        id="fi-copy-fee-type"
                                        className="select"
                                        value={selectedCopyFeeTypeId}
                                        onChange={e => setSelectedCopyFeeTypeId(e.target.value)}
                                    >
                                        <option value="">-- Select Fee Type --</option>
                                        {copyableFeeTypes.map(ft => (
                                            <option key={ft.id} value={ft.id}>{ft.fee_type} ({ft.type})</option>
                                        ))}
                                    </select>
                                </div>

                                <div className="mb-2 border-b border-neutral-200 px-2 pb-2 text-sm font-semibold text-neutral-700">
                                    Select Target Branches
                                </div>

                                {Object.keys(branchesByLocation).length === 0 ? (
                                    <div className="p-4 text-center text-sm text-neutral-500">No other branches available</div>
                                ) : (
                                    Object.keys(branchesByLocation).map(loc => (
                                        <div key={loc} className="mb-1">
                                            <div className="rounded bg-neutral-50 px-3 py-2 text-sm font-semibold text-neutral-900">{loc}</div>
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

                                <div className="sticky bottom-0 mt-2 flex items-center justify-between gap-2 border-t border-neutral-200 bg-white p-1 pt-2">
                                    <span className="text-xs text-neutral-500">{copyTargets.size} selected</span>
                                    <button
                                        type="button"
                                        onClick={handleCopy}
                                        disabled={copying || copyTargets.size === 0 || !selectedCopyFeeTypeId}
                                        className="btn btn-primary btn-sm"
                                    >
                                        {copying ? 'Copying...' : 'Confirm Copy'}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* ── Single Installment Form ── */}
            <div className="card">
                <div className="card-header">
                    <h2 className="section-title">
                        {editingId ? 'Edit Installment' : 'Add New Installment'}
                    </h2>
                </div>

                <form onSubmit={handleSubmit} className="card-body space-y-4">
                    <div className="form-grid">

                        <div>
                            <label htmlFor="fi-fee-type" className="label">Fee Type</label>
                            <select
                                id="fi-fee-type"
                                name="fee_type_id"
                                value={formData.fee_type_id || ''}
                                onChange={handleInputChange}
                                className="select"
                            >
                                <option value="">Select FeeType</option>
                                {feeTypes
                                    .filter(ft => {
                                        const cb = formData.branch || localStorage.getItem('currentBranch') || 'All';
                                        return !ft.branch || ft.branch === 'All' || ft.branch === cb;
                                    })
                                    .map(ft => (
                                        <option key={ft.id} value={ft.id}>{ft.fee_type}</option>
                                    ))}
                            </select>
                        </div>

                        <div>
                            <label htmlFor="fi-installment-no" className="label label-required">Installment No</label>
                            <input
                                id="fi-installment-no"
                                type="number"
                                inputMode="numeric"
                                name="installment_no"
                                value={formData.installment_no}
                                onChange={handleInputChange}
                                className="input"
                                required
                            />
                        </div>

                        <div>
                            <label htmlFor="fi-title" className="label label-required">Title</label>
                            <input
                                id="fi-title"
                                type="text"
                                name="title"
                                value={formData.title}
                                onChange={handleInputChange}
                                placeholder="e.g., April Fee"
                                className="input"
                                required
                            />
                        </div>

                        <div>
                            <label htmlFor="fi-start-date" className="label label-required">Start Date</label>
                            <input
                                id="fi-start-date"
                                type="date"
                                name="start_date"
                                value={formData.start_date}
                                onChange={handleInputChange}
                                className="input"
                                required
                            />
                        </div>

                        <div>
                            <label htmlFor="fi-end-date" className="label label-required">End Date</label>
                            <input
                                id="fi-end-date"
                                type="date"
                                name="end_date"
                                value={formData.end_date}
                                onChange={handleInputChange}
                                className="input"
                                required
                            />
                        </div>

                        <div>
                            <label htmlFor="fi-last-pay-date" className="label label-required">Cut Off Date</label>
                            <input
                                id="fi-last-pay-date"
                                type="date"
                                name="last_pay_date"
                                value={formData.last_pay_date}
                                onChange={handleInputChange}
                                className="input"
                                required
                            />
                        </div>

                        <div>
                            <label htmlFor="fi-academic-year" className="label">Academic Year</label>
                            <select
                                id="fi-academic-year"
                                name="academic_year"
                                className="select"
                                value={formData.academic_year}
                                onChange={handleInputChange}
                            >
                                <option value="">Select Year</option>
                                {academicYearOptions.map(year => (
                                    <option key={year} value={year}>{year}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    <div>
                        <label htmlFor="fi-description" className="label">Description</label>
                        <textarea
                            id="fi-description"
                            name="description"
                            value={formData.description}
                            onChange={handleInputChange}
                            rows={2}
                            className="textarea"
                            placeholder="Optional description"
                        />
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row">
                        <button
                            type="submit"
                            className="btn btn-primary"
                        >
                            {editingId ? 'Update' : 'Save'}
                        </button>
                        <button
                            type="button"
                            onClick={handleReset}
                            className="btn btn-secondary"
                        >
                            Reset
                        </button>
                    </div>
                </form>
            </div>

            {/* ── Bulk Generation Panel ── */}
            <div className="card">
                <div className="card-header">
                    <div className="min-w-0">
                        <h2 className="section-title">Bulk Generate Installments</h2>
                        <p className="mt-0.5 text-sm text-neutral-500">Generate up to 12 installments in one click with automatic year rollover</p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setBulkMode(!bulkMode)}
                        className="btn btn-secondary btn-sm shrink-0"
                    >
                        {bulkMode ? '✕ Cancel' : '+ Bulk Generate'}
                    </button>
                </div>

                {bulkMode && (
                    <div className="card-body">
                        <div className="form-grid">

                            {/* Fee Type */}
                            <div>
                                <label htmlFor="fi-bulk-fee-type" className="label label-required">Fee Type</label>
                                <select
                                    id="fi-bulk-fee-type"
                                    name="fee_type_id"
                                    value={bulkConfig.fee_type_id}
                                    onChange={handleBulkChange}
                                    className="select"
                                >
                                    <option value="">Select Fee Type</option>
                                    {feeTypes
                                        .filter(ft => {
                                            const cb = bulkConfig.branch || localStorage.getItem('currentBranch') || 'All';
                                            return !ft.branch || ft.branch === 'All' || ft.branch === cb;
                                        })
                                        .map(ft => (
                                            <option key={ft.id} value={ft.id}>{ft.fee_type}</option>
                                        ))}
                                </select>
                            </div>

                            {/* Starting Month */}
                            <div>
                                <label htmlFor="fi-bulk-start-month" className="label label-required">Starting Month</label>
                                <select
                                    id="fi-bulk-start-month"
                                    name="start_month_idx"
                                    value={bulkConfig.start_month_idx}
                                    onChange={handleBulkChange}
                                    className="select"
                                >
                                    {MONTHS.map((m, i) => (
                                        <option key={m} value={i}>{m}</option>
                                    ))}
                                </select>
                            </div>

                            {/* Starting Year */}
                            <div>
                                <label htmlFor="fi-bulk-year" className="label label-required">Starting Year</label>
                                <input
                                    id="fi-bulk-year"
                                    type="number"
                                    inputMode="numeric"
                                    name="year"
                                    value={bulkConfig.year}
                                    onChange={handleBulkChange}
                                    min={2020}
                                    max={2100}
                                    className="input"
                                />
                            </div>

                            {/* Number of Installments */}
                            <div className="lg:col-span-2">
                                <label htmlFor="fi-bulk-count" className="label">
                                    Number of Installments <span className="text-danger-600">*</span>
                                    <span className="ml-1 text-xs font-normal text-neutral-500">(max 12)</span>
                                </label>
                                <div className="flex gap-2">
                                    {[3, 6, 12].map(n => (
                                        <button
                                            key={n}
                                            type="button"
                                            aria-pressed={bulkConfig.count === n}
                                            onClick={() => setBulkConfig(prev => ({ ...prev, count: n }))}
                                            className={`btn min-w-0 flex-1 px-2 ${bulkConfig.count === n
                                                ? 'btn-primary'
                                                : 'btn-secondary'
                                                }`}
                                        >
                                            {n}
                                        </button>
                                    ))}
                                    <input
                                        id="fi-bulk-count"
                                        type="number"
                                        inputMode="numeric"
                                        name="count"
                                        value={bulkConfig.count}
                                        onChange={e => {
                                            const val = parseInt(e.target.value);
                                            if (isNaN(val)) return;
                                            if (val > 12) {
                                                notify('Number of installments cannot exceed 12', 'warning');
                                                setBulkConfig(prev => ({ ...prev, count: 12 }));
                                                return;
                                            }
                                            if (val < 1) {
                                                setBulkConfig(prev => ({ ...prev, count: 1 }));
                                                return;
                                            }
                                            setBulkConfig(prev => ({ ...prev, count: val }));
                                        }}
                                        min={1}
                                        max={12}
                                        placeholder="Custom"
                                        className={`input w-20 shrink-0 sm:w-24 ${bulkConfig.count > 12
                                            ? 'input-error bg-danger-50'
                                            : ''
                                            }`}
                                    />
                                </div>
                                {bulkConfig.count > 12 && (
                                    <p className="field-error">Maximum 12 installments allowed</p>
                                )}
                            </div>

                            {/* Cut-off Day */}
                            <div>
                                <label htmlFor="fi-bulk-cutoff" className="label">
                                    Cut-off Day of Month <span className="text-danger-600">*</span>
                                    <span className="ml-1 text-xs font-normal text-neutral-500">(1–28, e.g. 5 = every 5th)</span>
                                </label>
                                <input
                                    id="fi-bulk-cutoff"
                                    type="number"
                                    inputMode="numeric"
                                    name="cutoff_day"
                                    value={bulkConfig.cutoff_day}
                                    onChange={handleBulkChange}
                                    min={1}
                                    max={28}
                                    className="input"
                                />
                            </div>

                            {/* Academic Year */}
                            <div>
                                <label htmlFor="fi-bulk-academic-year" className="label">Academic Year</label>
                                <select
                                    id="fi-bulk-academic-year"
                                    name="academic_year"
                                    value={bulkConfig.academic_year}
                                    onChange={handleBulkChange}
                                    className="select"
                                >
                                    <option value="">Select Year</option>
                                    {academicYearOptions.map(year => (
                                        <option key={year} value={year}>{year}</option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        {/* Live Preview */}
                        <BulkPreview bulkConfig={bulkConfig} MONTHS={MONTHS} />

                        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                            <button
                                type="button"
                                onClick={generateBulkInstallments}
                                disabled={bulkConfig.count > 12 || bulkConfig.count < 1}
                                className="btn btn-primary"
                            >
                                Generate {bulkConfig.count} Installments
                            </button>
                            <button
                                type="button"
                                onClick={() => setBulkMode(false)}
                                className="btn btn-secondary"
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                )}
            </div>


            {/* ── Installments Table ── */}
            <div>
                <h2 className="section-title mb-3">Fee Installments</h2>
                <div className="table-wrap">
                    <table className="data-table table-stack">
                        <thead>
                            <tr>
                                {/*<th className="px-4 py-3 text-left text-sm font-semibold text-gray-700 border-b">No.</th>*/}
                                <th>Fee Type</th>
                                <th>Title</th>
                                <th>Start Date</th>
                                <th>End Date</th>
                                <th>Last Pay Date</th>
                                <th>Branch</th>
                                <th className="actions">Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            {installments.length === 0 ? (
                                <tr>
                                    <td colSpan={7}>
                                        <EmptyState title="No installments added yet" />
                                    </td>
                                </tr>
                            ) : (
                                installments.map(installment => (
                                    <tr key={installment.id}>
                                        {/*<td className="px-4 py-3 text-sm text-gray-800 border-b">{installment.installment_no}</td>*/}
                                        <td data-label="Fee Type">{installment.fee_type_name || '-'}</td>
                                        <td data-label="Title" data-primary>
                                            {installment.title}
                                            {installment.is_admission && (
                                                <span className="badge badge-success ml-2">Admission</span>
                                            )}
                                        </td>
                                        <td data-label="Start Date" className="whitespace-nowrap tabular-nums">
                                            {new Date(installment.start_date).toLocaleDateString('en-GB')}
                                        </td>
                                        <td data-label="End Date" className="whitespace-nowrap tabular-nums">
                                            {new Date(installment.end_date).toLocaleDateString('en-GB')}
                                        </td>
                                        <td data-label="Last Pay Date" className="whitespace-nowrap tabular-nums">
                                            {new Date(installment.last_pay_date).toLocaleDateString('en-GB')}
                                        </td>
                                        <td data-label="Branch">{installment.branch || 'All'}</td>
                                        <td className="actions">
                                            <div className="flex justify-end gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => handleEdit(installment)}
                                                    className="btn btn-secondary btn-sm"
                                                >
                                                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDelete(installment.id!)}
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

        </div>
    );
};

export default FeeInstallments; 
