import React, { useState, useEffect } from 'react';
import api from '../api';
import { Student } from '../types';
import { EmptyState, LoadingState, confirmDialog, notify } from '../ui';

interface DemoteStudentsProps {
    onBack?: () => void;
}

const DemoteStudents: React.FC<DemoteStudentsProps> = ({ onBack }) => {
    const [sourceYear, setSourceYear] = useState('');
    const [restoreYear, setRestoreYear] = useState('');
    const [years, setYears] = useState<string[]>([]);

    const [promotedStudents, setPromotedStudents] = useState<Student[]>([]);
    const [selectedIds, setSelectedIds] = useState<number[]>([]);
    const [loading, setLoading] = useState(false);
    const [processing, setProcessing] = useState(false);
    const [search, setSearch] = useState('');

    const getStartYear = (yearStr: string): number => {
        const match = yearStr.match(/^(\d{4})/);
        return match ? parseInt(match[1], 10) : 0;
    };

    const sortedYears = [...years].sort((a, b) => getStartYear(b) - getStartYear(a));

    const getPreviousYears = (): string[] => {
        if (!sourceYear) return [];
        const sourceStart = getStartYear(sourceYear);
        return sortedYears.filter(y => getStartYear(y) < sourceStart);
    };

    useEffect(() => {
        api.get('/org/academic-years').then(res => {
            const y = res.data.academic_years?.map((item: any) => item.name) || [];
            setYears(y);
        });
    }, []);

    // ── KEY FIX: Fetch students whose Student.academic_year == sourceYear ──
    // These are students currently POINTING to sourceYear (promoted INTO it)
    useEffect(() => {
        if (!sourceYear) { setPromotedStudents([]); return; }
        setLoading(true);
        setSelectedIds([]);
        const branch = localStorage.getItem('currentBranch') || 'All';

        // Fetch students currently in sourceYear
        // Using X-Academic-Year header so backend returns students
        // whose academic_year matches OR have academic record in that year
        api.get('/students', {
            params: { branch, include_inactive: 'false' },
            headers: { 'X-Academic-Year': sourceYear }
        })
            .then(res => {
                const all: Student[] = res.data.students || [];
                // Filter: students whose CURRENT academic_year is sourceYear
                // AND who have a record showing they were promoted INTO this year
                // (i.e., they have an academic record in a PREVIOUS year with is_promoted=true)
                //
                // Since the backend returns is_promoted from the sourceYear record:
                // - is_promoted=false in sourceYear means student is CURRENTLY here
                //   (they haven't been promoted OUT yet)
                // - is_promoted=true in sourceYear means student LEFT this year
                //
                // We want students who are CURRENTLY in sourceYear (is_promoted=false or undefined)
                // AND whose academic_year on the Student record == sourceYear
                const currentStudents = all.filter(s => {
                    // Student is currently in this year
                    const isCurrentlyHere = s.academic_year === sourceYear;
                    // Student was NOT promoted OUT of this year
                    // (is_promoted in the response refers to the sourceYear record)
                    const notPromotedOut = s.is_promoted !== true;
                    return isCurrentlyHere && notPromotedOut;
                });
                setPromotedStudents(currentStudents);
            })
            .catch(err => {
                console.error(err);
                notify('Failed to load students: ' + (err.response?.data?.error || err.message), 'error');
            })
            .finally(() => setLoading(false));
    }, [sourceYear]);

    // Auto-select immediate previous year
    useEffect(() => {
        if (!sourceYear) { setRestoreYear(''); return; }
        const prevYears = getPreviousYears();
        if (prevYears.length > 0) {
            setRestoreYear(prevYears[0]);
        } else {
            setRestoreYear('');
        }
    }, [sourceYear, years]);

    const filtered = promotedStudents.filter(s => {
        if (!search) return true;
        const q = search.toLowerCase();
        return (
            (s.admNo || '').toLowerCase().includes(q) ||
            (s.enrollment_no || '').toLowerCase().includes(q) ||
            (s.first_name || s.name || '').toLowerCase().includes(q) ||
            (s.last_name || '').toLowerCase().includes(q)
        );
    });

    const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.checked) {
            setSelectedIds(filtered.map(s => s.student_id!).filter(Boolean));
        } else {
            setSelectedIds([]);
        }
    };

    const toggleOne = (id: number) => {
        setSelectedIds(prev =>
            prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
        );
    };

    const handleDemote = async () => {
        if (!sourceYear) { notify('Select the year to demote FROM.', 'warning'); return; }
        if (!restoreYear) { notify('Select the year to demote BACK TO.', 'warning'); return; }
        if (sourceYear === restoreYear) { notify('Both years cannot be the same.', 'warning'); return; }
        if (selectedIds.length === 0) { notify('Select at least one student to demote.', 'warning'); return; }

        // Validate direction: sourceYear must be AFTER restoreYear
        if (getStartYear(sourceYear) <= getStartYear(restoreYear)) {
            notify(
                `Invalid direction!\n\n` +
                `"Demote FROM" (${sourceYear}) must be a LATER year than "Demote TO" (${restoreYear}).\n\n` +
                `Example: Demote FROM 2027-2028 → TO 2026-2027`,
                'warning'
            );
            return;
        }

        const confirmed = await confirmDialog(
            `⚠️ DEMOTION CONFIRMATION\n\n` +
            `You are about to demote ${selectedIds.length} student(s):\n` +
            `  From: ${sourceYear}  →  Back to: ${restoreYear}\n\n` +
            `What will happen:\n` +
            `• Students will be moved from ${sourceYear} back to ${restoreYear}\n` +
            `• Fee structures in ${sourceYear} will be deactivated\n` +
            `• Collected payments are PRESERVED (audit trail)\n` +
            `• Attendance & marks remain in history\n\n` +
            `This reverses a mistaken promotion.\n` +
            `Are you sure?`
        );
        if (!confirmed) return;

        setProcessing(true);
        try {
            const res = await api.post('/students/demote-bulk', {
                student_ids: selectedIds,
                source_year: sourceYear,    // e.g., 2027-2028 (remove from here)
                restore_year: restoreYear,  // e.g., 2026-2027 (put back here)
            });

            const { success_count, errors } = res.data;
            let msg = `✅ ${success_count} student(s) successfully demoted from ${sourceYear} back to ${restoreYear}.`;
            if (errors?.length) {
                msg += `\n\n⚠️ Warnings / Errors:\n${errors.slice(0, 5).join('\n')}`;
            }
            notify(msg, errors?.length ? 'warning' : 'success');
            setSelectedIds([]);
            setPromotedStudents(prev => prev.filter(s => !selectedIds.includes(s.student_id!)));
        } catch (err: any) {
            const msg = err.response?.data?.error || err.message;
            notify('❌ Demotion failed: ' + msg, 'error');
        } finally {
            setProcessing(false);
        }
    };

    const previousYears = getPreviousYears();

    return (
        <div className="space-y-4">
            {/* ── Header ── */}
            <div className="page-header mb-0 sm:mb-0">
                <div className="min-w-0">
                    <h2 className="text-lg font-semibold text-neutral-900">De-promote Students</h2>
                    <p className="page-subtitle">
                        Correction tool — reverses a mistaken promotion. Financial records are preserved.
                    </p>
                </div>
                {onBack && (
                    <button type="button" onClick={onBack} className="btn btn-secondary w-full sm:w-auto">
                        ← Back
                    </button>
                )}
            </div>

            {/* ── ERP Info Banner ── */}
            <div className="alert alert-warning">
                <span aria-hidden="true">ℹ️</span>
                <div className="min-w-0">
                    <strong>ERP Rule — No Financial Data is Deleted:</strong> De-promotion deactivates fee
                    structures in the promoted year and moves the student back to the previous year.
                    All collected payments, attendance, and marks remain for audit.
                </div>
            </div>

            {/* ── Year Selectors ── */}
            <div className="card card-body">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* STEP 1: The LATER year (where students were wrongly promoted TO) */}
                    <div>
                        <label htmlFor="demote-source-year" className="label">
                            ① Demote FROM (Current Year — Students Are Here Now)
                        </label>
                        <select
                            id="demote-source-year"
                            value={sourceYear}
                            onChange={e => { setSourceYear(e.target.value); setRestoreYear(''); }}
                            className="select"
                        >
                            <option value="">— Select Year —</option>
                            {sortedYears.map(y => <option key={y} value={y}>{y}</option>)}
                        </select>
                        <p className="field-hint">
                            e.g., <strong>2027-2028</strong> — the year students were mistakenly promoted to
                        </p>
                    </div>

                    {/* STEP 2: The EARLIER year (where students should go back) */}
                    <div>
                        <label htmlFor="demote-restore-year" className="label">
                            ② Demote BACK TO (Previous Year — Send Them Back Here)
                        </label>
                        <select
                            id="demote-restore-year"
                            value={restoreYear}
                            onChange={e => setRestoreYear(e.target.value)}
                            className="select"
                            disabled={!sourceYear}
                        >
                            <option value="">— Select Year —</option>
                            {previousYears.map(y => (
                                <option key={y} value={y}>{y}</option>
                            ))}
                        </select>
                        <p className="field-hint">
                            {sourceYear
                                ? <>Only shows years <strong>before</strong> {sourceYear}</>
                                : 'Select "Demote FROM" year first'
                            }
                        </p>
                        {sourceYear && previousYears.length === 0 && (
                            <p className="mt-1 text-xs font-medium text-warning-700">
                                ⚠️ No previous years found before {sourceYear}
                            </p>
                        )}
                    </div>
                </div>

                {sourceYear && restoreYear && (
                    <div className="mt-4 rounded-lg bg-neutral-50 p-3 text-center">
                        <div className="text-sm font-medium text-neutral-700 flex items-center justify-center gap-2 flex-wrap">
                            <span className="badge badge-danger text-sm">{sourceYear}</span>
                            <span className="text-neutral-400" aria-hidden="true">→</span>
                            <span className="text-xs font-semibold text-neutral-500">DEMOTE BACK TO</span>
                            <span className="text-neutral-400" aria-hidden="true">→</span>
                            <span className="badge badge-success text-sm">{restoreYear}</span>
                        </div>
                        <p className="text-xs text-neutral-500 mt-1">
                            Students currently in {sourceYear} will be moved back to {restoreYear}
                        </p>
                    </div>
                )}
            </div>

            {/* ── Student Table ── */}
            {sourceYear && (
                <div className="card overflow-hidden">
                    <div className="flex flex-col gap-2 border-b border-neutral-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-neutral-900">
                                Students currently in <strong>{sourceYear}</strong>
                            </span>
                            <span className="badge badge-neutral">
                                {promotedStudents.length} found
                            </span>
                        </div>
                        <input
                            aria-label="Search students"
                            placeholder="Search by name or adm no..."
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            className="input w-full sm:w-56"
                        />
                    </div>

                    <div className="overflow-auto max-h-[50vh] bg-neutral-50 p-2 sm:bg-white sm:p-0">
                        {loading ? (
                            <LoadingState label="Loading students..." />
                        ) : filtered.length === 0 ? (
                            <EmptyState
                                title={promotedStudents.length === 0
                                    ? `No students found currently in ${sourceYear}.`
                                    : 'No students match your search.'
                                }
                            />
                        ) : (
                            <table className="data-table table-stack table-sticky">
                                <thead>
                                    <tr>
                                        <th className="w-10 text-center">
                                            <input
                                                type="checkbox"
                                                aria-label="Select all students"
                                                //checked={filtered.length > 0 && selectedIds.length === filtered.length}
                                                checked={filtered.length > 0 && filtered.every(s => selectedIds.includes(s.student_id!))}
                                                onChange={handleSelectAll}
                                            />
                                        </th>
                                        <th>Adm No</th>
                                        <th>Student Name</th>
                                        <th>Class</th>
                                        <th>Section</th>
                                        <th>Branch</th>
                                        <th className="text-center">Current Year</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filtered.map(s => (
                                        <tr
                                            key={s.student_id}
                                            className={`cursor-pointer ${selectedIds.includes(s.student_id!) ? 'bg-primary-50' : ''}`}
                                            onClick={() => toggleOne(s.student_id!)}
                                        >
                                            <td data-label="Select" className="sm:text-center">
                                                <input
                                                    type="checkbox"
                                                    aria-label={`Select ${s.first_name || s.name} ${s.last_name || ''}`}
                                                    checked={selectedIds.includes(s.student_id!)}
                                                    onChange={() => toggleOne(s.student_id!)}
                                                    onClick={e => e.stopPropagation()}
                                                />
                                            </td>
                                            <td data-label="Adm No">{s.admNo}</td>
                                            <td data-label="Student Name" className="font-medium">
                                                {s.first_name || s.name} {s.last_name || ''}
                                            </td>
                                            <td data-label="Class">{s.class}</td>
                                            <td data-label="Section">{s.section}</td>
                                            <td data-label="Branch" className="text-neutral-500">{s.branch}</td>
                                            <td data-label="Current Year" className="sm:text-center">
                                                <span className="badge badge-primary">
                                                    {sourceYear}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </div>

                    {/* Select-all for the phone card layout, where the table header is hidden */}
                    {!loading && filtered.length > 0 && (
                        <label className="flex items-center gap-2 border-t border-neutral-200 px-4 py-2.5 text-sm text-neutral-700 sm:hidden">
                            <input
                                type="checkbox"
                                checked={filtered.length > 0 && filtered.every(s => selectedIds.includes(s.student_id!))}
                                onChange={handleSelectAll}
                            />
                            Select all
                        </label>
                    )}

                    {/* Footer action */}
                    <div className="flex flex-col gap-2 border-t border-neutral-200 bg-neutral-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                        <span className="text-sm text-neutral-600">
                            {selectedIds.length} student(s) selected
                        </span>
                        <button
                            type="button"
                            onClick={handleDemote}
                            disabled={selectedIds.length === 0 || !restoreYear || processing}
                            className="btn btn-danger h-auto w-full whitespace-normal py-2 sm:w-auto"
                        >
                            {processing
                                ? '⏳ Processing...'
                                : `⬇ Demote ${selectedIds.length > 0 ? `(${selectedIds.length})` : ''} back to ${restoreYear || '...'}`
                            }
                        </button>
                    </div>
                </div>
            )}

            {!sourceYear && (
                <div className="card">
                    <EmptyState
                        title={<>Select the <strong>Demote FROM</strong> year to see students currently there.</>}
                        description={<>
                            Example: Students were promoted from <strong>2026-2027</strong> → <strong>2027-2028</strong><br />
                            To reverse: Select <strong>2027-2028</strong> as "Demote FROM" → <strong>2026-2027</strong> as "Demote BACK TO"
                        </>}
                    />
                </div>
            )}
        </div>
    );
};

export default DemoteStudents;