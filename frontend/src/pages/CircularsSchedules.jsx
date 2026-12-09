import { useEffect, useState } from 'react';
import APIClient from '../api/client';
import { Calendar, CheckCircle2, Clock, FileText, MapPin, Users } from '../components/Icons';
import CircularsMonthCalendar from '../components/CircularsMonthCalendar';
import { isAdministratorRole, isFrontOfficeRole, normalizeRole } from '../utils/roles';
import { ANNOUNCEMENT_CATEGORIES } from '../data/announcements';

const inputClasses = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10';
const emptyForm = {
  entry_type: 'CIRCULAR',
  title: '',
  content: '',
  audience: 'PARENTS',
  category: 'Events',
  event_date: '',
  end_date: '',
  event_time: '',
  end_time: '',
  location: '',
};

function formatDate(value) {
  if (!value) return '';
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

function formatTime(value) {
  if (!value) return '';
  const [hours, minutes] = value.split(':').map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
}

function audienceLabel(value) {
  return {
    ALL: 'All',
    PARENTS: 'Parents',
    TEACHERS: 'Teachers',
    BOTH: 'Parents & teachers',
    PRINCIPAL: 'Principal',
    BACK_OFFICE: 'Back Office',
    CORRESPONDENT: 'Correspondent',
  }[value] ?? value;
}

function statusStyle(value) {
  if (value === 'PUBLISHED') return 'bg-emerald-50 text-emerald-700';
  if (value === 'REJECTED') return 'bg-rose-50 text-rose-700';
  return 'bg-amber-50 text-amber-700';
}

function requestErrorMessage(error, fallback) {
  const detail = error.response?.data?.detail;
  if (Array.isArray(detail)) return detail.map((entry) => entry.msg).filter(Boolean).join(' ') || fallback;
  return typeof detail === 'string' && detail ? detail : fallback;
}

function EntryCard({ item, isFrontOffice, onReview, actingId, actionNote, onNoteChange }) {
  const isSchedule = item.entry_type === 'SCHEDULE';
  const isPending = item.status === 'PENDING';
  const Icon = isSchedule ? Calendar : FileText;

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${isSchedule ? 'bg-violet-50 text-violet-600' : 'bg-indigo-50 text-indigo-600'}`}>
            <Icon className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h3 className="break-words text-base font-bold text-slate-900">{item.title}</h3>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
              <span className="rounded-full bg-slate-100 px-2.5 py-1">{isSchedule ? 'Schedule' : 'Circular'}</span>
              {item.category && <span className="rounded-full bg-violet-50 px-2.5 py-1 text-violet-700">{item.category}</span>}
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-indigo-700"><Users className="h-3.5 w-3.5" />{audienceLabel(item.audience)}</span>
              {item.status && <span className={`rounded-full px-2.5 py-1 ${statusStyle(item.status)}`}>{item.status.toLowerCase()}</span>}
            </div>
          </div>
        </div>
        {item.event_date && <span className="shrink-0 text-xs font-semibold text-slate-500">{formatDate(item.event_date)}{item.end_date && item.end_date !== item.event_date ? ` – ${formatDate(item.end_date)}` : ''}</span>}
      </div>

      <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">{item.content}</p>

      {isSchedule && (item.event_time || item.end_time || item.location) && (
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t border-slate-100 pt-4 text-sm text-slate-600">
          {(item.event_time || item.end_time) && <span className="inline-flex items-center gap-2"><Clock className="h-4 w-4 text-slate-400" />{formatTime(item.event_time)}{item.end_time ? ` – ${formatTime(item.end_time)}` : ''}</span>}
          {item.location && <span className="inline-flex items-center gap-2"><MapPin className="h-4 w-4 text-slate-400" />{item.location}</span>}
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
        {item.requested_by_name && <span>Requested by {item.requested_by_name}{item.requested_by_role ? ` · ${item.requested_by_role.replaceAll('_', ' ')}` : ''}</span>}
        {item.published_by_name && <span>Published by {item.published_by_name}</span>}
        {item.review_note && <span className="text-slate-500">Front Office note: {item.review_note}</span>}
      </div>

      {isFrontOffice && isPending && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <label className="mb-2 block text-xs font-semibold text-slate-600" htmlFor={`review-note-${item.id}`}>Optional review note</label>
          <textarea
            id={`review-note-${item.id}`}
            value={actionNote}
            onChange={(event) => onNoteChange(item.id, event.target.value)}
            rows={2}
            maxLength={3000}
            placeholder="Add a note for the requester"
            className={inputClasses}
          />
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <button type="button" disabled={actingId === item.id} onClick={() => onReview(item, 'REJECT')} className="rounded-xl border border-rose-200 px-4 py-2.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60">Reject</button>
            <button type="button" disabled={actingId === item.id} onClick={() => onReview(item, 'PUBLISH')} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60">
              <CheckCircle2 className="h-4 w-4" />{actingId === item.id ? 'Saving…' : 'Publish'}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

function FormMessage({ type, children }) {
  return <div role={type === 'error' ? 'alert' : 'status'} className={`rounded-xl border px-4 py-3 text-sm ${type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{children}</div>;
}

export default function CircularsSchedules() {
  const role = normalizeRole(localStorage.getItem('role'));
  const isFrontOffice = isFrontOfficeRole(role);
  const isManagement = isAdministratorRole(role) || role === 'super_admin';
  const canCreate = isFrontOffice || isManagement;
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [actionNotes, setActionNotes] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actingId, setActingId] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    APIClient.get('/circulars-schedules')
      .then(({ data }) => { if (active) setItems(data.items ?? []); })
      .catch((requestError) => { if (active) setError(requestErrorMessage(requestError, 'Circulars and schedules could not be loaded. Please try again.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reloadKey]);

  const updateForm = (field, value) => setForm((current) => ({ ...current, [field]: value }));

  const submitEntry = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    const payload = {
      entry_type: form.entry_type,
      title: form.title.trim(),
      content: form.content.trim(),
      audience: form.audience,
      category: form.category,
      event_date: form.entry_type === 'SCHEDULE' ? form.event_date : null,
      event_time: form.entry_type === 'SCHEDULE' ? form.event_time || null : null,
      end_time: form.entry_type === 'SCHEDULE' ? form.end_time || null : null,
      location: form.entry_type === 'SCHEDULE' ? form.location.trim() || null : null,
    };
    try {
      const { data } = await APIClient.post('/circulars-schedules/requests', payload);
      setSuccess(data.message || 'Desk request sent to Front Office.');
      setForm(emptyForm);
      setReloadKey((value) => value + 1);
    } catch (requestError) {
      setError(requestErrorMessage(requestError, 'Your circular or schedule could not be saved. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  const reviewRequest = async (item, action) => {
    setError('');
    setSuccess('');
    setActingId(item.id);
    try {
      const { data } = await APIClient.post(`/circulars-schedules/${item.id}/review`, {
        action,
        note: actionNotes[item.id]?.trim() || null,
      });
      setSuccess(data.message || 'Desk request updated.');
      setReloadKey((value) => value + 1);
    } catch (requestError) {
      setError(requestErrorMessage(requestError, 'The desk request could not be updated. Please try again.'));
    } finally {
      setActingId('');
    }
  };

  const pendingItems = items.filter((item) => item.status === 'PENDING');
  const managementRequests = items.filter((item) => item.is_own_request);
  const publishedItems = items.filter((item) => item.status === 'PUBLISHED' && !(isManagement && item.is_own_request));
  const historyItems = items.filter((item) => item.status === 'REJECTED');
  const pageDescription = isFrontOffice
    ? 'Create and publish notices for the selected audience, and process requests from the Correspondent and Principal.'
    : 'Send a circular or schedule request to Front Office for review and publication.';

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <section className="flex flex-col justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:p-8">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><Calendar className="h-6 w-6" /></span>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Circulars &amp; Schedules</h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-500">{pageDescription}</p>
          </div>
        </div>
        <span className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700">{isFrontOffice ? 'Front Office desk' : 'Management requests'}</span>
      </section>

      {error && <FormMessage type="error">{error}</FormMessage>}
      {success && <FormMessage type="success">{success}</FormMessage>}

      {isFrontOffice && (
        <CircularsMonthCalendar
          items={items}
          loading={loading}
          title="Monthly calendar"
          description="Select a day to view its entries or add a circular or schedule."
          showStatus
          emptyText="No circulars or schedules are listed for this day. Add one below."
          renderSelectedDate={(dateKey, closeDialog) => (
            <DirectEntryForm
              key={dateKey}
              initialDate={dateKey}
              onPublished={(message) => {
                setSuccess(message);
                setReloadKey((value) => value + 1);
                closeDialog();
              }}
            />
          )}
        />
      )}

      {canCreate && !isFrontOffice && (
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="mb-5">
            <h2 className="text-lg font-bold text-slate-900">Submit a desk request</h2>
            <p className="mt-1 text-sm text-slate-500">Front Office will review your request before it is published.</p>
          </div>
          <form onSubmit={submitEntry} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-semibold text-slate-700">Category
                <select value={form.category} onChange={(event) => updateForm('category', event.target.value)} className={`${inputClasses} mt-2`}>
                  {ANNOUNCEMENT_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
                </select>
              </label>
              <label className="block text-sm font-semibold text-slate-700">Audience
                <select value={form.audience} onChange={(event) => updateForm('audience', event.target.value)} className={`${inputClasses} mt-2`}>
                  <option value="PARENTS">Parents</option>
                  <option value="TEACHERS">Teachers</option>
                  <option value="BOTH">Parents &amp; teachers</option>
                  <option value="BACK_OFFICE">Back Office</option>
                  <option value="CORRESPONDENT">Correspondent</option>
                </select>
              </label>
            </div>

            <label className="block text-sm font-semibold text-slate-700">Title
              <input required minLength={3} maxLength={200} value={form.title} onChange={(event) => updateForm('title', event.target.value)} placeholder="For example, Annual Day information" className={`${inputClasses} mt-2`} />
            </label>

            <label className="block text-sm font-semibold text-slate-700">Details
              <textarea required minLength={5} maxLength={10000} rows={4} value={form.content} onChange={(event) => updateForm('content', event.target.value)} placeholder="Write the information recipients need to know" className={`${inputClasses} mt-2 resize-y`} />
            </label>

            <div className="flex justify-end">
              <button type="submit" disabled={saving} className="rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60">
                {saving ? 'Saving…' : 'Send to Front Office'}
              </button>
            </div>
          </form>
        </section>
      )}

      {loading && !isFrontOffice ? (
        <div role="status" className="rounded-2xl border border-slate-200 bg-white px-5 py-12 text-center text-sm text-slate-500">Loading circulars and schedules…</div>
      ) : (
        <div className="space-y-7">
          {isFrontOffice && <EntrySection title="Desk requests awaiting review" description="Requests submitted by the Correspondent or Principal." items={pendingItems} emptyText="No requests are waiting for review." isFrontOffice onReview={reviewRequest} actingId={actingId} actionNotes={actionNotes} setActionNotes={setActionNotes} />}
          {canCreate && isManagement && <EntrySection title="Your requests" description="Track the status of requests you sent to Front Office." items={managementRequests} emptyText="You have no desk requests." />}
          {!isFrontOffice && <EntrySection title="Published circulars & schedules" description="Items visible to their selected audiences." items={publishedItems} emptyText="No published circulars or schedules yet." />}
          {isFrontOffice && <EntrySection title="Rejected requests" description="Requests returned to the requester with a note, if provided." items={historyItems} emptyText="No rejected requests." />}
        </div>
      )}
    </div>
  );
}

function DirectEntryForm({ initialDate, onPublished }) {
  const [form, setForm] = useState({ ...emptyForm, event_date: initialDate, end_date: initialDate });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const updateForm = (field, value) => setForm((current) => {
    const next = { ...current, [field]: value };
    if (field === 'event_date' && next.end_date && next.end_date < value) next.end_date = value;
    if (field === 'event_time' && next.end_time && next.end_time <= value) next.end_time = '';
    return next;
  });

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    const hasScheduleDetails = ['Academics', 'Meeting'].includes(form.category);
    const payload = {
      entry_type: hasScheduleDetails ? 'SCHEDULE' : 'CIRCULAR',
      title: form.title.trim(),
      content: form.content.trim(),
      audience: form.audience,
      category: form.category,
      event_date: form.event_date,
      end_date: form.category === 'Academics' ? form.end_date || null : null,
      event_time: hasScheduleDetails ? form.event_time || null : null,
      end_time: hasScheduleDetails ? form.end_time || null : null,
      location: form.category === 'Meeting' ? form.location.trim() || null : null,
    };
    try {
      const { data } = await APIClient.post('/circulars-schedules', payload);
      onPublished(data.message || 'Circular or schedule published.');
    } catch (requestError) {
      setError(requestErrorMessage(requestError, 'The circular or schedule could not be published. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4 sm:p-5">
      <div className="mb-4">
        <h3 className="text-sm font-bold text-slate-900">Add an entry for this day</h3>
        <p className="mt-1 text-xs text-slate-500">It will appear in Announcements for the selected audience once published.</p>
      </div>
      {error && <div className="mb-4"><FormMessage type="error">{error}</FormMessage></div>}
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-slate-700">Category
            <select value={form.category} onChange={(event) => updateForm('category', event.target.value)} className={`${inputClasses} mt-1.5`}>
              {ANNOUNCEMENT_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
          </label>
          <label className="block text-xs font-semibold text-slate-700">Audience
            <select value={form.audience} onChange={(event) => updateForm('audience', event.target.value)} className={`${inputClasses} mt-1.5`}>
              <option value="ALL">All</option>
              <option value="PARENTS">Parents</option>
              <option value="TEACHERS">Teachers</option>
              <option value="BOTH">Parents &amp; teachers</option>
              <option value="PRINCIPAL">Principal</option>
              <option value="BACK_OFFICE">Back Office</option>
              <option value="CORRESPONDENT">Correspondent</option>
            </select>
          </label>
        </div>
        <label className="block text-xs font-semibold text-slate-700">Title
          <input required minLength={3} maxLength={200} value={form.title} onChange={(event) => updateForm('title', event.target.value)} placeholder="For example, Annual Day information" className={`${inputClasses} mt-1.5`} />
        </label>
        <label className="block text-xs font-semibold text-slate-700">Details
          <textarea required minLength={5} maxLength={10000} rows={3} value={form.content} onChange={(event) => updateForm('content', event.target.value)} placeholder="Write the information recipients need to know" className={`${inputClasses} mt-1.5 resize-y`} />
        </label>
        {form.category === 'Academics' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-700">Start date
              <input required type="date" value={form.event_date} max={form.end_date || undefined} onChange={(event) => updateForm('event_date', event.target.value)} className={`${inputClasses} mt-1.5`} />
            </label>
            <label className="block text-xs font-semibold text-slate-700">End date
              <input required type="date" min={form.event_date || undefined} value={form.end_date} onChange={(event) => updateForm('end_date', event.target.value)} className={`${inputClasses} mt-1.5`} />
            </label>
            <label className="block text-xs font-semibold text-slate-700">Start time
              <input required type="time" value={form.event_time} onChange={(event) => updateForm('event_time', event.target.value)} className={`${inputClasses} mt-1.5`} />
            </label>
            <label className="block text-xs font-semibold text-slate-700">End time
              <input required type="time" min={form.event_time || undefined} value={form.end_time} onChange={(event) => updateForm('end_time', event.target.value)} className={`${inputClasses} mt-1.5`} />
            </label>
          </div>
        )}
        {form.category === 'Meeting' && (
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs font-semibold text-slate-700">Start time
              <input required type="time" value={form.event_time} onChange={(event) => updateForm('event_time', event.target.value)} className={`${inputClasses} mt-1.5`} />
            </label>
            <label className="block text-xs font-semibold text-slate-700">End time
              <input required type="time" min={form.event_time || undefined} value={form.end_time} onChange={(event) => updateForm('end_time', event.target.value)} className={`${inputClasses} mt-1.5`} />
            </label>
            <label className="block text-xs font-semibold text-slate-700">Location
              <input maxLength={200} value={form.location} onChange={(event) => updateForm('location', event.target.value)} placeholder="Optional" className={`${inputClasses} mt-1.5`} />
            </label>
          </div>
        )}
        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60">{saving ? 'Publishing…' : 'Publish'}</button>
        </div>
      </form>
    </section>
  );
}

function EntrySection({ title, description, items, emptyText, isFrontOffice = false, onReview, actingId = '', actionNotes = {}, setActionNotes = () => {} }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-bold text-slate-900">{title}</h2>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {items.length ? <div className="grid gap-4">{items.map((item) => <EntryCard key={item.id} item={item} isFrontOffice={isFrontOffice} onReview={onReview} actingId={actingId} actionNote={actionNotes[item.id] || ''} onNoteChange={(id, value) => setActionNotes((current) => ({ ...current, [id]: value }))} />)}</div> : <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-8 text-center text-sm text-slate-500">{emptyText}</div>}
    </section>
  );
}
