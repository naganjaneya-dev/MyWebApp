import { useEffect, useState } from 'react';
import APIClient from '../api/client';
import { Calendar, CheckCircle2, Clock, FileText, X } from '../components/Icons';
import { isFrontOfficeRole } from '../utils/roles';

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const inputClasses = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 outline-none transition focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10';
const statusClasses = {
  PENDING: 'bg-amber-50 text-amber-700',
  APPROVED: 'bg-emerald-50 text-emerald-700',
  REJECTED: 'bg-rose-50 text-rose-700',
};

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

function formatTime(value) {
  if (!value) return '';
  const [hour, minute] = String(value).slice(0, 5).split(':').map(Number);
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
}

export default function NonTeachingStaff() {
  const role = String(localStorage.getItem('role') ?? '').trim().toLowerCase().replaceAll('-', '_').replaceAll(' ', '_');
  const canReview = isFrontOfficeRole(role);
  const [requests, setRequests] = useState([]);
  const [staff, setStaff] = useState([]);
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reviewingId, setReviewingId] = useState('');
  const [requestType, setRequestType] = useState('LEAVE');
  const [form, setForm] = useState({ from_date: today(), to_date: today(), from_time: '09:00', to_time: '10:00', reason: '' });
  const [reviewNotes, setReviewNotes] = useState({});
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    APIClient.get('/non-teaching-staff/requests')
      .then(({ data }) => {
        if (!active) return;
        setRequests(data.requests ?? []);
        setStaff(data.staff ?? []);
        setSelectedStaffId((current) => (
          data.staff?.some((member) => String(member.id) === current)
            ? current
            : String(data.staff?.[0]?.id ?? '')
        ));
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.detail || 'Requests could not be loaded. Please try again.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reloadKey]);

  const submitRequest = async (event) => {
    event.preventDefault();
    if (requestType === 'LEAVE' && form.to_date < form.from_date) {
      setError('The final leave date must be on or after the start date.');
      return;
    }
    if (requestType === 'PERMISSION' && form.to_time <= form.from_time) {
      setError('The permission end time must be after the start time.');
      return;
    }
    if (requestType === 'PERMISSION') {
      const [toHour, toMinute] = form.to_time.split(':').map(Number);
      const [fromHour, fromMinute] = form.from_time.split(':').map(Number);
      const toMinutes = toHour * 60 + toMinute;
      const fromMinutes = fromHour * 60 + fromMinute;
      if (toMinutes - fromMinutes > 120) {
        setError('A permission request cannot exceed 2 hours.');
        return;
      }
    }
    if (canReview && !selectedStaffId) {
      setError('Add an active Back Office or Accountant account before submitting a request.');
      return;
    }

    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await APIClient.post('/non-teaching-staff/requests', {
        staff_user_id: selectedStaffId,
        request_type: requestType,
        from_date: form.from_date,
        ...(requestType === 'LEAVE'
          ? { to_date: form.to_date, from_time: null, to_time: null }
          : { to_date: form.from_date, from_time: form.from_time, to_time: form.to_time }),
        reason: form.reason.trim(),
      });
      setSuccess(data.message || 'The request has been submitted for Front Office approval.');
      setForm((current) => ({ ...current, reason: '' }));
      setReloadKey((value) => value + 1);
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'Your request could not be submitted. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const reviewRequest = async (request, decision) => {
    setReviewingId(request.id);
    setError('');
    setSuccess('');
    try {
      const { data } = await APIClient.patch(`/non-teaching-staff/requests/${request.id}`, {
        decision,
        review_note: reviewNotes[request.id]?.trim() || null,
      });
      setSuccess(data.message || `The request has been ${decision.toLowerCase()}.`);
      setReloadKey((value) => value + 1);
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'The request could not be reviewed.');
    } finally {
      setReviewingId('');
    }
  };

  const pendingCount = requests.filter((request) => request.status === 'PENDING').length;
  const approvedCount = requests.filter((request) => request.status === 'APPROVED').length;
  const pageTitle = canReview ? 'Non Teaching Staff' : 'Request History';
  const pageDescription = canReview
    ? 'Submit leave and permission requests for non-teaching staff, then review their approval status.'
    : 'View leave and permission requests submitted for your account by Front Office.';

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <section className="flex flex-col justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:p-8">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><Calendar className="h-6 w-6" /></span>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{pageTitle}</h1>
            <p className="mt-1 text-sm text-slate-500">{pageDescription}</p>
          </div>
        </div>
        <span className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700">{canReview ? 'Front Office approval' : 'Front Office review'}</span>
      </section>

      {error && <Message type="error" text={error} />}
      {success && <Message type="success" text={success} />}

      {canReview && (
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
          <div className="mb-5">
            <h2 className="text-lg font-bold text-slate-900">Request leave or permission</h2>
            <p className="mt-1 text-sm text-slate-500">Select the staff member and submit their request for Front Office approval. Permission requests can be up to 2 hours.</p>
          </div>
          <form onSubmit={submitRequest} className="grid gap-4 md:grid-cols-2">
            <Field label="Non-teaching staff member">
              <select required value={selectedStaffId} onChange={(event) => setSelectedStaffId(event.target.value)} className={inputClasses} disabled={!staff.length}>
                {staff.length ? staff.map((member) => <option key={member.id} value={member.id}>{member.name} · {member.role.replaceAll('_', ' ')}</option>) : <option value="">No active Back Office or Accountant accounts</option>}
              </select>
            </Field>
            <Field label="Request type">
              <select value={requestType} onChange={(event) => setRequestType(event.target.value)} className={inputClasses}>
                <option value="LEAVE">Leave</option>
                <option value="PERMISSION">Permission (time away)</option>
              </select>
            </Field>
            <Field label={requestType === 'LEAVE' ? 'Start date' : 'Permission date'}>
              <input required type="date" value={form.from_date} onChange={(event) => setForm((current) => ({ ...current, from_date: event.target.value, ...(requestType === 'PERMISSION' ? { to_date: event.target.value } : {}) }))} className={inputClasses} />
            </Field>
            {requestType === 'LEAVE' ? (
              <Field label="End date">
                <input required type="date" min={form.from_date} value={form.to_date} onChange={(event) => setForm((current) => ({ ...current, to_date: event.target.value }))} className={inputClasses} />
              </Field>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <Field label="From"><input required type="time" value={form.from_time} onChange={(event) => setForm((current) => ({ ...current, from_time: event.target.value }))} className={inputClasses} /></Field>
                <Field label="Until"><input required type="time" value={form.to_time} onChange={(event) => setForm((current) => ({ ...current, to_time: event.target.value }))} className={inputClasses} /></Field>
              </div>
            )}
            <Field label="Reason">
              <textarea required minLength={5} maxLength={2000} rows={3} value={form.reason} onChange={(event) => setForm((current) => ({ ...current, reason: event.target.value }))} placeholder="Add a short reason" className={`${inputClasses} resize-y`} />
            </Field>
            <div className="flex items-end">
              <button type="submit" disabled={saving || !staff.length} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-60 md:w-auto">
                <FileText className="h-4 w-4" />{saving ? 'Submitting…' : 'Send for approval'}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{canReview ? 'Staff requests' : 'My requests'}</h2>
            <p className="mt-1 text-sm text-slate-500">{canReview ? 'Approve or decline each pending request.' : 'Your latest leave and permission requests.'}</p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            <CountPill label="Total" count={requests.length} />
            <CountPill label="Pending" count={pendingCount} accent="amber" />
            <CountPill label="Approved" count={approvedCount} accent="emerald" />
          </div>
        </div>
        {loading ? <div role="status" className="py-10 text-center text-sm text-slate-500">Loading requests…</div> : requests.length ? (
          <div className="space-y-4">
            {requests.map((request) => (
              <article key={request.id} className="rounded-2xl border border-slate-200 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold text-slate-900">{request.request_type === 'LEAVE' ? 'Leave request' : 'Permission request'}</h3>
                      {canReview && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">{request.staff_role?.replaceAll('_', ' ')}</span>}
                    </div>
                    <p className="mt-1 text-sm text-slate-500">{canReview ? `${request.staff_name || 'Staff member'} · ${request.staff_email || ''}` : `Submitted ${formatDate(request.created_at)}`}</p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClasses[request.status] || 'bg-slate-100 text-slate-700'}`}>{request.status}</span>
                </div>
                <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-600">
                  <span><strong className="text-slate-800">Date:</strong> {formatDate(request.from_date)}{request.request_type === 'LEAVE' && request.to_date !== request.from_date ? ` – ${formatDate(request.to_date)}` : ''}</span>
                  {request.request_type === 'PERMISSION' && <span><strong className="text-slate-800">Time:</strong> {formatTime(request.from_time)} – {formatTime(request.to_time)}</span>}
                  {request.reviewer_name && <span><strong className="text-slate-800">Reviewed by:</strong> {request.reviewer_name}</span>}
                  {canReview && request.submitted_by_name && <span><strong className="text-slate-800">Entered by:</strong> {request.submitted_by_name}</span>}
                </div>
                <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{request.reason}</p>
                {request.review_note && <p className="mt-3 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600"><strong className="text-slate-800">Front Office note:</strong> {request.review_note}</p>}
                {canReview && request.status === 'PENDING' && (
                  <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
                    <input maxLength={2000} value={reviewNotes[request.id] ?? ''} onChange={(event) => setReviewNotes((current) => ({ ...current, [request.id]: event.target.value }))} placeholder="Optional note for staff member" className={`${inputClasses} sm:flex-1`} aria-label={`Review note for ${request.staff_name || 'staff member'}`} />
                    <div className="flex gap-2">
                      <button type="button" disabled={reviewingId === request.id} onClick={() => reviewRequest(request, 'APPROVED')} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"><CheckCircle2 className="h-4 w-4" />Approve</button>
                      <button type="button" disabled={reviewingId === request.id} onClick={() => reviewRequest(request, 'REJECTED')} className="inline-flex items-center gap-2 rounded-xl border border-rose-200 px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"><X className="h-4 w-4" />Decline</button>
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-slate-200 px-5 py-12 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-500"><Clock className="h-5 w-5" /></span>
            <p className="mt-3 font-semibold text-slate-800">{canReview ? 'No staff requests yet' : 'No requests submitted yet'}</p>
            <p className="mt-1 text-sm text-slate-500">{canReview ? 'Requests you submit will appear here.' : 'Requests entered by Front Office for you will appear here.'}</p>
          </div>
        )}
      </section>
    </div>
  );
}

function Field({ label, children }) {
  return <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600"><span className="mb-2 block">{label}</span>{children}</label>;
}

function CountPill({ label, count, accent = 'slate' }) {
  const colors = { slate: 'bg-slate-100 text-slate-600', amber: 'bg-amber-50 text-amber-700', emerald: 'bg-emerald-50 text-emerald-700' };
  return <span className={`rounded-full px-3 py-1.5 ${colors[accent]}`}>{label}: {count}</span>;
}

function Message({ type, text }) {
  const error = type === 'error';
  return <div role={error ? 'alert' : 'status'} aria-live="polite" className={`rounded-2xl border px-4 py-3 text-sm ${error ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>{text}</div>;
}
