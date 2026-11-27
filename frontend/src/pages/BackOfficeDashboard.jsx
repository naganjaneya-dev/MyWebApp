import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import APIClient from '../api/client';
import { AlertCircle, ArrowRight, Calendar, CheckCircle2, CreditCard, FileText, Receipt, UserCheck } from '../components/Icons';
import ReportDialog from '../components/ReportDialog';
import { useCurrency } from '../utils/currency';

const numberFormatter = new Intl.NumberFormat('en-US');

const formatDate = (value) => {
  if (!value) return 'No upcoming due date';
  const parsed = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(parsed.getTime())
    ? 'Date unavailable'
    : new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(parsed);
};

export default function BackOfficeDashboard() {
  const { formatCurrency } = useCurrency();
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [isReportDialogOpen, setIsReportDialogOpen] = useState(false);

  useEffect(() => {
    let active = true;
    const loadSummary = async () => {
      setLoading(true);
      try {
        const { data } = await APIClient.get('/fees/summary');
        if (active) {
          setSummary(data);
          setError('');
        }
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.detail || 'Fee summary could not be loaded. Check the API connection and try again.');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadSummary();
    return () => { active = false; };
  }, [refreshKey]);

  const cards = [
    {
      label: 'Outstanding Balance',
      value: summary ? formatCurrency(summary.outstanding_balance) : '—',
      detail: summary ? `${numberFormatter.format(summary.outstanding_invoices)} invoices with a balance` : 'Loading fee balances',
      icon: CreditCard,
      tone: 'bg-amber-50 text-amber-600',
    },
    {
      label: 'Paid This Year',
      value: summary ? formatCurrency(summary.paid_this_year) : '—',
      detail: summary ? `${numberFormatter.format(summary.payments_this_year)} successful payments` : 'Loading payment totals',
      icon: CheckCircle2,
      tone: 'bg-emerald-50 text-emerald-600',
    },
    {
      label: 'Invoices With Balance',
      value: summary ? numberFormatter.format(summary.outstanding_invoices) : '—',
      detail: 'Unpaid and partially paid invoices',
      icon: Receipt,
      tone: 'bg-indigo-50 text-indigo-600',
    },
    {
      label: 'Next Invoice Due',
      value: summary ? formatDate(summary.next_due_date) : '—',
      detail: 'Earliest due date on an unpaid invoice',
      icon: Calendar,
      tone: 'bg-violet-50 text-violet-600',
    },
  ];

  return (
    <div className="space-y-7">
      <section className="flex flex-col justify-between gap-5 rounded-3xl bg-gradient-to-r from-indigo-900 via-indigo-800 to-purple-900 p-7 text-white shadow-xl sm:flex-row sm:items-center sm:p-8">
        <div>
          <span className="inline-block rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-indigo-100">Finance workspace</span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight">Back Office Dashboard</h1>
          <p className="mt-2 text-sm text-indigo-100">Manage fee invoices and payroll, record payments, and review school financial records.</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-3">
          <button type="button" onClick={() => setIsReportDialogOpen(true)} className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/20">
            <FileText className="h-4 w-4" /> Generate Fee Report
          </button>
          <Link to="/salaries" className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/20">
            <UserCheck className="h-4 w-4" /> Employee Salaries
          </Link>
          <Link to="/fees" className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-indigo-900 transition hover:bg-indigo-50">
            <Receipt className="h-4 w-4" /> Open Fee Payment <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      {error && (
        <div role="alert" className="flex items-start justify-between gap-4 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-medium text-rose-700">
          <span className="flex items-start gap-2"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</span>
          <button type="button" onClick={() => setRefreshKey((current) => current + 1)} className="shrink-0 font-semibold underline">Retry</button>
        </div>
      )}

      <section aria-label="Fee summary" className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <article key={card.label} className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${card.tone}`}><Icon className="h-5 w-5" /></span>
              <p className="mt-5 text-sm font-medium text-slate-500">{card.label}</p>
              <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{card.value}</p>
              <p className="mt-2 text-xs text-slate-400">{loading ? 'Updating fee records…' : card.detail}</p>
            </article>
          );
        })}
      </section>
      {isReportDialogOpen && (
        <ReportDialog
          onClose={() => setIsReportDialogOpen(false)}
          academicYear={summary?.academic_year ? `Academic Year ${summary.academic_year}` : 'Academic year not set'}
          reportScope="finance"
        />
      )}
    </div>
  );
}
