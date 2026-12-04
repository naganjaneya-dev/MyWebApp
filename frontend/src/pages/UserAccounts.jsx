import { useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import APIClient from '../api/client';
import { CheckCircle2, Lock, Plus, Search, ShieldCheck, Users } from '../components/Icons';
import { canManageAccountPages, isManagementAccount, normalizeRole } from '../utils/roles';

const accountRoles = ['Principal', 'Correspondent', 'Front Office', 'Back Office'];
const emptyForm = {
  name: '',
  email: '',
  role: 'Principal',
  temporary_password: '',
};

const inputClasses = 'mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10';

function apiErrorMessage(error, fallback) {
  const detail = error.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) return detail.map((item) => item.msg).filter(Boolean).join(' ');
  return fallback;
}

function displayRole(role) {
  if (isManagementAccount(role)) return 'Management';
  const normalizedRole = normalizeRole(role);
  if (normalizedRole === 'super_admin') return 'Correspondent';
  return normalizedRole === 'admin' ? 'Principal' : String(role || '').replaceAll('_', ' ');
}

export default function UserAccounts() {
  const canManageUsers = canManageAccountPages(localStorage.getItem('account_role'));
  const [accounts, setAccounts] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!canManageUsers) return undefined;
    let isMounted = true;

    APIClient.get('/users/accounts')
      .then(({ data }) => {
        if (isMounted) setAccounts(data);
      })
      .catch((error) => {
        if (isMounted) setLoadError(apiErrorMessage(error, 'User accounts could not be loaded. Please try again.'));
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => { isMounted = false; };
  }, [canManageUsers]);

  const visibleAccounts = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return accounts;
    return accounts.filter((account) => [account.name, account.email, displayRole(account.role)]
      .some((value) => String(value || '').toLowerCase().includes(query)));
  }, [accounts, searchTerm]);

  if (!canManageUsers) return <Navigate to="/dashboard" replace />;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setIsSaving(true);
    setActionError('');
    setNotice('');

    try {
      const { data } = await APIClient.post('/users/accounts', form);
      setAccounts((current) => [...current, data].sort((a, b) => a.name.localeCompare(b.name)));
      setNotice(`${data.name} was added as a ${displayRole(data.role)}. They will be asked to change the temporary password at first sign-in.`);
      setForm(emptyForm);
    } catch (error) {
      setActionError(apiErrorMessage(error, 'The user account could not be created. Please try again.'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-7">
      <section className="rounded-3xl bg-gradient-to-r from-indigo-950 via-indigo-900 to-violet-800 p-7 text-white shadow-xl sm:p-9">
        <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-indigo-100"><ShieldCheck className="h-4 w-4" /> Account administration</span>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight">User Accounts</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-indigo-100">Create Correspondent, Principal, Front Office, and Back Office sign-in accounts. New users will set their own password after their first sign-in.</p>
      </section>

      {(notice || actionError || loadError) && (
        <div role={actionError || loadError ? 'alert' : 'status'} aria-live="polite" className={`rounded-2xl border px-4 py-3 text-sm ${actionError || loadError ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          {actionError || loadError || notice}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(19rem,0.85fr)_minmax(0,1.45fr)]">
        <section className="h-fit rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
          <div className="mb-6 flex items-start gap-3">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><Plus className="h-5 w-5" /></span>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Add a user</h2>
              <p className="mt-1 text-sm text-slate-500">Provide a school email and temporary password.</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <FormField label="Full name">
              <input required minLength={2} maxLength={200} autoComplete="name" value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} className={inputClasses} placeholder="e.g. Anika Patel" />
            </FormField>
            <FormField label="Work email">
              <input required type="email" maxLength={254} autoComplete="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} className={inputClasses} placeholder="name@school.edu" />
            </FormField>
            <FormField label="Account type">
              <select value={form.role} onChange={(event) => setForm((current) => ({ ...current, role: event.target.value }))} className={inputClasses}>
                {accountRoles.map((role) => <option key={role} value={role}>{role === 'Correspondent' ? 'Correspondent — Super Administrator' : role}</option>)}
              </select>
            </FormField>
            <FormField label="Temporary password">
              <input required type="password" minLength={8} maxLength={128} autoComplete="new-password" value={form.temporary_password} onChange={(event) => setForm((current) => ({ ...current, temporary_password: event.target.value }))} className={inputClasses} placeholder="At least 8 characters" />
              <span className="mt-1.5 block text-xs font-normal normal-case tracking-normal text-slate-500">Share it securely. The user must replace it at first sign-in.</span>
            </FormField>
            <button type="submit" disabled={isSaving} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-70">
              <Plus className="h-4 w-4" /> {isSaving ? 'Creating account...' : 'Create account'}
            </button>
          </form>
        </section>

        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col justify-between gap-4 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:px-6">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Administrator and office accounts</h2>
              <p className="mt-1 text-sm text-slate-500">{accounts.length} account{accounts.length === 1 ? '' : 's'} available.</p>
            </div>
            <label className="flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-500/10 sm:max-w-xs">
              <Search className="h-4 w-4 shrink-0 text-slate-400" />
              <input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Search accounts" aria-label="Search user accounts" className="w-full bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400" />
            </label>
          </div>

          {isLoading ? (
            <div role="status" className="p-10 text-center text-sm text-slate-500">Loading user accounts...</div>
          ) : loadError ? (
            <div className="p-10 text-center text-sm text-slate-500">Refresh the page to try loading user accounts again.</div>
          ) : visibleAccounts.length === 0 ? (
            <div className="p-10 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><Users className="h-6 w-6" /></div>
              <h3 className="mt-4 font-semibold text-slate-900">{searchTerm ? 'No matching accounts' : 'No accounts yet'}</h3>
              <p className="mt-1 text-sm text-slate-500">{searchTerm ? 'Try another name, email, or account type.' : 'Create the first administrator or office account using the form.'}</p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-slate-100 sm:hidden">
                {visibleAccounts.map((account) => (
                  <article key={account.id} className="min-w-0 px-5 py-4">
                    <p className="break-words font-semibold text-slate-900">{account.name}</p>
                    <p className="mt-1 break-all text-sm text-slate-500">{account.email}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className="max-w-full break-words rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">{displayRole(account.role)}</span>
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${account.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                        {account.is_active ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> : null}{account.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                    {account.is_active && account.must_change_password && <p className="mt-2 inline-flex max-w-full flex-wrap items-center gap-1 text-xs text-amber-700"><Lock className="h-3 w-3 shrink-0" /> Password change required</p>}
                  </article>
                ))}
              </div>

              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full min-w-[560px] text-left">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th scope="col" className="px-6 py-3.5 font-semibold">User</th>
                      <th scope="col" className="px-6 py-3.5 font-semibold">Account type</th>
                      <th scope="col" className="px-6 py-3.5 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleAccounts.map((account) => (
                      <tr key={account.id} className="hover:bg-slate-50/70">
                        <td className="px-6 py-4">
                          <p className="font-semibold text-slate-900">{account.name}</p>
                          <p className="mt-0.5 text-sm text-slate-500">{account.email}</p>
                        </td>
                        <td className="px-6 py-4"><span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">{displayRole(account.role)}</span></td>
                        <td className="px-6 py-4">
                          <div className="flex flex-col items-start gap-1.5">
                            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${account.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                              {account.is_active ? <CheckCircle2 className="h-3.5 w-3.5" /> : null}{account.is_active ? 'Active' : 'Inactive'}
                            </span>
                            {account.is_active && account.must_change_password && <span className="inline-flex items-center gap-1 text-xs text-amber-700"><Lock className="h-3 w-3" /> Password change required</span>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function FormField({ label, children }) {
  return <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600"><span className="mb-1 block">{label}</span>{children}</label>;
}
