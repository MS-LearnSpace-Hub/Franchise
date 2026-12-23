import React, { useState } from 'react';
import api from '../api';
import { ImportIcon, DownloadIcon } from './icons';
import { notify } from '../ui';

interface ImportStudentDataProps {
    onImportSuccess: () => void;
}

const ImportStudentData: React.FC<ImportStudentDataProps> = ({ onImportSuccess }) => {
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [uploadStatus, setUploadStatus] = useState<string>('');
 
    const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        if (event.target.files && event.target.files.length > 0) {
            setSelectedFile(event.target.files[0]);
            setUploadStatus('');
        }
    };

    const handleUpload = async () => {
        if (selectedFile) {
            const formData = new FormData();
            formData.append('file', selectedFile);


            setUploadStatus('Uploading...');

            try {


                const response = await api.post('/students/upload_csv', formData, {
                    headers: {
                        'Content-Type': 'multipart/form-data',
                    },
                });

                const result = response.data;
                setUploadStatus(result.message || 'Upload successful!');
                setTimeout(() => {
                    onImportSuccess();
                }, 1500);

            } catch (error: any) {
                console.error("Upload error:", error);
                if (error.response) {
                    console.error("Backend response data:", error.response.data);
                    const data = error.response.data;
                    if (data.errors && data.errors.length > 0) {
                        setUploadStatus(`Upload failed. Errors: ${data.errors.join(', ')}`);
                    } else {
                        setUploadStatus(`Error: ${data.error || data.message || 'Upload failed'}`);
                    }
                } else if (error.request) {
                    setUploadStatus("Network error: No response from server. Ensure backend is running.");
                } else {
                    setUploadStatus(`Error: ${error.message}`);
                }
            }
        } else {
            setUploadStatus('Please select a file to upload.');
        }
    };

    const handleDownloadTemplate = async () => {
        try {
            const response = await api.get('/students/template', {
                responseType: 'blob', // Important for binary data
            });

            // Create a link to download the blob
            const url = window.URL.createObjectURL(new Blob([response.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', 'student_import_template.xlsx');
            document.body.appendChild(link);
            link.click();
            link.parentNode?.removeChild(link);
            window.URL.revokeObjectURL(url);

        } catch (error) {
            console.error("Error downloading template:", error);
            notify("Failed to download template. Please check if backend is running.", 'error');
        }
    };

    const instructions = [
        "Please don't make any changes in given template.",
        "Only 2000 records are accepted in the list at a time.",
        "The data should be in valid format to upload successfully.",
        "Student and father first name is mandatory field to import data.",
        "Mobile no and Adhar no should be in text format.(Setting- Format cells)",
        "Date should be in DD/MM/YYYY Format only using separators (/, - , .)",
        "For Status please enter 0 for new and 1 for Promoted student.",
        "For Gender please enter 1 for male, 2 for female, 3 for other.",
        "Please make a separate file for each class.",
        "Section column is mandatory.",
        "For student type (Enter 1 for day scholar and 2 for hosteller) otherwise considered as day scholar."
    ];

    return (
        <div>
            <div className="page-header">
                <div className="flex min-w-0 items-center gap-3">
                    <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700 sm:flex" aria-hidden="true">
                        <ImportIcon className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                        <h2 className="text-lg font-semibold text-neutral-900">Import Student Data</h2>
                        <p className="page-subtitle">
                            Upload the filled Excel template to add students in bulk.{' '}
                            <a href="#" className="text-primary-700 hover:underline">Get Help</a>
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="btn btn-secondary w-full sm:w-auto"
                >
                    <DownloadIcon className="w-4 h-4" aria-hidden="true" />
                    <span>Download Excel Template</span>
                </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:items-start">
                {/* Left Side: Upload Section */}
                <div className="card card-body space-y-3">
                    <h3 className="section-title">Upload</h3>
                    <span id="import-student-file-label" className="label">Browse for the excel sheet:</span>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <div className="flex min-w-0 flex-1 items-center">
                            <label className="btn btn-secondary cursor-pointer rounded-r-none">
                                Choose File
                                <input type="file" className="hidden" aria-labelledby="import-student-file-label" onChange={handleFileChange} accept=".csv, .xlsx, .xls" />
                            </label>
                            <input
                                type="text"
                                aria-label="Selected file"
                                value={selectedFile ? selectedFile.name : "No file chosen"}
                                readOnly
                                className="input min-w-0 rounded-l-none border-l-0 bg-neutral-50"
                            />
                        </div>
                        <button type="button" onClick={handleUpload} className="btn btn-primary w-full sm:w-auto">
                            Upload Excel
                        </button>
                    </div>
                    {uploadStatus && <p role="status" className={`text-sm font-medium break-words ${uploadStatus.includes('successfully') ? 'text-accent-700' : 'text-danger-600'}`}>{uploadStatus}</p>}
                </div>

                {/* Right Side: Instructions Section */}
                <div className="card card-body border-l-4 border-l-warning-500">
                    <h3 className="section-title mb-1">Important Instruction</h3>
                    <p className="text-sm text-neutral-600 mb-3">Note: Please read the following instructions:</p>
                    <ol className="list-decimal space-y-2 pl-5 text-sm text-neutral-700">
                        {instructions.map((inst, index) => (
                            <li key={index}>{inst}</li>
                        ))}
                    </ol>
                </div>
            </div>
        </div>
    );
};

export default ImportStudentData;
