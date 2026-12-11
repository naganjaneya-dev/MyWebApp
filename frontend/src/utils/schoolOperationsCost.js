export const SCHOOL_OPERATIONS_COST_STORAGE_KEY = 'correspondent-school-operations-cost-v1';

export const OPERATIONS_COST_CATEGORIES = [
  { id: 'payroll', label: 'Payroll (all staff)' },
  { id: 'rent', label: 'Rent or loan instalment' },
  { id: 'utilities', label: 'Electricity, water and internet' },
  { id: 'materials', label: 'Teaching materials and stationery' },
  { id: 'maintenance', label: 'Maintenance and cleaning' },
  { id: 'communication', label: 'Parent communication (SMS, WhatsApp, printing)' },
  { id: 'software', label: 'Software and subscriptions' },
  { id: 'transport', label: 'Transport' },
  { id: 'other', label: 'Other' },
];

export function createExampleOperationsCostModel() {
  return {
    costs: {
      payroll: 1210000,
      rent: 180000,
      utilities: 65000,
      materials: 40000,
      maintenance: 55000,
      communication: 12000,
      software: 15000,
      transport: 140000,
      other: 30000,
    },
    students: 620,
    annualFee: 48000,
    collectionRate: 89,
    surplusRate: 8,
  };
}

export function normalizeOperationsCostModel(saved) {
  const fallback = createExampleOperationsCostModel();
  const safeNumber = (value, defaultValue, maximum = Number.MAX_SAFE_INTEGER) => {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? Math.min(number, maximum) : defaultValue;
  };

  const costs = {};
  OPERATIONS_COST_CATEGORIES.forEach(({ id }) => {
    costs[id] = safeNumber(saved?.costs?.[id], fallback.costs[id]);
  });

  return {
    costs,
    students: safeNumber(saved?.students, fallback.students),
    annualFee: safeNumber(saved?.annualFee, fallback.annualFee),
    collectionRate: safeNumber(saved?.collectionRate, fallback.collectionRate, 100),
    surplusRate: safeNumber(saved?.surplusRate, fallback.surplusRate, 1000),
  };
}

export function loadOperationsCostModel() {
  try {
    const raw = window.localStorage.getItem(SCHOOL_OPERATIONS_COST_STORAGE_KEY);
    if (raw) return { model: normalizeOperationsCostModel(JSON.parse(raw)), saved: true };
  } catch {
    // Keep the calculator usable with example values if storage is unavailable or invalid.
  }
  return { model: createExampleOperationsCostModel(), saved: false };
}

export function calculateOperationsCost(model) {
  const annualMonths = 12;
  const students = Math.max(0, Number(model.students) || 0);
  const annualFee = Math.max(0, Number(model.annualFee) || 0);
  const collectionRate = Math.min(100, Math.max(0, Number(model.collectionRate) || 0));
  const surplusRate = Math.max(0, Number(model.surplusRate) || 0);
  const monthlyCost = OPERATIONS_COST_CATEGORIES.reduce(
    (total, category) => total + Math.max(0, Number(model.costs[category.id]) || 0),
    0,
  );
  const annualBudget = monthlyCost * annualMonths;
  const collectionFactor = collectionRate / 100;
  const collectedIncome = students * annualFee * collectionFactor;
  const feeIncomeCapacity = students * collectionFactor;
  const categories = OPERATIONS_COST_CATEGORIES.map((category) => {
    const monthly = Math.max(0, Number(model.costs[category.id]) || 0);
    const annual = monthly * annualMonths;
    return {
      ...category,
      monthly,
      annual,
      perStudent: students > 0 ? annual / students : null,
      share: monthlyCost > 0 ? monthly / monthlyCost * 100 : 0,
    };
  });

  return {
    categories,
    monthlyCost,
    annualBudget,
    students,
    annualFee,
    collectionRate,
    surplusRate,
    costPerStudent: students > 0 ? annualBudget / students : null,
    monthlyCostPerStudent: students > 0 ? monthlyCost / students : null,
    breakEvenFee: feeIncomeCapacity > 0 ? Math.floor(annualBudget / feeIncomeCapacity) : null,
    feeWithSurplus: feeIncomeCapacity > 0
      ? Math.floor(annualBudget * (1 + surplusRate / 100) / feeIncomeCapacity)
      : null,
    expectedSurplus: collectedIncome - annualBudget,
    payrollShare: monthlyCost > 0
      ? Math.max(0, Number(model.costs.payroll) || 0) / monthlyCost * 100
      : 0,
  };
}
