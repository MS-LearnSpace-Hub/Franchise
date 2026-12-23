import React, { useState, useEffect } from 'react';
import { Calendar, Save, CheckCircle, AlertCircle } from 'lucide-react';
import api from '../api';
import { EmptyState, LoadingState, notify } from '../ui';

interface TestType {
    id: number;
    test_name: string;
    is_active: boolean;
}

interface MonthOption { 
    name: string;
    month: number;
    year: number;
    key: string;
}

interface ClassOption {
    id: number;
    class_name: string;
}

interface Branch {
    branch_code: string;
    branch_name: string;
}


const SetExamAttendance: React.FC = () => {
    // --- Context State ---
    const [academicYear, setAcademicYear] = useState(localStorage.getItem('academicYear') || '');
    // Removed userRole
    const [userBranch, setUserBranch] = useState('');

    // --- Selection State ---
    const [branches, setBranches] = useState<Branch[]>([]);
    const [selectedBranch, setSelectedBranch] = useState('');

    const [classes, setClasses] = useState<ClassOption[]>([]);
    const [selectedClass, setSelectedClass] = useState('');

    const [testTypes, setTestTypes] = useState<TestType[]>([]);
    const [selectedTestId, setSelectedTestId] = useState<number | null>(null);

    // --- Data Loading State ---
    const [loadingBranches, setLoadingBranches] = useState(false);
    const [loadingClasses, setLoadingClasses] = useState(false);
    const [loadingTests, setLoadingTests] = useState(false);

    // --- Mapping State ---
    const [availableMonths, setAvailableMonths] = useState<MonthOption[]>([]);
    const [selectedMonths, setSelectedMonths] = useState<Set<string>>(new Set());
    const [loadingMapping, setLoadingMapping] = useState(false);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null);

    // --- Init ---
    // --- Init ---
    useEffect(() => {
        const userStr = localStorage.getItem('user');
        if (userStr) {
            const user = JSON.parse(userStr);
            // Removed setUserRole
            setUserBranch(user.branch);

            fetchBranches().then((fetchedBranches) => {
                // Auto-select current branch from localStorage if available and valid
                const current = localStorage.getItem('currentBranch');

                if (current && current !== 'All' && current !== 'All Locations' && fetchedBranches) {
                    // Check if 'current' matches a branch_code OR branch_name
                    const matched = fetchedBranches.find((b: Branch) => b.branch_code === current || b.branch_name === current);
                    if (matched) {
                        setSelectedBranch(matched.branch_code);
                    } else if (fetchedBranches.length > 0) {
                        setSelectedBranch(fetchedBranches[0].branch_code);
                    }
                } else if (fetchedBranches && fetchedBranches.length > 0) {
                    setSelectedBranch(fetchedBranches[0].branch_code);
                }
            });
        }
    }, []);

    useEffect(() => {
        // Generate months for 2 full calendar years (Start & End year of academic year)
        // e.g. 2025-2026 => Jan 2025 to Dec 2026
        if (academicYear) {
            const [startYearStr, endYearStr] = academicYear.split('-');
            const startYear = parseInt(startYearStr);
            const endYear = parseInt(endYearStr);

            if (!isNaN(startYear) && !isNaN(endYear)) {
                const m: MonthOption[] = [];
                const monthNames = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

                // Full Start Year (2025)
                for (let i = 1; i <= 12; i++) {
                    m.push({ name: monthNames[i], month: i, year: startYear, key: `${i}-${startYear}` });
                }

                // Full End Year (2026)
                for (let i = 1; i <= 12; i++) {
                    m.push({ name: monthNames[i], month: i, year: endYear, key: `${i}-${endYear}` });
                }
                setAvailableMonths(m);
            }
        }
    }, [academicYear]);

    useEffect(() => {
        if (selectedBranch) {
            fetchClasses();
            // Clear class and test selection when branch changes
            setSelectedClass('');
            setTestTypes([]);
            setSelectedTestId(null);
        } else {
            setClasses([]);
            setTestTypes([]);
            setSelectedClass('');
        }
    }, [selectedBranch, academicYear]);

    useEffect(() => {
        if (selectedBranch && selectedClass) {
            fetchTestsForClass();
            setSelectedTestId(null);
        } else {
            setTestTypes([]);
            setSelectedTestId(null);
        }
    }, [selectedBranch, selectedClass, academicYear]);

    useEffect(() => {
        if (selectedTestId && selectedBranch && selectedClass) {
            fetchMapping();
        } else {
            setSelectedMonths(new Set());
        }
    }, [selectedTestId, selectedBranch, selectedClass]);

    // --- Actions ---
    const fetchBranches = async () => {
        setLoadingBranches(true);
        try {
            const res = await api.get('/branches');
            const b = res.data.branches || [];
            setBranches(b);
            return b;
        } catch (error) {
            console.error("Failed to fetch branches", error);
            return [];
        } finally {
            setLoadingBranches(false);
        }
    };

    const fetchClasses = async () => {
        setLoadingClasses(true);
        try {
            const res = await api.get('/classes', { params: { branch: selectedBranch } });
            setClasses(res.data.classes || []);
        } catch (error) {
            console.error("Failed to fetch classes", error);
        } finally {
            setLoadingClasses(false);
        }
    };

    const fetchTestsForClass = async () => {
        setLoadingTests(true);
        try {
            // Use the specific endpoint that checks ClassTest assignments
            const res = await api.get('/class-tests/list', {
                params: {
                    academic_year: academicYear,
                    branch: selectedBranch,
                    class_id: selectedClass
                }
            });
            // Result is list of { test_id, test_name, ... }
            // Ensure unique tests if multiple entries (though unique constraint should prevent it)
            const uniqueTests = Array.from(new Map(res.data.map((item: any) => [item.test_id, item])).values());

            // Map to TestType interface
            const mappedTests: TestType[] = uniqueTests.map((t: any) => ({
                id: t.test_id, // ensure ID matches
                test_name: t.test_name,
                is_active: true // Assumed active if assigned
            }));

            setTestTypes(mappedTests);
        } catch (error) {
            console.error("Failed to fetch class tests", error);
            setTestTypes([]);
        } finally {
            setLoadingTests(false);
        }
    };

    const fetchMapping = async () => {
        if (!selectedTestId || !selectedBranch || !selectedClass) return;

        setLoadingMapping(true);
        setMessage(null);
        try {
            const res = await api.get('/test-attendance', {
                params: {
                    test_id: selectedTestId,
                    academic_year: academicYear,
                    branch: selectedBranch,
                    class_id: selectedClass // This is class ID
                }
            });
            const loaded = new Set<string>();
            res.data.forEach((m: any) => {
                loaded.add(`${m.month}-${m.year}`);
            });
            setSelectedMonths(loaded);
        } catch (error) {
            console.error("Failed to fetch mapping", error);
            setMessage({ type: 'error', text: "Failed to load existing attendance settings." });
        } finally {
            setLoadingMapping(false);
        }
    };

    const handleSave = async () => {
        if (!selectedTestId || !selectedBranch || !selectedClass) return;

        setSaving(true);
        setMessage(null);

        try {
            const monthsPayload = Array.from(selectedMonths).map(key => {
                const [month, year] = key.split('-').map(Number);
                return { month, year };
            });

            await api.post('/test-attendance', {
                test_id: selectedTestId,
                academic_year: academicYear,
                branch: selectedBranch,
                class_id: selectedClass,
                months: monthsPayload
            });

            setMessage({ type: 'success', text: "Attendance settings saved successfully!" });
        } catch (error: any) {
            console.error("Save error", error);
            setMessage({ type: 'error', text: error.response?.data?.error || "Failed to save settings." });
        } finally {
            setSaving(false);
        }
    };

    const toggleMonth = (key: string) => {
        const newSet = new Set(selectedMonths);

        if (newSet.has(key)) {
            newSet.delete(key);
        } else {
            if (newSet.size >= 12) {
                notify("You cannot select more than 12 months.", "warning");
                return;
            }
            newSet.add(key);
        }
        setSelectedMonths(newSet);
    };

    const toggleAll = () => {
        // "Select All" logic with 12 months limit is tricky. 
        // For now, let's just make it "Deselect All" if not empty
        if (selectedMonths.size > 0) {
            setSelectedMonths(new Set());
        } else {
            setMessage({ type: 'error', text: 'Please manually select the months (Max 12).' });
        }
    };

    const renderYearSection = (year: number) => {
        const yearMonths = availableMonths.filter(m => m.year === year);
        if (yearMonths.length === 0) return null;

        return (
            <div key={year}>
                <h4 className="eyebrow mb-2 border-b border-neutral-200 pb-1.5">{year}</h4>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
                    {yearMonths.map(m => (
                        <label
                            key={m.key}
                            className={`
                                flex min-h-[2.75rem] min-w-0 cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 transition-colors
                                ${selectedMonths.has(m.key)
                                    ? 'border-primary-300 bg-primary-50 ring-1 ring-primary-200'
                                    : 'border-neutral-200 hover:bg-neutral-50'}
                            `}
                        >
                            <input
                                type="checkbox"
                                checked={selectedMonths.has(m.key)}
                                onChange={() => toggleMonth(m.key)}
                                className="h-5 w-5 shrink-0 accent-primary-600"
                            />
                            <span className="min-w-0 truncate text-sm font-medium text-neutral-800">{m.name}</span>
                        </label>
                    ))}
                </div>
            </div>
        );
    };

    return (
        <div className="space-y-4">
            <div className="page-header">
                <div className="flex min-w-0 items-center gap-3">
                    <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700 sm:flex" aria-hidden="true">
                        <Calendar size={20} />
                    </span>
                    <div className="min-w-0">
                        <h2 className="page-title">Set Exam Attendance</h2>
                        <p className="page-subtitle">Choose the months counted towards attendance for a class and exam.</p>
                    </div>
                </div>
            </div>

            {/* Config Area */}
            <div className="card card-body space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {/* Academic Year */}
                    <div>
                        <span className="label">Academic Year</span>
                        <div className="flex h-10 items-center rounded-md border border-neutral-200 bg-neutral-100 px-3 text-sm font-medium text-neutral-700">
                            {academicYear}
                        </div>
                    </div>

                    {/* Branch Selector */}
                    <div>
                        <label htmlFor="sea-branch" className="label">Branch</label>
                        <select
                            id="sea-branch"
                            value={selectedBranch}
                            disabled={true}
                            onChange={(e) => {
                                setSelectedBranch(e.target.value);
                                setSelectedClass(''); // Reset class on branch change
                            }}
                            className="select"
                        >
                            <option value="">-- Select Branch --</option>
                            {branches.map(b => (
                                <option key={b.branch_code} value={b.branch_code}>{b.branch_name}</option>
                            ))}
                        </select>
                    </div>

                    {/* Class Selector */}
                    <div>
                        <label htmlFor="sea-class" className="label">Class</label>
                        <select
                            id="sea-class"
                            value={selectedClass}
                            onChange={(e) => setSelectedClass(e.target.value)}
                            className="select"
                            disabled={!selectedBranch || loadingClasses}
                        >
                            <option value="">-- Select Class --</option>
                            {classes.map(c => (
                                <option key={c.id} value={c.id}>{c.class_name}</option>
                            ))}
                        </select>
                    </div>

                    {/* Test Selector */}
                    <div>
                        <label htmlFor="sea-exam" className="label">Select Exam</label>
                        <select
                            id="sea-exam"
                            value={selectedTestId || ''}
                            onChange={(e) => setSelectedTestId(Number(e.target.value) || null)}
                            className="select"
                            disabled={loadingTests}
                        >
                            <option value="">-- Select Exam --</option>
                            {testTypes.map(t => (
                                <option key={t.id} value={t.id}>{t.test_name}</option>
                            ))}
                        </select>
                    </div>
                </div>

                {/* Info Box */}
                <div className="alert alert-info">
                    <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <p className="min-w-0">
                        Select the months that should be considered for attendance calculation for this specific <strong>Class & Exam</strong>.
                        <br />
                        Allowed range: <strong>Jan 2025 - Dec 2026</strong>. Max selection: <strong>12 months</strong>.
                    </p>
                </div>

                {/* Months Selection */}
                {selectedTestId && selectedBranch && selectedClass && (
                    <div className="animate-fade-in space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="section-title">Attendance Months ({selectedMonths.size}/12)</h3>
                            <button
                                onClick={toggleAll}
                                className="btn btn-danger-outline btn-sm"
                            >
                                Clear Selection
                            </button>
                        </div>

                        {loadingMapping ? (
                            <LoadingState label="Loading settings..." />
                        ) : (
                            <div className="space-y-5">
                                {academicYear.split('-').map(yearStr => {
                                    const year = parseInt(yearStr);
                                    return !isNaN(year) ? renderYearSection(year) : null;
                                })}
                            </div>
                        )}

                        {/* Save Button */}
                        <div className="flex flex-col gap-3 border-t border-neutral-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                                {message && (
                                    <span
                                        role={message.type === 'error' ? 'alert' : 'status'}
                                        className={`flex items-start gap-1.5 text-sm ${message.type === 'error' ? 'text-danger-600' : 'text-accent-700'}`}
                                    >
                                        {message.type === 'success' ? <CheckCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> : <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />}
                                        {message.text}
                                    </span>
                                )}
                            </div>
                            <button
                                onClick={handleSave}
                                disabled={saving || loadingMapping || selectedMonths.size === 0}
                                className="btn btn-primary w-full sm:w-auto"
                            >
                                {saving ? 'Saving...' : <><Save size={18} aria-hidden="true" /> Save Settings</>}
                            </button>
                        </div>
                    </div>
                )}

                {(!selectedTestId || !selectedBranch || !selectedClass) && (
                    <EmptyState
                        title="Nothing selected yet"
                        description="Please select Branch, Class, and Exam to configure attendance."
                        icon={<Calendar className="h-6 w-6" />}
                    />
                )}
            </div>
        </div>
    );
};

export default SetExamAttendance;
