import { useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import APIClient from '../api/client';
import { CheckCircle2, Lock, Plus, Search, ShieldCheck, UserCheck, X } from '../components/Icons';
import { canManageAccountPages } from '../utils/roles';

const emptyForm = {
  name: '',
  email: '',
  role: 'Teacher',
  temporary_password: '',
};

const staffRoles = ['Teacher', 'Front Office', 'Back Office', 'Accountant'];

function apiErrorMessage(error, fallback) {
  const detail = error.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) return detail.map((item) => item.msg).filter(Boolean).join(' ');
  return fallback;
}

function roleLabel(role) {
  return String(role || 'Staff').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function StaffAccounts() {
  const canManageAccounts = canManageAccountPages(localStorage.getItem('account_role'));
  const [accounts, setAccounts] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [isSaving, setIsSaving] = useState(false);
  const [updatingAccountId, setUpdatingAccountId] = useState(null);

  useEffect(() => {
    if (!canManageAccounts) return undefined;
    let isMounted = true;

    APIClient.get('/users/staff')
      .then(({ data }) => {
        if (isMounted) setAccounts(data);
      })
      .catch((error) => {
        if (isMounted) setLoadError(apiErrorMessage(error, 'Staff accounts could not be loaded. Please try again.'));
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => { isMounted = false; };
  }, [canManageAccounts]);

  const filteredAccounts = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return accounts;
    return accounts.filter((account) => [account.name, account.email, account.role]
      .some((value) => String(value || '').toLowerCase().includes(query)));
  }, [accounts, searchTerm]);

  const activeCount = accounts.filter((account) => account.is_active).length;
  const inactiveCount = accounts.length - activeCount;

  if (!canManageAccounts) return <Navigate to="/dashboard" replace />;

  const openCreateForm = () => {
    setForm(emptyForm);
    setActionError('');
    setNotice('');
    setIsCreateOpen(true);
  };

  const handleCreate = async (event) => {
    event.preventDefault();
    setIsSaving(true);
    setActionError('');
    setNotice('');

    try {
      const { data } = await APIClient.post('/users/staff', form);
      setAccounts((current) => [...current, data].sort((a, b) => a.name.localeCompare(b.name)));
      setNotice(`Account created for ${data.name}. Share the temporary password securely; they will be asked to replace it at first sign-in.`);
      setIsCreateOpen(false);
      setForm(emptyForm);
    } catch (error) {
      setActionError(apiErrorMessage(error, 'The staff account could not be created. Please try again.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (account) => {
    const nextActiveState = !account.is_active;
    if (!nextActiveState && !window.confirm(`Deactivate ${account.name}'s account? They will lose access to the school app.`)) return;

    setUpdatingAccountId(account.id);
    setActionError('');
    setNotice('');
    try {
      const { data } = await APIClient.patch(`/users/${account.id}/active`, { is_active: nextActiveState });
      setAccounts((current) => current.map((item) => (item.id === data.id ? data : item)));
      setNotice(nextActiveState ? `${data.name}'s account is active again.` : `${data.name}'s account has been deactivated.`);
    } catch (error) {
      setActionError(apiErrorMessage(error, 'The account status could not be changed. Please try again.'));
    } finally {
      setUpdatingAccountId(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-7">
      <section className="flex flex-col justify-between gap-5 rounded-3xl bg-gradient-to-r from-indigo-950 via-indigo-900 to-violet-800 p-7 text-white shadow-xl sm:flex-row sm:items-center sm:p-9">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-indigo-100"><ShieldCheck className="h-4 w-4" /> Administrator tools</span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight">Staff Accounts</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-indigo-100">Create sign-in accounts for school staff and manage their access.</p>
        </div>
        <button type="button" onClick={openCreateForm} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 font-semibold text-indigo-900 shadow-lg transition hover:bg-indigo-50">
          <Plus className="h-5 w-5" /> New staff account
        </button>
      </section>

      {(notice || (actionError && !isCreateOpen) || loadError) && (
        <div role={actionError || loadError ? 'alert' : 'status'} aria-live="polite" className={`rounded-2xl border px-4 py-3 text-sm ${actionError || loadError ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          {actionError || loadError || notice}
        </div>
      )}

      <section aria-label="Staff account totals" className="grid gap-4 sm:grid-cols-3">
        <MetricCard label="Staff accounts" value={accounts.length} icon={UserCheck} />
        <MetricCard label="Active" value={activeCount} icon={CheckCircle2} accent="emerald" />
        <MetricCard label="Inactive" value={inactiveCount} icon={X} accent="slate" />
      </section>

      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:px-6">
          <div>
            <h2 className="text-lg font-bold text-slate-900">School staff</h2>
            <p className="mt-1 text-sm text-slate-500">Teachers, Front Office, Back Office, and Accountant accounts.</p>
          </div>
          <label className="flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-500/10 sm:max-w-xs">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Search staff" aria-label="Search staff accounts" className="w-full bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400" />
          </label>
        </div>

        {isLoading ? (
          <div role="status" className="p-10 text-center text-sm text-slate-500">Loading staff accounts...</div>
        ) : loadError ? (
          <div className="p-10 text-center text-sm text-slate-500">Refresh the page to try loading the staff directory again.</div>
        ) : filteredAccounts.length === 0 ? (
          <div className="p-10 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><UserCheck className="h-6 w-6" /></div>
            <h3 className="mt-4 font-semibold text-slate-900">{searchTerm ? 'No matching staff accounts' : 'No staff accounts yet'}</h3>
            <p className="mt-1 text-sm text-slate-500">{searchTerm ? 'Try another name, email, or role.' : 'Create an account to give a staff member access to the app.'}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-6 py-3.5 font-semibold">Staff member</th>
                  <th scope="col" className="px-6 py-3.5 font-semibold">Role</th>
                  <th scope="col" className="px-6 py-3.5 font-semibold">Account status</th>
                  <th scope="col" className="px-6 py-3.5 text-right font-semibold">Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAccounts.map((account) => (
                  <tr key={account.id} className="hover:bg-slate-50/70">
                    <td className="px-6 py-4">
                      <p className="font-semibold text-slate-900">{account.name}</p>
                      <p className="mt-0.5 text-sm text-slate-500">{account.email}</p>
                    </td>
                    <td className="px-6 py-4"><span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">{roleLabel(account.role)}</span></td>
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${account.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${account.is_active ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                          {account.is_active ? 'Active' : 'Inactive'}
                        </span>
                        {account.is_active && account.must_change_password && <span className="inline-flex items-center gap-1 text-xs text-amber-700"><Lock className="h-3 w-3" /> Password change required</span>}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button
                        type="button"
                        disabled={updatingAccountId === account.id}
                        onClick={() => handleToggleActive(account)}
                        className={`rounded-lg px-3 py-2 text-sm font-semibold transition disabled:cursor-wait disabled:opacity-60 ${account.is_active ? 'text-rose-700 hover:bg-rose-50' : 'text-emerald-700 hover:bg-emerald-50'}`}
                      >
                        {updatingAccountId === account.id ? 'Saving...' : account.is_active ? 'Deactivate' : 'Reactivate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-sm" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="create-staff-title" className="my-auto w-full max-w-xl rounded-3xl border border-slate-100 bg-white p-6 shadow-2xl sm:p-8">
            <div className="mb-6 flex items-start justify-between gap-4">
              <div>
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><UserCheck className="h-5 w-5" /></span>
                <h2 id="create-staff-title" className="mt-3 text-xl font-bold text-slate-900">Create a staff account</h2>
                <p className="mt-1 text-sm text-slate-500">The staff member will choose a personal password at first sign-in.</p>
              </div>
              <button type="button" onClick={() => setIsCreateOpen(false)} aria-label="Close create staff account form" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-5 w-5" /></button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4">
              {actionError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{actionError}</div>}
              <FormField label="Full name">
                <input required minLength={2} maxLength={200} autoComplete="name" value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} className={inputClasses} placeholder="e.g. Anika Patel" />
              </FormField>
              <FormField label="Work email">
                <input required type="email" maxLength={254} autoComplete="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} className={inputClasses} placeholder="name@school.edu" />
              </FormField>
              <FormField label="Staff role">
                <select value={form.role} onChange={(event) => setForm((current) => ({ ...current, role: event.target.value }))} className={inputClasses}>
                  {staffRoles.map((role) => <option key={role} value={role}>{role}</option>)}
                </select>
              </FormField>
              <FormField label="Temporary password">
                <input required type="password" minLength={8} maxLength={128} autoComplete="new-password" value={form.temporary_password} onChange={(event) => setForm((current) => ({ ...current, temporary_password: event.target.value }))} className={inputClasses} placeholder="At least 8 characters" />
                <span className="mt-1.5 block text-xs font-normal normal-case tracking-normal text-slate-500">Use 8 or more characters. Share it securely with the staff member.</span>
              </FormField>

              <div className="flex gap-3 pt-2">
                <button type="button" disabled={isSaving} onClick={() => setIsCreateOpen(false)} className="w-1/2 rounded-xl bg-slate-100 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-200 disabled:opacity-60">Cancel</button>
                <button type="submit" disabled={isSaving} className="w-1/2 rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-70">{isSaving ? 'Creating...' : 'Create account'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

const inputClasses = 'mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10';

function FormField({ label, children }) {
  return <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600"><span className="mb-1 block">{label}</span>{children}</label>;
}

function MetricCard({ label, value, icon: Icon, accent = 'indigo' }) {
  const colors = {
    indigo: 'bg-indigo-50 text-indigo-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    slate: 'bg-slate-100 text-slate-600',
  };
  return (
    <article className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${colors[accent]}`}><Icon className="h-5 w-5" /></span>
      <div><p className="text-sm text-slate-500">{label}</p><p className="mt-0.5 text-2xl font-bold text-slate-900">{value}</p></div>
    </article>
  );
}
