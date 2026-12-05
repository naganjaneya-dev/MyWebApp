export const SCHOOL_CAPACITY_STORAGE_KEY = 'correspondent-school-capacity-plan-v1';
export const SQFT_PER_SQM = 10.7639;

export function createExampleCapacityModel() {
  return {
    classrooms: 24,
    areaUnit: 'sqft',
    averageClassroomArea: 480,
    usableFloorShare: 85,
    floorAreaPerStudent: 10.76,
    maxStudentsPerSection: 40,
    teachingPeriodsPerSection: 48,
    teachingPeriodsPerTeacher: 30,
    classes: [
      { id: 'nursery', name: 'Nursery', enrolled: 52, expected: 30 },
      { id: 'class-1', name: 'Class 1', enrolled: 78, expected: 6 },
      { id: 'class-2', name: 'Class 2', enrolled: 74, expected: 4 },
      { id: 'class-3', name: 'Class 3', enrolled: 81, expected: 3 },
      { id: 'class-4', name: 'Class 4', enrolled: 74, expected: 0 },
      { id: 'class-5', name: 'Class 5', enrolled: 90, expected: 0 },
      { id: 'class-6', name: 'Class 6', enrolled: 80, expected: 0 },
      { id: 'class-7', name: 'Class 7', enrolled: 69, expected: 0 },
      { id: 'class-8', name: 'Class 8', enrolled: 64, expected: 0 },
    ],
  };
}

export function normalizeCapacityModel(saved) {
  const fallback = createExampleCapacityModel();
  const safeNumber = (value, defaultValue) => {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : defaultValue;
  };
  const numericFields = [
    'classrooms',
    'averageClassroomArea',
    'usableFloorShare',
    'floorAreaPerStudent',
    'maxStudentsPerSection',
    'teachingPeriodsPerSection',
    'teachingPeriodsPerTeacher',
  ];
  const normalized = {
    areaUnit: saved?.areaUnit === 'sqm' ? 'sqm' : fallback.areaUnit,
  };
  numericFields.forEach((field) => {
    normalized[field] = safeNumber(saved?.[field], fallback[field]);
  });
  normalized.classes = Array.isArray(saved?.classes)
    ? saved.classes.slice(0, 40).map((schoolClass, index) => {
      const example = fallback.classes[index] || {};
      return {
        id: String(schoolClass?.id || `saved-class-${index}`),
        name: String(schoolClass?.name ?? example.name ?? `Class ${index + 1}`).slice(0, 80),
        enrolled: safeNumber(schoolClass?.enrolled, example.enrolled ?? 0),
        expected: safeNumber(schoolClass?.expected, example.expected ?? 0),
      };
    })
    : fallback.classes;
  return normalized;
}

export function loadCapacityPlan() {
  try {
    const raw = window.localStorage.getItem(SCHOOL_CAPACITY_STORAGE_KEY);
    if (raw) return { model: normalizeCapacityModel(JSON.parse(raw)), saved: true };
  } catch {
    // Fall back to example inputs when local storage is unavailable or invalid.
  }
  return { model: createExampleCapacityModel(), saved: false };
}

export function calculateCapacity(model) {
  const nonNegative = (value) => Math.max(0, Number(value) || 0);
  const nonNegativeInteger = (value) => Math.floor(nonNegative(value));
  const usableArea = nonNegative(model.averageClassroomArea) * nonNegative(model.usableFloorShare) / 100;
  const floorAreaPerStudent = nonNegative(model.floorAreaPerStudent);
  const areaBasedSeats = floorAreaPerStudent > 0
    ? Math.floor(usableArea / floorAreaPerStudent)
    : 0;
  const safeSeatsPerClassroom = Math.max(0, Math.min(
    nonNegativeInteger(model.maxStudentsPerSection),
    areaBasedSeats,
  ));
  const classes = model.classes.map((schoolClass) => {
    const students = nonNegativeInteger(schoolClass.enrolled) + nonNegativeInteger(schoolClass.expected);
    const sections = students === 0
      ? 0
      : safeSeatsPerClassroom > 0
        ? Math.ceil(students / safeSeatsPerClassroom)
        : null;
    return {
      ...schoolClass,
      students,
      sections,
      averagePerSection: sections ? students / sections : 0,
    };
  });
  const studentsNow = model.classes.reduce((total, schoolClass) => total + nonNegativeInteger(schoolClass.enrolled), 0);
  const expectedStudents = model.classes.reduce((total, schoolClass) => total + nonNegativeInteger(schoolClass.expected), 0);
  const totalStudents = studentsNow + expectedStudents;
  const sectionsRequired = classes.some((schoolClass) => schoolClass.sections === null)
    ? null
    : classes.reduce((total, schoolClass) => total + schoolClass.sections, 0);
  const classrooms = nonNegativeInteger(model.classrooms);
  const teachingPeriodsPerSection = nonNegative(model.teachingPeriodsPerSection);
  const teachingPeriodsPerTeacher = nonNegative(model.teachingPeriodsPerTeacher);
  const maximumCapacity = classrooms * safeSeatsPerClassroom;
  const teachersRequired = sectionsRequired !== null && teachingPeriodsPerTeacher > 0
    ? Math.ceil(sectionsRequired * teachingPeriodsPerSection / teachingPeriodsPerTeacher)
    : null;

  return {
    classes,
    classrooms,
    classCount: model.classes.length,
    safeSeatsPerClassroom,
    areaBasedSeats,
    maximumCapacity,
    studentsNow,
    expectedStudents,
    totalStudents,
    seatsAvailable: maximumCapacity - totalStudents,
    sectionsRequired,
    teachersRequired,
  };
}
