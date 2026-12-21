import React, { useState, useEffect } from 'react';
import { Building2, Download, Search } from 'lucide-react';
import { ChevronDownIcon, UserIcon, LogoutIcon, MenuIcon } from './icons';
import { canWrite } from '../utils/permissions';
import { Page } from '../App';
import api from '../api';
import Learnspacelogo1 from '../images/Learnspacelogo1.png';
import { useAuth } from '../contexts/AuthContext';
import { findTrail } from '../navigation';
import { Breadcrumbs, Crumb, Dropdown, Modal } from '../ui';
import { useInstallAction } from '../pwa/PwaUi';

interface HeaderProps {
  onOpenMenu: () => void;
  onOpenSearch: () => void;
  navigateTo: (page: Page) => void;
  onLogout: () => void;
  currentPage: Page;
}



const Header: React.FC<HeaderProps> = ({ onOpenMenu, onOpenSearch, navigateTo, onLogout, currentPage }) => {
  const { user: authUser, switchContext } = useAuth();
  const user = authUser || JSON.parse(localStorage.getItem('user') || '{}');

  const [, setYearDropdownOpen] = useState(false);
  const [, setProfileDropdownOpen] = useState(false);
  const [, setBranchDropdownOpen] = useState(false);
  const [, setSchoolDropdownOpen] = useState(false);
  const [workspaceSheetOpen, setWorkspaceSheetOpen] = useState(false);
  const { installAvailable, install, dialog: installDialog } = useInstallAction();

  // State for Location → School → Branch cascade
  const [, setLocationDropdownOpen] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState(localStorage.getItem('currentLocation') || 'All');
  const [selectedSchool, setSelectedSchool] = useState(localStorage.getItem('currentSchool') || 'All');
  const [selectedSchoolId, setSelectedSchoolId] = useState(localStorage.getItem('currentSchoolId') || 'All');
  const [allBranchesData, setAllBranchesData] = useState<any[]>([]);

  // Dynamic Locations State
  const [, setLocationData] = useState<any[]>([]);

  // 1. Set your default academic year here.
  // Next year, simply change this to '2027-2028' and it will automatically update for everyone.
  const DEFAULT_ACADEMIC_YEAR = '2026-2027';

  const [selectedYear, setSelectedYear] = useState(localStorage.getItem('academicYear') || DEFAULT_ACADEMIC_YEAR);
  const [currentBranch, setCurrentBranch] = useState(() => {
    return localStorage.getItem('currentBranch') || user.branch || 'All';
  });

  // Resolve dynamic logo and school info from AuthContext
  const API_BASE = import.meta.env.VITE_API_URL || '';
  const isAllSchools = selectedSchoolId === 'All' || selectedSchool === 'All Schools';
  const allowedSchools = user.allowed_schools || [];

  let rawLogo = user.school_logo || null;

  if (!isAllSchools) {
    const branchWithSchool = allBranchesData?.find(b => String(b.school_id) === selectedSchoolId);
    if (branchWithSchool && branchWithSchool.school_logo) {
      rawLogo = branchWithSchool.school_logo;
    } else if (allowedSchools && allowedSchools.length > 0) {
      const allowedSchool = allowedSchools.find((s: any) => String(s.school_id) === selectedSchoolId);
      if (allowedSchool && (allowedSchool.logo_url || allowedSchool.school_logo)) {
        rawLogo = allowedSchool.logo_url || allowedSchool.school_logo;
      }
    }
  }

  // "All" with a single school behind it (for example a branch admin viewing all
  // branches of their own school) still shows that school's identity; only a
  // genuine multi-school view falls back to the MS LearnSpace mark.
  const showGenericBrand = isAllSchools && !(allowedSchools.length <= 1 && !!user.school_name);
  const schoolLogo = (showGenericBrand || !rawLogo) ? Learnspacelogo1 : (rawLogo.startsWith('/static') ? rawLogo : (rawLogo.startsWith('/') ? `${API_BASE}${rawLogo}` : rawLogo));
  const schoolName = showGenericBrand ? 'LearnSpace' : (!isAllSchools && selectedSchool !== 'All' ? selectedSchool : (user.school_name || 'LearnSpace'));
  const themeColor = isAllSchools ? '#2b8144' : (user.school_theme || '#009746');

  const [chromeMode, setChromeMode] = useState('dark');

  // Top bar colour. It follows the selected school's
  // theme colour as one flat colour; when there is no single school or no colour
  // is set, it uses the MS LearnSpace navy. Presentation only.
  useEffect(() => {
    const BRAND_A = '#334ca8';
    const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(showGenericBrand ? '' : user.school_theme || '').trim());
    let accent = BRAND_A;
    let chromeBg = BRAND_A;
    let chromeFg = '#ffffff';
    let mode = 'dark';
    if (hex) {
      const raw = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1];
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(raw.slice(i, i + 2), 16));
      const lightness = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      const spread = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
      // The bar is always exactly the selected colour, as one flat fill.
      chromeBg = `#${raw}`;
      // Bright colours (yellow, lime, white ...) need dark text to stay readable.
      if (lightness > 0.6) {
        chromeFg = '#101828';
        mode = 'light';
      }
      // Near-white or washed-out greys would be invisible as a highlight on the
      // white sidebar, so only there the brand navy is kept as the accent.
      if (!(lightness > 0.85 || (lightness > 0.7 && spread < 0.12))) {
        accent = `#${raw}`;
      }
    }
    const root = document.documentElement;
    root.style.setProperty('--tint-a', accent);
    root.style.setProperty('--chrome-bg', chromeBg);
    root.style.setProperty('--chrome-fg', chromeFg);
    setChromeMode(mode);
    return () => {
      root.style.removeProperty('--tint-a');
      root.style.removeProperty('--chrome-bg');
      root.style.removeProperty('--chrome-fg');
    };
  }, [showGenericBrand, user.school_theme]);

  // Initialize selected location on mount
  const canManageGlobal = canWrite(user, 'system.franchise.franchise-management');
  const canManageSchool = canManageGlobal || canWrite(user, 'setup.school-setup.setup-school');

  useEffect(() => {
    if (canManageSchool) {
      // Fetch All Branches with metadata
      api.get('/branches').then(res => {
        if (res.data.branches) {
          setAllBranchesData(res.data.branches);
        }
      }).catch(err => console.error("Header branch fetch error:", err));
    }
  }, []); // Run once

  const isSuperAdmin = canManageGlobal;
  const isAdminLevel = canManageSchool;

  // ── School options: derived from allBranchesData for Admin/SuperAdmin, or user's allowed_schools ──
  const schoolOptions: { id: string; name: string }[] = [];
  const seenSchools = new Set<string>();

  if (isAdminLevel && allBranchesData.length > 0) {
    for (const b of allBranchesData) {
      if (selectedLocation !== 'All' && b.location_name !== selectedLocation) {
        continue;
      }
      const key = String(b.school_id);
      if (b.school_id && !seenSchools.has(key)) {
        seenSchools.add(key);
        schoolOptions.push({ id: key, name: b.school_name || 'Unknown School' });
      }
    }
  } else if (allowedSchools.length > 0) {
    for (const s of allowedSchools) {
      const key = String(s.school_id);
      if (!seenSchools.has(key)) {
        seenSchools.add(key);
        schoolOptions.push({ id: key, name: s.school_name });
      }
    }
  }

  // ── Branch options: filtered by location + school ──
  let branchOptions: string[] = [];

  if (isAdminLevel && allBranchesData.length > 0) {
    let filtered = allBranchesData;

    // Filter by location
    if (selectedLocation !== 'All') {
      filtered = filtered.filter(b => b.location_name === selectedLocation);
    }

    // Filter by selected school (for all admin-level roles)
    if (selectedSchoolId !== 'All') {
      filtered = filtered.filter(b => String(b.school_id) === selectedSchoolId);
    }

    branchOptions = ["All Branches", ...filtered.map(b => b.branch_name)];
  } else {
    // Non-admin level users (e.g. Franchise or Branch level users)
    let allowed = user?.allowed_branches || [];

    // Filter by selected school
    if (selectedSchoolId !== 'All') {
      allowed = allowed.filter((b: any) => String(b.school_id) === selectedSchoolId);
    }

    branchOptions = allowed.map((b: any) => b.branch_name);

    if (branchOptions.length === 0 && user?.branch) {
      branchOptions = [user.branch];
    }

    const hasMultiple = branchOptions.length > 1;
    const canViewAll = branchOptions.includes("All") || user?.branch === "All" || user?.allowed_branches?.some((b: any) => b.branch_name === "All");
    if (hasMultiple && !branchOptions.includes("All Branches") && (canViewAll || hasMultiple)) {
      branchOptions = ["All Branches", ...branchOptions.filter((b: string) => b !== 'All' && b !== 'All Branches')];
    }
  }

  const showDropdown = user && (isAdminLevel || branchOptions.length > 1);

  const branchLabel = isAllSchools ? 'All Branches' : (currentBranch !== 'All' ? currentBranch : (user.branch_name || user.branch || ''));

  const handleYearChange = (year: string) => {
    localStorage.setItem('academicYear', year);
    setSelectedYear(year);
    setYearDropdownOpen(false);
    window.location.reload();
  };

  const handleLocationChange = (loc: string) => {
    localStorage.setItem('currentLocation', loc);
    localStorage.setItem('currentSchool', 'All');
    localStorage.setItem('currentSchoolId', 'All');
    localStorage.setItem('currentBranch', 'All');
    setSelectedLocation(loc);
    setSelectedSchool('All');
    setSelectedSchoolId('All');
    setCurrentBranch('All');
    setLocationDropdownOpen(false);
    window.location.reload();
  };

  const handleSchoolChange = async (schoolId: string, schoolName: string) => {
    try {
      const sId = schoolId === 'All' ? null : Number(schoolId);

      let defaultBranchName = 'All';
      let defaultBranchId: string | null = null;

      if (sId !== null) {
        // Find branches for this school
        let schoolBranches: any[] = [];
        if (isAdminLevel && allBranchesData.length > 0) {
          schoolBranches = allBranchesData.filter(b => b.school_id === sId);
          if (selectedLocation !== 'All') {
            schoolBranches = schoolBranches.filter(b => b.location_name === selectedLocation);
          }
        } else {
          schoolBranches = (user.allowed_branches || []).filter((b: any) => b.school_id === sId);
        }

        if (schoolBranches.length > 0) {
          defaultBranchName = schoolBranches[0].branch_name;
          defaultBranchId = String(schoolBranches[0].id || schoolBranches[0].branch_id);
        }
      }

      const bId = defaultBranchId ? Number(defaultBranchId) : null;
      await switchContext(sId, bId);

      localStorage.setItem('currentSchool', schoolName);
      localStorage.setItem('currentSchoolId', schoolId);

      localStorage.setItem('currentBranch', defaultBranchName);
      if (defaultBranchId) {
        localStorage.setItem('currentBranchId', defaultBranchId);
      } else {
        localStorage.removeItem('currentBranchId');
      }

      setSelectedSchool(schoolName);
      setSelectedSchoolId(schoolId);
      setCurrentBranch(defaultBranchName);
      setSchoolDropdownOpen(false);
      window.location.reload();
    } catch (err) {
      console.error("Context school switch failed:", err);
    }
  };

  const handleBranchChange = async (branchName: string) => {
    try {
      const val = branchName === 'All Branches' ? 'All' : branchName;
      let branchId: number | null = null;
      let schoolId: number | null = null;
      let schoolName: string | null = null;

      if (val !== 'All') {
        // Look up branch ID from allowed_branches first
        const allowedFound = user.allowed_branches?.find((b: any) => b.branch_name === branchName);
        if (allowedFound) {
          branchId = allowedFound.branch_id;
          schoolId = allowedFound.school_id;
          const sFound = allowedSchools.find((s: any) => s.school_id === schoolId);
          if (sFound) schoolName = sFound.school_name;
        } else {
          const found = allBranchesData.find(b => b.branch_name === branchName);
          if (found) {
            branchId = found.id || found.branch_id;
            schoolId = found.school_id;
            schoolName = found.school_name;
          }
        }
      }

      await switchContext(null, branchId);
      localStorage.setItem('currentBranch', val);
      if (branchId) {
        localStorage.setItem('currentBranchId', String(branchId));
      } else {
        localStorage.removeItem('currentBranchId');
      }

      if (val === 'All') {
        localStorage.removeItem('currentSchoolId');
        localStorage.removeItem('currentSchool');
        setSelectedSchool('All');
        setSelectedSchoolId('All');
      } else {
        if (schoolId) {
          localStorage.setItem('currentSchoolId', String(schoolId));
        }
        if (schoolName) {
          localStorage.setItem('currentSchool', schoolName);
        }
      }

      setCurrentBranch(val);
      setBranchDropdownOpen(false);
      window.location.reload();
    } catch (err) {
      console.error("Context branch switch failed:", err);
    }
  };

  // Dynamic Academic Years
  const [academicYearOptions, setAcademicYearOptions] = useState<string[]>([]);

  useEffect(() => {
    api.get('/org/academic-years')
      .then(res => {
        const yearsList = res.data.academic_years || [];
        const availableYearNames = yearsList.map((y: any) => y.name);
        setAcademicYearOptions(availableYearNames);

        if (availableYearNames.length === 0) return;

        const currentVersion = localStorage.getItem('academicYearDefaultVersion');
        const storedYear = localStorage.getItem('academicYear');

        let targetYear = storedYear;

        // If version bump happened AND the target default year is actually available in the DB
        if (currentVersion !== DEFAULT_ACADEMIC_YEAR) {
          if (availableYearNames.includes(DEFAULT_ACADEMIC_YEAR)) {
            // Safe to upgrade
            targetYear = DEFAULT_ACADEMIC_YEAR;
            localStorage.setItem('academicYearDefaultVersion', DEFAULT_ACADEMIC_YEAR);
          }
          // If not available in DB, we don't update the version key so it tries again later
        }

        // Ensure the target year is valid
        if (!targetYear || !availableYearNames.includes(targetYear)) {
          targetYear = availableYearNames.includes(DEFAULT_ACADEMIC_YEAR)
            ? DEFAULT_ACADEMIC_YEAR
            : availableYearNames[0];
        }

        if (targetYear !== storedYear) {
          localStorage.setItem('academicYear', targetYear as string);
          setSelectedYear(targetYear as string);
        } else if (storedYear) {
          setSelectedYear(storedYear);
        }
      })
      .catch(err => console.error("Failed to load academic years in Header", err));
  }, []);

  const years = academicYearOptions.length > 0 ? academicYearOptions : [];

  // Dynamic Locations
  const [locationList, setLocationList] = useState<string[]>(['All']);

  useEffect(() => {
    if (canManageGlobal) {
      api.get('/org/locations')
        .then(res => {
          const locs = res.data.locations || [];
          setLocationData(locs);
          const names = locs.map((l: any) => l.name);
          setLocationList(['All', ...names]);
        })
        .catch(err => console.error("Failed to load locations in Header", err));
    }
  }, [user.role]);

  useEffect(() => {
    if (isAdminLevel && allBranchesData.length > 0) {
      const branchLocations = Array.from(new Set(
        allBranchesData
          .map(b => b.location_name)
          .filter(name => name && name !== 'Unknown Location')
      ));

      setLocationList(branchLocations);

      // Auto-set selectedLocation if current value is invalid or 'All'
      const currentLoc = localStorage.getItem('currentLocation');
      if (!currentLoc || currentLoc === 'All' || !branchLocations.includes(currentLoc)) {
        const defaultLoc = branchLocations[0] || 'All';
        localStorage.setItem('currentLocation', defaultLoc);
        setSelectedLocation(defaultLoc);
      }
    }
  }, [allBranchesData, user.role]);

  /* ────────────────────────────────────────────────────────────────────────
     Presentation
     ──────────────────────────────────────────────────────────────────────── */
  const username: string = user.username || 'User';
  const roleLabel: string = user.role_name || user.role || '';
  const initials = username
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part: string) => part[0]?.toUpperCase())
    .join('') || 'U';

  const trail = findTrail(currentPage);
  const crumbs: Crumb[] = [];
  if (trail.section && trail.section.page !== currentPage) {
    const sectionPage = trail.section.page;
    crumbs.push({ label: trail.section.title, onClick: () => navigateTo(sectionPage) });
  }
  if (trail.group && trail.section && (trail.section.groups?.length ?? 0) > 1) {
    crumbs.push({ label: trail.group.title });
  }
  crumbs.push({ label: trail.title });

  const showLocationPicker = canManageSchool && locationList.length > 1;
  const showSchoolPicker = isSuperAdmin || schoolOptions.length > 1;
  const branchDisplay = currentBranch === 'All' ? 'All Branches' : currentBranch;
  const branchSelectValue = currentBranch === 'All' ? 'All Branches' : currentBranch;

  const workspaceFields = (idPrefix: string) => (
    <div className="space-y-3.5">
      {showLocationPicker && (
        <div>
          <label htmlFor={`${idPrefix}-location`} className="label">Location</label>
          <select
            id={`${idPrefix}-location`}
            className="select"
            value={selectedLocation}
            onChange={(e) => handleLocationChange(e.target.value)}
          >
            {!locationList.includes(selectedLocation) && (
              <option value={selectedLocation}>{selectedLocation === 'All' ? 'All Locations' : selectedLocation}</option>
            )}
            {locationList.map(loc => (
              <option key={loc} value={loc}>{loc === 'All' ? 'All Locations' : loc}</option>
            ))}
          </select>
        </div>
      )}

      {showSchoolPicker && (
        <div>
          <label htmlFor={`${idPrefix}-school`} className="label">School</label>
          <select
            id={`${idPrefix}-school`}
            className="select"
            value={selectedSchoolId}
            onChange={(e) => {
              const id = e.target.value;
              if (id === 'All') {
                handleSchoolChange('All', 'All');
              } else {
                const match = schoolOptions.find(s => s.id === id);
                if (match) handleSchoolChange(match.id, match.name);
              }
            }}
          >
            <option value="All">All Schools</option>
            {selectedSchoolId !== 'All' && !schoolOptions.some(s => s.id === selectedSchoolId) && (
              <option value={selectedSchoolId}>{selectedSchool}</option>
            )}
            {schoolOptions.map(s => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
      )}

      <div>
        <label htmlFor={`${idPrefix}-branch`} className="label">Branch</label>
        {showDropdown ? (
          <select
            id={`${idPrefix}-branch`}
            className="select"
            value={branchSelectValue}
            onChange={(e) => handleBranchChange(e.target.value === 'All Branches' ? 'All' : e.target.value)}
          >
            {!branchOptions.includes(branchSelectValue) && (
              <option value={branchSelectValue}>{branchSelectValue}</option>
            )}
            {branchOptions.map((branch: string) => (
              <option key={branch} value={branch}>{branch}</option>
            ))}
          </select>
        ) : (
          <p id={`${idPrefix}-branch`} className="flex h-10 items-center rounded-md border border-neutral-200 bg-neutral-50 px-3 text-sm text-neutral-700">
            {branchDisplay}
          </p>
        )}
      </div>

      <div>
        <label htmlFor={`${idPrefix}-year`} className="label">Academic year</label>
        <select
          id={`${idPrefix}-year`}
          className="select"
          value={selectedYear}
          onChange={(e) => handleYearChange(e.target.value)}
        >
          {!years.includes(selectedYear) && <option value={selectedYear}>{selectedYear}</option>}
          {years.map(year => (
            <option key={year} value={year}>{year}</option>
          ))}
        </select>
      </div>

      <p className="field-hint">Changing the workspace reloads the page with the new selection.</p>
    </div>
  );

  return (
    <header
      className="app-chrome chrome-solid relative z-header shrink-0 border-b"
      data-chrome={chromeMode}
      style={{ '--school-accent': themeColor, paddingTop: 'var(--safe-top)' } as React.CSSProperties}
    >
      <div className="flex h-[var(--header-h)] items-center gap-2 px-3 sm:gap-3 sm:px-4">
        {/* Menu (phone / tablet) */}
        <button type="button" onClick={onOpenMenu} className="btn-icon on-chrome-icon lg:hidden" aria-label="Open navigation menu">
          <MenuIcon className="h-5 w-5" />
        </button>

        {/* School identity */}
        <a
          href="#dashboard"
          onClick={(e) => { e.preventDefault(); navigateTo('dashboard'); }}
          className={`hidden min-w-0 shrink-0 items-center gap-2.5 rounded-lg sm:flex`}
          aria-label={`${schoolName} home`}
        >
          <img
            src={schoolLogo}
            alt=""
            className="h-9 w-auto max-w-[5.5rem] rounded-md bg-white object-contain p-0.5"
            onError={(e) => { (e.target as HTMLImageElement).src = Learnspacelogo1; }}
          />
          <span className="hidden min-w-0 leading-tight xl:block">
            <span className="on-chrome-text block max-w-[13rem] truncate text-sm font-semibold">{schoolName}</span>
            {branchLabel && <span className="on-chrome-muted block max-w-[13rem] truncate text-xs">{branchLabel}</span>}
          </span>
        </a>

        <span className="on-chrome-divider hidden h-6 w-px shrink-0 sm:block" aria-hidden="true" />

        {/* Breadcrumbs (page title on small screens) */}
        <Breadcrumbs items={crumbs} className="flex-1" />

        {/* Quick search */}
        <button
          type="button"
          onClick={onOpenSearch}
          className="on-chrome-btn hidden h-9 w-56 shrink-0 items-center gap-2 rounded-md border px-3 text-left text-sm xl:flex"
          aria-label="Search modules"
          aria-keyshortcuts="Control+K Meta+K"
        >
          <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="flex-1 truncate">Search modules…</span>
          <kbd className="rounded border px-1.5 py-0.5 text-[10px] font-medium">Ctrl K</kbd>
        </button>
        <button type="button" onClick={onOpenSearch} className="btn-icon on-chrome-icon xl:hidden" aria-label="Search modules">
          <Search className="h-5 w-5" aria-hidden="true" />
        </button>

        {/* Workspace switcher: location / school / branch / academic year */}
        <Dropdown
          className="hidden md:block"
          role="dialog"
          menuClassName="w-80 p-4"
          trigger={(props) => (
            <button
              type="button"
              {...props}
              aria-label={`Workspace: ${branchDisplay}, ${selectedYear}. Change`}
              className="on-chrome-btn flex h-9 max-w-[17rem] items-center gap-2 rounded-md border px-2.5 text-sm"
            >
              <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate font-medium">{branchDisplay}</span>
              <span className="shrink-0 opacity-60" aria-hidden="true">·</span>
              <span className="shrink-0 tabular-nums">{selectedYear}</span>
              <ChevronDownIcon className="h-4 w-4 shrink-0 opacity-80" />
            </button>
          )}
        >
          {() => (
            <div>
              <p className="section-title mb-3">Workspace</p>
              {workspaceFields('ws-desktop')}
            </div>
          )}
        </Dropdown>
        <button
          type="button"
          onClick={() => setWorkspaceSheetOpen(true)}
          className="btn-icon on-chrome-icon md:hidden"
          aria-label={`Workspace: ${branchDisplay}, ${selectedYear}. Change`}
        >
          <Building2 className="h-5 w-5" aria-hidden="true" />
        </button>
        <Modal
          open={workspaceSheetOpen}
          onClose={() => setWorkspaceSheetOpen(false)}
          title="Workspace"
          description={`${branchDisplay} · ${selectedYear}`}
        >
          {workspaceFields('ws-mobile')}
        </Modal>

        {/* Profile menu */}
        <Dropdown
          menuClassName="w-60"
          trigger={(props) => (
            <button
              type="button"
              {...props}
              className="on-chrome-icon flex h-9 shrink-0 items-center gap-2 rounded-full pl-0.5 pr-0.5 lg:pr-2"
              aria-label={`Account menu for ${username}`}
            >
              <span
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-xs font-semibold shadow-xs"
                style={{ color: 'var(--tint-a)' }}
                aria-hidden="true"
              >
                {initials}
              </span>
              <span className="hidden max-w-[8rem] truncate text-sm font-medium lg:inline">{username}</span>
              <ChevronDownIcon className="hidden h-4 w-4 opacity-80 lg:block" />
            </button>
          )}
        >
          {(close) => (
            <>
              <div className="border-b border-neutral-100 px-3 pb-2.5 pt-2">
                <p className="truncate text-sm font-semibold text-neutral-900">{username}</p>
                {roleLabel && <p className="truncate text-xs text-neutral-500">{roleLabel}</p>}
              </div>
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => { navigateTo('profile'); setProfileDropdownOpen(false); close(); }}
              >
                <UserIcon className="h-4 w-4 text-neutral-500" /> Profile
              </button>
              {installAvailable && (
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => { close(); install(); }}
                >
                  <Download className="h-4 w-4 text-neutral-500" aria-hidden="true" /> Install app
                </button>
              )}
              <div className="my-1 h-px bg-neutral-100" />
              <button type="button" role="menuitem" onClick={onLogout} className="menu-item text-danger-700 hover:bg-danger-50">
                <LogoutIcon className="h-4 w-4" /> Logout
              </button>
            </>
          )}
        </Dropdown>
      </div>
      {installDialog}
    </header>
  );
};

export default Header;
