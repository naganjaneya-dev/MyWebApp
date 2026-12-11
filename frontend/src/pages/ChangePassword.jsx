import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import APIClient from '../api/client';
import { formatDisplayName } from '../utils/displayName';
import { getPasswordStrength } from '../utils/passwordStrength';
import { normalizeRole } from '../utils/roles';
import { Eye, EyeOff } from '../components/Icons';
import PasswordStrengthMeter from '../components/PasswordStrengthMeter';

export default function ChangePassword() {
  const navigate = useNavigate();
  const role = normalizeRole(localStorage.getItem('role'));
  const roleName = localStorage.getItem('account_role')?.trim().toLowerCase() === 'management'
    ? 'Management'
    : role === 'admin'
      ? 'Principal'
      : role === 'super_admin'
        ? 'Correspondent'
        : role.split('_').filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join(' ') || 'School User';
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);

  useEffect(() => {
    document.title = `Change Password | ${roleName} | Education Academy`;
  }, [roleName]);

  if (!localStorage.getItem('access_token')) return <Navigate to="/login" replace />;
  if (localStorage.getItem('must_change_password') !== 'true') return <Navigate to="/dashboard" replace />;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.');
      return;
    }
    if (!getPasswordStrength(newPassword).isStrong) {
      setError('Use at least 8 characters with at least one number and at least one special character.');
      return;
    }

    setSaving(true);
    try {
      const { data } = await APIClient.post('/auth/change-password', {
        current_password: currentPassword,
        new_password: newPassword,
      });
      localStorage.setItem('access_token', data.access_token);
      localStorage.setItem('refresh_token', data.refresh_token);
      localStorage.setItem('role', normalizeRole(data.role));
      localStorage.setItem('account_role', data.account_role || localStorage.getItem('account_role') || '');
      localStorage.setItem('user_name', formatDisplayName(data.name));
      localStorage.setItem('user_email', data.email || '');
      localStorage.setItem('must_change_password', 'false');
      const landingPath = localStorage.getItem('post_login_path') === '/user-accounts'
        ? '/user-accounts'
        : '/dashboard';
      localStorage.removeItem('post_login_path');
      navigate(landingPath, { replace: true });
    } catch (requestError) {
      const detail = requestError.response?.data?.detail;
      setError(typeof detail === 'string' ? detail : 'Unable to change your password. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="app-surface flex min-h-screen items-center justify-center px-4 py-10">
      <section className="auth-card w-full max-w-md rounded-2xl border border-indigo-100 p-8 shadow-xl shadow-indigo-200/50">
        <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-600 text-xl font-bold text-white">E</div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Set a new password</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          For your security, replace the temporary mobile-number password before continuing.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
            Temporary password
            <input
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              required
              className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm normal-case tracking-normal text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10"
            />
          </label>
          <div className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
            <label htmlFor="first-login-new-password">New password</label>
            <span className="relative mt-2 block">
              <input
                id="first-login-new-password"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                minLength={8}
                maxLength={128}
                required
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 pr-12 text-sm normal-case tracking-normal text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((visible) => !visible)}
                aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                aria-pressed={showNewPassword}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 transition hover:text-indigo-600 focus:outline-none focus:text-indigo-600"
              >
                {showNewPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </span>
            <PasswordStrengthMeter password={newPassword} />
          </div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
            Confirm new password
            <input
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              minLength={8}
              maxLength={128}
              required
              className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm normal-case tracking-normal text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10"
            />
          </label>
          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-xl bg-indigo-600 px-4 py-3.5 font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-70"
          >
            {saving ? 'Saving…' : 'Save new password'}
          </button>
        </form>
      </section>
    </main>
  );
}
