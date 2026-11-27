import { useEffect, useMemo, useState } from 'react';
import APIClient from '../api/client';
import { AlertCircle, Calendar, CheckCircle2, UserCheck, Users } from '../components/Icons';
import TeacherAttendanceManager from '../components/TeacherAttendanceManager';

const statuses = [
  { value: 'PRESENT', label: 'Present', color: 'bg-emerald-50 text-emerald-700' },
  { value: 'ABSENT', label: 'Absent', color: 'bg-rose-50 text-rose-700' },
  { value: 'LATE', label: 'Late', color: 'bg-amber-50 text-amber-700' },
  { value: 'HALF_DAY', label: 'Half day', color: 'bg-violet-50 text-violet-700' },
  { value: 'EXCUSED', label: 'Excused', color: 'bg-sky-50 text-sky-700' },
];

const lateDurationOptions = [
  { value: '30', label: '30 minutes' },
  { value: '60', label: '1 hour' },
  { value: '90', label: '1 hour 30 minutes' },
  { value: '120', label: '2 hours' },
];

const formatLateDuration = (value) => {
  const minutes = Number(value);
  if (!minutes) return '';
  if (minutes === 30) return '30 minutes late';
  const hours = minutes / 60;
  return `${hours} ${hours === 1 ? 'hour' : 'hours'} late`;
};

const localDateValue = (value = new Date()) => {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const daysBefore = (value, count) => {
  const date = new Date(`${value}T12:00:00`);
  date.setDate(date.getDate() - count);
  return localDateValue(date);
};

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(date);
};

const formatAttendanceTime = (value) => {
  if (!value) return '—';
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  }).format(time);
};

const readableStatus = (value) => statuses.find((item) => item.value === value)?.label ?? 'Not marked';

export default function Attendance() {
  const role = (localStorage.getItem('role') ?? '').trim().toLowerCase().replaceAll('-', '_').replaceAll(' ', '_');
  const isStudent = role === 'student';
  const isFrontOffice = role === 'front_office';
  const isAdmin = ['admin', 'super_admin', 'administrator', 'super_administrator'].includes(role);
  const [attendanceView, setAttendanceView] = useState(isFrontOffice ? 'teachers' : 'students');
  const today = useMemo(() => localDateValue(), []);
  const [selectedDate, setSelectedDate] = useState(today);
  const [historyFrom, setHistoryFrom] = useState(daysBefore(today, 29));
  const [historyTo, setHistoryTo] = useState(today);
  const [sections, setSections] = useState([]);
  const [academicYear, setAcademicYear] = useState('');
  const [selectedSection, setSelectedSection] = useState('');
  const [roster, setRoster] = useState([]);
  const [studentHistory, setStudentHistory] = useState(null);
  const [changes, setChanges] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const isTeacherAttendanceView = isFrontOffice || (isAdmin && attendanceView === 'teachers');

  useEffect(() => {
    if (isTeacherAttendanceView) {
      return undefined;
    }
    let active = true;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        if (isStudent) {
          const { data } = await APIClient.get('/attendance/me', {
            params: { from_date: historyFrom, to_date: historyTo },
          });
          if (active) setStudentHistory(data);
        } else {
          const { data } = await APIClient.get('/attendance/sections');
          if (!active) return;
          setSections(data.sections ?? []);
          setAcademicYear(data.academic_year ?? '');
          setSelectedSection((current) => (
            data.sections?.some((section) => String(section.id) === current)
              ? current
              : String(data.sections?.[0]?.id ?? '')
          ));
          if (data.message) setError(data.message);
        }
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.detail || 'Attendance could not be loaded. Check the API and try again.');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [isStudent, isTeacherAttendanceView, historyFrom, historyTo, reloadKey]);

  useEffect(() => {
    if (isStudent || isTeacherAttendanceView || !selectedSection) return undefined;
    let active = true;
    const loadRoster = async () => {
      setLoading(true);
      setError('');
      setSuccess('');
      try {
        const { data } = await APIClient.get(`/attendance/sections/${selectedSection}`, { params: { attendance_date: selectedDate } });
        if (!active) return;
        setRoster(data.students ?? []);
        setChanges({});
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.detail || 'The class roster could not be loaded.');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadRoster();
    return () => { active = false; };
  }, [isStudent, isTeacherAttendanceView, selectedSection, selectedDate, reloadKey]);

  const updateRecord = (studentId, field, value) => {
    setChanges((current) => {
      const existing = current[studentId] ?? {};
      const original = roster.find((student) => String(student.student_id) === studentId);
      return {
        ...current,
        [studentId]: {
          status: existing.status ?? original?.status ?? '',
          late_minutes: existing.late_minutes ?? original?.late_minutes ?? null,
          remarks: existing.remarks ?? original?.remarks ?? '',
          [field]: value,
        },
      };
    });
    setSuccess('');
  };

  const updateLateDuration = (studentId, value) => {
    if (value === 'OVER_LIMIT') {
      setError('Late attendance cannot be recorded for more than 2 hours. Choose a duration of 2 hours or less.');
      return;
    }
    updateRecord(studentId, 'late_minutes', Number(value));
    setError('');
  };

  const markAllPresent = () => {
    const next = {};
    roster.forEach((student) => {
      const id = String(student.student_id);
      next[id] = { status: 'PRESENT', late_minutes: null, remarks: changes[id]?.remarks ?? student.remarks ?? '' };
    });
    setChanges(next);
    setSuccess('');
  };

  const saveAttendance = async () => {
    const lateWithoutDuration = [];
    const records = roster.flatMap((student) => {
      const id = String(student.student_id);
      const edit = changes[id] ?? {};
      const attendanceStatus = edit.status ?? student.status ?? '';
      if (!attendanceStatus) return [];
      const lateMinutes = edit.late_minutes ?? student.late_minutes ?? null;
      if (attendanceStatus === 'LATE' && !lateMinutes) {
        lateWithoutDuration.push(student.name);
        return [];
      }
      return [{
        student_id: student.student_id,
        status: attendanceStatus,
        late_minutes: attendanceStatus === 'LATE' ? Number(lateMinutes) : null,
        remarks: edit.remarks ?? student.remarks ?? null,
      }];
    });
    if (lateWithoutDuration.length) {
      setError(`Choose how late ${lateWithoutDuration.length === 1 ? lateWithoutDuration[0] : 'each late student'} was before saving.`);
      return;
    }
    if (!records.length) {
      setError('Choose a status for at least one student before saving.');
      return;
    }

    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await APIClient.post(`/attendance/sections/${selectedSection}`, {
        attendance_date: selectedDate,
        records,
      });
      setSuccess(data.message || 'Attendance saved.');
      setReloadKey((current) => current + 1);
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'Attendance could not be saved. Please retry.');
    } finally {
      setSaving(false);
    }
  };

  const selectedSectionLabel = sections.find((section) => String(section.id) === selectedSection);
  const historySummary = studentHistory?.summary ?? {};
  const attendanceRate = historySummary.attendance_rate;

  return (
    <div className="space-y-6">
      {isAdmin && (
        <div className="inline-flex rounded-2xl bg-slate-100 p-1" role="tablist" aria-label="Attendance type">
          <button type="button" role="tab" aria-selected={attendanceView === 'students'} onClick={() => setAttendanceView('students')} className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition ${attendanceView === 'students' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>Student attendance</button>
          <button type="button" role="tab" aria-selected={attendanceView === 'teachers'} onClick={() => setAttendanceView('teachers')} className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition ${attendanceView === 'teachers' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>Teacher attendance</button>
        </div>
      )}
      {isTeacherAttendanceView ? <TeacherAttendanceManager canEdit={isAdmin} /> : <>
      <section className="flex flex-col justify-between gap-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:p-8">
        <div>
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              {isStudent ? <UserCheck className="h-6 w-6" /> : <Users className="h-6 w-6" />}
            </span>
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Attendance</h1>
              <p className="mt-1 text-sm text-slate-500">
                {isStudent ? 'Review your attendance record and recent status.' : 'Take and update attendance for your classes.'}
              </p>
            </div>
          </div>
          {!isStudent && academicYear && <p className="mt-4 text-sm font-medium text-indigo-700">Academic year {academicYear}</p>}
        </div>
        {isStudent ? (
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-semibold uppercase tracking-wide text-slate-500" htmlFor="history-from">From</label>
            <input id="history-from" type="date" value={historyFrom} max={historyTo} onChange={(event) => setHistoryFrom(event.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700" />
            <label className="text-xs font-semibold uppercase tracking-wide text-slate-500" htmlFor="history-to">To</label>
            <input id="history-to" type="date" value={historyTo} min={historyFrom} max={today} onChange={(event) => setHistoryTo(event.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700" />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="attendance-section" className="sr-only">Class section</label>
            <select id="attendance-section" value={selectedSection} onChange={(event) => setSelectedSection(event.target.value)} disabled={!sections.length} className="min-w-52 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700">
              {sections.length ? sections.map((section) => (
                <option key={section.id} value={section.id}>{section.class_name} · Section {section.section_name}</option>
              )) : <option value="">No assigned sections</option>}
            </select>
            <label htmlFor="attendance-date" className="sr-only">Attendance date</label>
            <input id="attendance-date" type="date" value={selectedDate} max={today} onChange={(event) => setSelectedDate(event.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700" />
          </div>
        )}
      </section>

      {error && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}
        </div>
      )}
      {success && (
        <div role="status" className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
          <CheckCircle2 className="h-4 w-4 shrink-0" />{success}
        </div>
      )}

      {isStudent ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ['Attendance rate', attendanceRate == null ? '—' : `${Number(attendanceRate).toFixed(1)}%`, 'Present, late, and half-day weighted'],
              ['Sessions recorded', historySummary.recorded ?? 0, 'In the selected date range'],
              ['Present', historySummary.present ?? 0, 'Full-day attendance'],
              ['Absent', historySummary.absent ?? 0, 'Absent sessions'],
            ].map(([label, value, note]) => (
              <article key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm font-medium text-slate-500">{label}</p>
                <p className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900">{value}</p>
                <p className="mt-1 text-xs text-slate-400">{note}</p>
              </article>
            ))}
          </section>
          <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center gap-3 border-b border-slate-100 px-6 py-5">
              <Calendar className="h-5 w-5 text-indigo-600" />
              <div>
                <h2 className="font-bold text-slate-900">My attendance history</h2>
                <p className="text-sm text-slate-500">{formatDate(studentHistory?.from_date)} – {formatDate(studentHistory?.to_date)}</p>
              </div>
            </div>
            {loading ? <LoadingState /> : studentHistory?.records?.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-400">
                    <tr><th className="whitespace-nowrap px-6 py-3">Date</th><th className="whitespace-nowrap px-6 py-3">Class</th><th className="whitespace-nowrap px-6 py-3">Status</th><th className="whitespace-nowrap px-6 py-3">Attendance time</th><th className="whitespace-nowrap px-6 py-3">Note</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {studentHistory.records.map((record) => <tr key={`${record.attendance_date}-${record.status}`}>
                      <td className="px-6 py-4 font-semibold text-slate-800">{formatDate(record.attendance_date)}</td>
                      <td className="px-6 py-4 text-slate-600">{record.class_name ? `${record.class_name} · ${record.section_name}` : '—'}</td>
                      <td className="px-6 py-4"><StatusBadge status={record.status} lateMinutes={record.late_minutes} /></td>
                      <td className="px-6 py-4 whitespace-nowrap text-slate-500">{formatAttendanceTime(record.attendance_time)}</td>
                      <td className="px-6 py-4 text-slate-500">{record.remarks || '—'}</td>
                    </tr>)}
                  </tbody>
                </table>
              </div>
            ) : <EmptyState text="No attendance records were found for this date range." />}
          </section>
        </>
      ) : (
        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-6 py-5 sm:flex-row sm:items-center">
            <div>
              <h2 className="font-bold text-slate-900">{selectedSectionLabel ? `${selectedSectionLabel.class_name} · Section ${selectedSectionLabel.section_name}` : 'Class roster'}</h2>
              <p className="mt-1 text-sm text-slate-500">Attendance for {formatDate(selectedDate)} · {roster.length} enrolled student{roster.length === 1 ? '' : 's'}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={markAllPresent} disabled={!roster.length || loading || selectedDate !== today} className="rounded-xl border border-indigo-200 px-4 py-2.5 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50">Mark all present</button>
              <button type="button" onClick={saveAttendance} disabled={!roster.length || loading || saving || selectedDate > today} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
                {saving ? 'Saving…' : 'Save attendance'}
              </button>
            </div>
          </div>
          {selectedDate === today && <p className="border-b border-slate-100 bg-indigo-50/70 px-6 py-3 text-xs text-indigo-800">Unmarked students will not be submitted. Use “Mark all present” to quickly take a full-class roll call.</p>}
          {loading ? <LoadingState /> : roster.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-400">
                  <tr><th className="whitespace-nowrap px-6 py-3">Student</th><th className="whitespace-nowrap px-6 py-3">Admission no.</th><th className="whitespace-nowrap px-6 py-3">Status</th><th className="whitespace-nowrap px-6 py-3">Attendance time</th><th className="whitespace-nowrap px-6 py-3">Note (optional)</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {roster.map((student) => {
                    const id = String(student.student_id);
                    const value = changes[id]?.status ?? student.status ?? '';
                    const note = changes[id]?.remarks ?? student.remarks ?? '';
                    return <tr key={id}>
                      <td className="px-6 py-4"><div className="font-semibold text-slate-800">{student.name}</div><div className="mt-1 text-xs text-slate-400">{student.roll_number ? `Roll ${student.roll_number}` : 'Roll not assigned'}</div></td>
                      <td className="px-6 py-4 text-slate-500">{student.admission_number}</td>
                      <td className="px-6 py-4">
                        <label className="sr-only" htmlFor={`status-${id}`}>Attendance status for {student.name}</label>
                        <select id={`status-${id}`} value={value} onChange={(event) => updateRecord(id, 'status', event.target.value)} disabled={selectedDate > today} className="min-w-36 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 disabled:bg-slate-50">
                          {!student.status && <option value="">Not marked</option>}
                          {statuses.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                        </select>
                        {value === 'LATE' && <div className="mt-2">
                          <label className="sr-only" htmlFor={`late-duration-${id}`}>Late duration for {student.name}</label>
                          <select id={`late-duration-${id}`} value={changes[id]?.late_minutes ?? student.late_minutes ?? ''} onChange={(event) => updateLateDuration(id, event.target.value)} disabled={selectedDate > today} className="min-w-36 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 disabled:bg-slate-50">
                            <option value="">Late by…</option>
                            {lateDurationOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                            <option value="OVER_LIMIT">More than 2 hours</option>
                          </select>
                        </div>}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-slate-500">{formatAttendanceTime(student.attendance_time)}</td>
                      <td className="px-6 py-4"><label className="sr-only" htmlFor={`remarks-${id}`}>Attendance note for {student.name}</label><input id={`remarks-${id}`} type="text" maxLength={1000} value={note} onChange={(event) => updateRecord(id, 'remarks', event.target.value)} placeholder="Optional note" disabled={selectedDate > today} className="w-full min-w-48 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 placeholder:text-slate-400 disabled:bg-slate-50" /></td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
          ) : <EmptyState text={sections.length ? 'No active students are enrolled in this section.' : 'No classes are assigned for this account in the current academic year.'} />}
        </section>
      )}
      </>}
    </div>
  );
}

function StatusBadge({ status, lateMinutes }) {
  const style = statuses.find((item) => item.value === status)?.color ?? 'bg-slate-100 text-slate-600';
  return <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${style}`}>{readableStatus(status)}{status === 'LATE' && lateMinutes ? ` · ${formatLateDuration(lateMinutes)}` : ''}</span>;
}

function LoadingState() {
  return <div className="px-6 py-16 text-center text-sm text-slate-500">Loading attendance…</div>;
}

function EmptyState({ text }) {
  return <div className="px-6 py-16 text-center">
    <UserCheck className="mx-auto h-9 w-9 text-slate-300" />
    <p className="mt-3 text-sm font-semibold text-slate-700">Nothing to show yet</p>
    <p className="mt-1 text-sm text-slate-500">{text}</p>
  </div>;
}
