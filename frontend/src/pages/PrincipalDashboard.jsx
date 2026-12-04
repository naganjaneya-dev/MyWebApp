import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CalendarCheck,
  CreditCard,
  FileText,
  RefreshCw,
  ShieldCheck,
  Star,
  TrendingUp,
  UsersRound,
  X,
} from 'lucide-react';
import APIClient from '../api/client';
import ReportDialog from '../components/ReportDialog';
import { useCurrency } from '../utils/currency';

const numberFormatter = new Intl.NumberFormat('en-US');
const percent = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
  ? `${Math.round(Number(value))}%`
  : '—';

function dateLabel(value, options = { weekday: 'short' }) {
  if (!value) return '';
  const parsed = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? '' : new Intl.DateTimeFormat(undefined, options).format(parsed);
}

function formatExceptionDate(value) {
  return dateLabel(value, { month: 'short', day: 'numeric' }) || 'Date unavailable';
}

function localDateValue(value = new Date()) {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function TeacherAttendanceDialog({ onClose }) {
  const today = localDateValue();
  const [attendanceDate, setAttendanceDate] = useState(today);
  const [teachers, setTeachers] = useState([]);
  const [selectedStatus, setSelectedStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    const loadAttendance = async () => {
      setLoading(true);
      setError('');
      try {
        const { data } = await APIClient.get('/attendance/teachers', {
          params: { attendance_date: attendanceDate },
        });
        if (active) setTeachers(data.teachers ?? []);
      } catch (requestError) {
        if (active) {
          setTeachers([]);
          setError(requestError.response?.data?.detail || 'Teacher attendance could not be loaded. Try again.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    loadAttendance();
    return () => { active = false; };
  }, [attendanceDate, refreshKey]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const counts = teachers.reduce((result, teacher) => {
    const status = String(teacher.status ?? '').toUpperCase();
    if (status === 'PRESENT') result.present += 1;
    else if (status === 'ABSENT') result.absent += 1;
    else if (status === 'LATE') result.late += 1;
    else if (status === 'ON_LEAVE') result.onLeave += 1;
    else result.notMarked += 1;
    return result;
  }, { present: 0, absent: 0, late: 0, onLeave: 0, notMarked: 0 });
  const listedTeachers = teachers.filter((teacher) => String(teacher.status ?? '').toUpperCase() === selectedStatus);
  const activeCount = teachers.length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-6" onMouseDown={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="teacher-attendance-dialog-title"
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-7"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 id="teacher-attendance-dialog-title" className="text-lg font-bold text-slate-900">Teacher attendance</h2>
            <p className="mt-1 text-sm text-slate-500">Daily present and absent overview</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close teacher attendance report" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800">
            <X className="h-5 w-5" />
          </button>
        </div>

        <label className="mt-5 flex w-fit flex-col gap-1 text-xs font-semibold text-slate-600">
          Attendance date
          <input
            type="date"
            value={attendanceDate}
            max={today}
            onChange={(event) => {
              setAttendanceDate(event.target.value);
              setSelectedStatus('');
            }}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-800"
          />
        </label>

        {error && (
          <div role="alert" className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <span>{error}</span>
            <button type="button" onClick={() => setRefreshKey((value) => value + 1)} className="font-semibold underline">Retry</button>
          </div>
        )}

        {loading ? (
          <div className="mt-6 rounded-xl bg-slate-50 px-4 py-12 text-center text-sm text-slate-500" role="status">Loading teacher attendance…</div>
        ) : !error ? (
          <>
            <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-800">Present and absent</h3>
                <span className="text-xs text-slate-500">{numberFormatter.format(activeCount)} active teachers</span>
              </div>
              <div className="mt-4 space-y-4" aria-label="Teacher attendance graph">
                {[
                  { key: 'PRESENT', label: 'Present', count: counts.present, color: 'bg-teal-500', text: 'text-teal-700' },
                  { key: 'ABSENT', label: 'Absent', count: counts.absent, color: 'bg-rose-500', text: 'text-rose-700' },
                ].map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setSelectedStatus(item.key)}
                    aria-label={`Show ${item.count} ${item.label.toLowerCase()} teachers`}
                    aria-pressed={selectedStatus === item.key}
                    className={`block w-full rounded-lg p-2 text-left transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${selectedStatus === item.key ? 'bg-white ring-1 ring-slate-200' : ''}`}
                  >
                    <span className="mb-2 flex items-center justify-between gap-3 text-sm">
                      <span className={`font-semibold ${item.text}`}>{item.label}</span>
                      <span className="font-bold text-slate-800">{numberFormatter.format(item.count)} <span className="text-xs font-medium text-slate-500">View names</span></span>
                    </span>
                    <span className="block h-3 overflow-hidden rounded-full bg-slate-200">
                      <span className={`block h-full rounded-full transition-[width] ${item.color}`} style={{ width: `${activeCount ? (item.count / activeCount) * 100 : 0}%` }} />
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-4 text-xs text-slate-500">
                Other records: {numberFormatter.format(counts.late)} late · {numberFormatter.format(counts.onLeave)} on leave · {numberFormatter.format(counts.notMarked)} not marked
              </p>
            </div>

            {selectedStatus && (
              <div className="mt-5 rounded-xl border border-slate-200 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-bold text-slate-800">{selectedStatus === 'PRESENT' ? 'Present' : 'Absent'} teachers</h3>
                  <button type="button" onClick={() => setSelectedStatus('')} className="text-sm font-semibold text-indigo-700 underline underline-offset-2">Back to graph</button>
                </div>
                {listedTeachers.length ? (
                  <ul className="mt-3 divide-y divide-slate-100">
                    {listedTeachers.map((teacher) => (
                      <li key={teacher.teacher_id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-1 last:pb-1">
                        <span className="font-semibold text-slate-800">{teacher.name || 'Name unavailable'}</span>
                        <span className="text-xs text-slate-500">{[teacher.designation, teacher.employee_number].filter(Boolean).join(' · ')}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-4 rounded-lg bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">No {selectedStatus.toLowerCase()} teachers were recorded for this date.</p>
                )}
              </div>
            )}
          </>
        ) : null}
      </section>
    </div>
  );
}

function buildSegments(entries, chart) {
  const segments = [];
  let segment = [];
  entries.forEach((entry, index) => {
    const rate = entry.attendance_rate === null || entry.attendance_rate === undefined ? Number.NaN : Number(entry.attendance_rate);
    if (!Number.isFinite(rate)) {
      if (segment.length) segments.push(segment);
      segment = [];
      return;
    }
    const boundedRate = Math.max(chart.minimum, Math.min(chart.maximum, rate));
    segment.push({
      x: chart.left + index * chart.step,
      y: chart.bottom - ((boundedRate - chart.minimum) / (chart.maximum - chart.minimum)) * (chart.bottom - chart.top),
    });
  });
  if (segment.length) segments.push(segment);
  return segments;
}

function AttendanceChart({ trend }) {
  const thisWeek = trend?.this_week ?? [];
  const lastWeek = trend?.last_week ?? [];
  const chart = { left: 58, right: 590, top: 22, bottom: 196, minimum: 80, maximum: 100 };
  chart.step = (chart.right - chart.left) / Math.max(thisWeek.length - 1, 1);
  const currentSegments = buildSegments(thisWeek, chart);
  const previousSegments = buildSegments(lastWeek, chart);
  const hasValues = currentSegments.length || previousSegments.length;
  const labels = thisWeek.map((entry) => dateLabel(entry.attendance_date));

  return (
    <section aria-labelledby="attendance-chart-heading" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="attendance-chart-heading" className="text-sm font-bold uppercase tracking-wide text-slate-600">Attendance this week</h2>
          <p className="mt-1 text-xs text-slate-500">Student attendance compared with last week</p>
        </div>
        <div className="flex items-center gap-4 text-xs font-medium text-slate-600" aria-label="Chart legend">
          <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-blue-600" />This week</span>
          <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-teal-500" />Last week</span>
        </div>
      </div>

      {hasValues ? (
        <svg className="mt-3 block h-auto w-full" viewBox="0 0 620 248" role="img" aria-label="Line chart comparing student attendance this week and last week">
          {[100, 95, 90, 85, 80].map((value) => {
            const y = chart.bottom - ((value - chart.minimum) / (chart.maximum - chart.minimum)) * (chart.bottom - chart.top);
            return (
              <g key={value}>
                <text x="46" y={y + 4} textAnchor="end" className="fill-slate-500 text-[12px]">{value}</text>
                <line x1={chart.left} y1={y} x2={chart.right} y2={y} stroke="#e2e8f0" strokeWidth="1" />
              </g>
            );
          })}
          {currentSegments.map((segment, index) => (
            <path
              key={`current-area-${index}`}
              d={`M ${segment[0].x} ${chart.bottom} ${segment.map((point) => `L ${point.x} ${point.y}`).join(' ')} L ${segment.at(-1).x} ${chart.bottom} Z`}
              fill="#1d4ed8"
              opacity="0.09"
            />
          ))}
          {previousSegments.map((segment, index) => (
            <path
              key={`previous-area-${index}`}
              d={`M ${segment[0].x} ${chart.bottom} ${segment.map((point) => `L ${point.x} ${point.y}`).join(' ')} L ${segment.at(-1).x} ${chart.bottom} Z`}
              fill="#14b8a6"
              opacity="0.08"
            />
          ))}
          {currentSegments.map((segment, index) => (
            <polyline key={`current-line-${index}`} points={segment.map((point) => `${point.x},${point.y}`).join(' ')} fill="none" stroke="#1d4ed8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          ))}
          {previousSegments.map((segment, index) => (
            <polyline key={`previous-line-${index}`} points={segment.map((point) => `${point.x},${point.y}`).join(' ')} fill="none" stroke="#14b8a6" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          ))}
          {lastWeek.map((entry, index) => {
            const rate = entry.attendance_rate === null || entry.attendance_rate === undefined ? Number.NaN : Number(entry.attendance_rate);
            if (!Number.isFinite(rate)) return null;
            const boundedRate = Math.max(chart.minimum, Math.min(chart.maximum, rate));
            const y = chart.bottom - ((boundedRate - chart.minimum) / (chart.maximum - chart.minimum)) * (chart.bottom - chart.top);
            return <circle key={`previous-point-${entry.attendance_date}`} cx={chart.left + index * chart.step} cy={y} r="4" fill="#14b8a6" stroke="white" strokeWidth="2" />;
          })}
          {thisWeek.map((entry, index) => {
            const rate = entry.attendance_rate === null || entry.attendance_rate === undefined ? Number.NaN : Number(entry.attendance_rate);
            if (!Number.isFinite(rate)) return null;
            const boundedRate = Math.max(chart.minimum, Math.min(chart.maximum, rate));
            const y = chart.bottom - ((boundedRate - chart.minimum) / (chart.maximum - chart.minimum)) * (chart.bottom - chart.top);
            return <circle key={`current-point-${entry.attendance_date}`} cx={chart.left + index * chart.step} cy={y} r="4.5" fill="#1d4ed8" stroke="white" strokeWidth="2" />;
          })}
          {thisWeek.map((entry, index) => (
            <text key={`label-${entry.attendance_date}`} x={chart.left + index * chart.step} y="224" textAnchor="middle" className="fill-slate-600 text-[12px]">{labels[index]}</text>
          ))}
        </svg>
      ) : (
        <div className="mt-6 flex min-h-48 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 px-5 text-center text-sm text-slate-500">
          Attendance trends will appear once records are marked for this or last week.
        </div>
      )}
    </section>
  );
}

function SchoolHealth({ summary }) {
  const indicators = [
    { label: 'Student attendance', value: summary?.attendance?.attendance_rate },
    { label: 'Staff attendance', value: summary?.teacher_attendance?.attendance_rate },
    { label: 'Homework posted this week', value: summary?.homework?.coverage_rate },
  ];
  const available = indicators
    .map(({ value }) => value === null || value === undefined || value === '' ? Number.NaN : Number(value))
    .filter(Number.isFinite);
  const score = available.length ? Math.round(available.reduce((total, value) => total + value, 0) / available.length) : null;
  const circumference = 2 * Math.PI * 38;
  const progress = score === null ? 0 : circumference * (score / 100);

  return (
    <section aria-labelledby="school-health-heading" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
      <h2 id="school-health-heading" className="text-sm font-bold uppercase tracking-wide text-slate-600">School health</h2>
      <p className="mt-1 text-xs text-slate-500">Average of the attendance and homework indicators below</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-6 sm:justify-between">
        <div className="relative h-32 w-32 shrink-0" aria-label={score === null ? 'School health score unavailable' : `School health score ${score} percent`}>
          <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
            <circle cx="50" cy="50" r="38" fill="none" stroke="#e2e8f0" strokeWidth="9" />
            <circle cx="50" cy="50" r="38" fill="none" stroke="#14b8a6" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${progress} ${circumference}`} />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-800">
            <span className="text-2xl font-extrabold">{score === null ? '—' : score}</span>
            {score !== null && <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">health</span>}
          </div>
        </div>
        <div className="min-w-52 flex-1 space-y-4">
          {indicators.map((indicator) => {
            const value = indicator.value === null || indicator.value === undefined || indicator.value === ''
              ? Number.NaN
              : Number(indicator.value);
            const hasValue = Number.isFinite(value);
            return (
              <div key={indicator.label}>
                <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-600">{indicator.label}</span>
                  <span className="font-bold text-slate-800">{hasValue ? percent(value) : 'No data'}</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={indicator.label} aria-valuemin="0" aria-valuemax="100" aria-valuenow={hasValue ? value : undefined}>
                  {hasValue && <div className="h-full rounded-full bg-teal-500 transition-[width]" style={{ width: `${Math.max(0, Math.min(value, 100))}%` }} />}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <p className="mt-4 text-center text-[11px] text-slate-400">Homework coverage counts sections with at least one assignment in the last 7 days.</p>
    </section>
  );
}

export default function PrincipalDashboard() {
  const { formatCurrency } = useCurrency();
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [reportOpen, setReportOpen] = useState(false);
  const [teacherAttendanceOpen, setTeacherAttendanceOpen] = useState(false);

  useEffect(() => {
    let active = true;
    const loadSummary = async () => {
      if (active) setLoading(true);
      try {
        const { data } = await APIClient.get('/dashboard/summary');
        if (active) {
          setSummary(data);
          setError('');
        }
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.detail || 'Principal dashboard data could not be loaded. Check the API connection and try again.');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadSummary();
    const poll = window.setInterval(loadSummary, 30_000);
    return () => {
      active = false;
      window.clearInterval(poll);
    };
  }, [refreshKey]);

  const feeRate = summary?.fees?.collection_rate;
  const openCount = Number.isFinite(Number(summary?.open_exceptions)) ? Number(summary.open_exceptions) : null;
  const cards = [
    {
      label: 'Students',
      value: summary ? numberFormatter.format(summary.students.active) : '—',
      note: summary ? 'Active student records' : 'Loading school records',
      icon: UsersRound,
      tone: 'bg-indigo-50 text-indigo-700',
    },
    {
      label: 'Present today',
      value: percent(summary?.attendance?.attendance_rate),
      note: summary?.attendance?.recorded ? `${numberFormatter.format(summary.attendance.recorded)} attendance records` : 'No attendance marked yet',
      icon: CalendarCheck,
      tone: 'bg-teal-50 text-teal-600',
      href: '/attendance',
      actionLabel: 'View attendance',
    },
    {
      label: 'Teacher attendance today',
      value: percent(summary?.teacher_attendance?.attendance_rate),
      note: summary?.teacher_attendance
        ? `${numberFormatter.format(summary.teacher_attendance.present ?? 0)} present · ${numberFormatter.format(summary.teacher_attendance.absent ?? 0)} absent · ${dateLabel(summary.teacher_attendance.attendance_date, { month: 'short', day: 'numeric' })}`
        : 'Loading teacher attendance',
      icon: UsersRound,
      tone: 'bg-cyan-50 text-cyan-700',
      onClick: () => setTeacherAttendanceOpen(true),
      actionLabel: 'View daily report',
    },
    {
      label: 'Fees collected',
      value: percent(feeRate),
      note: !summary?.fees
        ? 'Fee summary unavailable'
        : Number(summary.fees.amount_due) > 0
          ? `${formatCurrency(Number(summary.fees.amount_collected))} of ${formatCurrency(Number(summary.fees.amount_due))}`
          : 'No fee invoices for this year',
      icon: CreditCard,
      tone: 'bg-orange-50 text-orange-600',
    },
    {
      label: 'Open exceptions',
      value: openCount === null ? '—' : numberFormatter.format(openCount),
      note: 'Attendance, fee, and leave follow-ups',
      icon: AlertTriangle,
      tone: 'bg-rose-50 text-rose-600',
    },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-6">
      <header className="flex flex-col justify-between gap-4 border-b border-slate-200 bg-white px-1 pb-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white"><Star className="h-5 w-5" /></span>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">Principal dashboard</h1>
            <p className="text-sm text-slate-500">{summary?.school_name || 'School overview'}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-slate-100 px-4 py-1.5 text-sm font-semibold text-slate-700">Principal</span>
          <button type="button" onClick={() => setRefreshKey((value) => value + 1)} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60" aria-label="Refresh principal dashboard">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </header>

      {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"><span>{error}</span><button type="button" onClick={() => setRefreshKey((value) => value + 1)} className="font-semibold underline">Retry</button></div>}

      <section aria-label="School overview metrics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {cards.map((card) => {
          const Icon = card.icon;
          const cardContent = (
            <>
              <div className="flex items-center gap-3">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${card.tone}`}><Icon className="h-4 w-4" /></span>
                <p className="text-sm font-medium text-slate-500">{card.label}</p>
              </div>
              <p className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900">{card.value}</p>
              <p className="mt-1 min-h-4 text-xs text-slate-500">{card.note}</p>
              {card.actionLabel && <span className="mt-2 block text-xs font-bold text-indigo-700 underline underline-offset-2">{card.actionLabel}</span>}
            </>
          );
          const cardClassName = 'h-full rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-xs transition hover:border-indigo-200 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 sm:p-4';
          if (card.href) {
            return <Link key={card.label} to={card.href} className={cardClassName}>{cardContent}</Link>;
          }
          if (card.onClick) {
            return <button key={card.label} type="button" onClick={card.onClick} className={`w-full ${cardClassName}`}>{cardContent}</button>;
          }
          return <article key={card.label} className={cardClassName}>{cardContent}</article>;
        })}
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3"><AttendanceChart trend={summary?.attendance_trend} /></div>
        <div className="lg:col-span-2"><SchoolHealth summary={summary} /></div>
      </div>

      <section aria-labelledby="exceptions-heading" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="exceptions-heading" className="text-sm font-bold uppercase tracking-wide text-slate-600">Exceptions needing an owner</h2>
            <p className="mt-1 text-xs text-slate-500">Open follow-ups found in attendance, fee, and leave records</p>
          </div>
          <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700">{openCount === null ? '— open' : `${numberFormatter.format(openCount)} open`}</span>
        </div>

        {!summary ? (
          <div className="py-8 text-center text-sm text-slate-500">Loading school follow-ups…</div>
        ) : summary.exceptions === undefined ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-5 py-6 text-center text-sm text-amber-800">Restart the API to load attendance, fee, and leave follow-ups on this dashboard.</div>
        ) : summary.exceptions.length ? (
          <ul className="mt-4 divide-y divide-slate-200">
            {summary.exceptions.map((item) => {
              const details = [item.detail, item.due_date ? `Due ${formatExceptionDate(item.due_date)}` : '', item.amount != null ? formatCurrency(Number(item.amount)) : ''].filter(Boolean).join(' · ');
              return (
                <li key={item.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">{item.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{details || 'Details unavailable'}</p>
                    <p className="mt-1 text-xs text-slate-500">Owner: <span className="font-medium text-slate-700">{item.owner}</span></p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 self-start sm:self-auto">
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${item.status === 'Resolved' ? 'bg-teal-50 text-teal-700' : item.status === 'In progress' ? 'bg-amber-50 text-amber-700' : 'bg-rose-50 text-rose-700'}`}>{item.status}</span>
                    {item.href && <Link to={item.href} className="rounded-full border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-50">Open</Link>}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-5 py-8 text-center text-sm text-slate-500">No open follow-ups were found in attendance, fees, or leave requests.</div>
        )}
      </section>

      <nav aria-label="Principal dashboard shortcuts" className="flex flex-wrap items-center gap-2">
        <Link to="/attendance" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"><CalendarCheck className="h-4 w-4 text-teal-600" />Attendance</Link>
        <Link to="/leave-requests" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"><ShieldCheck className="h-4 w-4 text-indigo-600" />Leave requests</Link>
        <Link to="/academics" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"><BookOpen className="h-4 w-4 text-violet-600" />Academics</Link>
        <Link to="/calendar" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"><Calendar className="h-4 w-4 text-blue-600" />Calendar</Link>
        <Link to="/announcements" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"><FileText className="h-4 w-4 text-orange-600" />Announcements</Link>
        <button type="button" onClick={() => setReportOpen(true)} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"><FileText className="h-4 w-4 text-indigo-600" />Generate report</button>
        <Link to="/dashboard?view=analytics" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"><TrendingUp className="h-4 w-4 text-indigo-600" />Full analytics</Link>
      </nav>

      {reportOpen && <ReportDialog onClose={() => setReportOpen(false)} academicYear={summary?.academic_year ? `Academic Year ${summary.academic_year}` : 'Academic year not set'} reportScope="school" />}
      {teacherAttendanceOpen && <TeacherAttendanceDialog onClose={() => setTeacherAttendanceOpen(false)} />}
    </div>
  );
}
