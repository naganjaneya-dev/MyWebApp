import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import Login from './pages/Login';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const StaffPayrollDetails = lazy(() => import('./pages/StaffPayrollDetails'));
const SchoolCapacityPlan = lazy(() => import('./pages/SchoolCapacityPlan'));
const SchoolOperationsCost = lazy(() => import('./pages/SchoolOperationsCost'));
const Calendar = lazy(() => import('./pages/Calendar'));
const Announcements = lazy(() => import('./pages/Announcements'));
const Messages = lazy(() => import('./pages/Messages'));
const CircularsSchedules = lazy(() => import('./pages/CircularsSchedules'));
const Stationery = lazy(() => import('./pages/Stationery'));
const Students = lazy(() => import('./pages/Students'));
const NewAdmission = lazy(() => import('./pages/NewAdmission'));
const Teachers = lazy(() => import('./pages/Teachers'));
const FeePayment = lazy(() => import('./pages/FeePayment'));
const EmployeeSalaries = lazy(() => import('./pages/EmployeeSalaries'));
const TeacherSalarySlip = lazy(() => import('./pages/TeacherSalarySlip'));
const Academics = lazy(() => import('./pages/Academics'));
const Attendance = lazy(() => import('./pages/Attendance'));
const LeaveRequests = lazy(() => import('./pages/LeaveRequests'));
const NonTeachingStaff = lazy(() => import('./pages/NonTeachingStaff'));
const ParentConcerns = lazy(() => import('./pages/ParentConcerns'));
const ChangePassword = lazy(() => import('./pages/ChangePassword'));
const Permissions = lazy(() => import('./pages/Permissions'));
const StaffAccounts = lazy(() => import('./pages/StaffAccounts'));
const UserAccounts = lazy(() => import('./pages/UserAccounts'));
const Marks = lazy(() => import('./pages/Marks'));
const Homework = lazy(() => import('./pages/Homework'));

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<div role="status" className="app-surface flex min-h-screen items-center justify-center text-sm text-slate-500">Loading page...</div>}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/change-password" element={<ChangePassword />} />

          {/* Protected layout routes */}
          <Route element={<Layout />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/staff-payroll" element={<StaffPayrollDetails />} />
            <Route path="/school-capacity" element={<SchoolCapacityPlan />} />
            <Route path="/school-operations-cost" element={<SchoolOperationsCost />} />
            <Route path="/calendar" element={<Calendar />} />
            <Route path="/announcements" element={<Announcements />} />
            <Route path="/messages" element={<Messages />} />
            <Route path="/circulars-schedules" element={<CircularsSchedules />} />
            <Route path="/stationery" element={<Stationery />} />
            <Route path="/students" element={<Students />} />
            <Route path="/new-admission" element={<NewAdmission />} />
            <Route path="/teachers" element={<Teachers />} />
            <Route path="/staff-accounts" element={<StaffAccounts />} />
            <Route path="/user-accounts" element={<UserAccounts />} />
            <Route path="/permissions" element={<Permissions />} />
            <Route path="/fees" element={<FeePayment />} />
            <Route path="/salaries" element={<EmployeeSalaries />} />
            <Route path="/salary-slip" element={<TeacherSalarySlip />} />
            <Route path="/academics" element={<Academics />} />
            <Route path="/attendance" element={<Attendance />} />
            <Route path="/leave-requests" element={<LeaveRequests />} />
            <Route path="/non-teaching-staff" element={<NonTeachingStaff />} />
            <Route path="/parent-concerns" element={<ParentConcerns />} />
            <Route path="/marks" element={<Marks />} />
            <Route path="/homework" element={<Homework />} />
          </Route>

          {/* Fallback route */}
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
