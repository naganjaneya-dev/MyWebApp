import { getDirectoryPermissions, normalizeRole } from '../utils/roles';

export default function useDirectoryPermissions(roleValue = localStorage.getItem('role')) {
  const role = normalizeRole(roleValue);
  return { permissions: getDirectoryPermissions(role), loading: false, error: '', refresh: () => {} };
}
