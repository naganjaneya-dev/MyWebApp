import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import APIClient from '../api/client';
import { AlertCircle, Calendar, CheckCircle2, UserCheck, Users } from '../components/Icons';
import TeacherAttendanceManager from '../components/TeacherAttendanceManager';

const statuses = [
  { value: 'PRESENT', label: 'Present', color: 'bg-emerald-50 text-emerald-700' },
  { value: 'ABSENT', label: 'Absent', color: 'bg-rose-50 text-rose-700' },
  { value: 'LATE', label: 'Late', color: 'bg-orange-50 text-orange-700' },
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
const presentStatuses = new Set(['PRESENT', 'LATE', 'HALF_DAY', 'EXCUSED']);
const presentCountStatuses = new Set(['PRESENT', 'HALF_DAY', 'EXCUSED']);
const formatPermissionDuration = (value) => {
  const minutes = Number(value) || 0;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  const hourLabel = `${hours} hour${hours === 1 ? '' : 's'}`;
  if (hours && remainder) return `${hourLabel} ${remainder} minutes`;
  if (hours) return hourLabel;
  return `${minutes} minutes`;
};
const permissionTypeLabel = (value) => value === 'LATE_ARRIVAL' ? 'Late arrival' : 'Early departure';
const normalizePermissions = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return []; }
  }
  return [];
};

export default function Attendance() {
  const [searchParams] = useSearchParams();
  const requestedSection = searchParams.get('section') || '';
  const role = (localStorage.getItem('role') ?? '').trim().toLowerCase().replaceAll('-', '_').replaceAll(' ', '_');
  const isStudent = role === 'student';
  const isTeacher = role === 'teacher';
  const isFrontOffice = role === 'front_office';
  const isAdmin = ['admin', 'administrator'].includes(role);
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
  const [permissionStudent, setPermissionStudent] = useState(null);
  const studentNameClickTimer = useRef(null);
  const autoSaveInFlight = useRef(false);
  const autoSaveFailedSnapshot = useRef('');
  const isTeacherAttendanceView = isFrontOffice || (isAdmin && attendanceView === 'teachers');

  useEffect(() => () => {
    if (studentNameClickTimer.current) window.clearTimeout(studentNameClickTimer.current);
  }, []);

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
            data.sections?.some((section) => String(section.id) === requestedSection)
              ? requestedSection
              : data.sections?.some((section) => String(section.id) === current)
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
  }, [isStudent, isTeacherAttendanceView, historyFrom, historyTo, reloadKey, requestedSection]);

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

  useEffect(() => {
    if (!isTeacher || !selectedSection || selectedDate !== today) return undefined;
    let active = true;
    const refreshAttendance = async () => {
      try {
        const { data } = await APIClient.get(`/attendance/sections/${selectedSection}`, { params: { attendance_date: selectedDate } });
        if (!active) return;
        const latestStudents = data.students ?? [];
        setRoster(latestStudents);
        setChanges((current) => {
          let next = current;
          latestStudents.forEach((student) => {
            const id = String(student.student_id);
            const draft = current[id];
            const lateDeadline = student.late_marked_at
              ? new Date(student.late_marked_at).getTime() + 90 * 60 * 1000
              : null;
            if (draft?.status === 'LATE' && student.status === 'ABSENT'
              && lateDeadline !== null && lateDeadline <= Date.now()
              && (draft.status_drafted_at ?? 0) <= lateDeadline) {
              if (next === current) next = { ...current };
              const remainingDraft = { ...draft };
              delete remainingDraft.status;
              delete remainingDraft.late_minutes;
              delete remainingDraft.status_drafted_at;
              if (Object.keys(remainingDraft).length) next[id] = remainingDraft;
              else delete next[id];
            }
          });
          return next;
        });
      } catch {
        // Keep the current roster visible if a background refresh is unavailable.
      }
    };
    const timer = window.setInterval(refreshAttendance, 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isTeacher, selectedSection, selectedDate, today]);

  const updateRecord = (studentId, field, value) => {
    if (studentNameClickTimer.current) {
      window.clearTimeout(studentNameClickTimer.current);
      studentNameClickTimer.current = null;
    }
    setChanges((current) => {
      const existing = current[studentId] ?? {};
      const original = roster.find((student) => String(student.student_id) === studentId);
      const nextRecord = {
        status: existing.status ?? original?.status ?? '',
        late_minutes: Object.prototype.hasOwnProperty.call(existing, 'late_minutes')
          ? existing.late_minutes
          : original?.late_minutes ?? null,
        remarks: existing.remarks ?? original?.remarks ?? '',
      };
      if (Object.prototype.hasOwnProperty.call(existing, 'status_drafted_at')) {
        nextRecord.status_drafted_at = existing.status_drafted_at;
      }
      if (field === 'status' && value !== 'LATE') nextRecord.late_minutes = null;
      nextRecord[field] = value;
      if (field === 'status') nextRecord.status_drafted_at = Date.now();
      return {
        ...current,
        [studentId]: nextRecord,
      };
    });
    setSuccess('');
  };

  const handleStudentNameClick = (student) => {
    if (studentNameClickTimer.current) window.clearTimeout(studentNameClickTimer.current);
    studentNameClickTimer.current = window.setTimeout(() => {
      const id = String(student.student_id);
      const currentStatus = changes[id]?.status ?? student.status ?? '';
      updateRecord(id, 'status', presentStatuses.has(currentStatus) ? 'ABSENT' : 'PRESENT');
      studentNameClickTimer.current = null;
    }, 380);
  };

  const openStudentPermission = (student) => {
    if (studentNameClickTimer.current) {
      window.clearTimeout(studentNameClickTimer.current);
      studentNameClickTimer.current = null;
    }
    const permissions = normalizePermissions(student.approved_permissions);
    const latePermission = permissions.find((permission) => permission.request_type === 'LATE_ARRIVAL');
    const earlyDeparturePermission = permissions.find((permission) => permission.request_type === 'EARLY_DEPARTURE');
    const canRecordAttendance = selectedDate <= today;
    let markedStatus = '';
    if (canRecordAttendance) {
      if (latePermission) {
        markedStatus = 'LATE';
        updateRecord(String(student.student_id), 'status', 'LATE');
        updateRecord(String(student.student_id), 'late_minutes', Number(latePermission.duration_minutes));
      } else if (earlyDeparturePermission) {
        markedStatus = 'PRESENT';
        updateRecord(String(student.student_id), 'status', 'PRESENT');
      } else {
        markedStatus = 'ABSENT';
        updateRecord(String(student.student_id), 'status', 'ABSENT');
      }
    }
    setPermissionStudent({
      student,
      permissions,
      markedStatus,
      markedAbsent: markedStatus === 'ABSENT',
    });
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
      const lateMinutes = Object.prototype.hasOwnProperty.call(edit, 'late_minutes')
        ? edit.late_minutes
        : student.late_minutes ?? null;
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

  useEffect(() => {
    if (!isTeacher || loading || saving || selectedDate > today || !selectedSection || !roster.length) return undefined;

    const draftSnapshot = changes;
    const clears = Object.entries(draftSnapshot).flatMap(([id, edit]) => {
      const student = roster.find((item) => String(item.student_id) === id);
      return student && Object.prototype.hasOwnProperty.call(edit, 'status') && edit.status === '' && student.status
        ? [student.student_id]
        : [];
    });
    const records = Object.entries(draftSnapshot).flatMap(([id, edit]) => {
      const student = roster.find((item) => String(item.student_id) === id);
      if (!student || !edit.status) return [];
      const lateMinutes = Object.prototype.hasOwnProperty.call(edit, 'late_minutes')
        ? edit.late_minutes
        : student.late_minutes ?? null;
      if (edit.status === 'LATE' && !lateMinutes) return [];
      return [{
        student_id: student.student_id,
        status: edit.status,
        late_minutes: edit.status === 'LATE' ? Number(lateMinutes) : null,
        remarks: edit.remarks ?? student.remarks ?? null,
      }];
    });
    if (!records.length && !clears.length) return undefined;

    const snapshotKey = JSON.stringify([selectedSection, selectedDate, records, clears]);
    if (autoSaveFailedSnapshot.current === snapshotKey) return undefined;

    const timer = window.setTimeout(async () => {
      if (autoSaveInFlight.current) return;
      autoSaveInFlight.current = true;
      setSaving(true);
      setError('');
      setSuccess('');
      try {
        await Promise.all([
          ...(records.length ? [APIClient.post(`/attendance/sections/${selectedSection}`, {
            attendance_date: selectedDate,
            records,
          })] : []),
          ...clears.map((studentId) => APIClient.delete(
            `/attendance/sections/${selectedSection}/students/${studentId}`,
            { params: { attendance_date: selectedDate } },
          )),
        ]);
        autoSaveFailedSnapshot.current = '';
        const savedAt = new Date().toISOString();
        const recordsById = new Map(records.map((record) => [String(record.student_id), record]));
        const clearedIds = new Set(clears.map(String));
        setRoster((current) => current.map((student) => {
          const id = String(student.student_id);
          const record = recordsById.get(id);
          if (!record && clearedIds.has(id)) {
            return { ...student, status: null, late_minutes: null, remarks: null, attendance_time: null, late_marked_at: null };
          }
          if (!record) return student;
          const wasLate = student.status === 'LATE';
          return {
            ...student,
            status: record.status,
            late_minutes: record.late_minutes,
            remarks: record.remarks,
            attendance_time: savedAt,
            late_marked_at: record.status === 'LATE'
              ? (wasLate ? student.late_marked_at ?? savedAt : savedAt)
              : null,
          };
        }));
        setChanges((current) => {
          const next = { ...current };
          [...records.map((record) => String(record.student_id)), ...clearedIds].forEach((id) => {
            if (JSON.stringify(current[id]) === JSON.stringify(draftSnapshot[id])) delete next[id];
          });
          return next;
        });
        setSuccess('Attendance changes saved automatically.');
      } catch (requestError) {
        autoSaveFailedSnapshot.current = snapshotKey;
        setError(requestError.response?.data?.detail || 'Attendance could not be saved automatically. Change the mark to retry.');
      } finally {
        autoSaveInFlight.current = false;
        setSaving(false);
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [changes, isTeacher, loading, roster, saving, selectedDate, selectedSection, today]);

  const selectedSectionLabel = sections.find((section) => String(section.id) === selectedSection);
  const presentCount = roster.filter((student) => {
    const id = String(student.student_id);
    return presentCountStatuses.has(changes[id]?.status ?? student.status ?? '');
  }).length;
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
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="mr-1 rounded-full bg-teal-50 px-3 py-2 text-sm font-bold text-teal-700">
                {presentCount}/{roster.length} present
              </span>
              <button type="button" onClick={markAllPresent} disabled={!roster.length || loading || selectedDate !== today} className="rounded-xl border border-indigo-200 px-4 py-2.5 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50">Mark all present</button>
              {isTeacher ? (
                <span role="status" className="px-2 text-xs font-semibold text-emerald-700">{saving ? 'Saving…' : 'Auto-save on'}</span>
              ) : (
                <button type="button" onClick={saveAttendance} disabled={!roster.length || loading || saving || selectedDate > today} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
                  {saving ? 'Saving…' : 'Save attendance'}
                </button>
              )}
            </div>
          </div>
          {selectedDate === today && <p className="border-b border-slate-100 bg-indigo-50/70 px-6 py-3 text-xs text-indigo-800">Unmarked students will not be submitted. Use “Mark all present” to quickly take a full-class roll call.</p>}
          {isTeacher && selectedDate <= today && <p className="border-b border-slate-100 bg-white px-6 py-2 text-xs text-slate-500">Click a name to toggle Present or Absent; attendance saves automatically after a mark. Select a late duration to save a Late status; double-click a name to review approved permission.</p>}
          {loading ? <LoadingState /> : roster.length ? (
            <div className="overflow-x-auto">
              <table className={'w-full text-left text-sm ' + (isTeacher ? 'min-w-[760px]' : 'min-w-[920px]')}>
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-400">
                  <tr><th className="whitespace-nowrap px-6 py-3">Student</th>{!isTeacher && <th className="whitespace-nowrap px-6 py-3">Admission no.</th>}<th className="whitespace-nowrap px-6 py-3">Status</th><th className="whitespace-nowrap px-6 py-3">Attendance time</th><th className="whitespace-nowrap px-6 py-3">Note (optional)</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {roster.map((student) => {
                    const id = String(student.student_id);
                    const value = changes[id]?.status ?? student.status ?? '';
                    const note = changes[id]?.remarks ?? student.remarks ?? '';
                    const teacherRollNumber = student.roll_number || student.student_code;
                    const nameColor = !value
                      ? 'text-slate-900'
                      : value === 'LATE'
                        ? 'text-orange-700'
                        : presentStatuses.has(value) ? 'text-emerald-700' : 'text-rose-600';
                    return <tr key={id}>
                      <td className="px-6 py-4">
                        {isTeacher ? (
                          <button
                            type="button"
                            onClick={() => handleStudentNameClick(student)}
                            onDoubleClick={() => openStudentPermission(student)}
                            disabled={selectedDate > today}
                            title="Click to toggle present or absent. Double-click to view approved permission."
                            aria-pressed={presentStatuses.has(value)}
                            className={`text-left font-semibold transition hover:underline disabled:cursor-not-allowed ${nameColor}`}
                          >
                            {student.name}
                          </button>
                        ) : (
                          <div className={`font-semibold ${value === 'LATE' ? 'text-orange-700' : presentStatuses.has(value) ? 'text-emerald-700' : value === 'ABSENT' ? 'text-rose-600' : 'text-slate-800'}`}>{student.name}</div>
                        )}
                        <div className="mt-1 text-xs text-slate-400">{isTeacher ? `Roll Number: ${teacherRollNumber || 'Not assigned'}` : student.roll_number ? `Roll ${student.roll_number}` : 'Roll not assigned'}</div>
                      </td>
                      {!isTeacher && <td className="px-6 py-4 text-slate-500">{student.admission_number}</td>}
                      <td className="px-6 py-4">
                        <label className="sr-only" htmlFor={`status-${id}`}>Attendance status for {student.name}</label>
                        <select id={`status-${id}`} value={value} onChange={(event) => updateRecord(id, 'status', event.target.value)} disabled={selectedDate > today} className="min-w-36 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 disabled:bg-slate-50">
                          <option value="">Not marked</option>
                          {statuses.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                        </select>
                        {value === 'LATE' && <div className="mt-2">
                          <label className="sr-only" htmlFor={`late-duration-${id}`}>Late duration for {student.name}</label>
                          <select id={`late-duration-${id}`} value={Object.prototype.hasOwnProperty.call(changes[id] ?? {}, 'late_minutes') ? changes[id].late_minutes ?? '' : student.late_minutes ?? ''} onChange={(event) => updateLateDuration(id, event.target.value)} disabled={selectedDate > today} className="min-w-36 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 disabled:bg-slate-50">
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
      {permissionStudent && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto p-4"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setPermissionStudent(null); }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="student-permission-title"
            className="my-auto w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl sm:p-8"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">Student attendance details</p>
                <h2 id="student-permission-title" className="mt-1 text-xl font-extrabold text-slate-900">{permissionStudent.student.name}</h2>
                <p className="mt-1 text-sm text-slate-500">{formatDate(selectedDate)} Â· {selectedSectionLabel?.class_name} {selectedSectionLabel?.section_name}</p>
              </div>
              <button type="button" onClick={() => setPermissionStudent(null)} aria-label="Close student permission details" className="rounded-lg px-3 py-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700">Close</button>
            </div>

            {permissionStudent.permissions.length ? (
              <div className="mt-5 space-y-3">
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                  <p className="text-sm font-semibold text-emerald-800">Approved time</p>
                  <p className="mt-1 text-2xl font-extrabold text-emerald-700">
                    {formatPermissionDuration(permissionStudent.student.approved_permission_minutes || permissionStudent.permissions.reduce((sum, item) => sum + Number(item.duration_minutes || 0), 0))}
                  </p>
                </div>
                {permissionStudent.permissions.map((permission, index) => (
                  <article key={`${permission.request_type}-${permission.reviewed_at || index}`} className="rounded-2xl border border-slate-200 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-bold text-slate-800">{permissionTypeLabel(permission.request_type)}</p>
                        <p className="mt-1 text-sm text-slate-600">{formatPermissionDuration(permission.duration_minutes)} approved</p>
                      </div>
                      <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">Approved</span>
                    </div>
                    {permission.reason && <p className="mt-3 text-sm text-slate-600">Reason: {permission.reason}</p>}
                    {permission.approved_by && <p className="mt-2 text-xs text-slate-500">Approved by {permission.approved_by}</p>}
                    {permission.review_note && <p className="mt-2 text-sm text-slate-500">Teacher note: {permission.review_note}</p>}
                  </article>
                ))}
                {permissionStudent.markedStatus === 'LATE' && (
                  <p className="rounded-xl bg-orange-50 px-4 py-3 text-sm font-medium text-orange-800">
                    Marked Late for {formatPermissionDuration(permissionStudent.permissions.find((permission) => permission.request_type === 'LATE_ARRIVAL')?.duration_minutes)}. Attendance saves automatically.
                  </p>
                )}
                {permissionStudent.markedStatus === 'PRESENT' && (
                  <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
                    Marked Present for the approved early departure. Attendance saves automatically.
                  </p>
                )}
                {!permissionStudent.markedStatus && selectedDate > today && (
                  <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">Future attendance was not changed.</p>
                )}
              </div>
            ) : (
              <div className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                <p className="font-bold">No approved permission was found for this date.</p>
                {permissionStudent.markedAbsent ? (
                  <p className="mt-1">The student is marked Absent. Attendance saves automatically.</p>
                ) : (
                  <p className="mt-1">Future attendance was not changed.</p>
                )}
              </div>
            )}
            <div className="mt-6 flex justify-end">
              <button type="button" onClick={() => setPermissionStudent(null)} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700">Done</button>
            </div>
          </section>
        </div>
      )}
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
