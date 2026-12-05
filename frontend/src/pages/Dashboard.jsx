import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Users,
  GraduationCap,
  UserCheck,
  BookOpen,
  TrendingUp,
  Clock,
  Calendar,
  FileText
} from '../components/Icons';
import APIClient from '../api/client';
import MetricDetailsDialog from '../components/MetricDetailsDialog';
import AcademicAnalyticsDialog from '../components/AcademicAnalyticsDialog';
import ReportDialog from '../components/ReportDialog';
import { announcements } from '../data/announcements';
import RoleDashboard from './RoleDashboard';
import BackOfficeDashboard from './BackOfficeDashboard';
import FrontOfficeDashboard from './FrontOfficeDashboard';
import PrincipalDashboard from './PrincipalDashboard';
import CorrespondentDashboard from './CorrespondentDashboard';
import { formatPrincipalAccountName } from '../utils/displayName';
import { isAdministratorRole, isBackOfficeRole, isFrontOfficeRole, normalizeRole } from '../utils/roles';

const numberFormatter = new Intl.NumberFormat('en-US');
const formatDate = (dateValue) => {
  if (!dateValue) return 'Not recorded';
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(new Date(`${dateValue}T00:00:00`));
};

export default function Dashboard() {
  const role = normalizeRole(localStorage.getItem('role'));
  const location = useLocation();
  if (role === 'super_admin') return <CorrespondentDashboard />;
  if (isAdministratorRole(role)) {
    const showAnalytics = new URLSearchParams(location.search).get('view') === 'analytics';
    return showAnalytics ? <AdminDashboard /> : <PrincipalDashboard />;
  }
  if (isFrontOfficeRole(role)) return <FrontOfficeDashboard />;
  if (isBackOfficeRole(role)) return <BackOfficeDashboard />;
  return <RoleDashboard />;
}

function AdminDashboard() {
  const navigate = useNavigate();
  const [isReportDialogOpen, setIsReportDialogOpen] = useState(false);
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(true);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [selectedMetric, setSelectedMetric] = useState(null);
  const [selectedAcademicMetric, setSelectedAcademicMetric] = useState(null);

  useEffect(() => {
    let isCurrent = true;

    const loadSummary = async () => {
      setIsRefreshing(true);
      try {
        const { data } = await APIClient.get('/dashboard/summary');
        if (!isCurrent) return;
        setSummary(data);
        setSummaryError('');
      } catch {
        if (isCurrent) setSummaryError('Live dashboard data could not be loaded. Check that the API is running and try again.');
      } finally {
        if (isCurrent) setIsRefreshing(false);
      }
    };

    loadSummary();
    const pollInterval = window.setInterval(loadSummary, 30_000);
    return () => {
      isCurrent = false;
      window.clearInterval(pollInterval);
    };
  }, [refreshVersion]);

  // Keep the dashboard renderable while an already-running API process is
  // serving the older summary shape; the updated API supplies this object.
  const teacherAttendance = summary?.teacher_attendance ?? {
    attendance_date: null,
    active_teachers: summary?.teachers?.active ?? 0,
    recorded: 0,
    eligible: 0,
    present: 0,
    late: 0,
    absent: 0,
    on_leave: 0,
    not_marked: 0,
    attendance_rate: null,
    unavailable: true,
  };

  const stats = summary ? [
    {
      id: 'students',
      title: 'Total Students',
      value: numberFormatter.format(summary.students.total),
      badge: `+${numberFormatter.format(summary.students.added_this_month)}`,
      change: summary.students.added_this_month
        ? `${numberFormatter.format(summary.students.added_this_month)} added this month`
        : 'No students added this month',
      isPositive: true,
      icon: Users,
      color: 'bg-indigo-500/10 text-indigo-600',
    },
    {
      id: 'teachers',
      title: 'Active Teachers',
      value: numberFormatter.format(summary.teachers.active),
      badge: `+${numberFormatter.format(summary.teachers.added_this_month)}`,
      change: summary.teachers.added_this_month
        ? `${numberFormatter.format(summary.teachers.added_this_month)} added this month`
        : 'No teachers added this month',
      isPositive: true,
      icon: GraduationCap,
      color: 'bg-emerald-500/10 text-emerald-600',
    },
    {
      id: 'attendance',
      title: 'Attendance Rate',
      value: summary.attendance.attendance_rate === null ? '-' : `${summary.attendance.attendance_rate.toFixed(1)}%`,
      badge: summary.attendance.recorded ? `${numberFormatter.format(summary.attendance.recorded)} marked` : 'No records',
      change: summary.attendance.recorded
        ? `${numberFormatter.format(summary.attendance.present)} present today`
        : 'No attendance marked today',
      isPositive: summary.attendance.attendance_rate === null || summary.attendance.attendance_rate >= 90,
      icon: UserCheck,
      color: 'bg-purple-500/10 text-purple-600',
    },
    {
      id: 'teacher-attendance',
      title: 'Teacher Attendance Rate',
      value: teacherAttendance.attendance_rate === null ? '-' : `${teacherAttendance.attendance_rate.toFixed(1)}%`,
      badge: teacherAttendance.unavailable ? 'API update needed' : teacherAttendance.recorded ? `${numberFormatter.format(teacherAttendance.recorded)} marked` : 'No records',
      change: teacherAttendance.unavailable
        ? 'Restart the API to load teacher attendance'
        : teacherAttendance.recorded
          ? `${numberFormatter.format(teacherAttendance.present)} present · ${numberFormatter.format(teacherAttendance.absent)} absent`
          : 'No teacher attendance marked today',
      isPositive: teacherAttendance.attendance_rate === null || teacherAttendance.attendance_rate >= 90,
      icon: UserCheck,
      color: 'bg-violet-500/10 text-violet-600',
    },
  ] : [
    { id: 'students', title: 'Total Students', value: '-', badge: 'Loading', change: 'Loading live student records', isPositive: true, icon: Users, color: 'bg-indigo-500/10 text-indigo-600' },
    { id: 'teachers', title: 'Active Teachers', value: '-', badge: 'Loading', change: 'Loading live teacher records', isPositive: true, icon: GraduationCap, color: 'bg-emerald-500/10 text-emerald-600' },
    { id: 'attendance', title: 'Attendance Rate', value: '-', badge: 'Loading', change: 'Loading today attendance', isPositive: true, icon: UserCheck, color: 'bg-purple-500/10 text-purple-600' },
    { id: 'teacher-attendance', title: 'Teacher Attendance Rate', value: '-', badge: 'Loading', change: 'Loading teacher attendance', isPositive: true, icon: UserCheck, color: 'bg-violet-500/10 text-violet-600' },
  ];

  const metricDetails = summary ? {
    students: {
      title: 'Total Student Details',
      description: 'Live counts from the student registration records.',
      rows: [
        { label: 'All student records', value: numberFormatter.format(summary.students.total) },
        { label: 'Active', value: numberFormatter.format(summary.students.active) },
        { label: 'Inactive', value: numberFormatter.format(summary.students.inactive) },
        { label: 'Transferred', value: numberFormatter.format(summary.students.transferred) },
        { label: 'Withdrawn', value: numberFormatter.format(summary.students.withdrawn) },
        { label: 'Added this month', value: numberFormatter.format(summary.students.added_this_month) },
        { label: 'Added last month', value: numberFormatter.format(summary.students.added_last_month) },
      ],
    },
    teachers: {
      title: 'Teacher Details',
      description: 'Live counts from the teacher employment records.',
      rows: [
        { label: 'All teacher records', value: numberFormatter.format(summary.teachers.total) },
        { label: 'Active', value: numberFormatter.format(summary.teachers.active) },
        { label: 'Inactive', value: numberFormatter.format(summary.teachers.inactive) },
        { label: 'On leave', value: numberFormatter.format(summary.teachers.on_leave) },
        { label: 'Left', value: numberFormatter.format(summary.teachers.left) },
        { label: 'Added this month', value: numberFormatter.format(summary.teachers.added_this_month) },
        { label: 'Added last month', value: numberFormatter.format(summary.teachers.added_last_month) },
      ],
    },
    attendance: {
      title: 'Attendance Rate Details',
      description: `Live attendance for ${formatDate(summary.attendance.attendance_date)}. Half-day records count as half attendance.`,
      rows: [
        { label: 'Attendance rate', value: summary.attendance.attendance_rate === null ? 'No records yet' : `${summary.attendance.attendance_rate.toFixed(1)}%` },
        { label: 'Records marked today', value: numberFormatter.format(summary.attendance.recorded) },
        { label: 'Present', value: numberFormatter.format(summary.attendance.present) },
        { label: 'Late', value: numberFormatter.format(summary.attendance.late) },
        { label: 'Half day', value: numberFormatter.format(summary.attendance.half_day) },
        { label: 'Absent', value: numberFormatter.format(summary.attendance.absent) },
        { label: 'Excused', value: numberFormatter.format(summary.attendance.excused) },
      ],
    },
    'teacher-attendance': {
      title: 'Teacher Attendance Details',
      description: teacherAttendance.unavailable
        ? 'The running API has not loaded teacher attendance dashboard data yet. Restart the API to display live details.'
        : `Live staff attendance for ${formatDate(teacherAttendance.attendance_date)}. Teachers on leave are excluded from the attendance-rate denominator; unmarked teachers are not counted absent.`,
      rows: [
        { label: 'Attendance rate', value: teacherAttendance.unavailable ? 'API update required' : teacherAttendance.attendance_rate === null ? 'No eligible records yet' : `${teacherAttendance.attendance_rate.toFixed(1)}%` },
        { label: 'Active teachers', value: numberFormatter.format(teacherAttendance.active_teachers) },
        { label: 'Attendance marked', value: numberFormatter.format(teacherAttendance.recorded) },
        { label: 'Present', value: numberFormatter.format(teacherAttendance.present) },
        { label: 'Late', value: numberFormatter.format(teacherAttendance.late) },
        { label: 'Absent', value: numberFormatter.format(teacherAttendance.absent) },
        { label: 'On leave', value: numberFormatter.format(teacherAttendance.on_leave) },
        { label: 'Not marked', value: numberFormatter.format(teacherAttendance.not_marked) },
      ],
    },
  } : null;

  const academics = summary?.academics ?? {
    classes: 0,
    sections: 0,
    subjects: 0,
    teaching_assignments: 0,
    exams: 0,
    scheduled_exam_subjects: 0,
    timetable_entries: 0,
    class_breakdown: [],
  };

  const academicStats = [
    {
      id: 'classes',
      title: 'Configured Classes',
      value: numberFormatter.format(academics.classes),
      badge: `${numberFormatter.format(academics.sections)} sections`,
      change: academics.classes ? 'Current academic year' : 'No classes configured yet',
      icon: BookOpen,
      color: 'bg-sky-500/10 text-sky-600',
    },
    {
      id: 'subjects',
      title: 'Subjects',
      value: numberFormatter.format(academics.subjects),
      badge: `${numberFormatter.format(academics.teaching_assignments)} assigned`,
      change: academics.subjects ? 'Subject curriculum' : 'No subjects configured yet',
      icon: GraduationCap,
      color: 'bg-emerald-500/10 text-emerald-600',
    },
    {
      id: 'assignments',
      title: 'Teaching Assignments',
      value: numberFormatter.format(academics.teaching_assignments),
      badge: `${numberFormatter.format(academics.timetable_entries)} lessons`,
      change: academics.teaching_assignments ? 'Class subject assignments' : 'No assignments scheduled yet',
      icon: UserCheck,
      color: 'bg-violet-500/10 text-violet-600',
    },
    {
      id: 'exams',
      title: 'Scheduled Exam Subjects',
      value: numberFormatter.format(academics.scheduled_exam_subjects),
      badge: `${numberFormatter.format(academics.exams)} exams`,
      change: academics.scheduled_exam_subjects ? 'Scheduled for this year' : 'No exam subjects scheduled yet',
      icon: Calendar,
      color: 'bg-amber-500/10 text-amber-600',
    },
  ];

  const academicMetricDetails = summary ? {
    classes: {
      title: 'Configured Classes',
      description: 'Configured classes and active student enrollment for the current academic year.',
      rows: [
        { label: 'Configured classes', value: numberFormatter.format(academics.classes) },
        { label: 'Class sections', value: numberFormatter.format(academics.sections) },
        { label: 'Active students', value: numberFormatter.format(academics.class_breakdown.reduce((total, item) => total + item.students, 0)) },
      ],
      chartTitle: 'Active students by class',
      chart: academics.class_breakdown.map((item) => ({
        label: item.class_name,
        value: item.students,
        detail: `${numberFormatter.format(item.sections)} section${item.sections === 1 ? '' : 's'}`,
      })),
    },
    subjects: {
      title: 'Subjects',
      description: 'Subject definitions and the classes where they have been configured for the current academic year.',
      rows: [
        { label: 'Subject definitions', value: numberFormatter.format(academics.subjects) },
        { label: 'Teaching assignments', value: numberFormatter.format(academics.teaching_assignments) },
        { label: 'Classes with subjects', value: numberFormatter.format(academics.class_breakdown.filter((item) => item.subjects > 0).length) },
      ],
      chartTitle: 'Subjects configured by class',
      chart: academics.class_breakdown.map((item) => ({
        label: item.class_name,
        value: item.subjects,
        detail: `${numberFormatter.format(item.teaching_assignments)} teaching assignment${item.teaching_assignments === 1 ? '' : 's'}`,
      })),
    },
    assignments: {
      title: 'Teaching Assignments',
      description: 'Class, section, subject, and teacher assignments configured for the current academic year.',
      rows: [
        { label: 'Teaching assignments', value: numberFormatter.format(academics.teaching_assignments) },
        { label: 'Timetable lessons', value: numberFormatter.format(academics.timetable_entries) },
        { label: 'Configured sections', value: numberFormatter.format(academics.sections) },
      ],
      chartTitle: 'Teaching assignments by class',
      chart: academics.class_breakdown.map((item) => ({
        label: item.class_name,
        value: item.teaching_assignments,
        detail: `${numberFormatter.format(item.subjects)} configured subject${item.subjects === 1 ? '' : 's'}`,
      })),
    },
    exams: {
      title: 'Scheduled Exam Subjects',
      description: 'Examinations and subject papers scheduled for the current academic year.',
      rows: [
        { label: 'Examinations', value: numberFormatter.format(academics.exams) },
        { label: 'Scheduled subjects', value: numberFormatter.format(academics.scheduled_exam_subjects) },
        { label: 'Classes with exam papers', value: numberFormatter.format(academics.class_breakdown.filter((item) => item.scheduled_exam_subjects > 0).length) },
      ],
      chartTitle: 'Scheduled exam subjects by class',
      chart: academics.class_breakdown.map((item) => ({
        label: item.class_name,
        value: item.scheduled_exam_subjects,
        detail: `${numberFormatter.format(item.sections)} configured section${item.sections === 1 ? '' : 's'}`,
      })),
    },
  } : null;

  const latestAnnouncements = announcements.slice(0, 3);
  const newAnnouncementCount = announcements.filter((announcement) => announcement.isNew).length;

  return (
    <div className="space-y-8">
      {/* Welcome banner */}
      <div className="bg-gradient-to-r from-indigo-900 via-indigo-800 to-purple-900 rounded-3xl p-8 text-white shadow-xl relative overflow-hidden flex flex-col md:flex-row justify-between items-start md:items-center">
        <div className="absolute right-0 top-0 w-96 h-96 bg-white/5 rounded-full blur-3xl pointer-events-none"></div>
        <div className="relative z-10 mb-6 md:mb-0">
          <span className="inline-block px-3 py-1 rounded-full bg-indigo-500/30 text-indigo-200 text-xs font-semibold mb-3">
            {summary?.academic_year ? `Academic Year ${summary.academic_year}` : 'Academic year not set'}
          </span>
          <h1 className="text-3xl font-extrabold tracking-tight mb-2">Welcome back, {formatPrincipalAccountName(summary?.display_name) || 'Principal'}!</h1>
          <p className="text-indigo-200 text-sm max-w-xl">
            {summary
              ? summary.attendance.recorded
                ? `Live tracking: ${summary.attendance.attendance_rate.toFixed(1)}% attendance across ${numberFormatter.format(summary.attendance.recorded)} records today.`
                : 'Live tracking is ready. No attendance records have been marked today.'
              : 'Loading live student, teacher, and attendance records.'}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-indigo-100" aria-live="polite">
            <span className="rounded-full bg-white/10 px-3 py-1 font-semibold">
              {isRefreshing ? 'Refreshing live data...' : 'Live data up to date'}
            </span>
            {summary?.generated_at && <span>Updated {new Date(summary.generated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>}
            <button type="button" onClick={() => setRefreshVersion((version) => version + 1)} disabled={isRefreshing} className="font-semibold underline decoration-indigo-300 underline-offset-4 hover:text-white disabled:cursor-not-allowed disabled:opacity-60">
              Refresh now
            </button>
          </div>
        </div>
        <div className="relative z-10 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="bg-white/10 hover:bg-white/20 text-white font-semibold px-4 py-2.5 rounded-xl text-sm border border-white/10 transition-colors flex items-center space-x-2"
          >
            <Users className="w-4 h-4" />
            <span>Principal dashboard</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/calendar')}
            className="bg-white/10 hover:bg-white/20 text-white font-semibold px-4 py-2.5 rounded-xl text-sm border border-white/10 transition-colors flex items-center space-x-2"
          >
            <Calendar className="w-4 h-4" />
            <span>View Calendar</span>
          </button>
          <button
            type="button"
            onClick={() => setIsReportDialogOpen(true)}
            className="bg-white text-indigo-900 hover:bg-indigo-50 font-semibold px-4 py-2.5 rounded-xl text-sm shadow-lg transition-colors flex items-center space-x-2"
          >
            <FileText className="w-4 h-4" />
            <span>Generate Report</span>
          </button>
        </div>
      </div>

      {summaryError && (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-medium text-rose-700">
          {summaryError}
        </div>
      )}

      {/* Stats Grid */}
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <button
              key={stat.id}
              type="button"
              disabled={!summary}
              onClick={() => setSelectedMetric(stat.id)}
              className="rounded-3xl border border-slate-200 bg-white p-6 text-left shadow-xs transition-shadow hover:shadow-md focus:outline-none focus:ring-4 focus:ring-indigo-600/15 disabled:cursor-wait disabled:hover:shadow-xs"
              aria-label={`View ${stat.title.toLowerCase()} details`}
            >
              <div className="flex items-center justify-between mb-4">
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${stat.color}`}>
                  <Icon className="w-6 h-6" />
                </div>
                <span className={`text-xs font-bold px-2.5 py-1 rounded-full flex items-center space-x-1 ${
                  stat.isPositive ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'
                }`}>
                  <TrendingUp className="w-3 h-3" />
                  <span>{stat.badge}</span>
                </span>
              </div>
              <p className="text-sm font-medium text-slate-500 mb-1">{stat.title}</p>
              <h3 className="text-3xl font-bold text-slate-900">{stat.value}</h3>
              <p className="text-xs text-slate-400 mt-2">{stat.change}</p>
              <p className="mt-4 text-xs font-semibold text-indigo-600">View live details</p>
            </button>
          );
        })}
      </div>

      {/* Main Grid: Academic insights & announcements */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Academic overview (2 cols) */}
        <div className="lg:col-span-2 bg-white rounded-3xl border border-slate-200 p-6 shadow-xs">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h3 className="text-lg font-bold text-slate-900">Academic Overview</h3>
              <p className="text-xs text-slate-500">Current academic year configuration and exam readiness</p>
            </div>
            <button type="button" onClick={() => navigate('/academics')} className="text-sm font-semibold text-indigo-600 hover:text-indigo-700">
              Manage academics
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {academicStats.map((stat) => {
              const Icon = stat.icon;
              return (
                <button
                  key={stat.id}
                  type="button"
                  disabled={!summary}
                  onClick={() => setSelectedAcademicMetric(stat.id)}
                  className="rounded-2xl border border-slate-200 bg-slate-50 p-5 text-left transition-all hover:-translate-y-0.5 hover:border-indigo-200 hover:bg-white hover:shadow-md focus:outline-none focus:ring-4 focus:ring-indigo-600/15 disabled:cursor-wait disabled:hover:translate-y-0 disabled:hover:shadow-none"
                  aria-label={`View ${stat.title.toLowerCase()} chart`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className={`flex h-11 w-11 items-center justify-center rounded-2xl ${stat.color}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold text-slate-500 shadow-xs">{stat.badge}</span>
                  </div>
                  <p className="mt-5 text-sm font-medium text-slate-500">{stat.title}</p>
                  <p className="mt-1 text-3xl font-bold text-slate-900">{stat.value}</p>
                  <p className="mt-2 text-xs text-slate-400">{stat.change}</p>
                  <p className="mt-4 text-xs font-semibold text-indigo-600">View chart</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Announcements & Quick Notices (1 col) */}
        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-lg font-bold text-slate-900">Announcements</h3>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-600">
                {newAnnouncementCount} New
              </span>
            </div>

            <div className="space-y-4">
              {latestAnnouncements.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate('/announcements')}
                  className="w-full p-4 rounded-2xl bg-slate-50 border border-slate-100 hover:border-slate-200 hover:bg-slate-100 text-left transition-all"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md ${
                      item.urgent ? 'bg-rose-50 text-rose-600' : 'bg-indigo-50 text-indigo-600'
                    }`}>
                      {item.category}
                    </span>
                    <span className="text-xs text-slate-400 flex items-center space-x-1">
                      <Clock className="w-3 h-3" />
                      <span>{formatDate(item.date)}</span>
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-slate-800 leading-snug">{item.title}</h4>
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('/announcements')}
            className="w-full mt-6 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-3 rounded-xl text-sm transition-colors"
          >
            View All Announcements
          </button>
        </div>
      </div>

      {isReportDialogOpen && (
        <ReportDialog
          onClose={() => setIsReportDialogOpen(false)}
          academicYear={summary?.academic_year ? `Academic Year ${summary.academic_year}` : 'Academic year not set'}
          reportScope="school"
        />
      )}

      {selectedMetric && metricDetails && (
        <MetricDetailsDialog metric={metricDetails[selectedMetric]} onClose={() => setSelectedMetric(null)} />
      )}

      {selectedAcademicMetric && academicMetricDetails && (
        <AcademicAnalyticsDialog metric={academicMetricDetails[selectedAcademicMetric]} onClose={() => setSelectedAcademicMetric(null)} />
      )}
    </div>
  );
}
