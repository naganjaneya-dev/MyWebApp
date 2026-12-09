import { useEffect, useMemo, useState } from 'react';
import APIClient from '../api/client';
import { Calendar, CheckCircle2, Clock, FileText, Mail, Phone, Plus, Search, Users } from '../components/Icons';

const inputClasses = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10';

const blankForm = {
  student_name: '',
  date_of_birth: '',
  grade_applying_for: '',
  current_school: '',
  guardian_name: '',
  relationship: 'Guardian',
  phone: '',
  email: '',
  discussion_date: '',
  discussion_time: '',
  discussion_notes: '',
};

const statusLabels = {
  NEW: 'New enquiry',
  DISCUSSION: 'Discussion / follow-up',
  ADMISSION_CONFIRMED: 'Admission confirmed',
  NOT_PROCEEDING: 'Not proceeding',
};

const documentChecklist = [
  { title: 'Proof of date of birth', detail: 'Birth certificate or other document accepted by the school', required: true },
  { title: 'Student photographs', detail: 'Recent passport-size photographs', required: true },
  { title: 'Parent or guardian identification and address proof', detail: 'Bring documents for the parent or guardian listed on this enquiry', required: true },
  { title: 'Previous school report card', detail: 'Latest report card or marksheet, if the student has attended another school', required: false },
  { title: 'Transfer Certificate / School Leaving Certificate', detail: 'For students transferring from another school', required: false },
  { title: 'Student Aadhaar, PEN or APAAR details', detail: 'If already issued or requested by the school', required: false },
  { title: 'Caste or category certificate', detail: 'If applicable', required: false },
  { title: 'Medical details and blood group', detail: 'Any relevant medical information or records, if available', required: false },
];

function localDateString() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function formatDate(value) {
  if (!value) return 'Not provided';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

function formatTime(value) {
  if (!value) return '';
  const [hours, minutes] = String(value).slice(0, 5).split(':').map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
}

function errorMessage(error, fallback) {
  const detail = error.response?.data?.detail;
  if (Array.isArray(detail)) return detail.map((entry) => entry.msg).filter(Boolean).join(' ') || fallback;
  return typeof detail === 'string' && detail ? detail : fallback;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function openPrintout(title, enquiry, withChecklist = false) {
  const printWindow = window.open('', '_blank');
  if (!printWindow) return false;

  const details = [
    ['Enquiry reference', enquiry.enquiry_number],
    ['Student name', enquiry.student_name],
    ['Date of birth', formatDate(enquiry.date_of_birth)],
    ['Grade applying for', enquiry.grade_applying_for],
    ['Current school', enquiry.current_school || 'Not provided'],
    ['Parent / guardian', `${enquiry.guardian_name} (${enquiry.relationship})`],
    ['Contact number', enquiry.phone],
    ['Email', enquiry.email || 'Not provided'],
    ['Preferred discussion', [enquiry.discussion_date && formatDate(enquiry.discussion_date), enquiry.discussion_time && formatTime(enquiry.discussion_time)].filter(Boolean).join(' at ') || 'To be arranged'],
  ];
  const detailRows = details.map(([label, value]) => `<div class="detail"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
  const notes = escapeHtml(enquiry.discussion_notes || 'No notes recorded.').replace(/\n/g, '<br>');
  const checklist = withChecklist ? `
    <section class="section">
      <h2>Documents to bring for student registration</h2>
      <p>Please confirm any school-specific requirements with the Front Office. Items marked “If applicable” depend on the student’s circumstances.</p>
      <ul class="checklist">${documentChecklist.map((item) => `<li><span class="box"></span><div><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.detail)}</small></div><em>${item.required ? 'Required' : 'If applicable'}</em></li>`).join('')}</ul>
    </section>` : '';
  const meetingNotes = withChecklist ? '' : '<section class="section"><h2>Principal / Teacher discussion notes</h2><div class="writing-lines"></div><h2>Next steps</h2><div class="writing-lines short"></div></section>';

  printWindow.document.write(`<!doctype html>
    <html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
      <style>
        @page { size: A4; margin: 16mm; }
        * { box-sizing: border-box; }
        body { margin: 0; color: #172033; font: 14px/1.5 Arial, sans-serif; }
        header { border-bottom: 2px solid #4338ca; padding-bottom: 14px; margin-bottom: 22px; }
        .brand { color: #4338ca; font-size: 11px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
        h1 { margin: 6px 0 4px; font-size: 25px; }
        header p, .muted { color: #64748b; margin: 0; }
        .section { margin-top: 22px; }
        h2 { font-size: 15px; margin: 0 0 12px; }
        .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 24px; }
        .detail { border-bottom: 1px solid #e2e8f0; padding: 8px 0; }
        .detail span { display: block; color: #64748b; font-size: 11px; margin-bottom: 3px; }
        .detail strong { font-size: 13px; }
        .notes { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; min-height: 62px; }
        .writing-lines { height: 130px; border-bottom: 1px solid #cbd5e1; background: repeating-linear-gradient(to bottom, transparent 0, transparent 31px, #cbd5e1 32px); }
        .writing-lines.short { height: 70px; }
        .checklist { list-style: none; padding: 0; margin: 0; }
        .checklist li { display: flex; align-items: flex-start; gap: 10px; border-bottom: 1px solid #e2e8f0; padding: 10px 0; }
        .box { width: 15px; height: 15px; border: 1px solid #64748b; flex: 0 0 15px; margin-top: 2px; }
        .checklist li div { flex: 1; }
        .checklist small { display: block; color: #64748b; margin-top: 2px; }
        .checklist em { color: #475569; font-size: 11px; font-style: normal; white-space: nowrap; }
        footer { border-top: 1px solid #e2e8f0; margin-top: 28px; padding-top: 10px; color: #64748b; font-size: 10px; }
      </style>
    </head><body>
      <header><div class="brand">Education Academy · Front Office</div><h1>${escapeHtml(title)}</h1><p>${withChecklist ? 'Admission confirmed · Document checklist for the family' : 'Bring this enquiry sheet to your discussion with the Principal / Teacher.'}</p></header>
      <section class="grid">${detailRows}</section>
      ${withChecklist ? checklist : `<section class="section"><h2>Enquiry notes</h2><div class="notes">${notes}</div></section>${meetingNotes}`}
      <footer>Prepared ${escapeHtml(new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date()))}. Please check with the school office for any additional requirements.</footer>
    </body></html>`);
  printWindow.document.close();
  printWindow.focus();
  window.setTimeout(() => printWindow.print(), 150);
  return true;
}

function StatusBadge({ status }) {
  const tone = status === 'ADMISSION_CONFIRMED'
    ? 'bg-emerald-50 text-emerald-700'
    : status === 'NOT_PROCEEDING'
      ? 'bg-slate-100 text-slate-600'
      : status === 'DISCUSSION'
        ? 'bg-violet-50 text-violet-700'
        : 'bg-amber-50 text-amber-700';
  return <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${tone}`}>{statusLabels[status] || status}</span>;
}

function EnquiryCard({ enquiry, onUpdate, onPrint, onChecklistPrint }) {
  const [status, setStatus] = useState(enquiry.status);
  const [notes, setNotes] = useState(enquiry.discussion_notes || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setStatus(enquiry.status);
    setNotes(enquiry.discussion_notes || '');
  }, [enquiry.status, enquiry.discussion_notes]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await onUpdate(enquiry.id, { status, discussion_notes: notes });
    } catch (saveError) {
      setError(errorMessage(saveError, 'The enquiry could not be updated.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <article className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><Users className="h-5 w-5" /></span>
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-indigo-600">{enquiry.enquiry_number}</p>
            <h3 className="mt-1 text-lg font-bold text-slate-900">{enquiry.student_name}</h3>
            <p className="mt-1 text-sm text-slate-500">Applying for {enquiry.grade_applying_for}{enquiry.current_school ? ` · Currently at ${enquiry.current_school}` : ''}</p>
          </div>
        </div>
        <StatusBadge status={enquiry.status} />
      </div>

      <div className="mt-5 grid gap-3 rounded-2xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
        <p className="text-slate-600"><strong className="text-slate-800">Parent / guardian:</strong> {enquiry.guardian_name} ({enquiry.relationship})</p>
        <p className="inline-flex items-center gap-2 text-slate-600"><Phone className="h-4 w-4 text-slate-400" />{enquiry.phone}</p>
        {enquiry.email && <p className="inline-flex min-w-0 items-center gap-2 break-all text-slate-600"><Mail className="h-4 w-4 shrink-0 text-slate-400" />{enquiry.email}</p>}
        {enquiry.date_of_birth && <p className="text-slate-600"><strong className="text-slate-800">Date of birth:</strong> {formatDate(enquiry.date_of_birth)}</p>}
        {enquiry.discussion_date && <p className="inline-flex items-center gap-2 text-slate-600"><Calendar className="h-4 w-4 text-slate-400" />Discussion: {formatDate(enquiry.discussion_date)}{enquiry.discussion_time ? ` at ${formatTime(enquiry.discussion_time)}` : ''}</p>}
        <p className="text-xs text-slate-400 sm:col-span-2">Recorded {formatDate(enquiry.created_at?.slice(0, 10))}</p>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <label className="block text-xs font-semibold text-slate-700">Enquiry status
          <select value={status} onChange={(event) => setStatus(event.target.value)} className={`${inputClasses} mt-1.5`}>
            {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="block text-xs font-semibold text-slate-700">Discussion notes
          <textarea maxLength={3000} rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} className={`${inputClasses} mt-1.5 resize-y`} placeholder="Questions, guidance, and agreed next steps" />
        </label>
      </div>

      {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => onPrint(enquiry)} className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-white px-4 py-2.5 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-50"><FileText className="h-4 w-4" />Print enquiry handout</button>
        <button type="button" onClick={save} disabled={saving || (status === enquiry.status && notes === (enquiry.discussion_notes || ''))} className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">{saving ? 'Saving…' : 'Save updates'}</button>
      </div>

      {enquiry.status === 'ADMISSION_CONFIRMED' && (
        <section className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="inline-flex items-center gap-2 text-sm font-bold text-emerald-800"><CheckCircle2 className="h-4 w-4" />Admission confirmed — share this document checklist</p>
              <p className="mt-1 text-xs leading-5 text-emerald-800/80">Give this list to {enquiry.guardian_name} before completing the student registration. Items marked “If applicable” depend on the student’s circumstances.</p>
            </div>
            <button type="button" onClick={() => onChecklistPrint(enquiry)} className="shrink-0 rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100">Print document checklist</button>
          </div>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {documentChecklist.map((item) => <li key={item.title} className="flex items-start gap-2 rounded-xl bg-white/70 px-3 py-2.5 text-xs text-slate-700"><span className="mt-0.5 text-emerald-700">□</span><span className="min-w-0 flex-1"><strong>{item.title}</strong><span className="mt-0.5 block text-slate-500">{item.detail}</span></span><span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${item.required ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{item.required ? 'Required' : 'If applicable'}</span></li>)}
          </ul>
        </section>
      )}
    </article>
  );
}

export default function NewAdmission() {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(blankForm);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [formOpen, setFormOpen] = useState(true);

  const loadEnquiries = async () => {
    setLoading(true);
    try {
      const { data } = await APIClient.get('/admission-enquiries');
      setItems(data.items ?? []);
      setError('');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Admission enquiries could not be loaded.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadEnquiries(); }, []);

  const updateForm = (field, value) => setForm((current) => ({ ...current, [field]: value }));

  const addEnquiry = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    const payload = {
      ...form,
      date_of_birth: form.date_of_birth || null,
      current_school: form.current_school.trim() || null,
      email: form.email.trim() || null,
      discussion_date: form.discussion_date || null,
      discussion_time: form.discussion_time || null,
    };
    try {
      const { data } = await APIClient.post('/admission-enquiries', payload);
      setItems((current) => [data, ...current]);
      setForm(blankForm);
      setFormOpen(false);
      setNotice(`Enquiry ${data.enquiry_number} saved. Print the handout for the Principal / Teacher discussion.`);
    } catch (requestError) {
      setError(errorMessage(requestError, 'The admission enquiry could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  const updateEnquiry = async (id, payload) => {
    const { data } = await APIClient.patch(`/admission-enquiries/${id}`, payload);
    setItems((current) => current.map((item) => item.id === id ? data : item));
    if (payload.status === 'ADMISSION_CONFIRMED' && items.find((item) => item.id === id)?.status !== 'ADMISSION_CONFIRMED') {
      setNotice(`Admission confirmed for ${data.student_name}. Share the required document checklist with ${data.guardian_name}.`);
    }
  };

  const counts = useMemo(() => ({
    total: items.length,
    waiting: items.filter((item) => ['NEW', 'DISCUSSION'].includes(item.status)).length,
    confirmed: items.filter((item) => item.status === 'ADMISSION_CONFIRMED').length,
  }), [items]);

  const filteredItems = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return items.filter((item) => {
      const matchesStatus = statusFilter === 'ALL' || item.status === statusFilter;
      const matchesQuery = !normalizedQuery || [item.enquiry_number, item.student_name, item.guardian_name, item.grade_applying_for, item.phone, item.email]
        .some((value) => String(value ?? '').toLowerCase().includes(normalizedQuery));
      return matchesStatus && matchesQuery;
    });
  }, [items, query, statusFilter]);

  const printEnquiry = (enquiry) => {
    if (!openPrintout('New Admission Enquiry', enquiry)) setError('Your browser blocked the print window. Allow pop-ups for this site and try again.');
  };

  const printChecklist = (enquiry) => {
    if (!openPrintout('Admission Document Checklist', enquiry, true)) setError('Your browser blocked the print window. Allow pop-ups for this site and try again.');
  };

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-5 rounded-3xl border border-indigo-100 bg-gradient-to-r from-white via-indigo-50 to-teal-50 p-6 shadow-sm sm:flex-row sm:items-center sm:p-8">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-700"><Users className="h-3.5 w-3.5" />Front Office</span>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">New Admission</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Record family enquiries, prepare a handout for discussion with the Principal or Teacher, and share the registration document list after confirmation.</p>
        </div>
        <button type="button" onClick={() => setFormOpen((open) => !open)} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-indigo-700"><Plus className="h-4 w-4" />New enquiry</button>
      </section>

      {notice && <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
      {error && <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

      <section aria-label="Admission enquiry summary" className="grid gap-4 sm:grid-cols-3">
        {[
          { label: 'Total enquiries', value: counts.total, icon: Users, tone: 'bg-indigo-50 text-indigo-600' },
          { label: 'Need discussion / follow-up', value: counts.waiting, icon: Clock, tone: 'bg-amber-50 text-amber-600' },
          { label: 'Admission confirmed', value: counts.confirmed, icon: CheckCircle2, tone: 'bg-emerald-50 text-emerald-600' },
        ].map(({ label, value, icon: Icon, tone }) => <article key={label} className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><span className={`flex h-11 w-11 items-center justify-center rounded-xl ${tone}`}><Icon className="h-5 w-5" /></span><div><p className="text-sm text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold text-slate-900">{value}</p></div></article>)}
      </section>

      {formOpen && (
        <section className="rounded-3xl border border-indigo-100 bg-white p-5 shadow-sm sm:p-7">
          <div className="mb-5">
            <h2 className="text-lg font-bold text-slate-900">Record an admission enquiry</h2>
            <p className="mt-1 text-sm text-slate-500">Capture the details needed to arrange a discussion. This does not create a student record.</p>
          </div>
          <form onSubmit={addEnquiry} className="space-y-5">
            <div>
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-indigo-700">Student enquiry</h3>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <label className="block text-xs font-semibold text-slate-700">Student name *
                  <input required minLength={2} maxLength={200} value={form.student_name} onChange={(event) => updateForm('student_name', event.target.value)} className={`${inputClasses} mt-1.5`} placeholder="Student’s full name" />
                </label>
                <label className="block text-xs font-semibold text-slate-700">Grade applying for *
                  <input required maxLength={100} value={form.grade_applying_for} onChange={(event) => updateForm('grade_applying_for', event.target.value)} className={`${inputClasses} mt-1.5`} placeholder="e.g. Grade 4" />
                </label>
                <label className="block text-xs font-semibold text-slate-700">Date of birth
                  <input type="date" max={localDateString()} value={form.date_of_birth} onChange={(event) => updateForm('date_of_birth', event.target.value)} className={`${inputClasses} mt-1.5`} />
                </label>
                <label className="block text-xs font-semibold text-slate-700 sm:col-span-2 lg:col-span-1">Current / previous school
                  <input maxLength={200} value={form.current_school} onChange={(event) => updateForm('current_school', event.target.value)} className={`${inputClasses} mt-1.5`} placeholder="Optional" />
                </label>
              </div>
            </div>

            <div>
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-indigo-700">Parent or guardian contact</h3>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block text-xs font-semibold text-slate-700">Parent / guardian name *
                  <input required minLength={2} maxLength={200} value={form.guardian_name} onChange={(event) => updateForm('guardian_name', event.target.value)} className={`${inputClasses} mt-1.5`} placeholder="Contact person’s name" />
                </label>
                <label className="block text-xs font-semibold text-slate-700">Relationship
                  <select value={form.relationship} onChange={(event) => updateForm('relationship', event.target.value)} className={`${inputClasses} mt-1.5`}><option>Guardian</option><option>Father</option><option>Mother</option><option>Other</option></select>
                </label>
                <label className="block text-xs font-semibold text-slate-700">Mobile number *
                  <input required type="tel" inputMode="tel" minLength={10} maxLength={16} pattern="[+0-9 ]{10,16}" value={form.phone} onChange={(event) => updateForm('phone', event.target.value)} className={`${inputClasses} mt-1.5`} placeholder="10 digit number" />
                </label>
                <label className="block text-xs font-semibold text-slate-700">Email
                  <input type="email" maxLength={320} value={form.email} onChange={(event) => updateForm('email', event.target.value)} className={`${inputClasses} mt-1.5`} placeholder="Optional" />
                </label>
              </div>
            </div>

            <div>
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-indigo-700">Discussion arrangement</h3>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <label className="block text-xs font-semibold text-slate-700">Preferred discussion date
                  <input type="date" value={form.discussion_date} onChange={(event) => updateForm('discussion_date', event.target.value)} className={`${inputClasses} mt-1.5`} />
                </label>
                <label className="block text-xs font-semibold text-slate-700">Preferred discussion time
                  <input type="time" value={form.discussion_time} onChange={(event) => updateForm('discussion_time', event.target.value)} className={`${inputClasses} mt-1.5`} />
                </label>
                <label className="block text-xs font-semibold text-slate-700 sm:col-span-2 lg:col-span-1">Questions / topics for discussion
                  <textarea maxLength={3000} rows={2} value={form.discussion_notes} onChange={(event) => updateForm('discussion_notes', event.target.value)} className={`${inputClasses} mt-1.5 resize-y`} placeholder="Any questions the family wants to discuss" />
                </label>
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => { setForm(blankForm); setError(''); }} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50">Clear form</button>
              <button type="submit" disabled={saving} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60">{saving ? 'Saving enquiry…' : 'Save enquiry'}</button>
            </div>
          </form>
        </section>
      )}

      <section className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Admission enquiries</h2>
            <p className="mt-1 text-sm text-slate-500">Print a discussion handout, record follow-up notes, and confirm admissions here.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-[minmax(220px,1fr)_190px]">
            <label className="relative block"><span className="sr-only">Search enquiries</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search student, guardian, phone" className={`${inputClasses} pl-10`} /></label>
            <select aria-label="Filter by enquiry status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className={inputClasses}><option value="ALL">All statuses</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          </div>
        </div>
        {loading ? <div role="status" className="rounded-2xl border border-slate-200 bg-white px-5 py-12 text-center text-sm text-slate-500">Loading admission enquiries…</div>
          : filteredItems.length ? <div className="space-y-4">{filteredItems.map((enquiry) => <EnquiryCard key={enquiry.id} enquiry={enquiry} onUpdate={updateEnquiry} onPrint={printEnquiry} onChecklistPrint={printChecklist} />)}</div>
            : <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-12 text-center"><p className="font-semibold text-slate-700">{items.length ? 'No matching enquiries' : 'No admission enquiries yet'}</p><p className="mt-1 text-sm text-slate-500">{items.length ? 'Try another search or status filter.' : 'Use the form above to record the first family enquiry.'}</p></div>}
      </section>
    </div>
  );
}
