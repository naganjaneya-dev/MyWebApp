import { getPasswordStrength, NEW_PASSWORD_GUIDANCE } from '../utils/passwordStrength';

export default function PasswordStrengthMeter({ password }) {
  const { passed, isStrong } = getPasswordStrength(password);

  return (
    <>
      <span className="mt-1.5 block text-xs text-slate-500">{NEW_PASSWORD_GUIDANCE}</span>
      <div className="mt-2 flex items-center gap-3" aria-live="polite">
        <div
          className="flex flex-1 gap-1.5"
          role="meter"
          aria-label="Password strength"
          aria-valuemin={0}
          aria-valuemax={3}
          aria-valuenow={passed}
          aria-valuetext={isStrong ? 'Strong' : 'Weak'}
        >
          {[0, 1, 2].map((segment) => (
            <span
              key={segment}
              className={`h-1.5 flex-1 rounded-full ${
                segment < Math.max(1, passed)
                  ? isStrong ? 'bg-emerald-500' : passed === 2 ? 'bg-amber-500' : 'bg-rose-500'
                  : 'bg-slate-200'
              }`}
            />
          ))}
        </div>
        <span className={`text-xs font-semibold ${isStrong ? 'text-emerald-700' : 'text-rose-600'}`}>
          {isStrong ? 'Strong' : 'Weak'}
        </span>
      </div>
    </>
  );
}
