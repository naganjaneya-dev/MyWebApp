import { useEffect, useState } from 'react';
import APIClient from '../api/client';
import { AlertCircle, Calendar, CheckCircle2, FileText, X } from '../components/Icons';

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const earliestRequestDate = () => {
  const date = new Date();
  date.setDate(date.getDate() - 30);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const latestRequestDate = () => `${new Date().getFullYear() + 1}-12-31`;

const formatDate = (value) => {
  if (!value) return '—';
  const parsed = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(parsed);
};

const inputClasses = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 outline-none transition focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10';

const statusClasses = {
  PENDING: 'bg-amber-50 text-amber-700',
  APPROVED: 'bg-emerald-50 text-emerald-700',
  REJECTED: 'bg-rose-50 text-rose-700',
};

const adminRoles = ['admin', 'super_admin', 'administrator', 'super_administrator'];

export default function LeaveRequests() {
  const role = (localStorage.getItem('role') ?? '').trim().toLowerCase().replaceAll('-', '_').replaceAll(' ', '_');
  const isTeacher = role === 'teacher';
  const isAdmin = adminRoles.includes(role);
  const isParent = role === 'parent';
  const canApply = isParent || isTeacher;
  const canRequestTiming = isParent || isTeacher;
  const canReviewStudents = isTeacher || isAdmin;
  const canReviewTeachers = isAdmin;
  const canReviewStudentTiming = isTeacher;
  const canReviewTeacherTiming = isAdmin;
  const [requests, setRequests] = useState([]);
  const [teacherRequests, setTeacherRequests] = useState([]);
  const [timingRequests, setTimingRequests] = useState([]);
  const [academicClassSections, setAcademicClassSections] = useState([]);
  const [students, setStudents] = useState([]);
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedSection, setSelectedSection] = useState('');
  const [dateRangeStart, setDateRangeStart] = useState('');
  const [dateRangeEnd, setDateRangeEnd] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [form, setForm] = useState({ from_date: today(), to_date: today(), reason: '' });
  const [timingForm, setTimingForm] = useState({
    request_type: 'LATE_ARRIVAL',
    request_date: today(),
    duration_minutes: '30',
    reason: '',
  });
  const [reviewNotes, setReviewNotes] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reviewingId, setReviewingId] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const { data } = await APIClient.get('/leave-requests');
        let configuredClassSections = [];
        if (isAdmin) {
          try {
            const { data: academicData } = await APIClient.get('/academics');
            configuredClassSections = academicData.class_sections ?? [];
          } catch {
            // Keep the leave request list usable if academic filters are unavailable.
          }
        }
        if (!active) return;
        setRequests(data.requests ?? []);
        setTeacherRequests(data.teacher_requests ?? []);
        setTimingRequests(data.timing_requests ?? []);
        setAcademicClassSections(configuredClassSections);
        setStudents(data.students ?? []);
        setSelectedStudentId((current) => (
          data.students?.some((student) => String(student.id) === current)
            ? current
            : String(data.students?.[0]?.id ?? '')
        ));
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.detail || 'Leave requests could not be loaded. Check that the API has been restarted with the latest changes.');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [isAdmin, reloadKey]);

  const selectedStudent = students.find((student) => String(student.id) === selectedStudentId);
  const classOptions = [...new Map(academicClassSections
    .filter((row) => row.class_id && row.class_name)
    .map((row) => [row.class_id, { id: row.class_id, name: row.class_name, displayOrder: row.display_order }])).values()]
    .sort((first, second) => (first.displayOrder ?? Number.MAX_SAFE_INTEGER) - (second.displayOrder ?? Number.MAX_SAFE_INTEGER)
      || first.name.localeCompare(second.name, undefined, { numeric: true }));
  const sectionOptions = academicClassSections
    .filter((row) => row.section_id && row.section_name && (!selectedClass || row.class_id === selectedClass))
    .sort((first, second) => first.section_name.localeCompare(second.section_name, undefined, { numeric: true }));
  const visibleRequests = requests.filter((request) => (
    (!selectedClass || request.class_id === selectedClass)
    && (!selectedSection || request.section_id === selectedSection)
    && (!dateRangeStart || String(request.to_date).slice(0, 10) >= dateRangeStart)
    && (!dateRangeEnd || String(request.from_date).slice(0, 10) <= dateRangeEnd)
  ));
  const hasStudentFilters = Boolean(selectedClass || selectedSection || dateRangeStart || dateRangeEnd);
  const studentTimingRequests = timingRequests.filter((request) => request.subject_type === 'student');
  const teacherTimingRequests = timingRequests.filter((request) => request.subject_type === 'teacher');

  const submitRequest = async (event) => {
    event.preventDefault();
    if (form.to_date < form.from_date) {
      setError('The end date must be on or after the start date.');
      return;
    }
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const endpoint = isTeacher ? '/leave-requests/teachers' : '/leave-requests';
      const { data } = await APIClient.post(endpoint, {
        ...(!isTeacher && isParent ? { student_id: selectedStudentId } : {}),
        from_date: form.from_date,
        to_date: form.to_date,
        reason: form.reason.trim(),
      });
      setSuccess(data.message || (isTeacher ? 'Leave request submitted to the school administrator.' : 'Leave request submitted to the class teacher.'));
      setForm((current) => ({ ...current, reason: '' }));
      setReloadKey((value) => value + 1);
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'The leave request could not be submitted. Please retry.');
    } finally {
      setSaving(false);
    }
  };

  const reviewRequest = async (request, decision, requestType = 'student') => {
    setReviewingId(request.id);
    setError('');
    setSuccess('');
    try {
      const endpoint = requestType === 'teacher'
        ? `/leave-requests/teachers/${request.id}`
        : `/leave-requests/${request.id}`;
      const { data } = await APIClient.patch(endpoint, {
        decision,
        review_note: reviewNotes[request.id]?.trim() || null,
      });
      setSuccess(data.message || `Leave request ${decision.toLowerCase()}.`);
      setReloadKey((value) => value + 1);
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'The leave request could not be reviewed.');
    } finally {
      setReviewingId('');
    }
  };

  const submitTimingRequest = async (event) => {
    event.preventDefault();
    if (timingForm.duration_minutes === 'over_limit') return;
    const duration = Number(timingForm.duration_minutes);
    if (!Number.isInteger(duration) || duration < 30 || duration > 60 || duration % 30) {
      setError('Attendance timing requests are limited to 30-minute steps, up to 1 hour.');
      return;
    }
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await APIClient.post('/leave-requests/timing', {
        ...(isParent ? { student_id: selectedStudentId } : {}),
        request_type: timingForm.request_type,
        request_date: timingForm.request_date,
        duration_minutes: duration,
        reason: timingForm.reason.trim(),
      });
      setSuccess(data.message || 'Attendance timing request submitted for approval.');
      setTimingForm((current) => ({ ...current, reason: '' }));
      setReloadKey((value) => value + 1);
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'The attendance timing request could not be submitted. Please retry.');
    } finally {
      setSaving(false);
    }
  };

  const reviewTimingRequest = async (request, decision) => {
    setReviewingId(request.id);
    setError('');
    setSuccess('');
    try {
      const { data } = await APIClient.patch(`/leave-requests/timing/${request.id}`, {
        decision,
        review_note: reviewNotes[request.id]?.trim() || null,
      });
      setSuccess(data.message || `Attendance timing request ${decision.toLowerCase()}.`);
      setReloadKey((value) => value + 1);
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'The attendance timing request could not be reviewed.');
    } finally {
      setReviewingId('');
    }
  };

  const pageTitle = isTeacher ? 'Teacher Leave Requests' : isAdmin ? 'Leave Requests' : 'Child Leave Requests';
  const pageDescription = isTeacher
    ? 'Submit your leave request for Admin approval and review student requests assigned to your sections.'
    : isAdmin
      ? 'Review student leave requests and approve or decline teacher leave requests.'
      : 'Submit leave requests for your linked children for their class teacher to review.';

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:p-8">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><Calendar className="h-6 w-6" /></span>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{pageTitle}</h1>
            <p className="mt-1 text-sm text-slate-500">{pageDescription}</p>
          </div>
        </div>
        <span className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700">{isTeacher ? 'Admin approval' : isAdmin ? 'School leave review' : 'Class teacher review'}</span>
      </section>

      {error && <Message type="error" text={error} />}
      {success && <Message type="success" text={success} />}

      {canApply && (
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
          <div className="mb-5">
            <h2 className="text-lg font-bold text-slate-900">Apply for leave</h2>
            <p className="mt-1 text-sm text-slate-500">
              {isTeacher ? 'Your request will be sent to the school administrator for approval.' : 'Your request will be routed to the selected child’s class teacher for review.'}
            </p>
          </div>
          {loading ? <LoadingState /> : (isTeacher || students.length) ? (
            <form onSubmit={submitRequest} className="grid gap-4 md:grid-cols-2">
              {!isTeacher && isParent && (
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 md:col-span-2">
                  <span className="mb-2 block">Student</span>
                  <select required value={selectedStudentId} onChange={(event) => setSelectedStudentId(event.target.value)} className={inputClasses}>
                    {students.map((student) => <option key={student.id} value={student.id}>{student.name} · {student.class_name} {student.section_name}</option>)}
                  </select>
                </label>
              )}
              {!isTeacher && selectedStudent && (
                <div className="rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-900 md:col-span-2">
                  <span className="font-semibold">{selectedStudent.class_name} · Section {selectedStudent.section_name}</span>
                  <span className="text-indigo-700"> · Class teacher: {selectedStudent.class_teacher_name || 'Not assigned'}</span>
                </div>
              )}
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                <span className="mb-2 block">From date</span>
                <input required type="date" min={earliestRequestDate()} max={latestRequestDate()} value={form.from_date} onChange={(event) => setForm({ ...form, from_date: event.target.value, to_date: form.to_date < event.target.value ? event.target.value : form.to_date })} className={inputClasses} />
              </label>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                <span className="mb-2 block">To date</span>
                <input required type="date" min={form.from_date} max={latestRequestDate()} value={form.to_date} onChange={(event) => setForm({ ...form, to_date: event.target.value })} className={inputClasses} />
              </label>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 md:col-span-2">
                <span className="mb-2 block">Reason</span>
                <textarea required minLength={5} maxLength={2000} rows={3} value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} placeholder="Please explain the reason for the leave request" className={inputClasses} />
              </label>
              {!isTeacher && !selectedStudent?.class_teacher_name && <p role="status" className="text-sm text-amber-700 md:col-span-2">A class teacher must be assigned in Admin → Academics before leave can be submitted.</p>}
              <div className="md:col-span-2">
                <button type="submit" disabled={saving || (!isTeacher && !selectedStudent?.class_teacher_name)} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
                  <FileText className="h-4 w-4" />{saving ? 'Submitting…' : 'Submit leave request'}
                </button>
              </div>
            </form>
          ) : <EmptyState text={isParent ? 'No active linked students with a current class enrollment were found.' : 'Your login is not linked to an actively enrolled student profile.'} />}
        </section>
      )}

      {(canRequestTiming || canReviewStudentTiming || canReviewTeacherTiming) && (
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
          <div className="mb-5">
            <h2 className="text-lg font-bold text-slate-900">Late arrival and early departure</h2>
            <p className="mt-1 text-sm text-slate-500">Requests are available in 30-minute steps up to a maximum of 1 hour. Parent requests go to the selected child’s class teacher; teacher requests go to Admin.</p>
          </div>

          {canRequestTiming && (
            <form onSubmit={submitTimingRequest} className="grid gap-4 rounded-2xl bg-slate-50 p-5 md:grid-cols-2">
              <div className="md:col-span-2">
                <h3 className="font-semibold text-slate-900">Request an attendance timing change</h3>
                <p className="mt-1 text-sm text-slate-500">{isTeacher ? 'Admin will approve or decline your request.' : 'The selected child’s class teacher will approve or decline your request.'}</p>
              </div>
              {isParent && (
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 md:col-span-2">
                  <span className="mb-2 block">Child</span>
                  <select required value={selectedStudentId} onChange={(event) => setSelectedStudentId(event.target.value)} className={inputClasses}>
                    {students.map((student) => <option key={student.id} value={student.id}>{student.name} Â· {student.class_name} {student.section_name}</option>)}
                  </select>
                </label>
              )}
              {isParent && selectedStudent && (
                <div className="rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-900 md:col-span-2">
                  <span className="font-semibold">{selectedStudent.class_name} Â· Section {selectedStudent.section_name}</span>
                  <span className="text-indigo-700"> Â· Class teacher: {selectedStudent.class_teacher_name || 'Not assigned'}</span>
                </div>
              )}
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                <span className="mb-2 block">Request type</span>
                <select value={timingForm.request_type} onChange={(event) => setTimingForm({ ...timingForm, request_type: event.target.value })} className={inputClasses}>
                  <option value="LATE_ARRIVAL">Coming to school late</option>
                  <option value="EARLY_DEPARTURE">Going home early</option>
                </select>
              </label>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                <span className="mb-2 block">Date</span>
                <input required type="date" min={earliestRequestDate()} max={latestRequestDate()} value={timingForm.request_date} onChange={(event) => setTimingForm({ ...timingForm, request_date: event.target.value })} className={inputClasses} />
              </label>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                <span className="mb-2 block">Duration</span>
                <select value={timingForm.duration_minutes} onChange={(event) => {
                  if (event.target.value === 'over_limit') {
                    setTimingForm({ ...timingForm, duration_minutes: 'over_limit' });
                    setError('');
                    return;
                  }
                  setTimingForm({ ...timingForm, duration_minutes: event.target.value });
                  setError('');
                }} className={inputClasses}>
                  <option value="30">30 minutes</option>
                  <option value="60">1 hour</option>
                  <option value="over_limit">More than 1 hour</option>
                </select>
                {timingForm.duration_minutes === 'over_limit' && (
                  <div role="alert" className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                    {isTeacher
                      ? 'Attendance timing requests cannot be more than 1 hour.'
                      : 'For more than 1 hour, please apply for a half-day leave request instead.'}
                  </div>
                )}
              </label>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                <span className="mb-2 block">Approval route</span>
                <div className={`${inputClasses} flex items-center`}>{isTeacher ? 'School administrator' : 'Selected child’s class teacher'}</div>
              </label>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 md:col-span-2">
                <span className="mb-2 block">Reason</span>
                <textarea required minLength={5} maxLength={2000} rows={3} value={timingForm.reason} onChange={(event) => setTimingForm({ ...timingForm, reason: event.target.value })} placeholder="Explain why you need this timing change" className={inputClasses} />
              </label>
              <div className="md:col-span-2">
                <button type="submit" disabled={saving || timingForm.duration_minutes === 'over_limit' || (isParent && !selectedStudent?.class_teacher_name)} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"><FileText className="h-4 w-4" />{saving ? 'Submitting...' : 'Submit timing request'}</button>
              </div>
            </form>
          )}

          <div className={`mt-6 grid items-start gap-6 ${isTeacher || isAdmin ? 'xl:grid-cols-2' : ''}`}>
            {(isParent || isTeacher || isAdmin) && (
              <TimingRequestPanel
                title={isParent ? 'Child attendance timing requests' : isAdmin ? 'Student timing requests' : 'Student timing requests for review'}
                description={isParent ? 'Track class-teacher decisions for your children’s requests.' : 'Late arrival and early departure requests for student records.'}
                requests={studentTimingRequests}
                canReview={canReviewStudentTiming}
                reviewNotes={reviewNotes}
                reviewingId={reviewingId}
                onNoteChange={(requestId, value) => setReviewNotes({ ...reviewNotes, [requestId]: value })}
                onDecision={reviewTimingRequest}
                emptyText={isParent ? 'No attendance timing requests have been submitted for your children yet.' : isTeacher ? 'There are no student attendance timing requests for your sections.' : 'No student attendance timing requests have been submitted yet.'}
              />
            )}
            {(isTeacher || isAdmin) && (
              <TimingRequestPanel
                title={isAdmin ? 'Teacher timing requests' : 'My attendance timing requests'}
                description={isAdmin ? 'Approve or decline timing requests submitted by teachers.' : 'Track the Admin decision for your timing requests.'}
                requests={teacherTimingRequests}
                canReview={canReviewTeacherTiming}
                reviewNotes={reviewNotes}
                reviewingId={reviewingId}
                onNoteChange={(requestId, value) => setReviewNotes({ ...reviewNotes, [requestId]: value })}
                onDecision={reviewTimingRequest}
                emptyText={isAdmin ? 'No teacher attendance timing requests have been submitted yet.' : 'You have not submitted an attendance timing request yet.'}
              />
            )}
          </div>
        </section>
      )}

      <div className={isAdmin ? 'grid items-start gap-6 xl:grid-cols-2' : 'space-y-6'}>
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{isAdmin ? 'Student Leave Request' : canReviewStudents ? 'Student requests for review' : 'Student leave request history'}</h2>
            <p className="mt-1 text-sm text-slate-500">{canReviewStudents ? 'Assigned class teachers and Admin can make a decision.' : 'Track the status of your submitted student leave requests.'}</p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">{visibleRequests.length} request{visibleRequests.length === 1 ? '' : 's'}</span>
        </div>
        {isAdmin && !loading && (
          <div className="mb-5 grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
              <span className="mb-2 block">Class</span>
              <select value={selectedClass} onChange={(event) => { setSelectedClass(event.target.value); setSelectedSection(''); }} className={inputClasses} aria-label="Filter student leave requests by class">
                <option value="">All classes</option>
                {classOptions.map((classItem) => <option key={classItem.id} value={classItem.id}>{classItem.name}</option>)}
              </select>
            </label>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
              <span className="mb-2 block">Section</span>
              <select value={selectedSection} onChange={(event) => setSelectedSection(event.target.value)} className={inputClasses} aria-label="Filter student leave requests by section">
                <option value="">All sections</option>
                {sectionOptions.map((section) => <option key={section.section_id} value={section.section_id}>{selectedClass ? section.section_name : `${section.class_name} · ${section.section_name}`}</option>)}
              </select>
            </label>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
              <span className="mb-2 block">Date range · From</span>
              <input type="date" value={dateRangeStart} max={dateRangeEnd || undefined} onChange={(event) => setDateRangeStart(event.target.value)} className={inputClasses} aria-label="Filter student leave requests from this date" />
            </label>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
              <span className="mb-2 block">Date range · To</span>
              <input type="date" value={dateRangeEnd} min={dateRangeStart || undefined} onChange={(event) => setDateRangeEnd(event.target.value)} className={inputClasses} aria-label="Filter student leave requests through this date" />
            </label>
          </div>
        )}
        {loading ? <LoadingState /> : visibleRequests.length ? (
          <div className="space-y-4">
            {visibleRequests.map((request) => (
              <article key={request.id} className="rounded-2xl border border-slate-200 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-slate-900">{request.student_name}</h3>
                    <p className="mt-1 text-sm text-slate-500">{request.class_name} · Section {request.section_name} · {request.admission_number}</p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClasses[request.status] || 'bg-slate-100 text-slate-700'}`}>{request.status}</span>
                </div>
                <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-600">
                  <span><strong className="text-slate-800">Dates:</strong> {formatDate(request.from_date)} – {formatDate(request.to_date)}</span>
                  <span><strong className="text-slate-800">Class teacher:</strong> {request.class_teacher_name || 'Not assigned'}</span>
                  {canReviewStudents && <span><strong className="text-slate-800">Submitted by:</strong> {request.requester_name || 'Account holder'}</span>}
                </div>
                <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{request.reason}</p>
                {request.review_note && <p className="mt-3 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600"><strong className="text-slate-800">Review note:</strong> {request.review_note}</p>}
                {canReviewStudents && request.status === 'PENDING' && (
                  <ReviewControls request={request} note={reviewNotes[request.id] ?? ''} noteLabel="Optional note to student/parent" reviewing={reviewingId === request.id} onNoteChange={(value) => setReviewNotes({ ...reviewNotes, [request.id]: value })} onDecision={(decision) => reviewRequest(request, decision)} />
                )}
              </article>
            ))}
          </div>
        ) : <EmptyState text={requests.length && hasStudentFilters ? 'No student leave requests match the selected filters.' : isTeacher ? 'There are no student leave requests assigned to your sections.' : 'No student leave requests have been submitted yet.'} />}
      </section>

      {(isTeacher || isAdmin) && (
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">{isAdmin ? 'Teacher Leave Request' : 'My teacher leave requests'}</h2>
              <p className="mt-1 text-sm text-slate-500">{isAdmin ? 'Review teacher leave requests and record your decision.' : 'Track the approval status of your leave requests.'}</p>
            </div>
            <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">{teacherRequests.length} request{teacherRequests.length === 1 ? '' : 's'}</span>
          </div>
          {loading ? <LoadingState /> : teacherRequests.length ? (
            <div className="space-y-4">
              {teacherRequests.map((request) => (
                <article key={request.id} className="rounded-2xl border border-slate-200 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-bold text-slate-900">{request.teacher_name || 'Teacher'}</h3>
                      <p className="mt-1 text-sm text-slate-500">{request.employee_number ? `Employee ${request.employee_number}` : request.teacher_email || 'Teacher leave request'}</p>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClasses[request.status] || 'bg-slate-100 text-slate-700'}`}>{request.status}</span>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-600">
                    <span><strong className="text-slate-800">Dates:</strong> {formatDate(request.from_date)} – {formatDate(request.to_date)}</span>
                    {isAdmin && <span><strong className="text-slate-800">Submitted by:</strong> {request.requester_name || request.teacher_name || 'Teacher'}</span>}
                    {request.reviewed_at && <span><strong className="text-slate-800">Reviewed:</strong> {formatDate(String(request.reviewed_at).slice(0, 10))}</span>}
                  </div>
                  <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{request.reason}</p>
                  {request.review_note && <p className="mt-3 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600"><strong className="text-slate-800">Admin note:</strong> {request.review_note}</p>}
                  {canReviewTeachers && request.status === 'PENDING' && (
                    <ReviewControls request={request} note={reviewNotes[request.id] ?? ''} noteLabel="Optional note to teacher" reviewing={reviewingId === request.id} onNoteChange={(value) => setReviewNotes({ ...reviewNotes, [request.id]: value })} onDecision={(decision) => reviewRequest(request, decision, 'teacher')} />
                  )}
                </article>
              ))}
            </div>
          ) : <EmptyState text={isAdmin ? 'No teacher leave requests have been submitted yet.' : 'You have not submitted any teacher leave requests yet.'} />}
        </section>
      )}
      </div>
    </div>
  );
}

function formatTimingType(value) {
  return value === 'EARLY_DEPARTURE' ? 'Going home early' : 'Coming to school late';
}

function formatDuration(value) {
  const minutes = Number(value);
  if (minutes === 60) return '1 hour';
  if (minutes === 90) return '1 hour 30 minutes';
  if (minutes === 120) return '2 hours';
  return `${minutes} minutes`;
}

function TimingRequestPanel({ title, description, requests, canReview, reviewNotes, reviewingId, onNoteChange, onDecision, emptyText }) {
  return (
    <section className="rounded-2xl border border-slate-200 p-5">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-900">{title}</h3>
          <p className="mt-1 text-sm text-slate-500">{description}</p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">{requests.length} request{requests.length === 1 ? '' : 's'}</span>
      </div>
      {requests.length ? (
        <div className="space-y-4">
          {requests.map((request) => (
            <article key={request.id} className="rounded-2xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h4 className="font-semibold text-slate-900">{request.student_name || request.teacher_name || 'Attendance timing request'}</h4>
                  <p className="mt-1 text-sm text-slate-500">{formatTimingType(request.request_type)} · {formatDate(request.request_date)} · {formatDuration(request.duration_minutes)}</p>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClasses[request.status] || 'bg-slate-100 text-slate-700'}`}>{request.status}</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-600">
                {request.class_name && <span><strong className="text-slate-800">Class:</strong> {request.class_name} · Section {request.section_name}</span>}
                {request.class_teacher_name && <span><strong className="text-slate-800">Class teacher:</strong> {request.class_teacher_name}</span>}
                {canReview && <span><strong className="text-slate-800">Submitted by:</strong> {request.requester_name || request.student_name || request.teacher_name || 'Account holder'}</span>}
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{request.reason}</p>
              {request.review_note && <p className="mt-3 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600"><strong className="text-slate-800">Review note:</strong> {request.review_note}</p>}
              {canReview && request.status === 'PENDING' && (
                <ReviewControls
                  request={request}
                  note={reviewNotes[request.id] ?? ''}
                  noteLabel="Optional approval note"
                  reviewing={reviewingId === request.id}
                  onNoteChange={(value) => onNoteChange(request.id, value)}
                  onDecision={(decision) => onDecision(request, decision)}
                />
              )}
            </article>
          ))}
        </div>
      ) : <EmptyState text={emptyText} />}
    </section>
  );
}

function ReviewControls({ request, note, noteLabel, reviewing, onNoteChange, onDecision }) {
  return (
    <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
      <input maxLength={2000} value={note} onChange={(event) => onNoteChange(event.target.value)} placeholder={noteLabel} className={`${inputClasses} sm:flex-1`} aria-label={`Review note for ${request.teacher_name || request.student_name || 'leave request'}`} />
      <div className="flex gap-2">
        <button type="button" disabled={reviewing} onClick={() => onDecision('APPROVED')} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"><CheckCircle2 className="h-4 w-4" />Approve</button>
        <button type="button" disabled={reviewing} onClick={() => onDecision('REJECTED')} className="inline-flex items-center gap-2 rounded-xl border border-rose-200 px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"><X className="h-4 w-4" />Decline</button>
      </div>
    </div>
  );
}

function Message({ type, text }) {
  const success = type === 'success';
  const Icon = success ? CheckCircle2 : AlertCircle;
  return <div role={success ? 'status' : 'alert'} className={`flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm font-medium ${success ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-rose-200 bg-rose-50 text-rose-700'}`}><Icon className="mt-0.5 h-4 w-4 shrink-0" />{text}</div>;
}

function LoadingState() {
  return <div className="py-12 text-center text-sm text-slate-500">Loading leave requests…</div>;
}

function EmptyState({ text }) {
  return <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-5 py-12 text-center text-sm text-slate-500">{text}</div>;
}
