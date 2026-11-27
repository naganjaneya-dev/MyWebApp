import { useEffect, useMemo, useState } from 'react';
import APIClient from '../api/client';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  CreditCard,
  Receipt,
  Search,
  Users,
  X,
} from '../components/Icons';
import { useCurrency } from '../utils/currency';
import { openSalarySlip } from '../utils/salarySlip';

const inputClasses = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 outline-none transition focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10';
const today = new Date();
const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
const lastCompletedPayrollMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
const currentMonth = `${lastCompletedPayrollMonth.getFullYear()}-${String(lastCompletedPayrollMonth.getMonth() + 1).padStart(2, '0')}`;
const defaultStatutoryRules = {
  pf_employee_rate: 12,
  pf_employer_rate: 12,
  pf_wage_ceiling: 15000,
  esi_employee_rate: 0.75,
  esi_employer_rate: 3.25,
  esi_wage_limit: 21000,
};

const academicMonthsFor = (academicYear) => {
  if (!academicYear?.start_date || !academicYear?.end_date) return [];
  const start = new Date(`${String(academicYear.start_date).slice(0, 10)}T00:00:00`);
  const end = new Date(`${String(academicYear.end_date).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return [];

  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const finalMonth = new Date(end.getFullYear(), end.getMonth(), 1);
  const options = [];
  while (cursor <= finalMonth) {
    const value = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
    options.push({
      value,
      label: new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(cursor),
    });
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return options;
};

const formatStatus = (value) => String(value ?? '')
  .toLowerCase()
  .split('_')
  .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
  .join(' ');

const formatPaymentMethod = (value) => ({
  BANK_TRANSFER: 'Bank transfer',
  UPI: 'UPI',
  CASH: 'Cash',
  CHEQUE: 'Cheque',
  OTHER: 'Other',
}[value] ?? formatStatus(value));

const getErrorMessage = (error, fallback) => {
  const detail = error.response?.data?.detail;
  return typeof detail === 'string' ? detail : fallback;
};

const numeric = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const rounded = (value) => Math.round((numeric(value) + Number.EPSILON) * 100) / 100;
const inputValue = (value) => value === null || value === undefined ? '' : String(value);

const standardEarnings = (grossValue) => {
  const gross = numeric(grossValue);
  const basic = rounded(gross * 0.5);
  const hra = rounded(basic * 0.4);
  return {
    basic_salary: inputValue(basic),
    house_rent_allowance: inputValue(hra),
    conveyance_allowance: '0',
    special_allowance: inputValue(rounded(gross - basic - hra)),
    other_allowance: '0',
  };
};

const salaryFormFor = (employee) => {
  const fields = ['basic_salary', 'house_rent_allowance', 'conveyance_allowance', 'special_allowance', 'other_allowance'];
  const profileValue = (field) => employee[`profile_${field}`] ?? employee[field];
  const hasSavedStructure = fields.every((field) => profileValue(field) !== null && profileValue(field) !== undefined);
  return {
    monthly_salary: inputValue(profileValue('monthly_salary')),
    ...(hasSavedStructure
      ? Object.fromEntries(fields.map((field) => [field, inputValue(profileValue(field))]))
      : standardEarnings(profileValue('monthly_salary'))),
    pf_enabled: profileValue('pf_enabled') !== false,
    esi_enabled: profileValue('esi_enabled') !== false,
    professional_tax: inputValue(profileValue('professional_tax') ?? 0),
    income_tax_tds: inputValue(profileValue('income_tax_tds') ?? 0),
    other_deductions: inputValue(profileValue('other_deductions') ?? 0),
  };
};

const calculateSalary = (form, rules) => {
  const gross_earnings = rounded(form.monthly_salary);
  const basic_salary = rounded(form.basic_salary);
  const house_rent_allowance = rounded(form.house_rent_allowance);
  const conveyance_allowance = rounded(form.conveyance_allowance);
  const special_allowance = rounded(form.special_allowance);
  const other_allowance = rounded(form.other_allowance);
  const earnings_total = rounded(
    basic_salary + house_rent_allowance + conveyance_allowance + special_allowance + other_allowance,
  );
  const employee_pf = form.pf_enabled
    ? rounded(Math.min(basic_salary, numeric(rules.pf_wage_ceiling)) * numeric(rules.pf_employee_rate) / 100)
    : 0;
  const employer_pf = form.pf_enabled
    ? rounded(Math.min(basic_salary, numeric(rules.pf_wage_ceiling)) * numeric(rules.pf_employer_rate) / 100)
    : 0;
  const esi_eligible = form.esi_enabled && gross_earnings <= numeric(rules.esi_wage_limit);
  const employee_esi = esi_eligible ? rounded(gross_earnings * numeric(rules.esi_employee_rate) / 100) : 0;
  const employer_esi = esi_eligible ? rounded(gross_earnings * numeric(rules.esi_employer_rate) / 100) : 0;
  const professional_tax = rounded(form.professional_tax);
  const income_tax_tds = rounded(form.income_tax_tds);
  const other_deductions = rounded(form.other_deductions);
  const total_deductions = rounded(employee_pf + employee_esi + professional_tax + income_tax_tds + other_deductions);
  return {
    gross_earnings,
    basic_salary,
    house_rent_allowance,
    conveyance_allowance,
    special_allowance,
    other_allowance,
    earnings_total,
    earnings_difference: rounded(gross_earnings - earnings_total),
    employee_pf,
    employee_esi,
    professional_tax,
    income_tax_tds,
    other_deductions,
    total_deductions,
    net_pay: rounded(Math.max(0, gross_earnings - total_deductions)),
    employer_pf,
    employer_esi,
    employer_contributions: rounded(employer_pf + employer_esi),
    total_employer_cost: rounded(gross_earnings + employer_pf + employer_esi),
    esi_eligible,
  };
};

const AmountField = ({ label, value, onChange, hint }) => (
  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
    {label}
    <input type="number" min="0" step="0.01" required value={value} onChange={(event) => onChange(event.target.value)} className={`${inputClasses} mt-2`} />
    {hint && <span className="mt-1 block text-xs normal-case tracking-normal text-slate-400">{hint}</span>}
  </label>
);

export default function EmployeeSalaries() {
  const { formatCurrency } = useCurrency();
  const [month, setMonth] = useState(currentMonth);
  const [academicYears, setAcademicYears] = useState([]);
  const [academicYearId, setAcademicYearId] = useState('');
  const [employees, setEmployees] = useState([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [summary, setSummary] = useState(null);
  const [statutoryRules, setStatutoryRules] = useState(defaultStatutoryRules);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [payslipError, setPayslipError] = useState('');
  const [actionError, setActionError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [salaryForm, setSalaryForm] = useState(() => salaryFormFor({}));
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    payment_date: todayKey,
    payment_method: 'BANK_TRANSFER',
    transaction_reference: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const loadSalaries = async () => {
      setLoading(true);
      try {
        const { data } = await APIClient.get('/salaries/employees', { params: { month: `${month}-01` } });
        if (!active) return;
        setEmployees(data.employees ?? []);
        setSummary(data.summary ?? null);
        setStatutoryRules({ ...defaultStatutoryRules, ...(data.statutory_rules ?? {}) });
        setLoadError('');
      } catch (error) {
        if (active) setLoadError(getErrorMessage(error, 'Employee salary records could not be loaded. Check the API and try again.'));
      } finally {
        if (active) setLoading(false);
      }
    };
    loadSalaries();
    return () => { active = false; };
  }, [month, refreshKey]);

  useEffect(() => {
    let active = true;
    const loadAcademicYears = async () => {
      try {
        const { data } = await APIClient.get('/salaries/academic-years');
        if (active) setAcademicYears(data ?? []);
      } catch (error) {
        if (active) setLoadError(getErrorMessage(error, 'Academic years could not be loaded. Please retry.'));
      }
    };
    loadAcademicYears();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!academicYears.length || academicYearId) return;
    const initialYear = academicYears.find((year) => year.is_current) ?? academicYears[0];
    const availableMonths = academicMonthsFor(initialYear);
    setAcademicYearId(String(initialYear.id));
    if (availableMonths.length && !availableMonths.some((option) => option.value === month)) {
      setMonth(availableMonths[0].value);
    }
  }, [academicYearId, academicYears, month]);

  const selectedAcademicYear = useMemo(
    () => academicYears.find((year) => String(year.id) === academicYearId) ?? null,
    [academicYearId, academicYears],
  );
  const monthOptions = useMemo(() => {
    const options = academicMonthsFor(selectedAcademicYear);
    return options.length ? options : [{ value: month, label: new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(`${month}-01T00:00:00`)) }];
  }, [month, selectedAcademicYear]);
  const employeeOptions = useMemo(
    () => [...employees].sort((first, second) => String(first.employee_name).localeCompare(String(second.employee_name))),
    [employees],
  );

  const filteredEmployees = useMemo(() => {
    const term = search.trim().toLowerCase();
    return employees.filter((employee) => [
      employee.employee_name,
      employee.employee_number,
      employee.designation,
      employee.email,
    ].some((value) => String(value ?? '').toLowerCase().includes(term))
      && (!selectedEmployeeId || String(employee.teacher_id) === selectedEmployeeId));
  }, [employees, search, selectedEmployeeId]);

  const preview = useMemo(() => calculateSalary(salaryForm, statutoryRules), [salaryForm, statutoryRules]);

  const openSalaryDialog = (employee) => {
    setSalaryForm(salaryFormFor(employee));
    setActionError('');
    setDialog({ type: 'salary', employee });
  };

  const openPaymentDialog = (employee) => {
    setPaymentForm({
      amount: inputValue(employee.net_pay ?? employee.monthly_salary),
      payment_date: todayKey,
      payment_method: 'BANK_TRANSFER',
      transaction_reference: '',
      notes: '',
    });
    setActionError('');
    setDialog({ type: 'payment', employee });
  };

  const closeDialog = () => {
    if (saving) return;
    setDialog(null);
    setActionError('');
  };

  const setSalaryField = (field, value) => {
    setSalaryForm((current) => ({ ...current, [field]: value }));
  };

  const applyStandardSplit = () => {
    setSalaryForm((current) => ({ ...current, ...standardEarnings(current.monthly_salary) }));
  };

  const saveDialog = async (event) => {
    event.preventDefault();
    if (!dialog) return;
    setActionError('');
    setSuccessMessage('');
    if (dialog.type === 'salary' && Math.abs(preview.earnings_difference) > 0.009) {
      setActionError('Earning components must add up to the gross monthly salary. Use the standard split or adjust the components.');
      return;
    }
    setSaving(true);
    try {
      if (dialog.type === 'salary') {
        await APIClient.put(`/salaries/employees/${dialog.employee.teacher_id}/salary`, {
          ...salaryForm,
          monthly_salary: numeric(salaryForm.monthly_salary),
          basic_salary: numeric(salaryForm.basic_salary),
          house_rent_allowance: numeric(salaryForm.house_rent_allowance),
          conveyance_allowance: numeric(salaryForm.conveyance_allowance),
          special_allowance: numeric(salaryForm.special_allowance),
          other_allowance: numeric(salaryForm.other_allowance),
          professional_tax: numeric(salaryForm.professional_tax),
          income_tax_tds: numeric(salaryForm.income_tax_tds),
          other_deductions: numeric(salaryForm.other_deductions),
        });
        setSuccessMessage(`Salary structure saved for ${dialog.employee.employee_name}. It will apply to salary slips that have not been generated yet.`);
      } else {
        await APIClient.post('/salaries/payments', {
          teacher_id: dialog.employee.teacher_id,
          salary_month: `${month}-01`,
          ...paymentForm,
        });
        setSuccessMessage(`Salary payment recorded for ${dialog.employee.employee_name}.`);
      }
      setDialog(null);
      setRefreshKey((current) => current + 1);
    } catch (error) {
      setActionError(getErrorMessage(error, 'The salary action could not be saved. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  const viewSalarySlip = (employee) => {
    setPayslipError('');
    const opened = openSalarySlip({
      ...employee,
      salary_month: `${month}-01`,
      academic_year_name: selectedAcademicYear?.name,
      is_paid: Boolean(employee.payment_id),
    }, formatCurrency);
    if (!opened) setPayslipError('Allow pop-ups for this site to open the salary slip.');
  };

  const cards = [
    {
      label: 'Net Payroll',
      value: summary ? formatCurrency(summary.expected_payroll) : '—',
      detail: `Net pay for ${new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(`${month}-01T00:00:00`))}`,
      icon: CreditCard,
      tone: 'bg-indigo-50 text-indigo-600',
    },
    {
      label: 'Gross Earnings',
      value: summary ? formatCurrency(summary.gross_payroll) : '—',
      detail: summary ? `${summary.configured_employees} employee${summary.configured_employees === 1 ? '' : 's'} with a salary structure` : 'Loading payroll records',
      icon: Receipt,
      tone: 'bg-violet-50 text-violet-600',
    },
    {
      label: 'Paid This Month',
      value: summary ? formatCurrency(summary.paid_total) : '—',
      detail: summary ? `${summary.paid_employees} employee${summary.paid_employees === 1 ? '' : 's'} paid` : 'Loading payroll records',
      icon: CheckCircle2,
      tone: 'bg-emerald-50 text-emerald-600',
    },
    {
      label: 'Total Employer Cost',
      value: summary ? formatCurrency(summary.total_employer_cost) : '—',
      detail: summary ? `${formatCurrency(summary.employer_contributions)} employer contributions` : 'Loading payroll records',
      icon: Users,
      tone: 'bg-amber-50 text-amber-600',
    },
  ];

  return (
    <div className="space-y-7">
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700"><Receipt className="h-3.5 w-3.5" /> Back Office payroll</span>
          <h1 className="mt-3 text-2xl font-bold text-slate-900">Employee Salaries</h1>
          <p className="mt-1 text-sm text-slate-500">Set earnings, statutory deductions, and monthly employee payments.</p>
        </div>
      </section>

      {loadError && <div role="alert" className="flex items-center justify-between gap-4 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700"><span>{loadError}</span><button type="button" onClick={() => setRefreshKey((current) => current + 1)} className="shrink-0 font-semibold underline">Retry</button></div>}
      {payslipError && <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-800">{payslipError}</div>}
      {successMessage && <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm font-medium text-emerald-700">{successMessage}</div>}

      <section aria-label="Monthly payroll summary" className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <article key={card.label} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
              <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${card.tone}`}><Icon className="h-5 w-5" /></span>
              <p className="mt-4 text-sm font-medium text-slate-500">{card.label}</p>
              <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{card.value}</p>
              <p className="mt-2 text-xs text-slate-400">{card.detail}</p>
            </article>
          );
        })}
      </section>

      <section aria-label="Statutory payroll rules" className="grid gap-4 rounded-3xl border border-indigo-100 bg-indigo-50/60 p-5 text-sm text-slate-700 md:grid-cols-3">
        <div><p className="font-semibold text-indigo-900">EPF</p><p className="mt-1 text-slate-600">Employee and employer contributions use {statutoryRules.pf_employee_rate}% of basic pay, capped at {formatCurrency(statutoryRules.pf_wage_ceiling)}.</p></div>
        <div><p className="font-semibold text-indigo-900">ESI</p><p className="mt-1 text-slate-600">Employee {statutoryRules.esi_employee_rate}% and employer {statutoryRules.esi_employer_rate}% apply up to {formatCurrency(statutoryRules.esi_wage_limit)} gross monthly earnings.</p></div>
        <div><p className="font-semibold text-indigo-900">Tax deductions</p><p className="mt-1 text-slate-600">Professional Tax and TDS are entered for each employee because they depend on state and tax declarations.</p></div>
      </section>

      {summary && summary.configured_employees < summary.eligible_employees && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-800">
          Set a salary structure for {summary.eligible_employees - summary.configured_employees} active or on-leave employee{summary.eligible_employees - summary.configured_employees === 1 ? '' : 's'} to include them in the payroll total.
        </div>
      )}

      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 p-5 sm:px-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Employees</h2>
              <p className="mt-1 text-sm text-slate-500">Review gross pay, statutory deductions, net pay, and payment status.</p>
            </div>
            <label className="relative block w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, staff ID, or role" className={`${inputClasses} pl-10`} />
            </label>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <label className="block min-w-0 text-xs font-semibold uppercase tracking-wider text-slate-600">
            Academic year
            <select value={academicYearId} onChange={(event) => { const nextYearId = event.target.value; setAcademicYearId(nextYearId); const nextYear = academicYears.find((year) => String(year.id) === nextYearId); const availableMonths = academicMonthsFor(nextYear); if (availableMonths.length) setMonth(availableMonths.some((option) => option.value === month) ? month : availableMonths[0].value); setSuccessMessage(''); }} disabled={!academicYears.length} className={`${inputClasses} mt-2 disabled:cursor-not-allowed disabled:bg-slate-100`}>
              <option value="">Select academic year</option>
              {academicYears.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}
            </select>
          </label>
          <label className="block min-w-0 text-xs font-semibold uppercase tracking-wider text-slate-600">
            Payroll month
            <span className="relative mt-2 block">
              <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <select value={month} onChange={(event) => { if (!event.target.value) return; setMonth(event.target.value); setSuccessMessage(''); }} className={`${inputClasses} pl-10`}>
                {monthOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </span>
          </label>
          <label className="block min-w-0 text-xs font-semibold uppercase tracking-wider text-slate-600">
            Employee
            <select value={selectedEmployeeId} onChange={(event) => setSelectedEmployeeId(event.target.value)} className={`${inputClasses} mt-2`}>
              <option value="">All Employees</option>
              {employeeOptions.map((employee) => <option key={employee.teacher_id} value={employee.teacher_id}>{employee.employee_name}{employee.employee_number ? ` · ${employee.employee_number}` : ''}</option>)}
            </select>
          </label>
          </div>
        </div>
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[1220px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-6 py-3 font-semibold">Employee</th>
                <th className="px-6 py-3 font-semibold">Employment</th>
                <th className="px-6 py-3 font-semibold">Gross earnings</th>
                <th className="px-6 py-3 font-semibold">Net payable</th>
                <th className="px-6 py-3 font-semibold">Payment status</th>
                <th className="px-6 py-3 font-semibold">Salary slip</th>
                <th className="px-6 py-3 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredEmployees.map((employee) => {
                const hasSalary = employee.monthly_salary !== null && employee.monthly_salary !== undefined;
                const isPaid = Boolean(employee.payment_id);
                const hasSalarySlip = Boolean(employee.salary_slip_available);
                const isEligible = ['ACTIVE', 'ON_LEAVE'].includes(employee.status);
                return (
                  <tr key={employee.teacher_id} className="hover:bg-slate-50/70">
                    <td className="px-6 py-4">
                      <p className="font-semibold text-slate-900">{employee.employee_name}</p>
                      <p className="mt-1 text-xs text-slate-500">{employee.employee_number}{employee.email ? ` · ${employee.email}` : ''}</p>
                    </td>
                    <td className="px-6 py-4">
                      <p className="font-medium text-slate-700">{employee.designation || 'Employee'}</p>
                      <p className="mt-1 text-xs text-slate-500">{formatStatus(employee.status)}</p>
                    </td>
                    <td className="px-6 py-4">
                      <p className="font-semibold text-slate-900">{hasSalary ? formatCurrency(employee.gross_earnings) : 'Not set'}</p>
                      {hasSalary && <p className="mt-1 text-xs text-slate-500">Basic {formatCurrency(employee.basic_salary)} · HRA {formatCurrency(employee.house_rent_allowance)}</p>}
                      {isEligible && <button type="button" onClick={() => openSalaryDialog(employee)} className="mt-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700">{hasSalary ? 'Edit structure' : 'Set structure'}</button>}
                    </td>
                    <td className="px-6 py-4">
                      {hasSalary ? <><p className="font-semibold text-slate-900">{formatCurrency(employee.net_pay)}</p><p className="mt-1 text-xs text-slate-500">Deductions {formatCurrency(employee.total_deductions)}</p></> : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${isPaid ? 'bg-emerald-50 text-emerald-700' : isEligible && hasSalary ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'}`}>
                        {isPaid ? <CheckCircle2 className="h-3.5 w-3.5" /> : isEligible && hasSalary ? <AlertCircle className="h-3.5 w-3.5" /> : null}
                        {isPaid ? 'Paid' : !isEligible ? 'Not eligible' : hasSalary ? 'Due' : 'Salary not set'}
                      </span>
                      {isPaid && (
                        <div className="mt-1 space-y-0.5 text-xs text-slate-500">
                          <p>{formatCurrency(employee.paid_amount)} on {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(`${employee.payment_date}T00:00:00`))}</p>
                          <p>{formatPaymentMethod(employee.payment_method)}{employee.transaction_reference ? ` · Ref ${employee.transaction_reference}` : ''}</p>
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {hasSalarySlip ? (
                        <button type="button" onClick={() => viewSalarySlip(employee)} className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100">
                          <Receipt className="h-4 w-4" /> View slip
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">Available on the 25th</span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-right">
                      {isPaid ? <span className="text-xs font-medium text-slate-400">Payment recorded</span>
                        : hasSalary && isEligible ? <button type="button" onClick={() => openPaymentDialog(employee)} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-700"><CreditCard className="h-4 w-4" /> Record payment</button>
                          : !isEligible ? <span className="text-xs text-slate-400">Not eligible</span>
                            : <span className="text-xs text-slate-400">Set structure first</span>}
                    </td>
                  </tr>
                );
              })}
              {!loading && filteredEmployees.length === 0 && <tr><td colSpan="7" className="px-6 py-12 text-center text-sm text-slate-500">{employees.length ? 'No employees match this search.' : 'No employee records are available for this school yet.'}</td></tr>}
              {loading && <tr><td colSpan="7" className="px-6 py-12 text-center text-sm text-slate-500">Loading employee salary records…</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="space-y-3 p-4 sm:hidden">
          {loading && <p className="py-10 text-center text-sm text-slate-500">Loading employee salary records...</p>}
          {!loading && filteredEmployees.map((employee) => {
            const hasSalary = employee.monthly_salary !== null && employee.monthly_salary !== undefined;
            const isPaid = Boolean(employee.payment_id);
            const hasSalarySlip = Boolean(employee.salary_slip_available);
            const isEligible = ['ACTIVE', 'ON_LEAVE'].includes(employee.status);
            const paymentDetail = isPaid
              ? `${formatCurrency(employee.paid_amount)} on ${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(`${employee.payment_date}T00:00:00`))}`
              : !isEligible ? 'Not eligible for payroll'
                : hasSalary ? 'Awaiting payment' : 'Salary structure required';
            return (
              <article key={employee.teacher_id} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="break-words font-bold text-slate-900">{employee.employee_name}</h3>
                    <p className="mt-1 break-words text-xs text-slate-500">{employee.employee_number || 'Staff ID unavailable'}{employee.email ? ` - ${employee.email}` : ''}</p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${isPaid ? 'bg-emerald-50 text-emerald-700' : isEligible && hasSalary ? 'bg-amber-50 text-amber-700' : 'bg-slate-200 text-slate-600'}`}>
                    {isPaid ? 'Paid' : !isEligible ? 'Not eligible' : hasSalary ? 'Due' : 'Not set'}
                  </span>
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-3 border-y border-slate-200 py-4 text-sm">
                  <div className="min-w-0"><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Employment</dt><dd className="mt-1 break-words font-medium text-slate-800">{employee.designation || 'Employee'}<span className="block text-xs font-normal text-slate-500">{formatStatus(employee.status)}</span></dd></div>
                  <div className="min-w-0"><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Gross earnings</dt><dd className="mt-1 font-bold text-slate-900">{hasSalary ? formatCurrency(employee.gross_earnings) : 'Not set'}</dd></div>
                  <div className="min-w-0"><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Net payable</dt><dd className="mt-1 font-bold text-slate-900">{hasSalary ? formatCurrency(employee.net_pay) : 'Not set'}<span className="block text-xs font-normal text-slate-500">Deductions {hasSalary ? formatCurrency(employee.total_deductions) : '-'}</span></dd></div>
                  <div className="min-w-0"><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Payment</dt><dd className="mt-1 break-words text-xs font-medium leading-5 text-slate-700">{paymentDetail}{isPaid && <span className="block text-slate-500">{formatPaymentMethod(employee.payment_method)}{employee.transaction_reference ? ` - Ref ${employee.transaction_reference}` : ''}</span>}</dd></div>
                </dl>

                <div className="mt-4 grid gap-2">
                  {isEligible && <button type="button" onClick={() => openSalaryDialog(employee)} className="w-full rounded-xl border border-indigo-200 bg-white px-3 py-2.5 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-50">{hasSalary ? 'Edit salary structure' : 'Set salary structure'}</button>}
                  {hasSalarySlip ? (
                    <button type="button" onClick={() => viewSalarySlip(employee)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100"><Receipt className="h-4 w-4" /> View salary slip</button>
                  ) : hasSalary && isEligible ? (
                    <button type="button" onClick={() => openPaymentDialog(employee)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"><CreditCard className="h-4 w-4" /> Record payment</button>
                  ) : null}
                </div>
              </article>
            );
          })}
          {!loading && filteredEmployees.length === 0 && <p className="py-10 text-center text-sm text-slate-500">{employees.length ? 'No employees match this search.' : 'No employee records are available for this school yet.'}</p>}
        </div>
      </section>

      {dialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="salary-dialog-title" className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="salary-dialog-title" className="text-xl font-bold text-slate-900">{dialog.type === 'salary' ? 'Salary Structure' : 'Record Salary Payment'}</h2>
                <p className="mt-1 text-sm text-slate-500">{dialog.employee.employee_name} · {dialog.employee.employee_number}</p>
              </div>
              <button type="button" onClick={closeDialog} disabled={saving} aria-label="Close salary dialog" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 disabled:opacity-50"><X className="h-5 w-5" /></button>
            </div>

            {actionError && <div role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{actionError}</div>}
            <form onSubmit={saveDialog} className="mt-5 space-y-5">
              {dialog.type === 'salary' ? (
                <>
                  <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-4 text-sm text-slate-700">
                    Configure the gross monthly earnings first. The standard split uses 50% basic pay, 40% HRA of basic pay, and places the balance in special allowance. You can change the components as long as they equal gross earnings.
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <AmountField label="Gross monthly earnings" value={salaryForm.monthly_salary} onChange={(value) => setSalaryField('monthly_salary', value)} />
                    <div className="flex items-end"><button type="button" onClick={applyStandardSplit} className="w-full rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100">Apply standard split</button></div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 p-5">
                    <div className="mb-4"><h3 className="font-bold text-slate-900">Monthly earnings</h3><p className="mt-1 text-xs text-slate-500">Components must total the gross monthly earnings.</p></div>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      <AmountField label="Basic pay" value={salaryForm.basic_salary} onChange={(value) => setSalaryField('basic_salary', value)} />
                      <AmountField label="House rent allowance" value={salaryForm.house_rent_allowance} onChange={(value) => setSalaryField('house_rent_allowance', value)} />
                      <AmountField label="Conveyance allowance" value={salaryForm.conveyance_allowance} onChange={(value) => setSalaryField('conveyance_allowance', value)} />
                      <AmountField label="Special allowance" value={salaryForm.special_allowance} onChange={(value) => setSalaryField('special_allowance', value)} />
                      <AmountField label="Other allowance" value={salaryForm.other_allowance} onChange={(value) => setSalaryField('other_allowance', value)} />
                    </div>
                    <p className={`mt-4 text-sm font-semibold ${Math.abs(preview.earnings_difference) < 0.009 ? 'text-emerald-700' : 'text-rose-700'}`}>Component total: {formatCurrency(preview.earnings_total)} · Difference: {formatCurrency(preview.earnings_difference)}</p>
                  </div>

                  <div className="grid gap-5 lg:grid-cols-2">
                    <div className="rounded-2xl border border-slate-200 p-5">
                      <h3 className="font-bold text-slate-900">Statutory coverage</h3>
                      <div className="mt-4 space-y-3">
                        <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700"><input type="checkbox" checked={salaryForm.pf_enabled} onChange={(event) => setSalaryField('pf_enabled', event.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600" /><span><strong className="block text-slate-900">EPF applicable</strong>{statutoryRules.pf_employee_rate}% employee and {statutoryRules.pf_employer_rate}% employer contribution on basic pay, capped at {formatCurrency(statutoryRules.pf_wage_ceiling)}.</span></label>
                        <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700"><input type="checkbox" checked={salaryForm.esi_enabled} onChange={(event) => setSalaryField('esi_enabled', event.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600" /><span><strong className="block text-slate-900">ESI applicable</strong>Applies up to {formatCurrency(statutoryRules.esi_wage_limit)} gross earnings. {preview.esi_eligible ? 'This employee is eligible.' : 'This employee is above the wage limit.'}</span></label>
                      </div>
                    </div>
                    <div className="rounded-2xl border border-slate-200 p-5">
                      <h3 className="font-bold text-slate-900">Employee deductions</h3>
                      <div className="mt-4 grid gap-4 sm:grid-cols-2">
                        <AmountField label="Professional Tax" value={salaryForm.professional_tax} onChange={(value) => setSalaryField('professional_tax', value)} hint="State-specific" />
                        <AmountField label="Income Tax (TDS)" value={salaryForm.income_tax_tds} onChange={(value) => setSalaryField('income_tax_tds', value)} hint="Based on declarations" />
                        <AmountField label="Other deductions" value={salaryForm.other_deductions} onChange={(value) => setSalaryField('other_deductions', value)} />
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-3 rounded-2xl bg-slate-900 p-5 text-white sm:grid-cols-2 lg:grid-cols-4">
                    <div><p className="text-xs font-medium text-slate-300">Employee deductions</p><p className="mt-1 text-lg font-bold">{formatCurrency(preview.total_deductions)}</p></div>
                    <div><p className="text-xs font-medium text-slate-300">Net payable</p><p className="mt-1 text-lg font-bold">{formatCurrency(preview.net_pay)}</p></div>
                    <div><p className="text-xs font-medium text-slate-300">Employer contributions</p><p className="mt-1 text-lg font-bold">{formatCurrency(preview.employer_contributions)}</p></div>
                    <div><p className="text-xs font-medium text-slate-300">Total employer cost</p><p className="mt-1 text-lg font-bold">{formatCurrency(preview.total_employer_cost)}</p></div>
                  </div>
                </>
              ) : (
                <>
                  <div className="rounded-2xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm text-indigo-900"><strong>Calculated net pay:</strong> {formatCurrency(dialog.employee.net_pay)}. This is the default payment amount after recorded deductions.</div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">Salary month<input type="month" readOnly value={month} className={`${inputClasses} mt-2`} /></label>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">Amount paid<input type="number" min="0.01" step="0.01" required value={paymentForm.amount} onChange={(event) => setPaymentForm((current) => ({ ...current, amount: event.target.value }))} className={`${inputClasses} mt-2`} /></label>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">Payment date<input type="date" required value={paymentForm.payment_date} onChange={(event) => setPaymentForm((current) => ({ ...current, payment_date: event.target.value }))} className={`${inputClasses} mt-2`} /></label>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">Payment method<select value={paymentForm.payment_method} onChange={(event) => setPaymentForm((current) => ({ ...current, payment_method: event.target.value }))} className={`${inputClasses} mt-2`}><option value="BANK_TRANSFER">Bank transfer</option><option value="UPI">UPI</option><option value="CASH">Cash</option><option value="CHEQUE">Cheque</option><option value="OTHER">Other</option></select></label>
                  </div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">Transaction reference <span className="font-normal normal-case tracking-normal text-slate-400">(optional)</span><input maxLength="100" value={paymentForm.transaction_reference} onChange={(event) => setPaymentForm((current) => ({ ...current, transaction_reference: event.target.value }))} className={`${inputClasses} mt-2`} placeholder="Bank reference or receipt number" /></label>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">Notes <span className="font-normal normal-case tracking-normal text-slate-400">(optional)</span><textarea maxLength="500" rows="3" value={paymentForm.notes} onChange={(event) => setPaymentForm((current) => ({ ...current, notes: event.target.value }))} className={`${inputClasses} mt-2 resize-y`} placeholder="Optional payroll note" /></label>
                </>
              )}
              <div className="flex gap-3 pt-2">
                <button type="button" disabled={saving} onClick={closeDialog} className="w-1/2 rounded-xl bg-slate-100 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-60">Cancel</button>
                <button type="submit" disabled={saving} className="w-1/2 rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-60">{saving ? 'Saving…' : dialog.type === 'salary' ? 'Save structure' : 'Record payment'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
