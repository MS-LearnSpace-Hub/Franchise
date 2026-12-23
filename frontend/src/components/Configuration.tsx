import React, { useState, useEffect, useCallback } from 'react';
import { Page } from '../App';
import { ChevronDown, Trash2, Edit2, Plus, RotateCcw, Calendar, Clock } from 'lucide-react';
import api from '../api';
import { EmptyState, LoadingState, confirmDialog } from '../ui';

interface ConfigurationProps {
    navigateTo?: (page: Page) => void;
}

interface DropdownItem {
    label: string;
    onClick?: () => void;
    disabled?: boolean;
}

interface DropdownProps {
    title: string;
    items: DropdownItem[];
    isActive?: boolean;
}

interface BranchOption {
    id: number;
    branch_name: string;
    branch_code: string;
}

interface ClassOption {
    id: number;
    class_name: string;
}

interface WeekoffRule {
    id: number;
    branch_id: number;
    branch_name: string;
    class_id: number | null;
    weekday: number;
    weekday_name: string;
    week_number: number | null;
    week_label: string;
    title: string;
    academic_year: string;
}

interface Holiday {
    id: number;
    branch_id: number;
    branch_name: string;
    class_id: number | null;
    title: string;
    start_date: string;
    end_date: string;
    holiday_for: string;
    description: string;
    display_order: number | null;
    academic_year: string;
}

const WEEKDAYS = [
    { value: 0, label: 'Monday' },
    { value: 1, label: 'Tuesday' },
    { value: 2, label: 'Wednesday' },
    { value: 3, label: 'Thursday' },
    { value: 4, label: 'Friday' },
    { value: 5, label: 'Saturday' },
    { value: 6, label: 'Sunday' },
];

const WEEK_OPTIONS = [
    { value: null, label: 'Every Week' },
    { value: 1, label: 'First Week' },
    { value: 2, label: 'Second Week' },
    { value: 3, label: 'Third Week' },
    { value: 4, label: 'Fourth Week' },
    { value: 5, label: 'Fifth Week' },
];

/** Resolve the user's current branch to a branch object */
function resolveCurrentBranch(branches: BranchOption[]): BranchOption | null {
    if (branches.length === 0) return null;
    const currentBranchName = localStorage.getItem('currentBranch') || '';
    if (currentBranchName && currentBranchName !== 'All' && currentBranchName !== 'All Branches') {
        const match = branches.find(
            b => b.branch_name === currentBranchName || b.branch_code === currentBranchName
        );
        if (match) return match;
    }
    return branches[0]; // fallback to first branch
}

const NavDropdown: React.FC<DropdownProps> = ({ title, items, isActive }) => {
    const [isOpen, setIsOpen] = useState(false);

    return (
        <div
            className="relative shrink-0"
            onMouseEnter={() => setIsOpen(true)}
            onMouseLeave={() => setIsOpen(false)}
            onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsOpen(false);
            }}
            onKeyDown={(e) => {
                if (e.key === 'Escape') setIsOpen(false);
            }}
        >
            <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={isOpen}
                aria-pressed={Boolean(isActive)}
                onClick={() => setIsOpen(true)}
                className={`tab mb-0 ${isActive ? 'tab-active' : ''}`}
            >
                {title} <ChevronDown size={14} aria-hidden="true" />
            </button>

            {isOpen && (
                <div className="menu absolute left-0 top-full w-52" role="menu">
                    {items.map((item, idx) => (
                        <button
                            key={idx}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                                if (!item.disabled && item.onClick) {
                                    item.onClick();
                                    setIsOpen(false);
                                }
                            }}
                            disabled={item.disabled}
                            className={`menu-item min-h-[2.5rem]
                ${item.disabled
                                    ? "cursor-not-allowed text-neutral-400 hover:bg-transparent"
                                    : ""
                                }
              `}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};

// ================================================================
// WEEKOFF POLICY COMPONENT
// ================================================================
const WeekoffPolicy: React.FC<{ branches: BranchOption[] }> = ({ branches }) => {
    const [rules, setRules] = useState<WeekoffRule[]>([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    // Form state
    const [selectedDay, setSelectedDay] = useState<number>(6); // Default Sunday
    const [selectedWeek, setSelectedWeek] = useState<number | null>(null); // Every
    const [selectedBranch, setSelectedBranch] = useState<number>(0);
    const [selectedClass, setSelectedClass] = useState<number | ''>(''); // '' = All Classes
    const [classOptions, setClassOptions] = useState<ClassOption[]>([]);

    // Auto-select current branch on mount
    useEffect(() => {
        const resolved = resolveCurrentBranch(branches);
        if (resolved) setSelectedBranch(resolved.id);
    }, [branches]);

    // Fetch classes when branch changes
    useEffect(() => {
        if (!selectedBranch) {
            setClassOptions([]);
            return;
        }
        const branchObj = branches.find(b => b.id === selectedBranch);
        const branchName = branchObj?.branch_name || '';
        api.get('/classes', { params: { branch: branchName } })
            .then(res => setClassOptions(res.data?.classes || []))
            .catch(err => {
                console.error('Error fetching classes:', err);
                setClassOptions([]);
            });
    }, [selectedBranch, branches]);

    const fetchRules = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.get('/config/weekoff');
            setRules(res.data || []);
        } catch (err: any) {
            console.error('Error fetching weekoff rules:', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchRules();
    }, [fetchRules]);

    const handleSave = async () => {
        if (!selectedBranch) {
            setMessage({ type: 'error', text: 'Please select a branch' });
            return;
        }
        setSaving(true);
        setMessage(null);
        try {
            await api.post('/config/weekoff', {
                weekday: selectedDay,
                week_number: selectedWeek,
                branch_id: selectedBranch,
                class_id: selectedClass || null,
            });
            setMessage({ type: 'success', text: 'Weekoff rule created successfully!' });
            fetchRules();
        } catch (err: any) {
            const msg = err.response?.data?.error || 'Failed to create rule';
            setMessage({ type: 'error', text: msg });
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id: number) => {
        if (!(await confirmDialog('Are you sure you want to delete this weekoff rule?'))) return;
        try {
            await api.delete(`/config/weekoff/${id}`);
            setMessage({ type: 'success', text: 'Rule deleted' });
            fetchRules();
        } catch (err: any) {
            setMessage({ type: 'error', text: 'Failed to delete rule' });
        }
    };

    const handleReset = () => {
        setSelectedDay(6);
        setSelectedWeek(null);
        setSelectedClass('');
        const resolved = resolveCurrentBranch(branches);
        if (resolved) setSelectedBranch(resolved.id);
        setMessage(null);
    };

    return (
        <div>
            <div className="mb-4 flex flex-wrap items-center gap-2">
                <Clock className="text-primary-600" size={20} aria-hidden="true" />
                <h2 className="section-title">Week-off Policy</h2>
                <span className="badge badge-primary">
                    {rules.length} Rules
                </span>
            </div>

            {message && (
                <div
                    role={message.type === 'success' ? 'status' : 'alert'}
                    className={`alert mb-4 ${message.type === 'success' ? 'alert-success' : 'alert-danger'}`}
                >
                    {message.text}
                </div>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Left: Form */}
                <div className="min-w-0 rounded-lg border border-neutral-200 bg-neutral-50 p-4">
                    <h3 className="mb-3 text-sm font-semibold text-neutral-900">Add New Weekoff Rule</h3>

                    <div className="space-y-4">
                        {/* Branch */}
                        <div>
                            <label htmlFor="weekoff-branch" className="label label-required">Branch</label>
                            <select
                                id="weekoff-branch"
                                value={selectedBranch}
                                onChange={(e) => setSelectedBranch(Number(e.target.value))}
                                className="select"
                            >
                                <option value={0}>--Select Branch--</option>
                                {branches.map(b => (
                                    <option key={b.id} value={b.id}>{b.branch_name}</option>
                                ))}
                            </select>
                        </div>

                        {/* Class */}
                        <div>
                            <label htmlFor="weekoff-class" className="label">Class</label>
                            <select
                                id="weekoff-class"
                                value={selectedClass}
                                onChange={(e) => setSelectedClass(e.target.value ? Number(e.target.value) : '')}
                                className="select"
                            >
                                <option value="">All Classes</option>
                                {classOptions.map(c => (
                                    <option key={c.id} value={c.id}>{c.class_name}</option>
                                ))}
                            </select>
                        </div>

                        {/* Day */}
                        <div>
                            <label htmlFor="weekoff-day" className="label">Day</label>
                            <select
                                id="weekoff-day"
                                value={selectedDay}
                                onChange={(e) => setSelectedDay(Number(e.target.value))}
                                className="select"
                            >
                                {WEEKDAYS.map(d => (
                                    <option key={d.value} value={d.value}>{d.label}</option>
                                ))}
                            </select>
                        </div>

                        {/* Week Rule */}
                        <div role="radiogroup" aria-labelledby="weekoff-rule-label">
                            <span id="weekoff-rule-label" className="label">Rule</span>
                            <div className="grid grid-cols-1 gap-x-4 xs:grid-cols-2">
                                {WEEK_OPTIONS.map(opt => (
                                    <label key={String(opt.value)} className="flex min-h-[2.25rem] cursor-pointer items-center gap-2">
                                        <input
                                            type="radio"
                                            name="week_rule"
                                            checked={selectedWeek === opt.value}
                                            onChange={() => setSelectedWeek(opt.value)}
                                            className="h-4 w-4 shrink-0 text-primary-600 focus:ring-primary-500"
                                        />
                                        <span className="text-sm text-neutral-700">{opt.label}</span>
                                    </label>
                                ))}
                            </div>
                        </div>

                        {/* Preview */}
                        <div className="rounded-md border border-primary-200 bg-primary-50 px-3 py-2.5">
                            <span className="text-xs font-medium text-primary-700">Preview:</span>
                            <p className="mt-0.5 break-words text-sm font-semibold text-primary-900">
                                {selectedWeek === null ? 'Every' : WEEK_OPTIONS.find(o => o.value === selectedWeek)?.label?.replace(' Week', '')} – {WEEKDAYS.find(d => d.value === selectedDay)?.label}
                                {selectedClass ? ` (${classOptions.find(c => c.id === selectedClass)?.class_name})` : ' (All Classes)'}
                            </p>
                        </div>

                        {/* Buttons */}
                        <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                            <button
                                onClick={handleSave}
                                disabled={saving}
                                className="btn btn-primary w-full sm:w-auto sm:flex-1"
                            >
                                <Plus size={16} aria-hidden="true" />
                                {saving ? 'Saving...' : 'Save Rule'}
                            </button>
                            <button
                                onClick={handleReset}
                                className="btn btn-secondary w-full sm:w-auto"
                            >
                                <RotateCcw size={16} aria-hidden="true" />
                                Reset
                            </button>
                        </div>
                    </div>
                </div>

                {/* Right: Table */}
                <div className="min-w-0">
                    <h3 className="mb-3 text-sm font-semibold text-neutral-900">Existing Rules</h3>
                    {loading ? (
                        <LoadingState label="Loading..." />
                    ) : rules.length === 0 ? (
                        <EmptyState
                            className="rounded-lg border border-dashed border-neutral-300 bg-neutral-50"
                            icon={<Clock size={24} />}
                            title="No weekoff rules configured yet"
                        />
                    ) : (
                        <div className="table-wrap">
                            <table className="data-table table-stack">
                                <thead>
                                    <tr>
                                        <th>S.No</th>
                                        <th>Rule Title</th>
                                        <th>Branch</th>
                                        <th className="actions">Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rules.map((rule, idx) => (
                                        <tr key={rule.id}>
                                            <td data-label="S.No" className="text-neutral-500">{idx + 1}</td>
                                            <td data-label="Rule Title" data-primary className="font-medium text-neutral-900">{rule.title}</td>
                                            <td data-label="Branch">{rule.branch_name}</td>
                                            <td className="actions">
                                                <button
                                                    onClick={() => handleDelete(rule.id)}
                                                    className="btn-icon text-danger-600 hover:bg-danger-50 hover:text-danger-700"
                                                    title="Delete"
                                                    aria-label={`Delete rule ${rule.title}`}
                                                >
                                                    <Trash2 size={16} aria-hidden="true" />
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

// ================================================================
// HOLIDAY POLICY COMPONENT
// ================================================================
const HolidayPolicy: React.FC<{ branches: BranchOption[] }> = ({ branches }) => {
    const [holidays, setHolidays] = useState<Holiday[]>([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [editingId, setEditingId] = useState<number | null>(null);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    // Form state
    const [title, setTitle] = useState('');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [holidayFor, setHolidayFor] = useState('All');
    const [description, setDescription] = useState('');
    const [displayOrder, setDisplayOrder] = useState<number | ''>('');
    const [selectedBranch, setSelectedBranch] = useState<number>(0);
    const [selectedClass, setSelectedClass] = useState<number | ''>(''); // '' = All Classes
    const [classOptions, setClassOptions] = useState<ClassOption[]>([]);

    // Auto-select current branch on mount
    useEffect(() => {
        const resolved = resolveCurrentBranch(branches);
        if (resolved) setSelectedBranch(resolved.id);
    }, [branches]);

    // Fetch classes when branch changes
    useEffect(() => {
        if (!selectedBranch) {
            setClassOptions([]);
            return;
        }
        const branchObj = branches.find(b => b.id === selectedBranch);
        const branchName = branchObj?.branch_name || '';
        api.get('/classes', { params: { branch: branchName } })
            .then(res => setClassOptions(res.data?.classes || []))
            .catch(err => {
                console.error('Error fetching classes:', err);
                setClassOptions([]);
            });
    }, [selectedBranch, branches]);

    const fetchHolidays = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.get('/config/holiday');
            setHolidays(res.data || []);
        } catch (err: any) {
            console.error('Error fetching holidays:', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchHolidays();
    }, [fetchHolidays]);

    const handleSave = async () => {
        if (!title.trim() || !startDate || !endDate || !selectedBranch) {
            setMessage({ type: 'error', text: 'Title, Start Date, End Date, and Branch are required' });
            return;
        }

        setSaving(true);
        setMessage(null);
        try {
            const payload = {
                title: title.trim(),
                start_date: startDate,
                end_date: endDate,
                holiday_for: holidayFor,
                description: description.trim(),
                display_order: displayOrder || null,
                branch_id: selectedBranch,
                class_id: selectedClass || null,
            };

            if (editingId) {
                await api.put(`/config/holiday/${editingId}`, payload);
                setMessage({ type: 'success', text: 'Holiday updated successfully!' });
            } else {
                await api.post('/config/holiday', payload);
                setMessage({ type: 'success', text: 'Holiday created successfully!' });
            }
            handleReset();
            fetchHolidays();
        } catch (err: any) {
            const msg = err.response?.data?.error || 'Failed to save holiday';
            setMessage({ type: 'error', text: msg });
        } finally {
            setSaving(false);
        }
    };

    const handleEdit = (h: Holiday) => {
        setEditingId(h.id);
        setTitle(h.title);
        setStartDate(h.start_date);
        setEndDate(h.end_date);
        setHolidayFor(h.holiday_for);
        setDescription(h.description || '');
        setDisplayOrder(h.display_order || '');
        setSelectedBranch(h.branch_id);
        setSelectedClass(h.class_id || '');
    };

    const handleDelete = async (id: number) => {
        if (!(await confirmDialog('Are you sure you want to delete this holiday?'))) return;
        try {
            await api.delete(`/config/holiday/${id}`);
            setMessage({ type: 'success', text: 'Holiday deleted' });
            fetchHolidays();
        } catch (err: any) {
            setMessage({ type: 'error', text: 'Failed to delete holiday' });
        }
    };

    const handleReset = () => {
        setEditingId(null);
        setTitle('');
        setStartDate('');
        setEndDate('');
        setHolidayFor('All');
        setDescription('');
        setDisplayOrder('');
        setSelectedClass('');
        const resolved = resolveCurrentBranch(branches);
        if (resolved) setSelectedBranch(resolved.id);
        setMessage(null);
    };

    const formatDate = (dateStr: string) => {
        if (!dateStr) return '';
        // Parse YYYY-MM-DD string into local time to avoid UTC shift
        const parts = dateStr.split('-');
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10);
        const day = parseInt(parts[2], 10);
        const d = new Date(year, month - 1, day);
        return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    };

    return (
        <div>
            <div className="mb-4 flex flex-wrap items-center gap-2">
                <Calendar className="text-primary-600" size={20} aria-hidden="true" />
                <h2 className="section-title">Holiday Policy</h2>
                <span className="badge badge-primary">
                    {holidays.length} Holidays
                </span>
            </div>

            {message && (
                <div
                    role={message.type === 'success' ? 'status' : 'alert'}
                    className={`alert mb-4 ${message.type === 'success' ? 'alert-success' : 'alert-danger'}`}
                >
                    {message.text}
                </div>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Left: Form */}
                <div className="min-w-0 rounded-lg border border-neutral-200 bg-neutral-50 p-4">
                    <h3 className="mb-3 text-sm font-semibold text-neutral-900">
                        {editingId ? 'Edit Holiday' : 'Add New Holiday'}
                    </h3>

                    <div className="space-y-4">
                        {/* Branch */}
                        <div>
                            <label htmlFor="holiday-branch" className="label label-required">Branch</label>
                            <select
                                id="holiday-branch"
                                value={selectedBranch}
                                onChange={(e) => setSelectedBranch(Number(e.target.value))}
                                className="select"
                            >
                                <option value={0}>--Select Branch--</option>
                                {branches.map(b => (
                                    <option key={b.id} value={b.id}>{b.branch_name}</option>
                                ))}
                            </select>
                        </div>

                        {/* Class */}
                        <div>
                            <label htmlFor="holiday-class" className="label">Class</label>
                            <select
                                id="holiday-class"
                                value={selectedClass}
                                onChange={(e) => setSelectedClass(e.target.value ? Number(e.target.value) : '')}
                                className="select"
                            >
                                <option value="">All Classes</option>
                                {classOptions.map(c => (
                                    <option key={c.id} value={c.id}>{c.class_name}</option>
                                ))}
                            </select>
                        </div>

                        {/* Title */}
                        <div>
                            <label htmlFor="holiday-title" className="label label-required">Holiday Title</label>
                            <input
                                id="holiday-title"
                                type="text"
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                placeholder="e.g. Republic Day, Eid-ul-Fitr"
                                className="input"
                            />
                        </div>

                        {/* Holiday For */}
                        <div>
                            <label htmlFor="holiday-for" className="label">Holiday For</label>
                            <select
                                id="holiday-for"
                                value={holidayFor}
                                onChange={(e) => setHolidayFor(e.target.value)}
                                className="select"
                            >
                                <option value="All">All (Students & Staff)</option>
                                <option value="StudentOnly">Students Only</option>
                                <option value="StaffOnly">Staff Only</option>
                            </select>
                        </div>

                        {/* Dates */}
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <div>
                                <label htmlFor="holiday-start-date" className="label label-required">Start Date</label>
                                <input
                                    id="holiday-start-date"
                                    type="date"
                                    value={startDate}
                                    onChange={(e) => {
                                        setStartDate(e.target.value);
                                        if (!endDate) setEndDate(e.target.value);
                                    }}
                                    className="input"
                                />
                            </div>
                            <div>
                                <label htmlFor="holiday-end-date" className="label label-required">End Date</label>
                                <input
                                    id="holiday-end-date"
                                    type="date"
                                    value={endDate}
                                    onChange={(e) => setEndDate(e.target.value)}
                                    min={startDate}
                                    className="input"
                                />
                            </div>
                        </div>

                        {/* Display Order */}
                        <div>
                            <label htmlFor="holiday-display-order" className="label">Display Order</label>
                            <input
                                id="holiday-display-order"
                                type="number"
                                value={displayOrder}
                                onChange={(e) => setDisplayOrder(e.target.value ? Number(e.target.value) : '')}
                                placeholder="Optional ordering"
                                className="input"
                            />
                        </div>

                        {/* Description */}
                        <div>
                            <label htmlFor="holiday-description" className="label">Description</label>
                            <textarea
                                id="holiday-description"
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                placeholder="Optional description..."
                                rows={2}
                                className="textarea min-h-0 resize-none"
                            />
                        </div>

                        {/* Buttons */}
                        <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                            <button
                                onClick={handleSave}
                                disabled={saving}
                                className="btn btn-primary w-full sm:w-auto sm:flex-1"
                            >
                                <Plus size={16} aria-hidden="true" />
                                {saving ? 'Saving...' : (editingId ? 'Update Holiday' : 'Save Holiday')}
                            </button>
                            <button
                                onClick={handleReset}
                                className="btn btn-secondary w-full sm:w-auto"
                            >
                                <RotateCcw size={16} aria-hidden="true" />
                                Reset
                            </button>
                        </div>
                    </div>
                </div>

                {/* Right: Table */}
                <div className="min-w-0">
                    <h3 className="mb-3 text-sm font-semibold text-neutral-900">Holiday Calendar</h3>
                    {loading ? (
                        <LoadingState label="Loading..." />
                    ) : holidays.length === 0 ? (
                        <EmptyState
                            className="rounded-lg border border-dashed border-neutral-300 bg-neutral-50"
                            icon={<Calendar size={24} />}
                            title="No holidays configured yet"
                        />
                    ) : (
                        <div className="table-wrap">
                            <table className="data-table table-stack">
                                <thead>
                                    <tr>
                                        <th>S.No</th>
                                        <th>Name</th>
                                        <th>Date</th>
                                        <th>For</th>
                                        <th className="actions">Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {holidays.map((h, idx) => (
                                        <tr key={h.id}>
                                            <td data-label="S.No" className="text-neutral-500">{idx + 1}</td>
                                            <td data-label="Name" data-primary>
                                                <div className="min-w-0">
                                                    <div className="font-medium text-neutral-900">{h.title}</div>
                                                    {h.description && <div className="mt-0.5 text-xs font-normal text-neutral-500">{h.description}</div>}
                                                </div>
                                            </td>
                                            <td data-label="Date" className="text-[13px] text-neutral-600 sm:whitespace-nowrap">
                                                <span>
                                                    {formatDate(h.start_date)}
                                                    {h.start_date !== h.end_date && (
                                                        <> – {formatDate(h.end_date)}</>
                                                    )}
                                                </span>
                                            </td>
                                            <td data-label="For">
                                                <span className={`badge ${h.holiday_for === 'All' ? 'badge-primary'
                                                    : h.holiday_for === 'StudentOnly' ? 'badge-success'
                                                        : 'badge-warning'
                                                    }`}>
                                                    {h.holiday_for === 'All' ? 'All' : h.holiday_for === 'StudentOnly' ? 'Students' : 'Staff'}
                                                </span>
                                            </td>
                                            <td className="actions">
                                                <div className="flex items-center justify-end gap-1">
                                                    <button
                                                        onClick={() => handleEdit(h)}
                                                        className="btn-icon text-primary-600 hover:bg-primary-50 hover:text-primary-700"
                                                        title="Edit"
                                                        aria-label={`Edit holiday ${h.title}`}
                                                    >
                                                        <Edit2 size={15} aria-hidden="true" />
                                                    </button>
                                                    <button
                                                        onClick={() => handleDelete(h.id)}
                                                        className="btn-icon text-danger-600 hover:bg-danger-50 hover:text-danger-700"
                                                        title="Delete"
                                                        aria-label={`Delete holiday ${h.title}`}
                                                    >
                                                        <Trash2 size={15} aria-hidden="true" />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

// ================================================================
// MAIN CONFIGURATION COMPONENT
// ================================================================
const Configuration: React.FC<ConfigurationProps> = ({ navigateTo }) => {
    const [activeTab, setActiveTab] = useState<string>('masters');
    const [activeMaster, setActiveMaster] = useState<string | null>(null);
    const [branches, setBranches] = useState<BranchOption[]>([]);

    // Fetch branches on mount
    useEffect(() => {
        const fetchBranches = async () => {
            try {
                const res = await api.get('/branches');
                setBranches(res.data?.branches || []);
            } catch (err) {
                console.error('Error fetching branches:', err);
            }
        };
        fetchBranches();
    }, []);

    const handleMastersClick = (masterType: string) => {
        setActiveTab('masters');
        setActiveMaster(masterType);
    };

    return (
        <div className="page">
            {/* Header */}
            <div className="page-header">
                <div className="flex min-w-0 items-center gap-3">
                    <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700 sm:flex" aria-hidden="true">
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        </svg>
                    </span>
                    <div className="min-w-0">
                        <h1 className="page-title">Configuration Management</h1>
                        <p className="page-subtitle">Masters, settings and academic year options</p>
                    </div>
                </div>
                <span className="text-sm font-medium text-primary-700">Get Help</span>
            </div>

            {/* Section tabs: the Masters menu sits outside the scrolling strip so its popover is not clipped */}
            <div className="mb-4 flex items-end border-b border-neutral-200">
                <NavDropdown
                    title="Masters"
                    isActive={activeTab === 'masters'}
                    items={[
                        { label: "Departments", onClick: () => handleMastersClick("Departments") },
                        { label: "Designations", onClick: () => handleMastersClick("Designations") },
                        { label: "Week-off Policy", onClick: () => handleMastersClick("Week-off Policy") },
                        { label: "Holiday Policy", onClick: () => handleMastersClick("Holiday Policy") },
                    ]}
                />
                <div className="tabs min-w-0 flex-1 border-b-0 pb-px">
                    <button
                        type="button"
                        aria-pressed={activeTab === 'settings'}
                        onClick={() => { setActiveTab('settings'); setActiveMaster(null); }}
                        className={`tab ${activeTab === 'settings' ? 'tab-active' : ''}`}
                    >
                        Setting
                    </button>
                    <button
                        type="button"
                        aria-pressed={activeTab === 'academic-year'}
                        onClick={() => { setActiveTab('academic-year'); setActiveMaster(null); }}
                        className={`tab ${activeTab === 'academic-year' ? 'tab-active' : ''}`}
                    >
                        Academic Year
                    </button>
                    <button
                        type="button"
                        aria-pressed={activeTab === 'export-data'}
                        onClick={() => { setActiveTab('export-data'); setActiveMaster(null); }}
                        className={`tab ${activeTab === 'export-data' ? 'tab-active' : ''}`}
                    >
                        Export Data From Old Academic Year
                    </button>
                </div>
            </div>

            {/* Main Content Area */}
            <div className="card card-body">

                {/* Masters Tab */}
                {activeTab === 'masters' && !activeMaster && (
                    <EmptyState
                        title="Masters Configuration"
                        description="Select a master from the dropdown to configure."
                    />
                )}

                {activeTab === 'masters' && activeMaster === 'Week-off Policy' && (
                    <WeekoffPolicy branches={branches} />
                )}

                {activeTab === 'masters' && activeMaster === 'Holiday Policy' && (
                    <HolidayPolicy branches={branches} />
                )}

                {activeTab === 'masters' && activeMaster === 'Departments' && (
                    <EmptyState
                        title="Departments"
                        description="Department management coming soon."
                    />
                )}

                {activeTab === 'masters' && activeMaster === 'Designations' && (
                    <EmptyState
                        title="Designations"
                        description="Designation management coming soon."
                    />
                )}

                {/* Other Tabs */}
                {activeTab === 'settings' && (
                    <EmptyState
                        title="System Settings"
                        description="General system configuration options will appear here."
                    />
                )}
                {activeTab === 'academic-year' && (
                    <EmptyState
                        title="Academic Year Settings"
                        description="Manage academic years here."
                    />
                )}
                {activeTab === 'export-data' && (
                    <EmptyState
                        title="Export Data"
                        description="Export data from previous academic years."
                    />
                )}
            </div>
        </div>
    );
};

export default Configuration;
