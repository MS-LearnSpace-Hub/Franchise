import React from 'react';
import { StaffProfileData } from '../../StaffProfile';
import { StaffDocuments } from '../StaffDocuments';

interface Props {
    profile: StaffProfileData;
}

export const StaffDocumentsTab: React.FC<Props> = ({ profile }) => {
    return (
        <div className="space-y-4">
            <div>
                <h3 className="section-title">Documents</h3>
                <p className="mt-0.5 text-sm text-neutral-500">
                    View staff documents based on configured document types.
                </p>
            </div>
            <StaffDocuments staffId={profile.id} mode="view" />
        </div>
    );
};
