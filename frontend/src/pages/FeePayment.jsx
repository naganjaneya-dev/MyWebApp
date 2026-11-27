import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Download,
  CurrencySymbol,
  Plus,
  Receipt,
  ShieldCheck,
  X,
} from '../components/Icons';
import APIClient from '../api/client';
import { useCurrency } from '../utils/currency';
import { isBackOfficeRole, normalizeRole } from '../utils/roles';

const inputClasses = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 outline-none transition focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10';

const blankInvoice = () => ({
  class_id: '',
  fee_items: [],
  description: '',
  amount: '',
  due_date: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
});

const formatDate = (value) => {
  if (!value) return 'No upcoming due date';
  const parsedDate = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsedDate.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(parsedDate);
};

const apiErrorMessage = (error, fallback) => error.response?.data?.detail || fallback;

const newPaymentReference = () => {
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  return `EDU-${id}`;
};

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[character]));

const invoiceStatusClasses = (status) => {
  if (status === 'PAID') return 'bg-emerald-50 text-emerald-700';
  if (status === 'OVERDUE' || status === 'CANCELLED') return 'bg-rose-50 text-rose-700';
  if (status === 'WAIVED') return 'bg-slate-100 text-slate-600';
  if (status === 'PARTIAL') return 'bg-indigo-50 text-indigo-700';
  return 'bg-amber-50 text-amber-700';
};

const displayStatus = (status) => status.charAt(0) + status.slice(1).toLowerCase();

export default function FeePayment() {
  const { currency, formatCurrency } = useCurrency();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const globalSearchTerm = searchParams.get('search') ?? '';
  const role = normalizeRole(localStorage.getItem('role'));
  const isParent = role === 'parent';
  const canManageFees = isBackOfficeRole(role);

  const [invoices, setInvoices] = useState([]);
  const [classes, setClasses] = useState([]);
  const [feeItems, setFeeItems] = useState([]);
  const [summary, setSummary] = useState({
    outstanding_balance: 0,
    paid_this_year: 0,
    payments_this_year: 0,
    outstanding_invoices: 0,
    next_due_date: null,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [feeFilters, setFeeFilters] = useState({
    academicYearId: '',
    classId: '',
    sectionId: '',
    studentId: '',
  });

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [invoiceForm, setInvoiceForm] = useState(blankInvoice);
  const [isCreating, setIsCreating] = useState(false);

  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    payment_method: 'CASH',
    transaction_reference: '',
  });
  const [paymentResult, setPaymentResult] = useState(null);
  const [parentPaymentConfirmed, setParentPaymentConfirmed] = useState(false);
  const [isRecordingPayment, setIsRecordingPayment] = useState(false);
  const [receiptLoadingId, setReceiptLoadingId] = useState('');

  const loadPageData = useCallback(async (quiet = false) => {
    if (!quiet) setIsLoading(true);
    setLoadError('');
    try {
      const [invoiceResponse, summaryResponse, classResponse, feeItemResponse] = await Promise.all([
        APIClient.get(isParent ? '/fees/parent/invoices' : '/fees/invoices'),
        APIClient.get(isParent ? '/fees/parent/summary' : '/fees/summary'),
        canManageFees ? APIClient.get('/fees/classes') : Promise.resolve({ data: [] }),
        canManageFees ? APIClient.get('/fees/items') : Promise.resolve({ data: [] }),
      ]);
      setInvoices(invoiceResponse.data);
      setSummary(summaryResponse.data);
      setClasses(classResponse.data);
      setFeeItems(feeItemResponse.data);
    } catch (error) {
      setLoadError(apiErrorMessage(error, 'Fee records could not be loaded. Check that the API is running and try again.'));
    } finally {
      if (!quiet) setIsLoading(false);
    }
  }, [canManageFees, isParent]);

  useEffect(() => {
    const requestId = window.setTimeout(() => {
      loadPageData();
    }, 0);
    return () => window.clearTimeout(requestId);
  }, [loadPageData]);

  const feeFilterOptions = useMemo(() => {
    const uniqueOptions = (rows, idKey, labelKey) => Array.from(new Map(
      rows
        .filter((row) => row[idKey] && row[labelKey])
        .map((row) => [String(row[idKey]), { id: String(row[idKey]), label: row[labelKey] }]),
    ).values()).sort((first, second) => String(first.label).localeCompare(String(second.label), undefined, { numeric: true }));

    const academicYears = uniqueOptions(invoices, 'academic_year_id', 'academic_year').reverse();
    const gradeSource = feeFilters.academicYearId
      ? invoices.filter((invoice) => String(invoice.academic_year_id) === feeFilters.academicYearId)
      : invoices;
    const grades = uniqueOptions(gradeSource, 'class_id', 'class_name');
    const sectionSource = gradeSource.filter((invoice) => !feeFilters.classId || String(invoice.class_id) === feeFilters.classId);
    const sections = uniqueOptions(sectionSource, 'section_id', 'section_name');
    const studentSource = sectionSource.filter((invoice) => !feeFilters.sectionId || String(invoice.section_id) === feeFilters.sectionId);
    const students = uniqueOptions(studentSource, 'student_id', 'student_name');

    return { academicYears, grades, sections, students };
  }, [feeFilters.academicYearId, feeFilters.classId, feeFilters.sectionId, invoices]);

  const hasCompleteFeeSelection = Boolean(
    feeFilters.academicYearId
    && feeFilters.classId
    && feeFilters.sectionId
    && feeFilters.studentId,
  );
  const awaitingFeeSelection = canManageFees && !hasCompleteFeeSelection;

  const filteredInvoices = useMemo(() => {
    if (awaitingFeeSelection) return [];
    const search = globalSearchTerm.trim().toLowerCase();
    return invoices.filter((invoice) => [
      invoice.invoice_number,
      invoice.fee_title,
      invoice.student_name,
      invoice.grade,
      invoice.status,
      invoice.due_date ?? '',
    ].some((value) => String(value).toLowerCase().includes(search))
      && (!feeFilters.academicYearId || String(invoice.academic_year_id) === feeFilters.academicYearId)
      && (!feeFilters.classId || String(invoice.class_id) === feeFilters.classId)
      && (!feeFilters.sectionId || String(invoice.section_id) === feeFilters.sectionId)
      && (!feeFilters.studentId || String(invoice.student_id) === feeFilters.studentId));
  }, [awaitingFeeSelection, feeFilters, globalSearchTerm, invoices]);

  const hasFeeFilters = Object.values(feeFilters).some(Boolean);

  const nextDueIsPast = summary.next_due_date
    ? new Date(`${summary.next_due_date}T00:00:00`) < new Date(new Date().toDateString())
    : false;

  const openCreateInvoice = () => {
    setInvoiceForm(blankInvoice());
    setActionError('');
    setActionSuccess('');
    setIsCreateOpen(true);
  };

  const handleCreateInvoice = async (event) => {
    event.preventDefault();
    setIsCreating(true);
    setActionError('');
    setActionSuccess('');
    try {
      const selectedClass = classes.find((item) => item.class_id === invoiceForm.class_id);
      if (!selectedClass) throw new Error('Select a class that has actively enrolled students.');
      if (!invoiceForm.fee_items.length) throw new Error('Select at least one fee item.');
      const { data } = await APIClient.post('/fees/invoices/class', {
        ...invoiceForm,
        academic_year_id: selectedClass.academic_year_id,
        amount: invoiceForm.amount,
      });
      const resultMessage = data.created_count
        ? `Created ${data.created_count} invoice entr${data.created_count === 1 ? 'y' : 'ies'} for ${data.student_count} ${data.student_count === 1 ? 'student' : 'students'} across ${data.fee_item_count} fee item${data.fee_item_count === 1 ? '' : 's'} in ${data.class_name}.`
        : `Invoices for all selected items already exist for the active students in ${data.class_name}.`;
      const skippedMessage = data.existing_count
        ? ` ${data.existing_count} existing invoice${data.existing_count === 1 ? ' was' : 's were'} left unchanged.`
        : '';
      setActionSuccess(`${resultMessage}${skippedMessage}`);
      setIsCreateOpen(false);
      setInvoiceForm(blankInvoice());
      await loadPageData(true);
    } catch (error) {
      setActionError(apiErrorMessage(error, 'The invoice could not be created. Please try again.'));
    } finally {
      setIsCreating(false);
    }
  };

  const openPayment = (invoice) => {
    setSelectedInvoice(invoice);
    setPaymentResult(null);
    setActionError('');
    setParentPaymentConfirmed(false);
    setPaymentForm({
      amount: Number(invoice.balance).toFixed(2),
      payment_method: isParent ? 'UPI' : 'CASH',
      transaction_reference: isParent ? '' : newPaymentReference(),
    });
  };

  const handleRecordPayment = async (event) => {
    event.preventDefault();
    if (!selectedInvoice) return;
    setIsRecordingPayment(true);
    setActionError('');
    try {
      const { data } = await APIClient.post(
        `/fees/invoices/${selectedInvoice.id}/payments`,
        isParent ? { ...paymentForm, parent_confirmation: parentPaymentConfirmed } : paymentForm,
      );
      setPaymentResult(data);
      await loadPageData(true);
    } catch (error) {
      setActionError(apiErrorMessage(error, 'The payment could not be recorded. Refresh the invoice list and try again.'));
    } finally {
      setIsRecordingPayment(false);
    }
  };

  const handleDownloadReceipt = async (invoice) => {
    setReceiptLoadingId(invoice.id);
    setActionError('');
    try {
      const { data: payments } = await APIClient.get(`/fees/invoices/${invoice.id}/payments`);
      if (!payments.length) {
        setActionError('No confirmed payment receipt is available for this invoice yet.');
        return;
      }
      const paymentRows = payments.map((payment) => `
        <tr>
          <td>${escapeHtml(new Date(payment.payment_date).toLocaleString())}</td>
          <td>${escapeHtml(payment.payment_method.replaceAll('_', ' '))}</td>
          <td>${escapeHtml(payment.transaction_reference ?? '—')}</td>
          <td class="amount">${escapeHtml(formatCurrency(payment.amount))}</td>
        </tr>
      `).join('');
      const receiptHtml = `<!doctype html>
        <html lang="en"><head><meta charset="utf-8"><title>Receipt ${escapeHtml(invoice.invoice_number)}</title>
        <style>
          body{font:15px Arial,sans-serif;color:#0f172a;max-width:850px;margin:48px auto;padding:0 28px}
          header{border-bottom:2px solid #4f46e5;padding-bottom:18px;margin-bottom:26px}
          h1{margin:0 0 6px;font-size:27px}p{color:#64748b;margin:4px 0}
          .details{display:grid;grid-template-columns:1fr 1fr;gap:12px;background:#f8fafc;padding:18px;border-radius:12px;margin:20px 0}
          table{width:100%;border-collapse:collapse;margin-top:24px}th,td{text-align:left;padding:12px 9px;border-bottom:1px solid #e2e8f0}
          th{font-size:11px;text-transform:uppercase;color:#64748b}.amount{text-align:right;font-weight:bold}
          .total{font-size:18px;font-weight:bold;text-align:right;margin-top:18px}
          @media print{body{margin:0 auto}}
        </style></head><body>
        <header><h1>EduCore Academy</h1><p>Payment receipt</p></header>
        <div class="details">
          <div><p>Invoice</p><strong>${escapeHtml(invoice.invoice_number)}</strong></div>
          <div><p>Student</p><strong>${escapeHtml(invoice.student_name)}</strong></div>
          <div><p>Fee item</p><strong>${escapeHtml(invoice.fee_title)}</strong></div>
          <div><p>Invoice amount</p><strong>${escapeHtml(formatCurrency(invoice.amount_due))}</strong></div>
        </div>
        <table><thead><tr><th>Payment date</th><th>Method</th><th>Reference</th><th class="amount">Amount</th></tr></thead>
        <tbody>${paymentRows}</tbody></table>
        <p class="total">Paid to date: ${escapeHtml(formatCurrency(invoice.amount_paid))}</p>
        <p>Remaining balance: ${escapeHtml(formatCurrency(invoice.balance))}</p>
        </body></html>`;
      const file = new Blob([receiptHtml], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = `receipt-${invoice.invoice_number}.html`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setActionError(apiErrorMessage(error, 'The receipt could not be downloaded. Please try again.'));
    } finally {
      setReceiptLoadingId('');
    }
  };

  const closePayment = () => {
    setSelectedInvoice(null);
    setPaymentResult(null);
    setParentPaymentConfirmed(false);
    setActionError('');
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 rounded-3xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{isParent ? 'Children’s Fees & Payments' : 'Fee Payment & Invoices'}</h1>
          <p className="text-sm text-slate-500">{isParent ? 'Review invoices for your linked children and record completed external payments.' : 'Manage student invoices, balances, and confirmed payments.'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-2 rounded-2xl bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-700">
            <ShieldCheck className="h-4 w-4" />
            <span>School fee ledger</span>
          </div>
          {canManageFees && (
            <button
              type="button"
              onClick={openCreateInvoice}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              New Invoice
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <div role="alert" className="flex items-start justify-between gap-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <span>{loadError}</span>
          <button type="button" onClick={() => loadPageData()} className="font-semibold underline">Retry</button>
        </div>
      )}
      {actionSuccess && <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm font-medium text-emerald-700">{actionSuccess}</div>}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <MetricCard
          icon={CurrencySymbol}
          currency={currency}
          iconClasses="bg-amber-500/10 text-amber-600"
          label={isParent ? 'Family Outstanding Balance' : 'Outstanding Balance'}
          value={formatCurrency(summary.outstanding_balance)}
          badge={summary.outstanding_balance > 0 ? 'Action Required' : 'All Clear'}
          badgeClasses={summary.outstanding_balance > 0 ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}
          detail={`${summary.outstanding_invoices} invoice${summary.outstanding_invoices === 1 ? '' : 's'} with a balance`}
        />
        <MetricCard
          icon={CheckCircle2}
          iconClasses="bg-emerald-500/10 text-emerald-600"
          label={isParent ? 'Paid This Year' : 'Collected This Year'}
          value={formatCurrency(summary.paid_this_year)}
          badge="Payments recorded"
          badgeClasses="bg-emerald-50 text-emerald-700"
          detail={`${summary.payments_this_year} successful payment${summary.payments_this_year === 1 ? '' : 's'} this year`}
        />
        <MetricCard
          icon={Calendar}
          iconClasses="bg-indigo-500/10 text-indigo-600"
          label="Next Invoice Due"
          value={summary.next_due_date ? formatDate(summary.next_due_date) : '—'}
          badge={summary.next_due_date ? (nextDueIsPast ? 'Past due' : 'Upcoming') : 'No due dates'}
          badgeClasses={nextDueIsPast ? 'bg-rose-50 text-rose-700' : 'bg-indigo-50 text-indigo-700'}
          detail="Based on unpaid invoices in the ledger"
        />
      </div>

      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{isParent ? 'Linked Students’ Invoices' : 'Fee Invoices & Ledger'}</h2>
            <p className="text-xs text-slate-500">{isParent ? 'Only invoices for children linked to your parent account are shown. Amounts are displayed in ' : 'Invoice balances and confirmed payment history from the database. Amounts are displayed in '}{currency}; changing this preference does not convert stored values.</p>
          </div>
          {globalSearchTerm && (
            <button
              type="button"
              onClick={() => navigate('/fees')}
              className="rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-200"
            >
              Clear search
            </button>
          )}
        </div>

        {actionError && !selectedInvoice && !isCreateOpen && (
          <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{actionError}</div>
        )}

        {canManageFees && (
          <div className="mb-5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-800">Filter fee records</h3>
                <p className="mt-1 text-xs text-slate-500">Select Academic Year, Grade, Section, and Student Name to view fee records.</p>
              </div>
              {hasFeeFilters && (
                <button type="button" onClick={() => setFeeFilters({ academicYearId: '', classId: '', sectionId: '', studentId: '' })} className="rounded-lg px-2 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50">
                  Clear filters
                </button>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <label className="min-w-0 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Academic year
                <select value={feeFilters.academicYearId} onChange={(event) => setFeeFilters({ academicYearId: event.target.value, classId: '', sectionId: '', studentId: '' })} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100">
                  <option value="">All academic years</option>
                  {feeFilterOptions.academicYears.map((academicYear) => <option key={academicYear.id} value={academicYear.id}>{academicYear.label}</option>)}
                </select>
              </label>
              <label className="min-w-0 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Grade
                <select value={feeFilters.classId} onChange={(event) => setFeeFilters((current) => ({ ...current, classId: event.target.value, sectionId: '', studentId: '' }))} disabled={!feeFilters.academicYearId || !feeFilterOptions.grades.length} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-100">
                  <option value="">All grades</option>
                  {feeFilterOptions.grades.map((grade) => <option key={grade.id} value={grade.id}>{grade.label}</option>)}
                </select>
              </label>
              <label className="min-w-0 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Section
                <select value={feeFilters.sectionId} onChange={(event) => setFeeFilters((current) => ({ ...current, sectionId: event.target.value, studentId: '' }))} disabled={!feeFilters.classId || !feeFilterOptions.sections.length} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-100">
                  <option value="">All sections</option>
                  {feeFilterOptions.sections.map((section) => <option key={section.id} value={section.id}>{section.label}</option>)}
                </select>
              </label>
              <label className="min-w-0 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Student name
                <select value={feeFilters.studentId} onChange={(event) => setFeeFilters((current) => ({ ...current, studentId: event.target.value }))} disabled={!feeFilters.sectionId || !feeFilterOptions.students.length} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-100">
                  <option value="">All students</option>
                  {feeFilterOptions.students.map((student) => <option key={student.id} value={student.id}>{student.label}</option>)}
                </select>
              </label>
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center justify-center py-16 text-sm text-slate-500">
            <span className="mr-3 h-5 w-5 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
            Loading fee records…
          </div>
        ) : (
          <>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[900px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-100 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  <th className="px-4 pb-3">Invoice ID</th>
                  <th className="px-4 pb-3">Fee Item</th>
                  <th className="px-4 pb-3">Student</th>
                  <th className="px-4 pb-3">Amount</th>
                  <th className="px-4 pb-3">Due Date</th>
                  <th className="px-4 pb-3">Status</th>
                  <th className="px-4 pb-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredInvoices.map((invoice) => (
                  <tr key={invoice.id} className="transition-colors hover:bg-slate-50/80">
                    <td className="px-4 py-4 font-bold text-indigo-600">{invoice.invoice_number}</td>
                    <td className="px-4 py-4 font-semibold text-slate-800">{invoice.fee_title}</td>
                    <td className="px-4 py-4 text-slate-600">
                      {invoice.student_name}
                      <span className="ml-1 text-xs text-slate-400">({invoice.grade})</span>
                    </td>
                    <td className="px-4 py-4 font-bold text-slate-900">
                      {formatCurrency(invoice.amount_due)}
                      {Number(invoice.amount_paid) > 0 && Number(invoice.balance) > 0 && (
                        <span className="mt-1 block text-xs font-normal text-slate-500">
                          {formatCurrency(invoice.balance)} remaining
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4 text-xs text-slate-500">{formatDate(invoice.due_date)}</td>
                    <td className="px-4 py-4">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${invoiceStatusClasses(invoice.status)}`}>
                        {invoice.status === 'PAID' ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
                        {displayStatus(invoice.status)}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-2">
                        {(canManageFees || isParent) && Number(invoice.balance) > 0 && !['WAIVED', 'CANCELLED'].includes(invoice.status) && (
                          <button
                            type="button"
                            onClick={() => openPayment(invoice)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700"
                          >
                            <span>{isParent ? 'Pay Now' : 'Record Payment'}</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {Number(invoice.amount_paid) > 0 && (
                          <button
                            type="button"
                            disabled={receiptLoadingId === invoice.id}
                            onClick={() => handleDownloadReceipt(invoice)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 disabled:cursor-wait disabled:opacity-60"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>{receiptLoadingId === invoice.id ? 'Preparing…' : 'Receipt'}</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredInvoices.length === 0 && (
                  <tr>
                    <td colSpan="7" className="px-4 py-16 text-center">
                      {awaitingFeeSelection ? (
                        <p className="text-sm text-slate-500">Select Academic Year, Grade, Section, and Student Name to view fee records.</p>
                      ) : globalSearchTerm ? (
                        <p className="text-sm text-slate-500">No invoices match “{globalSearchTerm}”.</p>
                      ) : (
                        <div className="mx-auto max-w-md">
                          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                            <Receipt className="h-6 w-6" />
                          </div>
                          <p className="font-semibold text-slate-800">No fee invoices yet</p>
                      <p className="mt-1 text-sm text-slate-500">{isParent ? 'There are no fee invoices for your linked children.' : 'Create an invoice for a class to start the fee ledger.'}</p>
                          {canManageFees && (
                            <button type="button" onClick={openCreateInvoice} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700">
                              <Plus className="h-4 w-4" /> Create Invoice
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="space-y-3 sm:hidden">
              {filteredInvoices.map((invoice) => (
                <article key={invoice.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-all font-bold text-indigo-600">{invoice.invoice_number}</p>
                      <p className="mt-1 break-words text-sm font-semibold text-slate-800">{invoice.fee_title}</p>
                    </div>
                    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${invoiceStatusClasses(invoice.status)}`}>
                      {invoice.status === 'PAID' ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
                      {displayStatus(invoice.status)}
                    </span>
                  </div>
                  <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                    <div className="col-span-2"><dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">Student</dt><dd className="mt-1 break-words font-medium text-slate-800">{invoice.student_name} <span className="text-slate-500">({invoice.grade})</span></dd></div>
                    <div><dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">Amount</dt><dd className="mt-1 font-bold text-slate-900">{formatCurrency(invoice.amount_due)}</dd></div>
                    <div><dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">Due date</dt><dd className="mt-1 text-slate-700">{formatDate(invoice.due_date)}</dd></div>
                    {Number(invoice.amount_paid) > 0 && Number(invoice.balance) > 0 && <div className="col-span-2"><dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">Remaining balance</dt><dd className="mt-1 font-semibold text-slate-800">{formatCurrency(invoice.balance)}</dd></div>}
                  </dl>
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-200 pt-4">
                    {(canManageFees || isParent) && Number(invoice.balance) > 0 && !['WAIVED', 'CANCELLED'].includes(invoice.status) && (
                      <button type="button" onClick={() => openPayment(invoice)} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2.5 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700"><span>{isParent ? 'Pay Now' : 'Record Payment'}</span><ArrowRight className="h-3.5 w-3.5" /></button>
                    )}
                    {Number(invoice.amount_paid) > 0 && (
                      <button type="button" disabled={receiptLoadingId === invoice.id} onClick={() => handleDownloadReceipt(invoice)} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-100 disabled:cursor-wait disabled:opacity-60"><Download className="h-3.5 w-3.5" /><span>{receiptLoadingId === invoice.id ? 'Preparing…' : 'Receipt'}</span></button>
                    )}
                  </div>
                </article>
              ))}
              {!filteredInvoices.length && (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-5 py-12 text-center">
                  <Receipt className="mx-auto h-8 w-8 text-indigo-500" />
                  <p className="mt-3 font-semibold text-slate-800">{awaitingFeeSelection ? 'Choose fee record filters' : globalSearchTerm ? 'No invoices match this search.' : 'No fee invoices yet'}</p>
                  <p className="mt-1 text-sm text-slate-500">{awaitingFeeSelection ? 'Select Academic Year, Grade, Section, and Student Name to view fee records.' : globalSearchTerm ? 'Clear the search to view all invoices.' : isParent ? 'There are no fee invoices for your linked children.' : 'Create an invoice for a class to start the fee ledger.'}</p>
                </div>
              )}
          </div>
          </>
        )}
      </section>

      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <section role="dialog" aria-modal="true" aria-labelledby="create-invoice-title" className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-slate-100 bg-white p-6 shadow-2xl sm:p-8">
            <div className="mb-6 flex items-start justify-between gap-4">
              <div>
                <h2 id="create-invoice-title" className="text-xl font-bold text-slate-900">Create Fee Invoice</h2>
                <p className="mt-1 text-sm text-slate-500">This invoice will be applied to every active student in the selected class.</p>
              </div>
              <button type="button" aria-label="Close" onClick={() => setIsCreateOpen(false)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateInvoice} className="space-y-4">
              {actionError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{actionError}</div>}
              <FormField label="Class">
                <select required value={invoiceForm.class_id} onChange={(event) => setInvoiceForm((current) => ({ ...current, class_id: event.target.value }))} className={inputClasses}>
                  <option value="">Select a class</option>
                  {classes.map((classItem) => (
                    <option key={classItem.class_id} value={classItem.class_id}>{classItem.class_name} — {classItem.student_count} student{classItem.student_count === 1 ? '' : 's'} ({classItem.academic_year})</option>
                  ))}
                </select>
                {classes.length === 0 && <p className="mt-1 text-xs text-amber-700">No classes with active student enrollments are available for invoicing.</p>}
              </FormField>
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-600" id="fee-items-label">Fee items</label>
                <FeeItemMultiSelect
                  items={feeItems}
                  selected={invoiceForm.fee_items}
                  onChange={(selected) => setInvoiceForm((current) => ({ ...current, fee_items: selected }))}
                />
                <p className="mt-1.5 text-xs font-normal normal-case tracking-normal text-slate-500">Select one or more items. The amount and due date apply to each selected item.</p>
              </div>
              <FormField label="Description (optional)">
                <textarea rows="2" maxLength="500" value={invoiceForm.description} onChange={(event) => setInvoiceForm((current) => ({ ...current, description: event.target.value }))} className={inputClasses} placeholder="Additional details for the fee" />
              </FormField>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField label={`Amount (${currency})`}>
                  <input required type="number" min="0.01" step="0.01" value={invoiceForm.amount} onChange={(event) => setInvoiceForm((current) => ({ ...current, amount: event.target.value }))} className={inputClasses} placeholder="0.00" />
                </FormField>
                <FormField label="Due date">
                  <input required type="date" value={invoiceForm.due_date} onChange={(event) => setInvoiceForm((current) => ({ ...current, due_date: event.target.value }))} className={inputClasses} />
                </FormField>
              </div>
              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setIsCreateOpen(false)} className="w-1/2 rounded-xl bg-slate-100 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-200">Cancel</button>
                <button type="submit" disabled={isCreating || classes.length === 0 || invoiceForm.fee_items.length === 0} className="inline-flex w-1/2 items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60">
                  {isCreating ? 'Creating…' : <><Plus className="h-4 w-4" /> Create Invoice</>}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {selectedInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <section role="dialog" aria-modal="true" aria-labelledby="record-payment-title" className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-slate-100 bg-white p-6 shadow-2xl sm:p-8">
            {paymentResult ? (
              <div className="py-7 text-center">
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                  <Check className="h-8 w-8" />
                </div>
                <h2 className="text-2xl font-bold text-slate-900">Payment Recorded</h2>
                <p className="mt-2 text-sm text-slate-500">{isParent ? 'The payment is now reflected in this child’s balance and the school fee ledger.' : 'The payment has been saved to the fee ledger.'}</p>
                <div className="mx-auto mt-5 max-w-sm rounded-2xl bg-slate-50 p-4 text-left text-sm">
                  <div className="flex justify-between gap-3"><span className="text-slate-500">Amount</span><strong>{formatCurrency(paymentResult.amount)}</strong></div>
                  <div className="mt-2 flex justify-between gap-3"><span className="text-slate-500">Method</span><strong>{paymentResult.payment_method.replaceAll('_', ' ')}</strong></div>
                  <div className="mt-2 flex justify-between gap-3"><span className="text-slate-500">Receipt reference</span><strong className="break-all text-right font-mono text-xs">{paymentResult.transaction_reference}</strong></div>
                </div>
                <button type="button" onClick={closePayment} className="mt-6 w-full rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white hover:bg-indigo-700">Done</button>
              </div>
            ) : (
              <>
                <div className="mb-6 flex items-start justify-between gap-4">
                  <div>
                    <h2 id="record-payment-title" className="text-xl font-bold text-slate-900">{isParent ? 'Pay Child’s Fee' : 'Record Payment'}</h2>
                    <p className="mt-1 text-xs text-slate-500">Invoice {selectedInvoice.invoice_number}</p>
                  </div>
                  <button type="button" aria-label="Close" onClick={closePayment} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
                  {isParent
                    ? 'This local application has no bank/card payment gateway. First complete the transfer in your bank or UPI app, then enter its reference below. Submitting records your confirmation in the school ledger; it cannot verify or move money.'
                    : 'Record a payment that has already been received and confirmed. This local ledger does not charge cards or collect card credentials.'}
                </div>
                <div className="mb-5 rounded-2xl bg-indigo-50/70 p-4 text-sm">
                  <div className="flex justify-between gap-3"><span className="text-slate-500">Student</span><strong className="text-right">{selectedInvoice.student_name}</strong></div>
                  <div className="mt-2 flex justify-between gap-3"><span className="text-slate-500">Fee item</span><strong className="text-right">{selectedInvoice.fee_title}</strong></div>
                  <div className="mt-2 flex justify-between gap-3"><span className="text-slate-500">Remaining balance</span><strong>{formatCurrency(selectedInvoice.balance)}</strong></div>
                </div>
                <form onSubmit={handleRecordPayment} className="space-y-4">
                  {actionError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{actionError}</div>}
                  <FormField label={`Payment amount (${currency})`}>
                    <input required type="number" min="0.01" max={Number(selectedInvoice.balance)} step="0.01" value={paymentForm.amount} onChange={(event) => setPaymentForm((current) => ({ ...current, amount: event.target.value }))} className={inputClasses} />
                  </FormField>
                  <FormField label="Payment method">
                    <select value={paymentForm.payment_method} onChange={(event) => setPaymentForm((current) => ({ ...current, payment_method: event.target.value }))} className={inputClasses}>
                      {isParent ? (
                        <>
                          <option value="UPI">UPI (external)</option>
                          <option value="BANK_TRANSFER">Bank transfer (external)</option>
                          <option value="CARD">Card (external)</option>
                          <option value="ONLINE">Other online transfer</option>
                        </>
                      ) : (
                        <>
                          <option value="CASH">Cash</option>
                          <option value="CARD">Card (processed externally)</option>
                          <option value="UPI">UPI (processed externally)</option>
                          <option value="BANK_TRANSFER">Bank transfer</option>
                          <option value="CHEQUE">Cheque</option>
                          <option value="OTHER">Other</option>
                        </>
                      )}
                    </select>
                  </FormField>
                  <FormField label="Receipt reference">
                    <input
                      required={isParent}
                      readOnly={!isParent}
                      minLength={isParent ? 3 : undefined}
                      maxLength="100"
                      value={paymentForm.transaction_reference}
                      onChange={(event) => setPaymentForm((current) => ({ ...current, transaction_reference: event.target.value }))}
                      placeholder={isParent ? 'Enter reference from your bank or UPI app' : ''}
                      className={`${inputClasses} font-mono text-xs`}
                    />
                  </FormField>
                  {isParent && (
                    <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
                      <input
                        type="checkbox"
                        required
                        checked={parentPaymentConfirmed}
                        onChange={(event) => setParentPaymentConfirmed(event.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
                      />
                      <span>I confirm the external payment has already completed. I understand this portal records my confirmation but does not process or verify the transfer.</span>
                    </label>
                  )}
                  <div className="flex gap-3 pt-1">
                    <button type="button" onClick={closePayment} className="w-1/2 rounded-xl bg-slate-100 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-200">Cancel</button>
                    <button type="submit" disabled={isRecordingPayment} className="inline-flex w-1/2 items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-60">
                      {isRecordingPayment ? 'Saving…' : <><CreditCard className="h-4 w-4" /> {isParent ? 'Confirm External Payment' : 'Record Payment'}</>}
                    </button>
                  </div>
                </form>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function MetricCard({ icon: Icon, iconClasses, label, value, badge, badgeClasses, detail, currency }) {
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
      <div className="mb-5 flex items-center justify-between gap-3">
        <div className={`flex h-12 w-12 items-center justify-center rounded-2xl ${iconClasses}`}>
          <Icon className="h-6 w-6" currency={currency} />
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${badgeClasses}`}>{badge}</span>
      </div>
      <p className="mb-1 text-sm font-medium text-slate-500">{label}</p>
      <p className="text-3xl font-bold text-slate-900">{value}</p>
      <p className="mt-2 text-xs text-slate-400">{detail}</p>
    </section>
  );
}

function FormField({ label, children }) {
  return (
    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
      <span className="mb-2 block">{label}</span>
      {children}
    </label>
  );
}

function FeeItemMultiSelect({ items, selected, onChange }) {
  const rootRef = useRef(null);
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [newItemName, setNewItemName] = useState('');
  const [customItems, setCustomItems] = useState([]);
  const allItems = [...items, ...customItems].filter((item, index, collection) => (
    collection.findIndex((candidate) => candidate.name.toLowerCase() === item.name.toLowerCase()) === index
  ));
  const visibleItems = allItems.filter((item) => item.name.toLowerCase().includes(search.trim().toLowerCase()));

  useEffect(() => {
    if (!isOpen) return undefined;
    const closeOnOutsideClick = (event) => {
      if (!rootRef.current?.contains(event.target)) setIsOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isOpen]);

  const toggleItem = (name) => {
    onChange(selected.includes(name)
      ? selected.filter((item) => item !== name)
      : [...selected, name]);
  };

  const addItem = () => {
    const name = newItemName.trim();
    if (name.length < 2 || name.length > 100) return;
    const existingItem = allItems.find((item) => item.name.toLowerCase() === name.toLowerCase());
    const selectedName = existingItem?.name ?? name;
    if (!existingItem) setCustomItems((current) => [...current, { id: `custom-${name.toLowerCase()}`, name }]);
    if (!selected.includes(selectedName)) onChange([...selected, selectedName]);
    setNewItemName('');
    setSearch('');
    setIsOpen(true);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-labelledby="fee-items-label"
        onClick={() => setIsOpen((open) => !open)}
        className={`${inputClasses} flex items-center justify-between gap-3 text-left`}
      >
        <span className={selected.length ? 'truncate text-slate-800' : 'text-slate-400'}>
          {selected.length ? `${selected.length} fee item${selected.length === 1 ? '' : 's'} selected` : 'Select fee items'}
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>
      {selected.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {selected.map((name) => (
            <span key={name} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium normal-case tracking-normal text-indigo-700">
              {name}
              <button type="button" aria-label={`Remove ${name}`} onClick={() => toggleItem(name)} className="rounded-full hover:bg-indigo-100">
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      {isOpen && (
        <div className="absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="border-b border-slate-100 p-3">
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/10"
              placeholder="Search fee items..."
              aria-label="Search fee items"
            />
          </div>
          <div role="group" aria-label="Available fee items" className="max-h-44 overflow-y-auto p-2">
            {visibleItems.map((item) => (
              <label key={item.id ?? item.name} className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium normal-case tracking-normal text-slate-700 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={selected.includes(item.name)}
                  onChange={() => toggleItem(item.name)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
                />
                <span>{item.name}</span>
              </label>
            ))}
            {visibleItems.length === 0 && (
              <p className="px-3 py-4 text-center text-xs font-normal normal-case tracking-normal text-slate-500">
                {allItems.length ? 'No fee items match your search.' : 'No saved fee items yet. Add one below.'}
              </p>
            )}
          </div>
          <div className="border-t border-slate-100 bg-slate-50 p-3">
            <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Add a fee item</label>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={100}
                value={newItemName}
                onChange={(event) => setNewItemName(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addItem(); } }}
                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal outline-none focus:border-indigo-500"
                placeholder="e.g. Tuition Fee"
                aria-label="New fee item name"
              />
              <button type="button" disabled={newItemName.trim().length < 2} onClick={addItem} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
                Add
              </button>
            </div>
            <p className="mt-1.5 text-[11px] font-normal normal-case tracking-normal text-slate-500">New items are saved when you create the invoice.</p>
          </div>
        </div>
      )}
    </div>
  );
}
