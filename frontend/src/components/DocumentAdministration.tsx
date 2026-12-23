import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import { canWrite } from '../utils/permissions';
import { PencilIcon, TrashIcon } from './icons';
import { SetupIcon } from './icons';
import { auth } from '../api';
import { EmptyState, LoadingState } from '../ui';

interface DocumentType {
    id: number;
    code: string;
    name: string;
    description: string;
    is_active: boolean;
}

const DocumentAdministration: React.FC = () => {
    const [documentTypes, setDocumentTypes] = useState<DocumentType[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [successMessage, setSuccessMessage] = useState('');
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

    // ── Access control ────────────────────────────────────────────
    const isAdminAllBranches = useMemo(() => {
        const user = JSON.parse(localStorage.getItem('user') || '{}');
        const currentBranch = (localStorage.getItem('currentBranch') || '').trim();
        const isAdmin = canWrite(user, 'setup.school-setup.setup-school');
        const isAllBranches = currentBranch === '' || currentBranch === 'All' || currentBranch === 'All Branches';
        return isAdmin && isAllBranches;
    }, []);

    const [editingDocType, setEditingDocType] = useState<DocumentType | null>(null);
    const [formData, setFormData] = useState({
        code: '',
        name: '',
        description: '',
        is_active: true
    });

    const API_URL = import.meta.env.VITE_API_URL;

        if (!API_URL) {
        throw new Error("VITE_API_URL is not defined");
        }

    useEffect(() => {
        fetchDocumentTypes();
    }, []);

    const fetchDocumentTypes = async () => {
        setLoading(true);
        try {
            const token = auth.getToken();
            const response = await axios.get(`${API_URL}/documents/types`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            setDocumentTypes(response.data);
            setError('');
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to fetch document types');
        } finally {
            setLoading(false);
        }
    };

    const handleEdit = (docType: DocumentType) => {
        setEditingDocType(docType);
        setFormData({
            code: docType.code,
            name: docType.name,
            description: docType.description,
            is_active: docType.is_active
        });
    };

    const handleReset = () => {
        setEditingDocType(null);
        setFormData({ code: '', name: '', description: '', is_active: true });
        setError('');
        setSuccessMessage('');
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError('');
        setSuccessMessage('');

        try {
            const token = auth.getToken();
            const headers = { Authorization: `Bearer ${token}` };

            if (editingDocType) {
                await axios.put(`${API_URL}/documents/types/${editingDocType.id}`, formData, { headers });
                setSuccessMessage('Document type updated successfully.');
            } else {
                await axios.post(`${API_URL}/documents/types`, formData, { headers });
                setSuccessMessage('Document type created successfully.');
            }

            fetchDocumentTypes();
            handleReset();
            setTimeout(() => setSuccessMessage(''), 4000);

        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to save document type');
        } finally {
            setLoading(false);
        }
    };

    const filteredTypes = documentTypes.filter((t) => {
    const matchesSearch =
        t.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        t.code.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesStatus =
        statusFilter === 'all'
            ? true
            : statusFilter === 'active'
                ? t.is_active
                : !t.is_active;

    return matchesSearch && matchesStatus;
    });

    return (
        <div className="space-y-4">

            {/* Header */}
            <div className="page-header">
                <div className="flex min-w-0 items-center gap-3">
                    <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700 sm:flex" aria-hidden="true">
                        <SetupIcon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                        <h2 className="page-title">Add Document Category</h2>
                        <p className="page-subtitle">Manage allowed document categories for the institution</p>
                    </div>
                </div>
            </div>

            {/* Main Content: Two Columns */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">

                {/* LEFT: Add / Edit Form — Admin @ All Branches only */}
                <div className="lg:col-span-2">
                    {isAdminAllBranches ? (
                        <div className="card">
                            <div className="card-header">
                                <h3 className="section-title">
                                    {editingDocType ? '✏️ Edit Document Category' : '➕ Add Document Category'}
                                </h3>
                            </div>

                            <form onSubmit={handleSubmit} className="card-body space-y-4">

                                {error && (
                                    <div role="alert" className="alert alert-danger">
                                        {error}
                                    </div>
                                )}
                                {successMessage && (
                                    <div role="status" className="alert alert-success">
                                        {successMessage}
                                    </div>
                                )}

                                {/* Document Name */}
                                <div>
                                    <label htmlFor="doc-type-name" className="label label-required">
                                        Document Name
                                    </label>
                                    <input
                                        id="doc-type-name"
                                        type="text"
                                        required
                                        className="input"
                                        placeholder="e.g. Aadhaar Card"
                                        value={formData.name}
                                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                    />
                                </div>

                                {/* Document Code */}
                                <div>
                                    <label htmlFor="doc-type-code" className="label label-required">
                                        Document Code
                                    </label>
                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                                        <input
                                            id="doc-type-code"
                                            type="text"
                                            required
                                            disabled={!!editingDocType}
                                            autoCapitalize="characters"
                                            className={`input min-w-[10rem] flex-1 ${editingDocType ? 'cursor-not-allowed bg-neutral-100 text-neutral-500' : ''}`}
                                            placeholder="e.g. AADHAAR"
                                            value={formData.code}
                                            onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                                        />
                                        <label className="flex min-h-[2.5rem] cursor-pointer items-center gap-2 whitespace-nowrap text-sm text-neutral-700">
                                            <input
                                                type="checkbox"
                                                className="h-4 w-4 accent-primary-600"
                                                checked={formData.is_active}
                                                onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                                            />
                                            Is Active
                                        </label>
                                    </div>
                                    {!editingDocType && (
                                        <p className="field-hint">Unique code. Cannot be changed later. E.g. AADHAAR, TC</p>
                                    )}
                                </div>

                                {/* Description */}
                                <div>
                                    <label htmlFor="doc-type-description" className="label">Description</label>
                                    <textarea
                                        id="doc-type-description"
                                        rows={3}
                                        className="textarea resize-none"
                                        placeholder="Document Description"
                                        value={formData.description}
                                        onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                                    />
                                </div>

                                {/* Buttons */}
                                <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                                    <button
                                        type="submit"
                                        disabled={loading}
                                        className="btn btn-primary w-full sm:w-auto"
                                    >
                                        {loading ? 'Saving...' : 'Save'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleReset}
                                        className="btn btn-secondary w-full sm:w-auto"
                                    >
                                        Reset
                                    </button>
                                </div>
                            </form>
                        </div>
                    ) : (
                        <div className="card flex h-full min-h-[200px] flex-col items-center justify-center border-warning-200 p-6 text-center">
                            <div className="mb-3 text-3xl" aria-hidden="true">🔒</div>
                            <h3 className="mb-1 text-sm font-semibold text-neutral-800">Access Restricted</h3>
                            <p className="text-sm text-neutral-500">
                                Only <span className="font-medium text-warning-700">Admins</span> at{' '}
                                <span className="font-medium text-warning-700">All Branches</span> level can
                                add or edit document categories.
                            </p>
                        </div>
                    )}
                </div>

                {/* RIGHT: Document Categories Table */}
                <div className="min-w-0 lg:col-span-3">
                    <div className="card overflow-hidden">
                        <div className="card-header">
                            <div className="flex items-center gap-3">
                                <h3 className="section-title">📋 Document categories</h3>
                                <span className="badge badge-primary">
                                    Total: {filteredTypes.length}
                                </span>
                            </div>
                            <div className="flex items-center gap-2">
                                <input
                                    type="search"
                                    placeholder="Category name"
                                    aria-label="Search category name"
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                    className="input min-w-0 flex-1 sm:w-40 sm:flex-none"
                                />
                                <select
                                    value={statusFilter}
                                    aria-label="Filter by status"
                                    onChange={(e) =>
                                        setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')
                                    }
                                    className="select w-auto shrink-0"
                                >
                                    <option value="all">All Type</option>
                                    <option value="active">Active</option>
                                    <option value="inactive">Inactive</option>
                                </select>
                                <button
                                    onClick={fetchDocumentTypes}
                                    className="btn btn-secondary shrink-0 px-2.5"
                                    title="Refresh"
                                    aria-label="Refresh"
                                >
                                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                                    </svg>
                                </button>
                            </div>
                        </div>

                        <div className="p-3 sm:p-0">
                            <div className="table-wrap sm:rounded-none sm:border-0">
                                <table className="data-table table-stack">
                                    <thead>
                                        <tr>
                                            <th>Document category</th>
                                            <th>Code</th>
                                            <th>Type</th>
                                            <th className="actions">Edit | Delete</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {loading && filteredTypes.length === 0 ? (
                                            <tr>
                                                <td colSpan={4}>
                                                    <LoadingState label="Loading..." />
                                                </td>
                                            </tr>
                                        ) : filteredTypes.length === 0 ? (
                                            <tr>
                                                <td colSpan={4}>
                                                    <EmptyState title="No category" />
                                                </td>
                                            </tr>
                                        ) : (
                                            filteredTypes.map((type) => (
                                                <tr key={type.id}>
                                                    <td data-label="Document category" data-primary className="font-medium text-neutral-900">
                                                        {type.name}
                                                    </td>
                                                    <td data-label="Code">
                                                        <span className="inline-flex items-center rounded border border-neutral-200 bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700">
                                                            {type.code}
                                                        </span>
                                                    </td>
                                                    <td data-label="Type">
                                                        {type.is_active ? (
                                                            <span className="badge badge-success badge-dot">
                                                                Active
                                                            </span>
                                                        ) : (
                                                            <span className="badge badge-danger badge-dot">
                                                                Inactive
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="actions">
                                                        {isAdminAllBranches ? (
                                                            <>
                                                                <button
                                                                    onClick={() => handleEdit(type)}
                                                                    className="btn-icon mr-1 text-primary-600"
                                                                    title="Edit"
                                                                    aria-label={`Edit ${type.name}`}
                                                                >
                                                                    <PencilIcon className="h-4 w-4" />
                                                                </button>
                                                                <button
                                                                    className="btn-icon text-danger-600 hover:bg-danger-50 hover:text-danger-700"
                                                                    title="Delete (Deactivate)"
                                                                    aria-label={`Delete (deactivate) ${type.name}`}
                                                                    onClick={() => {
                                                                        handleEdit(type);
                                                                        setFormData(prev => ({ ...prev, is_active: false }));
                                                                    }}
                                                                >
                                                                    <TrashIcon className="h-4 w-4" />
                                                                </button>
                                                            </>
                                                        ) : (
                                                            <span className="text-xs italic text-neutral-400">View only</span>
                                                        )}
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                </div>

            </div>
        </div>
    );
};

export default DocumentAdministration;
