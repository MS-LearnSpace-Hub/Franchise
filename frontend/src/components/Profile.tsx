import React, { useState, useEffect } from 'react';
import api from '../api';
import { useAuth } from '../contexts/AuthContext';

const Profile: React.FC = () => {
    // Username State
    const [username, setUsername] = useState('');
    const [originalUsername, setOriginalUsername] = useState('');
    const [usernameLoading, setUsernameLoading] = useState(false);
    const [usernameStatus, setUsernameStatus] = useState<{ type: 'success' | 'error' | '', msg: string }>({ type: '', msg: '' });

    // Password State
    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [passwordLoading, setPasswordLoading] = useState(false);
    const [passwordStatus, setPasswordStatus] = useState<{ type: 'success' | 'error' | '', msg: string }>({ type: '', msg: '' });

    // Add User State
    const [newUserUsername, setNewUserUsername] = useState('');
    const [newUserPassword, setNewUserPassword] = useState('');
    const [newUserEmail, setNewUserEmail] = useState('');
    const [newUserRole, setNewUserRole] = useState('User');
    const [newUserLocation, setNewUserLocation] = useState('');

    // Multi-Branch State
    const [availableBranches, setAvailableBranches] = useState<any[]>([]);
    const [selectedBranches, setSelectedBranches] = useState<string[]>([]);
    const [locationData, setLocationData] = useState<any[]>([]);

    const [addUserStatus, setAddUserStatus] = useState<{ type: 'success' | 'error' | '', msg: string }>({ type: '', msg: '' });
    const [addUserLoading, setAddUserLoading] = useState(false);
    const [isBranchLocked, setIsBranchLocked] = useState(false);

    const { user: authUser, hasPermission } = useAuth();
    const canManageUsers = hasPermission('system.users.user-management', 'write');

    useEffect(() => {
        const user = JSON.parse(localStorage.getItem('user') || '{}');
        const globalBranch = localStorage.getItem('currentBranch');

        // Set current user data
        if (user) {
            setUsername(user.username || '');
            setOriginalUsername(user.username || '');
        }

        // Fetch Branches & Locations
        const fetchData = async () => {
            try {
                const [branchRes, locRes] = await Promise.all([
                    api.get('/branches'),
                    api.get('/org/locations')
                ]);
                setAvailableBranches(branchRes.data.branches || []);
                setLocationData(locRes.data.locations || []);
            } catch (err) {
                console.error("Failed to fetch branches/locations", err);
            }
        };
        fetchData();

        // Fetch current user profile from API
        const fetchUserProfile = async () => {
            try {
                const response = await api.get('/users/profile');
                const userData = response.data.user || response.data;
                setUsername(userData.username || '');
                setOriginalUsername(userData.username || '');
            } catch (err) {
                console.error("Failed to fetch user profile", err);
            }
        };
        fetchUserProfile();

        // Branch locking logic
        if (canManageUsers) {
            if (globalBranch && globalBranch !== 'All') {
                setSelectedBranches([globalBranch]);
            } else {
                setIsBranchLocked(false);
            }
        } else {
            if (user.branch) {
                setSelectedBranches([user.branch]);
                setIsBranchLocked(true);
            }
        }
    }, []);

    // Auto-update location when specific branch is selected
    useEffect(() => {
        if (selectedBranches.includes('All')) {
            setNewUserLocation('All');
            return;
        }

        if (selectedBranches.length === 1 && locationData.length > 0) {
            const b = availableBranches.find(br =>
                br.branch_code?.toLowerCase() === selectedBranches[0].toLowerCase() ||
                br.branch_name?.toLowerCase() === selectedBranches[0].toLowerCase()
            );

            if (b) {
                const code = (b.location_code || '').toUpperCase();
                const matchedLoc = locationData.find((l: any) => l.code?.toUpperCase() === code);
                if (matchedLoc) {
                    setNewUserLocation(matchedLoc.name);
                }
            }
        } else if (selectedBranches.length === 0) {
            setNewUserLocation('');
        } else if (selectedBranches.length > 1) {
            setNewUserLocation('Multiple');
        }
    }, [selectedBranches, availableBranches, locationData]);

    // ==================== USERNAME HANDLERS ====================
    const handleSaveUsername = async () => {
        if (!username.trim()) {
            setUsernameStatus({ type: 'error', msg: 'Username cannot be empty' });
            return;
        }

        if (username.trim() === originalUsername) {
            setUsernameStatus({ type: 'error', msg: 'Username has not changed' });
            return;
        }

        setUsernameLoading(true);
        setUsernameStatus({ type: '', msg: '' });

        try {
            await api.put('/users/update-username', {
                username: username.trim()
            });

            // Update localStorage with new username
            const user = JSON.parse(localStorage.getItem('user') || '{}');
            user.username = username.trim();
            localStorage.setItem('user', JSON.stringify(user));

            setOriginalUsername(username.trim());
            setUsernameStatus({ type: 'success', msg: 'Username updated successfully!' });

        } catch (error: any) {
            const errMsg = error.response?.data?.error || error.response?.data?.message || 'Failed to update username';
            setUsernameStatus({ type: 'error', msg: errMsg });
        } finally {
            setUsernameLoading(false);
        }
    };

    const handleCancelUsername = () => {
        setUsername(originalUsername);
        setUsernameStatus({ type: '', msg: '' });
    };

    // ==================== PASSWORD HANDLERS ====================
    const handleSavePassword = async () => {
        if (!currentPassword) {
            setPasswordStatus({ type: 'error', msg: 'Current password is required' });
            return;
        }

        if (!newPassword) {
            setPasswordStatus({ type: 'error', msg: 'New password is required' });
            return;
        }

        if (newPassword.length < 8) {
            setPasswordStatus({ type: 'error', msg: 'Password must be at least 8 characters' });
            return;
        }

        if (newPassword !== confirmPassword) {
            setPasswordStatus({ type: 'error', msg: 'Passwords do not match' });
            return;
        }

        setPasswordLoading(true);
        setPasswordStatus({ type: '', msg: '' });

        try {
            await api.put('/users/update-password', {
                currentPassword,
                newPassword: newPassword
            });

            setPasswordStatus({ type: 'success', msg: 'Password updated successfully!' });
            setCurrentPassword('');
            setNewPassword('');
            setConfirmPassword('');

        } catch (error: any) {
            const errMsg = error.response?.data?.error || error.response?.data?.message || 'Failed to update password';
            setPasswordStatus({ type: 'error', msg: errMsg });
        } finally {
            setPasswordLoading(false);
        }
    };

    const handleCancelPassword = () => {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setPasswordStatus({ type: '', msg: '' });
    };

    // ==================== BRANCH TOGGLE HANDLER ====================
    const handleBranchToggle = (branchCode: string) => {
        if (isBranchLocked) return;

        if (branchCode === 'All') {
            if (selectedBranches.includes('All')) {
                setSelectedBranches([]);
            } else {
                setSelectedBranches(['All']);
            }
            return;
        }

        let newSelection = selectedBranches.filter(b => b !== 'All');
        if (selectedBranches.includes(branchCode)) {
            newSelection = newSelection.filter(b => b !== branchCode);
        } else {
            newSelection.push(branchCode);
        }
        setSelectedBranches(newSelection);
    };

    // ==================== ADD USER HANDLER ====================
    const handleAddUser = async (e: React.FormEvent) => {
        e.preventDefault();
        setAddUserStatus({ type: '', msg: '' });

        // Validation
        if (!newUserUsername.trim()) {
            setAddUserStatus({ type: 'error', msg: 'Username is required' });
            return;
        }

        if (!newUserPassword) {
            setAddUserStatus({ type: 'error', msg: 'Password is required' });
            return;
        }

        if (newUserPassword.length < 8) {
            setAddUserStatus({ type: 'error', msg: 'Password must be at least 8 characters' });
            return;
        }

        if (!newUserEmail.trim()) {
            setAddUserStatus({ type: 'error', msg: 'Email is required' });
            return;
        }

        if (selectedBranches.length === 0) {
            setAddUserStatus({ type: 'error', msg: 'Please select at least one branch' });
            return;
        }

        setAddUserLoading(true);

        const payload = {
            username: newUserUsername.trim(),
            password: newUserPassword,
            useremail: newUserEmail.trim(),
            branches: selectedBranches,
            branch: selectedBranches[0] || 'North',
            location: newUserLocation,
            role: newUserRole
        };

        console.log("Creating user with payload:", payload);

        try {
            await api.post('/users/add', payload);
            setAddUserStatus({ type: 'success', msg: 'User created successfully!' });

            // Reset form
            setNewUserUsername('');
            setNewUserPassword('');
            setNewUserEmail('');
            setSelectedBranches([]);
            setNewUserRole('User');
            setNewUserLocation('');

        } catch (error: any) {
            const errMsg = error.response?.data?.error || error.response?.data?.message || 'Failed to create user';
            setAddUserStatus({ type: 'error', msg: errMsg });
        } finally {
            setAddUserLoading(false);
        }
    };

    const handleResetAddUserForm = () => {
        setNewUserUsername('');
        setNewUserPassword('');
        setNewUserEmail('');
        setSelectedBranches([]);
        setNewUserRole('User');
        setNewUserLocation('');
        setAddUserStatus({ type: '', msg: '' });
    };

    return (
        <div className="page">
            <div className="page-header">
                <div className="min-w-0">
                    <h1 className="page-title">Change Username / Password</h1>
                    <p className="page-subtitle">Manage your sign-in details.</p>
                </div>
            </div>

            <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">

                    {/* ==================== CHANGE USERNAME FORM ==================== */}
                    <form onSubmit={(e) => e.preventDefault()}>
                        <div className="card card-body h-full space-y-4">
                            <h2 className="section-title">Change Username</h2>

                            {usernameStatus.msg && (
                                <div
                                    role={usernameStatus.type === 'success' ? 'status' : 'alert'}
                                    className={`alert ${usernameStatus.type === 'success' ? 'alert-success' : 'alert-danger'}`}
                                >
                                    {usernameStatus.msg}
                                </div>
                            )}

                            <div>
                                <label htmlFor="txtuserName" className="label">
                                    Username
                                </label>
                                <input
                                    type="text"
                                    id="txtuserName"
                                    name="txtuserName"
                                    maxLength={100}
                                    value={username}
                                    disabled={true}
                                    onChange={(e) => {
                                        setUsername(e.target.value);
                                        setUsernameStatus({ type: '', msg: '' });
                                    }}
                                    // disabled={usernameLoading}
                                    className="input disabled:bg-neutral-100"
                                />
                            </div>

                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                <button
                                    type="button"
                                    onClick={handleSaveUsername}
                                    disabled={usernameLoading || username === originalUsername}
                                    className="btn btn-primary w-full sm:w-auto"
                                >
                                    {usernameLoading ? 'Saving...' : 'Save'}
                                </button>
                                <button
                                    type="button"
                                    onClick={handleCancelUsername}
                                    disabled={usernameLoading || username === originalUsername}
                                    className="btn btn-secondary w-full sm:w-auto"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    </form>

                    {/* ==================== CHANGE PASSWORD FORM ==================== */}
                    <form onSubmit={(e) => e.preventDefault()}>
                        <div className="card card-body h-full space-y-4">
                            <h2 className="section-title">Change Password</h2>

                            {passwordStatus.msg && (
                                <div
                                    role={passwordStatus.type === 'success' ? 'status' : 'alert'}
                                    className={`alert ${passwordStatus.type === 'success' ? 'alert-success' : 'alert-danger'}`}
                                >
                                    {passwordStatus.msg}
                                </div>
                            )}

                            <div className="grid grid-cols-1 gap-4">
                                <div>
                                    <label htmlFor="txtCurrentPassword" className="label label-required">
                                        Current Password
                                    </label>
                                    <input
                                        type="password"
                                        id="txtCurrentPassword"
                                        name="txtCurrentPassword"
                                        autoComplete="current-password"
                                        maxLength={99}
                                        value={currentPassword}
                                        onChange={(e) => {
                                            setCurrentPassword(e.target.value);
                                            setPasswordStatus({ type: '', msg: '' });
                                        }}
                                        disabled={passwordLoading}
                                        placeholder="Enter current password"
                                        className="input disabled:bg-neutral-100"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="txtNewPassword" className="label label-required">
                                        New Password
                                    </label>
                                    <input
                                        type="password"
                                        id="txtNewPassword"
                                        name="txtNewPassword"
                                        autoComplete="new-password"
                                        maxLength={99}
                                        value={newPassword}
                                        onChange={(e) => {
                                            setNewPassword(e.target.value);
                                            setPasswordStatus({ type: '', msg: '' });
                                        }}
                                        disabled={passwordLoading}
                                        placeholder="Enter new password"
                                        className="input disabled:bg-neutral-100"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="txtConfirmPassword" className="label label-required">
                                        Confirm Password
                                    </label>
                                    <input
                                        type="password"
                                        id="txtConfirmPassword"
                                        name="txtConfirmPassword"
                                        autoComplete="new-password"
                                        maxLength={99}
                                        value={confirmPassword}
                                        onChange={(e) => {
                                            setConfirmPassword(e.target.value);
                                            setPasswordStatus({ type: '', msg: '' });
                                        }}
                                        disabled={passwordLoading}
                                        placeholder="Confirm new password"
                                        className="input disabled:bg-neutral-100"
                                    />
                                </div>
                            </div>

                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                <button
                                    type="button"
                                    onClick={handleSavePassword}
                                    disabled={passwordLoading || (!newPassword && !confirmPassword)}
                                    className="btn btn-primary w-full sm:w-auto"
                                >
                                    {passwordLoading ? 'Saving...' : 'Save Password'}
                                </button>
                                <button
                                    type="button"
                                    onClick={handleCancelPassword}
                                    disabled={passwordLoading || (!newPassword && !confirmPassword)}
                                    className="btn btn-secondary w-full sm:w-auto"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    </form>

                </div>

                {/* ==================== ADD USER SECTION (ADMIN ONLY) ==================== */}
                {canManageUsers && (
                    <div>
                        <div className="card card-body">
                            <h2 className="section-title mb-4">
                                Add New User
                            </h2>

                            {addUserStatus.msg && (
                                <div
                                    role={addUserStatus.type === 'success' ? 'status' : 'alert'}
                                    className={`alert mb-4 ${addUserStatus.type === 'success' ? 'alert-success' : 'alert-danger'}`}
                                >
                                    {addUserStatus.msg}
                                </div>
                            )}

                            <form onSubmit={handleAddUser}>
                                <div className="form-grid">

                                    {/* Username */}
                                    <div>
                                        <label htmlFor="newUserName" className="label label-required">
                                            Username
                                        </label>
                                        <input
                                            type="text"
                                            id="newUserName"
                                            autoComplete="off"
                                            value={newUserUsername}
                                            onChange={(e) => {
                                                setNewUserUsername(e.target.value);
                                                setAddUserStatus({ type: '', msg: '' });
                                            }}
                                            disabled={addUserLoading}
                                            className="input disabled:bg-neutral-100"
                                            placeholder="Enter username"
                                        />
                                    </div>

                                    {/* Password */}
                                    <div>
                                        <label htmlFor="newUserPassword" className="label label-required">
                                            Password
                                        </label>
                                        <input
                                            type="password"
                                            id="newUserPassword"
                                            autoComplete="new-password"
                                            value={newUserPassword}
                                            onChange={(e) => {
                                                setNewUserPassword(e.target.value);
                                                setAddUserStatus({ type: '', msg: '' });
                                            }}
                                            disabled={addUserLoading}
                                            className="input disabled:bg-neutral-100"
                                            placeholder="Enter password (min 8 chars)"
                                        />
                                    </div>

                                    {/* Email */}
                                    <div>
                                        <label htmlFor="newUserEmail" className="label label-required">
                                            Email
                                        </label>
                                        <input
                                            type="email"
                                            id="newUserEmail"
                                            value={newUserEmail}
                                            onChange={(e) => {
                                                setNewUserEmail(e.target.value);
                                                setAddUserStatus({ type: '', msg: '' });
                                            }}
                                            disabled={addUserLoading}
                                            className="input disabled:bg-neutral-100"
                                            placeholder="Enter user email"
                                        />
                                    </div>

                                    {/* Branch Selection */}
                                    <div role="group" aria-labelledby="newUserBranchesLabel">
                                        <span id="newUserBranchesLabel" className="label label-required">
                                            Allowed Branches
                                        </span>
                                        <div className="h-40 overflow-y-auto rounded-md border border-neutral-300 bg-white p-1.5">
                                            {/* All Branches Option */}
                                            <div className="flex min-h-[2.25rem] items-center gap-2 rounded px-2 py-1.5 hover:bg-neutral-50">
                                                <input
                                                    type="checkbox"
                                                    id="branch-all"
                                                    checked={selectedBranches.includes('All')}
                                                    onChange={() => handleBranchToggle('All')}
                                                    disabled={addUserLoading || isBranchLocked}
                                                    className="h-4 w-4 shrink-0 rounded border-neutral-300 text-primary-600 focus:ring-primary-500"
                                                />
                                                <label htmlFor="branch-all" className="min-w-0 flex-1 break-words text-sm font-medium text-neutral-700">
                                                    All Branches
                                                </label>
                                            </div>

                                            <hr className="my-1 border-neutral-200" />

                                            {/* Individual Branches */}
                                            {availableBranches.map((b) => (
                                                <div key={b.branch_code} className="flex min-h-[2.25rem] items-center gap-2 rounded px-2 py-1.5 hover:bg-neutral-50">
                                                    <input
                                                        type="checkbox"
                                                        id={`branch-${b.branch_code}`}
                                                        checked={selectedBranches.includes(b.branch_code)}
                                                        onChange={() => handleBranchToggle(b.branch_code)}
                                                        disabled={addUserLoading || isBranchLocked || selectedBranches.includes('All')}
                                                        className="h-4 w-4 shrink-0 rounded border-neutral-300 text-primary-600 focus:ring-primary-500"
                                                    />
                                                    <label htmlFor={`branch-${b.branch_code}`} className="min-w-0 flex-1 break-words text-sm text-neutral-700">
                                                        {b.branch_name}
                                                    </label>
                                                </div>
                                            ))}

                                            {availableBranches.length === 0 && (
                                                <p className="p-2 text-sm text-neutral-500">No branches available</p>
                                            )}
                                        </div>
                                        <p className="field-hint break-words">
                                            Selected: {selectedBranches.length === 0 ? 'None' : selectedBranches.join(', ')}
                                        </p>
                                    </div>

                                    {/* Location (Auto-filled) */}
                                    <div>
                                        <label htmlFor="newUserLocation" className="label">
                                            Location
                                        </label>
                                        <input
                                            type="text"
                                            id="newUserLocation"
                                            value={newUserLocation}
                                            onChange={(e) => setNewUserLocation(e.target.value)}
                                            disabled={addUserLoading}
                                            className="input bg-neutral-50 disabled:bg-neutral-100"
                                            placeholder="Auto-filled from branch"
                                            readOnly
                                        />
                                        <p className="field-hint">Auto-filled based on branch selection</p>
                                    </div>

                                    {/* Role */}
                                    <div>
                                        <label htmlFor="newUserRole" className="label">
                                            Role
                                        </label>
                                        <select
                                            id="newUserRole"
                                            value={newUserRole}
                                            onChange={(e) => setNewUserRole(e.target.value)}
                                            disabled={addUserLoading}
                                            className="select disabled:bg-neutral-100"
                                        >
                                            <option value="User">User</option>
                                            <option value="Admin">Admin</option>
                                        </select>
                                    </div>
                                </div>

                                {/* Buttons */}
                                <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center">
                                    <button
                                        type="submit"
                                        disabled={addUserLoading}
                                        className="btn btn-primary w-full sm:w-auto"
                                    >
                                        {addUserLoading ? 'Creating...' : 'Create User'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleResetAddUserForm}
                                        disabled={addUserLoading}
                                        className="btn btn-secondary w-full sm:w-auto"
                                    >
                                        Reset
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default Profile;
