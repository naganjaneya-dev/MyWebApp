import { useState } from 'react';
import { Check, Save } from 'lucide-react';
import {
  calculateOperationsCost,
  createExampleOperationsCostModel,
  loadOperationsCostModel,
  OPERATIONS_COST_CATEGORIES,
  SCHOOL_OPERATIONS_COST_STORAGE_KEY,
} from '../utils/schoolOperationsCost';

const numberFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const percentageFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 });
const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});
const inputClasses = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15';

function formatNumber(value) {
  return numberFormatter.format(Math.round(Number(value) || 0));
}

function formatCurrency(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return currencyFormatter.format(Math.round(Number(value)));
}

function formatPercent(value) {
  return `${percentageFormatter.format(Number(value) || 0)}%`;
}

function NumberField({ label, value, onChange, hint, step = '1', max }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      <input
        type="number"
        min="0"
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={inputClasses}
      />
      {hint && <span className="mt-1.5 block text-xs leading-5 text-slate-500">{hint}</span>}
    </label>
  );
}

function MetricCard({ label, value, detail, positive = false }) {
  return (
    <article className={`min-h-32 rounded-2xl border border-slate-200 border-l-4 bg-white p-4 sm:p-5 ${positive ? 'border-l-teal-700' : 'border-l-slate-300'}`}>
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-2 text-2xl font-extrabold tracking-tight ${positive ? 'text-teal-700' : 'text-slate-900'}`}>{value}</p>
      {detail && <p className="mt-1 text-xs leading-5 text-slate-500">{detail}</p>}
    </article>
  );
}

export default function SchoolOperationsCost() {
  const [initial] = useState(loadOperationsCostModel);
  const [model, setModel] = useState(() => initial.model);
  const [isSaved, setIsSaved] = useState(initial.saved);
  const [isDirty, setIsDirty] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const estimate = calculateOperationsCost(model);
  const generatedDate = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date());

  const updateSetting = (field, value) => {
    setModel((current) => ({ ...current, [field]: value }));
    setIsDirty(true);
    setSaveMessage('');
  };

  const updateCost = (id, value) => {
    setModel((current) => ({ ...current, costs: { ...current.costs, [id]: value } }));
    setIsDirty(true);
    setSaveMessage('');
  };

  const saveOnDevice = () => {
    try {
      window.localStorage.setItem(SCHOOL_OPERATIONS_COST_STORAGE_KEY, JSON.stringify(model));
      setIsSaved(true);
      setIsDirty(false);
      setSaveMessage('Saved on this device.');
    } catch {
      setIsSaved(false);
      setSaveMessage('This browser could not save the estimate. Check its local storage settings and try again.');
    }
  };

  const resetToExamples = () => {
    setModel(createExampleOperationsCostModel());
    setIsDirty(false);
    setIsSaved(false);
    setSaveMessage('');
    try {
      window.localStorage.removeItem(SCHOOL_OPERATIONS_COST_STORAGE_KEY);
    } catch {
      setSaveMessage('Example values restored, but the saved copy could not be removed from this browser.');
    }
  };

  const metrics = [
    { label: 'Monthly running cost', value: formatCurrency(estimate.monthlyCost) },
    { label: 'Annual budget', value: formatCurrency(estimate.annualBudget) },
    {
      label: 'Cost per student per year',
      value: formatCurrency(estimate.costPerStudent),
      detail: `${formatCurrency(estimate.monthlyCostPerStudent)} a month`,
    },
    {
      label: 'Break-even annual fee',
      value: formatCurrency(estimate.breakEvenFee),
      detail: `at ${formatPercent(estimate.collectionRate)} collection`,
      positive: true,
    },
    {
      label: 'Fee needed with your surplus',
      value: formatCurrency(estimate.feeWithSurplus),
      detail: `${formatPercent(estimate.surplusRate)} surplus`,
    },
    {
      label: 'Expected surplus this year',
      value: formatCurrency(estimate.expectedSurplus),
      positive: estimate.expectedSurplus >= 0,
    },
  ];

  return (
    <div className="mx-auto grid max-w-[1800px] items-start gap-5 xl:grid-cols-[minmax(390px,0.9fr)_minmax(0,1.9fr)]">
      <aside className="space-y-5">
        <div className="flex justify-end">
          <button type="button" onClick={resetToExamples} className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">Reset</button>
        </div>

        {isDirty ? (
          <div role="status" className="rounded-xl border border-amber-500 bg-white px-4 py-3 text-sm font-semibold text-amber-800">Unsaved changes. Save on this device to keep them in this browser.</div>
        ) : saveMessage ? (
          <div role={isSaved ? 'status' : 'alert'} className={`rounded-xl border px-4 py-3 text-sm font-semibold ${isSaved ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-700'}`}>{saveMessage}</div>
        ) : isSaved ? (
          <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">Saved values loaded from this device.</div>
        ) : (
          <div role="note" className="rounded-xl border border-amber-500 bg-white px-4 py-3 text-sm font-semibold text-amber-800">These are example values. Replace them with your own numbers.</div>
        )}

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-lg font-extrabold text-slate-900">Monthly costs</h2>
          <div className="mt-4 space-y-4">
            {OPERATIONS_COST_CATEGORIES.map(({ id, label }) => (
              <NumberField
                key={id}
                label={`${label} (₹)`}
                value={model.costs[id]}
                onChange={(value) => updateCost(id, value)}
              />
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-lg font-extrabold text-slate-900">Students and fees</h2>
          <div className="mt-4 space-y-4">
            <NumberField label="Students enrolled (students)" value={model.students} onChange={(value) => updateSetting('students', value)} />
            <NumberField label="Average annual fee per student (₹)" value={model.annualFee} onChange={(value) => updateSetting('annualFee', value)} />
            <NumberField
              label="Share of billed fee actually collected (%)"
              value={model.collectionRate}
              onChange={(value) => updateSetting('collectionRate', value)}
              max="100"
              hint="Use the share of billed fees your school expects to collect."
            />
            <NumberField
              label="Surplus you want to keep (%)"
              value={model.surplusRate}
              onChange={(value) => updateSetting('surplusRate', value)}
              hint="For building, repairs and emergencies."
            />
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-5">
            <button type="button" onClick={saveOnDevice} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 transition hover:bg-slate-50">
              {isSaved && !isDirty ? <Check className="h-4 w-4 text-emerald-600" /> : <Save className="h-4 w-4" />}
              Save on this device
            </button>
            <p className="text-xs text-slate-500">Your estimate is stored in this browser when saved.</p>
          </div>
        </section>
      </aside>

      <section className="min-w-0 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7 lg:p-9">
        <header className="border-b border-slate-200 pb-5">
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">School Operations Cost and Break-even</h1>
          <p className="mt-2 text-base text-slate-600">{formatNumber(estimate.students)} students · average fee {formatCurrency(estimate.annualFee)}</p>
          <p className="mt-1 text-sm text-slate-500">{generatedDate} · Planning estimate based on the values you enter</p>
        </header>

        <section aria-label="School operations cost summary" className="mt-6 grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
          {metrics.map((metric) => <MetricCard key={metric.label} {...metric} />)}
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-extrabold text-slate-900">Annual budget by category</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[680px] text-right text-sm">
              <thead className="bg-slate-50 text-slate-800">
                <tr>
                  <th scope="col" className="px-3 py-3 text-left font-bold">Category</th>
                  <th scope="col" className="px-3 py-3 font-bold">Monthly</th>
                  <th scope="col" className="px-3 py-3 font-bold">Annual</th>
                  <th scope="col" className="px-3 py-3 font-bold">Per student a year</th>
                  <th scope="col" className="px-3 py-3 font-bold">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-700">
                {estimate.categories.map((category) => (
                  <tr key={category.id}>
                    <th scope="row" className="px-3 py-3 text-left font-medium text-slate-800">{category.label}</th>
                    <td className="whitespace-nowrap px-3 py-3">{formatCurrency(category.monthly)}</td>
                    <td className="whitespace-nowrap px-3 py-3">{formatCurrency(category.annual)}</td>
                    <td className="whitespace-nowrap px-3 py-3">{formatCurrency(category.perStudent)}</td>
                    <td className="whitespace-nowrap px-3 py-3">{formatPercent(category.share)}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-bold text-slate-900">
                  <th scope="row" className="px-3 py-3 text-left">Total</th>
                  <td className="whitespace-nowrap px-3 py-3">{formatCurrency(estimate.monthlyCost)}</td>
                  <td className="whitespace-nowrap px-3 py-3">{formatCurrency(estimate.annualBudget)}</td>
                  <td className="whitespace-nowrap px-3 py-3">{formatCurrency(estimate.costPerStudent)}</td>
                  <td className="whitespace-nowrap px-3 py-3">{formatPercent(estimate.monthlyCost > 0 ? 100 : 0)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-extrabold text-slate-900">What this means</h2>
          <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-700">
            <li className="flex gap-2"><span aria-hidden="true">•</span><span>Collecting every billed rupee would lower the break-even fee to {formatCurrency(estimate.costPerStudent)}.</span></li>
            <li className="flex gap-2"><span aria-hidden="true">•</span><span>Payroll is {formatPercent(estimate.payrollShare)} of running cost.</span></li>
            {estimate.expectedSurplus < 0 && (
              <li className="flex gap-2 text-amber-800"><span aria-hidden="true">•</span><span>At the entered fee and collection rate, estimated income is below the annual budget by {formatCurrency(Math.abs(estimate.expectedSurplus))}.</span></li>
            )}
          </ul>
        </section>

        <section className="mt-6 border-t border-slate-200 pt-5">
          <h2 className="text-sm font-bold text-slate-800">Assumptions</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-slate-500">
            <li>Monthly costs repeat for 12 months.</li>
            <li>Fee income is the only income; grants and donations are not included.</li>
            <li>One-time capital spending (new buildings, buses) is not included.</li>
          </ul>
          <p className="mt-3 text-sm leading-6 text-slate-500">Estimates for planning only, built from the numbers you entered. Check them against your school’s accounts before making decisions.</p>
        </section>
      </section>
    </div>
  );
}
