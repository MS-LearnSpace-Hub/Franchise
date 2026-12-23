import React, { useState, useEffect, useMemo } from 'react';
import api from '../api';
import { TrashIcon, PrinterIcon } from './icons';
import FeeReceipt from './FeeReceipt';
import { Page } from '../App';
import { useAuth } from '../contexts/AuthContext';
import { EmptyState, notify } from '../ui';
import { generateIdempotencyKey, getApiErrorCode, getApiErrorMessage, normalizePaymentAllocations } from '../utils/feeCalculations';

// Removed monthOrder in favor of Sr based dynamic grouping

const groupInstallments = (items: any[]) => {
    const installmentFees = items.filter(i => i.installment && i.installment !== "One-Time" && i.installment !== "None");
    const otherFees = items.filter(i => !i.installment || i.installment === "One-Time" || i.installment === "None");

    const groups: any[] = [];

    const byType: Record<string, any[]> = {};
    installmentFees.forEach(i => {
        const type = i.fee_type || "Tuition Fee";
        if (!byType[type]) byType[type] = [];
        byType[type].push(i);
    });

    Object.keys(byType).forEach(type => {
        const sorted = byType[type].sort((a, b) => (a.sr || 0) - (b.sr || 0));
        if (sorted.length === 0) return;

        let currentGroup = [sorted[0]];

        for (let i = 1; i < sorted.length; i++) {
            const prev = currentGroup[currentGroup.length - 1];
            const curr = sorted[i];
            const prevSr = prev.sr || 0;
            const currSr = curr.sr || 0;

            if (prevSr > 0 && currSr > 0 && currSr === prevSr + 1) {
                currentGroup.push(curr);
            } else {
                groups.push(createGroupedItem(type, currentGroup));
                currentGroup = [curr];
            }
        }
        if (currentGroup.length > 0) {
            groups.push(createGroupedItem(type, currentGroup));
        }
    });

    otherFees.forEach(f => {
        const paid = parseFloat(f.amount_paid || f.paid || 0);
        const due = parseFloat(f.due_amount || f.due || 0);
        const concession = parseFloat(f.concession_amount || f.concession || 0);
        const gross = parseFloat(f.gross_amount || f.amount || 0) || (paid + due + concession);
        groups.push({
            title: f.fee_type === "General" ? "One-Time Fee" : f.fee_type,
            amount: gross,
            amount_paid: paid,
            paid: paid,
            concession: concession,
            payable: gross,
            due_amount: due,
            due: due,
            originalItems: [f]
        });
    });

    return groups;
};

const createGroupedItem = (type: string, items: any[]) => {
    const start = (items[0].installment || items[0].title || "").replace(" Fee", "");
    const end = (items[items.length - 1].installment || items[items.length - 1].title || "").replace(" Fee", "");

    let title = `${type} - ${start} Fee`;
    if (items.length > 1) {
        title = `Payment for ${start} Fee to ${end} Fee`;
    }

    const totalPaid = items.reduce((sum: number, i: any) => sum + parseFloat(i.amount_paid || i.paid || 0), 0);
    const totalConcession = items.reduce((sum: number, i: any) => sum + parseFloat(i.concession_amount || i.concession || 0), 0);
    const totalDue = items.reduce((sum: number, i: any) => sum + parseFloat(i.due_amount || i.due || 0), 0);
    const totalGross = items.reduce((sum: number, i: any) => sum + parseFloat(i.gross_amount || i.amount || 0), 0) || (totalPaid + totalDue + totalConcession);

    return {
        title,
        amount: totalGross,
        amount_paid: totalPaid,
        paid: totalPaid,
        concession: totalConcession,
        payable: totalGross,
        due_amount: totalDue,
        due: totalDue,
        originalItems: items
    };
};

interface FeeStudent {
    student_id: number;
    name: string;
    admNo: string;
    enrollment_no?: string;
    class: string;
    section: string;
    total_fee: number;
    paid_amount: number;
    due_amount: number;
    concession: number;
    balance: number;
    status: string;
    fatherName: string;
    fatherPhone: string | number;
    branch: string;
}

interface FeeInstallment {
    sr: number;
    title: string;
    payable: number;
    paid: boolean;
    paidAmount?: number;
    dueAmount?: number;
    paymentDate?: string;
    student_fee_id?: number;
    fee_type_id?: number;
    month?: string;
    concession?: number;
    due_date?: string;
    /** Sum of concession requests still waiting for approval on this installment. */
    pending_concession_requested?: number;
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
    show_in_payment?: boolean;
    items: ConcessionItem[];
}

const InfoCard: React.FC<{
    title: string;
    value: string;
    bgColor: string;
    textColor: string;
    icon: React.ReactNode;
}> = ({ title, value, bgColor, textColor, icon }) => (
    <div className={`min-w-0 rounded-lg border p-2 text-center ${bgColor}`}>
        <p className={`text-xs font-semibold ${textColor}`}>{title}</p>
        <div className={`flex items-center justify-center space-x-1 ${textColor}`}>
            {icon}
            <p className={`break-all text-base font-bold tabular-nums sm:text-lg ${textColor}`}>{value}</p>
        </div>
    </div>
);

const InstallmentRow: React.FC<{
    installment: FeeInstallment;
    isSelected: boolean;
    onSelect: (sr: number) => void;
    isDisabled: boolean;
}> = ({ installment, isSelected, onSelect, isDisabled }) => {
    const { sr, title, payable, paid, paidAmount, dueAmount, concession } = installment;

    const due = dueAmount !== undefined ? dueAmount : (payable - (paidAmount || 0));
    const isPartial = !paid && (paidAmount || 0) > 0;
    const isFullyPaid = paid || due <= 0;

    let details = `Payable = ${payable}`;
    if (concession && concession > 0) {
        details += `, Concession = ${concession}`;
    }

    let rowClass = "bg-white hover:bg-gray-50";

    if (isFullyPaid) {
        details = `Payable = ${payable}`;
        if (concession && concession > 0) details += `, Concession = ${concession}`;
        details += `, Paid = ${paidAmount || (payable - (concession || 0))}, Due = 0`;
        rowClass = "bg-green-100 text-green-800 hover:bg-green-200";
    } else if (isPartial) {
        details = `Payable = ${payable}`;
        if (concession && concession > 0) details += `, Concession = ${concession}`;
        details += `, Paid = ${paidAmount}, Due = ${due}`;
        rowClass = "bg-red-50 text-red-800 hover:bg-red-100";
    } else if (due > 0) {
        details = `Payable = ${payable}`;
        if (concession && concession > 0) details += `, Concession = ${concession}`;
        details += `, Due = ${due}`;
        rowClass = "bg-red-50 text-red-800 hover:bg-red-100";
    }

    if (isSelected) {
        rowClass += " bg-violet-100";
    }

    if (isDisabled) {
        rowClass += " opacity-50 cursor-not-allowed";
    }

    return (
        <tr className={rowClass}>
            <td className="border-b border-neutral-200 px-2 py-2 text-center">
                {isFullyPaid ? (
                    <span className="font-bold text-accent-600" role="img" aria-label="Paid">✔</span>
                ) : (
                    <input
                        type="checkbox"
                        aria-label={`Select ${title}`}
                        checked={isSelected}
                        onChange={() => !isDisabled && onSelect(sr)}
                        disabled={isDisabled}
                        className="h-4 w-4 rounded border-neutral-300 accent-primary-600 disabled:cursor-not-allowed disabled:opacity-50"
                    />
                )}
            </td>
            <td className="border-b border-neutral-200 px-2 py-2 text-center text-sm tabular-nums text-neutral-600">{sr}</td>
            <td className="border-b border-neutral-200 px-2 py-2 text-sm text-neutral-900">
                {title}
                {Number(installment.pending_concession_requested || 0) > 0 && (
                    <span className="badge badge-warning ml-2 align-middle">
                        Pending Conc. Req: ₹{Number(installment.pending_concession_requested).toLocaleString('en-IN')}
                    </span>
                )}
            </td>
            <td className="border-b border-neutral-200 px-2 py-2 text-xs text-neutral-600">{details}</td>
        </tr>
    );
};

const TakeFee: React.FC<{ navigateTo?: (page: Page) => void }> = () => {
    const { hasPermission } = useAuth();
    const [students, setStudents] = useState<FeeStudent[]>([]);
    const [classes, setClasses] = useState<string[]>([]);
    const [sectionOptions, setSectionOptions] = useState<string[]>([]);
    const [selectedClass, setSelectedClass] = useState('');
    const [selectedSection, setSelectedSection] = useState('');
    const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
    const [searchTerm, setSearchTerm] = useState('');


    const selectedStudent = useMemo(
        () => students.find(s => s.student_id === selectedStudentId),
        [students, selectedStudentId]
    );

    const [installments, setInstallments] = useState<FeeInstallment[]>([]);
    const [summary, setSummary] = useState({ totalPaids: 0, totalDue: 0, currentDue: 0 });

    const [selectedIds, setSelectedIds] = useState<number[]>([]);
    const [selectedConcession, setSelectedConcession] = useState('0');
    const [appliedConcession, setAppliedConcession] = useState(0);
    const [itemConcessions, setItemConcessions] = useState<Record<number, number>>({});
    const [itemPayingAmounts, setItemPayingAmounts] = useState<Record<number, number | string>>({});
    const [paidInput, setPaidInput] = useState('0');

    const [concessions, setConcessions] = useState<Concession[]>([]);
    const [feeTypes, setFeeTypes] = useState<{ id: number; fee_type: string }[]>([]);
    const [selectedFeeType, setSelectedFeeType] = useState('all');

    const [showHistory, setShowHistory] = useState(false);
    const [paymentHistory, setPaymentHistory] = useState<any[]>([]);
    const [showCancelled, setShowCancelled] = useState(false);

    // One key per payment attempt. It is kept across a failed or timed-out submit so that a retry
    // of the same payment is replayed by the server instead of being posted twice.
    const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());
    const [isCollectingFee, setIsCollectingFee] = useState(false);

    const fetchPaymentHistory = async () => {
        if (!selectedStudent) return;
        try {
            const response = await api.get(
                `/fees/payments/${selectedStudent.student_id}?show_cancelled=${showCancelled}`
            );
            setPaymentHistory(response.data);
            setShowHistory(true);
        } catch (error) {
            console.error("Error fetching payment history:", error);
            notify("Failed to fetch payment history.", 'error');
        }
    };

    useEffect(() => {
        if (showHistory) {
            fetchPaymentHistory();
        }
    }, [showCancelled]);


    const handlePrintHistoryReceipt = (receiptNo: string) => {
        const payments = paymentHistory.filter(p => p.receipt_no === receiptNo);
        if (payments.length === 0) return;

        const totalPaid = payments.reduce((sum, p) => sum + parseFloat(p.amount_paid || 0), 0);
        const totalConcession = payments.reduce((sum, p) => sum + parseFloat(p.concession_amount || 0), 0);
        const totalDue = payments.reduce((sum, p) => sum + parseFloat(p.due_amount || 0), 0);
        const totalGross = payments.reduce(
            (sum, p) =>
                sum +
                (parseFloat(p.previous_due || 0) ||
                    parseFloat(p.amount_paid || 0) +
                        parseFloat(p.due_amount || 0) +
                        parseFloat(p.concession_amount || 0) ||
                    parseFloat(p.gross_amount || 0)),
            0
        );
        const netPayable = totalGross - totalConcession;

        const enrichedPayments = payments.map(p => {
            const match = installments.find(
                i => i.title === p.installment || i.title === `${p.installment} Fee`
            );
            const paid = parseFloat(p.amount_paid || 0);
            const due = parseFloat(p.due_amount || 0);
            const concession = parseFloat(p.concession_amount || 0);
            const amount =
                parseFloat(p.previous_due || 0) ||
                paid + due + concession ||
                parseFloat(p.gross_amount || 0);
            return {
                ...p,
                sr: match ? match.sr : 0,
                amount,
                gross_amount: amount,
                amount_paid: paid,
                paid: paid,
                due_amount: due,
                due: due,
                concession_amount: concession,
                concession: concession
            };
        });

        const groupedItems = groupInstallments(enrichedPayments);

        const items = groupedItems.map((g, index) => ({
            sr: index + 1,
            title: g.title,
            amount: g.amount,
            payable: g.amount,
            amount_paid: g.amount_paid !== undefined ? g.amount_paid : g.paid || 0,
            paid: g.amount_paid !== undefined ? g.amount_paid : g.paid || 0,
            due_amount: g.due_amount !== undefined ? g.due_amount : g.due || 0,
            due: g.due_amount !== undefined ? g.due_amount : g.due || 0,
            concession: g.concession || 0
        }));

        const data = {
            studentName: selectedStudent?.name,
            fatherName: selectedStudent?.fatherName,
            fatherPhone: selectedStudent?.fatherPhone,
            admissionNo: selectedStudent?.admNo,
            branch: selectedStudent?.branch,
            className: selectedStudent?.class,
            receiptNo: receiptNo,
            paymentDate: payments[0].payment_date,
            paymentMode: payments[0].mode,
            paymentNote: "",
            items,
            amount: totalGross,
            concession: totalConcession,
            payable: netPayable,
            paid: totalPaid,
            due: totalDue
        };

        setReceiptData(data);
        setShowReceipt(true);
    };

    const filteredInstallments = useMemo(() => {
        if (!selectedFeeType || selectedFeeType === 'all') return installments;
        return installments.filter(i => i.fee_type_id === Number(selectedFeeType));
    }, [installments, selectedFeeType]);

    useEffect(() => {
        const fetchFeeTypes = async () => {
            try {
                const response = await api.get('/fee-types');
                const data = response.data.fee_types || response.data;
                setFeeTypes(Array.isArray(data) ? data : []);
            } catch (error) {
                console.error("Error fetching fee types:", error);
            }
        };
        fetchFeeTypes();
    }, []);

    const handleFeeTypeChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
        const feeTypeIdStr = e.target.value;
        setSelectedFeeType(feeTypeIdStr);

        if (!feeTypeIdStr || feeTypeIdStr === 'all' || !selectedStudent) return;

        const feeTypeId = Number(feeTypeIdStr);
        const exists = installments.some(i => i.fee_type_id === feeTypeId);
        if (exists) return;

        notify("This fee type is not assigned to the student.", 'warning');
    };
    useEffect(() => {
        const fetchConcessions = async () => {
            try {
                const response = await api.get('/concessions');
                setConcessions(response.data.concessions);
            } catch (error) {
                console.error('Error fetching concessions:', error);
            }
        };
        fetchConcessions();
    }, []);

    const [showReceipt, setShowReceipt] = useState(false);
    const [receiptData, setReceiptData] = useState<any>(null);
    const [schoolReceiptNo, setSchoolReceiptNo] = useState('');
    const [paymentNote, setPaymentNote] = useState('');
    const [paymentMode, setPaymentMode] = useState('Cash');
    const [paymentDate, setPaymentDate] = useState(new Date().toISOString().split('T')[0]);
    const [transactionId, setTransactionId] = useState('');
    const [transactionIdDescription, setTransactionIdDescription] = useState('');
    const [chequeNo, setChequeNo] = useState('');
    const [bankName, setBankName] = useState('');
    const [chequeDate, setChequeDate] = useState('');

    useEffect(() => {
        const fetchClasses = async () => {
            try {
                const response = await api.get('/classes');
                const classNames: string[] = response.data.classes.map((c: any) => String(c.class_name));
                setClasses([...new Set(classNames)]);
            } catch (error) {
                console.error('Error fetching classes:', error);
            }
        };
        fetchClasses();
    }, []);

    useEffect(() => {
        const fetchSections = async () => {
            if (!selectedClass) {
                setSectionOptions([]);
                setSelectedSection('');
                return;
            }
            try {
                const branch = localStorage.getItem('currentBranch') || 'All';
                const academicYear = localStorage.getItem('academicYear') || '';
                const response = await api.get('/sections', {
                    params: { class: selectedClass, branch, academic_year: academicYear }
                });
                setSectionOptions(response.data.sections || []);
            } catch (error) {
                console.error('Error fetching sections:', error);
                setSectionOptions([]);
            }
        };
        fetchSections();
    }, [selectedClass]);

    useEffect(() => {
        const fetchStudents = async () => {
            try {
                const params = new URLSearchParams();
                if (selectedClass) params.append('class', selectedClass);
                if (selectedSection) params.append('section', selectedSection);
                if (searchTerm) params.append('search', searchTerm);

                const globalBranch = localStorage.getItem('currentBranch') || 'All';
                params.append(
                    "branch",
                    globalBranch === "All Branches" || globalBranch === "All" ? "All" : globalBranch
                );
                const response = await api.get(`/fees/students?${params.toString()}`);
                const { data } = response;
                setStudents(Array.isArray(data) ? data : data.students || []);
            } catch (error) {
                console.error('Error fetching students:', error);
                setStudents([]);
            }
        };
        fetchStudents();
    }, [selectedClass, selectedSection, searchTerm]);

    useEffect(() => {
        const fetchInstallments = async () => {
            if (selectedStudent) {
                try {
                    const globalBranch = localStorage.getItem('currentBranch') || 'All';
                    const branchParam =
                        globalBranch === "All Branches" || globalBranch === "All" ? "All" : globalBranch;
                    const response = await api.get(
                        `/fees/student-details/${selectedStudent.student_id}?branch=${branchParam}`
                    );
                    setInstallments(response.data.installments || []);
                } catch (error) {
                    console.error('Error fetching installments:', error);
                    setInstallments([]);
                }
            } else {
                setInstallments([]);
            }
            handleReset();
            setSelectedConcession('0');
            setAppliedConcession(0);
            setItemConcessions({});
            setShowCancelled(false);
        };
        fetchInstallments();
    }, [selectedStudent]);

    useEffect(() => {
        if (!installments || installments.length === 0) {
            setSummary({ totalPaids: 0, totalDue: 0, currentDue: 0 });
            return;
        }
        const paids = installments.reduce(
            (sum, i) => sum + (i.paidAmount || (i.paid ? i.payable : 0)),
            0
        );
        const dues = installments.filter(
            i => !i.paid && (i.dueAmount === undefined || i.dueAmount > 0)
        );
        const totalDue = dues.reduce((sum, i) => {
            const dueAmt =
                i.dueAmount !== undefined ? i.dueAmount : i.payable - (i.paidAmount || 0);
            return sum + dueAmt;
        }, 0);
        const currentDue =
            dues.length > 0
                ? dues[0].dueAmount !== undefined
                    ? dues[0].dueAmount
                    : dues[0].payable - (dues[0].paidAmount || 0)
                : 0;
        setSummary({ totalPaids: paids, totalDue, currentDue });
    }, [installments]);

    const handleSelect = (sr: number) => {
        const item = installments.find(i => i.sr === sr);
        if (!item) return;

        setSelectedIds(prev => {
            const isCurrentlySelected = prev.includes(sr);
            if (isCurrentlySelected) {
                // Deselect this item and any subsequent items OF THE SAME fee_type_id
                const sameTypeLaterSrs = installments
                    .filter(i => i.fee_type_id === item.fee_type_id && i.sr >= sr)
                    .map(i => i.sr);
                return prev.filter(id => !sameTypeLaterSrs.includes(id));
            } else {
                return [...prev, sr].sort((a, b) => a - b);
            }
        });
    };

    const handleApplyConcession = () => {
        if (selectedConcession === '0') {
            setAppliedConcession(0);
            setItemConcessions({});
            return;
        }

        const concession = concessions.find(c => c.title === selectedConcession);
        if (!concession) {
            setAppliedConcession(0);
            setItemConcessions({});
            return;
        }

        let totalDiscount = 0;
        const newItemConcessions: Record<number, number> = {};
        const selectedItemsList = installments.filter(i => selectedIds.includes(i.sr));
        const skippedItems: string[] = [];

        for (const item of selectedItemsList) {
            const rule = concession.items.find(i => i.fee_type_id === item.fee_type_id);
            if (rule) {
                if ((item.concession || 0) > 0) continue;
                if (item.due_date && paymentDate > item.due_date) {
                    skippedItems.push(`${item.title} (Due: ${item.due_date})`);
                    continue;
                }
                const amountToPay =
                    item.dueAmount !== undefined && item.dueAmount > 0 ? item.dueAmount : item.payable;
                let discount = 0;
                if (concession.is_percentage) {
                    discount = amountToPay * (rule.percentage / 100);
                } else {
                    discount = Math.min(amountToPay, rule.percentage);
                }
                discount = Math.round(discount);
                newItemConcessions[item.sr] = discount;
                totalDiscount += discount;
            }
        }

        setItemConcessions(newItemConcessions);
        setAppliedConcession(totalDiscount);

        if (skippedItems.length > 0) {
            // Sticky toast (no auto-dismiss): the cashier must see which installments were skipped.
            notify(
                `Concession was NOT applied to the following installments because the Payment Date (${paymentDate}) is after the Due Date:\n\n- ${skippedItems.join('\n- ')}`,
                'warning',
                { duration: 0 }
            );
        }
    };

    const selectedItems = useMemo(
        () => installments.filter(i => selectedIds.includes(i.sr)),
        [installments, selectedIds]
    );

    const amount = selectedItems.reduce((sum, item) => {
        const grossNeeded =
            item.dueAmount !== undefined && item.dueAmount > 0
                ? item.dueAmount
                : item.payable - (item.paidAmount || 0);
        return sum + grossNeeded;
    }, 0);

    const payable = Math.max(0, amount - appliedConcession);

    // Initialize or update paying amounts for selected items
    useEffect(() => {
        setItemPayingAmounts(prev => {
            const next: Record<number, number | string> = {};
            for (const item of selectedItems) {
                const itemConcession = itemConcessions[item.sr] || 0;
                const grossNeeded =
                    item.dueAmount !== undefined && item.dueAmount > 0
                        ? item.dueAmount
                        : item.payable - (item.paidAmount || 0);
                const netNeeded = Math.max(0, grossNeeded - itemConcession);

                if (prev[item.sr] !== undefined && prev[item.sr] !== '') {
                    next[item.sr] = Math.min(Number(prev[item.sr]), netNeeded);
                } else if (prev[item.sr] === '') {
                    next[item.sr] = '';
                } else {
                    next[item.sr] = netNeeded;
                }
            }
            return next;
        });
    }, [selectedIds, itemConcessions]);

    const handleItemPayingChange = (sr: number, valStr: string) => {
        if (valStr === '') {
            setItemPayingAmounts(prev => ({ ...prev, [sr]: '' }));
            return;
        }
        const num = parseFloat(valStr);
        if (isNaN(num)) return;

        const item = installments.find(i => i.sr === sr);
        if (!item) return;
        const itemConcession = itemConcessions[item.sr] || 0;
        const grossNeeded =
            item.dueAmount !== undefined && item.dueAmount > 0
                ? item.dueAmount
                : item.payable - (item.paidAmount || 0);
        const netNeeded = Math.max(0, grossNeeded - itemConcession);

        const capped = Math.max(0, Math.min(num, netNeeded));
        setItemPayingAmounts(prev => ({ ...prev, [sr]: capped }));
    };

    const handleItemPayingBlur = (sr: number) => {
        setItemPayingAmounts(prev => {
            const current = prev[sr];
            if (current === '' || current === undefined || isNaN(Number(current))) {
                return { ...prev, [sr]: 0 };
            }
            return prev;
        });
    };

    const totalPaying = useMemo(() => {
        return selectedItems.reduce((sum, item) => {
            const val = itemPayingAmounts[item.sr];
            const num = val === '' || val === undefined ? 0 : Number(val);
            return sum + (isNaN(num) ? 0 : num);
        }, 0);
    }, [selectedItems, itemPayingAmounts]);

    const due = Math.max(0, payable - totalPaying);

    useEffect(() => {
        setPaidInput(String(totalPaying));
    }, [totalPaying]);

    const handleEqualClick = () => {
        setItemPayingAmounts(() => {
            const next: Record<number, number | string> = {};
            for (const item of selectedItems) {
                const itemConcession = itemConcessions[item.sr] || 0;
                const grossNeeded =
                    item.dueAmount !== undefined && item.dueAmount > 0
                        ? item.dueAmount
                        : item.payable - (item.paidAmount || 0);
                next[item.sr] = Math.max(0, grossNeeded - itemConcession);
            }
            return next;
        });
    };

    const handleReset = () => {
        setSelectedIds([]);
        setSelectedConcession('0');
        setAppliedConcession(0);
        setItemConcessions({});
        setItemPayingAmounts({});
        setPaidInput('0');
        setSelectedFeeType('all');
        setSchoolReceiptNo('');
        setPaymentNote('');
        setPaymentMode('Cash');
        setPaymentDate(new Date().toISOString().split('T')[0]);
        setTransactionId('');
        setTransactionIdDescription('');
        setChequeNo('');
        setBankName('');
        setChequeDate('');
        setIdempotencyKey(generateIdempotencyKey());
    };

    const handleTakeFee = async () => {
        if (!selectedStudent || selectedItems.length === 0) {
            notify('Please select a student and at least one installment to pay.', 'warning');
            return;
        }

        const totalToPay = totalPaying;
        if (totalToPay <= 0 && appliedConcession <= 0) {
            notify('Please enter a paying amount greater than 0.', 'warning');
            return;
        }

        if (isCollectingFee) return;
        setIsCollectingFee(true);

        const globalBranch = localStorage.getItem('currentBranch') || 'All';
        const branchParam =
            globalBranch === "All Branches" || globalBranch === "All" ? "All" : globalBranch;

        const refreshStudentBalances = async () => {
            const params = new URLSearchParams();
            if (selectedClass) params.append('class', selectedClass);
            if (selectedSection) params.append('section', selectedSection);
            params.append("branch", branchParam);

            const stResponse = await api.get(`/fees/students?${params}`);
            const stData = stResponse.data;
            setStudents(Array.isArray(stData) ? stData : stData.students || []);

            const instResponse = await api.get(
                `/fees/student-details/${selectedStudent.student_id}?branch=${branchParam}`
            );
            setInstallments(instResponse.data.installments || []);
        };

        try {
            const feeAllocations = selectedItems.map((item: FeeInstallment) => {
                const currentConcession = itemConcessions[item.sr] || 0;
                const val = itemPayingAmounts[item.sr];
                const payingAmount = val === '' || val === undefined ? 0 : Number(val) || 0;
                return {
                    student_fee_id: item.student_fee_id,
                    amount: payingAmount,
                    concession_amount: currentConcession
                };
            });

            const activeAllocations = feeAllocations.filter(
                a => a.amount > 0 || a.concession_amount > 0
            );

            if (activeAllocations.length === 0) {
                notify('Please enter a paying amount greater than 0.', 'warning');
                return;
            }

            const response = await api.post(`/fees/payment?branch=${branchParam}`, {
                student_id: selectedStudent.student_id,
                amount_paid: totalToPay.toFixed(2),
                idempotency_key: idempotencyKey,
                payment_mode: paymentMode,
                payment_date: paymentDate,
                note: paymentNote,
                receipt_no: schoolReceiptNo,
                external_transaction_reference: transactionId,
                external_transaction_description: transactionIdDescription,
                transaction_id: transactionId,
                transaction_id_description: transactionIdDescription,
                cheque_no: chequeNo,
                bank_name: bankName,
                cheque_date: chequeDate,
                // One line per student_fee_id, amounts as 2-decimal strings.
                fee_allocations: normalizePaymentAllocations(activeAllocations)
            });

            const realReceiptNo = response.data.receipt_no;
            const isReplay = response.data.idempotent_replay === true;
            // The attempt is settled on the server: the next payment needs its own key.
            setIdempotencyKey(generateIdempotencyKey());

            if (isReplay && response.data.lifecycle_status && response.data.lifecycle_status !== 'POSTED') {
                // The same submission was recorded earlier and that receipt has since been cancelled.
                notify(
                    `This payment was already recorded as receipt ${realReceiptNo}, which has since been cancelled. No new payment was taken. Review the balances and collect again if needed.`,
                    'warning',
                    { duration: 0 }
                );
                await refreshStudentBalances();
                return;
            }
            if (isReplay) {
                notify(
                    `This payment was already recorded as receipt ${realReceiptNo}. It has not been charged again.`,
                    'info',
                    { duration: 0 }
                );
            }
            if (response.data.reconciliation_warning) {
                notify(
                    'Payment recorded. Note: one or more installments have a historical ledger discrepancy flagged for Admin reconciliation.',
                    'warning',
                    { duration: 0 }
                );
            }

            // Send fee receipt SMS (not repeated when the server replayed an earlier submission)
            try {
                const phone = selectedStudent.fatherPhone;
                if (phone && !isReplay) {
                    await api.post('/sms/send-fee-receipt', {
                        phone: String(phone).replace('+91', '').trim(),
                        paid_amount: totalToPay,
                        total_amount: selectedStudent.total_fee,
                        admission_no: selectedStudent.admNo,
                        balance: selectedStudent.due_amount - totalToPay,
                        branch_name: selectedStudent.branch || 'School',
                        student_id: selectedStudent.student_id
                    });
                }
            } catch (smsErr) {
                console.warn('Fee SMS failed (non-blocking):', smsErr);
            }

            const receiptLineItemsRaw = selectedItems
                .filter(item => {
                    const alloc = activeAllocations.find(a => a.student_fee_id === item.student_fee_id);
                    return alloc && (alloc.amount > 0 || alloc.concession_amount > 0);
                })
                .map((item: FeeInstallment) => {
                    const alloc = activeAllocations.find(a => a.student_fee_id === item.student_fee_id);
                    const feeTypeMatch = feeTypes.find(ft => ft.id === item.fee_type_id);
                    const grossNeeded =
                        item.dueAmount !== undefined && item.dueAmount > 0 ? item.dueAmount : item.payable;
                    const paidNow = alloc ? alloc.amount : 0;
                    const concessionNow = alloc ? alloc.concession_amount : 0;
                    const dueRemaining = Math.max(0, grossNeeded - paidNow - concessionNow);
                    return {
                        installment: item.title,
                        fee_type: feeTypeMatch?.fee_type || "Tuition Fee",
                        sr: item.sr,
                        amount_paid: paidNow,
                        paid: paidNow,
                        concession_amount: concessionNow,
                        concession: concessionNow,
                        gross_amount: grossNeeded,
                        amount: grossNeeded,
                        due_amount: dueRemaining,
                        due: dueRemaining
                    };
                });

            const groupedReceiptItems = groupInstallments(receiptLineItemsRaw);

            const data = {
                studentName: selectedStudent.name,
                fatherName: selectedStudent.fatherName,
                fatherPhone: selectedStudent.fatherPhone,
                admissionNo: selectedStudent.admNo,
                branch: selectedStudent.branch,
                className: selectedStudent.class,
                receiptNo: realReceiptNo,
                paymentDate,
                paymentMode,
                paymentNote,
                chequeNo,
                bankName,
                chequeDate,
                items: groupedReceiptItems,
                amount,
                concession: appliedConcession,
                payable,
                paid: totalToPay,
                due
            };
            setReceiptData(data);
            setShowReceipt(true);

            try {
                await refreshStudentBalances();
            } catch (refreshError) {
                console.error('Payment succeeded, but balance refresh failed:', refreshError);
                notify(
                    'Payment was recorded, but student balances could not be refreshed. Please reload or re-select the student.',
                    'warning',
                    { duration: 0 }
                );
            }
        } catch (error: any) {
            console.error('Error recording payment:', error);
            const errorCode = getApiErrorCode(error);
            const serverMessage = getApiErrorMessage(error, '');
            if (errorCode === 'IDEMPOTENCY_KEY_CONFLICT') {
                // An earlier submit of this attempt did reach the server, and the form was changed
                // before retrying. Show what was actually recorded instead of posting a second receipt.
                setIdempotencyKey(generateIdempotencyKey());
                notify(
                    `${serverMessage} A payment from this screen was already recorded before the details were changed. Balances have been reloaded; check the payment history before collecting again.`,
                    'error',
                    { duration: 0 }
                );
                try {
                    await refreshStudentBalances();
                } catch (refreshError) {
                    console.error('Balance refresh failed:', refreshError);
                }
            } else if (!error.response) {
                // No answer from the server: the payment may or may not have been saved.
                // The key is kept, so pressing Collect Fee again cannot create a second receipt.
                notify(
                    'No response from the server, so it is not known whether the payment was saved. Press Collect Fee again without changing anything: it will not be charged twice.',
                    'error',
                    { duration: 0 }
                );
            } else {
                notify(serverMessage || "Failed to record payment", 'error', { duration: 0 });
                if (errorCode === 'INSUFFICIENT_FEE_BALANCE' || errorCode === 'STUDENT_FEE_NOT_FOUND' || errorCode === 'CANNOT_REDUCE_BELOW_COLLECTED' || errorCode === 'INVALID_CONCESSION') {
                    // The balances on screen are stale (for example a concession was approved meanwhile).
                    try {
                        await refreshStudentBalances();
                    } catch (refreshError) {
                        console.error('Balance refresh failed:', refreshError);
                    }
                }
            }
        } finally {
            setIsCollectingFee(false);
        }
    };

    const handleCloseReceipt = () => {
        setShowReceipt(false);
        setReceiptData(null);
        handleReset();
    };

    const RupeeIcon = () => <span className="font-sans">₹</span>;

    return (
        <div className="space-y-4">
            <div className="page-header">
                <div className="min-w-0">
                    <h1 className="page-title flex items-center">
                        <RupeeIcon />&nbsp;Collect Fee
                    </h1>
                    <p className="page-subtitle">Select a student, tick the installments to pay, then record the payment.</p>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
                {/* Left Column */}
                <div className="min-w-0 space-y-4 xl:col-span-3">
                    <div className="card card-body space-y-3">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                            <input
                                type="text"
                                placeholder="Search Adm No, Enrollment No or Name..."
                                aria-label="Search by admission number, enrollment number or name"
                                value={searchTerm}
                                onChange={e => setSearchTerm(e.target.value)}
                                className="input"
                            />
                            <select
                                aria-label="Class"
                                value={selectedClass}
                                onChange={e => {
                                    setSelectedClass(e.target.value);
                                    setSelectedSection('');
                                }}
                                className="select"
                            >
                                <option value="">-- Select Class --</option>
                                {classes.map(c => <option key={c} value={c}>{c}</option>)}
                            </select>
                            <select
                                aria-label="Section"
                                value={selectedSection}
                                onChange={e => setSelectedSection(e.target.value)}
                                className="select"
                            >
                                <option value="">-- Select Section --</option>
                                {sectionOptions.map(section => (
                                    <option key={section} value={section}>{section}</option>
                                ))}
                            </select>
                            <select
                                aria-label="Fee type"
                                value={selectedFeeType}
                                onChange={handleFeeTypeChange}
                                disabled={!selectedStudent}
                                className="select disabled:bg-neutral-100 disabled:text-neutral-500"
                            >
                                <option value="all">-- All Fee Types --</option>
                                {feeTypes.map(ft => (
                                    <option key={ft.id} value={String(ft.id)}>{ft.fee_type}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <select
                                aria-label="Student"
                                value={selectedStudentId || ''}
                                onChange={e => setSelectedStudentId(Number(e.target.value) || null)}
                                className="select"
                            >
                                <option value="">-- Select Student --</option>
                                {students.map(s => (
                                    <option key={s.student_id} value={s.student_id}>
                                        {s.name} ({s.admNo})
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <button type="button" className="btn btn-secondary btn-sm">
                                Download QR
                            </button>
                            <button type="button" className="btn btn-secondary btn-sm">
                                Student
                            </button>
                        </div>
                    </div>

                    {selectedStudent && (
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                            <InfoCard
                                title="Total Paids"
                                value={summary.totalPaids.toLocaleString()}
                                bgColor="bg-accent-50 border-accent-200"
                                textColor="text-accent-800"
                                icon={<RupeeIcon />}
                            />
                            <InfoCard
                                title="Current Due"
                                value={summary.currentDue.toLocaleString()}
                                bgColor="bg-primary-50 border-primary-200"
                                textColor="text-primary-800"
                                icon={<RupeeIcon />}
                            />
                            <InfoCard
                                title="Total Due"
                                value={summary.totalDue.toLocaleString()}
                                bgColor="bg-warning-50 border-warning-200"
                                textColor="text-warning-800"
                                icon={<RupeeIcon />}
                            />
                        </div>
                    )}

                    <div className="min-w-0">
                        <h2 className="section-title">
                            Details{' '}
                            <span className="mt-1 block break-words text-sm font-normal text-neutral-700 sm:ml-3 sm:mt-0 sm:inline">
                                {selectedStudent
                                    ? `Student Name: ${selectedStudent.name} || FatherName: ${selectedStudent.fatherName} || Adm No: ${selectedStudent.admNo} || Phone: ${selectedStudent.fatherPhone}`
                                    : 'Details : N/A'}
                            </span>
                        </h2>
                    </div>

                    <div className="card overflow-hidden">
                        <div className="flex items-center justify-between gap-3 border-b border-neutral-200 px-4 py-2.5">
                            <h2 className="section-title flex items-center gap-2">
                                Installment
                                {filteredInstallments.length > 0 && (
                                    <span className="badge badge-primary">
                                        {filteredInstallments.length}
                                    </span>
                                )}
                            </h2>
                            <button
                                type="button"
                                onClick={fetchPaymentHistory}
                                className="btn btn-secondary btn-sm"
                            >
                                Print / Cancel
                            </button>
                        </div>
                        <div className="max-h-96 overflow-auto">
                            <table className="w-full border-collapse text-sm">
                                <thead>
                                    <tr className="text-xs font-semibold uppercase tracking-wide text-neutral-600">
                                        <th className="sticky top-0 z-10 w-12 border-b border-neutral-200 bg-neutral-50 px-2 py-2"><span className="sr-only">Select</span></th>
                                        <th className="sticky top-0 z-10 w-12 border-b border-neutral-200 bg-neutral-50 px-2 py-2">Sr.</th>
                                        <th className="sticky top-0 z-10 border-b border-neutral-200 bg-neutral-50 px-2 py-2 text-left">Title</th>
                                        <th className="sticky top-0 z-10 border-b border-neutral-200 bg-neutral-50 px-2 py-2 text-left">Details</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {selectedStudent ? (
                                        filteredInstallments.length > 0 ? (
                                            filteredInstallments.map((inst, index) => {
                                                const isPaid = inst.paid;
                                                let isDisabled = false;
                                                if (!isPaid) {
                                                    const previousInSameFeeType = filteredInstallments
                                                        .slice(0, index)
                                                        .filter(p => p.fee_type_id === inst.fee_type_id);
                                                    const allPreviousCleared = previousInSameFeeType
                                                        .every(p => p.paid || selectedIds.includes(p.sr));
                                                    if (!allPreviousCleared) isDisabled = true;
                                                }
                                                return (
                                                    <InstallmentRow
                                                        key={inst.sr}
                                                        installment={inst}
                                                        isSelected={selectedIds.includes(inst.sr)}
                                                        onSelect={handleSelect}
                                                        isDisabled={isDisabled}
                                                    />
                                                );
                                            })
                                        ) : (
                                            <tr>
                                                <td colSpan={4}>
                                                    <EmptyState title="No installments found for this fee type." className="py-8" />
                                                </td>
                                            </tr>
                                        )
                                    ) : (
                                        <tr>
                                            <td colSpan={4}>
                                                <EmptyState title="Please select a student to view installments." className="py-8" />
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>

                {/* Right Column */}
                <div className="min-w-0 space-y-4 xl:col-span-2">
                    <div className="card card-body space-y-3">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                            <h2 className="section-title">
                                Fee Structure{' '}
                                <a href="#" className="text-sm font-normal text-primary-700 hover:underline">
                                    Get Help
                                </a>
                            </h2>
                            <div className="flex min-w-0 items-center">
                                <select
                                    aria-label="Concession"
                                    value={selectedConcession}
                                    onChange={e => setSelectedConcession(e.target.value)}
                                    className="select min-w-0 flex-1 rounded-r-none sm:w-44 sm:flex-none"
                                    disabled={!selectedStudent}
                                >
                                    <option value="0">Select Concession</option>
                                    {concessions
                                        .filter(c => c.show_in_payment)
                                        .map((c, idx) => (
                                            <option key={idx} value={c.title}>{c.title}</option>
                                        ))}
                                </select>
                                <button
                                    type="button"
                                    onClick={handleApplyConcession}
                                    className="btn btn-secondary -ml-px rounded-l-none"
                                    disabled={!selectedStudent}
                                >
                                    Apply
                                </button>
                            </div>
                        </div>
                        <div className="table-wrap">
                            <table className="data-table table-compact table-stack">
                                <thead>
                                    <tr>
                                        <th className="w-10">
                                            <button type="button" aria-label="Add" className="flex h-6 w-6 items-center justify-center rounded border border-neutral-300 bg-white text-sm text-neutral-700 hover:bg-neutral-100">
                                                +
                                            </button>
                                        </th>
                                        <th>Title</th>
                                        <th className="num">Payable</th>
                                        <th className="num">Paid</th>
                                        <th className="num w-28">Paying</th>
                                        <th className="num">Due</th>
                                        <th className="w-28">+ Extra Charge</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {selectedItems.length > 0 ? (
                                        selectedItems.map(item => {
                                            const grossPayable = item.payable;
                                            const paidAlready = item.paidAmount || 0;
                                            const itemConcession = itemConcessions[item.sr] || 0;
                                            const grossNeeded =
                                                item.dueAmount !== undefined && item.dueAmount > 0
                                                    ? item.dueAmount
                                                    : grossPayable - paidAlready;
                                            const netNeeded = Math.max(0, grossNeeded - itemConcession);
                                            const payingVal = itemPayingAmounts[item.sr];
                                            const payingNum =
                                                payingVal === '' || payingVal === undefined
                                                    ? 0
                                                    : Number(payingVal) || 0;
                                            const rowDue = Math.max(0, netNeeded - payingNum);

                                            return (
                                                <tr key={item.sr}>
                                                    <td className="max-sm:!hidden"></td>
                                                    <td data-label="Title" data-primary className="font-medium text-neutral-900">{item.title}</td>
                                                    <td data-label="Payable" className="num">{grossPayable.toFixed(0)}</td>
                                                    <td data-label="Paid" className="num text-neutral-600">{paidAlready.toFixed(0)}</td>
                                                    <td data-label="Paying" className="num">
                                                        <input
                                                            type="number"
                                                            inputMode="decimal"
                                                            aria-label={`Paying amount for ${item.title}`}
                                                            min="0"
                                                            max={netNeeded}
                                                            value={payingVal ?? ''}
                                                            onChange={e => handleItemPayingChange(item.sr, e.target.value)}
                                                            onBlur={() => handleItemPayingBlur(item.sr)}
                                                            className="input input-sm ml-auto w-28 text-right font-semibold sm:w-24"
                                                        />
                                                    </td>
                                                    <td data-label="Due" className="num font-semibold text-danger-600">
                                                        {rowDue.toFixed(0)}
                                                    </td>
                                                    <td className="max-sm:!hidden"></td>
                                                </tr>
                                            );
                                        })
                                    ) : (
                                        <tr>
                                            <td className="h-8 text-center text-neutral-500" colSpan={7}>
                                                Select installments to pay
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                        <div className="space-y-2 pt-2 tabular-nums">
                            <div className="flex items-center justify-between gap-3 text-sm">
                                <span className="text-neutral-600">Amount</span>
                                <span className="font-semibold text-neutral-900">{amount.toLocaleString()}</span>
                            </div>
                            <div className="flex items-center justify-between gap-3 text-sm">
                                <span className="text-neutral-600">Concession</span>
                                <span className="font-semibold text-neutral-900">
                                    {appliedConcession.toLocaleString()}
                                </span>
                            </div>
                            <div className="flex items-center justify-between gap-3 border-t border-neutral-200 pt-2 text-sm font-semibold">
                                <span className="text-neutral-900">Payable(Amount - Concession)</span>
                                <span className="font-semibold text-neutral-900">{payable.toLocaleString()}</span>
                            </div>
                            <div className="flex items-center justify-between gap-3 border-t border-neutral-200 pt-2 text-sm">
                                <span className="text-neutral-600">Paid</span>
                                <span className="font-semibold text-neutral-900">{totalPaying.toLocaleString()}</span>
                            </div>
                            <div className="flex items-center justify-between gap-3 border-t border-neutral-200 pt-2 text-sm font-semibold text-danger-600">
                                <span>Due (Payable - Paid)</span>
                                <span>{due.toLocaleString()}</span>
                            </div>
                        </div>
                    </div>

                    <div className="card card-body space-y-4">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                            <div>
                                <label htmlFor="tf-payment-mode" className="label label-required">Payment Mode</label>
                                <select
                                    id="tf-payment-mode"
                                    value={paymentMode}
                                    onChange={e => setPaymentMode(e.target.value)}
                                    className="select"
                                >
                                    <option>Cash</option>
                                    <option>CardSwap</option>
                                    <option>Online</option>
                                    <option>UPI</option>
                                    <option>Cheque</option>
                                </select>
                            </div>
                            <div>
                                <label htmlFor="tf-payment-date" className="label label-required">Payment Date</label>
                                <input
                                    id="tf-payment-date"
                                    type="date"
                                    value={paymentDate}
                                    //disabled={true}
                                    onChange={e => setPaymentDate(e.target.value)}
                                    className="input"
                                />
                            </div>
                            <div>
                                <label htmlFor="tf-school-receipt-no" className="label">
                                    School Receipt No
                                </label>
                                <input
                                    id="tf-school-receipt-no"
                                    type="text"
                                    value={schoolReceiptNo}
                                    onChange={e => setSchoolReceiptNo(e.target.value)}
                                    disabled={true}
                                    className="input disabled:bg-neutral-100 disabled:text-neutral-500"
                                />
                            </div>
                            <div>
                                <label htmlFor="tf-payment-note" className="label">Payment Note</label>
                                <input
                                    id="tf-payment-note"
                                    type="text"
                                    value={paymentNote}
                                    maxLength={25}
                                    onChange={e => setPaymentNote(e.target.value)}
                                    className="input"
                                />
                            </div>
                            {(paymentMode === 'CardSwap' || paymentMode === 'UPI') && (
                                <>
                                    <div>
                                        <label htmlFor="tf-transaction-id" className="label label-required">
                                            UPI/Card Transaction ID
                                        </label>
                                        <input
                                            id="tf-transaction-id"
                                            type="text"
                                            value={transactionId}
                                            onChange={e => setTransactionId(e.target.value)}
                                            className="input"
                                            placeholder="Enter UPI/Card transaction ID"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="tf-transaction-desc" className="label label-required">
                                            UPI/Card Description
                                        </label>
                                        <input
                                            id="tf-transaction-desc"
                                            type="text"
                                            value={transactionIdDescription}
                                            required
                                            onChange={e => setTransactionIdDescription(e.target.value)}
                                            className="input"
                                            placeholder="Enter UPI/Card description"
                                        />
                                    </div>
                                </>
                            )}
                            {(paymentMode === 'Cheque') && (
                                <>
                                    <div>
                                        <label htmlFor="tf-cheque-no" className="label label-required">Cheque No</label>
                                        <input id="tf-cheque-no" type="text" value={chequeNo} onChange={e => setChequeNo(e.target.value)} required className="input" placeholder="Enter Cheque No" />
                                    </div>
                                    <div>
                                        <label htmlFor="tf-bank-name" className="label label-required">Bank Name</label>
                                        <input id="tf-bank-name" type="text" value={bankName} onChange={e => setBankName(e.target.value)} required className="input" placeholder="Enter Bank Name" />
                                    </div>
                                    <div>
                                        <label htmlFor="tf-cheque-date" className="label label-required">Cheque Date</label>
                                        <input id="tf-cheque-date" type="date" value={chequeDate} onChange={e => setChequeDate(e.target.value)} required className="input" />
                                    </div>
                                </>
                            )}
                        </div>
                        <div className="flex items-start">
                            <input
                                id="keep-details"
                                type="checkbox"
                                className="mt-0.5 h-4 w-4 shrink-0 rounded border-neutral-300 accent-primary-600"
                            />
                            <label htmlFor="keep-details" className="ml-2 block text-sm text-neutral-800">
                                Keep same payment detail for the next fee payment
                            </label>
                        </div>
                        <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:justify-end">
                            <button
                                type="button"
                                onClick={handleTakeFee}
                                className="btn btn-primary btn-lg sm:min-h-[2.5rem]"
                                disabled={!selectedStudent || isCollectingFee}
                            >
                                {isCollectingFee ? 'Processing...' : 'Collect Fee'}
                            </button>
                            <button
                                type="button"
                                onClick={handleReset}
                                className="btn btn-secondary"
                            >
                                Reset
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {showHistory && (
                <div className="modal-overlay">
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="takefee-history-title"
                        className="modal-panel modal-panel-lg"
                    >
                        <div className="modal-header">
                            <h2 id="takefee-history-title" className="modal-title break-words">
                                Payment History - {selectedStudent?.name} ({localStorage.getItem('academicYear')})
                            </h2>
                            <button
                                type="button"
                                onClick={() => setShowHistory(false)}
                                className="btn-icon -mr-1.5 -mt-1"
                                aria-label="Close payment history"
                            >
                                <span aria-hidden="true">✕</span>
                            </button>
                        </div>
                        {/* ────────────────────────────────────────────────────────── */}

                        <div className="modal-body space-y-3">
                            <label className="flex min-h-[2.25rem] w-fit cursor-pointer items-center gap-2 text-sm text-neutral-800">
                                <input
                                    type="checkbox"
                                    checked={showCancelled}
                                    onChange={e => setShowCancelled(e.target.checked)}
                                    className="h-4 w-4 rounded border-neutral-300 accent-primary-600"
                                />
                                <span>Show Cancelled</span>
                            </label>

                            <div className="table-wrap">
                                <table className="data-table table-stack">
                                    <thead>
                                        <tr>
                                            <th>Receipt No</th>
                                            <th>Academic Year</th>
                                            <th>Date</th>
                                            <th>Title</th>
                                            <th className="num">Amount</th>
                                            <th className="num">Concession</th>
                                            <th>Mode</th>
                                            <th>Status</th>
                                            <th className="actions">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {Object.values(
                                            paymentHistory.reduce((acc: any, curr) => {
                                                if (!acc[curr.receipt_no]) acc[curr.receipt_no] = [];
                                                acc[curr.receipt_no].push(curr);
                                                return acc;
                                            }, {})
                                        ).map((group: any) => {
                                            const first = group[0];

                                            const enrichedGroup = group.map((p: any) => {
                                                const match = installments.find(
                                                    i => i.title === p.installment || i.title === `${p.installment} Fee`
                                                );
                                                return { ...p, sr: match ? match.sr : 0 };
                                            });

                                            const groupedDetails = groupInstallments(enrichedGroup);
                                            const totalAmount = group.reduce(
                                                (sum: number, p: any) => sum + parseFloat(p.amount_paid),
                                                0
                                            );
                                            const totalConcession = group.reduce(
                                                (sum: number, p: any) => sum + parseFloat(p.concession_amount),
                                                0
                                            );

                                            const isCancelled = first.status === 'I';

                                            return (
                                                <tr
                                                    key={first.receipt_no}
                                                    className={`align-top ${isCancelled ? 'bg-danger-50' : ''}`}
                                                >
                                                    <td data-label="Receipt No" data-primary>{first.receipt_no}</td>
                                                    <td data-label="Academic Year">{first.academic_year}</td>
                                                    <td data-label="Date" className="whitespace-nowrap">{first.payment_date}</td>
                                                    <td data-label="Title">
                                                        <div className="space-y-1">
                                                            {groupedDetails.map((g: any, i: number) => (
                                                                <div key={i} className="font-medium">{g.title}</div>
                                                            ))}
                                                        </div>
                                                    </td>
                                                    <td data-label="Amount" className="num whitespace-nowrap">₹{totalAmount.toLocaleString('en-IN')}</td>
                                                    <td data-label="Concession" className="num whitespace-nowrap">
                                                        ₹{totalConcession.toLocaleString('en-IN')}
                                                    </td>
                                                    <td data-label="Mode">{first.mode}</td>
                                                    <td data-label="Status">
                                                        {isCancelled ? (
                                                            <div>
                                                                <span className="badge badge-danger badge-dot">Cancelled</span>
                                                                {first.cancel_reason && (
                                                                    <div className="mt-0.5 text-xs text-neutral-500">
                                                                        {first.cancel_reason}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        ) : (
                                                            <span className="badge badge-success badge-dot">Active</span>
                                                        )}
                                                    </td>
                                                    <td className="actions">
                                                        <div className="flex justify-end gap-2">
                                                            {/* Print – visible to everyone */}
                                                            <button
                                                                type="button"
                                                                onClick={() => handlePrintHistoryReceipt(first.receipt_no)}
                                                                title="Print Receipt"
                                                                aria-label={`Print Receipt ${first.receipt_no}`}
                                                                className="btn btn-secondary btn-sm px-2"
                                                            >
                                                                <PrinterIcon className="w-5 h-5" />
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                        {paymentHistory.length === 0 && (
                                            <tr>
                                                <td colSpan={9}>
                                                    <EmptyState title="No payments found." className="py-8" />
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                        <div className="modal-footer">
                            <button
                                type="button"
                                onClick={() => setShowHistory(false)}
                                className="btn btn-secondary"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Rendered after the history dialog so a receipt opened from it appears on top. */}
            {showReceipt && receiptData && (
                <FeeReceipt onClose={handleCloseReceipt} receiptData={receiptData} />
            )}
        </div>
    );
};

export default TakeFee;