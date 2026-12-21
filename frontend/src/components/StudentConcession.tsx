import React, { useState, useEffect } from 'react';
import api from '../api';
import { BadgePercent } from 'lucide-react';
import { EmptyState, PageHeader, confirmDialog, notify } from '../ui';

interface FeeType {
    id: number;
    fee_type: string;
}

interface ConcessionItem {
    fee_type_id: number;
    fee_type_name: string;
    percentage: number;
}

interface Concession {
    title: string;
    description: string;
    academic_year: string;
    is_percentage: boolean;
    items: ConcessionItem[];
}

interface Student {
    student_id: number;
    name: string;
    admNo: string;
    class: string;
    section: string;
}

interface FeeInstallment {
    sr: number;
    title: string;
    payable: number;
    paid: boolean;
    paidAmount?: number;
    dueAmount?: number;
    concession?: number;
    fee_type_id?: number;
    student_fee_id?: number;
    month?: string;
}

const StudentConcession: React.FC = () => {
    // Dropdown Data
    const [classes, setClasses] = useState<string[]>([]);
    const [sections, setSections] = useState<string[]>([]);
    const [students, setStudents] = useState<Student[]>([]);
    const [concessions, setConcessions] = useState<Concession[]>([]);

    // Selections
    const [selectedClass, setSelectedClass] = useState('');
    const [selectedSection, setSelectedSection] = useState('');
    const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
    const [selectedConcessionTitle, setSelectedConcessionTitle] = useState('');
    const [searchTerm, setSearchTerm] = useState('');

    // Data for Display
    const [installments, setInstallments] = useState<FeeInstallment[]>([]);
    const [selectedInstallmentIds, setSelectedInstallmentIds] = useState<number[]>([]);
    const [previewData, setPreviewData] = useState<Record<number, number>>({}); // student_fee_id -> new concession amount

    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState('');

    // Fetch Initial Data
    useEffect(() => {
        fetchClasses();
        fetchConcessions();

        const userStr = localStorage.getItem('user');
        if (userStr) {
            // const u = JSON.parse(userStr);
        }
    }, []);

    const fetchClasses = async () => {
        try {
            const response = await api.get('/classes');
            const classNames: string[] = response.data.classes.map((c: any) => String(c.class_name));
            setClasses([...new Set(classNames)]);
        } catch (error) {
            console.error("Error fetching classes:", error);
        }
    };

    const fetchConcessions = async () => {
        try {
            const response = await api.get('/concessions');
            const globalYear = localStorage.getItem('academicYear') || '';
            const filteredConcessions = response.data.concessions.filter((c: Concession) => c.academic_year === globalYear);
            setConcessions(filteredConcessions);
        } catch (error) {
            console.error("Error fetching concessions:", error);
        }
    };

    // Fetch Sections
    useEffect(() => {
        if (!selectedClass) {
            setSections([]);
            return;
        }
        const fetchSections = async () => {
            try {
                // Pass branch to get correct sections
                const params = new URLSearchParams();
                params.append('class', selectedClass);
                const globalBranch = localStorage.getItem('currentBranch') || 'All';
                const branchParam = globalBranch === "All Branches" || globalBranch === "All" ? "All" : globalBranch;
                params.append('branch', branchParam);

                //console.log("Fetching sections with params:", params.toString());

                const response = await api.get(`/students?${params}`);
                //console.log("Students API Response for Sections:", response.data);

                const data = response.data;
                const allStudents: Student[] = Array.isArray(data) ? data : (data.students || []);

                //console.log("Student count:", allStudents.length);
                const rawSections = allStudents.map(s => s.section);
                //console.log("Raw Sections extracted:", rawSections);

                const sec = [...new Set(rawSections.filter(Boolean))].sort();
                //console.log("Final Unique Sections:", sec);
                setSections(sec);
            } catch (error) {
                console.error("Error fetching sections:", error);
            }
        };
        fetchSections();
    }, [selectedClass]);

    // Fetch Students
    useEffect(() => {
        const fetchStudents = async () => {
            try {
                const params = new URLSearchParams();
                if (selectedClass) params.append('class', selectedClass);
                if (selectedSection) params.append('section', selectedSection);
                if (searchTerm) params.append('search', searchTerm);

                // Add Branch param
                const globalBranch = localStorage.getItem('currentBranch') || 'All';
                const branchParam = globalBranch === "All Branches" || globalBranch === "All" ? "All" : globalBranch;
                params.append('branch', branchParam);

                const response = await api.get(`/students?${params}`);
                const data = response.data;
                setStudents(Array.isArray(data) ? data : (data.students || []));
            } catch (error) {
                console.error("Error fetching students:", error);
            }
        };
        fetchStudents();
    }, [selectedClass, selectedSection, searchTerm]); // Removed selectedBranch dependency

    // Fetch Installments when Student Selected
    useEffect(() => {
        if (!selectedStudentId) {
            setInstallments([]);
            return;
        }
        const fetchInstallments = async () => {
            try {
                const response = await api.get(`/fees/student-details/${selectedStudentId}`);
                setInstallments(response.data.installments || []);
                setSelectedInstallmentIds([]); // Reset selection
                setPreviewData({});
            } catch (error) {
                console.error("Error fetching installments:", error);
            }
        };
        fetchInstallments();
    }, [selectedStudentId]);

    // Calculate Preview when Concession Selected
    useEffect(() => {
        if (!selectedConcessionTitle || installments.length === 0) {
            setPreviewData({});
            return;
        }

        const concession = concessions.find(c => c.title === selectedConcessionTitle);
        if (!concession) return;

        const newPreview: Record<number, number> = {};

        installments.forEach(inst => {
            if (!inst.student_fee_id) return;

            const rule = concession.items.find(i => i.fee_type_id === inst.fee_type_id);
            if (rule) {
                const payable = inst.payable;
                let discount = 0;
                if (concession.is_percentage) {
                    discount = payable * (rule.percentage / 100);
                } else {
                    discount = Math.min(payable, rule.percentage);
                }
                newPreview[inst.student_fee_id] = Math.round(discount);
            }
        });
        setPreviewData(newPreview);

    }, [selectedConcessionTitle, installments]);


    const handleToggleInstallment = (id: number) => {
        setSelectedInstallmentIds(prev =>
            prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
        );
    };

    const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.checked) {
            // Select all that have a valid concession preview AND are not disabled
            const validIds = installments
                .filter(i => {
                    const hasPreview = i.student_fee_id && previewData[i.student_fee_id] !== undefined;
                    const isPaidOrPartial = (i.paidAmount || 0) > 0;
                    const hasExistingConcession = (i.concession || 0) > 0;
                    return hasPreview && !isPaidOrPartial && !hasExistingConcession;
                })
                .map(i => i.student_fee_id!);
            setSelectedInstallmentIds(validIds);
        } else {
            setSelectedInstallmentIds([]);
        }
    };

    const handleAssign = async () => {
        if (!selectedStudentId || !selectedConcessionTitle || selectedInstallmentIds.length === 0) {
            notify("Please select a student, a concession, and at least one installment.", 'warning');
            return;
        }

        if (!(await confirmDialog(`Assign concession to ${selectedInstallmentIds.length} installments? This will update the fee records.`))) return;

        setLoading(true);
        try {
            const concession = concessions.find(c => c.title === selectedConcessionTitle);

            await api.post('/fees/assign-concession', {
                student_id: selectedStudentId,
                concession_title: selectedConcessionTitle,
                academic_year: concession?.academic_year || localStorage.getItem('academicYear') || '',
                installments: selectedInstallmentIds
            });

            setMessage("Concession assigned successfully!");

            // Refresh installments
            const response = await api.get(`/fees/student-details/${selectedStudentId}`);
            setInstallments(response.data.installments || []);
            setSelectedInstallmentIds([]);

        } catch (error: any) {
            console.error("Error assigning concession:", error);
            setMessage(`Error: ${error.response?.data?.error || error.message}`);
        } finally {
            setLoading(false);
        }
    };

    const selectedConcession = concessions.find(c => c.title === selectedConcessionTitle);

    return (
        <div>
            <div className="mx-auto max-w-7xl space-y-4">
                <PageHeader
                    title="Student Concession"
                    subtitle="Apply a concession template to a student's fee installments"
                    icon={<BadgePercent className="h-5 w-5" />}
                />

                {/* Filters */}
                <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
                    {/* <div>
                        <input
                            type="text"
                            value={localStorage.getItem('currentBranch') || 'All'}
                            readOnly
                            className="border p-2 rounded w-full bg-gray-100 text-gray-600 cursor-not-allowed"
                            title="Current Branch"
                        />
                    </div>*/}
                    <div>
                        <label htmlFor="sc-search" className="label">Admission No</label>
                        <input
                            id="sc-search"
                            type="text"
                            placeholder="Search Admission No..."
                            className="input"
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                        />
                    </div>
                    <div>
                        <label htmlFor="sc-class" className="label">Class</label>
                        <select
                            id="sc-class"
                            className="select"
                            value={selectedClass}
                            onChange={e => { setSelectedClass(e.target.value); setSelectedSection(''); }}
                        >
                            <option value="">Select Class</option>
                            {classes.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="sc-section" className="label">Section</label>
                        <select
                            id="sc-section"
                            className="select"
                            value={selectedSection}
                            onChange={e => setSelectedSection(e.target.value)}
                        >
                            <option value="">Select Section</option>
                            {sections.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="sc-student" className="label">Student</label>
                        <select
                            id="sc-student"
                            className="select"
                            value={selectedStudentId || ''}
                            onChange={e => setSelectedStudentId(Number(e.target.value) || null)}
                        >
                            <option value="">Select Student</option>
                            {students.map(s => <option key={s.student_id} value={s.student_id}>{s.name} ({s.admNo})</option>)}
                        </select>
                    </div>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                    {/* Left: Concession Rules */}
                    <section className="card self-start p-4">
                        <div>
                            <label htmlFor="sc-template" className="label">Select Concession Template</label>
                            <select
                                id="sc-template"
                                className="select"
                                value={selectedConcessionTitle}
                                onChange={e => setSelectedConcessionTitle(e.target.value)}
                            >
                                <option value="">-- Select Concession --</option>
                                {concessions.map((c, idx) => (
                                    <option key={idx} value={c.title}>{c.title}</option>
                                ))}
                            </select>
                        </div>

                        {selectedConcession && (
                            <div className="mt-4">
                                <h2 className="section-title mb-2">Concession Rules</h2>
                                <div className="table-wrap">
                                    <table className="data-table table-compact">
                                        <thead>
                                            <tr>
                                                <th>Fee Type</th>
                                                <th className="num">Value ({selectedConcession.is_percentage ? '%' : '₹'})</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {selectedConcession.items.map((item, idx) => (
                                                <tr key={idx}>
                                                    <td>{item.fee_type_name}</td>
                                                    <td className="num">{item.percentage}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}
                    </section>

                    {/* Right: Student Installments */}
                    <section className="card overflow-hidden lg:col-span-2">
                        <header className="card-header">
                            <h2 className="section-title">Student Installments</h2>
                            {message && <span role="status" className={`text-sm font-medium ${message.includes('Error') ? 'text-danger-600' : 'text-accent-700'}`}>{message}</span>}
                        </header>

                        {installments.length === 0 ? (
                            <EmptyState title="Select a student to view installments." />
                        ) : (
                            <div className="table-wrap rounded-none border-0">
                                <table className="data-table">
                                    <thead>
                                        <tr>
                                            <th className="w-10 text-center">
                                                <input type="checkbox" aria-label="Select all eligible installments" onChange={handleSelectAll} />
                                            </th>
                                            <th>Installment</th>
                                            <th className="num">Total Fee</th>
                                            <th className="num">Paid</th>
                                            <th className="num">Current Concession</th>
                                            <th className="num !text-primary-700">New Concession</th>
                                            <th>Status</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {installments.map((inst) => {
                                            const newConc = inst.student_fee_id ? previewData[inst.student_fee_id] : undefined;
                                            const hasNewConc = newConc !== undefined;

                                            // Validation: Disable if already paid (partial or full) OR already has concession
                                            const isPaidOrPartial = (inst.paidAmount || 0) > 0;
                                            const hasExistingConcession = (inst.concession || 0) > 0;
                                            const isDisabled = isPaidOrPartial || hasExistingConcession;

                                            let disabledReason = "";
                                            if (isPaidOrPartial) disabledReason = "Cannot apply concession to paid/partial fees";
                                            else if (hasExistingConcession) disabledReason = "Fee already has a concession";

                                            return (
                                                <tr key={inst.sr} className={hasNewConc ? "bg-primary-50" : ""}>
                                                    <td className="text-center" title={disabledReason}>
                                                        <input
                                                            type="checkbox"
                                                            aria-label={`Select ${inst.title}`}
                                                            checked={inst.student_fee_id ? selectedInstallmentIds.includes(inst.student_fee_id) : false}
                                                            onChange={() => inst.student_fee_id && !isDisabled && handleToggleInstallment(inst.student_fee_id)}
                                                            disabled={!hasNewConc || isDisabled}
                                                        />
                                                    </td>
                                                    <td>
                                                        {inst.title}
                                                        {isDisabled && <span className="ml-2 text-xs text-danger-600">({isPaidOrPartial ? 'Paid' : 'Has Concession'})</span>}
                                                    </td>
                                                    <td className="num">{inst.payable}</td>
                                                    <td className="num">{inst.paidAmount || 0}</td>
                                                    <td className="num">{inst.concession || 0}</td>
                                                    <td className="num font-semibold !text-primary-700">
                                                        {hasNewConc && !isDisabled ? newConc : '-'}
                                                    </td>
                                                    <td>
                                                        <span className={`badge badge-dot ${inst.paid ? 'badge-success' :
                                                            (inst.paidAmount || 0) > 0 ? 'badge-warning' :
                                                                'badge-danger'
                                                            }`}>
                                                            {inst.paid ? 'Paid' : (inst.paidAmount || 0) > 0 ? 'Partial' : 'Pending'}
                                                        </span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        <div className="form-actions border-t border-neutral-200 px-4 py-3 sm:px-5">
                            <button
                                onClick={handleAssign}
                                disabled={loading || selectedInstallmentIds.length === 0}
                                className="btn btn-primary w-full sm:w-auto"
                            >
                                {loading ? 'Assigning...' : 'Assign Concession'}
                            </button>
                        </div>
                    </section>
                </div>
            </div>
        </div>
    );
};

export default StudentConcession; 
