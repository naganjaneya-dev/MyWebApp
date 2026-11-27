import { ShieldCheck, Users, UserCheck, CheckCircle2, X } from '../components/Icons';
import { getDirectoryPermissions, isAdministratorRole, isFrontOfficeRole, normalizeRole } from '../utils/roles';

const panels = [
  { key: 'students', title: 'Student permissions', description: 'Student admissions and directory access.', icon: Users },
  { key: 'teachers', title: 'Teacher permissions', description: 'Teacher records and directory access.', icon: UserCheck },
];
const actions = [
  { key: 'view', label: 'View directory' },
  { key: 'add', label: 'Add records' },
  { key: 'edit', label: 'Edit records' },
];

export default function Permissions() {
  const role = normalizeRole(localStorage.getItem('role'));
  const permissions = getDirectoryPermissions(role);
  const isAdmin = isAdministratorRole(role);
  const isFrontOffice = isFrontOfficeRole(role);
  const roleLabel = isAdmin ? 'Administrator' : isFrontOffice ? 'Front Office' : 'School user';

  if (!isAdmin && !isFrontOffice) return null;

  return (
    <div className="mx-auto max-w-7xl space-y-7">
      <section className="rounded-3xl bg-gradient-to-r from-indigo-900 via-indigo-800 to-violet-800 p-7 text-white shadow-xl sm:p-9">
        <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-indigo-100"><ShieldCheck className="h-4 w-4" /> Role access</span>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight">Permissions</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-indigo-100">Directory access is assigned by role. Front Office can view and add student and teacher records; administrators can edit them.</p>
      </section>

      <section aria-label="Student and teacher permissions" className="grid gap-6 xl:grid-cols-2">
        {panels.map(({ key, title, description, icon: Icon }) => (
          <article key={key} className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><Icon className="h-6 w-6" /></span>
              <div><h2 className="text-xl font-bold text-slate-900">{title}</h2><p className="mt-1 text-sm leading-6 text-slate-500">{description}</p></div>
            </div>
            <div className="mt-6 divide-y divide-slate-100 rounded-2xl border border-slate-100">
              {actions.map(({ key: action, label }) => {
                const enabled = permissions[key][action];
                return (
                  <div key={action} className="flex items-center justify-between gap-3 px-4 py-4">
                    <span className="text-sm font-semibold text-slate-800">{label}</span>
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                      {enabled ? <CheckCircle2 className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
                      {enabled ? 'Available' : action === 'add' ? 'Front Office only' : 'Admin only'}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="mt-4 text-xs text-slate-500">Showing permissions for: <span className="font-semibold text-slate-700">{roleLabel}</span></p>
          </article>
        ))}
      </section>
    </div>
  );
}
