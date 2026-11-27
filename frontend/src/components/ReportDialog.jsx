import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle, Download, FileText, X } from './Icons';
import APIClient from '../api/client';
import { useCurrency } from '../utils/currency';

const reportOptions = [
  { value: 'student_totals', label: 'Total students by class / section' },
  { value: 'student_attendance', label: 'Student attendance and absentees' },
  { value: 'teacher_attendance', label: 'Teacher present / absent' },
  { value: 'fee_collection', label: 'Monthly fee collection' },
  { value: 'unpaid_students', label: 'Unpaid students by class / section' },
];
const financeReportTypes = new Set(['fee_collection', 'unpaid_students']);

const localDateString = (value = new Date()) => {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const escapeCsvCell = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

function printableReport(report, academicYear, generatedAt) {
  const summary = (report.summary ?? []).map((item) => `<tr><th>${escapeHtml(item.label)}</th><td>${escapeHtml(item.value)}</td></tr>`).join('');
  const headers = (report.columns ?? []).map((column) => `<th>${escapeHtml(column.label)}</th>`).join('');
  const rows = (report.rows ?? []).map((row) => `<tr>${report.columns.map(({ key }) => `<td>${escapeHtml(row[key])}</td>`).join('')}</tr>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(report.title)}</title>
    <style>body{font:14px Arial,sans-serif;color:#172033;margin:32px}h1{color:#312e81;margin-bottom:4px}p{color:#64748b}table{border-collapse:collapse;width:100%;margin:16px 0 28px}td,th{border:1px solid #dbe3ee;padding:8px;text-align:left}thead,th{background:#f1f5f9}footer{color:#64748b;margin-top:24px;font-size:12px}@media print{body{margin:18px}}</style>
    </head><body><h1>Education</h1><p>${escapeHtml(academicYear)} · Generated ${escapeHtml(generatedAt.toLocaleString())}</p>
    <h2>${escapeHtml(report.title)}</h2>${summary ? `<table><tbody>${summary}</tbody></table>` : ''}
    ${report.rows?.length ? `<table><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table>` : '<p>No records matched these filters.</p>'}
    ${report.note ? `<p>${escapeHtml(report.note)}</p>` : ''}<footer>School management report</footer></body></html>`;
}

export default function ReportDialog({ onClose, academicYear, reportScope = 'school' }) {
  const { formatCurrency } = useCurrency();
  const today = useMemo(() => new Date(), []);
  const availableReportOptions = reportOptions.filter((option) => (
    financeReportTypes.has(option.value) === (reportScope === 'finance')
  ));
  const [reportType, setReportType] = useState(reportScope === 'finance' ? 'fee_collection' : 'student_totals');
  const [period, setPeriod] = useState('day');
  const [selectedDate, setSelectedDate] = useState(localDateString(today));
  const [month, setMonth] = useState(localDateString(today).slice(0, 7));
  const [sectionId, setSectionId] = useState('');
  const [sections, setSections] = useState([]);
  const [sectionsError, setSectionsError] = useState('');
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    let active = true;
    APIClient.get('/attendance/sections')
      .then(({ data }) => {
        if (active) setSections(data.sections ?? []);
      })
      .catch(() => {
        if (active) setSectionsError('Class and section filters could not be loaded.');
      });
    return () => { active = false; };
  }, []);

  const usesPeriod = reportType === 'student_attendance' || reportType === 'teacher_attendance';
  const usesMonth = reportType === 'fee_collection';
  const usesSection = reportType === 'student_attendance' || reportType === 'student_totals'
    || reportType === 'fee_collection' || reportType === 'unpaid_students';
  const currencySummary = (label) => /collection|balance/i.test(label);

  const generateReport = async () => {
    setIsLoading(true);
    setError('');
    setStatus('');
    try {
      const { data } = await APIClient.get('/reports/generate', {
        params: {
          report_type: reportType,
          period,
          selected_date: selectedDate,
          month,
          ...(sectionId ? { section_id: sectionId } : {}),
        },
      });
      setReport(data);
    } catch (requestError) {
      setReport(null);
      setError(requestError.response?.data?.detail || 'The report could not be generated. Check the API and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const downloadCsv = () => {
    if (!report?.available) return;
    const rows = [
      ['Education', report.title],
      ['Academic year', academicYear],
      ['Generated', new Date().toLocaleString()],
      ...(report.note ? [['Note', report.note]] : []),
      [],
      ...(report.summary?.length ? [['Summary', 'Value'], ...report.summary.map(({ label, value }) => [label, value]), []] : []),
      report.columns.map(({ label }) => label),
      ...report.rows.map((row) => report.columns.map(({ key }) => row[key] ?? '')),
    ];
    const blob = new Blob([`\uFEFF${rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `education-${reportType}-${localDateString()}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    setStatus('CSV report downloaded. You can open it in Excel or another spreadsheet app.');
  };

  const printReport = () => {
    if (!report?.available) return;
    const reportWindow = window.open('', '_blank');
    if (!reportWindow) {
      setError('Your browser blocked the print window. Allow pop-ups for this site and try again.');
      return;
    }
    reportWindow.document.write(printableReport(report, academicYear, new Date()));
    reportWindow.document.close();
    reportWindow.focus();
    window.setTimeout(() => reportWindow.print(), 100);
  };

  const selectClasses = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm" role="presentation">
      <section className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-8" role="dialog" aria-modal="true" aria-labelledby="report-dialog-title">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700"><FileText className="h-3.5 w-3.5" /><span>{academicYear}</span></div>
            <h2 id="report-dialog-title" className="text-2xl font-bold text-slate-900">{reportScope === 'finance' ? 'Generate fee report' : 'Generate school report'}</h2>
            <p className="mt-1 text-sm text-slate-500">{reportScope === 'finance' ? 'Choose a fee report and class section, then preview or export live payment data.' : 'Choose a report, date range, and class section, then preview or export live database data.'}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close report dialog"><X className="h-5 w-5" /></button>
        </div>

        <div className="mt-6 grid gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">Report type
            <select value={reportType} onChange={(event) => { setReportType(event.target.value); setReport(null); setError(''); setStatus(''); }} className={`${selectClasses} mt-2 normal-case tracking-normal`}>
              {availableReportOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>

          {usesPeriod && (
            <>
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">Period
                <select value={period} onChange={(event) => setPeriod(event.target.value)} className={`${selectClasses} mt-2 normal-case tracking-normal`}><option value="day">Single day</option><option value="month">Whole month</option></select>
              </label>
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">{period === 'day' ? 'Attendance date' : 'Attendance month'}
                {period === 'day'
                  ? <input type="date" value={selectedDate} max={localDateString()} onChange={(event) => setSelectedDate(event.target.value)} className={`${selectClasses} mt-2 normal-case tracking-normal`} />
                  : <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} className={`${selectClasses} mt-2 normal-case tracking-normal`} />}
              </label>
            </>
          )}

          {usesMonth && <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">Collection month<input type="month" value={month} onChange={(event) => setMonth(event.target.value)} className={`${selectClasses} mt-2 normal-case tracking-normal`} /></label>}

          {usesSection && (
            <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">Class / section
              <select value={sectionId} onChange={(event) => setSectionId(event.target.value)} className={`${selectClasses} mt-2 normal-case tracking-normal`}>
                <option value="">All classes and sections</option>
                {sections.map((section) => <option key={section.id} value={section.id}>{section.class_name} · Section {section.section_name}</option>)}
              </select>
            </label>
          )}
          {sectionsError && <p className="self-end text-xs text-amber-700 sm:col-span-2">{sectionsError} You can still generate an unfiltered report.</p>}
          {reportType === 'teacher_attendance' && <p className="text-sm text-indigo-800 sm:col-span-2 lg:col-span-3">This report uses attendance explicitly marked by Front Office staff. Unmarked teachers are not included in present or absent counts.</p>}
        </div>

        {error && <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{error}</span></div>}
        {status && <div role="status" className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"><CheckCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{status}</span></div>}

        <div className="mt-5 flex justify-end">
          <button type="button" onClick={generateReport} disabled={isLoading} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition-colors hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-60">
            <FileText className="h-4 w-4" />{isLoading ? 'Generating…' : 'Generate report'}
          </button>
        </div>

        {report && (
          <div className="mt-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h3 className="text-lg font-bold text-slate-900">{report.title}</h3><p className="mt-1 text-sm text-slate-500">{report.note}</p></div>
              {report.available && <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">Live report</span>}
            </div>

            {report.available && report.summary?.length > 0 && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {report.summary.map(({ label, value }) => (
                  <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium text-slate-500">{label}</p>
                    <p className="mt-1 text-xl font-bold text-slate-900">{currencySummary(label) ? formatCurrency(value) : Number(value).toLocaleString()}</p>
                  </div>
                ))}
              </div>
            )}

            {report.available && (
              <div className="mt-4 max-h-[34vh] overflow-auto rounded-2xl border border-slate-200">
                {report.rows.length ? (
                  <table className="min-w-full text-left text-sm">
                    <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr>{report.columns.map(({ key, label }) => <th key={key} className="whitespace-nowrap px-4 py-3">{label}</th>)}</tr></thead>
                    <tbody className="divide-y divide-slate-100">{report.rows.map((row, index) => <tr key={`${row.admission_number ?? row.payment_date ?? index}-${index}`} className="hover:bg-slate-50">{report.columns.map(({ key }) => <td key={key} className="whitespace-nowrap px-4 py-3 text-slate-700">{row[key] == null ? '—' : /^(amount|amount_due|amount_paid|balance)$/.test(key) ? formatCurrency(row[key]) : row[key]}</td>)}</tr>)}</tbody>
                  </table>
                ) : <p className="px-5 py-8 text-center text-sm text-slate-500">No records matched the selected filters.</p>}
              </div>
            )}
          </div>
        )}

        <div className="mt-6 flex flex-col-reverse gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="rounded-xl bg-slate-100 px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-200">Close</button>
          {report?.available && <>
            <button type="button" onClick={printReport} className="inline-flex items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-white px-5 py-3 text-sm font-semibold text-indigo-700 hover:bg-indigo-50"><FileText className="h-4 w-4" />Print / Save PDF</button>
            <button type="button" onClick={downloadCsv} className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-700"><Download className="h-4 w-4" />Download CSV</button>
          </>}
        </div>
      </section>
    </div>
  );
}
