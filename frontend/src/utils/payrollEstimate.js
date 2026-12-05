export const PAYROLL_ESTIMATE_STORAGE_KEY = 'correspondent-payroll-estimate-v1';

export function createExamplePayrollModel() {
  return {
    students: 620,
    salaryMonths: 12,
    scenarioA: 5,
    scenarioB: 10,
    roles: [
      { id: 'principal', name: 'Principal', teaching: false, people: 1, basicPay: 52000, allowance: 18000, deductionRate: 12, employerRate: 13 },
      { id: 'pgt', name: 'PGT teacher', teaching: true, people: 8, basicPay: 32000, allowance: 9000, deductionRate: 12, employerRate: 13 },
      { id: 'tgt', name: 'TGT teacher', teaching: true, people: 14, basicPay: 26000, allowance: 7000, deductionRate: 12, employerRate: 13 },
      { id: 'prt', name: 'PRT teacher', teaching: true, people: 12, basicPay: 20000, allowance: 5000, deductionRate: 12, employerRate: 13 },
      { id: 'office', name: 'Office and admin', teaching: false, people: 4, basicPay: 16000, allowance: 4000, deductionRate: 12, employerRate: 13 },
      { id: 'support', name: 'Support staff', teaching: false, people: 9, basicPay: 11000, allowance: 2000, deductionRate: 0, employerRate: 0 },
    ],
  };
}

export function normalizePayrollModel(saved) {
  const defaults = createExamplePayrollModel();
  const numericFields = ['students', 'salaryMonths', 'scenarioA', 'scenarioB'];
  const normalized = {};
  numericFields.forEach((field) => {
    const fallback = defaults[field];
    const value = Number(saved?.[field]);
    normalized[field] = Number.isFinite(value) && value >= 0 ? value : fallback;
  });

  normalized.roles = Array.isArray(saved?.roles)
    ? saved.roles.slice(0, 60).map((role, index) => {
      const fallback = defaults.roles[index] || {
        id: `saved-role-${index}`,
        name: 'Staff role',
        teaching: false,
        people: 0,
        basicPay: 0,
        allowance: 0,
        deductionRate: 0,
        employerRate: 0,
      };
      const safeNumber = (field) => {
        const value = Number(role?.[field]);
        return Number.isFinite(value) && value >= 0 ? value : fallback[field];
      };
      return {
        id: String(role?.id || fallback.id),
        name: String(role?.name ?? fallback.name).slice(0, 100),
        teaching: Boolean(role?.teaching),
        people: safeNumber('people'),
        basicPay: safeNumber('basicPay'),
        allowance: safeNumber('allowance'),
        deductionRate: safeNumber('deductionRate'),
        employerRate: safeNumber('employerRate'),
      };
    })
    : defaults.roles;

  return normalized;
}

export function loadPayrollEstimate() {
  try {
    const raw = window.localStorage.getItem(PAYROLL_ESTIMATE_STORAGE_KEY);
    if (raw) return { model: normalizePayrollModel(JSON.parse(raw)), saved: true };
  } catch {
    // Fall back to example values when local storage is unavailable or invalid.
  }
  return { model: createExamplePayrollModel(), saved: false };
}

function asNumber(value) {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) && numericValue > 0 ? numericValue : 0;
}

export function calculatePayroll(model) {
  const rows = model.roles.map((role) => {
    const people = Math.floor(asNumber(role.people));
    const basicPay = asNumber(role.basicPay);
    const allowance = asNumber(role.allowance);
    const deductionEach = basicPay * asNumber(role.deductionRate) / 100;
    const employerEach = basicPay * asNumber(role.employerRate) / 100;
    const grossEach = basicPay + allowance;
    const takeHomeEach = grossEach - deductionEach;
    const costEach = grossEach + employerEach;

    return {
      ...role,
      people,
      grossEach,
      takeHomeEach,
      costEach,
      monthlyGross: grossEach * people,
      monthlyTakeHome: takeHomeEach * people,
      monthlyCost: costEach * people,
    };
  });

  const total = rows.reduce((summary, row) => ({
    staff: summary.staff + row.people,
    teachingStaff: summary.teachingStaff + (row.teaching ? row.people : 0),
    monthlyGross: summary.monthlyGross + row.monthlyGross,
    monthlyTakeHome: summary.monthlyTakeHome + row.monthlyTakeHome,
    monthlyCost: summary.monthlyCost + row.monthlyCost,
    monthlyTeacherCost: summary.monthlyTeacherCost + (row.teaching ? row.monthlyCost : 0),
  }), {
    staff: 0,
    teachingStaff: 0,
    monthlyGross: 0,
    monthlyTakeHome: 0,
    monthlyCost: 0,
    monthlyTeacherCost: 0,
  });

  const students = asNumber(model.students);
  const salaryMonths = asNumber(model.salaryMonths);
  const annualCost = total.monthlyCost * salaryMonths;
  return {
    rows,
    ...total,
    students,
    salaryMonths,
    annualCost,
    costPerStudent: students ? annualCost / students : null,
    studentsPerTeacher: total.teachingStaff ? students / total.teachingStaff : null,
    teacherCostPerStudent: students ? total.monthlyTeacherCost * salaryMonths / students : null,
  };
}
