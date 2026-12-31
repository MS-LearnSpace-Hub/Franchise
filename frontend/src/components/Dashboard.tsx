import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Header from './Header';
import Sidebar from './Sidebar';
import MobileNav from './MobileNav';
import CommandPalette from './CommandPalette';
import { useNavigationHistory } from '../hooks/useNavigationHistory';
import { Page } from '../App';
import { findTrail } from '../navigation';
import { useSchoolSettings } from '../hooks/useSchoolSettings';
import { EmptyState, ErrorState, PageSkeleton } from '../ui';
import { InstallBanner, OfflineBanner } from '../pwa/PwaUi';

/* ──────────────────────────────────────────────────────────────────────────
   Route-level code splitting
   Each page is loaded on demand. If a chunk can no longer be fetched (a new
   version was deployed while this tab was open) the page reloads once so the
   user lands on the current build instead of a blank screen.
   ────────────────────────────────────────────────────────────────────────── */
const CHUNK_RELOAD_KEY = 'ls.chunkReloadAt';

function lazyPage<T extends React.ComponentType<any>>(loader: () => Promise<{ default: T }>) {
  return React.lazy(async () => {
    try {
      return await loader();
    } catch (error) {
      const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
      if (navigator.onLine && Date.now() - last > 30000) {
        sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
        window.location.reload();
        return new Promise<{ default: T }>(() => undefined);
      }
      throw error;
    }
  });
}

const MainContent = lazyPage(() => import('./MainContent'));
const Profile = lazyPage(() => import('./Profile'));
const Fee = lazyPage(() => import('./Fee'));
const FeeType = lazyPage(() => import('./FeeType'));
const ClassFeeStructure = lazyPage(() => import('./ClassFeeStructure'));
const AssignSpecialFee = lazyPage(() => import('./AssignSpecialFee'));
const FeeInstallments = lazyPage(() => import('./FeeInstallments'));
const TakeFee = lazyPage(() => import('./TakeFee'));
const Administration = lazyPage(() => import('./Administration'));
const SetupSchool = lazyPage(() => import('./SetupSchool'));
const ClassesManagement = lazyPage(() => import('./ClassesManagement'));
const AcademicManagement = lazyPage(() => import('./AcademicManagement'));
const Academics = lazyPage(() => import('./Academics'));
const HifzAcademic = lazyPage(() => import('./HifzAcademic'));
const Timetable = lazyPage(() => import('./Timetable'));
const OnlineClass = lazyPage(() => import('./OnlineClass'));
const StudentAttendance = lazyPage(() => import('./StudentAttendance'));
const StudentAdministration = lazyPage(() => import('./StudentAdministration'));
const ConcessionMaster = lazyPage(() => import('./ConcessionMaster'));
const StudentConcession = lazyPage(() => import('./StudentConcession'));
const ApproveConcession = lazyPage(() => import('./ApproveConcession'));
const UpdateStudentFeeStructure = lazyPage(() => import('./UpdateStudentFeeStructure'));
const UpdateRebateDate = lazyPage(() => import('./UpdateRebateDate'));
const DeleteFeeReceipt = lazyPage(() => import('./DeleteFeeReceipt'));
const AuditLogManagement = lazyPage(() => import('./AuditLogManagement'));
const FeeReports = lazyPage(() => import('./FeeReports'));
const DeletedReceiptsReport = lazyPage(() => import('./DeletedReceiptsReport'));
const FeeConcessionReport = lazyPage(() => import('./FeeConcessionReport'));
const AdjustFeeReport = lazyPage(() => import('./AdjustFeeReport'));
const Configuration = lazyPage(() => import('./Configuration'));
const DocumentManagement = lazyPage(() => import('./DocumentManagement'));
const UserManagement = lazyPage(() => import('./UserManagement'));
const FranchiseManagement = lazyPage(() => import('./FranchiseManagement'));
const RolePermissions = lazyPage(() => import('./RolePermissions'));
const ControlPanel = lazyPage(() => import('./ControlPanel'));
const SchoolManagement = lazyPage(() => import('./SchoolManagement'));
const HRAttendanceSummary = lazyPage(() => import('./HRAttendanceSummary'));
const StaffSupport = lazyPage(() => import('./StaffSupport'));
const PettyCash = lazyPage(() => import('./PettyCash'));
const PettyCashReport = lazyPage(() => import('./PettyCashReport'));
const FundAllocation = lazyPage(() => import('./FundAllocation'));
const MonthWiseLedger = lazyPage(() => import('./MonthWiseLedger'));
const PettyCashApproval = lazyPage(() => import('./PettyCashApproval'));
const FinancialLayout = lazyPage(() => import('./FinancialLayout'));
const SmsCenter = lazyPage(() => import('./SmsCenter'));
const HRManagement = lazyPage(() => import('./HRManagement'));
const HRLayout = lazyPage(() => import('./HRLayout'));
const ReconciliationDashboard = lazyPage(() => import('./ReconciliationDashboard'));
const FeeReconciliationAudit = lazyPage(() => import('./FeeReconciliationAudit'));
const RemittanceApprovals = lazyPage(() => import('./RemittanceApprovals'));
const RemittanceDeposit = lazyPage(() => import('./RemittanceDeposit'));
const DepartmentMaster = lazyPage(() => import('./DepartmentMaster'));
const DesignationMaster = lazyPage(() => import('./DesignationMaster'));
const ShiftMaster = lazyPage(() => import('./ShiftMaster'));
const StaffMaster = lazyPage(() => import('./StaffMaster'));
const StaffDirectory = lazyPage(() => import('./StaffDirectory'));
const StaffCategoryMaster = lazyPage(() => import('./StaffCategoryMaster').then((m) => ({ default: m.StaffCategoryMaster })));
const StaffStatusMaster = lazyPage(() => import('./StaffStatusMaster').then((m) => ({ default: m.StaffStatusMaster })));
const StaffDocumentTypeMaster = lazyPage(() => import('./hr/StaffDocumentTypeMaster').then((m) => ({ default: m.StaffDocumentTypeMaster })));
const StaffProfile = lazyPage(() => import('./StaffProfile'));
const BiometricDevices = lazyPage(() => import('./BiometricDevices').then((m) => ({ default: m.BiometricDevices })));
const HRPunchLog = lazyPage(() => import('./HRPunchLog'));

const hrPages = [
  'hr-management', 'hr-departments', 'hr-designations', 'hr-shifts', 'hr-staff-master', 'hr-staff-directory',
  'hr-staff-categories', 'hr-staff-statuses', 'hr-staff-document-types',
  'hr-biometric-devices', 'hr-biometric-mapping', 'hr-attendance-summary', 'hr-punch-log',
  'hr-staff-profile-list', 'hr-staff-update-list', 'staff-profile'
];

const financialPages = [
  'fee', 'fee-type', 'class-fee-structure', 'assign-special-fee',
  'fee-installments', 'take-fee', 'concession-master', 'student-concession', 'approve-concession',
  'update-student-fee-structure', 'update-rebate-date', 'delete-fee-receipt', 'fee-reports',
  'deleted-receipts', 'fee-concession-report', 'adjust-fee-report',
  'petty-cash', 'petty-cash-report', 'fund-allocation', 'month-wise-ledger', 'petty-cash-approval',
  'reconciliation-dashboard', 'fee-reconciliation-audit', 'remittance-approvals', 'remittance-deposit'
];

/** Pages rendered outside the Financial and HR layouts. */
const generalPages = [
  'dashboard', 'profile', 'administration', 'academic', 'academics', 'hifz-academic', 'timetable', 'online-class', 'setup',
  'classes-management', 'student-attendance', 'student-administration', 'configuration', 'document-management',
  'user-management', 'role-permissions', 'franchise-management', 'school-management', 'audit-logs', 'control-panel',
  'staffsupport', 'sms-center'
];

const SIDEBAR_COLLAPSED_KEY = 'ls.sidebar.collapsed';

interface DashboardProps {
  onLogout: () => void;
  initialPage?: Page;
}

/** Contains a failing page so the rest of the shell stays usable. */
class PageErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('Page failed to render:', error);
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="page">
          <div className="card">
            <ErrorState
              title="This page could not be displayed"
              description="Something went wrong while loading this screen. Your data has not been changed. Reload to try again."
              onRetry={() => window.location.reload()}
            />
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const Dashboard: React.FC<DashboardProps> = ({ onLogout, initialPage }) => {
  // Loads the per-school switches once so menus can show Hifz Academic where it is on.
  useSchoolSettings();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);

  const {
    currentPage,
    navigateTo,
  } = useNavigationHistory(initialPage || 'dashboard');

  const openSidebar = useCallback(() => setIsSidebarOpen(true), []);
  const closeSidebar = useCallback(() => setIsSidebarOpen(false), []);
  const openSearch = useCallback(() => setIsSearchOpen(true), []);
  const closeSearch = useCallback(() => setIsSearchOpen(false), []);

  const toggleCollapsed = useCallback(() => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  // Each page starts at the top, with an accurate window title.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
    setIsSidebarOpen(false);
    document.title = `${findTrail(currentPage).title} · MS LearnSpace`;
    return () => {
      document.title = 'MS LearnSpace';
    };
  }, [currentPage]);

  // Ctrl/Cmd + K opens quick search.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsSearchOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const isKnownPage =
    generalPages.includes(currentPage) || financialPages.includes(currentPage) || hrPages.includes(currentPage);

  return (
    <div className="app-shell flex h-app overflow-hidden">
      <button
        type="button"
        className="skip-link"
        onClick={() => mainRef.current?.focus()}
      >
        Skip to content
      </button>

      <Sidebar
        isOpen={isSidebarOpen}
        onClose={closeSidebar}
        collapsed={isSidebarCollapsed}
        onToggleCollapsed={toggleCollapsed}
        navigateTo={navigateTo}
        currentPage={currentPage}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <OfflineBanner />
        <Header
          onOpenMenu={openSidebar}
          onOpenSearch={openSearch}
          navigateTo={navigateTo}
          onLogout={onLogout}
          currentPage={currentPage}
        />
        <main
          id="main-content"
          ref={mainRef}
          tabIndex={-1}
          className="app-main relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden outline-none"
        >
          <PageErrorBoundary key={currentPage}>
            <Suspense fallback={<PageSkeleton />}>
              {currentPage === 'dashboard' && <MainContent navigateTo={navigateTo} />}
              {currentPage === 'profile' && <Profile />}
              {financialPages.includes(currentPage) ? (
                <FinancialLayout currentPage={currentPage} navigateTo={navigateTo}>
                  <Suspense fallback={<PageSkeleton />}>
                    {currentPage === 'fee' && <Fee navigateTo={navigateTo} />}
                    {currentPage === 'fee-type' && <FeeType />}
                    {currentPage === 'class-fee-structure' && <ClassFeeStructure />}
                    {currentPage === 'assign-special-fee' && <AssignSpecialFee />}
                    {currentPage === 'fee-installments' && <FeeInstallments />}
                    {currentPage === 'take-fee' && <TakeFee navigateTo={navigateTo} />}
                    {currentPage === 'concession-master' && <ConcessionMaster />}
                    {currentPage === 'student-concession' && <StudentConcession />}
                    {currentPage === 'approve-concession' && <ApproveConcession />}
                    {currentPage === 'update-student-fee-structure' && <UpdateStudentFeeStructure />}
                    {currentPage === 'update-rebate-date' && <UpdateRebateDate />}
                    {currentPage === 'delete-fee-receipt' && <DeleteFeeReceipt />}
                    {currentPage === 'fee-reports' && <FeeReports />}
                    {currentPage === 'deleted-receipts' && <DeletedReceiptsReport />}
                    {currentPage === 'fee-concession-report' && <FeeConcessionReport />}
                    {currentPage === 'adjust-fee-report' && <AdjustFeeReport />}
                    {currentPage === 'petty-cash' && <PettyCash />}
                    {currentPage === 'petty-cash-report' && <PettyCashReport />}
                    {currentPage === 'fund-allocation' && <FundAllocation />}
                    {currentPage === 'month-wise-ledger' && <MonthWiseLedger />}
                    {currentPage === 'petty-cash-approval' && <PettyCashApproval />}
                    {currentPage === 'reconciliation-dashboard' && <ReconciliationDashboard />}
                    {currentPage === 'fee-reconciliation-audit' && <FeeReconciliationAudit />}
                    {currentPage === 'remittance-approvals' && <RemittanceApprovals />}
                    {currentPage === 'remittance-deposit' && <RemittanceDeposit />}
                  </Suspense>
                </FinancialLayout>
              ) : hrPages.includes(currentPage) ? (
                <HRLayout currentPage={currentPage} navigateTo={navigateTo}>
                  <Suspense fallback={<PageSkeleton />}>
                    {currentPage === 'hr-management' && <HRManagement navigateTo={navigateTo} />}
                    {currentPage === 'hr-departments' && <DepartmentMaster />}
                    {currentPage === 'hr-designations' && <DesignationMaster />}
                    {currentPage === 'hr-shifts' && <ShiftMaster />}
                    {currentPage === 'hr-staff-master' && <StaffMaster mode="master" />}
                    {currentPage === 'hr-staff-profile-list' && <StaffMaster mode="profile" />}
                    {currentPage === 'hr-staff-update-list' && <StaffMaster mode="update" />}
                    {currentPage === 'hr-staff-directory' && <StaffDirectory />}
                    {currentPage === 'hr-staff-categories' && <StaffCategoryMaster />}
                    {currentPage === 'hr-staff-statuses' && <StaffStatusMaster />}
                    {currentPage === 'hr-staff-document-types' && <StaffDocumentTypeMaster />}
                    {currentPage === 'hr-biometric-devices' && <BiometricDevices />}
                    {currentPage === 'hr-biometric-mapping' && (
                      <div className="card">
                        <EmptyState title="Staff Biometric Mapping" description="This module is coming soon." />
                      </div>
                    )}
                    {currentPage === 'hr-attendance-summary' && <HRAttendanceSummary />}
                    {currentPage === 'hr-punch-log' && <HRPunchLog />}
                    {currentPage === 'staff-profile' && <StaffProfile navigateTo={navigateTo} />}
                  </Suspense>
                </HRLayout>
              ) : (
                <>
                  {currentPage === 'administration' && <Administration navigateTo={navigateTo} />}
                  {currentPage === 'academic' && <AcademicManagement navigateTo={navigateTo} />}
                  {currentPage === 'academics' && <Academics />}
                  {currentPage === 'hifz-academic' && <HifzAcademic />}
                  {currentPage === 'timetable' && <Timetable />}
                  {currentPage === 'online-class' && <OnlineClass />}
                  {currentPage === 'setup' && <SetupSchool navigateTo={navigateTo} />}
                  {currentPage === 'classes-management' && <ClassesManagement />}
                  {currentPage === 'student-attendance' && <StudentAttendance navigateTo={navigateTo} />}
                  {currentPage === 'student-administration' && <StudentAdministration navigateTo={navigateTo} />}
                  {currentPage === 'configuration' && <Configuration navigateTo={navigateTo} />}
                  {currentPage === 'document-management' && <DocumentManagement />}
                  {currentPage === 'user-management' && <UserManagement />}
                  {currentPage === 'role-permissions' && <RolePermissions />}
                  {currentPage === 'franchise-management' && <FranchiseManagement />}
                  {currentPage === 'school-management' && <SchoolManagement />}
                  {currentPage === 'audit-logs' && <AuditLogManagement />}
                  {currentPage === 'control-panel' && <ControlPanel navigateTo={navigateTo} />}
                  {currentPage === 'staffsupport' && <StaffSupport />}
                  {currentPage === 'sms-center' && <SmsCenter navigateTo={navigateTo} />}
                </>
              )}

              {!isKnownPage && (
                <div className="page">
                  <div className="card">
                    <EmptyState
                      title="Page not found"
                      description="This page does not exist or is no longer available."
                      action={
                        <button type="button" className="btn btn-primary" onClick={() => navigateTo('dashboard')}>
                          Go to dashboard
                        </button>
                      }
                    />
                  </div>
                </div>
              )}
            </Suspense>
          </PageErrorBoundary>
        </main>
        <MobileNav
          currentPage={currentPage}
          navigateTo={navigateTo}
          onOpenMenu={openSidebar}
          menuOpen={isSidebarOpen}
        />
      </div>

      <CommandPalette open={isSearchOpen} onClose={closeSearch} navigateTo={navigateTo} />
      <InstallBanner />
    </div>
  );
};

export default Dashboard;
