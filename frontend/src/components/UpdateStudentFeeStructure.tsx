import React, { useState, useEffect } from 'react';
import api from '../api';
import { PencilIcon, TrashIcon, RefreshIcon } from './icons';
import { ClipboardList } from 'lucide-react';
import { EmptyState, Modal, PageHeader, confirmDialog, notify } from '../ui';
import { getApiErrorCode, getApiErrorMessage } from '../utils/feeCalculations';

interface FeeInstallment {
    sr: number;
    student_fee_id: number;
    title: string;
    payable: number;
    paid: boolean;
    paidAmount: number;
    dueAmount: number;
    concession: number;
    month: string;
    status: string;
    fee_type_id: number;
}

interface Student {
    student_id: number;
    name: string;
    admNo: string;
    enrollment_no: string;
    class: string;
    section: string;
    branch: string;
}

interface FeeType {
    id: number;
    fee_type: string;
    type: string;
    fee_type_group?: string;
}

const UpdateStudentFeeStructure: React.FC = () => {
    // State
    // State
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedClass, setSelectedClass] = useState('');

    // const [selectedBranch, setSelectedBranch] = useState('All'); // Removed
    const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);

    // Data
    const [students, setStudents] = useState<Student[]>([]);
    const [installments, setInstallments] = useState<FeeInstallment[]>([]);
    const [classes, setClasses] = useState<string[]>([]);
    const [feeTypes, setFeeTypes] = useState<FeeType[]>([]);

    // UI State
    const [showAddModal, setShowAddModal] = useState(false);
    const [editingFee, setEditingFee] = useState<FeeInstallment | null>(null);


    const [showAssignStandardModal, setShowAssignStandardModal] = useState(false);

    // No need to set branch state, we read from localStorage

    useEffect(() => {
        fetchClasses();
        fetchFeeTypes();
    }, []);

    const computeGlobalBranch = (): string => {
        const storedBranch = localStorage.getItem('currentBranch') || 'All';
        return storedBranch;
    };

    // Fetch Students on filter change
    useEffect(() => {
        if (selectedClass || searchTerm) {
            fetchStudents();
        }
    }, [selectedClass, searchTerm]); // Removed selectedBranch dependency

    // Fetch Installments when student selected
    useEffect(() => {
        if (selectedStudentId) {
            fetchInstallments();
        } else {
            setInstallments([]);
        }
    }, [selectedStudentId]);

    const fetchClasses = async () => {
        try {
            const response = await api.get('/classes');
            const classNames = response.data.classes.map((c: any) => c.class_name);
            setClasses(classNames);
        } catch (error) {
            console.error('Error fetching classes:', error);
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

    const fetchStudents = async () => {
        try {
            const params = new URLSearchParams();
            if (selectedClass) params.append('class', selectedClass);
            if (searchTerm) params.append('search', searchTerm);

            const globalBranch = computeGlobalBranch();
            const branchParam = globalBranch === "All Branches" || globalBranch === "All" ? "All" : globalBranch;
            params.append('branch', branchParam);

            const response = await api.get(`/fees/students?${params.toString()}`);
            setStudents(Array.isArray(response.data) ? response.data : response.data.students || []);
        } catch (error) {
            console.error('Error fetching students:', error);
        }
    };

    const fetchInstallments = async () => {
        if (!selectedStudentId) return;
        try {
            const response = await api.get(`/fees/student-details/${selectedStudentId}`);
            setInstallments(response.data.installments || []);
        } catch (error) {
            console.error('Error fetching installments:', error);
        }
    };

    // The fee service answers with { error, error_code }. Show its message as sent, and reload
    // the installments when the code says the rows on screen are out of date.
    const notifyFeeError = (error: any, fallback: string) => {
        notify(getApiErrorMessage(error, fallback), 'error', { duration: 0 });
        const errorCode = getApiErrorCode(error);
        if (errorCode === 'STUDENT_FEE_NOT_FOUND' || errorCode === 'CANNOT_REDUCE_BELOW_COLLECTED' || errorCode === 'CANNOT_DELETE_PAID_FEE') {
            fetchInstallments();
        }
    };

    const handleUpdateFee = async (id: number, totalFee: number, concession: number) => {
        try {
            await api.put(`/fees/student-fee/${id}`, {
                total_fee: totalFee,
                concession: concession
            });
            fetchInstallments();
            setEditingFee(null);
            notify('Fee updated successfully', 'success');
        } catch (error: any) {
            notifyFeeError(error, 'Failed to update fee');
        }
    };

    const handleDeleteFee = async (id: number) => {
        if (!(await confirmDialog('Are you sure you want to delete this fee?'))) return;
        try {
            await api.delete(`/fees/student-fee/${id}`);
            fetchInstallments();
            notify('Fee deleted successfully', 'success');
        } catch (error: any) {
            notifyFeeError(error, 'Failed to delete fee');
        }
    };

    const handleAddFee = async (feeTypeId: number, amount: number, month: string) => {
        if (!selectedStudentId) return;
        try {
            await api.post('/fees/student-fee/add', {
                student_id: selectedStudentId,
                fee_type_id: feeTypeId,
                amount: amount,
                month: month
            });
            fetchInstallments();
            setShowAddModal(false);
            notify('Fee added successfully', 'success');
        } catch (error: any) {
            notifyFeeError(error, 'Failed to add fee');
        }
    };

    const handleAssignStandardFee = async (feeTypeIds: number[]) => {
        if (!selectedStudentId || feeTypeIds.length === 0) return;
        try {
            await Promise.all(feeTypeIds.map(feeTypeId =>
                api.post('/fees/assign-fee-type', {
                    student_id: selectedStudentId,
                    fee_type_id: feeTypeId
                })
            ));
            fetchInstallments();
            setShowAssignStandardModal(false);
            notify('Standard fees assigned successfully', 'success');
        } catch (error: any) {
            notifyFeeError(error, 'Failed to assign standard fees');
        }
    };

    const selectedStudent = students.find(s => s.student_id === selectedStudentId);

    return (
        <div className="space-y-4">
            {/* Header */}
            <PageHeader
                title="Update student fee structure"
                subtitle="Adjust, remove or assign fee installments for an individual student"
                icon={<ClipboardList className="h-5 w-5" />}
            />

            {/* Filters */}
            <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
                {(() => {
                    const displayBranch = computeGlobalBranch();

                    return (
                        <div>
                            <label htmlFor="usf-branch" className="label">Branch</label>
                            <input
                                id="usf-branch"
                                type="text"
                                value={displayBranch}
                                readOnly
                                className="input cursor-not-allowed bg-neutral-100"
                                title="Current Branch"
                            />
                        </div>
                    );
                })()}
                <div>
                    <label htmlFor="usf-search" className="label">Search</label>
                    <input
                        id="usf-search"
                        type="text"
                        placeholder="Search Name/AdmNo/EnrollmentNo"
                        value={searchTerm}
                        onChange={e => setSearchTerm(e.target.value)}
                        className="input"
                    />
                </div>
                <div>
                    <label htmlFor="usf-class" className="label">Class</label>
                    <select
                        id="usf-class"
                        value={selectedClass}
                        onChange={e => setSelectedClass(e.target.value)}
                        className="select"
                    >
                        <option value="">Class</option>
                        {classes.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                </div>
                <div>
                    <label htmlFor="usf-student" className="label">Student</label>
                    <select
                        id="usf-student"
                        value={selectedStudentId || ''}
                        onChange={e => setSelectedStudentId(Number(e.target.value) || null)}
                        className="select"
                    >
                        <option value="">Select Student</option>
                        {students.map(s => (
                            <option key={s.student_id} value={s.student_id}>
                                {s.name} ({s.admNo})
                            </option>
                        ))}
                    </select>
                </div>
            </div>

            {/* Content */}
            {selectedStudentId ? (
                <div className="space-y-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <h2 className="section-title min-w-0">
                            Fee Installments for <span className="text-primary-700">{selectedStudent?.name}</span>
                        </h2>
                        <div className="flex gap-2">
                            <button
                                onClick={() => setShowAssignStandardModal(true)}
                                className="btn btn-primary w-full sm:w-auto"
                            >
                                <RefreshIcon className="w-4 h-4" />
                                Assign Standard Fee
                            </button>
                        </div>
                    </div>

                    {installments.length === 0 ? (
                        <div className="card"><EmptyState title="No installments found for this student." /></div>
                    ) : (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                            {installments.map((inst) => (
                                <InstallmentCard
                                    key={inst.sr}
                                    installment={inst}
                                    onEdit={() => setEditingFee(inst)}
                                    onDelete={() => handleDeleteFee(inst.student_fee_id)}
                                />
                            ))}
                        </div>
                    )}
                </div>
            ) : (
                <div className="card">
                    <EmptyState title="No student selected" description="Please select a student to view and update fee structure." />
                </div>
            )}

            {/* Edit Modal */}
            {editingFee && (
                <EditFeeModal
                    fee={editingFee}
                    onClose={() => setEditingFee(null)}
                    onSave={handleUpdateFee}
                />
            )}

            {/* Add Modal */}
            {showAddModal && (
                <AddFeeModal
                    feeTypes={feeTypes}
                    onClose={() => setShowAddModal(false)}
                    onSave={handleAddFee}
                />
            )}

            {/* Assign Standard Fee Modal */}
            {showAssignStandardModal && (
                <AssignStandardFeeModal
                    feeTypes={feeTypes}
                    onClose={() => setShowAssignStandardModal(false)}
                    onSave={handleAssignStandardFee}
                />
            )}
        </div>
    );
};

// Sub-components

const InstallmentCard: React.FC<{
    installment: FeeInstallment;
    onEdit: () => void;
    onDelete: () => void;
}> = ({ installment, onEdit, onDelete }) => {
    const isPaid = installment.status === 'Paid';

    return (
        <div className="card overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-neutral-200 px-4 py-2.5">
                <span className="min-w-0 truncate text-sm font-semibold text-neutral-900" title={installment.title}>{installment.title}</span>
                <span className={`badge badge-dot ${isPaid ? 'badge-success' : 'badge-warning'}`}>{installment.status}</span>
            </div>
            <div className="p-4">
                <div className="mb-1 flex items-center justify-between">
                    <span className="text-sm font-medium text-neutral-600">Tuition Fee</span>
                    <span className="text-sm font-semibold tabular-nums text-neutral-900">{installment.payable}</span>
                </div>

                {/* Calculation view matching screenshot: 3500 - 250 = 3250 */}
                <div className="mb-2 text-right text-xs tabular-nums text-neutral-500">
                    {installment.payable} - {installment.concession} = {installment.payable - installment.concession}
                </div>

                <div className="flex items-center justify-between border-t border-neutral-200 pt-2">
                    <span className="text-xs text-neutral-500">Total</span>
                    <span className="font-semibold tabular-nums text-neutral-900">
                        ₹ {installment.payable - installment.concession}
                    </span>
                </div>

                {/* Actions */}
                {!isPaid && (
                    <div className="mt-3 flex justify-end gap-1">
                        <button
                            onClick={onEdit}
                            className="btn-icon text-primary-700 hover:bg-primary-50 hover:text-primary-800"
                            title="Edit"
                            aria-label={`Edit ${installment.title}`}
                        >
                            <PencilIcon className="w-4 h-4" />
                        </button>
                        {installment.paidAmount === 0 && (
                            <button
                                onClick={onDelete}
                                className="btn-icon text-danger-600 hover:bg-danger-50 hover:text-danger-700"
                                title="Delete"
                                aria-label={`Delete ${installment.title}`}
                            >
                                <TrashIcon className="w-4 h-4" />
                            </button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

const EditFeeModal: React.FC<{
    fee: FeeInstallment;
    onClose: () => void;
    onSave: (id: number, total: number, concession: number) => void;
}> = ({ fee, onClose, onSave }) => {
    const [total, setTotal] = useState(fee.payable);
    const [concession, setConcession] = useState(fee.concession);

    return (
        <Modal
            open
            onClose={onClose}
            title={<>Edit Fee: {fee.title}</>}
            footer={
                <>
                    <button onClick={onClose} className="btn btn-secondary">Cancel</button>
                    <button
                        onClick={() => onSave(fee.student_fee_id, total, concession)}
                        className="btn btn-primary"
                    >
                        Save
                    </button>
                </>
            }
        >
            <div className="space-y-4">
                <div>
                    <label htmlFor="usf-edit-total" className="label">Total Amount</label>
                    <input
                        id="usf-edit-total"
                        type="number"
                        inputMode="decimal"
                        value={total}
                        onChange={e => setTotal(parseFloat(e.target.value) || 0)}
                        className="input disabled:cursor-not-allowed disabled:bg-neutral-100"
                        disabled={fee.paidAmount > 0} // Can't edit total if partially paid usually
                    />
                    {fee.paidAmount > 0 && <p className="field-error">Cannot change total amount for partially paid fees.</p>}
                </div>

                <div>
                    <label htmlFor="usf-edit-concession" className="label">Concession</label>
                    <input
                        id="usf-edit-concession"
                        type="number"
                        inputMode="decimal"
                        value={concession}
                        onChange={e => setConcession(parseFloat(e.target.value) || 0)}
                        className="input"
                    />
                </div>
            </div>
        </Modal>
    );
};


const AddFeeModal: React.FC<{
    feeTypes: FeeType[];
    onClose: () => void;
    onSave: (feeTypeId: number, amount: number, month: string) => void;
}> = ({ feeTypes, onClose, onSave }) => {
    const [feeTypeId, setFeeTypeId] = useState<number | ''>('');
    const [amount, setAmount] = useState<number | ''>('');
    const [month, setMonth] = useState('One-Time');

    const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December", "One-Time"];

    return (
        <Modal
            open
            onClose={onClose}
            title="Add Student Fee"
            footer={
                <>
                    <button onClick={onClose} className="btn btn-secondary">Cancel</button>
                    <button
                        onClick={() => feeTypeId && amount && onSave(feeTypeId as number, amount as number, month)}
                        className="btn btn-primary"
                        disabled={!feeTypeId || !amount}
                    >
                        Add
                    </button>
                </>
            }
        >
            <div className="space-y-4">
                <div>
                    <label htmlFor="usf-add-fee-type" className="label">Fee Type</label>
                    <select
                        id="usf-add-fee-type"
                        value={feeTypeId}
                        onChange={e => setFeeTypeId(Number(e.target.value))}
                        className="select"
                    >
                        <option value="">Select Fee Type</option>
                        {feeTypes.map(ft => <option key={ft.id} value={ft.id}>{ft.fee_type}</option>)}
                    </select>
                </div>

                <div>
                    <label htmlFor="usf-add-month" className="label">Month / Label</label>
                    <select
                        id="usf-add-month"
                        value={month}
                        onChange={e => setMonth(e.target.value)}
                        className="select"
                    >
                        {months.map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                </div>

                <div>
                    <label htmlFor="usf-add-amount" className="label">Amount</label>
                    <input
                        id="usf-add-amount"
                        type="number"
                        inputMode="decimal"
                        value={amount}
                        onChange={e => setAmount(parseFloat(e.target.value))}
                        className="input"
                    />
                </div>
            </div>
        </Modal>
    );
};

const AssignStandardFeeModal: React.FC<{
    feeTypes: FeeType[];
    onClose: () => void;
    onSave: (feeTypeIds: number[]) => void;
}> = ({ feeTypes, onClose, onSave }) => {
    const [selectedFeeTypeIds, setSelectedFeeTypeIds] = useState<number[]>([]);
    const standardFeeTypes = feeTypes.filter(ft => ft.fee_type_group === 'Standard');

    const handleCheckboxChange = (id: number, isChecked: boolean) => {
        if (isChecked) {
            setSelectedFeeTypeIds(prev => [...prev, id]);
        } else {
            setSelectedFeeTypeIds(prev => prev.filter(fId => fId !== id));
        }
    };

    return (
        <Modal
            open
            onClose={onClose}
            title="Assign Standard Fees"
            description="Select standard fees to assign. The amounts will be automatically determined from the class fee structure."
            footer={
                <>
                    <button onClick={onClose} className="btn btn-secondary">Cancel</button>
                    <button
                        onClick={() => selectedFeeTypeIds.length > 0 && onSave(selectedFeeTypeIds)}
                        className="btn btn-primary"
                        disabled={selectedFeeTypeIds.length === 0}
                    >
                        Assign
                    </button>
                </>
            }
        >
                <div role="group" aria-labelledby="usf-standard-types-label">
                    <span id="usf-standard-types-label" className="label">Standard Fee Types</span>
                    {standardFeeTypes.length === 0 ? (
                        <p className="text-sm italic text-neutral-500">No standard fee types available.</p>
                    ) : (
                        <div className="space-y-1">
                            {standardFeeTypes.map(ft => (
                                <label key={ft.id} className="flex min-h-[2.25rem] cursor-pointer items-center gap-2 rounded px-1 hover:bg-neutral-50">
                                    <input
                                        type="checkbox"
                                        checked={selectedFeeTypeIds.includes(ft.id)}
                                        onChange={e => handleCheckboxChange(ft.id, e.target.checked)}
                                        className="h-4 w-4 rounded border-neutral-300 accent-primary-600"
                                    />
                                    <span className="text-sm text-neutral-700">{ft.fee_type}</span>
                                </label>
                            ))}
                        </div>
                    )}
                </div>
        </Modal>
    );
};

export default UpdateStudentFeeStructure;
