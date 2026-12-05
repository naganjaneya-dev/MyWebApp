import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Building2, IndianRupee } from 'lucide-react';
import { calculatePayroll, loadPayrollEstimate, PAYROLL_ESTIMATE_STORAGE_KEY } from '../utils/payrollEstimate';
import { calculateCapacity, loadCapacityPlan, SCHOOL_CAPACITY_STORAGE_KEY } from '../utils/schoolCapacityPlan';

const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});
const numberFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

export default function CorrespondentDashboard() {
  const [estimate, setEstimate] = useState(loadPayrollEstimate);
  const [capacityPlan, setCapacityPlan] = useState(loadCapacityPlan);

  useEffect(() => {
    const refreshEstimate = (event) => {
      if (!event || event.key === PAYROLL_ESTIMATE_STORAGE_KEY || event.key === null) {
        setEstimate(loadPayrollEstimate());
      }
      if (!event || event.key === SCHOOL_CAPACITY_STORAGE_KEY || event.key === null) {
        setCapacityPlan(loadCapacityPlan());
      }
    };
    window.addEventListener('storage', refreshEstimate);
    return () => window.removeEventListener('storage', refreshEstimate);
  }, []);

  const monthlyCost = calculatePayroll(estimate.model).monthlyCost;
  const capacity = calculateCapacity(capacityPlan.model);
  const seatsAvailable = capacity.seatsAvailable < 0
    ? `−${numberFormatter.format(Math.abs(capacity.seatsAvailable))}`
    : numberFormatter.format(capacity.seatsAvailable);

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6">
      <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Dashboard</h1>

      <div className="grid gap-4 lg:grid-cols-2">
        <section aria-label="Estimated Cost for the month" className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-700">
              <IndianRupee className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-500">Estimated Cost for the month</p>
              <p className="mt-1 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl" aria-live="polite">
                {currencyFormatter.format(monthlyCost)}
              </p>
              {!estimate.saved && <p className="mt-2 text-sm text-amber-700">Example estimate. Add your school’s figures in staff payroll details.</p>}
            </div>
          </div>
          <Link to="/staff-payroll" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-600/20">
            Staff payroll details <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        </section>

        <section aria-label="Seats available" className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
              <Building2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-500">Seats available</p>
              <p className={`mt-1 text-3xl font-extrabold tracking-tight sm:text-4xl ${capacity.seatsAvailable < 0 ? 'text-rose-700' : 'text-teal-700'}`} aria-live="polite">{seatsAvailable}</p>
              <p className="mt-2 text-sm text-slate-500">{numberFormatter.format(capacity.totalStudents)} planned students · {numberFormatter.format(capacity.maximumCapacity)} maximum capacity</p>
              {!capacityPlan.saved && <p className="mt-1 text-sm text-amber-700">Example plan. Enter your school’s figures.</p>}
            </div>
          </div>
          <Link to="/school-capacity" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-teal-800 focus:outline-none focus:ring-4 focus:ring-teal-600/20">
            School Capacity Plan <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        </section>
      </div>
    </main>
  );
}
