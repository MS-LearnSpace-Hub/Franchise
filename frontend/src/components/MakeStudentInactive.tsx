import React, { useState, useEffect } from 'react';
import api from '../api';
import { EmptyState, LoadingState, confirmDialog } from '../ui';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────
interface ClassItem {
    id: number;
    class_name: string;
}

interface StudentOption {
    student_id: number;
    name: string;
    admNo: string;
    rollNo: string | number;
    class: string;
    section: string;
    father: string;
    fatherMobile: string;
    Motherfirstname?: string;
    SecondaryPhone?: string;
    status?: string;
}

interface FeeInstallment {
    id: number;
    title: string;
    totalFee: number;
    paidAmount: number;
    dueAmount: number;
    concession: number;
    status: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────
const MakeStudentInactive: React.FC = () => {
    // ── Search state ──────────────────────────────────────────────────────────
    const [admSearch, setAdmSearch] = useState('');
    const [nameSearch, setNameSearch] = useState('');
    const [classOptions, setClassOptions] = useState<ClassItem[]>([]);
    const [selectedClass, setSelectedClass] = useState('');
    const [studentOptions, setStudentOptions] = useState<StudentOption[]>([]);
    const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);

    // ── Loaded student data ────────────────────────────────────────────────────
    const [student, setStudent] = useState<StudentOption | null>(null);
    const [fees, setFees] = useState<FeeInstallment[]>([]);

    // ── Form ──────────────────────────────────────────────────────────────────
    const [inactivationDate, setInactivationDate] = useState('');
    const [reason, setReason] = useState('');

    // ── UI state ──────────────────────────────────────────────────────────────
    const [loadingFees, setLoadingFees] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [nullifying, setNullifying] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    // ── Load classes on mount ─────────────────────────────────────────────────
    useEffect(() => {
        api.get('/classes')
            .then(res => setClassOptions(res.data.classes || []))
            .catch(() => { });
    }, []);

    // ── When class changes, load students for that class ──────────────────────
    useEffect(() => {
        setStudentOptions([]);
        setSelectedStudentId(null);
        if (!selectedClass) return;

        const branch = localStorage.getItem('currentBranch') || 'All';
        api.get('/students', {
            params: { class: selectedClass, branch: branch === 'All Branches' ? 'All' : branch }
        })
            .then(res => setStudentOptions(res.data.students || []))
            .catch(() => setStudentOptions([]));
    }, [selectedClass]);

    // ── Go: load the selected student's details + fee structure ───────────────
    const handleGo = async () => {
        // Resolve student id – by admission number search or dropdown
        let targetId = selectedStudentId;

        if (!targetId && admSearch.trim()) {
            // Search by admission number
            try {
                const res = await api.get('/students', { params: { search: admSearch.trim() } });
                const found: StudentOption[] = res.data.students || [];
                const match = found.find(s => s.admNo?.toLowerCase() === admSearch.trim().toLowerCase());
                if (match) {
                    targetId = match.student_id;
                    setStudent(match);
                } else {
                    setMessage({ type: 'error', text: 'No student found with that admission number.' });
                    return;
                }
            } catch {
                setMessage({ type: 'error', text: 'Error searching student.' });
                return;
            }
        } else if (!targetId && nameSearch.trim()) {
            try {
                const res = await api.get('/students', { params: { search: nameSearch.trim() } });
                const found: StudentOption[] = res.data.students || [];
                if (found.length > 0) {
                    targetId = found[0].student_id;
                    setStudent(found[0]);
                } else {
                    setMessage({ type: 'error', text: 'No student found with that name.' });
                    return;
                }
            } catch {
                setMessage({ type: 'error', text: 'Error searching student.' });
                return;
            }
        } else if (targetId) {
            const s = studentOptions.find(s => s.student_id === targetId);
            if (s) setStudent(s);
        }

        if (!targetId) {
            setMessage({ type: 'error', text: 'Please select or search for a student first.' });
            return;
        }

        setMessage(null);
        setLoadingFees(true);
        try {
            const res = await api.get(`/fees/student-details/${targetId}`);
            const installments: FeeInstallment[] = (res.data.installments || []).map((i: any) => ({
                id: i.id,
                title: i.title,
                totalFee: parseFloat(i.totalFee ?? i.total_fee ?? 0),
                paidAmount: parseFloat(i.paidAmount ?? i.paid_amount ?? 0),
                dueAmount: parseFloat(i.dueAmount ?? i.due_amount ?? 0),
                concession: parseFloat(i.concession ?? 0),
                status: i.status ?? 'Pending',
            }));
            setFees(installments);
        } catch {
            setMessage({ type: 'error', text: 'Failed to load fee structure.' });
        } finally {
            setLoadingFees(false);
        }
    };

    // ── Make Inactive ──────────────────────────────────────────────────────────
    const handleMakeInactive = async () => {
        if (!student) return;

        const hasDueFees = fees.some(fee => fee.dueAmount > 0);
        if (hasDueFees) {
            setMessage({ type: 'error', text: 'student has fee to pay unable to deactivate' });
            return;
        }

        if (!inactivationDate) {
            setMessage({ type: 'error', text: 'Please enter an inactivation date.' });
            return;
        }
        if (!(await confirmDialog(`Are you sure you want to make ${student.name} inactive?`))) return;

        setSubmitting(true);
        setMessage(null);
        try {
            await api.put(`/students/${student.student_id}`, {
                status: 'Inactive',
                inactivation_date: inactivationDate,
                inactivation_reason: reason,
            });
            setMessage({ type: 'success', text: `${student.name} has been marked as Inactive successfully.` });
            // Reset
            setStudent(null);
            setFees([]);
            setSelectedClass('');
            setSelectedStudentId(null);
            setAdmSearch('');
            setNameSearch('');
            setInactivationDate('');
            setReason('');
        } catch (err: any) {
            const errMsg = err?.response?.data?.error || 'Failed to make student inactive.';
            setMessage({ type: 'error', text: errMsg });
        } finally {
            setSubmitting(false);
        }
    };

    // ── Nullify Fee Structure ──────────────────────────────────────────────────
    const handleNullify = async () => {
        if (!student) return;
        if (!(await confirmDialog('This will zero out all unpaid fee installments. Continue?'))) return;

        setNullifying(true);
        setMessage(null);
        try {
            const res = await api.post(`/fees/nullify/${student.student_id}`);
            setMessage({ type: 'success', text: res.data.message || 'Fee structure nullified.' });
            // Reload fees
            const feeRes = await api.get(`/fees/student-details/${student.student_id}`);
            const installments: FeeInstallment[] = (feeRes.data.installments || []).map((i: any) => ({
                id: i.id,
                title: i.title,
                totalFee: parseFloat(i.totalFee ?? i.total_fee ?? 0),
                paidAmount: parseFloat(i.paidAmount ?? i.paid_amount ?? 0),
                dueAmount: parseFloat(i.dueAmount ?? i.due_amount ?? 0),
                concession: parseFloat(i.concession ?? 0),
                status: i.status ?? 'Pending',
            }));
            setFees(installments);
        } catch (err: any) {
            setMessage({ type: 'error', text: err?.response?.data?.error || 'Failed to nullify fees.' });
        } finally {
            setNullifying(false);
        }
    };

    // ─────────────────────────────────────────────────────────────────────────
    // Render
    // ─────────────────────────────────────────────────────────────────────────
    return (
        <div>
            <div className="page-header">
                <div className="min-w-0">
                    <h2 className="text-lg font-semibold text-neutral-900">
                        Make Student Inactive
                        <span className="ml-2 text-xs font-normal text-primary-700">Get Help</span>
                    </h2>
                    <p className="page-subtitle">Find a student, review pending fees, then mark the student inactive.</p>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
                {/* ── SEARCH PANEL ────────────────────────────────────────── */}
                <div className="min-w-0 space-y-3 lg:col-start-1">
                    <div className="card card-body space-y-3">
                        <h3 className="section-title">Find student</h3>

                        {/* Row 1: adm search + name search */}
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                                <label htmlFor="inactive-adm-search" className="label">Admission number</label>
                                <input
                                    id="inactive-adm-search"
                                    type="text"
                                    placeholder="search adm. number"
                                    value={admSearch}
                                    onChange={e => setAdmSearch(e.target.value)}
                                    className="input"
                                />
                            </div>
                            <div>
                                <label htmlFor="inactive-name-search" className="label">Student name</label>
                                <input
                                    id="inactive-name-search"
                                    type="text"
                                    placeholder="search student name"
                                    value={nameSearch}
                                    onChange={e => setNameSearch(e.target.value)}
                                    className="input"
                                />
                            </div>
                        </div>

                        {/* Row 2: class dropdown + student dropdown + Go button */}
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
                            <div>
                                <label htmlFor="inactive-class" className="label">Class</label>
                                <select
                                    id="inactive-class"
                                    value={selectedClass}
                                    onChange={e => setSelectedClass(e.target.value)}
                                    className="select"
                                >
                                    <option value="">Select Class</option>
                                    {classOptions.map(c => (
                                        <option key={c.id} value={c.class_name}>{c.class_name}</option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label htmlFor="inactive-student" className="label">Student</label>
                                <select
                                    id="inactive-student"
                                    value={selectedStudentId ?? ''}
                                    onChange={e => setSelectedStudentId(Number(e.target.value) || null)}
                                    disabled={!selectedClass}
                                    className="select"
                                >
                                    <option value="">Select Student</option>
                                    {studentOptions.map(s => (
                                        <option key={s.student_id} value={s.student_id}>
                                            {s.rollNo ? `${s.rollNo} ${s.name}` : s.name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <button
                                type="button"
                                onClick={handleGo}
                                className="btn btn-primary w-full sm:w-auto"
                            >
                                Go ▶
                            </button>
                        </div>

                        {/* Row 3: date + reason + Make Inactive button */}
                        {student && (
                            <div className="grid grid-cols-1 gap-3 border-t border-neutral-200 pt-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-end">
                                <div>
                                    <label htmlFor="inactive-date" className="label label-required">Inactivation date</label>
                                    <input
                                        id="inactive-date"
                                        type="date"
                                        value={inactivationDate}
                                        onChange={e => setInactivationDate(e.target.value)}
                                        className="input"
                                        placeholder="date"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="inactive-reason" className="label">Reason</label>
                                    <input
                                        id="inactive-reason"
                                        type="text"
                                        placeholder="reason"
                                        value={reason}
                                        onChange={e => setReason(e.target.value)}
                                        className="input"
                                    />
                                </div>
                                <button
                                    type="button"
                                    onClick={handleMakeInactive}
                                    disabled={submitting}
                                    className="btn btn-danger w-full sm:w-auto"
                                >
                                    {submitting ? 'Saving...' : 'Make Inactive'}
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Message Banner */}
                    {message && (
                        <div
                            role={message.type === 'success' ? 'status' : 'alert'}
                            className={`alert font-medium ${message.type === 'success'
                                ? 'alert-success'
                                : 'alert-danger'
                                }`}>
                            {message.text}
                        </div>
                    )}
                </div>

                {/* ── STUDENT DETAIL ──────────────────────────────────────── */}
                <div className="min-w-0 lg:col-start-2 lg:row-span-2">
                    <div className="card card-body">
                        <h3 className="section-title mb-3">Student Detail</h3>

                        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                            <div className="min-w-0">
                                <dt className="text-xs font-medium text-neutral-500">Student Name:</dt>
                                <dd className="mt-0.5 min-h-[1.25rem] break-words font-medium text-neutral-900">{student?.name || ''}</dd>
                            </div>
                            <div className="min-w-0">
                                <dt className="text-xs font-medium text-neutral-500">Admission no.:</dt>
                                <dd className="mt-0.5 min-h-[1.25rem] break-words font-medium text-neutral-900">{student?.admNo || ''}</dd>
                            </div>
                            <div className="min-w-0">
                                <dt className="text-xs font-medium text-neutral-500">Roll No:</dt>
                                <dd className="mt-0.5 min-h-[1.25rem] break-words font-medium text-neutral-900">{student?.rollNo || ''}</dd>
                            </div>
                            <div className="min-w-0">
                                <dt className="text-xs font-medium text-neutral-500">Class:</dt>
                                <dd className="mt-0.5 min-h-[1.25rem] break-words font-medium text-neutral-900">
                                    {student ? `${student.class} ${student.section}` : ''}
                                </dd>
                            </div>
                            <div className="min-w-0">
                                <dt className="text-xs font-medium text-neutral-500">Father name:</dt>
                                <dd className="mt-0.5 min-h-[1.25rem] break-words font-medium text-neutral-900">{student?.father || ''}</dd>
                            </div>
                            <div className="min-w-0">
                                <dt className="text-xs font-medium text-neutral-500">Mother Name:</dt>
                                <dd className="mt-0.5 min-h-[1.25rem] break-words font-medium text-neutral-900">{student?.Motherfirstname || ''}</dd>
                            </div>
                            <div className="min-w-0">
                                <dt className="text-xs font-medium text-neutral-500">Father Mobile:</dt>
                                <dd className="mt-0.5 min-h-[1.25rem] break-words font-medium text-neutral-900">{student?.fatherMobile || ''}</dd>
                            </div>
                            <div className="min-w-0">
                                <dt className="text-xs font-medium text-neutral-500">Mother Mobile:</dt>
                                <dd className="mt-0.5 min-h-[1.25rem] break-words font-medium text-neutral-900">{student?.SecondaryPhone || ''}</dd>
                            </div>
                        </dl>
                    </div>
                </div>

                {/* ── FEE TABLE ───────────────────────────────────────────── */}
                {student && (
                    <div className="card min-w-0 overflow-hidden lg:col-start-1">
                        {/* Fee Header */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3">
                            <span className="section-title flex items-center gap-1">
                                <span className="text-accent-600" aria-hidden="true">₹</span> Fee
                            </span>
                            <button
                                type="button"
                                onClick={handleNullify}
                                disabled={nullifying}
                                className="btn btn-danger-outline btn-sm"
                            >
                                <span aria-hidden="true">⊘</span> {nullifying ? 'Nullifying...' : 'Nullify fee Structure'}
                            </button>
                        </div>

                        {loadingFees ? (
                            <LoadingState label="Loading fee structure..." className="py-8" />
                        ) : fees.length === 0 ? (
                            <EmptyState className="py-8" title="No fee records found." />
                        ) : (
                            <div className="table-wrap rounded-none border-0">
                                <table className="data-table">
                                    <thead>
                                        <tr>
                                            <th className="w-8">
                                                <input type="checkbox" aria-label="Select all installments" />
                                            </th>
                                            <th>Sr.</th>
                                            <th>Title</th>
                                            <th>Details</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {fees.map((fee, idx) => {
                                            const isPaid = fee.paidAmount > 0;
                                            const rowBg = isPaid ? 'bg-accent-50' : 'bg-white';
                                            return (
                                                <tr key={fee.id} className={rowBg}>
                                                    <td className="text-center">
                                                        {!isPaid && (
                                                            <input type="checkbox" aria-label={`Select ${fee.title}`} />
                                                        )}
                                                    </td>
                                                    <td className="text-neutral-500">{idx + 1}</td>
                                                    <td className="font-medium text-neutral-900">{fee.title}</td>
                                                    <td className="text-neutral-600">
                                                        {isPaid
                                                            ? `Payable = ${fee.totalFee.toFixed(0)}, Paid = ${fee.paidAmount.toFixed(0)}, Due = ${fee.dueAmount.toFixed(0)}`
                                                            : `Payable = ${fee.totalFee.toFixed(0)}`
                                                        }
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default MakeStudentInactive;
