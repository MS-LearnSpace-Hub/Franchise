import React from "react";
import Login from "./components/Login";
import Dashboard from "./components/Dashboard";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { FeedbackHost } from "./ui";
import { OfflineBanner } from "./pwa/PwaUi";

export type Page =
  | "dashboard"
  | "profile"
  | "fee"
  | "fee-type"
  | "class-fee-structure"
  | "assign-special-fee"
  | "fee-installments"
  | "take-fee"
  | "administration"
  | "academic"
  | "academics"
  | "hifz-academic"
  | "timetable"
  | "online-class"
  | "setup"
  | "classes-management"
  | "student-attendance"
  | "student-administration"
  | "concession-master"
  | "student-concession"
  | "approve-concession"
  | "update-student-fee-structure"
  | "update-rebate-date"
  | "delete-fee-receipt"
  | "staffsupport"
  | "create-student"
  | "import-student-data"
  | "fee-reports"
  | "attendance-report"
  | "configuration"
  | "document-administration"
  | "student-document-management"
  | "document-management"
  | "user-management"
  | "role-permissions"
  | "franchise-management"
  | "school-management"
  | "audit-logs"
  | "control-panel"
  | "petty-cash"
  | "petty-cash-report"
  | "deleted-receipts"
  | "fee-concession-report"
  | "adjust-fee-report"
  | 'sms-center'
  | 'fund-allocation'
  | 'month-wise-ledger'
  | 'petty-cash-approval'
  | 'hr-management'
  | 'hr-departments'
  | 'hr-designations'
  | 'hr-shifts'
  | 'hr-staff-master'
  | 'hr-staff-categories'
  | 'hr-staff-statuses'
  | 'hr-staff-document-types'
  | 'hr-biometric-devices'
  | 'hr-biometric-mapping'
  | 'hr-attendance-summary'
  | 'hr-punch-log'
  | 'hr-staff-directory'
  | 'hr-staff-profile-list'
  | 'hr-staff-update-list'
  | 'staff-profile'
  | 'reconciliation-dashboard'
  | 'fee-reconciliation-audit'
  | 'remittance-approvals'
  | 'remittance-deposit';

// Inner component that can access AuthContext
const AppInner: React.FC = () => {
  const { isAuthenticated, user, setUser, clearUser } = useAuth();
  // Determine the default landing page
  const defaultPage: Page = user?.role === 'Admin' || user?.role === 'HR' ? 'dashboard' : 'staff-profile';

  const handleLoginSuccess = (user: any) => {
    // A fresh sign-in may be redirected from My Profile to the Dashboard once (see StaffProfile).
    sessionStorage.removeItem('staffProfileLandingHandled');
    setUser(user);
  };

  const handleLogout = () => {
    clearUser();
  };

  return (
    <>
      {isAuthenticated ? (
        <Dashboard onLogout={handleLogout} initialPage={defaultPage} />
      ) : (
        <>
          <OfflineBanner />
          <Login onLoginSuccess={handleLoginSuccess} />
        </>
      )}
      <FeedbackHost />
    </>
  );
};

const App: React.FC = () => {
  return (
    <AuthProvider>
      <AppInner />
    </AuthProvider>
  );
};

export default App;
