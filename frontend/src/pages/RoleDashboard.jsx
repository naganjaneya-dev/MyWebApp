import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import APIClient from '../api/client';
import {
  AlertCircle,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  GraduationCap,
  UserCheck,
  Users,
} from '../components/Icons';
import { announcementsForRole } from '../data/announcements';
import AttendanceRecoveryPlan from '../components/AttendanceRecoveryPlan';
import { useCurrency } from '../utils/currency';
import { formatDisplayName } from '../utils/displayName';

const numberFormatter = new Intl.NumberFormat('en-US');
const weekdayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const currentWeekday = () => String(((new Date().getDay() + 6) % 7) + 1);

const formatDate = (value) => {
  if (!value) return 'Date not set';
  const parsed = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(parsed.getTime())
    ? 'Date not set'
    : new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(parsed);
};

const formatTime = (value) => String(value ?? '').slice(0, 5) || 'Time not set';
const minutesFromTime = (value) => {
  const [hours, minutes] = String(value ?? '').slice(0, 5).split(':').map(Number);
  return Number.isFinite(hours) && Number.isFinite(minutes) ? hours * 60 + minutes : null;
};

const displayMetric = (metric, formatCurrency) => {
  if (metric.value === null || metric.value === undefined || metric.value === '') return 'No records';
  if (metric.format === 'currency') return formatCurrency(Number(metric.value) || 0);
  if (metric.format === 'percent') return `${Number(metric.value).toFixed(1)}%`;
  if (metric.format === 'number') return numberFormatter.format(Number(metric.value) || 0);
  return metric.value;
};

const roleCopy = {
  teacher: {
    title: 'Teacher Dashboard',
    heading: 'Your teaching day, at a glance.',
    description: 'Your assigned classes, students, subjects, and schedule for this academic year.',
    icon: UserCheck,
  },
  student: {
    title: 'Student Dashboard',
    heading: 'Your learning, all in one place.',
    description: 'See your current class, attendance, subjects, and upcoming exams.',
    icon: GraduationCap,
  },
  parent: {
    title: 'Parent Dashboard',
    heading: 'Stay up to date with your children.',
    description: 'Review your children’s attendance, weekly schedules, fee balances, exams, and school notices.',
    icon: Users,
  },
};

export default function RoleDashboard() {
  const { formatCurrency } = useCurrency();
  const role = (localStorage.getItem('role') ?? '').trim().toLowerCase();
  const copy = roleCopy[role] ?? roleCopy.student;
  const RoleIcon = copy.icon;
  const [dashboard, setDashboard] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedStudentWeekday, setSelectedStudentWeekday] = useState(currentWeekday);
  const [selectedParentChildId, setSelectedParentChildId] = useState('');

  useEffect(() => {
    let active = true;
    const loadDashboard = async (isRefresh = false) => {
      if (isRefresh && active) setRefreshing(true);
      try {
        const { data } = await APIClient.get('/dashboard/me');
        if (active) {
          setDashboard(data);
          setError('');
        }
      } catch (requestError) {
        if (active) {
          setError(requestError.response?.data?.detail || 'Your dashboard could not be loaded. Check the API connection and try again.');
        }
      } finally {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    };

    loadDashboard();
    const poll = window.setInterval(() => loadDashboard(true), 60_000);
    return () => {
      active = false;
      window.clearInterval(poll);
    };
  }, [refreshKey]);

  const metrics = dashboard?.metrics ?? [];
  const displayName = formatDisplayName(dashboard?.display_name || localStorage.getItem('user_name') || role);
  const schedule = dashboard?.schedule ?? [];
  const teacherTodaySchedule = schedule
    .filter((item) => String(item.day_of_week) === currentWeekday())
    .sort((left, right) => String(left.start_time ?? '').localeCompare(String(right.start_time ?? '')));
  const teacherSectionsById = new Map((dashboard?.sections ?? []).map((section) => [String(section.id), section]));
  const now = new Date();
  const minutesNow = now.getHours() * 60 + now.getMinutes();
  const scheduleAttendanceState = (item) => {
    const section = teacherSectionsById.get(String(item.section_id));
    const totalStudents = Number(section?.students) || 0;
    const markedStudents = Number(section?.attendance_marked) || 0;
    if (totalStudents > 0 && markedStudents >= totalStudents) {
      return { label: 'Marked', classes: 'bg-emerald-100 text-emerald-700' };
    }
    const start = minutesFromTime(item.start_time);
    const end = minutesFromTime(item.end_time);
    if (start !== null && end !== null && minutesNow >= start && minutesNow < end) {
      return { label: 'Now', classes: 'bg-indigo-100 text-indigo-700' };
    }
    if (start !== null && minutesNow < start) {
      return { label: 'Next', classes: 'bg-slate-200 text-slate-700' };
    }
    return { label: 'Mark attendance', classes: 'bg-amber-100 text-amber-800' };
  };
  const exams = dashboard?.upcoming_exams ?? [];
  const attendance = dashboard?.attendance ?? [];
  const children = dashboard?.children ?? [];
  const selectedParentChild = children.find((child) => String(child.id) === selectedParentChildId) ?? children[0] ?? null;
  const subjects = dashboard?.subjects ?? [];
  const selectedStudentDayName = weekdayNames[Number(selectedStudentWeekday) - 1] || 'Selected day';
  const selectedStudentSchedule = schedule
    .filter((item) => String(item.day_of_week) === selectedStudentWeekday)
    .sort((left, right) => String(left.start_time ?? '').localeCompare(String(right.start_time ?? '')));
  const currentDate = new Date();
  const todayKey = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(currentDate.getDate()).padStart(2, '0')}`;
  const familyAnnouncements = announcementsForRole(role, {
    linkedGrades: children.map((child) => child.grade),
  })
    .filter((announcement) => announcement.date >= todayKey)
    .slice(0, 3);

  return (
    <div className="space-y-7">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-indigo-900 via-indigo-800 to-purple-900 p-7 text-white shadow-xl sm:p-8">
        <div className="pointer-events-none absolute -right-12 -top-20 h-72 w-72 rounded-full bg-white/5 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div>
            <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-indigo-100">
              <RoleIcon className="h-4 w-4" />
              {dashboard?.academic_year ? `Academic Year ${dashboard.academic_year}` : 'School portal'}
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{copy.heading}</h1>
            <p className="mt-2 max-w-2xl text-sm text-indigo-100">{copy.description}</p>
            <p className="mt-3 text-sm text-indigo-200">Welcome, {displayName}.</p>
          </div>
          <button
            type="button"
            onClick={() => { setRefreshing(true); setRefreshKey((current) => current + 1); }}
            disabled={refreshing || loading}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-sm font-semibold text-white transition hover:bg-white/20 disabled:cursor-wait disabled:opacity-60"
          >
            <RefreshIcon className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh dashboard
          </button>
        </div>
      </section>

      {error && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-medium text-rose-700">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!error && dashboard && !dashboard.profile_linked && (
        <div role="status" className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">Your account is not linked to a {role} profile yet.</p>
            <p className="mt-1 text-amber-800">{dashboard.message} No other students’ or staff members’ personal records are shown here.</p>
          </div>
        </div>
      )}

      <section aria-label={`${copy.title} metrics`} className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric, index) => {
          const icons = role === 'student'
            ? [GraduationCap, CheckCircle2, Calendar, BookOpen]
            : [Users, Calendar, CreditCard, BookOpen];
          const Icon = icons[index % icons.length];
          return (
            <article key={metric.label} className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                <Icon className="h-5 w-5" />
              </div>
              <p className="text-sm font-medium text-slate-500">{metric.label}</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{loading ? '—' : displayMetric(metric, formatCurrency)}</p>
              <p className="mt-2 text-xs text-slate-400">{metric.detail}</p>
            </article>
          );
        })}
        {loading && !metrics.length && Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-40 animate-pulse rounded-3xl border border-slate-200 bg-white" />
        ))}
      </section>

      {role === 'parent' && <AttendanceRecoveryPlan children={children} academicYear={dashboard?.academic_year} />}

      {role === 'parent' && (
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
          <SectionHeading icon={Users} title="Linked Students" subtitle="Only students linked to your parent account are listed." />
          {children.length ? (
            <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {children.map((child) => (
                <article key={child.id} className="rounded-2xl border border-slate-100 bg-slate-50 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-bold text-slate-900">{child.name}</h3>
                      <p className="mt-1 text-sm text-slate-500">{child.grade || 'Class not assigned'} · {child.admission_number}</p>
                    </div>
                    <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">{child.status}</span>
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 text-sm">
                    <div><p className="text-xs text-slate-400">Attendance</p><p className="mt-1 font-semibold text-slate-800">{child.attendance_rate == null ? 'No records' : `${Number(child.attendance_rate).toFixed(1)}%`}</p></div>
                    <div><p className="text-xs text-slate-400">Outstanding fees</p><p className="mt-1 font-semibold text-slate-800">{formatCurrency(Number(child.outstanding_balance) || 0)}</p></div>
                  </div>
                  <details className="mt-4 border-t border-slate-200 pt-3">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-indigo-700">
                      <span>Weekly student schedule</span>
                      <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs">{child.schedule?.length ?? 0} lessons</span>
                    </summary>
                    {child.schedule?.length ? (
                      <div className="mt-3 max-h-64 divide-y divide-slate-200 overflow-y-auto">
                        {child.schedule.map((lesson, index) => (
                          <div key={`${lesson.day_of_week}-${lesson.start_time}-${lesson.subject_name}-${index}`} className="py-3 first:pt-1 last:pb-1">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-800">{lesson.subject_name || 'Class'}</p>
                                <p className="mt-1 text-xs text-slate-500">{weekdayNames[Number(lesson.day_of_week) - 1] || 'Day not set'} · {formatTime(lesson.start_time)}–{formatTime(lesson.end_time)}</p>
                              </div>
                              <p className="shrink-0 text-right text-xs text-slate-500">{lesson.teacher_name || lesson.room_number || ''}</p>
                            </div>
                            {lesson.teacher_name && lesson.room_number && <p className="mt-1 text-xs text-slate-400">Room {lesson.room_number}</p>}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-3 rounded-xl bg-white px-3 py-4 text-center text-xs text-slate-500">No timetable has been published for this student yet.</p>
                    )}
                  </details>
                </article>
              ))}
            </div>
          ) : <EmptyState loading={loading} text="No student profiles are linked to this parent account." />}
        </section>
      )}

      {(role === 'teacher' || role === 'student') && (
        <section className="grid gap-6 xl:grid-cols-2">
          {role === 'teacher' && (
            <Panel icon={Users} title="My Classes" subtitle="Sections assigned to you this academic year">
              {dashboard?.sections?.length ? (
                <div className="mt-4 divide-y divide-slate-100">
                  {dashboard.sections.map((section) => (
                    <div key={section.id} className="flex items-center justify-between gap-4 py-4 first:pt-1 last:pb-1">
                      <div><p className="font-semibold text-slate-800">{section.class_name} · {section.section_name}</p><p className="mt-1 text-xs text-slate-500">{numberFormatter.format(Number(section.students) || 0)} active students</p></div>
                      <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">{numberFormatter.format(Number(section.attendance_marked) || 0)} marked today</span>
                    </div>
                  ))}
                </div>
              ) : <EmptyState loading={loading} text="No classes have been assigned to your teacher profile." />}
            </Panel>
          )}
          {role === 'student' && (
            <Panel icon={BookOpen} title="My Subjects" subtitle="Subjects for your current class and academic year">
              {subjects.length ? (
                <div className="mt-4 divide-y divide-slate-100">
                  {subjects.map((subject) => (
                    <div key={`${subject.code || subject.name}-${subject.teacher_name || ''}`} className="flex items-center justify-between gap-4 py-3 first:pt-1 last:pb-1">
                      <div><p className="font-semibold text-slate-800">{subject.name}</p><p className="mt-1 text-xs text-slate-500">{subject.code || 'Subject'}</p></div>
                      <p className="text-right text-xs text-slate-500">{subject.teacher_name || 'Teacher not assigned'}</p>
                    </div>
                  ))}
                </div>
              ) : <EmptyState loading={loading} text="No subjects are assigned to your current class yet." />}
            </Panel>
          )}
          {role === 'teacher' ? (
            <Panel icon={Calendar} title="Teaching Schedule" subtitle="Today's lessons with time-based attendance states">
              {teacherTodaySchedule.length ? (
                <div className="mt-4 divide-y divide-slate-100">
                  {teacherTodaySchedule.map((item, index) => (
                    <Link to={`/attendance?section=${encodeURIComponent(item.section_id)}`} key={`${item.day_of_week}-${item.start_time}-${item.subject_name}-${index}`} className="flex items-start gap-3 rounded-xl py-4 first:pt-1 last:pb-1 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-300">
                      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><Clock className="h-4 w-4" /></div>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-slate-800">{item.subject_name || `${item.class_name} ${item.section_name}`}</p>
                        <p className="mt-1 text-xs text-slate-500">{weekdayNames[Number(item.day_of_week) - 1] || 'Day not set'} · {formatTime(item.start_time)}–{formatTime(item.end_time)}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-xs text-slate-500">{`${item.class_name} ${item.section_name}`}</p>
                        <span className={`mt-1 inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${scheduleAttendanceState(item).classes}`}>{scheduleAttendanceState(item).label}</span>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : <EmptyState loading={loading} text="No lessons are scheduled for today." />}
            </Panel>
          ) : (
            <Panel icon={Calendar} title="My Timetable" subtitle="Your lessons for the selected weekday">
              <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm font-semibold text-slate-700">{selectedStudentDayName}&rsquo;s timetable</p>
                <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500 sm:flex-row sm:items-center sm:gap-2">
                  Weekday
                  <select
                    value={selectedStudentWeekday}
                    onChange={(event) => setSelectedStudentWeekday(event.target.value)}
                    className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium normal-case tracking-normal text-slate-800 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 sm:w-auto"
                    aria-label="Select timetable weekday"
                  >
                    {weekdayNames.map((weekday, index) => (
                      <option key={weekday} value={String(index + 1)}>{weekday}</option>
                    ))}
                  </select>
                </label>
              </div>
              {selectedStudentSchedule.length ? (
                <div className="mt-3 divide-y divide-slate-100">
                  {selectedStudentSchedule.map((item, index) => (
                    <div key={`${item.day_of_week}-${item.start_time}-${item.subject_name}-${index}`} className="flex items-start gap-3 py-4 first:pt-1 last:pb-1">
                      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><Clock className="h-4 w-4" /></div>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-slate-800">{item.subject_name || `${item.class_name} ${item.section_name}`}</p>
                        <p className="mt-1 text-xs text-slate-500">{formatTime(item.start_time)}–{formatTime(item.end_time)}</p>
                      </div>
                      <div className="shrink-0 text-right text-xs text-slate-500">
                        <p>{item.teacher_name || 'Teacher not assigned'}</p>
                        {item.room_number && <p className="mt-1 text-slate-400">Room {item.room_number}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              ) : <EmptyState loading={loading} text={`No lessons are scheduled for ${selectedStudentDayName}.`} />}
            </Panel>
          )}
        </section>
      )}

      {role === 'parent' && (
        <section className="grid gap-6 xl:grid-cols-2">
          <Panel icon={Calendar} title="Upcoming Exams" subtitle="Exam dates for your linked students">
            {exams.length ? <ExamList exams={exams} showStudent /> : <EmptyState loading={loading} text="There are no upcoming exams for linked students." />}
          </Panel>
          <Panel icon={Bell} title="Family Announcements" subtitle="School notices relevant to parents and guardians">
            {familyAnnouncements.length ? (
              <div className="mt-4 divide-y divide-slate-100">
                {familyAnnouncements.map((announcement) => (
                  <div key={announcement.id} className="py-3 first:pt-1 last:pb-1">
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-semibold text-slate-800">{announcement.title}</p>
                      <span className="shrink-0 text-xs text-slate-400">{formatDate(announcement.date)}</span>
                    </div>
                    <p className="mt-1 text-xs leading-5 text-slate-500">{announcement.summary}</p>
                  </div>
                ))}
                <Link to="/announcements" className="mt-2 inline-flex text-sm font-semibold text-indigo-600 hover:text-indigo-700">View all family announcements →</Link>
              </div>
            ) : <EmptyState loading={loading} text="There are no announcements for parents right now." />}
          </Panel>
          <Panel icon={CheckCircle2} title="At a glance" subtitle="Combined details for your linked students">
            <div className="mt-4 rounded-2xl bg-slate-50 p-5">
              <p className="text-sm text-slate-500">Linked student profiles</p>
              <p className="mt-1 text-3xl font-bold text-slate-900">{numberFormatter.format(children.length)}</p>
              <p className="mt-2 text-sm text-slate-500">Combined outstanding balance</p>
              <p className="mt-1 text-xl font-bold text-slate-900">{formatCurrency(Number(dashboard?.fees?.outstanding_balance) || 0)}</p>
              <Link to="/fees" className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700">
                <CreditCard className="h-4 w-4" /> Review and pay fees
              </Link>
            </div>
          </Panel>
        </section>
      )}

      {role === 'parent' && (
        <Panel icon={BookOpen} title="Homework" subtitle="Assignments for the selected child">
          {children.length > 1 && (
            <label className="mt-4 flex max-w-md flex-col gap-2 text-sm font-semibold text-slate-700">
              Select child
              <select
                value={selectedParentChild ? String(selectedParentChild.id) : ''}
                onChange={(event) => setSelectedParentChildId(event.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                aria-label="Select child to view homework"
              >
                {children.map((child) => <option key={child.id} value={String(child.id)}>{child.name} · {child.grade || 'Class not assigned'}</option>)}
              </select>
            </label>
          )}
          {selectedParentChild && children.length === 1 && <p className="mt-4 text-sm font-semibold text-slate-700">{selectedParentChild.name} · {selectedParentChild.grade || 'Class not assigned'}</p>}
          <HomeworkList homework={selectedParentChild?.homework ?? []} loading={loading} emptyText="There is no homework for this child yet." />
        </Panel>
      )}

      {role === 'student' && (
        <section className="grid gap-6 xl:grid-cols-2">
          <Panel icon={Calendar} title="Upcoming Exams" subtitle="Scheduled examinations for your current class">
            {exams.length ? <ExamList exams={exams} /> : <EmptyState loading={loading} text="There are no upcoming exams scheduled for your class." />}
          </Panel>
          <Panel icon={CheckCircle2} title="Recent Attendance" subtitle="Your latest attendance records">
            {attendance.length ? (
              <div className="mt-4 divide-y divide-slate-100">
                {attendance.map((record) => (
                  <div key={`${record.attendance_date}-${record.status}`} className="flex items-center justify-between gap-4 py-3 first:pt-1 last:pb-1">
                    <div><p className="font-semibold text-slate-800">{formatDate(record.attendance_date)}</p><p className="mt-1 text-xs text-slate-500">{record.remarks || 'Attendance recorded'}</p></div>
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${record.status === 'PRESENT' || record.status === 'LATE' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{record.status.replaceAll('_', ' ')}</span>
                  </div>
                ))}
              </div>
            ) : <EmptyState loading={loading} text="No attendance records are available yet." />}
          </Panel>
        </section>
      )}

      {role === 'student' && (
        <Panel icon={BookOpen} title="Homework" subtitle="Assignments for your current class">
          <HomeworkList homework={dashboard?.homework ?? []} loading={loading} emptyText="There is no homework for your class yet." />
        </Panel>
      )}

      {role === 'teacher' && (
        <Panel icon={Calendar} title="Upcoming Exams" subtitle="Examination schedule for your assigned sections">
          {exams.length ? <ExamList exams={exams} /> : <EmptyState loading={loading} text="No upcoming exams are scheduled for your assigned sections." />}
        </Panel>
      )}
    </div>
  );
}

function SectionHeading({ icon: Icon, title, subtitle }) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><Icon className="h-5 w-5" /></div>
      <div><h2 className="text-lg font-bold text-slate-900">{title}</h2><p className="mt-1 text-sm text-slate-500">{subtitle}</p></div>
    </div>
  );
}

function Panel({ icon, title, subtitle, children }) {
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
      <SectionHeading icon={icon} title={title} subtitle={subtitle} />
      {children}
    </section>
  );
}

function EmptyState({ loading, text }) {
  return <div className="mt-4 rounded-2xl bg-slate-50 px-5 py-8 text-center text-sm text-slate-500">{loading ? 'Loading your records…' : text}</div>;
}

function ExamList({ exams, showStudent = false }) {
  return (
    <div className="mt-4 divide-y divide-slate-100">
      {exams.map((exam, index) => (
        <div key={`${exam.exam_name}-${exam.subject_name}-${exam.exam_date}-${exam.student_id || index}`} className="flex items-start justify-between gap-4 py-4 first:pt-1 last:pb-1">
          <div className="min-w-0">
            <p className="font-semibold text-slate-800">{exam.exam_name} · {exam.subject_name}</p>
            {showStudent && <p className="mt-1 text-xs text-slate-500">{exam.student_name}</p>}
          </div>
          <span className="shrink-0 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">{formatDate(exam.exam_date)}</span>
        </div>
      ))}
    </div>
  );
}

function HomeworkList({ homework, loading, emptyText }) {
  return homework.length ? (
    <div className="mt-4 divide-y divide-slate-100">
      {homework.map((item) => (
        <article key={item.id} className="py-4 first:pt-1 last:pb-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="font-semibold text-slate-800">{item.title || 'Homework'}</h3>
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">{formatDate(item.assigned_date)}</span>
          </div>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">{item.description}</p>
          {item.teacher_name && <p className="mt-2 text-xs text-slate-400">Posted by {item.teacher_name}</p>}
        </article>
      ))}
    </div>
  ) : <EmptyState loading={loading} text={emptyText} />;
}

function RefreshIcon(props) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M20 7v5h-5" />
      <path d="M4 17v-5h5" />
      <path d="M5.6 9a7 7 0 0 1 11.6-2L20 12M4 12l2.8 5a7 7 0 0 0 11.6-2" />
    </svg>
  );
}
