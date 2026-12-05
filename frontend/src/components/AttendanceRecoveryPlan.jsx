import { useEffect, useMemo, useState } from 'react';

const initialValues = {
  present: '98',
  absent: '34',
  remaining: '64',
  target: '75',
  plannedAbsences: '4',
};

const nonNegativeNumber = (value) => Math.max(0, Number.parseFloat(value) || 0);
const wholeNumber = (value) => Math.max(0, Number.parseInt(value, 10) || 0);
const percentage = (value) => `${value.toFixed(1)}%`;

export default function AttendanceRecoveryPlan({ children = [], academicYear }) {
  const [values, setValues] = useState(initialValues);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const selectedStudent = children.find((child) => String(child.id) === selectedStudentId) ?? null;
  const hasSelectedStudent = selectedStudent != null;
  const present = hasSelectedStudent
    ? Number(selectedStudent.attendance_present || 0)
      + Number(selectedStudent.attendance_late || 0)
      + (Number(selectedStudent.attendance_half_day || 0) * 0.5)
    : nonNegativeNumber(values.present);
  const absent = hasSelectedStudent
    ? Number(selectedStudent.attendance_absent || 0)
    : nonNegativeNumber(values.absent);
  const remaining = wholeNumber(values.remaining);
  const target = Math.min(100, Math.max(0, Number.parseFloat(values.target) || 0));
  const requestedAbsences = wholeNumber(values.plannedAbsences);
  const plannedAbsences = Math.min(requestedAbsences, remaining);
  const elapsed = hasSelectedStudent
    ? Number(selectedStudent.attendance_recorded || 0)
    : present + absent;
  const totalYearDays = elapsed + remaining;
  const selectedAcademicYear = selectedStudent?.attendance_academic_year || academicYear || 'the current academic year';
  const targetRatio = target / 100;

  useEffect(() => {
    const stillLinked = children.some((child) => String(child.id) === selectedStudentId);
    if (!stillLinked) setSelectedStudentId(String(children[0]?.id ?? ''));
  }, [children, selectedStudentId]);

  const plan = useMemo(() => {
    if (totalYearDays <= 0) return null;

    const daysNeeded = Math.max(0, Math.ceil((targetRatio * totalYearDays) - present - 1e-9));
    const canReachTarget = daysNeeded <= remaining;
    const currentAttendance = elapsed > 0 ? (present / elapsed) * 100 : null;
    const bestPossible = ((present + remaining) / totalYearDays) * 100;
    const plannedAttendance = ((present + remaining - plannedAbsences) / totalYearDays) * 100;
    let daysInARow = 0;
    if (targetRatio >= 1) {
      daysInARow = absent > 0 ? null : 0;
    } else {
      daysInARow = Math.max(0, Math.ceil(((targetRatio * elapsed) - present) / (1 - targetRatio) - 1e-9));
      if (daysInARow > remaining) daysInARow = null;
    }

    const middleScenario = Math.ceil(plannedAbsences / 2);
    const scenarios = [...new Set([0, middleScenario, plannedAbsences])];
    const whatIfRows = scenarios.map((missedDays) => ({
      missedDays,
      finalAttendance: ((present + remaining - missedDays) / totalYearDays) * 100,
    }));

    return {
      currentAttendance,
      bestPossible,
      plannedAttendance,
      daysNeeded,
      canReachTarget,
      missedDaysPossible: canReachTarget ? Math.max(0, remaining - daysNeeded) : 0,
      daysInARow,
      whatIfRows,
    };
  }, [absent, elapsed, plannedAbsences, present, remaining, targetRatio, totalYearDays]);

  const update = (field) => (event) => {
    setValues((current) => ({ ...current, [field]: event.target.value }));
  };

  const today = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  return (
    <section aria-labelledby="attendance-recovery-heading" className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7 lg:p-8">
      <div className="mb-6 flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">Parent tools</p>
          <h2 id="attendance-recovery-heading" className="mt-2 text-2xl font-extrabold tracking-tight text-[#0b2c61] sm:text-3xl">Attendance Recovery Plan</h2>
          <p className="mt-2 text-sm text-slate-600">Target {target}% <span aria-hidden="true">&middot;</span> {totalYearDays.toLocaleString('en-US')} working days in the academic year</p>
          <p className="mt-1 text-xs text-slate-500">{today} <span aria-hidden="true">&middot;</span> Update the figures below to plan ahead.</p>
        </div>
        <button
          type="button"
          onClick={() => setValues(initialValues)}
          className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition hover:border-slate-400 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-200"
        >
          Reset
        </button>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(17rem,0.8fr)_minmax(0,1.65fr)]">
        <div className="space-y-4">
          <div role="note" className="rounded-2xl border border-orange-300 bg-orange-50 px-4 py-3 text-sm font-medium leading-6 text-orange-800">
            {hasSelectedStudent
              ? selectedStudent.attendance_recorded > 0
                ? `Present and absent totals are from ${selectedStudent.name}'s attendance records for ${selectedAcademicYear}. Late days count as present, half-days count as 0.5, and all marked days count toward the rate. Set remaining working days and planned absences.`
                : `No attendance records are available for ${selectedStudent.name} in ${selectedAcademicYear} yet. Set the remaining working days and planned absences.`
              : 'These are example values. Replace them with your own numbers.'}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            {children.length > 1 ? (
              <label htmlFor="attendance-plan-student" className="mb-5 block text-sm font-medium text-slate-800">
                <span className="mb-1.5 block">Student</span>
                <select
                  id="attendance-plan-student"
                  value={selectedStudentId}
                  onChange={(event) => setSelectedStudentId(event.target.value)}
                  className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                >
                  {!selectedStudentId && <option value="" disabled>Select a student</option>}
                  {children.map((child) => (
                    <option key={child.id} value={String(child.id)}>{child.name}</option>
                  ))}
                </select>
              </label>
            ) : selectedStudent ? (
              <p className="mb-5 rounded-lg bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-800">Student: {selectedStudent.name}</p>
            ) : null}
            <h3 className="text-lg font-extrabold text-[#0b2c61]">Attendance so far</h3>
            <div className="mt-4 space-y-4">
              <NumberField label="Days present so far (days)" value={hasSelectedStudent ? String(present) : values.present} onChange={update('present')} readOnly={hasSelectedStudent} step="0.5" />
              <NumberField label="Days absent so far (days)" value={hasSelectedStudent ? String(absent) : values.absent} onChange={update('absent')} readOnly={hasSelectedStudent} />
              <NumberField label="Working days left this academic year (days)" value={values.remaining} onChange={update('remaining')} />
              <p className="-mt-2 text-xs text-slate-500">Count only days the school is open.</p>
            </div>

            <h3 className="mt-6 text-lg font-extrabold text-[#0b2c61]">Rule and plan</h3>
            <div className="mt-4 space-y-4">
              <div>
                <NumberField label="Target attendance (%)" value={values.target} onChange={update('target')} min="0" max="100" step="0.1" />
                <p className="mt-2 text-xs leading-5 text-slate-500">Use your board&apos;s or school&apos;s current rule. Many boards use 75.</p>
              </div>
              <div>
                <NumberField label="Days you expect to miss (what-if) (days)" value={values.plannedAbsences} onChange={update('plannedAbsences')} max={remaining} />
                {requestedAbsences > remaining && <p className="mt-2 text-xs text-rose-700">This can&apos;t exceed the {remaining} working days left in the academic year.</p>}
              </div>
            </div>
          </div>
        </div>

        <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:p-7">
          <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            <MetricCard label="Attendance now" value={plan?.currentAttendance == null ? '—' : percentage(plan.currentAttendance)} tone="orange" />
            <MetricCard
              label="Days to attend of those left"
              value={plan?.canReachTarget ? String(plan.daysNeeded) : plan ? 'Not possible' : '—'}
              detail={plan ? (plan.canReachTarget ? `out of ${remaining} working days` : 'the target is out of reach this academic year') : 'Enter at least one academic-year day'}
              tone="slate"
            />
            <MetricCard label="Most days that can still be missed" value={plan?.canReachTarget ? String(plan.missedDaysPossible) : plan ? '0' : '—'} tone="teal" />
            <MetricCard label="Best possible by academic year end" value={plan ? percentage(plan.bestPossible) : '—'} detail="if every remaining day is attended" tone="slate" />
            <MetricCard label="With your planned absences" value={plan ? percentage(plan.plannedAttendance) : '—'} tone="teal" />
            <MetricCard
              label="Days in a row to be back on target"
              value={plan?.daysInARow == null ? (plan ? 'Not this academic year' : '—') : String(plan.daysInARow)}
              detail="counting from today"
              tone="slate"
            />
          </div>

          <div className="mt-7">
            <h3 className="text-lg font-extrabold text-[#0b2c61]">What-if: days missed from now</h3>
            <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[32rem] border-collapse text-sm">
                <thead className="bg-slate-50 text-slate-800">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-right font-bold">Days missed</th>
                    <th scope="col" className="px-4 py-3 text-right font-bold">Final attendance</th>
                    <th scope="col" className="px-4 py-3 text-left font-bold">Meets target?</th>
                  </tr>
                </thead>
                <tbody>
                  {plan?.whatIfRows.map((row) => {
                    const meetsTarget = row.finalAttendance + 1e-9 >= target;
                    return (
                      <tr key={row.missedDays} className="border-t border-slate-200 text-slate-800">
                        <td className="px-4 py-3 text-right tabular-nums">{row.missedDays}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{percentage(row.finalAttendance)}</td>
                        <td className={`px-4 py-3 font-medium ${meetsTarget ? 'text-emerald-700' : 'text-rose-700'}`}>{meetsTarget ? 'Yes' : 'No'}</td>
                      </tr>
                    );
                  }) ?? (
                    <tr><td colSpan="3" className="px-4 py-5 text-center text-slate-500">Enter days present, absent, or remaining to calculate your plan.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function NumberField({ label, value, onChange, min = '0', max, step = '1', readOnly = false }) {
  return (
    <label className="block text-sm font-medium text-slate-800">
      <span className="mb-1.5 block">{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={onChange}
        readOnly={readOnly}
        className={`min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-base outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 ${readOnly ? 'bg-slate-50 text-slate-600' : 'bg-white text-slate-900'}`}
      />
    </label>
  );
}

function MetricCard({ label, value, detail, tone }) {
  const tones = {
    orange: 'border-l-orange-500 text-orange-800',
    slate: 'border-l-slate-400 text-[#0b2c61]',
    teal: 'border-l-teal-700 text-teal-700',
  };

  return (
    <article className={`min-h-32 rounded-2xl border border-slate-200 border-l-4 bg-white p-4 sm:p-5 ${tones[tone]}`}>
      <p className="text-sm leading-5 text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-extrabold tracking-tight tabular-nums">{value}</p>
      {detail && <p className="mt-1 text-xs leading-5 text-slate-500">{detail}</p>}
    </article>
  );
}
