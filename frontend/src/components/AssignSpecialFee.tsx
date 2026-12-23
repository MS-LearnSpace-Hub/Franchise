import React, { useState, useEffect } from 'react';
import api from '../api';
import { Page } from '../App';
import { AlertCircle } from 'lucide-react';
import { EmptyState, LoadingState, notify, confirmDialog } from '../ui';

interface Student {
    student_id: number;
    admission_no: string;
    enrollment_no: string;
    name: string;
    class: string;
    section: string;
    fatherMobile: string;
}

interface FeeType {
    id: number;
    fee_type: string;
    category: string;
    fee_type_group: string;
    type: string;
    display_name: string;
}

interface SelectedFee {
    fee_type_id: number;
    amount: number;
}

interface AssignSpecialFeeProps {
    navigateTo?: (page: Page) => void;
}

const AssignSpecialFee: React.FC<AssignSpecialFeeProps> = ({ navigateTo }) => {
    const [classes, setClasses] = useState<string[]>([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [sections, setSections] = useState<string[]>([]);
    const [feeTypes, setFeeTypes] = useState<FeeType[]>([]);

    const [selectedClass, setSelectedClass] = useState('');
    const [selectedSection, setSelectedSection] = useState('');
    const [selectedBranch, setSelectedBranch] = useState('All');
    const [academicYear, setAcademicYear] = useState(localStorage.getItem('academicYear') || '');
    const [isBranchLocked, setIsBranchLocked] = useState(false);

    const [students, setStudents] = useState<Student[]>([]);
    const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);
    const [selectedFees, setSelectedFees] = useState<SelectedFee[]>([]);

    const [loading, setLoading] = useState(false);
    const [assigning, setAssigning] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [restrictedFeeTypeIds, setRestrictedFeeTypeIds] = useState<Set<number>>(new Set());

    useEffect(() => {
        const user = JSON.parse(localStorage.getItem('user') || '{}');
        const globalBranch = localStorage.getItem('currentBranch');

        if (globalBranch && globalBranch !== 'All Locations') {
            setSelectedBranch(globalBranch);
        }

        fetchClasses();
    }, []);

    useEffect(() => {
        fetchFeeTypes();
    }, [selectedClass]);

    useEffect(() => {
        if (selectedClass) {
            fetchSections(selectedClass);
        } else {
            setSections([]);
        }
    }, [selectedClass]);

    useEffect(() => {
        if (selectedClass && selectedSection) {
            fetchStudents();
        } else {
            setStudents([]);
        }
    }, [selectedClass, selectedSection, selectedBranch]); // Re-fetch when branch changes

    const fetchClasses = async () => {
        try {
            const response = await api.get('/classes');
            if (response.data && Array.isArray(response.data.classes)) {
                const classNames: string[] = response.data.classes.map((c: any) => String(c.class_name));
                setClasses([...new Set(classNames)]);
            } else {
                setClasses([]);
            }
        } catch (error) {
            console.error('Error fetching classes:', error);
            setError('Failed to load classes.');
        }
    };

    const fetchSections = async (className: string) => {
        try {
            const response = await api.get('/sections', {
                params: {
                    class: className,
                    branch: selectedBranch,
                    academic_year: academicYear,
                }
            });
            if (response.data && Array.isArray(response.data.sections)) {
                setSections(response.data.sections);
            } else {
                setSections([]);
            }
        } catch (error) {
            console.error('Error fetching sections:', error);
            setSections([]);
        }
    };

    const fetchFeeTypes = async () => {
        try {
            const feeTypesResponse = await api.get('/fee-types');
            let availableFeeTypes = feeTypesResponse.data.fee_types || [];

            if (selectedClass) {
                try {
                    const structureResponse = await api.get('/class-fee-structure', {
                        params: { class: selectedClass, academic_year: academicYear }
                    });

                    const existingStructures = structureResponse.data.fee_structures || [];
                    const assignedIds = new Set<number>();

                    existingStructures.forEach((s: any) => {
                        assignedIds.add(s.fee_type_id);
                    });

                    setRestrictedFeeTypeIds(assignedIds);
                } catch (err) {
                    console.error('Error fetching class fee structure for filtering:', err);
                    setRestrictedFeeTypeIds(new Set());
                }
            } else {
                setRestrictedFeeTypeIds(new Set());
            }

            setFeeTypes(availableFeeTypes.filter((ft: FeeType) => ft.fee_type_group?.toLowerCase() === 'special'));

        } catch (error) {
            console.error('Error fetching fee types:', error);
            setError('Failed to load fee types.');
        }
    };

    const fetchStudents = async () => {
        if (!selectedClass || !selectedSection) return;

        setLoading(true);
        setError(null);
        try {
            const response = await api.get('/students', {
                params: {
                    class: selectedClass,
                    section: selectedSection,
                    branch: selectedBranch // Pass selected branch
                }
            });
            if (response.data && Array.isArray(response.data.students)) {
                setStudents(response.data.students);
            } else {
                setStudents([]);
            }
            setSelectedStudentIds([]);
        } catch (error) {
            console.error('Error fetching students:', error);
            setError('Failed to load students.');
        } finally {
            setLoading(false);
        }
    };

    // ... (handlers remain same)
    const filteredStudents = students.filter(student =>
        student.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        student.admission_no.toLowerCase().includes(searchQuery.toLowerCase()) ||
        student.enrollment_no.toLowerCase().includes(searchQuery.toLowerCase())
    );

    const handleSelectAllStudents = (e: React.ChangeEvent<HTMLInputElement>) => {
        const filteredIds = filteredStudents.map(s => s.student_id);
        if (e.target.checked) {
            setSelectedStudentIds(prev => [...new Set([...prev, ...filteredIds])]);
        } else {
            setSelectedStudentIds(prev => prev.filter(id => !filteredIds.includes(id)));
        }
    };

    const handleSelectStudent = (id: number) => {
        if (selectedStudentIds.includes(id)) {
            setSelectedStudentIds(selectedStudentIds.filter(sid => sid !== id));
        } else {
            setSelectedStudentIds([...selectedStudentIds, id]);
        }
    };

    const handleFeeSelection = (feeTypeId: number, checked: boolean) => {
        if (checked) {
            setSelectedFees([...selectedFees, { fee_type_id: feeTypeId, amount: 0 }]);
        } else {
            setSelectedFees(selectedFees.filter(f => f.fee_type_id !== feeTypeId));
        }
    };

    const handleFeeAmountChange = (feeTypeId: number, amount: string) => {
        const newAmount = parseFloat(amount) || 0;
        setSelectedFees(selectedFees.map(f =>
            f.fee_type_id === feeTypeId ? { ...f, amount: newAmount } : f
        ));
    };

    const handleAssignFees = async () => {
        if (selectedStudentIds.length === 0) {
            notify('Please select at least one student', 'warning');
            return;
        }
        if (selectedFees.length === 0) {
            notify('Please select at least one fee type', 'warning');
            return;
        }

        const restrictedFees = selectedFees.filter(f => restrictedFeeTypeIds.has(f.fee_type_id));
        if (restrictedFees.length > 0) {
            const feeNames = restrictedFees.map(f => {
                const ft = feeTypes.find(t => t.id === f.fee_type_id);
                return ft ? ft.fee_type : 'Unknown Fee';
            }).join(', ');
            notify(`The following fees are already assigned in the Class Fee Structure and cannot be assigned again: ${feeNames}`, 'warning');
            return;
        }

        const invalidFees = selectedFees.filter(f => f.amount <= 0);
        if (invalidFees.length > 0) {
            notify('Please enter valid amounts for all selected fees', 'warning');
            return;
        }

        if (!(await confirmDialog(`Assign selected fees to ${selectedStudentIds.length} students?`))) {
            return;
        }

        setAssigning(true);
        try {
            const payload = {
                student_ids: selectedStudentIds,
                fee_assignments: selectedFees.map(f => ({
                    fee_type_id: f.fee_type_id,
                    amount: f.amount,
                    academic_year: academicYear
                }))
            };

            const response = await api.post('/fees/assign-special', payload);
            notify(`Success! ${response.data.assigned_count} fees assigned. ${response.data.skipped_count} skipped (duplicates).`, 'success');

            setSelectedFees([]);
            setSelectedStudentIds([]);

        } catch (error: any) {
            console.error('Error assigning fees:', error);
            notify(`Error: ${error.response?.data?.error || 'Failed to assign fees'}`, 'error');
        } finally {
            setAssigning(false);
        }
    };

    if (error) {
        return (
            <div role="alert" className="card empty-state">
                <span className="empty-state-icon bg-danger-50 text-danger-500" aria-hidden="true">
                    <AlertCircle className="h-6 w-6" />
                </span>
                <h2 className="empty-state-title">Error</h2>
                <p className="empty-state-text">{error}</p>
                <button type="button" onClick={() => window.location.reload()} className="btn btn-secondary btn-sm mt-2">
                    Retry
                </button>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="page-header">
                <div className="min-w-0">
                    <h1 className="page-title">Assign Special Fee Type</h1>
                    <p className="page-subtitle">Pick a class and section, choose special fees, then assign them to the selected students.</p>
                </div>
            </div>

            <div className="card card-body grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end sm:gap-4">
                <div className="sm:w-48">
                    <label htmlFor="asf-class" className="label">Class</label>
                    <select
                        id="asf-class"
                        className="select"
                        value={selectedClass}
                        onChange={(e) => setSelectedClass(e.target.value)}
                    >
                        <option value="">Select Class</option>
                        {classes.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                </div>
                <div className="sm:w-48">
                    <label htmlFor="asf-section" className="label">Section</label>
                    <select
                        id="asf-section"
                        className="select"
                        value={selectedSection}
                        onChange={(e) => setSelectedSection(e.target.value)}
                    >
                        <option value="">Select Section</option>
                        {sections.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                </div>
            </div>

            <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
                <div className="card w-full lg:w-1/3">
                    <div className="card-header">
                        <h2 className="section-title">Special Fee Type</h2>
                        <button
                            type="button"
                            onClick={() => navigateTo && navigateTo('fee-type')}
                            className="btn btn-secondary btn-sm"
                        >
                            + Add Special Fee Type
                        </button>
                    </div>

                    <div className="card-body">
                        <div className="space-y-3">
                            <div className="flex items-center justify-between border-b border-neutral-200 pb-2 text-xs font-semibold uppercase tracking-wide text-neutral-600">
                                <span>Fee Type</span>
                                <span>Amount</span>
                            </div>

                            {feeTypes.length === 0 ? (
                                <EmptyState title="No special fee types found." className="py-6" />
                            ) : (
                                feeTypes.map(ft => {
                                    const isSelected = selectedFees.some(f => f.fee_type_id === ft.id);
                                    const selectedFee = selectedFees.find(f => f.fee_type_id === ft.id);

                                    return (
                                        <div key={ft.id} className="flex min-h-[2.5rem] items-center justify-between gap-3">
                                            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm text-neutral-800">
                                                <input
                                                    type="checkbox"
                                                    checked={isSelected}
                                                    onChange={(e) => handleFeeSelection(ft.id, e.target.checked)}
                                                    className="h-4 w-4 shrink-0 accent-primary-600"
                                                />
                                                <span className="min-w-0 break-words">{ft.display_name || ft.fee_type}</span>
                                            </label>
                                            {isSelected && (
                                                <input
                                                    type="number"
                                                    inputMode="decimal"
                                                    aria-label={`Amount for ${ft.display_name || ft.fee_type}`}
                                                    className="input w-28 shrink-0 text-right"
                                                    placeholder="0"
                                                    value={selectedFee?.amount || ''}
                                                    onChange={(e) => handleFeeAmountChange(ft.id, e.target.value)}
                                                />
                                            )}
                                        </div>
                                    );
                                })
                            )}
                        </div>

                        <div className="mt-5 flex justify-end">
                            <button
                                type="button"
                                className="btn btn-primary w-full sm:w-auto"
                                onClick={handleAssignFees}
                                disabled={selectedStudentIds.length === 0 || selectedFees.length === 0 || assigning}
                            >
                                {assigning ? 'Assigning...' : 'Assign >'}
                            </button>
                        </div>
                    </div>
                </div>

                <div className="card w-full min-w-0 lg:w-2/3">
                    <div className="card-header">
                        <h2 className="section-title">Student List</h2>
                        <input
                            type="text"
                            placeholder="Search"
                            aria-label="Search students"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="input w-full sm:w-64"
                        />
                    </div>

                    <div className="overflow-x-auto">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th className="w-10">
                                        <input
                                            type="checkbox"
                                            aria-label="Select all students"
                                            className="h-4 w-4 accent-primary-600"
                                            onChange={handleSelectAllStudents}
                                            checked={filteredStudents.length > 0 && filteredStudents.every(s => selectedStudentIds.includes(s.student_id))}
                                        />
                                    </th>
                                    <th>Admission No.</th>
                                    <th>Name</th>
                                    <th>Class</th>
                                    <th>Father Mobile</th>
                                </tr>
                            </thead>
                            <tbody>
                                {loading ? (
                                    <tr>
                                        <td colSpan={5}>
                                            <LoadingState label="Loading students..." />
                                        </td>
                                    </tr>
                                ) : filteredStudents.length === 0 ? (
                                    <tr>
                                        <td colSpan={5}>
                                            <EmptyState title="No students match the search criteria." />
                                        </td>
                                    </tr>
                                ) : (
                                    filteredStudents.map(student => (
                                        <tr key={student.student_id}>
                                            <td>
                                                <input
                                                    type="checkbox"
                                                    aria-label={`Select ${student.name}`}
                                                    className="h-4 w-4 accent-primary-600"
                                                    checked={selectedStudentIds.includes(student.student_id)}
                                                    onChange={() => handleSelectStudent(student.student_id)}
                                                />
                                            </td>
                                            <td>{student.admission_no}</td>
                                            <td className="font-medium">{student.name}</td>
                                            <td className="whitespace-nowrap">{student.class} {student.section}</td>
                                            <td>{student.fatherMobile}</td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default AssignSpecialFee;
