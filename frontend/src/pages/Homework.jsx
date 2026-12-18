import { useEffect, useMemo, useState } from 'react';
import APIClient from '../api/client';
import { AlertCircle, BookOpen, CheckCircle2, Plus, Send } from '../components/Icons';

const inputClasses = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 outline-none transition focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10';

const formatDate = (value) => {
  if (!value) return 'Date not set';
  const parsed = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? 'Date not set' : new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(parsed);
};

const errorMessage = (error, fallback) => {
  const detail = error.response?.data?.detail;
  if (error.response?.status === 404 && detail === 'Not Found') {
    return 'The running API has not loaded the Home Work routes yet. Restart it from the project root with .\\start-local.ps1, then refresh this page.';
  }
  if (Array.isArray(detail)) return detail.map((item) => item.msg).join(' ');
  return typeof detail === 'string' ? detail : fallback;
};

export default function Homework() {
  const [options, setOptions] = useState({ academic_year: '', classes: [] });
  const [homework, setHomework] = useState([]);
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const [optionsResponse, homeworkResponse] = await Promise.all([
          APIClient.get('/homework/options'),
          APIClient.get('/homework'),
        ]);
        if (!active) return;
        setOptions(optionsResponse.data);
        setHomework(homeworkResponse.data.homework ?? []);
        setError('');
      } catch (requestError) {
        if (active) setError(errorMessage(requestError, 'Homework could not be loaded. Please try again.'));
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [refreshKey]);

  const selectedClass = options.classes.find((item) => String(item.id) === classId);
  const availableSections = useMemo(() => selectedClass?.sections ?? [], [selectedClass]);

  const submitHomework = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    if (!classId || !description.trim()) {
      setError('Select a grade and enter the homework before assigning it.');
      return;
    }

    setSaving(true);
    try {
      const { data } = await APIClient.post('/homework', {
        class_id: classId,
        section_id: sectionId || null,
        description: description.trim(),
      });
      setDescription('');
      setNotice(data.message || 'Homework assigned.');
      setRefreshKey((current) => current + 1);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Homework could not be assigned. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-7">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-indigo-900 via-indigo-800 to-purple-900 p-7 text-white shadow-xl sm:p-8">
        <div className="pointer-events-none absolute -right-12 -top-20 h-72 w-72 rounded-full bg-white/5 blur-3xl" />
        <div className="relative flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/10"><BookOpen className="h-6 w-6" /></div>
          <div>
            <p className="text-sm font-semibold text-indigo-200">{options.academic_year ? `Academic Year ${options.academic_year}` : 'Teacher workspace'}</p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Home Work</h1>
            <p className="mt-2 max-w-2xl text-sm text-indigo-100">Post homework for a section or send it to every section in a grade.</p>
          </div>
        </div>
      </section>

      {(error || notice) && (
        <div role={error ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-2xl border px-5 py-4 text-sm ${error ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          {error ? <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />}
          <span>{error || notice}</span>
        </div>
      )}

      <section className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <form onSubmit={submitHomework} className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><Plus className="h-5 w-5" /></div>
            <div><h2 className="text-lg font-bold text-slate-900">Assign homework</h2><p className="mt-1 text-sm text-slate-500">Choose a grade and optionally narrow the assignment to one section.</p></div>
          </div>

          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <label className="flex flex-col gap-2 text-sm font-semibold text-slate-700">
              Grade
              <select
                value={classId}
                onChange={(event) => { setClassId(event.target.value); setSectionId(''); setNotice(''); }}
                className={inputClasses}
                disabled={loading || !options.classes.length}
                required
              >
                <option value="">Select grade</option>
                {options.classes.map((item) => <option key={item.id} value={String(item.id)}>{item.name}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-2 text-sm font-semibold text-slate-700">
              Section
              <select
                value={sectionId}
                onChange={(event) => { setSectionId(event.target.value); setNotice(''); }}
                className={inputClasses}
                disabled={!classId || loading}
              >
                <option value="">All sections in this grade</option>
                {availableSections.map((section) => <option key={section.id} value={String(section.id)}>{section.name}</option>)}
              </select>
            </label>
          </div>

          <label className="mt-5 flex flex-col gap-2 text-sm font-semibold text-slate-700">
            Homework
            <textarea
              value={description}
              onChange={(event) => { setDescription(event.target.value); setNotice(''); }}
              rows={7}
              maxLength={10000}
              placeholder="Write the homework instructions here..."
              className={`${inputClasses} min-h-40 resize-y leading-6`}
              required
            />
            <span className="text-xs font-normal text-slate-400">You can drag the lower corner to extend this field. {description.length}/10,000</span>
          </label>

          {!loading && !options.classes.length && (
            <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">No grades are linked to your teacher profile yet.</p>
          )}

          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-5 text-slate-500">{sectionId ? 'The homework will go to the selected section.' : 'Leaving Section on “All sections” assigns the homework to every section in this grade.'}</p>
            <button type="submit" disabled={saving || loading || !options.classes.length} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60">
              <Send className="h-4 w-4" /> {saving ? 'Assigning…' : 'Assign homework'}
            </button>
          </div>
        </form>

        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div><h2 className="text-lg font-bold text-slate-900">Recently assigned</h2><p className="mt-1 text-sm text-slate-500">Your latest homework for this academic year</p></div>
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">{homework.length}</span>
          </div>
          {loading ? (
            <div className="mt-5 h-36 animate-pulse rounded-2xl bg-slate-100" />
          ) : homework.length ? (
            <div className="mt-4 max-h-[44rem] divide-y divide-slate-100 overflow-y-auto">
              {homework.map((item) => (
                <article key={item.id} className="py-4 first:pt-1 last:pb-1">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><h3 className="font-semibold text-slate-800">{item.class_name} · Section {item.section_name}</h3><p className="mt-1 text-xs text-slate-400">Assigned {formatDate(item.assigned_date)}</p></div>
                    <BookOpen className="mt-1 h-4 w-4 shrink-0 text-indigo-500" />
                  </div>
                  <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">{item.description}</p>
                </article>
              ))}
            </div>
          ) : (
            <div className="mt-5 rounded-2xl bg-slate-50 px-5 py-10 text-center text-sm text-slate-500">{error ? 'Your assigned homework could not be loaded.' : 'You have not assigned homework yet.'}</div>
          )}
        </section>
      </section>
    </div>
  );
}
