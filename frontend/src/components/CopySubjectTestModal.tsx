import React, { useEffect, useState } from "react";
import api from "../api";
import { EmptyState, LoadingState, Modal, confirmDialog, notify } from "../ui";

interface CopySubjectTestModalProps {
    isOpen: boolean;
    onClose: () => void;
    sourceClassTestId: number | null;
    currentAcademicYear: string;
    currentBranch: string; // Branch ID or 'All'
    currentClass: string; // Class ID
    currentTest: string; // Test ID
} 
  
interface Option {
    id: string | number;
    label: string;
}

export default function CopySubjectTestModal({
    isOpen,
    onClose,
    sourceClassTestId,
    currentAcademicYear,
    currentBranch,
    currentClass,
    currentTest
}: CopySubjectTestModalProps) {
    const [copyMode, setCopyMode] = useState<"test_to_test" | "class_to_class" | "branch_to_branch">("test_to_test");
    const [options, setOptions] = useState<Option[]>([]);
    const [selectedTargets, setSelectedTargets] = useState<(string | number)[]>([]);
    const [loading, setLoading] = useState(false);
    const [copying, setCopying] = useState(false);

    useEffect(() => {
        if (isOpen) {
            fetchOptions();
            setSelectedTargets([]);
        }
    }, [isOpen, copyMode]);

    const fetchOptions = async () => {
        setLoading(true);
        try {
            let data: Option[] = [];

            if (copyMode === "test_to_test") {
                // Fetch Tests for current context
                const res = await api.get("/test-types", {
                    params: { academic_year: currentAcademicYear }
                });
                // Filter out current test
                data = res.data
                    .filter((t: any) => String(t.id) !== String(currentTest))
                    .map((t: any) => ({
                        id: t.id,
                        label: t.test_name
                    }));
            } else if (copyMode === "class_to_class") {
                // Fetch Classes
                // Note: API for classes usually returns all, we might filter if needed but generally all classes are valid targets
                const res = await api.get("/classes", {
                    headers: { "X-Academic-Year": currentAcademicYear }
                });
                data = res.data.classes
                    .filter((c: any) => String(c.id) !== String(currentClass))
                    .map((c: any) => ({
                        id: c.id,
                        label: c.class_name
                    }));

            } else if (copyMode === "branch_to_branch") {
                // Fetch Branches
                const res = await api.get("/branches");
                data = res.data.branches
                    .filter((b: any) => String(b.id) !== String(currentBranch))
                    .map((b: any) => ({
                        id: b.id,
                        label: b.branch_name
                    }));
            }

            setOptions(data);
        } catch (err) {
            console.error("Failed to fetch copy targets", err);
            notify("Failed to load target options", "error");
        } finally {
            setLoading(false);
        }
    };

    const handleToggle = (id: string | number) => {
        setSelectedTargets(prev =>
            prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
        );
    };

    const handleCopy = async () => {
        if (!sourceClassTestId) return;
        if (selectedTargets.length === 0) {
            notify("Please select at least one target.", "warning");
            return;
        }

        if (!(await confirmDialog(`Are you sure you want to copy assignments to ${selectedTargets.length} targets? Existing assignments will be overwritten.`))) {
            return;
        }

        setCopying(true);
        try {
            await api.post("/class-test-subjects/copy", {
                source_class_test_id: sourceClassTestId,
                copy_mode: copyMode,
                target_ids: selectedTargets,
                current_academic_year: currentAcademicYear,
                current_branch: currentBranch,
                current_class: currentClass,
                current_test: currentTest
            });
            notify("Copy successful!", "success");
            onClose();
        } catch (err: any) {
            notify(err.response?.data?.error || "Copy failed", "error");
        } finally {
            setCopying(false);
        }
    };

    if (!isOpen) return null;

    return (
        <Modal
            open={isOpen}
            onClose={onClose}
            title="Copy Assignments"
            footer={
                <>
                    <button
                        onClick={onClose}
                        className="btn btn-secondary"
                    >
                        Cancel
                    </button>
                    <button
                        onClick={handleCopy}
                        disabled={copying || selectedTargets.length === 0}
                        className="btn btn-primary"
                    >
                        {copying ? "Copying..." : "Copy"}
                    </button>
                </>
            }
        >
            <div className="space-y-4">
                {/* Mode Selection */}
                <div>
                    <label htmlFor="copy-subject-test-mode" className="label">Copy Mode</label>
                    <select
                        id="copy-subject-test-mode"
                        className="select"
                        value={copyMode}
                        onChange={(e: any) => setCopyMode(e.target.value)}
                    >
                        <option value="test_to_test">Test to Test (Same Class/Branch)</option>
                        <option value="class_to_class">Class to Class (Same Test/Branch)</option>
                        <option value="branch_to_branch">Branch to Branch (Same Test/Class)</option>
                    </select>
                </div>

                {/* Target Selection */}
                <div className="rounded-lg border border-neutral-200">
                    {loading ? (
                        <LoadingState label="Loading targets..." className="py-8" />
                    ) : options.length === 0 ? (
                        <EmptyState title="No targets found." className="py-8" />
                    ) : (
                        <div className="divide-y divide-neutral-100">
                            <label className="flex min-h-[2.75rem] cursor-pointer items-center gap-3 bg-neutral-50 px-3 py-2">
                                <input
                                    type="checkbox"
                                    className="h-4 w-4 shrink-0 accent-primary-600"
                                    checked={selectedTargets.length === options.length}
                                    onChange={(e) => {
                                        if (e.target.checked) setSelectedTargets(options.map(o => o.id));
                                        else setSelectedTargets([]);
                                    }}
                                />
                                <span className="text-sm font-semibold text-neutral-900">Select All</span>
                            </label>
                            {options.map(opt => (
                                <label key={opt.id} className="flex min-h-[2.75rem] cursor-pointer items-center gap-3 px-3 py-2 hover:bg-neutral-50">
                                    <input
                                        type="checkbox"
                                        className="h-4 w-4 shrink-0 accent-primary-600"
                                        checked={selectedTargets.includes(opt.id)}
                                        onChange={() => handleToggle(opt.id)}
                                    />
                                    <span className="min-w-0 break-words text-sm text-neutral-800">{opt.label}</span>
                                </label>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </Modal>
    );
}
