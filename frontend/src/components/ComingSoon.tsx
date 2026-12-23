import React from 'react';

const ComingSoon: React.FC<{ pageTitle: string }> = ({ pageTitle }) => (
  <div className="page">
    <div className="card">
      <div className="empty-state py-16">
        <h1 className="text-lg font-semibold text-neutral-900">{pageTitle}</h1>
        <p className="empty-state-text">This page is under construction. Please check back later.</p>
      </div>
    </div>
  </div>
);

export default ComingSoon;
