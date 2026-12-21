import React, { useState, useEffect } from 'react';
import { useSchool } from '../contexts/SchoolContext';
import { UserIcon, CurrencyRupeeIcon } from './icons';
import api from '../api';
import ClassBreakdownChart from './ClassBreakdownChart';

const SummaryCard: React.FC<{ title: string; value: string | number; icon: React.ReactNode; color: string; loading?: boolean }> = ({ title, value, icon, color, loading }) => (
    <div className="kpi">
        <div className="kpi-icon" style={{ backgroundColor: `${color}1A`, color }} aria-hidden="true">
            {icon}
        </div>
        <div className="min-w-0">
            <p className="kpi-label">{title}</p>
            {loading ? (
                <span className="skeleton mt-1.5 block h-7 w-24" aria-label="Loading" role="status" />
            ) : (
                <p className="kpi-value truncate">{typeof value === 'number' ? value.toLocaleString('en-IN') : value}</p>
            )}
        </div>
    </div>
);


const SummaryBar: React.FC = () => {
    const { students, loading } = useSchool();
    const [presentToday, setPresentToday] = useState(0);

    // Read selected branch from localStorage (matches api.ts usage)
    const currentBranch = (localStorage.getItem('currentBranch') || 'All').trim();
    const normalizedBranch = currentBranch.toLowerCase();
    const isAll = !normalizedBranch || normalizedBranch.startsWith('all');

    // Resolve Branch Name from ID (SAFE fix for Mixed Data)
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    const allowed = user.allowed_branches || [];
    let targetBranchName = currentBranch;

    if (Array.isArray(allowed)) {
        const branchObj = allowed.find((b: any) => String(b.branch_id) === currentBranch);
        if (branchObj) targetBranchName = branchObj.branch_name;
    }

    const filteredStudents = isAll
        ? students
        : students.filter(s => {
            const sBranch = (s.branch || '').toLowerCase().trim();
            return sBranch === normalizedBranch || sBranch === targetBranchName.toLowerCase().trim();
        });

    const totalStudents = filteredStudents.length;

    const totalDues = filteredStudents.reduce((total, student) => {
        return total + (student.total_due || 0);
    }, 0);

    useEffect(() => {
        const fetchAttendance = async () => {
            try {
                const today = new Date().toISOString().split('T')[0];
                const res = await api.get(`/attendance?date=${today}`);
                const attendanceMap = res.data.attendance || {};
                
                // If branch filter is applied, we only count students who are in the filtered list
                // The attendanceMap contains student_id -> status
                const filteredStudentIds = new Set(filteredStudents.map(s => s.student_id));
                
                const count = Object.entries(attendanceMap).filter(([studentId, status]) => {
                    return filteredStudentIds.has(Number(studentId)) && status === 'Present';
                }).length;
                
                setPresentToday(count);
            } catch (err) {
                console.error('Failed to fetch today\'s attendance:', err);
                setPresentToday(0);
            }
        };

        fetchAttendance();
    }, [filteredStudents]); // Re-run when filtered students change (e.g. branch change)

    return (
        <div className="space-y-4 sm:space-y-6">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
            <SummaryCard
                title="Total Students"
                value={totalStudents}
                icon={<UserIcon className="w-5 h-5" />}
                color="#334ca8"
                loading={loading}
            />
            <SummaryCard
                title="Total Fee Dues"
                value={totalDues}
                icon={<CurrencyRupeeIcon className="w-5 h-5" />}
                color="#bf372e"
                loading={loading}
            />

            <SummaryCard
                title="Total Present Students"
                value={presentToday}
                icon={<UserIcon className="w-5 h-5" />}
                color="#077d43"
                loading={loading}
            />

        </div>
        {!loading && <ClassBreakdownChart students={filteredStudents} />}
        </div>
    );
};

export default SummaryBar;
