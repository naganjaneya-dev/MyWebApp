import { X } from './Icons';

const numberFormatter = new Intl.NumberFormat('en-US');

export default function AcademicAnalyticsDialog({ metric, onClose }) {
  if (!metric) return null;

  const chart = metric.chart ?? [];
  const maximum = Math.max(1, ...chart.map((item) => item.value));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      role="presentation"
    >
      <section className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8" role="dialog" aria-modal="true" aria-labelledby="academic-analytics-title">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">Academic analytics</p>
            <h2 id="academic-analytics-title" className="mt-1 text-2xl font-bold text-slate-900">{metric.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-500">{metric.description}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700" aria-label="Close academic analytics">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {metric.rows.map((row) => (
            <div key={row.label} className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{row.label}</p>
              <p className="mt-1 text-xl font-bold text-slate-900">{row.value}</p>
            </div>
          ))}
        </div>

        <div className="mt-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900">{metric.chartTitle}</h3>
            <span className="text-xs text-slate-500">Current academic year</span>
          </div>

          {chart.length > 0 ? (
            <div className="mt-4 space-y-4" role="img" aria-label={`${metric.chartTitle} bar chart by class`}>
              {chart.map((item) => (
                <div key={item.label}>
                  <div className="mb-1.5 flex items-center justify-between gap-4 text-sm">
                    <span className="font-medium text-slate-700">{item.label}</span>
                    <span className="font-bold text-slate-900">{numberFormatter.format(item.value)}</span>
                  </div>
                  <div className="h-3 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all"
                      style={{ width: `${Math.max((item.value / maximum) * 100, item.value ? 5 : 0)}%` }}
                    />
                  </div>
                  {item.detail && <p className="mt-1 text-xs text-slate-500">{item.detail}</p>}
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center text-sm text-slate-500">
              Configure classes and sections in Academics to display this chart.
            </div>
          )}
        </div>

        <p className="mt-6 text-xs text-slate-400">These values refresh automatically every 30 seconds while the dashboard is open.</p>
      </section>
    </div>
  );
}
