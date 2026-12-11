export const NEW_PASSWORD_GUIDANCE = 'Use at least 8 characters with at least one number and at least one special character';

export function getPasswordStrength(password = '') {
  const criteria = [
    password.length >= 8,
    /[0-9]/.test(password),
    /[^A-Za-z0-9\s]/.test(password),
  ];
  const passed = criteria.filter(Boolean).length;

  return {
    passed,
    isStrong: passed === criteria.length,
  };
}
