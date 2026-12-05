import { useState } from 'react';
import { calculatePayroll, createExamplePayrollModel, loadPayrollEstimate, PAYROLL_ESTIMATE_STORAGE_KEY } from '../utils/payrollEstimate';
import {
  BookOpen,
  Building2,
  Check,
  CircleHelp,
  GraduationCap,
  Plus,
  Save,
  ShieldCheck,
  UsersRound,
  X,
} from 'lucide-react';

const numberFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const ratioFormatter = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const rateFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 });

const fieldClasses = 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15';

function asNumber(value) {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) && numericValue > 0 ? numericValue : 0;
}

function formatNumber(value) {
  return numberFormatter.format(Math.max(0, Math.round(Number(value) || 0)));
}

function formatCurrency(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return `₹${formatNumber(value)}`;
}

function formatPercent(value) {
  return `${ratioFormatter.format(Number(value) || 0)}%`;
}

function NumericField({ label, value, onChange, step = '1', min = '0', className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="sr-only">{label}</span>
      <input
        type="number"
        min={min}
        step={step}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        className={fieldClasses}
      />
    </label>
  );
}

function MetricCard({ label, value, detail, icon: Icon }) {
  return (
    <article className="min-h-32 rounded-2xl border border-slate-200 border-l-4 border-l-slate-300 bg-white p-4 sm:p-5">
      <div className="flex items-center gap-2 text-sm text-slate-500">
        {Icon && <Icon className="h-4 w-4 shrink-0 text-indigo-600" />}
        <span>{label}</span>
      </div>
      <p className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">{value}</p>
      {detail && <p className="mt-1 text-xs text-slate-500">{detail}</p>}
    </article>
  );
}

export default function StaffPayrollDetails() {
  const [initial] = useState(loadPayrollEstimate);
  const [model, setModel] = useState(() => initial.model);
  const [isSaved, setIsSaved] = useState(initial.saved);
  const [isDirty, setIsDirty] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const payroll = calculatePayroll(model);
  const generatedDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());

  const updateSetting = (field, value) => {
    setModel((current) => ({ ...current, [field]: value }));
    setIsDirty(true);
    setSaveMessage('');
  };

  const updateRole = (id, field, value) => {
    setModel((current) => ({
      ...current,
      roles: current.roles.map((role) => role.id === id ? { ...role, [field]: value } : role),
    }));
    setIsDirty(true);
    setSaveMessage('');
  };

  const addRole = () => {
    const id = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `role-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    setModel((current) => ({
      ...current,
      roles: [...current.roles, {
        id,
        name: 'New staff role',
        teaching: false,
        people: 1,
        basicPay: 0,
        allowance: 0,
        deductionRate: 0,
        employerRate: 0,
      }],
    }));
    setIsDirty(true);
    setSaveMessage('');
  };

  const removeRole = (id) => {
    setModel((current) => ({ ...current, roles: current.roles.filter((role) => role.id !== id) }));
    setIsDirty(true);
    setSaveMessage('');
  };

  const saveOnDevice = () => {
    try {
      window.localStorage.setItem(PAYROLL_ESTIMATE_STORAGE_KEY, JSON.stringify(model));
      setIsSaved(true);
      setIsDirty(false);
      setSaveMessage('Saved on this device.');
    } catch {
      setIsSaved(false);
      setSaveMessage('This browser could not save the estimate. Check its local storage settings and try again.');
    }
  };

  const resetToExamples = () => {
    setModel(createExamplePayrollModel());
    setIsDirty(false);
    setIsSaved(false);
    setSaveMessage('');
    try {
      window.localStorage.removeItem(PAYROLL_ESTIMATE_STORAGE_KEY);
    } catch {
      setSaveMessage('Example values restored, but the saved copy could not be removed from this browser.');
    }
  };

  const scenarios = [
    { label: 'Current', increase: 0 },
    { label: `A: +${rateFormatter.format(asNumber(model.scenarioA))}%`, increase: asNumber(model.scenarioA) },
    { label: `B: +${rateFormatter.format(asNumber(model.scenarioB))}%`, increase: asNumber(model.scenarioB) },
  ].map((scenario) => {
    const annualCost = payroll.annualCost * (1 + scenario.increase / 100);
    return {
      ...scenario,
      annualCost,
      perStudent: payroll.students ? annualCost / payroll.students : null,
      change: annualCost - payroll.annualCost,
    };
  });

  const metricCards = [
    {
      label: 'Monthly payroll (gross)',
      value: formatCurrency(payroll.monthlyGross),
      detail: `${formatNumber(payroll.staff)} people`,
      icon: UsersRound,
    },
    {
      label: 'Monthly cost to school',
      value: formatCurrency(payroll.monthlyCost),
      detail: 'Gross pay + employer contributions',
      icon: Building2,
    },
    {
      label: 'Annual staff budget',
      value: formatCurrency(payroll.annualCost),
      detail: `${formatNumber(payroll.salaryMonths)} salary months`,
      icon: ShieldCheck,
    },
    {
      label: 'Staff cost per student per year',
      value: formatCurrency(payroll.costPerStudent),
      detail: payroll.students ? `${formatNumber(payroll.students)} students enrolled` : 'Enter student enrollment',
      icon: GraduationCap,
    },
    {
      label: 'Students per teacher',
      value: payroll.studentsPerTeacher === null ? '—' : ratioFormatter.format(payroll.studentsPerTeacher),
      detail: `${formatNumber(payroll.teachingStaff)} teaching staff`,
      icon: BookOpen,
    },
    {
      label: 'Teacher cost per student per year',
      value: formatCurrency(payroll.teacherCostPerStudent),
      detail: 'Teaching roles only',
      icon: GraduationCap,
    },
  ];

  return (
    <div className="mx-auto grid max-w-[1800px] items-start gap-5 xl:grid-cols-[minmax(390px,0.9fr)_minmax(0,1.9fr)]">
      <aside className="space-y-5">
        <div className="flex justify-end">
          <button type="button" onClick={resetToExamples} className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">
            Reset
          </button>
        </div>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          {isDirty ? (
            <div role="status" className="mb-5 rounded-xl border border-amber-500 bg-white px-4 py-3 text-sm font-semibold text-amber-800">Unsaved changes. Save on this device to keep them in this browser.</div>
          ) : saveMessage ? (
            <div role={isSaved ? 'status' : 'alert'} className={`mb-5 rounded-xl border px-4 py-3 text-sm font-semibold ${isSaved ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-700'}`}>{saveMessage}</div>
          ) : isSaved ? (
            <div role="status" className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">Saved values loaded from this device.</div>
          ) : (
            <div role="note" className="mb-5 rounded-xl border border-amber-500 bg-white px-4 py-3 text-sm font-semibold text-amber-800">These are example values. Replace them with your own numbers.</div>
          )}
          <h2 className="text-lg font-extrabold text-slate-900">Staff and pay</h2>
          <h3 className="mt-3 text-sm font-bold text-slate-800">Staff by role</h3>
          <p className="mt-1 text-sm leading-6 text-slate-600">Monthly amounts per person. Enter your own deduction and employer rates; this estimate does not calculate statutory amounts.</p>

          <div className="mt-4 overflow-x-auto rounded-xl border border-slate-100">
            <table className="w-full min-w-[1040px] text-left">
              <thead className="bg-slate-50 text-[11px] font-bold text-slate-700">
                <tr>
                  <th scope="col" className="px-2 py-3">Role</th>
                  <th scope="col" className="px-2 py-3">Teaching (Y/N)</th>
                  <th scope="col" className="px-2 py-3">People</th>
                  <th scope="col" className="px-2 py-3">Basic pay (₹)</th>
                  <th scope="col" className="px-2 py-3">Allowance (₹)</th>
                  <th scope="col" className="px-2 py-3">Deduction (%)</th>
                  <th scope="col" className="px-2 py-3">Employer (%)</th>
                  <th scope="col" className="px-2 py-3"><span className="sr-only">Remove role</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {model.roles.map((role) => (
                  <tr key={role.id}>
                    <td className="min-w-36 px-2 py-2">
                      <input
                        type="text"
                        maxLength={100}
                        value={role.name}
                        onChange={(event) => updateRole(role.id, 'name', event.target.value)}
                        aria-label={`${role.name || 'Staff'} role name`}
                        className={`${fieldClasses} min-w-32`}
                      />
                    </td>
                    <td className="w-28 px-2 py-2">
                      <select value={role.teaching ? 'yes' : 'no'} onChange={(event) => updateRole(role.id, 'teaching', event.target.value === 'yes')} aria-label={`${role.name || 'Role'} is teaching staff`} className={fieldClasses}>
                        <option value="yes">Y</option>
                        <option value="no">N</option>
                      </select>
                    </td>
                    <td className="w-24 px-2 py-2"><NumericField label={`${role.name || 'Role'} people`} value={role.people} onChange={(value) => updateRole(role.id, 'people', value)} /></td>
                    <td className="w-32 px-2 py-2"><NumericField label={`${role.name || 'Role'} basic pay in rupees`} value={role.basicPay} onChange={(value) => updateRole(role.id, 'basicPay', value)} step="100" /></td>
                    <td className="w-32 px-2 py-2"><NumericField label={`${role.name || 'Role'} allowance in rupees`} value={role.allowance} onChange={(value) => updateRole(role.id, 'allowance', value)} step="100" /></td>
                    <td className="w-28 px-2 py-2"><NumericField label={`${role.name || 'Role'} employee deduction percent`} value={role.deductionRate} onChange={(value) => updateRole(role.id, 'deductionRate', value)} step="0.1" /></td>
                    <td className="w-28 px-2 py-2"><NumericField label={`${role.name || 'Role'} employer contribution percent`} value={role.employerRate} onChange={(value) => updateRole(role.id, 'employerRate', value)} step="0.1" /></td>
                    <td className="w-12 px-2 py-2">
                      <button type="button" onClick={() => removeRole(role.id)} aria-label={`Remove ${role.name || 'staff role'}`} className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"><X className="h-4 w-4" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-400">Scroll horizontally to edit allowances and contribution rates.</p>
          <button type="button" onClick={addRole} className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"><Plus className="h-4 w-4" /> Add staff role</button>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-lg font-extrabold text-slate-900">School and scenarios</h2>
          <div className="mt-4 space-y-4">
            <NumericSetting label="Students enrolled" hint="students" value={model.students} onChange={(value) => updateSetting('students', value)} />
            <NumericSetting label="Salary months per year" hint="months" value={model.salaryMonths} onChange={(value) => updateSetting('salaryMonths', value)} />
            <NumericSetting label="Scenario A: increment" hint="%" step="0.1" value={model.scenarioA} onChange={(value) => updateSetting('scenarioA', value)} />
            <NumericSetting label="Scenario B: increment" hint="%" step="0.1" value={model.scenarioB} onChange={(value) => updateSetting('scenarioB', value)} />
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button type="button" onClick={saveOnDevice} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 transition hover:bg-slate-50">
              {isSaved && !isDirty ? <Check className="h-4 w-4 text-emerald-600" /> : <Save className="h-4 w-4" />}
              Save on this device
            </button>
            <p className="flex items-center gap-1.5 text-xs text-slate-500"><ShieldCheck className="h-4 w-4 shrink-0" />Payroll inputs are stored locally when you save.</p>
          </div>
          {saveMessage && isDirty && <p role="alert" className="mt-3 text-sm text-rose-700">{saveMessage}</p>}
        </section>
      </aside>

      <section className="min-w-0 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7 lg:p-9">
        <header className="border-b border-slate-200 pb-5">
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">School Payroll and Staff Cost Estimate</h1>
          <p className="mt-2 text-base text-slate-600">{formatNumber(payroll.staff)} staff · {formatNumber(payroll.students)} students</p>
          <p className="mt-1 text-sm text-slate-500">{generatedDate} · Planning estimate based on the rates you enter</p>
        </header>

        <section aria-label="Payroll cost summary" className="mt-6 grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
          {metricCards.map((card) => <MetricCard key={card.label} {...card} />)}
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-extrabold text-slate-900">Cost by role (monthly)</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[780px] text-right text-sm">
              <thead className="bg-slate-50 text-slate-800">
                <tr>
                  <th scope="col" className="px-3 py-3 text-left font-bold">Role</th>
                  <th scope="col" className="px-3 py-3 font-bold">People</th>
                  <th scope="col" className="px-3 py-3 font-bold">Gross each</th>
                  <th scope="col" className="px-3 py-3 font-bold">Take-home each</th>
                  <th scope="col" className="px-3 py-3 font-bold">Cost each</th>
                  <th scope="col" className="px-3 py-3 font-bold">Total cost</th>
                  <th scope="col" className="px-3 py-3 font-bold">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-700">
                {payroll.rows.map((row) => (
                  <tr key={row.id}>
                    <th scope="row" className="px-3 py-3 text-left font-medium text-slate-800">{row.name || 'Staff role'}</th>
                    <td className="px-3 py-3">{formatNumber(row.people)}</td>
                    <td className="px-3 py-3">{formatCurrency(row.grossEach)}</td>
                    <td className="px-3 py-3">{formatCurrency(row.takeHomeEach)}</td>
                    <td className="px-3 py-3">{formatCurrency(row.costEach)}</td>
                    <td className="px-3 py-3 font-medium">{formatCurrency(row.monthlyCost)}</td>
                    <td className="px-3 py-3">{formatPercent(payroll.monthlyCost ? row.monthlyCost / payroll.monthlyCost * 100 : 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-extrabold text-slate-900">Scenario comparison (annual)</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-right text-sm">
              <thead className="bg-slate-50 text-slate-800">
                <tr>
                  <th scope="col" className="px-3 py-3 text-left font-bold">Scenario</th>
                  <th scope="col" className="px-3 py-3 font-bold">Annual cost</th>
                  <th scope="col" className="px-3 py-3 font-bold">Per student</th>
                  <th scope="col" className="px-3 py-3 font-bold">Change</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-700">
                {scenarios.map((scenario) => (
                  <tr key={scenario.label}>
                    <th scope="row" className="px-3 py-3 text-left font-medium text-slate-800">{scenario.label}</th>
                    <td className="px-3 py-3">{formatCurrency(scenario.annualCost)}</td>
                    <td className="px-3 py-3">{formatCurrency(scenario.perStudent)}</td>
                    <td className="px-3 py-3">{formatCurrency(scenario.change)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mt-8 border-b border-slate-200 pb-6">
          <h2 className="text-lg font-extrabold text-slate-900">Monthly take-home paid out</h2>
          <p className="mt-3 flex items-start gap-2 text-base text-slate-700">
            <span aria-hidden="true" className="mt-1">•</span>
            <span>{formatCurrency(payroll.monthlyTakeHome)} after the employee deductions you entered.</span>
          </p>
        </section>

        <section className="pt-5">
          <h2 className="text-sm font-extrabold text-slate-900">Assumptions</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-6 text-slate-600">
            <li>Deduction and employer rates apply to basic pay only, as entered.</li>
            <li>Scenario increments apply evenly to pay and employer contributions.</li>
            <li>Statutory deductions such as PF, ESI, professional tax, and TDS depend on current rules and thresholds; this estimate does not calculate them.</li>
          </ul>
          <p className="mt-3 text-sm leading-6 text-slate-600">Planning estimates are based on the numbers entered. Check them against your school accounts and current rules before making decisions.</p>
          <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-slate-500"><CircleHelp className="mt-0.5 h-4 w-4 shrink-0" />Saving keeps a copy in this browser on this device. It does not send the calculator inputs to the school API.</p>
        </section>

      </section>
    </div>
  );
}

function NumericSetting({ label, hint, value, onChange, step = '1' }) {
  return (
    <label className="block text-sm font-medium text-slate-700">
      <span className="mb-1.5 block">{label} <span className="font-normal text-slate-500">({hint})</span></span>
      <input type="number" min="0" step={step} value={value} onChange={(event) => onChange(event.target.value)} className={fieldClasses} />
    </label>
  );
}
