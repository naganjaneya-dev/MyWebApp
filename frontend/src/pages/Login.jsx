import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Shield, ShieldCheck, UserCheck, GraduationCap, Users, CreditCard, Lock, Mail, ArrowRight, CheckCircle2 } from '../components/Icons';
import APIClient from '../api/client';
import { formatDisplayName } from '../utils/displayName';
import { initializeCurrencyPreference } from '../utils/currency';
import { canManageAccountPages, normalizeRole } from '../utils/roles';
import { getLoginCopy, loginLanguages } from '../utils/loginLocalization';

export default function Login() {
  const [role, setRole] = useState('admin');
  const [language, setLanguage] = useState(() => {
    const savedLanguage = window.localStorage.getItem('login_language');
    return loginLanguages.some((item) => item.code === savedLanguage) ? savedLanguage : 'en';
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const copy = getLoginCopy(language);

  const roles = [
    { id: 'admin', label: copy.roles.admin, icon: Shield, color: 'bg-indigo-600 text-white' },
    { id: 'super_admin', label: copy.roles.super_admin, icon: ShieldCheck, color: 'bg-violet-700 text-white' },
    { id: 'teacher', label: copy.roles.teacher, icon: UserCheck, color: 'bg-emerald-600 text-white' },
    { id: 'student', label: copy.roles.student, icon: GraduationCap, color: 'bg-amber-600 text-white' },
    { id: 'parent', label: copy.roles.parent, icon: Users, color: 'bg-purple-600 text-white' },
    { id: 'back_office', label: copy.roles.back_office, icon: CreditCard, color: 'bg-cyan-700 text-white' },
    { id: 'front_office', label: copy.roles.front_office, icon: Users, color: 'bg-teal-700 text-white' },
  ];
  const selectedRoleName = roles.find((item) => item.id === role)?.label || 'School User';

  useEffect(() => {
    window.localStorage.setItem('login_language', language);
  }, [language]);

  const handleRoleChange = (selectedRole) => {
    setRole(selectedRole);
    setError('');
  };

  const getLoginErrorMessage = (requestError) => {
    const { response } = requestError;

    if (!response) {
      return copy.errors.network;
    }

    if (response.status === 401) {
      if (role === 'parent') {
        return copy.errors.parent;
      }
      return copy.errors.credentials;
    }

    if (response.status === 403) {
      const detail = typeof response.data?.detail === 'string' ? response.data.detail.toLowerCase() : '';
      return detail.includes('inactive') ? copy.errors.inactive : copy.errors.roleMismatch;
    }

    if (response.status >= 500) {
      return copy.errors.server;
    }

    return copy.errors.generic;
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const { data } = await APIClient.post('/auth/login', {
        email: email.trim(),
        password,
        expected_role: role,
      });

      const authenticatedRole = normalizeRole(data.role);
      localStorage.setItem('access_token', data.access_token);
      localStorage.setItem('refresh_token', data.refresh_token);
      localStorage.setItem('role', authenticatedRole);
      localStorage.setItem('account_role', data.account_role || '');
      localStorage.setItem('user_name', formatDisplayName(data.name));
      localStorage.setItem('user_email', data.email || email.trim());
      localStorage.setItem('must_change_password', String(Boolean(data.must_change_password)));
      const landingPath = authenticatedRole === 'super_admin'
        ? '/dashboard'
        : canManageAccountPages(data.account_role)
          ? '/user-accounts'
          : '/dashboard';
      localStorage.setItem('post_login_path', landingPath);
      initializeCurrencyPreference();
      navigate(data.must_change_password ? '/change-password' : landingPath);
    } catch (requestError) {
      setError(getLoginErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    document.title = `${selectedRoleName} ${copy.loginTitle} | Education Academy`;
  }, [selectedRoleName, copy.loginTitle]);

  return (
    <div className="login-surface min-h-screen flex flex-col lg:flex-row" lang={language} dir={copy.direction || 'ltr'}>
      {/* Left Branding / Hero Column */}
      <div className="relative flex flex-col justify-between overflow-hidden bg-slate-900 p-6 sm:p-10 lg:w-1/2 lg:p-16">
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: "url('/school-library-background.png')" }}
        />
        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-br from-black/50 via-black/35 to-black/55" />

        <div className="relative z-10 flex items-center space-x-3">
          <img src="/school-crest-logo.png" alt="Ranji School Info seal" className="h-14 w-14 shrink-0 object-contain drop-shadow-lg" />
          <div>
            <h1 className="text-2xl font-extrabold text-white tracking-tight m-0">Education Academy</h1>
            <p className="text-xs text-indigo-300 font-medium tracking-wide uppercase">{copy.platform}</p>
          </div>
        </div>

        <div className="relative z-10 my-auto hidden py-12 lg:block">
          <span className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-xs font-semibold mb-6">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{copy.trusted}</span>
          </span>
          <h2 className="text-4xl lg:text-5xl font-extrabold text-white tracking-tight leading-tight mb-6">
            {copy.empowering} <br />
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-purple-400">
              {copy.simplifying}
            </span>
          </h2>
          <p className="text-slate-300 text-base lg:text-lg max-w-lg leading-relaxed">
            {copy.description}
          </p>
        </div>

        <div className="relative z-10 hidden text-xs text-slate-400 lg:block">
          &copy; 2026 EduCore Systems Inc. {copy.copyright}
        </div>
      </div>

      {/* Right Login Form Column */}
      <div className="login-panel-surface flex items-center justify-center p-5 sm:p-8 lg:w-1/2 lg:p-16">
        <div className="w-full max-w-md">
          <div className="mb-8">
            <div className="mb-6 flex justify-end">
              {role === 'parent' && (
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                  <span>{copy.language}</span>
                  <select
                    value={language}
                    onChange={(event) => {
                      setLanguage(event.target.value);
                      setError('');
                    }}
                    aria-label={copy.language}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-600/10"
                    dir="ltr"
                  >
                    {loginLanguages.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}
                  </select>
                </label>
              )}
            </div>
            <h3 className="text-2xl lg:text-3xl font-bold text-slate-900 tracking-tight mb-2">{copy.welcome}</h3>
            <p className="text-sm text-slate-500">{copy.signInIntro}</p>
          </div>

          {/* Role selector tabs */}
          <div className="grid grid-cols-3 gap-1.5 mb-8 bg-indigo-100/65 p-1.5 rounded-2xl ring-1 ring-indigo-100/80 sm:grid-cols-4">
            {roles.map((r) => {
              const Icon = r.icon;
              const isSelected = role === r.id;
              return (
                <button
                  key={r.id}
                  className={`flex flex-col items-center justify-center py-2.5 px-1 rounded-xl text-xs font-semibold transition-all duration-200 ${
                    role === r.id
                      ? 'bg-indigo-50/90 text-indigo-700 shadow-md shadow-indigo-200/70 ring-1 ring-indigo-100'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-violet-100/55'
                  }`}
                  type="button"
                  onClick={() => handleRoleChange(r.id)}
                  aria-pressed={isSelected}
                >
                  <Icon className={`w-4 h-4 mb-1 ${isSelected ? (r.id === 'parent' ? 'text-emerald-600' : 'text-indigo-600') : 'text-slate-500'}`} />
                  <span>{r.label}</span>
                </button>
              );
            })}
          </div>

          <form onSubmit={handleLogin} className="space-y-5">
            {error && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
                {error}
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-2">
                {copy.email}
              </label>
              <div className="relative flex items-center">
                <Mail className="absolute left-4 w-5 h-5 text-slate-400" />
                <input
                  type="email"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 pl-12 text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10 transition-all font-medium"
                  placeholder={copy.emailPlaceholder}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                  {copy.password}
                </label>
                <a href="#" className="text-xs font-semibold text-indigo-600 hover:text-indigo-700">
                  {copy.forgotPassword}
                </a>
              </div>
              <div className="relative flex items-center">
                <Lock className="absolute left-4 w-5 h-5 text-slate-400" />
                <input
                  type="password"
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 pl-12 text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10 transition-all font-medium"
                  placeholder="••••••••"
                />
              </div>
              <p className="mt-2 text-xs text-slate-500">
                {['admin', 'super_admin', 'teacher', 'front_office', 'back_office'].includes(role) ? copy.staffHint : copy.studentHint}
              </p>
            </div>

            <div className="flex items-center justify-between text-sm">
              <label className="flex items-center space-x-2 cursor-pointer">
                <input type="checkbox" defaultChecked className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
                <span className="text-slate-600 text-xs font-medium">{copy.remember}</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-3.5 px-4 rounded-xl shadow-lg shadow-indigo-600/30 flex items-center justify-center space-x-2 transition-all duration-200 hover:shadow-indigo-600/50 active:scale-[0.99]"
            >
              {loading ? (
                <div role="status" aria-label={copy.signingIn} className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
              ) : (
                <>
                  <span>{copy.signInAs.replace('{role}', selectedRoleName)}</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-8 pt-6 border-t border-slate-100 text-center">
            <p className="text-xs text-slate-500">
              {copy.roleHelp}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
