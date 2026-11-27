import { useEffect, useMemo, useState } from 'react';
import APIClient from '../api/client';
import { AlertCircle, Calendar, CheckCircle2, Receipt } from '../components/Icons';
import { useCurrency } from '../utils/currency';
import { openSalarySlip } from '../utils/salarySlip';

const inputClasses = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 outline-none transition focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10';
const now = new Date();
const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

const academicMonthsFor = (academicYear) => {
  if (!academicYear?.start_date || !academicYear?.end_date) return [];
  const start = new Date(`${String(academicYear.start_date).slice(0, 10)}T00:00:00`);
  const end = new Date(`${String(academicYear.end_date).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return [];

  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const finalMonth = new Date(end.getFullYear(), end.getMonth(), 1);
  const months = [];
  while (cursor <= finalMonth) {
    const value = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
    months.push({
      value,
      label: new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(cursor),
    });
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return months;
};

const errorMessage = (error, fallback) => {
  const detail = error.response?.data?.detail;
  return typeof detail === 'string' ? detail : fallback;
};

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
};

export default function TeacherSalarySlip() {
  const { formatCurrency } = useCurrency();
  const [academicYears, setAcademicYears] = useState([]);
  const [academicYearId, setAcademicYearId] = useState('');
  const [month, setMonth] = useState(currentMonth);
  const [slipResponse, setSlipResponse] = useState(null);
  const [loadingYears, setLoadingYears] = useState(true);
  const [loadingSlip, setLoadingSlip] = useState(false);
  const [error, setError] = useState('');
  const [popupError, setPopupError] = useState('');

  useEffect(() => {
    let active = true;
    const loadYears = async () => {
      setLoadingYears(true);
      try {
        const { data } = await APIClient.get('/salaries/academic-years');
        if (!active) return;
        const years = data ?? [];
        setAcademicYears(years);
        const currentYear = years.find((year) => year.is_current) ?? years[0];
        if (!currentYear) return;
        const months = academicMonthsFor(currentYear);
        setAcademicYearId(String(currentYear.id));
        if (months.length && !months.some((option) => option.value === currentMonth)) {
          setMonth(months[0].value);
        }
      } catch (requestError) {
        if (active) setError(errorMessage(requestError, 'Academic years could not be loaded. Please retry.'));
      } finally {
        if (active) setLoadingYears(false);
      }
    };
    loadYears();
    return () => { active = false; };
  }, []);

  const selectedAcademicYear = useMemo(
    () => academicYears.find((year) => String(year.id) === academicYearId) ?? null,
    [academicYearId, academicYears],
  );
  const monthOptions = useMemo(() => academicMonthsFor(selectedAcademicYear), [selectedAcademicYear]);

  useEffect(() => {
    if (!academicYearId || !month) return undefined;
    let active = true;
    const loadSlip = async () => {
      setLoadingSlip(true);
      setError('');
      setPopupError('');
      try {
        const { data } = await APIClient.get('/salaries/me/payslip', {
          params: { month: `${month}-01`, academic_year_id: academicYearId },
        });
        if (active) setSlipResponse(data);
      } catch (requestError) {
        if (active) {
          setSlipResponse(null);
          setError(errorMessage(requestError, 'The salary slip could not be loaded. Please retry.'));
        }
      } finally {
        if (active) setLoadingSlip(false);
      }
    };
    loadSlip();
    return () => { active = false; };
  }, [academicYearId, month]);

  const changeAcademicYear = (event) => {
    const nextYearId = event.target.value;
    const nextYear = academicYears.find((year) => String(year.id) === nextYearId);
    const availableMonths = academicMonthsFor(nextYear);
    setAcademicYearId(nextYearId);
    if (availableMonths.length && !availableMonths.some((option) => option.value === month)) {
      setMonth(availableMonths[0].value);
    }
  };

  const handleOpenSlip = () => {
    if (!slipResponse?.payslip) return;
    if (!openSalarySlip(slipResponse.payslip, formatCurrency)) {
      setPopupError('Allow pop-ups for this site to open or save the salary slip.');
    }
  };

  const slip = slipResponse?.payslip;
  const isReleased = Boolean(slipResponse?.available);
  const isPaid = Boolean(slip?.is_paid);

  return (
    <div className="space-y-7">
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-7">
        <span className="inline-flex items-center gap-2 rounded-full bg-violet-50 px-3 py-1 text-xs font-semibold text-violet-700"><Receipt className="h-3.5 w-3.5" /> Teacher payroll</span>
        <h1 className="mt-3 text-2xl font-bold text-slate-900">Salary Slip</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">View your monthly salary details. Salary slips are released on the 25th of each payroll month, whether or not payment has been made.</p>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
            Academic year
            <select value={academicYearId} onChange={changeAcademicYear} disabled={loadingYears || !academicYears.length} className={`${inputClasses} mt-2 disabled:cursor-not-allowed disabled:bg-slate-100`}>
              <option value="">Select academic year</option>
              {academicYears.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}
            </select>
          </label>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
            Payroll month
            <span className="relative mt-2 block">
              <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <select value={month} onChange={(event) => setMonth(event.target.value)} disabled={!academicYearId || !monthOptions.length} className={`${inputClasses} pl-10 disabled:cursor-not-allowed disabled:bg-slate-100`}>
                {monthOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </span>
          </label>
        </div>
      </section>

      {error && <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">{error}</div>}
      {popupError && <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-800">{popupError}</div>}

      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 bg-gradient-to-r from-indigo-50 via-white to-violet-50 p-5 sm:p-7">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-indigo-600">{monthOptions.find((option) => option.value === month)?.label || 'Payroll month'}</p>
              <h2 className="mt-2 text-xl font-bold text-slate-900">Your monthly salary statement</h2>
              <p className="mt-1 text-sm text-slate-500">{selectedAcademicYear?.name || 'Selected academic year'}</p>
            </div>
            {isReleased && slip && <button type="button" onClick={handleOpenSlip} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-700"><Receipt className="h-4 w-4" /> View or print slip</button>}
          </div>
        </div>

        <div className="p-5 sm:p-7">
          {loadingSlip ? (
            <p className="text-sm text-slate-500">Loading salary slip…</p>
          ) : !academicYearId ? (
            <p className="text-sm text-slate-500">Select an academic year to view a salary slip.</p>
          ) : !isReleased ? (
            <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0" /><div><strong>Not released yet</strong><p className="mt-1">{slipResponse?.message || 'This salary slip is released on the 25th of the payroll month.'}</p></div></div>
          ) : !slip ? (
            <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" /><div><strong>No salary slip</strong><p className="mt-1">{slipResponse?.message || 'No salary structure was available for this month.'}</p></div></div>
          ) : (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <article className="rounded-2xl bg-slate-50 p-4"><p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{isPaid ? 'Net pay credited' : 'Net pay payable'}</p><p className="mt-2 text-xl font-bold text-slate-900">{formatCurrency(isPaid ? (slip.paid_amount ?? slip.net_pay) : slip.net_pay)}</p></article>
                <article className="rounded-2xl bg-slate-50 p-4"><p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Gross earnings</p><p className="mt-2 text-xl font-bold text-slate-900">{formatCurrency(slip.gross_earnings)}</p></article>
                <article className="rounded-2xl bg-slate-50 p-4"><p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Deductions</p><p className="mt-2 text-xl font-bold text-slate-900">{formatCurrency(slip.total_deductions)}</p></article>
                <article className={`rounded-2xl p-4 ${isPaid ? 'bg-emerald-50' : 'bg-amber-50'}`}><p className={`text-xs font-semibold uppercase tracking-wider ${isPaid ? 'text-emerald-700' : 'text-amber-700'}`}>{isPaid ? 'Payment date' : 'Payment status'}</p><p className={`mt-2 text-xl font-bold ${isPaid ? 'text-emerald-900' : 'text-amber-900'}`}>{isPaid ? formatDate(slip.payment_date) : 'Pending'}</p></article>
              </div>
              <div className={`flex items-start gap-3 rounded-2xl p-4 text-sm ${isPaid ? 'border border-emerald-200 bg-emerald-50 text-emerald-900' : 'border border-amber-200 bg-amber-50 text-amber-900'}`}>{isPaid ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" /> : <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />}<div><strong>{isPaid ? 'Salary payment recorded' : 'Salary slip generated'}</strong><p className="mt-1">{isPaid ? 'Open the salary slip to review the earning components, statutory deductions, payment reference, and print-ready record.' : 'Your salary slip is ready. Payment has not been recorded yet.'}</p></div></div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
