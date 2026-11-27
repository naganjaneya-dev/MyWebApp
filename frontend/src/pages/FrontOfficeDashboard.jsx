import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import APIClient from '../api/client';
import { AlertCircle, ArrowRight, Calendar, Users, UserCheck } from '../components/Icons';

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const formatDate = (value) => {
  if (!value) return '—';
  const parsed = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(parsed);
};

const formatDuration = (value) => {
  const minutes = Number(value);
  if (minutes === 60) return '1 hour';
  if (minutes === 90) return '1 hour 30 minutes';
  if (minutes === 120) return '2 hours';
  return `${minutes} minutes`;
};

export default function FrontOfficeDashboard() {
  const [counts, setCounts] = useState({ students: null, teachers: null });
  const [loadError, setLoadError] = useState('');
  const [timingDate, setTimingDate] = useState(today);
  const [timingRequests, setTimingRequests] = useState([]);
  const [timingLoading, setTimingLoading] = useState(true);
  const [timingError, setTimingError] = useState('');
  const [timingReloadKey, setTimingReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    const requests = [
      APIClient.get('/students'),
      APIClient.get('/teachers'),
    ];
    Promise.allSettled(requests).then(([studentsResult, teachersResult]) => {
      if (!active) return;
      const studentsLoaded = studentsResult.status === 'fulfilled';
      const teachersLoaded = teachersResult.status === 'fulfilled';
      setCounts({
        students: studentsLoaded ? studentsResult.value.data.length : null,
        teachers: teachersLoaded ? teachersResult.value.data.length : null,
      });
      if (!studentsLoaded || !teachersLoaded) {
        setLoadError('Some available directory totals could not be loaded.');
      } else {
        setLoadError('');
      }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const loadTimingRequests = async () => {
      setTimingLoading(true);
      setTimingError('');
      try {
        const { data } = await APIClient.get('/leave-requests/timing/front-office', {
          params: { request_date: timingDate },
        });
        if (active) setTimingRequests(data.requests ?? []);
      } catch (error) {
        if (active) {
          setTimingRequests([]);
          setTimingError(error.response?.data?.detail || 'Approved attendance timing changes could not be loaded.');
        }
      } finally {
        if (active) setTimingLoading(false);
      }
    };
    loadTimingRequests();
    return () => { active = false; };
  }, [timingDate, timingReloadKey]);

  const sections = [
    {
      key: 'students',
      title: 'Student Admissions',
      description: 'Register students, assign them to a configured class section, and add guardian contacts.',
      count: counts.students,
      countLabel: 'students in the directory',
      href: '/students',
      action: 'Open student directory',
      icon: Users,
      tone: 'bg-indigo-50 text-indigo-600',
    },
    {
      key: 'teachers',
      title: 'Teacher Records',
      description: 'Add teachers, capture their contact details, and review the faculty directory.',
      count: counts.teachers,
      countLabel: 'teachers in the directory',
      href: '/teachers',
      action: 'Open teacher directory',
      icon: UserCheck,
      tone: 'bg-emerald-50 text-emerald-600',
    },
  ];

  return (
    <div className="space-y-7">
      <section className="rounded-3xl bg-gradient-to-r from-indigo-900 via-indigo-800 to-teal-800 p-7 text-white shadow-xl sm:p-9">
        <span className="inline-flex rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-indigo-100">Admissions and staff records</span>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight">Front Office Dashboard</h1>
        <p className="mt-2 max-w-2xl text-sm text-indigo-100">Add student and teacher records, then review the directory details available to your role.</p>
      </section>

      {loadError && (
        <div role="status" className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      <section aria-label="Front Office tasks" className="grid gap-5 lg:grid-cols-2">
        {sections.map((section) => {
          const Icon = section.icon;
          return (
            <article key={section.title} className="flex flex-col rounded-3xl border border-slate-200 bg-white p-6 shadow-xs sm:p-7">
              <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${section.tone}`}><Icon className="h-6 w-6" /></span>
              <div className="mt-5 flex-1">
                <h2 className="text-xl font-bold text-slate-900">{section.title}</h2>
                <p className="mt-2 text-sm leading-6 text-slate-500">{section.description}</p>
                <p className="mt-5 text-sm font-semibold text-slate-700">
                  {section.count === null ? '—' : new Intl.NumberFormat().format(section.count)}
                  <span className="ml-2 font-normal text-slate-500">{section.countLabel}</span>
                </p>
              </div>
              <Link to={section.href} className="mt-6 inline-flex items-center justify-between rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-indigo-700">
                <span>{section.action}</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </article>
          );
        })}
      </section>

      <section aria-label="Approved attendance timing changes" className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs sm:p-7">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-600"><Calendar className="h-5 w-5" /></span>
            <div>
              <h2 className="text-xl font-bold text-slate-900">Approved timing changes</h2>
              <p className="mt-1 text-sm text-slate-500">See who is approved to arrive late or leave early, so Front Office can plan for the day.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
              <span className="mb-1.5 block">Date</span>
              <input type="date" value={timingDate} onChange={(event) => setTimingDate(event.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800 outline-none focus:border-indigo-600 focus:bg-white" />
            </label>
            <button type="button" onClick={() => setTimingReloadKey((value) => value + 1)} className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-50">Refresh</button>
          </div>
        </div>

        {timingError ? (
          <div role="alert" className="mt-5 flex items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{timingError}</span>
          </div>
        ) : timingLoading ? (
          <div className="py-10 text-center text-sm text-slate-500">Loading approved timing changes...</div>
        ) : timingRequests.length ? (
          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            {timingRequests.map((request) => {
              const isStudent = request.subject_type === 'student';
              const lateArrival = request.request_type === 'LATE_ARRIVAL';
              return (
                <article key={request.id} className="rounded-2xl border border-slate-200 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${isStudent ? 'bg-indigo-50 text-indigo-700' : 'bg-emerald-50 text-emerald-700'}`}>{isStudent ? 'Student' : 'Teacher'}</span>
                      <h3 className="mt-3 font-bold text-slate-900">{request.person_name || 'School member'}</h3>
                      <p className="mt-1 text-sm text-slate-500">{isStudent ? request.admission_number || 'Student record' : request.employee_number ? `Employee ${request.employee_number}` : 'Teacher record'}</p>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${lateArrival ? 'bg-amber-50 text-amber-700' : 'bg-sky-50 text-sky-700'}`}>{lateArrival ? 'Late arrival' : 'Early departure'}</span>
                  </div>
                  <div className="mt-4 grid gap-2 text-sm text-slate-600 sm:grid-cols-2">
                    <p><strong className="text-slate-800">Date:</strong> {formatDate(request.request_date)}</p>
                    <p><strong className="text-slate-800">Duration:</strong> {formatDuration(request.duration_minutes)}</p>
                    {request.class_name && <p className="sm:col-span-2"><strong className="text-slate-800">Class:</strong> {request.class_name} · Section {request.section_name}</p>}
                    {request.approved_by && <p className="sm:col-span-2"><strong className="text-slate-800">Approved by:</strong> {request.approved_by}</p>}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="mt-6 rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-5 py-10 text-center text-sm text-slate-500">No approved late-arrival or early-departure changes are recorded for {formatDate(timingDate)}.</div>
        )}
      </section>
    </div>
  );
}
