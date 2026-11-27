import { X } from './Icons';

export default function MetricDetailsDialog({ metric, onClose }) {
  if (!metric) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      role="presentation"
    >
      <section className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl sm:p-8" role="dialog" aria-modal="true" aria-labelledby="metric-details-title">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">Live dashboard details</p>
            <h2 id="metric-details-title" className="mt-1 text-2xl font-bold text-slate-900">{metric.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-500">{metric.description}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700" aria-label="Close metric details">
            <X className="h-5 w-5" />
          </button>
        </div>

        <dl className="mt-7 divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">
          {metric.rows.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-6 px-4 py-3.5">
              <dt className="text-sm font-medium text-slate-600">{row.label}</dt>
              <dd className="text-right text-sm font-bold text-slate-900">{row.value}</dd>
            </div>
          ))}
        </dl>

        <p className="mt-5 text-xs text-slate-400">These values refresh automatically every 30 seconds while the dashboard is open.</p>
      </section>
    </div>
  );
}
