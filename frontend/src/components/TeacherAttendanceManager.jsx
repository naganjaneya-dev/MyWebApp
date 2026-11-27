import { useEffect, useMemo, useState } from 'react';
import APIClient from '../api/client';
import { AlertCircle, Calendar, CheckCircle2, Search, UserCheck } from './Icons';

const attendanceStatuses = [
  { value: 'PRESENT', label: 'Present' },
  { value: 'ABSENT', label: 'Absent' },
  { value: 'LATE', label: 'Late' },
  { value: 'ON_LEAVE', label: 'On leave' },
];

const lateDurationOptions = [
  { value: '30', label: '30 minutes' },
  { value: '60', label: '1 hour' },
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

const formatDate = (value) => {
  if (!value) return '';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(date);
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

const statusLabel = (value) => attendanceStatuses.find((item) => item.value === value)?.label ?? value;

export default function TeacherAttendanceManager({ canEdit = false }) {
  const today = useMemo(() => localDateValue(), []);
  const [attendanceDate, setAttendanceDate] = useState(today);
  const [teachers, setTeachers] = useState([]);
  const [records, setRecords] = useState({});
  const [query, setQuery] = useState('');
  const [selectedTeacherId, setSelectedTeacherId] = useState('');
  const [status, setStatus] = useState('');
  const [lateMinutes, setLateMinutes] = useState('');
  const [remarks, setRemarks] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError('');
      setSuccess('');
      setRecords({});
      try {
        const { data } = await APIClient.get('/attendance/teachers', { params: { attendance_date: attendanceDate } });
        if (!active) return;
        const roster = data.teachers ?? [];
        setTeachers(roster);
        setRecords(Object.fromEntries(roster
          .filter((teacher) => teacher.status)
          .map((teacher) => [String(teacher.teacher_id), {
            status: teacher.status,
            late_minutes: teacher.late_minutes ?? null,
            remarks: teacher.remarks ?? '',
            attendance_time: teacher.attendance_time ?? null,
          }])));
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.detail || 'Teacher attendance could not be loaded. Check the API and try again.');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [attendanceDate]);

  const filteredTeachers = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return teachers.filter((teacher) => {
      if (!canEdit && records[String(teacher.teacher_id)]) return false;
      if (!normalizedQuery) return true;
      return [teacher.name, teacher.employee_number, teacher.designation]
        .some((value) => String(value ?? '').toLowerCase().includes(normalizedQuery));
    });
  }, [canEdit, query, records, teachers]);

  const selectedTeacher = teachers.find((teacher) => String(teacher.teacher_id) === selectedTeacherId);
  const selectedRecordIds = useMemo(() => Object.keys(records).sort((firstId, secondId) => {
    const recordedAt = (recordId) => {
      const timestamp = new Date(records[recordId]?.attendance_time ?? 0).getTime();
      return Number.isNaN(timestamp) ? 0 : timestamp;
    };
    return recordedAt(secondId) - recordedAt(firstId);
  }), [records]);

  const clearEditor = () => {
    setSelectedTeacherId('');
    setQuery('');
    setStatus('');
    setLateMinutes('');
    setRemarks('');
    setDropdownOpen(false);
  };

  const chooseTeacher = (teacher) => {
    const id = String(teacher.teacher_id);
    const existing = records[id] ?? { status: teacher.status ?? '', late_minutes: teacher.late_minutes ?? null, remarks: teacher.remarks ?? '' };
    if (!canEdit && records[id]) {
      setError('Attendance is already saved for this teacher. An administrator can make corrections.');
      return;
    }
    setSelectedTeacherId(id);
    setQuery(`${teacher.name}${teacher.employee_number ? ` · ${teacher.employee_number}` : ''}`);
    setStatus(existing.status);
    setLateMinutes(existing.late_minutes ? String(existing.late_minutes) : '');
    setRemarks(existing.remarks);
    setDropdownOpen(false);
    setError('');
    setSuccess('');
  };

  const addOrUpdateTeacher = async () => {
    if (!selectedTeacher) {
      setError('Select a teacher from the searchable list first.');
      setDropdownOpen(true);
      return;
    }
    if (!status) {
      setError('Choose an attendance status before adding this teacher.');
      return;
    }
    if (!canEdit && records[selectedTeacherId]) {
      setError('Attendance is already saved for this teacher. An administrator can make corrections.');
      return;
    }
    if (status === 'LATE' && !lateMinutes) {
      setError('Choose a late duration of 1 hour or less before saving.');
      return;
    }
    if (status === 'LATE' && !remarks.trim()) {
      setError('Enter a comment explaining the late arrival before saving.');
      return;
    }
    // Teacher IDs are UUIDs; preserve them as strings in the API payload.
    const teacherId = selectedTeacherId;
    const savedStatus = status;
    const savedLateMinutes = savedStatus === 'LATE' ? Number(lateMinutes) : null;
    const savedRemarks = remarks.trim();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await APIClient.post('/attendance/teachers', {
        attendance_date: attendanceDate,
        records: [{ teacher_id: teacherId, status: savedStatus, late_minutes: savedLateMinutes, remarks: savedRemarks || null }],
      });
      const savedRecord = data.records?.find((record) => String(record.teacher_id) === String(teacherId));
      setRecords((current) => ({
        ...current,
        [String(teacherId)]: {
          status: savedStatus,
          late_minutes: savedLateMinutes,
          remarks: savedRemarks,
          attendance_time: savedRecord?.attendance_time ?? current[String(teacherId)]?.attendance_time ?? null,
        },
      }));
      setSuccess(data.message || `Attendance saved for ${selectedTeacher.name}.`);
      clearEditor();
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'Teacher attendance could not be saved. Please retry.');
    } finally {
      setSaving(false);
    }
  };

  const editTeacher = (teacher) => {
    chooseTeacher(teacher);
    document.getElementById('teacher-attendance-search')?.focus();
  };

  const markAllPresent = async () => {
    const teachersToMark = canEdit
      ? teachers
      : teachers.filter((teacher) => !records[String(teacher.teacher_id)]);
    if (!teachersToMark.length) {
      setSuccess('Attendance has already been recorded for every active teacher.');
      return;
    }
    const nextRecords = {
      ...records,
      ...Object.fromEntries(teachersToMark.map((teacher) => {
      const id = String(teacher.teacher_id);
      return [id, { status: 'PRESENT', late_minutes: null, remarks: records[id]?.remarks ?? teacher.remarks ?? '' }];
      })),
    };
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await APIClient.post('/attendance/teachers', {
        attendance_date: attendanceDate,
        records: teachersToMark.map((teacher) => ({
          teacher_id: String(teacher.teacher_id),
          status: 'PRESENT',
          late_minutes: null,
          remarks: nextRecords[String(teacher.teacher_id)].remarks.trim() || null,
        })),
      });
      const attendanceTimes = Object.fromEntries((data.records ?? []).map((record) => [
        String(record.teacher_id),
        record.attendance_time ?? null,
      ]));
      setRecords(Object.fromEntries(Object.entries(nextRecords).map(([id, record]) => [id, {
        ...record,
        attendance_time: attendanceTimes[id] ?? record.attendance_time ?? null,
      }])));
      setSuccess(data.message || 'All teacher attendance saved as present.');
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'Teacher attendance could not be saved. Please retry.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-col justify-between gap-4 border-b border-slate-100 px-4 py-5 sm:px-6 xl:flex-row xl:items-center">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-violet-50 text-violet-600">
            <UserCheck className="h-6 w-6" />
          </span>
          <div>
            <h1 className="font-bold text-slate-900">Teacher daily attendance</h1>
            <p className="mt-1 text-sm text-slate-500">Search for a teacher, choose a status, add an optional note, and save their details directly.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Calendar className="h-5 w-5 text-slate-500" />
          <label className="sr-only" htmlFor="teacher-attendance-date">Attendance date</label>
          <input id="teacher-attendance-date" type="date" value={attendanceDate} max={today} onChange={(event) => { setAttendanceDate(event.target.value); clearEditor(); setError(''); setSuccess(''); }} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700" />
          {canEdit && <button type="button" onClick={markAllPresent} disabled={!teachers.length || loading || saving || attendanceDate !== today} className="rounded-xl border border-indigo-200 px-4 py-2.5 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50">{saving ? 'Saving…' : 'Mark all present'}</button>}
        </div>
      </header>

      <p className="border-b border-slate-100 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-800 sm:px-6">Unmarked teachers are not counted as absent. Select a teacher and explicit status to create an attendance record for {formatDate(attendanceDate)}.</p>

      {error && <div role="alert" className="mx-4 mt-5 flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700 sm:mx-6"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
      {success && <div role="status" className="mx-4 mt-5 flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700 sm:mx-6"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />{success}</div>}

      <div className="grid gap-4 p-4 sm:p-6 lg:grid-cols-3 lg:items-start">
        <div
          className="relative"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setDropdownOpen(false);
          }}
        >
          <label htmlFor="teacher-attendance-search" className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">Teacher</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="teacher-attendance-search"
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={dropdownOpen}
              aria-controls="teacher-attendance-options"
              autoComplete="off"
              value={query}
              placeholder={loading ? 'Loading teachers…' : 'Search name, staff ID, specialty…'}
              disabled={loading || !teachers.length || attendanceDate > today}
              onFocus={() => setDropdownOpen(true)}
              onChange={(event) => { setQuery(event.target.value); setSelectedTeacherId(''); setStatus(''); setRemarks(''); setDropdownOpen(true); setError(''); }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setDropdownOpen(false);
                if (event.key === 'Enter' && dropdownOpen && filteredTeachers.length) {
                  event.preventDefault();
                  chooseTeacher(filteredTeachers[0]);
                }
              }}
              className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50"
            />
          </div>
          {dropdownOpen && !loading && attendanceDate <= today && (
            <div id="teacher-attendance-options" role="listbox" aria-label="Teachers" className="mt-2 max-h-64 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
              {filteredTeachers.length ? filteredTeachers.map((teacher) => (
                <button key={teacher.teacher_id} type="button" role="option" aria-selected={String(teacher.teacher_id) === selectedTeacherId} onMouseDown={(event) => event.preventDefault()} onClick={() => chooseTeacher(teacher)} className="w-full rounded-lg px-3 py-2.5 text-left transition hover:bg-indigo-50 focus:bg-indigo-50 focus:outline-none">
                  <span className="block text-sm font-semibold text-slate-800">{teacher.name}</span>
                  <span className="mt-0.5 block text-xs text-slate-500">{[teacher.employee_number, teacher.designation].filter(Boolean).join(' · ') || 'Teacher'}</span>
                </button>
              )) : <p className="px-3 py-4 text-sm text-slate-500">No teachers match “{query}”.</p>}
            </div>
          )}
        </div>

        <div>
          <label htmlFor="teacher-attendance-status" className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">Status</label>
          <select id="teacher-attendance-status" value={status} onChange={(event) => { const nextStatus = event.target.value; setStatus(nextStatus); if (nextStatus !== 'LATE') setLateMinutes(''); setError(''); }} disabled={!selectedTeacher || attendanceDate > today} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700 disabled:bg-slate-50">
            <option value="">Choose status</option>
            {attendanceStatuses.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
          {status === 'LATE' && <div className="mt-3">
            <label htmlFor="teacher-late-duration" className="mb-2 block text-xs font-semibold uppercase tracking-wide text-amber-700">Late by</label>
            <select id="teacher-late-duration" value={lateMinutes} onChange={(event) => { setLateMinutes(event.target.value); setError(''); }} disabled={!selectedTeacher || attendanceDate > today} className="w-full rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm font-medium text-amber-800 disabled:bg-slate-50">
              <option value="">Select duration</option>
              {lateDurationOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>}
        </div>

        <div className="flex min-w-0 items-end gap-3">
          <div className="min-w-0 flex-1">
            <label htmlFor="teacher-attendance-note" className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">{status === 'LATE' ? 'Comment (required)' : 'Comment (optional)'}</label>
            <input id="teacher-attendance-note" type="text" maxLength={1000} value={remarks} onChange={(event) => { setRemarks(event.target.value); if (status === 'LATE' && event.target.value.trim()) setError(''); }} placeholder={status === 'LATE' ? 'Explain the late arrival' : 'Add a note…'} required={status === 'LATE'} disabled={!selectedTeacher || attendanceDate > today} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-700 placeholder:text-slate-400 disabled:bg-slate-50" />
          </div>
          <button type="button" onClick={addOrUpdateTeacher} disabled={!selectedTeacher || !status || (status === 'LATE' && (!lateMinutes || !remarks.trim())) || loading || saving || attendanceDate > today} className="shrink-0 rounded-xl border border-indigo-200 px-4 py-3 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50">{saving ? 'Saving…' : 'Save Details'}</button>
        </div>
      </div>

      <div className="border-t border-slate-100">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-4 sm:px-6">
          <div>
            <h2 className="font-bold text-slate-900">Selected teachers</h2>
            <p className="mt-1 text-sm text-slate-500">{selectedRecordIds.length} marked for {formatDate(attendanceDate)}</p>
          </div>
          {loading && <span className="text-sm text-slate-500">Loading teacher list…</span>}
        </div>
        {selectedRecordIds.length ? (
          <>
          <div className="divide-y divide-slate-100 md:hidden">
            {selectedRecordIds.map((id) => {
              const teacher = teachers.find((item) => String(item.teacher_id) === id);
              if (!teacher) return null;
              const record = records[id];
              return <article key={id} className="min-w-0 p-4">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="break-words font-semibold text-slate-800">{teacher.name}</h3>
                    <p className="mt-1 break-words text-xs text-slate-500">{teacher.designation || 'Teacher'}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">{statusLabel(record.status)}</span>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  <div className="min-w-0">
                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Staff ID</dt>
                    <dd className="mt-1 break-words text-slate-600">{teacher.employee_number || '—'}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Attendance time</dt>
                    <dd className="mt-1 break-words text-slate-600">{formatAttendanceTime(record.attendance_time)}</dd>
                  </div>
                  {record.status === 'LATE' && record.late_minutes && <div className="min-w-0">
                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Late by</dt>
                    <dd className="mt-1 break-words text-slate-600">{formatLateDuration(record.late_minutes)}</dd>
                  </div>}
                  <div className="col-span-2 min-w-0">
                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Comment</dt>
                    <dd className="mt-1 break-words text-slate-600">{record.remarks || '—'}</dd>
                  </div>
                </dl>
                {canEdit && <button type="button" onClick={() => editTeacher(teacher)} disabled={attendanceDate > today} className="mt-4 font-semibold text-indigo-700 hover:text-indigo-900 disabled:cursor-not-allowed disabled:opacity-50">Edit</button>}
              </article>;
            })}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-400">
                <tr><th className="whitespace-nowrap px-6 py-3">Teacher</th><th className="whitespace-nowrap px-6 py-3">Staff ID</th><th className="whitespace-nowrap px-6 py-3">Status</th><th className="whitespace-nowrap px-6 py-3">Attendance time</th><th className="whitespace-nowrap px-6 py-3">Comment</th>{canEdit && <th className="whitespace-nowrap px-6 py-3">Action</th>}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selectedRecordIds.map((id) => {
                  const teacher = teachers.find((item) => String(item.teacher_id) === id);
                  if (!teacher) return null;
                  return <tr key={id}>
                    <td className="px-6 py-4 font-semibold text-slate-800">{teacher.name}<span className="mt-1 block text-xs font-normal text-slate-500">{teacher.designation || 'Teacher'}</span></td>
                    <td className="px-6 py-4 text-slate-500">{teacher.employee_number || '—'}</td>
                    <td className="px-6 py-4"><span className="inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">{statusLabel(records[id].status)}{records[id].status === 'LATE' && records[id].late_minutes ? ` · ${formatLateDuration(records[id].late_minutes)}` : ''}</span></td>
                    <td className="px-6 py-4 whitespace-nowrap text-slate-500">{formatAttendanceTime(records[id].attendance_time)}</td>
                    <td className="max-w-xs px-6 py-4 text-slate-500">{records[id].remarks || '—'}</td>
                    {canEdit && <td className="px-6 py-4"><button type="button" onClick={() => editTeacher(teacher)} disabled={attendanceDate > today} className="font-semibold text-indigo-700 hover:text-indigo-900 disabled:cursor-not-allowed disabled:opacity-50">Edit</button></td>}
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
          </>
        ) : (
          <div className="px-6 pb-10 pt-5 text-center">
            <UserCheck className="mx-auto h-9 w-9 text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-slate-700">No teachers marked yet</p>
            <p className="mt-1 text-sm text-slate-500">{teachers.length ? 'Search for a teacher above, select a status, and add them to this attendance list.' : loading ? 'Loading active teachers…' : 'There are no active teachers to mark attendance for.'}</p>
          </div>
        )}
      </div>
    </section>
  );
}
