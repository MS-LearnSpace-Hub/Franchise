import React, { useState, useEffect } from 'react';
import { Pencil, ArrowUp, ArrowDown, Plus, ToggleLeft, ToggleRight, Save } from 'lucide-react';
import { EmptyState, LoadingState, Modal, notify } from '../ui';
import api from '../api';

interface TestType {
    id: number;
    test_name: string;
    max_marks: number;
    display_order?: number;
    is_active: boolean; 
    academic_year: string;
}

const TestTypeManager: React.FC = () => {
    // --- State ---
    const [testTypes, setTestTypes] = useState<TestType[]>([]);
    const [loading, setLoading] = useState(false);

    // Context Filters
    const [academicYear, setAcademicYear] = useState(localStorage.getItem('academicYear') || '');
    const [branch, setBranch] = useState(localStorage.getItem('currentBranch') || 'All');
    const [location, setLocation] = useState(localStorage.getItem('currentLocation') || 'Hyderabad');

    // Modal
    const [showModal, setShowModal] = useState(false);
    const [editingId, setEditingId] = useState<number | null>(null);
    const [formData, setFormData] = useState<Partial<TestType>>({
        test_name: '',
        max_marks: 50,
        display_order: undefined
    });

    // --- Effects ---
    useEffect(() => {
        // Handle User Role / Context initialization similar to ClassFeeStructure if needed
        const user = JSON.parse(localStorage.getItem('user') || '{}');
        if (user.location) {
            setLocation(user.location);
        }
    }, []);

    // Initialize Academic Year
    useEffect(() => {
        const initializeAcademicYear = async () => {
            const storedYear = localStorage.getItem('academicYear');
            try {
                const resYears = await api.get("/org/academic-years");
                const yearsList = resYears.data.academic_years || [];

                if (storedYear) {
                    const foundYear = yearsList.find((y: any) => y.name === storedYear);
                    if (foundYear) {
                        setAcademicYear(foundYear.name);
                    } else if (yearsList.length > 0) {
                        setAcademicYear(yearsList[0].name);
                    }
                } else if (yearsList.length > 0) {
                    setAcademicYear(yearsList[0].name);
                }
            } catch (err) {
                console.error("Failed to fetch academic years", err);
                // Fallback: If no API, use stored or empty. 
                // We rely on backend validation or user to fix config.
            }
        };

        initializeAcademicYear();
    }, []);

    useEffect(() => {
        if (academicYear) {
            fetchTestTypes();
        }
    }, [academicYear]);

    // --- Actions ---
    const fetchTestTypes = async () => {
        setLoading(true);
        try {
            const res = await api.get('/test-types/', {
                params: {
                    academic_year: academicYear
                }
            });
            setTestTypes(res.data);
        } catch (error: any) {
            console.error("Failed to fetch test types", error);
            const msg = error.response?.data?.error || error.message || "Unknown error";
            const status = error.response?.status ? ` (${error.response.status})` : "";
            notify(`Failed to fetch test types${status}: ${msg}. Check console for details.`, "error");
        } finally {
            setLoading(false);
        }
    };

    const handleSave = async () => {
        try {
            const payload = {
                ...formData,
                academic_year: academicYear
            };

            if (editingId) {
                await api.put(`/test-types/${editingId}`, payload);
            } else {
                // If creating, display_order handled by backend if 0 or null? 
                // We initialized display_order to 0. 
                // Let's pass null if we want backend to decide, or let user edit.
                // If user didn't touch it, maybe send null?
                // The Modal will show suggested order.
                await api.post('/test-types/', payload);
            }
            setShowModal(false);
            fetchTestTypes();
        } catch (error: any) {
            console.error("Save error:", error);
            const msg = error.response?.data?.error || error.message || "Failed to save";
            notify(`Error: ${msg}`, "error");
        }
    };



    const toggleStatus = async (id: number) => {
        try {
            await api.patch(`/test-types/${id}/status`);
            fetchTestTypes();
        } catch (error) {
            console.error("Status update failed", error);
        }
    };

    const openAddModal = () => {
        setFormData({
            test_name: '',
            max_marks: 50,
            display_order: undefined
        });
        setEditingId(null);
        setShowModal(true);
    };

    const openEditModal = (t: TestType) => {
        setFormData({
            test_name: t.test_name,
            max_marks: t.max_marks,
            display_order: t.display_order
        });
        setEditingId(t.id);
        setShowModal(true);
    };

    return (
        <div className="space-y-4">
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="page-title">Create-TestType</h2>
                    <p className="page-subtitle">Test types shared by all branches for the academic year.</p>
                </div>
                <button
                    onClick={openAddModal}
                    disabled={!academicYear}
                    className="btn btn-primary w-full sm:w-auto"
                >
                    <Plus size={18} aria-hidden="true" /> Add Test Type
                </button>
            </div>

            {/* Filters */}
            <div className="card card-body">
                <div className="flex flex-wrap gap-4">
                    <div className="w-full sm:w-auto">
                        <span className="label">Academic Year</span>
                        <div className="flex h-10 min-w-[150px] items-center rounded-md border border-neutral-200 bg-neutral-100 px-3 text-sm font-medium text-neutral-700">
                            {academicYear}
                        </div>
                    </div>
                    {/* Branch and Location are no longer used for filtering tests */}
                </div>
            </div>

            {/* List */}
            <div className="table-wrap">
                <table className="data-table table-stack">
                    <thead>
                        <tr>
                            <th className="w-20 text-center">Order</th>
                            <th>Test Name</th>
                            <th className="num">Max Marks (Ref)</th>
                            <th className="text-center">Status</th>
                            <th className="actions">Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? (
                            <tr>
                                <td colSpan={5}><LoadingState label="Loading..." /></td>
                            </tr>
                        ) : testTypes.length === 0 ? (
                            <tr>
                                <td colSpan={5}>
                                    <EmptyState title="No test types found" description="No test types found. Add one to get started." />
                                </td>
                            </tr>
                        ) : (
                            testTypes.map((t, idx) => (
                                <tr key={t.id}>
                                    <td data-label="Order" className="sm:text-center">
                                        <span className="inline-block min-w-[2rem] rounded bg-neutral-100 px-2 py-0.5 text-center font-mono tabular-nums">
                                            {t.display_order ?? idx + 1}
                                        </span>
                                    </td>
                                    <td data-label="Test Name" data-primary className="font-medium">
                                        {t.test_name}
                                    </td>
                                    <td data-label="Max Marks (Ref)" className="num">
                                        {t.max_marks}
                                    </td>
                                    <td data-label="Status" className="sm:text-center">
                                        <button
                                            onClick={() => toggleStatus(t.id)}
                                            className={`badge min-h-[1.75rem] ${t.is_active ? 'badge-success' : 'badge-neutral'}`}
                                            title={t.is_active ? 'Click to deactivate' : 'Click to activate'}
                                        >
                                            {t.is_active ? <ToggleRight size={16} aria-hidden="true" /> : <ToggleLeft size={16} aria-hidden="true" />}
                                            {t.is_active ? 'Active' : 'Inactive'}
                                        </button>
                                    </td>
                                    <td className="actions">
                                        <button onClick={() => openEditModal(t)} className="btn-icon text-primary-600" title="Edit" aria-label={`Edit ${t.test_name}`}>
                                            <Pencil size={16} aria-hidden="true" />
                                        </button>
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {/* Modal */}
            <Modal
                open={showModal}
                onClose={() => setShowModal(false)}
                title={editingId ? 'Edit Test Type' : 'Add Test Type'}
                footer={
                    <>
                        <button
                            onClick={() => setShowModal(false)}
                            className="btn btn-secondary"
                        >
                            Cancel
                        </button>
                        <button
                            onClick={handleSave}
                            disabled={!formData.test_name}
                            className="btn btn-primary"
                        >
                            <Save size={16} aria-hidden="true" /> Save
                        </button>
                    </>
                }
            >
                <div className="space-y-4">
                    <div>
                        <label htmlFor="test-type-name" className="label label-required">Test Name</label>
                        <input
                            id="test-type-name"
                            type="text"
                            value={formData.test_name}
                            onChange={e => setFormData({ ...formData, test_name: e.target.value })}
                            className="input"
                            placeholder="e.g. Unit Test 1"
                            autoFocus
                        />
                    </div>

                    <div>
                        <label htmlFor="test-type-max-marks" className="label label-required">Max Marks (Ref)</label>
                        <input
                            id="test-type-max-marks"
                            type="number"
                            inputMode="numeric"
                            value={formData.max_marks}
                            onChange={e => setFormData({ ...formData, max_marks: parseInt(e.target.value) || 0 })}
                            className="input"
                        />
                    </div>

                    <div>
                        <label htmlFor="test-type-order" className="label">Display Order</label>
                        <input
                            id="test-type-order"
                            type="number"
                            inputMode="numeric"
                            value={formData.display_order ?? ''}
                            onChange={e => setFormData({ ...formData, display_order: e.target.value ? parseInt(e.target.value) : undefined })}
                            className="input"
                            placeholder="Auto"
                        />
                        <p className="field-hint">Leave empty for auto-increment</p>
                    </div>

                    <div className="rounded-md border border-neutral-200 bg-neutral-50 p-2 text-xs text-neutral-600">
                        <p><strong>Context:</strong> {academicYear} (Global)</p>
                    </div>
                </div>
            </Modal>
        </div>
    );
};

export default TestTypeManager;
