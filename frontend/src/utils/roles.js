export function normalizeRole(value) {
  const role = String(value ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (role === 'administrator') return 'admin';
  if (role === 'principal') return 'admin';
  if (role === 'super_administrator') return 'super_admin';
  return role;
}

export const backOfficeRoles = ['back_office', 'accountant'];
export const frontOfficeRoles = ['front_office'];

export const isBackOfficeRole = (value) => backOfficeRoles.includes(normalizeRole(value));
export const isFrontOfficeRole = (value) => frontOfficeRoles.includes(normalizeRole(value));
export const isAdministratorRole = (value) => ['admin', 'super_admin'].includes(normalizeRole(value));

export function getDirectoryPermissions(value) {
  const role = normalizeRole(value);
  const isAdministrator = isAdministratorRole(role);
  const isFrontOffice = isFrontOfficeRole(role);
  const permissions = {
    view: isAdministrator || isFrontOffice,
    add: isFrontOffice,
    edit: isAdministrator,
  };

  return {
    students: { ...permissions },
    teachers: { ...permissions },
  };
}
