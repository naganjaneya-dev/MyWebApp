import { useEffect, useMemo, useState } from 'react';
import APIClient from '../api/client';
import { Calendar, CheckCircle2, FileText, Mail, Phone, Plus, Search, Users } from '../components/Icons';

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
  NEW: 'Enquiry',
  DISCUSSION: 'Campus visit',
  APPLICATION: 'Application',
  ADMISSION_CONFIRMED: 'Admitted',
  NOT_PROCEEDING: 'Not proceeding',
};
const statusTones = {
  NEW: 'bg-amber-50 text-amber-700',
  DISCUSSION: 'bg-blue-50 text-blue-700',
  APPLICATION: 'bg-violet-50 text-violet-700',
  ADMISSION_CONFIRMED: 'bg-emerald-50 text-emerald-700',
  NOT_PROCEEDING: 'bg-slate-100 text-slate-600',
};

const pipelineStages = [
  { status: 'NEW', label: 'Enquiry', dot: 'bg-cyan-400', pale: 'bg-cyan-50 text-cyan-800' },
  { status: 'DISCUSSION', label: 'Campus visit', dot: 'bg-blue-700', pale: 'bg-blue-50 text-blue-800' },
  { status: 'APPLICATION', label: 'Application', dot: 'bg-violet-500', pale: 'bg-violet-50 text-violet-800' },
  { status: 'ADMISSION_CONFIRMED', label: 'Admitted', dot: 'bg-teal-500', pale: 'bg-teal-50 text-teal-800' },
];
const closedStage = { status: 'NOT_PROCEEDING', label: 'Not proceeding', dot: 'bg-slate-400', pale: 'bg-slate-100 text-slate-700' };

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
  return <span className={'rounded-full px-3 py-1.5 text-xs font-semibold ' + (statusTones[status] || 'bg-slate-100 text-slate-600')}>{statusLabels[status] || status}</span>;
}

function EnquiryCard({ enquiry, onUpdate, onPrint, onChecklistPrint, onStudentDetails }) {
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
            <button type="button" onClick={() => onStudentDetails(enquiry)} className="mt-1 text-left text-lg font-bold text-indigo-700 underline decoration-indigo-200 underline-offset-4 hover:text-indigo-900">{enquiry.student_name}</button>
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

function StudentDetailsLightbox({ enquiry, onClose }) {
  if (!enquiry) return null;
  const fields = [
    ['Student name', enquiry.student_name],
    ['Date of birth', formatDate(enquiry.date_of_birth)],
    ['Grade applying for', enquiry.grade_applying_for],
    ['Current / previous school', enquiry.current_school || 'Not provided'],
    ['Parent / guardian', enquiry.guardian_name],
    ['Relationship', enquiry.relationship],
    ['Mobile number', enquiry.phone],
    ['Email', enquiry.email || 'Not provided'],
    ['Preferred discussion date', enquiry.discussion_date ? formatDate(enquiry.discussion_date) : 'Not arranged'],
    ['Preferred discussion time', enquiry.discussion_time ? formatTime(enquiry.discussion_time) : 'Not arranged'],
    ['Enquiry reference', enquiry.enquiry_number],
    ['Current stage', statusLabels[enquiry.status] || enquiry.status],
    ['Recorded', formatDate(enquiry.created_at?.slice(0, 10))],
  ];

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="admission-student-details-title" className="my-auto max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-slate-200 bg-white shadow-2xl">
        <header className="sticky top-0 flex items-start justify-between gap-4 border-b border-slate-100 bg-white/95 px-6 py-5 backdrop-blur sm:px-8">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">Student enquiry profile</p>
            <h2 id="admission-student-details-title" className="mt-1 text-2xl font-extrabold text-slate-900">{enquiry.student_name}</h2>
            <p className="mt-1 text-sm text-slate-500">Full details recorded for {enquiry.enquiry_number}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close student details" className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">Close</button>
        </header>
        <div className="space-y-5 p-6 sm:p-8">
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map(([label, value]) => <div key={label} className="rounded-2xl bg-slate-50 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
              <p className="mt-1 break-words text-sm font-semibold text-slate-800">{value}</p>
            </div>)}
          </div>
          <section className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-4">
            <h3 className="text-sm font-bold text-slate-800">Discussion notes</h3>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">{enquiry.discussion_notes || 'No discussion notes recorded.'}</p>
          </section>
          {enquiry.confirmed_at && <p className="text-xs text-slate-500">Admission confirmed on {formatDate(enquiry.confirmed_at.slice(0, 10))}{enquiry.confirmed_by_name ? ` by ${enquiry.confirmed_by_name}` : ''}.</p>}
        </div>
      </section>
    </div>
  );
}

export default function NewAdmission() {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(blankForm);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [selectedStage, setSelectedStage] = useState('');
  const [selectedStudent, setSelectedStudent] = useState(null);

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

  useEffect(() => {
    if (!selectedStage && !selectedStudent && !formOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      if (selectedStudent) setSelectedStudent(null);
      else if (selectedStage) setSelectedStage('');
      else setFormOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedStage, selectedStudent, formOpen]);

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
      setQuery('');
      setForm(blankForm);
      setFormOpen(false);
      setNotice('Enquiry ' + data.enquiry_number + ' saved and added to the Enquiry tab. Print the handout for the Principal / Teacher discussion.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'The admission enquiry could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  const updateEnquiry = async (id, payload) => {
    const previous = items.find((item) => item.id === id);
    const { data } = await APIClient.patch('/admission-enquiries/' + id, payload);
    setItems((current) => current.map((item) => item.id === id ? data : item));
    if (data.status === 'ADMISSION_CONFIRMED' && previous?.status !== 'ADMISSION_CONFIRMED') {
      setNotice('Admission confirmed for ' + data.student_name + '. Share the required document checklist with ' + data.guardian_name + '.');
    }
  };

  const filteredItems = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return items;
    return items.filter((item) => [
      item.enquiry_number, item.student_name, item.guardian_name, item.grade_applying_for,
      item.phone, item.email, item.current_school,
    ].some((value) => String(value ?? '').toLowerCase().includes(normalizedQuery)));
  }, [items, query]);

  const counts = useMemo(() => {
    return {
      total: items.length,
      campusVisits: items.filter((item) => ['DISCUSSION', 'APPLICATION', 'ADMISSION_CONFIRMED'].includes(item.status)).length,
      applications: items.filter((item) => ['APPLICATION', 'ADMISSION_CONFIRMED'].includes(item.status)).length,
      admitted: items.filter((item) => item.status === 'ADMISSION_CONFIRMED').length,
      closed: items.filter((item) => item.status === 'NOT_PROCEEDING').length,
    };
  }, [items]);

  const funnelRows = [
    { label: 'Enquiries', value: counts.total, color: 'bg-cyan-400' },
    { label: 'Campus visits', value: counts.campusVisits, color: 'bg-blue-700' },
    { label: 'Applications', value: counts.applications, color: 'bg-violet-500' },
    { label: 'Admitted', value: counts.admitted, color: 'bg-teal-500' },
  ];

  const selectedStageConfig = selectedStage === 'NOT_PROCEEDING'
    ? closedStage
    : pipelineStages.find((stage) => stage.status === selectedStage);
  const selectedStageItems = selectedStage
    ? filteredItems.filter((item) => item.status === selectedStage)
    : [];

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
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Track each family from enquiry through campus visit, application, and admission.</p>
        </div>
        <button type="button" onClick={() => { setError(''); setFormOpen(true); }} aria-haspopup="dialog" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-indigo-700"><Plus className="h-4 w-4" />New enquiry</button>
      </section>

      {notice && <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
      {error && <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7" aria-label="Admissions pipeline">
        <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900">Admissions pipeline</h2>
            <p className="mt-1 text-sm text-slate-500">Choose a stage to review its admission enquiries.</p>
          </div>
          <label className="relative block sm:w-80">
            <span className="sr-only">Search enquiries</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search student, guardian, phone" className={inputClasses + ' pl-10'} />
          </label>
        </div>

        {loading ? <div role="status" className="rounded-2xl bg-slate-50 px-5 py-12 text-center text-sm text-slate-500">Loading admission enquiries...</div> : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {pipelineStages.map((stage) => {
              const stageItems = filteredItems.filter((item) => item.status === stage.status);
              const stageCount = items.filter((item) => item.status === stage.status).length;
              return (
                <section key={stage.status} className="rounded-2xl border border-slate-200 bg-white p-3">
                  <button type="button" onClick={() => setSelectedStage(stage.status)} aria-haspopup="dialog" className="flex w-full items-center justify-between gap-2 px-1 pb-3 text-left">
                    <span className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-slate-600"><span className={'h-2.5 w-2.5 rounded-full ' + stage.dot} />{stage.label}</span>
                    <span className={'rounded-full px-2.5 py-1 text-xs font-bold ' + stage.pale}>{stageCount}</span>
                  </button>
                  <div className="space-y-1.5">
                    {stageItems.slice(0, 4).map((enquiry) => (
                      <button type="button" key={enquiry.id} onClick={() => setSelectedStage(stage.status)} className="block w-full rounded-xl bg-slate-50 px-3 py-2 text-left transition hover:bg-indigo-50">
                        <span className="block truncate text-sm font-semibold text-slate-800">{enquiry.student_name}</span>
                        <span className="mt-0.5 block truncate text-xs text-slate-500">{enquiry.grade_applying_for}</span>
                      </button>
                    ))}
                    {stageItems.length > 4 && <button type="button" onClick={() => setSelectedStage(stage.status)} className="w-full px-3 py-2 text-left text-xs font-semibold text-indigo-700">+{stageItems.length - 4} more</button>}
                    {!stageItems.length && <p className="rounded-xl bg-slate-50 px-3 py-3 text-xs text-slate-400">{query ? 'No matches' : 'No enquiries yet'}</p>}
                  </div>
                  <button type="button" onClick={() => setSelectedStage(stage.status)} className="mt-3 w-full border-t border-slate-100 pt-3 text-left text-xs font-semibold text-indigo-700 hover:text-indigo-900">View {stageItems.length} {stageItems.length === 1 ? 'enquiry' : 'enquiries'}</button>
                </section>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-600">This season's funnel</h2>
        <div className="mt-4 space-y-3">
          {funnelRows.map((row, index) => {
            const previousValue = index === 0 ? row.value : funnelRows[index - 1].value;
            const conversion = index === 0 || !previousValue ? null : Math.round((row.value / previousValue) * 100);
            const width = counts.total ? Math.max(2, Math.round((row.value / counts.total) * 100)) : 0;
            return (
              <div key={row.label}>
                <div className="mb-1 flex items-center justify-between gap-3 text-sm">
                  <span className="text-slate-600">{row.label}</span>
                  <span className="font-bold text-slate-800">{row.value}{conversion === null ? '' : '  ' + conversion + '% of previous'}</span>
                </div>
                <div className="h-4 overflow-hidden rounded-full bg-slate-100"><div className={'h-full rounded-full ' + row.color} style={{ width: width + '%' }} /></div>
              </div>
            );
          })}
        </div>
      </section>

      {counts.closed > 0 && (
        <button type="button" onClick={() => setSelectedStage('NOT_PROCEEDING')} aria-haspopup="dialog" className="flex w-full items-center justify-between rounded-2xl border border-slate-200 bg-white px-5 py-4 text-left text-sm font-semibold text-slate-600 hover:bg-slate-50">
          <span>Closed enquiries - not proceeding</span><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold">{counts.closed}</span>
        </button>
      )}

      {formOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto bg-slate-950/55 p-3 sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setFormOpen(false); }}>
          <section id="record-admission-enquiry" role="dialog" aria-modal="true" aria-labelledby="record-admission-enquiry-title" className="my-auto max-h-[94vh] w-full max-w-4xl overflow-y-auto rounded-3xl border border-indigo-100 bg-white shadow-2xl">
            <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white/95 px-5 py-5 backdrop-blur sm:px-7">
              <div>
                <h2 id="record-admission-enquiry-title" className="text-lg font-bold text-slate-900">Record an admission enquiry</h2>
                <p className="mt-1 text-sm text-slate-500">Capture the details needed to arrange a discussion. This does not create a student record.</p>
              </div>
              <button type="button" onClick={() => setFormOpen(false)} aria-label="Close admission enquiry form" className="shrink-0 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">Close</button>
            </header>
          {error && <div role="alert" className="mx-5 mt-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 sm:mx-7">{error}</div>}
          <form onSubmit={addEnquiry} className="space-y-5 p-5 sm:p-7">
            <div>
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-indigo-700">Student enquiry</h3>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <label className="block text-xs font-semibold text-slate-700">Student name *
                  <input required minLength={2} maxLength={200} value={form.student_name} onChange={(event) => updateForm('student_name', event.target.value)} className={inputClasses + ' mt-1.5'} placeholder="Student's full name" />
                </label>
                <label className="block text-xs font-semibold text-slate-700">Grade applying for *
                  <input required maxLength={100} value={form.grade_applying_for} onChange={(event) => updateForm('grade_applying_for', event.target.value)} className={inputClasses + ' mt-1.5'} placeholder="e.g. Grade 4" />
                </label>
                <label className="block text-xs font-semibold text-slate-700">Date of birth
                  <input type="date" max={localDateString()} value={form.date_of_birth} onChange={(event) => updateForm('date_of_birth', event.target.value)} className={inputClasses + ' mt-1.5'} />
                </label>
                <label className="block text-xs font-semibold text-slate-700 sm:col-span-2 lg:col-span-1">Current / previous school
                  <input maxLength={200} value={form.current_school} onChange={(event) => updateForm('current_school', event.target.value)} className={inputClasses + ' mt-1.5'} placeholder="Optional" />
                </label>
              </div>
            </div>
            <div>
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-indigo-700">Parent or guardian contact</h3>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block text-xs font-semibold text-slate-700">Parent / guardian name *
                  <input required minLength={2} maxLength={200} value={form.guardian_name} onChange={(event) => updateForm('guardian_name', event.target.value)} className={inputClasses + ' mt-1.5'} placeholder="Contact person's name" />
                </label>
                <label className="block text-xs font-semibold text-slate-700">Relationship
                  <select value={form.relationship} onChange={(event) => updateForm('relationship', event.target.value)} className={inputClasses + ' mt-1.5'}><option>Guardian</option><option>Father</option><option>Mother</option><option>Other</option></select>
                </label>
                <label className="block text-xs font-semibold text-slate-700">Mobile number *
                  <input required type="tel" inputMode="tel" minLength={10} maxLength={16} pattern="[+0-9 ]{10,16}" value={form.phone} onChange={(event) => updateForm('phone', event.target.value)} className={inputClasses + ' mt-1.5'} placeholder="10 digit number" />
                </label>
                <label className="block text-xs font-semibold text-slate-700">Email
                  <input type="email" maxLength={320} value={form.email} onChange={(event) => updateForm('email', event.target.value)} className={inputClasses + ' mt-1.5'} placeholder="Optional" />
                </label>
              </div>
            </div>
            <div>
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-indigo-700">Discussion arrangement</h3>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <label className="block text-xs font-semibold text-slate-700">Preferred discussion date
                  <input type="date" value={form.discussion_date} onChange={(event) => updateForm('discussion_date', event.target.value)} className={inputClasses + ' mt-1.5'} />
                </label>
                <label className="block text-xs font-semibold text-slate-700">Preferred discussion time
                  <input type="time" value={form.discussion_time} onChange={(event) => updateForm('discussion_time', event.target.value)} className={inputClasses + ' mt-1.5'} />
                </label>
                <label className="block text-xs font-semibold text-slate-700 sm:col-span-2 lg:col-span-1">Questions / topics for discussion
                  <textarea maxLength={3000} rows={2} value={form.discussion_notes} onChange={(event) => updateForm('discussion_notes', event.target.value)} className={inputClasses + ' mt-1.5 resize-y'} placeholder="Any questions the family wants to discuss" />
                </label>
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => { setForm(blankForm); setError(''); }} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50">Clear form</button>
              <button type="submit" disabled={saving} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60">{saving ? 'Saving enquiry...' : 'Save enquiry'}</button>
            </div>
          </form>
          </section>
        </div>
      )}

      {selectedStageConfig && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/55 p-3 sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedStage(''); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="admission-stage-title" className="my-auto max-h-[94vh] w-full max-w-5xl overflow-y-auto rounded-3xl border border-slate-200 bg-slate-50 shadow-2xl">
            <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white/95 px-5 py-5 backdrop-blur sm:px-8">
              <div>
                <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-500"><span className={'h-2.5 w-2.5 rounded-full ' + selectedStageConfig.dot} />Admission pipeline</p>
                <h2 id="admission-stage-title" className="mt-1 text-2xl font-extrabold text-slate-900">{selectedStageConfig.label}</h2>
                <p className="mt-1 text-sm text-slate-500">{selectedStageItems.length} matching admission {selectedStageItems.length === 1 ? 'enquiry' : 'enquiries'}. Click a student name to view the full enquiry profile.</p>
              </div>
              <button type="button" onClick={() => setSelectedStage('')} aria-label="Close admission enquiries" className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">Close</button>
            </header>
            <div className="space-y-4 p-4 sm:p-6">
              {selectedStageItems.length ? selectedStageItems.map((enquiry) => (
                <EnquiryCard key={enquiry.id} enquiry={enquiry} onUpdate={updateEnquiry} onPrint={printEnquiry} onChecklistPrint={printChecklist} onStudentDetails={setSelectedStudent} />
              )) : <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-12 text-center text-sm text-slate-500">{query ? 'No enquiries in this stage match your search.' : 'No enquiries are in this stage yet.'}</div>}
            </div>
          </section>
        </div>
      )}
      <StudentDetailsLightbox enquiry={selectedStudent} onClose={() => setSelectedStudent(null)} />
    </div>
  );
}
