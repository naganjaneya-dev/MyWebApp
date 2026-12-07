import { useEffect, useMemo, useState } from 'react';
import APIClient from '../api/client';
import { Calendar, CheckCircle2, FileText, Users } from '../components/Icons';
import { isAdministratorRole, isFrontOfficeRole, normalizeRole } from '../utils/roles';

const inputClasses = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 outline-none transition focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10';
const statusClasses = {
  PENDING_FRONT_OFFICE: 'bg-amber-50 text-amber-700',
  REFERRED_TO_PRINCIPAL: 'bg-indigo-50 text-indigo-700',
  RESOLVED: 'bg-emerald-50 text-emerald-700',
};
const targetLabels = {
  STUDENT: 'Student / child',
  TEACHER: 'Teacher',
  NON_TEACHING_STAFF: 'Non-teaching staff',
};

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

function concernTargetName(concern) {
  if (concern.target_type === 'STUDENT') return concern.student_name || 'Student';
  if (concern.target_type === 'TEACHER') return concern.teacher_name || 'Teacher';
  return concern.non_teaching_staff_name || 'Non-teaching staff';
}

function statusLabel(value) {
  if (value === 'PENDING_FRONT_OFFICE') return 'Front Office review';
  if (value === 'REFERRED_TO_PRINCIPAL') return 'With Principal';
  return 'Resolved';
}

export default function ParentConcerns() {
  const role = normalizeRole(localStorage.getItem('role'));
  const isParent = role === 'parent';
  const isFrontOffice = isFrontOfficeRole(role);
  const isPrincipal = isAdministratorRole(role);
  const [concerns, setConcerns] = useState([]);
  const [options, setOptions] = useState({ students: [], teachers: [], non_teaching_staff: [], parents: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actingId, setActingId] = useState('');
  const [form, setForm] = useState({
    target_type: 'STUDENT',
    target_id: '',
    student_id: '',
    parent_id: '',
    reporter_name: '',
    reporter_contact: '',
    title: '',
    description: '',
  });
  const [actionNotes, setActionNotes] = useState({});
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    APIClient.get('/parent-concerns')
      .then(({ data }) => {
        if (!active) return;
        setConcerns(data.concerns ?? []);
        setOptions(data.options ?? { students: [], teachers: [], non_teaching_staff: [], parents: [] });
        setForm((current) => ({
          ...current,
          target_id: current.target_id || '',
        }));
        if (data.message) setError(data.message);
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.detail || 'Parent concerns could not be loaded. Please try again.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reloadKey]);

  const selectedParent = options.parents?.find((parent) => String(parent.id) === form.parent_id);
  const studentOptions = useMemo(() => {
    const students = options.students ?? [];
    if (!isFrontOffice || !form.parent_id) return students;
    return students.filter((student) => student.parent_ids?.some((parentId) => String(parentId) === form.parent_id));
  }, [form.parent_id, isFrontOffice, options.students]);
  const submitConcern = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (form.target_type !== 'TEACHER' && !form.target_id) {
      setError(`Select a ${form.target_type === 'STUDENT' ? 'student' : 'staff member'} for this concern.`);
      return;
    }
    if (form.target_type === 'TEACHER' && !form.target_id) {
      setError('Select the teacher this concern is about.');
      return;
    }
    if (isFrontOffice && form.reporter_name.trim().length < 2) {
      setError('Enter the parent’s name before recording the concern.');
      return;
    }

    setSaving(true);
    try {
      const [staffSource, staffId] = form.target_type === 'NON_TEACHING_STAFF'
        ? form.target_id.split(':', 2)
        : ['', ''];
      const { data } = await APIClient.post('/parent-concerns', {
        target_type: form.target_type,
        student_id: form.target_type === 'STUDENT' ? form.target_id : form.target_type === 'TEACHER' ? form.student_id || null : null,
        teacher_id: form.target_type === 'TEACHER' ? form.target_id : null,
        non_teaching_staff_id: staffSource === 'PROFILE' ? staffId : null,
        staff_user_id: staffSource === 'USER' ? staffId : null,
        ...(isFrontOffice ? {
          parent_id: form.parent_id || null,
          reporter_name: form.reporter_name.trim(),
          reporter_contact: form.reporter_contact.trim() || null,
        } : {}),
        title: form.title.trim(),
        description: form.description.trim(),
      });
      setSuccess(data.message || 'The concern has been recorded.');
      setForm((current) => ({ ...current, title: '', description: '' }));
      setReloadKey((value) => value + 1);
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'The concern could not be submitted. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const updateConcern = async (concern, action) => {
    const resolutionNote = actionNotes[concern.id]?.trim() || '';
    if (isFrontOffice && action === 'RESOLVE' && !resolutionNote) {
      setError('Enter a resolution comment before marking this concern as resolved.');
      return;
    }
    setActingId(concern.id);
    setError('');
    setSuccess('');
    try {
      const { data } = await APIClient.patch(`/parent-concerns/${concern.id}`, {
        action,
        note: resolutionNote || null,
      });
      setSuccess(data.message || 'Concern updated.');
      setReloadKey((value) => value + 1);
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'The concern could not be updated. Please try again.');
    } finally {
      setActingId('');
    }
  };

  const pageTitle = 'Parent Concerns';
  const pageDescription = isParent
    ? 'Share a concern about your child or a member of school staff and track its progress.'
    : isFrontOffice
      ? 'Record concerns received from parents, review them, and route student or teacher concerns to the Principal.'
      : 'Review concerns forwarded by Front Office about students and teachers.';

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <section className="flex flex-col justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:p-8">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><Users className="h-6 w-6" /></span>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{pageTitle}</h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-500">{pageDescription}</p>
          </div>
        </div>
        <span className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700">
          {isParent ? 'School follow-up' : isFrontOffice ? 'Front Office triage' : 'Principal review'}
        </span>
      </section>

      {error && <Message type="error" text={error} />}
      {success && <Message type="success" text={success} />}

      {(isParent || isFrontOffice) && (
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
          <div className="mb-5">
            <h2 className="text-lg font-bold text-slate-900">{isParent ? 'Submit a concern' : 'Record a parent concern'}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {isParent
                ? 'Student and teacher concerns go to Front Office first. Non-teaching staff concerns are handled by Front Office.'
                : 'Enter a concern shared in person or by phone. Student and teacher concerns can be forwarded to the Principal; Front Office handles non-teaching staff concerns.'}
            </p>
          </div>
          <form onSubmit={submitConcern} className="grid gap-4 md:grid-cols-2">
            {isFrontOffice && (
              <>
                <Field label="Parent profile (optional)">
                  <select value={form.parent_id} onChange={(event) => {
                    const parentId = event.target.value;
                    const parent = options.parents?.find((item) => String(item.id) === parentId);
                    setForm((current) => ({
                      ...current,
                      parent_id: parentId,
                      reporter_name: parent ? (parent.name || '') : current.reporter_name,
                      reporter_contact: parent ? (parent.phone || current.reporter_contact) : current.reporter_contact,
                      target_id: '',
                      student_id: '',
                    }));
                  }} className={inputClasses}>
                    <option value="">Not linked to a parent profile</option>
                    {(options.parents ?? []).map((parent) => <option key={parent.id} value={parent.id}>{parent.name}{parent.email ? ` · ${parent.email}` : ''}</option>)}
                  </select>
                </Field>
                <Field label="Parent name">
                  <input required minLength={2} maxLength={200} value={form.reporter_name} onChange={(event) => setForm((current) => ({ ...current, reporter_name: event.target.value }))} className={inputClasses} placeholder="Parent or guardian name" />
                </Field>
                <Field label="Contact details (optional)">
                  <input maxLength={100} value={form.reporter_contact} onChange={(event) => setForm((current) => ({ ...current, reporter_contact: event.target.value }))} className={inputClasses} placeholder="Phone or email" />
                </Field>
              </>
            )}
            <Field label="Concern about">
              <select value={form.target_type} onChange={(event) => setForm((current) => ({ ...current, target_type: event.target.value, target_id: '', student_id: '' }))} className={inputClasses}>
                <option value="STUDENT">Child / student</option>
                <option value="TEACHER">Teacher</option>
                <option value="NON_TEACHING_STAFF">Non-teaching staff</option>
              </select>
            </Field>
            {form.target_type === 'TEACHER' && (
              <Field label="Teacher">
                <select required value={form.target_id} onChange={(event) => setForm((current) => ({ ...current, target_id: event.target.value }))} className={inputClasses}>
                  <option value="">Select teacher</option>
                  {(options.teachers ?? []).map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}{teacher.employee_number ? ` · ${teacher.employee_number}` : ''}</option>)}
                </select>
              </Field>
            )}
            {form.target_type === 'STUDENT' && (
              <Field label="Child / student">
                <select required value={form.target_id} onChange={(event) => setForm((current) => ({ ...current, target_id: event.target.value }))} className={inputClasses}>
                  <option value="">Select student</option>
                  {(studentOptions ?? []).map((student) => <option key={student.id} value={student.id}>{student.name}{student.admission_number ? ` · ${student.admission_number}` : ''}</option>)}
                </select>
              </Field>
            )}
            {form.target_type === 'TEACHER' && (
              <Field label="Related child (optional)">
                <select value={form.student_id} onChange={(event) => setForm((current) => ({ ...current, student_id: event.target.value }))} className={inputClasses}>
                  <option value="">No child selected</option>
                  {(studentOptions ?? []).map((student) => <option key={student.id} value={student.id}>{student.name}{student.admission_number ? ` · ${student.admission_number}` : ''}</option>)}
                </select>
              </Field>
            )}
            {form.target_type === 'NON_TEACHING_STAFF' && (
              <Field label="Staff member">
                <select required value={form.target_id} onChange={(event) => setForm((current) => ({ ...current, target_id: event.target.value }))} className={inputClasses}>
                  <option value="">Select staff member</option>
                  {(options.non_teaching_staff ?? []).map((staff) => <option key={`${staff.source}:${staff.id}`} value={`${staff.source}:${staff.id}`}>{staff.name}{staff.role ? ` · ${staff.role.replaceAll('_', ' ')}` : ''}</option>)}
                </select>
              </Field>
            )}
            <Field label="Subject">
              <input required minLength={3} maxLength={200} value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} className={inputClasses} placeholder="Briefly describe the concern" />
            </Field>
            <Field label="Details">
              <textarea required minLength={5} maxLength={5000} rows={4} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} className={`${inputClasses} resize-y`} placeholder="Add details that will help the school follow up" />
            </Field>
            <div className="flex items-end">
              <button type="submit" disabled={saving || loading} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-60 md:w-auto">
                <FileText className="h-4 w-4" />{saving ? 'Saving…' : isParent ? 'Submit concern' : 'Add concern'}
              </button>
            </div>
          </form>
          {isFrontOffice && selectedParent && <p className="mt-3 text-xs text-slate-500">Linked parent profile: {selectedParent.name}</p>}
        </section>
      )}

      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{isParent ? 'My concerns' : isFrontOffice ? 'Concern register' : 'Forwarded concerns'}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {isParent ? 'Follow each concern from Front Office review through resolution.' : isFrontOffice ? 'Route student and teacher concerns to the Principal, or resolve non-teaching staff concerns here.' : 'Resolve concerns Front Office has forwarded for your attention.'}
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">{concerns.length} concern{concerns.length === 1 ? '' : 's'}</span>
        </div>
        {loading ? <div role="status" className="py-10 text-center text-sm text-slate-500">Loading concerns…</div> : concerns.length ? (
          <div className="space-y-4">
            {concerns.map((concern) => {
              const canFrontOfficeAct = isFrontOffice && concern.status === 'PENDING_FRONT_OFFICE';
              const canPrincipalAct = isPrincipal && concern.status === 'REFERRED_TO_PRINCIPAL';
              const action = concern.target_type === 'NON_TEACHING_STAFF' ? 'RESOLVE' : 'REFER_TO_PRINCIPAL';
              const resolving = canPrincipalAct || (canFrontOfficeAct && action === 'RESOLVE');
              const resolutionRequired = canFrontOfficeAct && action === 'RESOLVE';
              return (
                <article key={concern.id} className="rounded-2xl border border-slate-200 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-bold text-slate-900">{concern.title}</h3>
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">{targetLabels[concern.target_type]}</span>
                      </div>
                      <p className="mt-1 text-sm text-slate-500">{concern.reporter_name}{concern.reporter_contact ? ` · ${concern.reporter_contact}` : ''} · {concern.intake_source === 'PARENT_PORTAL' ? 'Parent login' : 'Front Office intake'}</p>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClasses[concern.status] || 'bg-slate-100 text-slate-700'}`}>{statusLabel(concern.status)}</span>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-600">
                    <span><strong className="text-slate-800">About:</strong> {concernTargetName(concern)}</span>
                    {concern.target_type === 'TEACHER' && concern.student_name && <span><strong className="text-slate-800">Related child:</strong> {concern.student_name}</span>}
                    <span><strong className="text-slate-800">Received:</strong> {formatDate(concern.created_at)}</span>
                    {concern.referred_by_name && <span><strong className="text-slate-800">Forwarded by:</strong> {concern.referred_by_name}</span>}
                    {concern.resolved_by_name && <span><strong className="text-slate-800">Resolved by:</strong> {concern.resolved_by_name}</span>}
                  </div>
                  <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{concern.description}</p>
                  {concern.front_office_note && <p className="mt-3 rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-900"><strong>Front Office note:</strong> {concern.front_office_note}</p>}
                  {concern.resolution_note && <p className="mt-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900"><strong>Resolution:</strong> {concern.resolution_note}</p>}
                  {(canFrontOfficeAct || canPrincipalAct) && (
                    <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4">
                      <label className="block text-sm font-medium text-slate-700">
                        {resolving ? 'Resolution comment' : 'Note for the Principal'}{resolutionRequired && <span className="text-rose-600"> *</span>}
                        <textarea required={resolutionRequired} maxLength={3000} rows={2} value={actionNotes[concern.id] ?? ''} onChange={(event) => setActionNotes((current) => ({ ...current, [concern.id]: event.target.value }))} placeholder={resolving ? 'Describe how the concern was resolved' : 'Add an optional note for the Principal'} className={`${inputClasses} mt-2 resize-y`} aria-label={`${resolving ? 'Resolution comment' : 'Note for the Principal'} for ${concern.title}`} />
                      </label>
                      <div>
                        {canFrontOfficeAct && action === 'REFER_TO_PRINCIPAL' && <button type="button" disabled={actingId === concern.id} onClick={() => updateConcern(concern, action)} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"><FileText className="h-4 w-4" />{actingId === concern.id ? 'Forwarding…' : 'Forward to Principal'}</button>}
                        {canFrontOfficeAct && action === 'RESOLVE' && <button type="button" disabled={actingId === concern.id} onClick={() => updateConcern(concern, action)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"><CheckCircle2 className="h-4 w-4" />{actingId === concern.id ? 'Saving…' : 'Mark resolved'}</button>}
                        {canPrincipalAct && <button type="button" disabled={actingId === concern.id} onClick={() => updateConcern(concern, 'RESOLVE')} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"><CheckCircle2 className="h-4 w-4" />{actingId === concern.id ? 'Saving…' : 'Resolve concern'}</button>}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-slate-200 px-5 py-12 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-500"><Calendar className="h-5 w-5" /></span>
            <p className="mt-3 font-semibold text-slate-800">{isParent ? 'No concerns submitted' : isFrontOffice ? 'No concerns recorded' : 'No concerns forwarded'}</p>
            <p className="mt-1 text-sm text-slate-500">{isParent ? 'Concerns you submit will appear here.' : isFrontOffice ? 'Parent portal submissions and concerns received in person will appear here.' : 'Concerns about students and teachers routed by Front Office will appear here.'}</p>
          </div>
        )}
      </section>
    </div>
  );
}

function Field({ label, children }) {
  return <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600"><span className="mb-2 block">{label}</span>{children}</label>;
}

function Message({ type, text }) {
  const error = type === 'error';
  return <div role={error ? 'alert' : 'status'} aria-live="polite" className={`rounded-2xl border px-4 py-3 text-sm ${error ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>{text}</div>;
}
