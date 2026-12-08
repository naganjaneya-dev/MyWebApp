export const announcements = [
  {
    id: 'mid-term-examinations',
    title: 'Mid-Term Examinations Schedule',
    date: '2026-11-12',
    category: 'Academics',
    urgent: true,
    isNew: true,
    audience: 'Students, parents, and teachers',
    summary: 'The mid-term examination timetable is now available for all grades.',
    content: 'Mid-term examinations begin on November 12. Students should check their subject timetable, arrive 15 minutes early, and bring their school ID card. Teachers are requested to complete the seating plan and invigilation roster before the first examination day.',
  },
  {
    id: 'science-fair-registration',
    title: 'Annual Science Fair Registration Open',
    date: '2026-11-15',
    category: 'Events',
    urgent: false,
    isNew: true,
    audience: 'Students in Grades 6 to 12',
    summary: 'Individual and team registrations are open for the annual school science fair.',
    content: 'Students can register an individual project or a team project through their class teacher. Each submission must include a project title, a short abstract, and the names of participating students. Registration closes at 5:00 PM on November 15.',
  },
  {
    id: 'grade-10-parent-meeting',
    title: 'Parent-Teacher Meeting for Grade 10',
    date: '2026-11-18',
    category: 'Meeting',
    urgent: false,
    isNew: true,
    audience: 'Grade 10 parents and teachers',
    summary: 'A progress-review meeting will be held to discuss Grade 10 academic preparation.',
    content: 'The Grade 10 parent-teacher meeting will begin at 3:30 PM in the school auditorium. Parents can discuss academic progress, attendance, and exam preparation with subject teachers. Please bring the student diary for notes and follow-up actions.',
  },
  {
    id: 'fee-payment-deadline',
    title: 'November Fee Payment Deadline',
    date: '2026-11-20',
    category: 'Fees',
    urgent: true,
    isNew: false,
    audience: 'Parents and guardians',
    summary: 'Please complete November fee payments by the published due date.',
    content: 'November tuition fees are due by November 20. Payments can be completed through the fee payment section of the portal or at the accounts office during school hours. Contact the accounts office if you need help with a payment reference or receipt.',
  },
  {
    id: 'faculty-development-workshop',
    title: 'Faculty Development Workshop',
    date: '2026-11-25',
    category: 'Academics',
    urgent: false,
    isNew: false,
    audience: 'Teaching staff',
    summary: 'Teaching staff are invited to a workshop on assessment and classroom feedback.',
    content: 'The academic department will host a faculty development workshop at 10:00 AM in the conference room. The session will cover formative assessment, useful feedback practices, and practical planning for the next term.',
  },
  {
    id: 'cultural-festival',
    title: 'Annual Cultural Festival',
    date: '2026-12-05',
    category: 'Events',
    urgent: false,
    isNew: false,
    audience: 'All students, parents, and staff',
    summary: 'Save the date for an afternoon celebrating student music, art, and performance.',
    content: 'The annual cultural festival will be held on December 5 at 4:00 PM. Families are welcome to attend. Programme details, student participation lists, and venue guidance will be shared by the activity coordinators.',
  },
];

export const ANNOUNCEMENT_CATEGORIES = ['Academics', 'Events', 'Meeting', 'Fees'];

export const announcementCategories = ['All', ...new Set(announcements.map((announcement) => announcement.category))];

export function announcementsForRole(role, { linkedGrades = [] } = {}) {
  if (String(role ?? '').trim().toLowerCase() !== 'parent') return announcements;

  const childGradeNumbers = new Set(linkedGrades
    .map((grade) => Number(String(grade ?? '').match(/\d+/)?.[0]))
    .filter(Number.isFinite));

  return announcements.filter((announcement) => {
    const audience = String(announcement.audience ?? '');
    const gradeRange = audience.match(/grades?\s+(\d+)\s+(?:to|-)\s+(\d+)/i);
    if (gradeRange) {
      const firstGrade = Number(gradeRange[1]);
      const lastGrade = Number(gradeRange[2]);
      return [...childGradeNumbers].some((grade) => grade >= firstGrade && grade <= lastGrade);
    }

    const specificGrade = audience.match(/\bgrade\s+(\d+)\b/i);
    if (specificGrade) return childGradeNumbers.has(Number(specificGrade[1]));

    return /parents?|guardians|families/i.test(audience);
  });
}
