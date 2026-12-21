import React, { useState, useEffect, useRef } from 'react';
import api from '../../api';
import { Badge, EmptyState, LoadingState, Modal, notify } from '../../ui';

interface DocumentType {
    id: number;
    code: string;
    name: string;
    is_required: boolean;
    allowed_extensions: string;
    max_file_size: number;
    requires_document_number: boolean;
    requires_expiry: boolean;
}

interface StaffDocument {
    id: number;
    document_type_id: number;
    document_type_name: string;
    document_no: string | null;
    issue_date: string | null;
    expiry_date: string | null;
    notes: string | null;
    file_name: string;
    uploaded_at: string;
    is_verified: boolean;
}

interface Props {
    staffId: number;
    mode: 'view' | 'edit';
}

export const StaffDocuments: React.FC<Props> = ({ staffId, mode }) => {
    const [types, setTypes] = useState<DocumentType[]>([]);
    const [documents, setDocuments] = useState<StaffDocument[]>([]);
    const [loading, setLoading] = useState(true);
    
    // Upload state
    const [uploadingTypeId, setUploadingTypeId] = useState<number | null>(null);
    const [uploadError, setUploadError] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    // Meta state for the upload
    const [metaForm, setMetaForm] = useState({
        document_no: '',
        issue_date: '',
        expiry_date: '',
        notes: ''
    });
    const [selectedFile, setSelectedFile] = useState<File | null>(null);

    const fetchDocuments = async () => {
        try {
            const typesRes = await api.get('/hr/staff-document-types');
            setTypes(typesRes.data || []);
            
            const docsRes = await api.get(`/hr/staff/${staffId}/documents`);
            setDocuments(docsRes.data || []);
        } catch (e) {
            console.error("Failed to fetch documents", e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchDocuments();
    }, [staffId]);

    const handleUploadClick = (typeId: number) => {
        setUploadingTypeId(typeId);
        setMetaForm({ document_no: '', issue_date: '', expiry_date: '', notes: '' });
        setSelectedFile(null);
        setUploadError(null);
    };

    const handleUploadSubmit = async () => {
        if (!selectedFile || !uploadingTypeId) {
            setUploadError("Please select a file to upload.");
            return;
        }

        const docType = types.find(t => t.id === uploadingTypeId);
        if (!docType) return;
        
        if (selectedFile.size > docType.max_file_size) {
            setUploadError(`File size exceeds the limit of ${Math.round(docType.max_file_size / 1048576)}MB.`);
            return;
        }
        
        const ext = selectedFile.name.split('.').pop()?.toLowerCase() || '';
        const allowedExts = docType.allowed_extensions.split(',').map(e => e.trim().toLowerCase().replace('.', ''));
        if (!allowedExts.includes(ext)) {
            setUploadError(`Invalid file type. Allowed: ${docType.allowed_extensions}`);
            return;
        }

        if (docType.requires_document_number && !metaForm.document_no) {
            setUploadError("Document Number is required for this document type.");
            return;
        }

        if (docType.requires_expiry && !metaForm.expiry_date) {
            setUploadError("Expiry Date is required for this document type.");
            return;
        }

        const formData = new FormData();
        formData.append('staff_id', staffId.toString());
        formData.append('document_type_id', uploadingTypeId.toString());
        formData.append('file', selectedFile);
        if (metaForm.document_no) formData.append('document_no', metaForm.document_no);
        if (metaForm.issue_date) formData.append('issue_date', metaForm.issue_date);
        if (metaForm.expiry_date) formData.append('expiry_date', metaForm.expiry_date);
        if (metaForm.notes) formData.append('notes', metaForm.notes);

        try {
            setLoading(true);
            await api.post('/hr/staff/upload', formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            await fetchDocuments();
            setUploadingTypeId(null);
        } catch (err: any) {
            setUploadError(err.response?.data?.message || 'Upload failed');
        } finally {
            setLoading(false);
        }
    };

    if (loading && types.length === 0) {
        return <LoadingState label="Loading documents..." />;
    }

    return (
        <div className="space-y-4">
            {uploadingTypeId !== null && (
                <Modal
                    open
                    onClose={() => setUploadingTypeId(null)}
                    title="Upload Document"
                    size="sm"
                    footer={
                        <>
                            <button onClick={() => setUploadingTypeId(null)} className="btn btn-secondary">Cancel</button>
                            <button onClick={handleUploadSubmit} disabled={loading} className="btn btn-primary">
                                {loading ? 'Uploading...' : 'Upload'}
                            </button>
                        </>
                    }
                >
                    {uploadError && <div role="alert" className="alert alert-danger mb-4">{uploadError}</div>}

                    <div className="space-y-4">
                        <div>
                            <label htmlFor="staff-doc-file" className="label label-required">File</label>
                            <input
                                id="staff-doc-file"
                                type="file"
                                className="block w-full text-sm text-neutral-700 file:mr-3 file:rounded-md file:border-0 file:bg-neutral-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-neutral-800"
                                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                            />
                        </div>

                        {(() => {
                            const docType = types.find(t => t.id === uploadingTypeId);
                            return (
                                <>
                                    <div>
                                        <label htmlFor="staff-doc-number" className={`label ${docType?.requires_document_number ? 'label-required' : ''}`}>Document Number</label>
                                        <input id="staff-doc-number" type="text" className="input" value={metaForm.document_no} onChange={e => setMetaForm({...metaForm, document_no: e.target.value})} />
                                    </div>
                                    <div className="grid grid-cols-1 gap-4 xs:grid-cols-2">
                                        <div>
                                            <label htmlFor="staff-doc-issue" className="label">Issue Date</label>
                                            <input id="staff-doc-issue" type="date" className="input" value={metaForm.issue_date} onChange={e => setMetaForm({...metaForm, issue_date: e.target.value})} />
                                        </div>
                                        <div>
                                            <label htmlFor="staff-doc-expiry" className={`label ${docType?.requires_expiry ? 'label-required' : ''}`}>Expiry Date</label>
                                            <input id="staff-doc-expiry" type="date" className="input" value={metaForm.expiry_date} onChange={e => setMetaForm({...metaForm, expiry_date: e.target.value})} />
                                        </div>
                                    </div>
                                    <div>
                                        <label htmlFor="staff-doc-notes" className="label">Notes</label>
                                        <input id="staff-doc-notes" type="text" className="input" value={metaForm.notes} onChange={e => setMetaForm({...metaForm, notes: e.target.value})} />
                                    </div>
                                </>
                            );
                        })()}
                    </div>
                </Modal>
            )}

            <div className="table-wrap">
                <table className="data-table table-stack">
                    <thead>
                        <tr>
                            <th>Document Type</th>
                            <th>Details</th>
                            <th>Status</th>
                            <th className="actions">Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        {types.map(type => {
                            const existingDoc = documents.find(d => d.document_type_id === type.id);
                            return (
                                <tr key={type.id}>
                                    <td data-label="Document Type" data-primary>
                                        <div>
                                            <div className="font-medium text-neutral-900">{type.name}</div>
                                            {type.is_required && <span className="text-xs font-semibold text-danger-600">Required</span>}
                                        </div>
                                    </td>
                                    <td data-label="Details">
                                        {existingDoc ? (
                                            <div>
                                                {existingDoc.document_no && <div>No: {existingDoc.document_no}</div>}
                                                {existingDoc.expiry_date && <div>Expires: {existingDoc.expiry_date}</div>}
                                            </div>
                                        ) : (
                                            <span className="text-neutral-500">N/A</span>
                                        )}
                                    </td>
                                    <td data-label="Status">
                                        {existingDoc ? (
                                            <Badge tone="success" dot>
                                                Uploaded
                                            </Badge>
                                        ) : (
                                            <Badge tone="neutral" dot>
                                                Missing
                                            </Badge>
                                        )}
                                    </td>
                                    <td className="actions">
                                        <div className="inline-flex flex-wrap justify-end gap-1">
                                        {existingDoc && (
                                            <button
                                                onClick={async () => {
                                                    try {
                                                        const res = await api.get(`/hr/staff/download/${existingDoc.id}`, { responseType: 'blob' });
                                                        const blob = new Blob([res.data], { type: res.headers['content-type'] });
                                                        const url = URL.createObjectURL(blob);
                                                        window.open(url, '_blank');
                                                        setTimeout(() => URL.revokeObjectURL(url), 10000);
                                                    } catch (err) {
                                                        console.error("Failed to download document:", err);
                                                        notify("Failed to download document. Please try again.", 'error');
                                                    }
                                                }}
                                                className="btn btn-ghost btn-sm text-primary-700"
                                            >
                                                View
                                            </button>
                                        )}
                                        {mode === 'edit' && (
                                            <button
                                                onClick={() => handleUploadClick(type.id)}
                                                className="btn btn-secondary btn-sm"
                                            >
                                                {existingDoc ? 'Update' : 'Upload'}
                                            </button>
                                        )}
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                        {types.length === 0 && (
                            <tr>
                                <td colSpan={4}>
                                    <EmptyState title="No document types configured for this school." className="py-8" />
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
};
