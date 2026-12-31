import { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  BookOpen,
  GraduationCap,
  Headphones,
  LayoutDashboard,
  Settings2,
  ShieldCheck,
  UserRound,
  Users,
  Wallet,
  Building2,
} from 'lucide-react';
import type { Page } from './App';

/* ==========================================================================
   Application navigation map
   --------------------------------------------------------------------------
   Single source of truth for the sidebar, mobile navigation, breadcrumbs,
   the quick-search palette and the module launchers. Every entry keeps the
   exact page id and permission code the application already used; nothing
   here grants access that the previous menus did not.

   `permission` may list several codes separated by commas: any one grants
   access (same convention the original sidebar used).
   ========================================================================== */

export type PermissionCheck = (code: string, action?: 'read' | 'write' | 'append' | 'delete') => boolean;

export interface NavLeaf {
  id: string;
  title: string;
  page: Page;
  permission?: string;
  /** Some entries open a different page depending on the user's rights. */
  resolvePage?: (can: PermissionCheck) => Page;
  /** Extra words matched by quick search. */
  keywords?: string;
  /** Shown only for schools that have this feature switched on. */
  feature?: NavFeature;
}

/* --------------------------------------------------------------------------
   Per-school features
   --------------------------------------------------------------------------
   Some entries (Hifz Academic) exist only for schools that switched the
   feature on in School Management. useSchoolSettings publishes the flags
   here; menus re-read them through useNavFeatures(). */
export type NavFeature = 'hifz';

const FEATURE_KEY = 'ls.feature.';
const FEATURE_EVENT = 'ls:nav-features';

export const isFeatureOn = (feature?: NavFeature): boolean =>
  !feature || localStorage.getItem(FEATURE_KEY + feature) === '1';

export const setNavFeature = (feature: NavFeature, on: boolean): void => {
  const next = on ? '1' : '0';
  if (localStorage.getItem(FEATURE_KEY + feature) === next) return;
  localStorage.setItem(FEATURE_KEY + feature, next);
  window.dispatchEvent(new Event(FEATURE_EVENT));
};

/** Changes whenever a feature flag changes; use it as a memo dependency. */
export const useNavFeatures = (): number => {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    window.addEventListener(FEATURE_EVENT, bump);
    return () => window.removeEventListener(FEATURE_EVENT, bump);
  }, []);
  return version;
};

export interface NavGroup {
  id: string;
  title: string;
  permission?: string;
  items: NavLeaf[];
}

export interface NavSection {
  id: string;
  title: string;
  shortTitle?: string;
  icon: LucideIcon;
  /** Landing page of the section. */
  page: Page;
  permission?: string;
  placement: 'main' | 'footer';
  groups?: NavGroup[];
}

export const canAccess = (can: PermissionCheck, permission?: string): boolean => {
  if (!permission) return true;
  return permission.split(',').some((code) => can(code.trim(), 'read'));
};

export const navSections: NavSection[] = [
  {
    id: 'dashboard',
    title: 'Dashboard',
    shortTitle: 'Home',
    icon: LayoutDashboard,
    page: 'dashboard',
    permission: 'home.dashboard.main',
    placement: 'main',
  },
  {
    id: 'academic',
    title: 'Academic',
    icon: GraduationCap,
    page: 'academic',
    permission: 'academics.academic.management',
    placement: 'main',
    groups: [
      {
        id: 'academic-modules',
        title: 'Modules',
        items: [
          { id: 'academics', title: 'Academics', page: 'academics', keywords: 'marks exam subjects report card grading tests' },
          { id: 'hifz-academic', title: 'Hifz Academic', page: 'hifz-academic', permission: 'academics.hifz.hifz-academic,academics.hifz.progress-entry,academics.hifz.rewards,academics.hifz.target-settings,academics.hifz.reward-settings', feature: 'hifz', keywords: 'hifz para progress rewards target nazira quran' },
          { id: 'timetable', title: 'Time Table', page: 'timetable', keywords: 'schedule periods' },
          { id: 'online-class', title: 'Online Class', page: 'online-class', keywords: 'meeting live class' },
        ],
      },
    ],
  },
  {
    id: 'financial',
    title: 'Financial',
    shortTitle: 'Fees',
    icon: Wallet,
    page: 'fee',
    permission: 'fees.collections.receipt-entry',
    placement: 'main',
    groups: [
      {
        id: 'collections',
        title: 'Collections',
        items: [{ id: 'take-fee', title: 'Collect Fee', page: 'take-fee', keywords: 'receipt payment take fee' }],
      },
      {
        id: 'feeMasters',
        title: 'Fee Masters',
        permission: 'fees.fee.fee-type',
        items: [
          { id: 'fee-type', title: 'Fee Type', page: 'fee-type', permission: 'fees.fee.fee-type' },
          { id: 'fee-installments', title: 'Fee Installments', page: 'fee-installments', permission: 'fees.fee.fee-installments' },
          { id: 'assign-special-fee', title: 'Assign Special Fee Type', page: 'assign-special-fee', permission: 'fees.fee.assign-special-fee' },
          { id: 'class-fee-structure', title: 'Create Class Fee Structure', page: 'class-fee-structure', permission: 'fees.fee.class-fee-structure' },
          { id: 'update-student-fee-structure', title: 'Update Student Fee Structure', page: 'update-student-fee-structure', permission: 'fees.fee.update-student-fee-structure' },
          { id: 'update-rebate-date', title: 'Update Rebate Date', page: 'update-rebate-date', permission: 'fees.fee.update-rebate-date' },
          { id: 'delete-fee-receipt', title: 'Delete Fee Receipt', page: 'delete-fee-receipt', permission: 'fees.fee.delete-fee-receipt' },
        ],
      },
      {
        id: 'reports',
        title: 'Fee Reports',
        permission: 'fees.fee.fee-reports',
        items: [
          { id: 'fee-reports', title: 'Standard Reports', page: 'fee-reports', permission: 'fees.fee.fee-report-components', keywords: 'fee report summary due' },
          { id: 'fee-concession-report', title: 'Fee Concession Report', page: 'fee-concession-report', permission: 'fees.fee.fee-concession-report' },
          { id: 'deleted-receipts', title: 'Deleted Receipts', page: 'deleted-receipts', permission: 'fees.fee.deleted-receipts' },
          { id: 'adjust-fee-report', title: 'Adjust Fee Report', page: 'adjust-fee-report', permission: 'fees.fee.adjust-fee-report' },
          { id: 'petty-cash-report', title: 'Petty-Cash Report', page: 'petty-cash-report', permission: 'fees.fee.petty-cash-report' },
        ],
      },
      {
        id: 'cash-management',
        title: 'Cash Management',
        items: [
          { id: 'petty-cash', title: 'Petty Cash Entry', page: 'petty-cash', permission: 'fees.fee.petty-cash' },
          { id: 'remittance-deposit', title: 'Cash Remittance Deposit', page: 'remittance-deposit', permission: 'fees.fee.remittance-deposit' },
          { id: 'remittance-approvals', title: 'Remittance Approvals', page: 'remittance-approvals', permission: 'fees.fee.remittance-approvals' },
          { id: 'fund-allocation', title: 'Fund Allocation', page: 'fund-allocation', permission: 'fees.fee.petty-cash-fund-allocation' },
          { id: 'month-wise-ledger', title: 'Month Wise Ledger', page: 'month-wise-ledger', permission: 'fees.fee.petty-cash-monthly-expenses' },
          { id: 'petty-cash-approval', title: 'Petty Cash Approval', page: 'petty-cash-approval', permission: 'fees.fee.petty-cash-approval' },
          { id: 'reconciliation-dashboard', title: 'Reconciliation Dashboard', page: 'reconciliation-dashboard', permission: 'fees.fee.reconciliation-dashboard' },
          { id: 'fee-reconciliation-audit', title: 'Fee Reconciliation Audit', page: 'fee-reconciliation-audit', permission: 'fees.fee.fee-reconciliation-audit', keywords: 'audit discrepancy mismatch ledger correction adjustment orphan payment' },
        ],
      },
      {
        id: 'concessions',
        title: 'Concessions',
        permission: 'fees.fee.concession-master,fees.fee.concession-approval',
        items: [
          { id: 'concession-master', title: 'Concession Template', page: 'concession-master', permission: 'fees.fee.concession-master' },
          { id: 'student-concession', title: 'Set Student Concession', page: 'student-concession', permission: 'administration.student.student-concession' },
          { id: 'approve-concession', title: 'Approve Concession', page: 'approve-concession', permission: 'fees.fee.concession-approval', keywords: 'approve reject cancel concession request' },
        ],
      },
    ],
  },
  {
    id: 'administration',
    title: 'Administration',
    shortTitle: 'Admin',
    icon: BookOpen,
    page: 'administration',
    permission: 'administration.students.management',
    placement: 'main',
    groups: [
      {
        id: 'administration-modules',
        title: 'Modules',
        items: [
          { id: 'student-administration', title: 'Student', page: 'student-administration', permission: 'administration.student.student-administration', keywords: 'students admission search promote' },
          { id: 'student-attendance', title: 'Student Attendance', page: 'student-attendance', permission: 'attendance.attendance.student-attendance' },
          { id: 'document-management', title: 'Document', page: 'document-management', permission: 'documents.documents.document-management', keywords: 'documents certificates' },
          { id: 'sms-center', title: 'SMS Center', page: 'sms-center', permission: 'administration.sms.sms-center', keywords: 'message whatsapp' },
        ],
      },
    ],
  },
  {
    id: 'hr',
    title: 'HR & Staff',
    shortTitle: 'HR',
    icon: Users,
    page: 'hr-management',
    permission: 'hr.hr.hr-management,hr.hr.staff-profile',
    placement: 'main',
    groups: [
      {
        id: 'hr-master',
        title: 'HR Master',
        items: [
          { id: 'hr-departments', title: 'Departments', page: 'hr-departments', permission: 'hr.hr.departments' },
          { id: 'hr-designations', title: 'Designations', page: 'hr-designations', permission: 'hr.hr.designations' },
          { id: 'hr-shifts', title: 'Shifts', page: 'hr-shifts', permission: 'hr.hr.shifts' },
          { id: 'hr-staff-categories', title: 'Staff Categories', page: 'hr-staff-categories', permission: 'hr.hr.staff-categories' },
          { id: 'hr-staff-statuses', title: 'Staff Statuses', page: 'hr-staff-statuses', permission: 'hr.hr.staff-statuses' },
          { id: 'hr-staff-document-types', title: 'Document Types', page: 'hr-staff-document-types', permission: 'hr.hr.staff-document-types' },
        ],
      },
      {
        id: 'hr-employees',
        title: 'Employee Details',
        items: [
          { id: 'hr-staff-directory', title: 'Staff Directory', page: 'hr-staff-directory', permission: 'hr.hr.staff-directory' },
          { id: 'hr-staff-master', title: 'Staff Master', page: 'hr-staff-master', permission: 'hr.hr.staff-master' },
          {
            id: 'hr-staff-profile',
            title: 'Staff Profile',
            page: 'hr-staff-profile-list',
            permission: 'hr.hr.staff-profile',
            resolvePage: (can) => (can('hr.hr.staff-master', 'read') ? 'hr-staff-profile-list' : 'staff-profile'),
            keywords: 'my profile',
          },
          { id: 'hr-staff-update-list', title: 'Staff Update', page: 'hr-staff-update-list', permission: 'hr.hr.staff-update' },
        ],
      },
      {
        id: 'hr-attendance',
        title: 'Attendance',
        items: [
          { id: 'hr-attendance-summary', title: 'Attendance Summary', page: 'hr-attendance-summary', permission: 'hr.attendance.summary' },
          { id: 'hr-punch-log', title: 'Punch Log', page: 'hr-punch-log', permission: 'hr.attendance.punch-log' },
        ],
      },
    ],
  },
  {
    id: 'setup',
    title: 'Setup Your School',
    shortTitle: 'Setup',
    icon: Settings2,
    page: 'setup',
    permission: 'setup.school.setup',
    placement: 'main',
    groups: [
      {
        id: 'setup-modules',
        title: 'Modules',
        items: [
          { id: 'classes-management', title: 'Classes', page: 'classes-management', keywords: 'sections class teacher' },
          { id: 'configuration', title: 'Configuration', page: 'configuration', keywords: 'settings academic year masters holiday' },
        ],
      },
    ],
  },
  {
    id: 'control-panel',
    title: 'Control Panel',
    icon: ShieldCheck,
    page: 'control-panel',
    permission: 'system.users.management,system.roles.permissions,system.franchise.management,system.school.school-management,system.audit.audit-logs',
    placement: 'footer',
    groups: [
      {
        id: 'control-panel-modules',
        title: 'Modules',
        items: [
          { id: 'user-management', title: 'User Management', page: 'user-management', permission: 'system.users.management' },
          { id: 'role-permissions', title: 'Role Permissions', page: 'role-permissions', permission: 'system.roles.permissions' },
          { id: 'franchise-management', title: 'Franchise Management', page: 'franchise-management', permission: 'system.franchise.management' },
          { id: 'school-management', title: 'School Management', page: 'school-management', permission: 'system.school.school-management' },
          { id: 'audit-logs', title: 'Audit Logs', page: 'audit-logs', permission: 'system.audit.audit-logs' },
        ],
      },
    ],
  },
  {
    id: 'staffsupport',
    title: 'Staff Support',
    shortTitle: 'Support',
    icon: Headphones,
    page: 'staffsupport',
    placement: 'footer',
  },
  {
    id: 'profile',
    title: 'My Details',
    shortTitle: 'Profile',
    icon: UserRound,
    page: 'profile',
    placement: 'footer',
  },
];

/** Titles for pages that are reached from inside a module rather than a menu. */
const extraPageTitles: Partial<Record<Page, { title: string; sectionId?: string }>> = {
  'staff-profile': { title: 'My Profile', sectionId: 'hr' },
  'hr-biometric-devices': { title: 'Biometric Devices', sectionId: 'hr' },
  'hr-biometric-mapping': { title: 'Biometric Mapping', sectionId: 'hr' },
  'create-student': { title: 'Create Student', sectionId: 'administration' },
  'import-student-data': { title: 'Import Student Data', sectionId: 'administration' },
  'document-administration': { title: 'Document Administration', sectionId: 'administration' },
  'student-document-management': { title: 'Student Documents', sectionId: 'administration' },
  'attendance-report': { title: 'Attendance Report', sectionId: 'administration' },
};

export interface VisibleGroup extends NavGroup {
  items: NavLeaf[];
}

export interface VisibleSection extends NavSection {
  groups: VisibleGroup[];
}

const leafPage = (leaf: NavLeaf, can: PermissionCheck): Page => (leaf.resolvePage ? leaf.resolvePage(can) : leaf.page);

/** Sections, groups and items the current user is allowed to see. */
export const getVisibleSections = (can: PermissionCheck): VisibleSection[] =>
  navSections
    .filter((section) => canAccess(can, section.permission))
    .map((section) => ({
      ...section,
      groups: (section.groups ?? [])
        .filter((group) => canAccess(can, group.permission))
        .map((group) => ({ ...group, items: group.items.filter((item) => isFeatureOn(item.feature) && canAccess(can, item.permission)) }))
        .filter((group) => group.items.length > 0),
    }));

export interface NavTrail {
  section?: NavSection;
  group?: NavGroup;
  leaf?: NavLeaf;
  title: string;
}

const prettify = (page: string) =>
  page
    .replace(/^hr-/, 'HR ')
    .split('-')
    .map((word) => (word.length ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ');

/** Where a page lives in the navigation tree (for breadcrumbs / active state). */
export const findTrail = (page: Page): NavTrail => {
  for (const section of navSections) {
    if (section.page === page) return { section, title: section.title };
    for (const group of section.groups ?? []) {
      for (const leaf of group.items) {
        const alternates: Page[] = leaf.resolvePage ? [leaf.page, leaf.resolvePage(() => false), leaf.resolvePage(() => true)] : [leaf.page];
        if (alternates.includes(page)) {
          const extra = extraPageTitles[page];
          return { section, group, leaf, title: extra && page !== leaf.page ? extra.title : leaf.title };
        }
      }
    }
  }
  const extra = extraPageTitles[page];
  if (extra) {
    return { section: navSections.find((s) => s.id === extra.sectionId), title: extra.title };
  }
  return { title: prettify(page) };
};

export interface SearchEntry {
  id: string;
  title: string;
  path: string;
  page: Page;
  icon: LucideIcon;
  keywords: string;
}

/** Flat, permission-filtered list of destinations for quick search. */
export const getSearchEntries = (can: PermissionCheck): SearchEntry[] => {
  const entries: SearchEntry[] = [];
  for (const section of getVisibleSections(can)) {
    entries.push({
      id: section.id,
      title: section.title,
      path: section.placement === 'footer' ? 'Account & system' : 'Main',
      page: section.page,
      icon: section.icon,
      keywords: section.title.toLowerCase(),
    });
    for (const group of section.groups) {
      for (const leaf of group.items) {
        entries.push({
          id: `${section.id}/${leaf.id}`,
          title: leaf.title,
          path: group.title === 'Modules' ? section.title : `${section.title} › ${group.title}`,
          page: leafPage(leaf, can),
          icon: section.icon,
          keywords: `${leaf.title} ${group.title} ${section.title} ${leaf.keywords ?? ''}`.toLowerCase(),
        });
      }
    }
  }
  return entries;
};

export { leafPage, Building2 as SchoolGlyph };
