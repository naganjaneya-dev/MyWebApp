import { useState } from 'react';
import { Check, Plus, Save, Trash2 } from 'lucide-react';
import {
  calculateCapacity,
  createExampleCapacityModel,
  loadCapacityPlan,
  SCHOOL_CAPACITY_STORAGE_KEY,
  SQFT_PER_SQM,
} from '../utils/schoolCapacityPlan';

const numberFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const decimalFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 });
const inputClasses = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15';

function formatNumber(value) {
  return numberFormatter.format(Math.max(0, Math.floor(Number(value) || 0)));
}

function AreaField({ label, value, onChange, unit, step = '1' }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      <div className="relative">
        <input
          type="number"
          min="0"
          step={step}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={`${inputClasses} pr-20`}
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-slate-400">{unit === 'sqft' ? 'sq ft' : 'sq m'}</span>
      </div>
    </label>
  );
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

function formatArea(value, unit) {
  const abbreviation = unit === 'sqft' ? 'sq ft' : 'sq m';
  return `${decimalFormatter.format(Number(value) || 0)} ${abbreviation}`;
}

export default function SchoolCapacityPlan() {
  const [initial] = useState(loadCapacityPlan);
  const [model, setModel] = useState(() => initial.model);
  const [isSaved, setIsSaved] = useState(initial.saved);
  const [isDirty, setIsDirty] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const plan = calculateCapacity(model);
  const generatedDate = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date());

  const updateSetting = (field, value) => {
    setModel((current) => ({ ...current, [field]: value }));
    setIsDirty(true);
    setSaveMessage('');
  };

  const changeAreaUnit = (nextUnit) => {
    setModel((current) => {
      if (current.areaUnit === nextUnit) return current;
      const conversion = current.areaUnit === 'sqft' ? 1 / SQFT_PER_SQM : SQFT_PER_SQM;
      const convertArea = (value) => {
        const converted = (Number(value) || 0) * conversion;
        return Number(converted.toFixed(2));
      };
      return {
        ...current,
        areaUnit: nextUnit,
        averageClassroomArea: convertArea(current.averageClassroomArea),
        floorAreaPerStudent: convertArea(current.floorAreaPerStudent),
      };
    });
    setIsDirty(true);
    setSaveMessage('');
  };

  const updateClass = (id, field, value) => {
    setModel((current) => ({
      ...current,
      classes: current.classes.map((schoolClass) => schoolClass.id === id
        ? { ...schoolClass, [field]: value }
        : schoolClass),
    }));
    setIsDirty(true);
    setSaveMessage('');
  };

  const addClass = () => {
    if (model.classes.length >= 40) return;
    const id = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `class-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    setModel((current) => ({
      ...current,
      classes: [...current.classes, {
        id,
        name: `Class ${Math.max(0, ...current.classes.map((schoolClass) => Number(schoolClass.name.match(/^class\s+(\d+)$/i)?.[1]) || 0)) + 1}`,
        enrolled: 0,
        expected: 0,
      }],
    }));
    setIsDirty(true);
    setSaveMessage('');
  };

  const removeClass = (id) => {
    setModel((current) => ({ ...current, classes: current.classes.filter((schoolClass) => schoolClass.id !== id) }));
    setIsDirty(true);
    setSaveMessage('');
  };

  const saveOnDevice = () => {
    try {
      window.localStorage.setItem(SCHOOL_CAPACITY_STORAGE_KEY, JSON.stringify(model));
      setIsSaved(true);
      setIsDirty(false);
      setSaveMessage('Saved on this device.');
    } catch {
      setIsSaved(false);
      setSaveMessage('This browser could not save the plan. Check its local storage settings and try again.');
    }
  };

  const resetToExamples = () => {
    setModel(createExampleCapacityModel());
    setIsDirty(false);
    setIsSaved(false);
    setSaveMessage('');
    try {
      window.localStorage.removeItem(SCHOOL_CAPACITY_STORAGE_KEY);
    } catch {
      setSaveMessage('Example values restored, but the saved copy could not be removed from this browser.');
    }
  };

  const warnings = [];
  const classroomNorm = model.areaUnit === 'sqft' ? 500 : 500 / SQFT_PER_SQM;
  const studentAreaNorm = model.areaUnit === 'sqft' ? 10.76 : 1;
  const unitLabel = model.areaUnit === 'sqft' ? 'sq ft' : 'sq m';
  if (Number(model.averageClassroomArea) < classroomNorm) {
    warnings.push(`The average classroom (${formatArea(model.averageClassroomArea, model.areaUnit)}) is below the ${decimalFormatter.format(classroomNorm)} ${unitLabel} reference norm.`);
  }
  if (Number(model.floorAreaPerStudent) < studentAreaNorm) {
    warnings.push(`The floor area per student is below the ${decimalFormatter.format(studentAreaNorm)} ${unitLabel} reference norm.`);
  }
  if (Number(model.usableFloorShare) > 100) {
    warnings.push('Usable share cannot exceed 100% of the classroom floor area.');
  }
  if (plan.safeSeatsPerClassroom < Number(model.maxStudentsPerSection)) {
    warnings.push(`Room area, not section size, is the limit: each room seats ${formatNumber(plan.safeSeatsPerClassroom)}.`);
  }
  if (plan.sectionsRequired === null && plan.totalStudents > 0) {
    warnings.push('Section and teacher requirements cannot be estimated until classroom capacity is above zero.');
  } else if (plan.sectionsRequired > plan.classrooms) {
    warnings.push(`${formatNumber(plan.sectionsRequired)} sections are required for ${formatNumber(plan.classrooms)} classrooms. More rooms or a shift plan may be needed.`);
  }
  if (plan.seatsAvailable < 0) {
    warnings.push(`Planned enrollment exceeds maximum capacity by ${formatNumber(Math.abs(plan.seatsAvailable))} students.`);
  }
  if (plan.teachersRequired === null && plan.sectionsRequired !== null) {
    warnings.push('Enter a positive weekly teaching load per teacher to estimate teacher requirements.');
  }

  const metrics = [
    {
      label: 'Safe seats per classroom',
      value: formatNumber(plan.safeSeatsPerClassroom),
      detail: `area allows ${formatNumber(plan.areaBasedSeats)}, section limit ${formatNumber(model.maxStudentsPerSection)}`,
    },
    {
      label: 'Maximum capacity',
      value: formatNumber(plan.maximumCapacity),
      detail: `${formatNumber(plan.classrooms)} classrooms, one section each`,
    },
    {
      label: 'Students (now + expected)',
      value: formatNumber(plan.totalStudents),
      detail: `${formatNumber(plan.studentsNow)} enrolled · ${formatNumber(plan.expectedStudents)} expected`,
    },
    {
      label: 'Seats available',
      value: plan.seatsAvailable < 0 ? `−${formatNumber(Math.abs(plan.seatsAvailable))}` : formatNumber(plan.seatsAvailable),
      positive: plan.seatsAvailable >= 0,
    },
    {
      label: 'Sections required',
      value: plan.sectionsRequired === null ? '—' : formatNumber(plan.sectionsRequired),
      detail: plan.sectionsRequired === null ? 'No seat capacity per section' : `${formatNumber(plan.classrooms)} classrooms`,
      positive: plan.sectionsRequired !== null && plan.sectionsRequired <= plan.classrooms,
    },
    {
      label: 'Teachers required (teaching load)',
      value: plan.teachersRequired === null ? '—' : formatNumber(plan.teachersRequired),
      detail: plan.teachersRequired === null
        ? 'Requires positive room capacity and teacher weekly periods'
        : `${formatNumber(plan.sectionsRequired)} sections × ${formatNumber(model.teachingPeriodsPerSection)} periods ÷ ${formatNumber(model.teachingPeriodsPerTeacher)}`,
    },
  ];

  return (
    <div className="mx-auto grid max-w-[1800px] items-start gap-5 xl:grid-cols-[minmax(390px,0.9fr)_minmax(0,1.9fr)]">
      <aside className="space-y-5">
        <div className="flex justify-end">
          <button type="button" onClick={resetToExamples} className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">Reset</button>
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

          <h2 className="text-lg font-extrabold text-slate-900">Rooms</h2>
          <div className="mt-4 space-y-4">
            <NumberField label="Classrooms available" value={model.classrooms} onChange={(value) => updateSetting('classrooms', value)} />
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Area unit</span>
              <select value={model.areaUnit} onChange={(event) => changeAreaUnit(event.target.value)} className={inputClasses}>
                <option value="sqft">Square feet</option>
                <option value="sqm">Square meters</option>
              </select>
            </label>
            <AreaField label="Average classroom area" value={model.averageClassroomArea} onChange={(value) => updateSetting('averageClassroomArea', value)} unit={model.areaUnit} step={model.areaUnit === 'sqft' ? '1' : '0.01'} />
            <p className="-mt-3 text-xs text-slate-500">Reference norm: about {decimalFormatter.format(model.areaUnit === 'sqft' ? 500 : 500 / SQFT_PER_SQM)} {unitLabel} (8 m × 6 m) per classroom.</p>
            <NumberField label="Usable share of floor area (%)" value={model.usableFloorShare} onChange={(value) => updateSetting('usableFloorShare', value)} step="1" max="100" hint="The floor left after furniture, walls and walkways." />
            <AreaField label="Floor area per student" value={model.floorAreaPerStudent} onChange={(value) => updateSetting('floorAreaPerStudent', value)} unit={model.areaUnit} step="0.01" />
            <p className="-mt-3 text-xs text-slate-500">In the unit chosen above. Reference norm: 1 sq m ({decimalFormatter.format(SQFT_PER_SQM)} sq ft).</p>
            <NumberField label="Most students per section" value={model.maxStudentsPerSection} onChange={(value) => updateSetting('maxStudentsPerSection', value)} hint="Reference norm: 40." />
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-lg font-extrabold text-slate-900">Teaching</h2>
          <div className="mt-4 space-y-4">
            <NumberField label="Teaching periods per section per week" value={model.teachingPeriodsPerSection} onChange={(value) => updateSetting('teachingPeriodsPerSection', value)} hint="periods" />
            <NumberField label="Teaching periods per teacher per week" value={model.teachingPeriodsPerTeacher} onChange={(value) => updateSetting('teachingPeriodsPerTeacher', value)} hint="periods" />
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">Students</h2>
              <h3 className="mt-3 text-sm font-bold text-slate-800">Enrollment by class</h3>
            </div>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[450px] text-left text-xs">
              <thead className="text-slate-700">
                <tr>
                  <th scope="col" className="px-2 pb-2 font-bold">Class</th>
                  <th scope="col" className="px-2 pb-2 font-bold">Enrolled now</th>
                  <th scope="col" className="px-2 pb-2 font-bold">Expected new</th>
                  <th scope="col" className="px-1 pb-2"><span className="sr-only">Remove class</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {model.classes.map((schoolClass) => (
                  <tr key={schoolClass.id}>
                    <td className="min-w-32 px-1 py-1.5">
                      <input type="text" maxLength="80" aria-label={`${schoolClass.name || 'Class'} name`} value={schoolClass.name} onChange={(event) => updateClass(schoolClass.id, 'name', event.target.value)} className={inputClasses} />
                    </td>
                    <td className="w-28 px-1 py-1.5">
                      <input type="number" min="0" step="1" aria-label={`${schoolClass.name || 'Class'} enrolled students`} value={schoolClass.enrolled} onChange={(event) => updateClass(schoolClass.id, 'enrolled', event.target.value)} className={inputClasses} />
                    </td>
                    <td className="w-28 px-1 py-1.5">
                      <input type="number" min="0" step="1" aria-label={`${schoolClass.name || 'Class'} expected new students`} value={schoolClass.expected} onChange={(event) => updateClass(schoolClass.id, 'expected', event.target.value)} className={inputClasses} />
                    </td>
                    <td className="px-1 py-1.5">
                      <button type="button" onClick={() => removeClass(schoolClass.id)} aria-label={`Remove ${schoolClass.name || 'class'}`} className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" onClick={addClass} disabled={model.classes.length >= 40} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"><Plus className="h-4 w-4" /> Add class</button>
          <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-5">
            <button type="button" onClick={saveOnDevice} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 transition hover:bg-slate-50">
              {isSaved && !isDirty ? <Check className="h-4 w-4 text-emerald-600" /> : <Save className="h-4 w-4" />}
              Save on this device
            </button>
            <p className="text-xs text-slate-500">Your capacity assumptions are stored in this browser when saved.</p>
          </div>
        </section>
      </aside>

      <section className="min-w-0 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7 lg:p-9">
        <header className="border-b border-slate-200 pb-5">
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">School Capacity and Section Plan</h1>
          <p className="mt-2 text-base text-slate-600">{formatNumber(plan.classrooms)} classrooms · {formatNumber(plan.classCount)} classes</p>
          <p className="mt-1 text-sm text-slate-500">{generatedDate} · Planning estimate based on the values you enter</p>
        </header>

        <section aria-label="School capacity summary" className="mt-6 grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
          {metrics.map((metric) => <MetricCard key={metric.label} {...metric} />)}
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-extrabold text-slate-900">Sections by class</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-right text-sm">
              <thead className="bg-slate-50 text-slate-800">
                <tr>
                  <th scope="col" className="px-3 py-3 text-left font-bold">Class</th>
                  <th scope="col" className="px-3 py-3 font-bold">Students</th>
                  <th scope="col" className="px-3 py-3 font-bold">Sections</th>
                  <th scope="col" className="px-3 py-3 font-bold">Average per section</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-700">
                {plan.classes.map((schoolClass) => (
                  <tr key={schoolClass.id}>
                    <th scope="row" className="px-3 py-3 text-left font-medium text-slate-800">{schoolClass.name || 'Unnamed class'}</th>
                    <td className="px-3 py-3">{formatNumber(schoolClass.students)}</td>
                    <td className="px-3 py-3">{schoolClass.sections === null ? '—' : formatNumber(schoolClass.sections)}</td>
                    <td className="px-3 py-3">{schoolClass.sections ? decimalFormatter.format(schoolClass.averagePerSection) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-extrabold text-slate-900">Capacity warnings</h2>
          {warnings.length ? (
            <ul className="mt-3 space-y-2 text-sm leading-6 text-amber-800">
              {warnings.map((warning) => <li key={warning} className="flex gap-2"><span aria-hidden="true">•</span><span>{warning}</span></li>)}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-teal-700">No capacity warnings for the values entered.</p>
          )}
        </section>

        <section className="mt-8 border-b border-slate-200 pb-6">
          <h2 className="text-lg font-extrabold text-slate-900">Reference norms</h2>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            Reference figures shown here are based on the CBSE Affiliation Bye-Laws 2018 classroom-area and student-space examples: about 8 m × 6 m (500 sq ft), up to 40 students per section, and 1 sq m of floor area per student. These figures are for planning only. Check current board and state requirements before making decisions.
          </p>
        </section>

        <section className="pt-5">
          <h2 className="text-sm font-bold text-slate-800">Assumptions</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-slate-600">
            <li>Each classroom holds one section at a time; shifts are not included.</li>
            <li>Every classroom uses the average area entered, after applying the usable floor share.</li>
            <li>Section counts use the lower of room-area capacity and the maximum students per section.</li>
            <li>Teacher requirement is estimated from total weekly section periods and teaching periods per teacher.</li>
          </ul>
          <p className="mt-3 text-sm leading-6 text-slate-500">Planning estimates only, built from the values you entered. Confirm room measurements, enrollment, staffing plans, and current requirements before making decisions.</p>
        </section>
      </section>
    </div>
  );
}
