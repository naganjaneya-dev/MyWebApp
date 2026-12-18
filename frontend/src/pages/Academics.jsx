import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import APIClient from '../api/client';
import {
  AlertCircle,
  BookOpen,
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  GraduationCap,
  Plus,
  Search,
  Users,
  UserCheck,
  X,
} from '../components/Icons';

const inputClasses = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 outline-none transition focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10';

const todayKey = () => {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
};

const weekdays = [
  { id: 1, label: 'Monday' },
  { id: 2, label: 'Tuesday' },
  { id: 3, label: 'Wednesday' },
  { id: 4, label: 'Thursday' },
  { id: 5, label: 'Friday' },
  { id: 6, label: 'Saturday' },
  { id: 7, label: 'Sunday' },
];

const timetablePeriods = [
  ['08:30', '09:15'],
  ['09:15', '10:00'],
  ['10:00', '10:45'],
  ['11:00', '11:45'],
  ['11:45', '12:30'],
  ['13:00', '13:45'],
  ['13:45', '14:30'],
  ['14:30', '15:15'],
  ['15:30', '16:15'],
  ['16:15', '17:00'],
].map(([start_time, end_time]) => ({
  start_time,
  end_time,
  label: `${start_time} – ${end_time}`,
}));

const teachersAvailableForPeriod = (teachers, entries, dayOfWeek, startTime, endTime, excludeEntryId) => {
  if (!startTime || !endTime) return [];
  const busyTeacherIds = new Set(entries
    .filter((entry) => (
      Number(entry.day_of_week) === Number(dayOfWeek)
      && entry.teacher_id
      && String(entry.id) !== String(excludeEntryId ?? '')
      && entry.start_time < endTime
      && entry.end_time > startTime
    ))
    .map((entry) => String(entry.teacher_id)));

  return teachers.filter((teacher) => (
    !teacher.is_on_leave_today && !busyTeacherIds.has(String(teacher.id))
  ));
};

const displayDate = (date) => (date ? new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric',
}).format(new Date(`${date}T00:00:00`)) : 'Date not set');

const apiErrorMessage = (error, fallback) => {
  const detail = error.response?.data?.detail;
  if (error.response?.status === 404 && detail === 'Not Found' && error.config?.url?.includes('/academics/timetable')) {
    return 'The API currently running does not have the timetable save route. Restart it from the project root with .\\start-local.ps1, then try again.';
  }
  if (Array.isArray(detail)) return detail.map((item) => item.msg).join(' ');
  return typeof detail === 'string' ? detail : fallback;
};

const modalTitles = {
  year: 'Add Academic Year',
  class: 'Add Class & Section',
  section: 'Add Section',
  subject: 'Add Subject',
  assignment: 'Assign Subject & Teacher',
  class_subjects: 'Configure Class Subjects',
  timetable_entry: 'Add Timetable Lesson',
  edit_timetable_entry: 'Edit Timetable Lesson',
  exam: 'Schedule Examination',
  exam_subject: 'Schedule an Exam Subject',
};

function StatCard({ icon: Icon, title, value, detail, tone }) {
  const tones = {
    indigo: 'bg-indigo-50 text-indigo-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
    violet: 'bg-violet-50 text-violet-600',
  };

  return (
    <article className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
      <div className="flex items-start justify-between">
        <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${tones[tone]}`}>
          <Icon className="h-6 w-6" />
        </span>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-500">Live</span>
      </div>
      <p className="mt-5 text-sm font-medium text-slate-500">{title}</p>
      <p className="mt-1 text-3xl font-bold tracking-tight text-slate-900">{value}</p>
      <p className="mt-2 text-xs text-slate-400">{detail}</p>
    </article>
  );
}

function ModalField({ label, children }) {
  return (
    <label className="block space-y-2">
      <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">{label}</span>
      {children}
    </label>
  );
}

function AssignmentDetail({ label, value, helper }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className="mt-1 break-words text-sm font-semibold text-slate-800">{value}</p>
      {helper && <p className="mt-0.5 text-xs text-slate-500">{helper}</p>}
    </div>
  );
}

export default function Academics() {
  const [searchParams] = useSearchParams();
  const searchTerm = (searchParams.get('search') ?? '').trim().toLowerCase();
  const [data, setData] = useState(null);
  const [selectedYearId, setSelectedYearId] = useState('');
  const [assignmentClassId, setAssignmentClassId] = useState('');
  const [timetableSectionId, setTimetableSectionId] = useState('');
  const [reassignDay, setReassignDay] = useState(1);
  const [reassignPeriodStart, setReassignPeriodStart] = useState(timetablePeriods[0].start_time);
  const [reassignSubjectSelection, setReassignSubjectSelection] = useState('');
  const [reassignTeacherId, setReassignTeacherId] = useState(null);
  const [reassignError, setReassignError] = useState('');
  const [reassignNotice, setReassignNotice] = useState('');
  const [isReassigning, setIsReassigning] = useState(false);
  const [examScheduleId, setExamScheduleId] = useState('');
  const [examGradeId, setExamGradeId] = useState('');
  const [activeTab, setActiveTab] = useState('classes');
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [deletingSubjectId, setDeletingSubjectId] = useState('');
  const [savingClassTeacherId, setSavingClassTeacherId] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const role = (localStorage.getItem('role') ?? '').toLowerCase();
  const canManage = role === 'admin';

  useEffect(() => {
    let active = true;
    const requestId = window.setTimeout(async () => {
      setIsLoading(true);
      try {
        const params = selectedYearId ? { academic_year_id: selectedYearId } : {};
        const { data: response } = await APIClient.get('/academics', { params });
        if (!active) return;
        setData(response);
        if (!selectedYearId && response.selected_academic_year_id) {
          setSelectedYearId(response.selected_academic_year_id);
        }
        setLoadError('');
      } catch (error) {
        if (active) setLoadError(apiErrorMessage(error, 'Academic records could not be loaded. Check the API and try again.'));
      } finally {
        if (active) setIsLoading(false);
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(requestId);
    };
  }, [selectedYearId, refreshKey]);

  const groupedClasses = useMemo(() => {
    const groups = new Map();
    (data?.class_sections ?? []).forEach((row) => {
      if (!groups.has(row.class_id)) {
        groups.set(row.class_id, {
          id: row.class_id,
          name: row.class_name,
          displayOrder: row.display_order,
          sections: [],
        });
      }
      if (row.section_id) {
        groups.get(row.class_id).sections.push({
          id: row.section_id,
          name: row.section_name,
          studentCount: Number(row.student_count ?? 0),
          classTeacherId: row.class_teacher_id ?? '',
          classTeacher: row.class_teacher_name,
        });
      }
    });
    return [...groups.values()];
  }, [data]);

  const filteredClasses = groupedClasses.filter((item) => (
    !searchTerm || `${item.name} ${item.sections.map((section) => section.name).join(' ')}`.toLowerCase().includes(searchTerm)
  ));
  const filteredSubjects = (data?.subjects ?? []).filter((item) => (
    !searchTerm || `${item.name} ${item.code ?? ''} ${item.description ?? ''}`.toLowerCase().includes(searchTerm)
  ));
  const activeAssignmentClassId = groupedClasses.some((item) => item.id === assignmentClassId)
    ? assignmentClassId
    : '';
  const filteredAssignments = (data?.assignments ?? []).filter((item) => (
    activeAssignmentClassId
    && item.class_id === activeAssignmentClassId
    && (!searchTerm || `${item.subject_name} ${item.subject_code ?? ''} ${item.class_name} ${item.section_name} ${item.teacher_name ?? ''}`.toLowerCase().includes(searchTerm))
  ));
  const activeExamScheduleId = (data?.exams ?? []).some((exam) => exam.id === examScheduleId)
    ? examScheduleId
    : '';
  const selectedExamSchedule = (data?.exams ?? []).find((exam) => exam.id === activeExamScheduleId);
  const activeExamGradeId = groupedClasses.some((classItem) => classItem.id === examGradeId)
    ? examGradeId
    : '';
  const selectedExamGrade = groupedClasses.find((classItem) => classItem.id === activeExamGradeId);
  const selectedExamGradeSectionIds = new Set(
    (selectedExamGrade?.sections ?? []).map((section) => String(section.id)),
  );
  const hasExamFilters = Boolean(activeExamScheduleId && activeExamGradeId);
  const filteredExamPapers = (data?.exam_papers ?? []).filter((paper) => (
    hasExamFilters
    && paper.exam_id === activeExamScheduleId
    // Match through the section as well as the class. This keeps existing
    // papers visible while an API server with an older response shape is running.
    && selectedExamGradeSectionIds.has(String(paper.section_id))
    && (!searchTerm || `${paper.exam_name} ${paper.subject_name} ${paper.class_name} ${paper.section_name}`.toLowerCase().includes(searchTerm))
  ));
  const filteredExams = (data?.exams ?? []).filter((exam) => (
    hasExamFilters
    && exam.id === activeExamScheduleId
    && filteredExamPapers.some((paper) => paper.exam_id === exam.id)
    && (!searchTerm || exam.name.toLowerCase().includes(searchTerm) || filteredExamPapers.some((paper) => paper.exam_id === exam.id))
  ));
  const selectedExamClass = groupedClasses.find((item) => item.id === form.class_id);
  const scheduledSubjectOptions = (data?.subjects ?? []).filter((subject) => {
    if (!selectedExamClass?.sections.length) return false;
    return selectedExamClass.sections.every((section) => (
      (data?.assignments ?? []).some((assignment) => (
        assignment.section_id === section.id && assignment.subject_id === subject.id
      ))
    ));
  });
  const selectedExamClassSectionIds = new Set(
    (selectedExamClass?.sections ?? []).map((section) => String(section.id)),
  );
  const scheduledExamSubjectIds = new Set(
    (data?.exam_papers ?? [])
      .filter((paper) => (
        paper.exam_id === form.exam_id
        && selectedExamClassSectionIds.has(String(paper.section_id))
      ))
      .map((paper) => paper.subject_id),
  );
  const availableExamSubjectOptions = scheduledSubjectOptions.filter(
    (subject) => !scheduledExamSubjectIds.has(subject.id),
  );
  const selectedAcademicYear = (data?.academic_years ?? []).find((year) => year.id === selectedYearId);
  const isCurrentAcademicYear = Boolean(selectedAcademicYear?.is_current);
  const configuredClass = groupedClasses.find((item) => item.id === form.class_id);
  const configuredClassSectionIds = new Set((configuredClass?.sections ?? []).map((section) => section.id));
  const classSubjectCoverage = new Map();
  if (configuredClassSectionIds.size) {
    (data?.assignments ?? []).forEach((assignment) => {
      if (!configuredClassSectionIds.has(assignment.section_id)) return;
      classSubjectCoverage.set(
        assignment.subject_id,
        (classSubjectCoverage.get(assignment.subject_id) ?? 0) + 1,
      );
    });
  }
  const timetableSections = (data?.class_sections ?? []).filter((section) => section.section_id);
  const activeTimetableSectionId = timetableSections.some((section) => section.section_id === timetableSectionId)
    ? timetableSectionId
    : (timetableSections[0]?.section_id ?? '');
  const selectedTimetableSection = timetableSections.find((section) => section.section_id === activeTimetableSectionId);
  const sectionAssignments = (data?.assignments ?? []).filter((assignment) => assignment.section_id === activeTimetableSectionId);
  const hasSectionTimetableEntries = (data?.timetable_entries ?? []).some((entry) => entry.section_id === activeTimetableSectionId);
  const sectionTimetableEntries = (data?.timetable_entries ?? []).filter((entry) => (
    entry.section_id === activeTimetableSectionId
    && (!searchTerm || `${entry.subject_name} ${entry.teacher_name ?? ''} ${entry.room_number ?? ''}`.toLowerCase().includes(searchTerm))
  ));
  const reassignPeriod = timetablePeriods.find((period) => period.start_time === reassignPeriodStart) ?? timetablePeriods[0];
  const reassignPeriodEntries = (data?.timetable_entries ?? []).filter((entry) => (
    entry.section_id === activeTimetableSectionId
    && Number(entry.day_of_week) === Number(reassignDay)
    && entry.start_time === reassignPeriod.start_time
    && entry.end_time === reassignPeriod.end_time
  ));
  const reassignEntry = reassignPeriodEntries[0] ?? null;
  const reassignSectionOverlap = (data?.timetable_entries ?? []).find((entry) => (
    entry.section_id === activeTimetableSectionId
    && Number(entry.day_of_week) === Number(reassignDay)
    && entry.id !== reassignEntry?.id
    && entry.start_time < reassignPeriod.end_time
    && entry.end_time > reassignPeriod.start_time
  ));
  const availableReassignTeachers = teachersAvailableForPeriod(
    data?.teachers ?? [],
    data?.timetable_entries ?? [],
    reassignDay,
    reassignPeriod.start_time,
    reassignPeriod.end_time,
    reassignEntry?.id,
  );
  const activeReassignSubjectId = reassignEntry?.subject_id ?? (
    sectionAssignments.some((assignment) => assignment.subject_id === reassignSubjectSelection)
      ? reassignSubjectSelection
      : (sectionAssignments[0]?.subject_id ?? '')
  );
  const reassignSubjectAssignment = sectionAssignments.find((assignment) => assignment.subject_id === activeReassignSubjectId);
  const currentReassignTeacherIsAvailable = availableReassignTeachers.some((teacher) => (
    String(teacher.id) === String(reassignEntry?.teacher_id ?? '')
  ));
  const subjectTeacherIsAvailable = availableReassignTeachers.some((teacher) => (
    String(teacher.id) === String(reassignSubjectAssignment?.teacher_id ?? '')
  ));
  const suggestedReassignTeacherId = currentReassignTeacherIsAvailable
    ? reassignEntry.teacher_id
    : (subjectTeacherIsAvailable ? reassignSubjectAssignment.teacher_id : '');
  const reassignTeacherValue = reassignTeacherId ?? suggestedReassignTeacherId;
  const availableModalTeachers = teachersAvailableForPeriod(
    data?.teachers ?? [],
    data?.timetable_entries ?? [],
    form.day_of_week ?? 1,
    form.start_time,
    form.end_time,
    form.id,
  );
  const modalTeacherIsUnavailable = Boolean(form.teacher_id) && !availableModalTeachers.some((teacher) => (
    String(teacher.id) === String(form.teacher_id)
  ));
  const modalTeacherValue = modalTeacherIsUnavailable ? '' : (form.teacher_id ?? '');
  const modalSectionAssignments = (data?.assignments ?? []).filter((assignment) => assignment.section_id === form.section_id);
  const modalTimetableSubjectOptions = (data?.subjects ?? []).filter((subject) => (
    modalSectionAssignments.some((assignment) => assignment.subject_id === subject.id)
  ));

  const openModal = (type, initialValues = {}) => {
    setFormError('');
    setForm(initialValues);
    setModal(type);
  };

  const closeModal = () => {
    if (isSaving) return;
    setModal(null);
    setFormError('');
  };

  const setMultiSelectValue = (field, value, checked) => {
    setForm((current) => {
      const values = current[field] ?? [];
      return {
        ...current,
        [field]: checked
          ? [...new Set([...values, value])]
          : values.filter((item) => item !== value),
      };
    });
  };

  const submitForm = async (event) => {
    event.preventDefault();
    if (!modal) return;
    setIsSaving(true);
    setFormError('');

    try {
      let response;
      if (modal === 'year') {
        ({ data: response } = await APIClient.post('/academics/years', form));
        setSelectedYearId(response.id);
      } else if (modal === 'class') {
        await APIClient.post('/academics/classes', {
          ...form,
          academic_year_id: selectedYearId,
        });
      } else if (modal === 'section') {
        await APIClient.post(`/academics/classes/${form.classId}/sections`, {
          name: form.name,
          academic_year_id: selectedYearId,
        });
      } else if (modal === 'subject') {
        const subjectPayload = {
          name: form.name,
          code: form.code || null,
          description: form.description || null,
        };
        if (form.id) {
          await APIClient.put(`/academics/subjects/${form.id}`, subjectPayload);
        } else {
          await APIClient.post('/academics/subjects', subjectPayload);
        }
      } else if (modal === 'assignment') {
        await APIClient.post('/academics/assignments/bulk', {
          academic_year_id: selectedYearId,
          section_ids: form.section_ids ?? [],
          subject_ids: form.subject_ids ?? [],
          teacher_id: form.teacher_id || null,
        });
      } else if (modal === 'class_subjects') {
        await APIClient.post('/academics/class-subjects', {
          academic_year_id: selectedYearId,
          class_id: form.class_id,
          subject_ids: form.subject_ids ?? [],
        });
      } else if (modal === 'timetable_entry' || modal === 'edit_timetable_entry') {
        const timetablePayload = {
          academic_year_id: selectedYearId,
          section_id: form.section_id,
          subject_id: form.subject_id,
          teacher_id: availableModalTeachers.some((teacher) => String(teacher.id) === String(form.teacher_id ?? ''))
            ? form.teacher_id
            : null,
          day_of_week: Number(form.day_of_week),
          start_time: form.start_time,
          end_time: form.end_time,
          room_number: form.room_number?.trim() || null,
        };
        if (modal === 'edit_timetable_entry') {
          await APIClient.put(`/academics/timetable/${form.id}`, timetablePayload);
        } else {
          await APIClient.post('/academics/timetable', timetablePayload);
        }
      } else if (modal === 'exam') {
        await APIClient.post('/academics/exams', {
          ...form,
          academic_year_id: selectedYearId,
          end_date: form.end_date || null,
        });
      } else if (modal === 'exam_subject') {
        await APIClient.post(`/academics/exams/${form.exam_id}/subjects`, {
          class_id: form.class_id,
          subject_id: form.subject_id,
          exam_date: form.exam_date,
          max_marks: form.max_marks,
          passing_marks: form.passing_marks || null,
        });
      }

      setModal(null);
      setForm({});
      setRefreshKey((value) => value + 1);
    } catch (error) {
      const message = apiErrorMessage(error, 'The academic record could not be saved. Please try again.');
      if (modal === 'exam_subject' && message.includes('already scheduled for this class and examination')) {
        // The record exists already. Reload the selected schedule so it is shown
        // instead of leaving the user on a duplicate-submission error.
        setModal(null);
        setForm({});
        setRefreshKey((value) => value + 1);
      } else {
        setFormError(message);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const removeTimetableEntry = async (entryId) => {
    if (!window.confirm('Remove this lesson from the class timetable?')) return;
    try {
      await APIClient.delete(`/academics/timetable/${entryId}`);
      setRefreshKey((value) => value + 1);
      setLoadError('');
    } catch (error) {
      setLoadError(apiErrorMessage(error, 'The timetable lesson could not be removed.'));
    }
  };

  const saveReassignedPeriod = async () => {
    if (!selectedYearId || !activeTimetableSectionId || !activeReassignSubjectId || !reassignTeacherValue) return;
    setIsReassigning(true);
    setReassignError('');
    setReassignNotice('');
    try {
      if (reassignEntry) {
        await APIClient.patch(`/academics/timetable/${reassignEntry.id}/teacher`, {
          teacher_id: reassignTeacherValue,
        });
        setReassignNotice(`Teacher assigned to ${reassignPeriod.label} on ${weekdays.find((day) => day.id === Number(reassignDay))?.label}.`);
      } else {
        await APIClient.post('/academics/timetable/assign-period', {
          academic_year_id: selectedYearId,
          section_id: activeTimetableSectionId,
          subject_id: activeReassignSubjectId,
          teacher_id: reassignTeacherValue,
          day_of_week: Number(reassignDay),
          start_time: reassignPeriod.start_time,
          end_time: reassignPeriod.end_time,
          room_number: null,
        });
        setReassignNotice(`Period assigned for ${reassignPeriod.label} on ${weekdays.find((day) => day.id === Number(reassignDay))?.label}.`);
      }
      setReassignTeacherId(null);
      setRefreshKey((value) => value + 1);
    } catch (error) {
      setReassignError(apiErrorMessage(error, 'The period assignment could not be saved. Please try again.'));
    } finally {
      setIsReassigning(false);
    }
  };

  const removeAssignment = async (assignmentId) => {
    if (!window.confirm('Remove this subject assignment from the section?')) return;
    try {
      await APIClient.delete(`/academics/assignments/${assignmentId}`);
      setRefreshKey((value) => value + 1);
      setLoadError('');
    } catch (error) {
      setLoadError(apiErrorMessage(error, 'The assignment could not be removed.'));
    }
  };

  const removeSubject = async (subject) => {
    if (!window.confirm(`Delete subject “${subject.name}”? Subjects used by classes, homework, timetables, or exams must be removed from those records first.`)) return;
    setDeletingSubjectId(subject.id);
    setLoadError('');
    try {
      await APIClient.delete(`/academics/subjects/${subject.id}`);
      setRefreshKey((value) => value + 1);
    } catch (error) {
      setLoadError(apiErrorMessage(error, 'The subject could not be deleted.'));
    } finally {
      setDeletingSubjectId('');
    }
  };

  const assignClassTeacher = async (sectionId, teacherId) => {
    setSavingClassTeacherId(sectionId);
    setLoadError('');
    const teacher = (data?.teachers ?? []).find((item) => String(item.id) === teacherId);
    setData((current) => current ? {
      ...current,
      class_sections: current.class_sections.map((row) => (
        String(row.section_id) === sectionId
          ? { ...row, class_teacher_id: teacherId || null, class_teacher_name: teacher?.name ?? null }
          : row
      )),
    } : current);
    try {
      await APIClient.put(`/academics/sections/${sectionId}/class-teacher`, {
        teacher_id: teacherId || null,
      });
      setRefreshKey((value) => value + 1);
    } catch (error) {
      setLoadError(apiErrorMessage(error, 'The class teacher assignment could not be saved.'));
      setRefreshKey((value) => value + 1);
    } finally {
      setSavingClassTeacherId('');
    }
  };

  const tabs = [
    { id: 'classes', label: 'Classes & Sections', mobileLabel: 'Classes', count: data?.summary?.classes ?? 0, icon: Users },
    { id: 'subjects', label: 'Subjects & Teachers', mobileLabel: 'Subjects', count: data?.summary?.subjects ?? 0, icon: BookOpen },
    { id: 'timetable', label: 'Time Table', mobileLabel: 'Time Table', count: data?.summary?.timetable_entries ?? 0, icon: Clock },
    { id: 'reassign', label: 'Reassign Period', mobileLabel: 'Reassign', count: data?.timetable_entries?.filter((entry) => !entry.teacher_id).length ?? 0, icon: UserCheck },
    { id: 'exams', label: 'Examinations', mobileLabel: 'Exams', count: data?.summary?.exams ?? 0, icon: CalendarIcon },
  ];

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <BookOpen className="h-6 w-6" />
          </span>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Academics</h1>
            <p className="mt-1 text-sm text-slate-500">Manage academic years, classes, subjects, timetables, and examinations</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="sr-only" htmlFor="academic-year-select">Academic year</label>
          <select
            id="academic-year-select"
            value={selectedYearId}
            onChange={(event) => setSelectedYearId(event.target.value)}
            disabled={!data?.academic_years?.length}
            className={`${inputClasses} min-w-48 bg-white sm:w-auto`}
          >
            {(data?.academic_years ?? []).map((year) => (
              <option key={year.id} value={year.id}>{year.name}{year.is_current ? ' · Current' : ''}</option>
            ))}
            {!data?.academic_years?.length && <option value="">No academic year</option>}
          </select>
          {canManage && (
            <button
              type="button"
              onClick={() => openModal('year', { name: '', start_date: '', end_date: '', is_current: true })}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Plus className="h-4 w-4" /> Add Academic Year
            </button>
          )}
        </div>
      </section>

      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-medium text-rose-700">
          <span>{loadError}</span>
          <button type="button" onClick={() => setRefreshKey((value) => value + 1)} className="font-semibold underline underline-offset-4">Retry</button>
        </div>
      )}

      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={GraduationCap} title="Classes" value={data?.summary?.classes ?? '—'} detail={`${data?.summary?.sections ?? 0} sections in this year`} tone="indigo" />
        <StatCard icon={Users} title="Enrolled Students" value={data?.summary?.students ?? '—'} detail="Active enrollments in selected year" tone="emerald" />
        <StatCard icon={BookOpen} title="Subjects" value={data?.summary?.subjects ?? '—'} detail={`${data?.summary?.assignments ?? 0} class subject assignments`} tone="amber" />
        <StatCard icon={CalendarIcon} title="Examinations" value={data?.summary?.exams ?? '—'} detail="Scheduled in selected year" tone="violet" />
      </div>

      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xs">
        <div className="flex min-w-0 flex-col gap-4 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="grid w-full min-w-0 grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap" role="tablist" aria-label="Academic records">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex w-full min-w-0 items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold transition sm:w-auto sm:px-4 ${selected ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'}`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate sm:hidden">{tab.mobileLabel}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs ${selected ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-500'}`}>{tab.count}</span>
                </button>
              );
            })}
          </div>
          {searchTerm && (
            <div className="flex items-center gap-2 text-sm text-slate-500">
              <Search className="h-4 w-4" /> Filtered by “{searchParams.get('search')}”
            </div>
          )}
          {!searchTerm && (
            <span className="text-xs text-slate-400">{data?.academic_years?.find((year) => year.id === selectedYearId)?.name ?? 'Academic records'}</span>
          )}
        </div>

        {activeTab === 'classes' && (
          <div className="p-4 sm:p-5">
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-slate-900">Class directory</h2>
                <p className="mt-1 text-sm text-slate-500">Sections and current student enrollment by class</p>
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={() => openModal('class', { name: '', section_name: 'A' })}
                  disabled={!selectedYearId}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" /> Add Class
                </button>
              )}
            </div>
            {isLoading ? <LoadingState /> : filteredClasses.length ? (
              <div className="grid gap-4 lg:grid-cols-2">
                {filteredClasses.map((classItem) => (
                  <article key={classItem.id} className="rounded-2xl border border-slate-200 p-5 transition hover:border-indigo-200 hover:shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-lg font-bold text-slate-900">{classItem.name}</h3>
                        <p className="mt-1 text-sm text-slate-500">{classItem.sections.length} section{classItem.sections.length === 1 ? '' : 's'}</p>
                      </div>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => openModal('section', { classId: classItem.id, className: classItem.name, name: '' })}
                          className="rounded-lg px-3 py-2 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-50"
                        >
                          + Add section
                        </button>
                      )}
                    </div>
                    {classItem.sections.length ? (
                      <div className="mt-4 divide-y divide-slate-100">
                        {classItem.sections.map((section) => (
                          <div key={section.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                            <div className="flex w-full min-w-0 items-start sm:w-auto sm:flex-1 sm:items-center">
                              <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
                                <p className="shrink-0 whitespace-nowrap text-sm font-semibold text-slate-800">Section {section.name}</p>
                                {canManage ? (
                                  <label className="block w-full min-w-0 flex-1">
                                    <span className="sr-only">Class teacher for {classItem.name}, section {section.name}</span>
                                    <select
                                      value={section.classTeacherId}
                                      disabled={savingClassTeacherId === section.id}
                                      onChange={(event) => assignClassTeacher(section.id, event.target.value)}
                                      className="w-full min-w-0 max-w-none rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 disabled:opacity-60 sm:max-w-60"
                                    >
                                      <option value="">Assign class teacher</option>
                                      {(data?.teachers ?? []).map((teacher) => (
                                        <option key={teacher.id} value={teacher.id}>{teacher.name}</option>
                                      ))}
                                    </select>
                                  </label>
                                ) : (
                                  <p className="truncate text-xs text-slate-500">{section.classTeacher || 'Class teacher not assigned'}</p>
                                )}
                              </div>
                            </div>
                            <div className="flex w-full items-center justify-between gap-3 border-t border-slate-100 pt-3 sm:w-auto sm:border-0 sm:pt-0">
                              <span className="text-sm font-semibold text-slate-700">{section.studentCount} students</span>
                              {canManage && (
                                <button type="button" onClick={() => openModal('assignment', { section_ids: [section.id], subject_ids: [], teacher_id: '' })} className="text-xs font-semibold text-indigo-600 hover:text-indigo-700">
                                  Assign subjects
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : <p className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-500">No sections have been set up for this academic year.</p>}
                  </article>
                ))}
              </div>
            ) : <EmptyState title="No classes found" description={searchTerm ? 'Try another search term.' : 'Add the first class and section for this academic year.'} />}
          </div>
        )}

        {activeTab === 'subjects' && (
          <div className="grid min-w-0 grid-cols-1 gap-6 p-4 sm:p-5 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
            <section className="min-w-0">
              <div className="mb-4 flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <h2 className="text-lg font-bold text-slate-900">Subject catalog</h2>
                  <p className="mt-1 text-sm text-slate-500">Subjects offered by your school</p>
                </div>
                {canManage && (
                  <button type="button" onClick={() => openModal('subject', { name: '', code: '', description: '' })} className="inline-flex w-full items-center !justify-center gap-2 self-stretch rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:self-auto">
                    <Plus className="h-4 w-4 shrink-0" /> <span className="block whitespace-nowrap text-sm leading-5 text-white">Add Subject</span>
                  </button>
                )}
              </div>
              {isLoading ? <LoadingState /> : filteredSubjects.length ? (
                <div className="min-w-0 space-y-3">
                  {filteredSubjects.map((subject) => (
                    <article key={subject.id} className="min-w-0 rounded-2xl border border-slate-200 p-4">
                      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <h3 className="break-words font-semibold text-slate-900">{subject.name}</h3>
                          <p className="mt-1 text-xs text-slate-500">{subject.code || 'No subject code'}{subject.description ? ` · ${subject.description}` : ''}</p>
                        </div>
                        <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 sm:w-auto sm:shrink-0 sm:flex-nowrap sm:justify-start">
                          <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">{subject.assigned_sections} sections</span>
                          {canManage && <>
                            <button type="button" onClick={() => openModal('subject', { id: subject.id, name: subject.name, code: subject.code ?? '', description: subject.description ?? '' })} className="rounded-lg px-2 py-1 text-xs font-semibold text-indigo-600 hover:bg-indigo-50">Edit</button>
                            <button type="button" onClick={() => removeSubject(subject)} disabled={deletingSubjectId === subject.id} className="rounded-lg px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:cursor-wait disabled:opacity-60">
                              {deletingSubjectId === subject.id ? 'Deleting…' : 'Delete'}
                            </button>
                          </>}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : <EmptyState title="No subjects yet" description="Add subjects, then assign them to class sections and teachers." compact />}
            </section>

            <section className="min-w-0">
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h2 className="text-lg font-bold text-slate-900">Teaching assignments</h2>
                  <p className="mt-1 text-sm text-slate-500">Filter a class to review its subjects and assigned teachers by section.</p>
                </div>
                {canManage && <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
                  <button
                    type="button"
                    onClick={() => openModal('class_subjects', { class_id: '', subject_ids: [] })}
                    disabled={!isCurrentAcademicYear || !data?.subjects?.length || !groupedClasses.some((item) => item.sections.length)}
                    className="inline-flex w-full items-center !justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                  >
                    <Plus className="h-4 w-4 shrink-0" /> <span className="block whitespace-nowrap text-sm leading-5 text-white">Configure Class</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openModal('assignment', { section_ids: [], subject_ids: [], teacher_id: '' })}
                    disabled={!data?.subjects?.length || !data?.summary?.sections}
                    className="inline-flex w-full items-center !justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                  >
                    <Plus className="h-4 w-4 shrink-0" /> <span className="block whitespace-nowrap text-sm leading-5 text-white">Assign Teacher</span>
                  </button>
                </div>}
              </div>
              {!isLoading && !isCurrentAcademicYear && (
                <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Select the current academic year to configure class subjects.</p>
              )}
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <label className="shrink-0 text-xs font-semibold uppercase tracking-wider text-slate-500" htmlFor="assignment-class-filter">Class</label>
                  <select
                    id="assignment-class-filter"
                    value={activeAssignmentClassId}
                    onChange={(event) => setAssignmentClassId(event.target.value)}
                    disabled={!groupedClasses.length}
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 outline-none focus:border-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <option value="">Select a class</option>
                    {groupedClasses.map((classItem) => <option key={classItem.id} value={classItem.id}>{classItem.name}</option>)}
                  </select>
                </div>
                <span className="text-xs font-medium text-slate-500">{activeAssignmentClassId ? `${filteredAssignments.length} assignment${filteredAssignments.length === 1 ? '' : 's'}` : 'Choose a class'}</span>
              </div>
              {isLoading ? <LoadingState /> : filteredAssignments.length ? (
                <>
                  <div className="grid gap-3 sm:hidden">
                    {filteredAssignments.map((assignment) => (
                      <article key={assignment.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                        <div className="grid grid-cols-2 gap-x-4 gap-y-4">
                          <AssignmentDetail label="Subject" value={assignment.subject_name} helper={assignment.subject_code || '—'} />
                          <AssignmentDetail label="Class / Section" value={`${assignment.class_name} · ${assignment.section_name}`} />
                          <AssignmentDetail label="Teacher" value={assignment.teacher_name || 'Unassigned'} />
                          <AssignmentDetail label="Students" value={assignment.student_count} />
                        </div>
                        {canManage && (
                          <div className="mt-4 flex items-center justify-end gap-3 border-t border-slate-100 pt-3">
                            <button type="button" onClick={() => openModal('assignment', { section_ids: [assignment.section_id], subject_ids: [assignment.subject_id], teacher_id: assignment.teacher_id ?? '' })} className="rounded-lg px-3 py-2 text-xs font-semibold text-indigo-600 hover:bg-indigo-50">Edit</button>
                            <button type="button" onClick={() => removeAssignment(assignment.id)} className="rounded-lg px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50">Remove</button>
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                  <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white sm:block" tabIndex="0" aria-label="Teaching assignments table. Scroll horizontally to view all columns.">
                  <table className="w-full min-w-[700px] text-left">
                    <caption className="sr-only">Teaching assignment details</caption>
                    <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <tr><th className="min-w-40 px-4 py-3">Subject</th><th className="min-w-36 px-4 py-3">Class / Section</th><th className="min-w-40 px-4 py-3">Teacher</th><th className="min-w-24 px-4 py-3">Students</th>{canManage && <th className="min-w-32 px-4 py-3 text-right">Actions</th>}</tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredAssignments.map((assignment) => (
                        <tr key={assignment.id}>
                          <td className="px-4 py-3 font-semibold text-slate-800">{assignment.subject_name}<span className="block text-xs font-normal text-slate-400">{assignment.subject_code || '—'}</span></td>
                          <td className="whitespace-nowrap px-4 py-3 text-slate-600">{assignment.class_name} · {assignment.section_name}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-slate-600">{assignment.teacher_name || 'Unassigned'}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-slate-600">{assignment.student_count}</td>
                          {canManage && <td className="whitespace-nowrap space-x-3 px-4 py-3 text-right"><button type="button" onClick={() => openModal('assignment', { section_ids: [assignment.section_id], subject_ids: [assignment.subject_id], teacher_id: assignment.teacher_id ?? '' })} className="text-xs font-semibold text-indigo-600 hover:text-indigo-700">Edit</button><button type="button" onClick={() => removeAssignment(assignment.id)} className="text-xs font-semibold text-rose-600 hover:text-rose-700">Remove</button></td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </>
              ) : <EmptyState title={activeAssignmentClassId ? 'No teaching assignments for this class' : 'Select a class'} description={activeAssignmentClassId ? 'Configure subjects or assign a teacher for one of this class’s sections.' : 'Choose a class to view its subjects and assigned teachers.'} compact />}
            </section>
          </div>
        )}

        {activeTab === 'timetable' && (
          <div className="p-5">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Class timetable</h2>
                <p className="mt-1 text-sm text-slate-500">View and manage the weekly schedule by class and section</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="sr-only" htmlFor="timetable-section-select">Class section</label>
                <select
                  id="timetable-section-select"
                  value={activeTimetableSectionId}
                  onChange={(event) => setTimetableSectionId(event.target.value)}
                  disabled={!timetableSections.length}
                  className={`${inputClasses} min-w-56 bg-white sm:w-auto`}
                >
                  {!timetableSections.length && <option value="">No class sections</option>}
                  {timetableSections.map((section) => (
                    <option key={section.section_id} value={section.section_id}>{section.class_name} · Section {section.section_name}</option>
                  ))}
                </select>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => openModal('timetable_entry', {
                      section_id: activeTimetableSectionId,
                      subject_id: '',
                      teacher_id: '',
                      day_of_week: 1,
                      start_time: '08:30',
                      end_time: '09:15',
                      room_number: '',
                    })}
                    disabled={!selectedYearId || !activeTimetableSectionId || !sectionAssignments.length}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" /> Add Lesson
                  </button>
                )}
              </div>
            </div>

            {isLoading ? <LoadingState /> : !timetableSections.length ? (
              <EmptyState title="No class sections yet" description="Create a class and section in Classes & Sections before building a timetable." />
            ) : !data?.subjects?.length && !hasSectionTimetableEntries ? (
              <EmptyState title="Add subjects first" description="Create at least one subject in Subjects & Teachers before scheduling a class timetable." />
            ) : (
              <>
                {!sectionAssignments.length && (
                  <p className="mb-4 rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm text-indigo-800">
                    Assign subjects to this class section in Subjects &amp; Teachers before adding timetable lessons.
                  </p>
                )}
                <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
                  {weekdays.map((day) => {
                    const lessons = sectionTimetableEntries.filter((entry) => Number(entry.day_of_week) === day.id);
                    return (
                      <section key={day.id} className="min-h-48 min-w-0 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <h3 className="min-w-0 font-bold text-slate-900">{day.label}</h3>
                          <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-slate-500">{lessons.length} lesson{lessons.length === 1 ? '' : 's'}</span>
                        </div>
                        {lessons.length ? (
                          <div className="space-y-2.5">
                            {lessons.map((entry) => (
                              <article key={entry.id} className="rounded-xl border border-slate-200 bg-white p-3.5">
                                <div className="space-y-2 sm:flex sm:items-start sm:justify-between sm:gap-3 sm:space-y-0">
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold tabular-nums text-indigo-600">{entry.start_time} – {entry.end_time}</p>
                                    <h4 className="mt-1 break-words font-semibold leading-snug text-slate-900">{entry.subject_name}</h4>
                                    <p className="mt-1 break-words text-xs text-slate-500">{entry.teacher_name || 'Teacher not assigned'}{entry.room_number ? ` · Room ${entry.room_number}` : ''}</p>
                                  </div>
                                  {canManage && (
                                    <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-2 sm:shrink-0 sm:border-0 sm:pt-0">
                                      <button
                                        type="button"
                                        onClick={() => openModal('edit_timetable_entry', {
                                          id: entry.id,
                                          section_id: entry.section_id,
                                          subject_id: entry.subject_id,
                                          teacher_id: entry.teacher_id ?? '',
                                          day_of_week: entry.day_of_week,
                                          start_time: entry.start_time,
                                          end_time: entry.end_time,
                                          room_number: entry.room_number ?? '',
                                        })}
                                        className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                                      >Edit</button>
                                      <button type="button" onClick={() => removeTimetableEntry(entry.id)} className="text-xs font-semibold text-rose-600 hover:text-rose-700">Remove</button>
                                    </div>
                                  )}
                                </div>
                              </article>
                            ))}
                          </div>
                        ) : (
                          <p className="rounded-xl border border-dashed border-slate-200 bg-white/70 px-3 py-4 text-center text-xs text-slate-400">No lessons scheduled</p>
                        )}
                      </section>
                    );
                  })}
                </div>
              </>
            )}
            {searchTerm && selectedTimetableSection && (
              <p className="mt-4 text-xs text-slate-400">Timetable lessons are filtered by “{searchParams.get('search')}”.</p>
            )}
          </div>
        )}

        {activeTab === 'reassign' && (
          <div className="p-5">
            <div className="mb-5">
              <h2 className="text-lg font-bold text-slate-900">Reassign Period</h2>
              <p className="mt-1 text-sm text-slate-500">Assign a teacher to an open period or change the teacher for a scheduled lesson.</p>
            </div>

            <div className="mb-5 rounded-2xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm text-indigo-800">
              Periods are 45 minutes from 8:30 AM to 5:00 PM. Breaks are excluded: 10:45–11:00 AM, 12:30–1:00 PM, and 3:15–3:30 PM.
            </div>

            {reassignError && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{reassignError}</p>}
            {reassignNotice && <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">{reassignNotice}</p>}

            {isLoading ? <LoadingState /> : !timetableSections.length ? (
              <EmptyState title="No class sections yet" description="Create a class and section in Classes & Sections before assigning periods." />
            ) : (
              <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
                <div className="grid gap-4 sm:grid-cols-3">
                  <label className="block space-y-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">Class section</span>
                    <select
                      value={activeTimetableSectionId}
                      onChange={(event) => {
                        setTimetableSectionId(event.target.value);
                        setReassignSubjectSelection('');
                        setReassignTeacherId(null);
                        setReassignError('');
                        setReassignNotice('');
                      }}
                      disabled={!timetableSections.length}
                      className={inputClasses}
                    >
                      {timetableSections.map((section) => (
                        <option key={section.section_id} value={section.section_id}>{section.class_name} · Section {section.section_name}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">Day</span>
                    <select
                      value={reassignDay}
                      onChange={(event) => {
                        setReassignDay(Number(event.target.value));
                        setReassignTeacherId(null);
                        setReassignError('');
                        setReassignNotice('');
                      }}
                      className={inputClasses}
                    >
                      {weekdays.map((day) => <option key={day.id} value={day.id}>{day.label}</option>)}
                    </select>
                  </label>
                  <label className="block space-y-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">45-minute period</span>
                    <select
                      value={reassignPeriod.start_time}
                      onChange={(event) => {
                        setReassignPeriodStart(event.target.value);
                        setReassignTeacherId(null);
                        setReassignError('');
                        setReassignNotice('');
                      }}
                      className={inputClasses}
                    >
                      {timetablePeriods.map((period) => <option key={period.start_time} value={period.start_time}>{period.label}</option>)}
                    </select>
                  </label>
                </div>

                <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                  {reassignEntry ? (
                    <div className="mb-5 rounded-xl bg-slate-50 px-4 py-3">
                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Scheduled lesson</p>
                      <p className="mt-1 font-semibold text-slate-900">{reassignEntry.subject_name}</p>
                      <p className="mt-1 text-sm text-slate-500">{selectedTimetableSection?.class_name} · Section {selectedTimetableSection?.section_name} · {reassignPeriod.label} · {weekdays.find((day) => day.id === Number(reassignDay))?.label}</p>
                      <p className="mt-1 text-sm text-slate-600">Current teacher: {reassignEntry.teacher_name || 'Unassigned'}</p>
                    </div>
                  ) : reassignSectionOverlap ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                      This period overlaps {reassignSectionOverlap.start_time}–{reassignSectionOverlap.end_time}, already scheduled for {reassignSectionOverlap.subject_name}. Change or remove that lesson in Time Table first.
                    </div>
                  ) : (
                    <div className="mb-5">
                      <h3 className="font-semibold text-slate-900">Assign a lesson to this open period</h3>
                      <p className="mt-1 text-sm text-slate-500">Choose a subject already assigned to this section and an available teacher.</p>
                    </div>
                  )}

                  {canManage && !reassignEntry && !reassignSectionOverlap && sectionAssignments.length > 0 && (
                    <label className="mb-4 block space-y-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">Subject</span>
                      <select
                        value={activeReassignSubjectId}
                        onChange={(event) => {
                          setReassignSubjectSelection(event.target.value);
                          setReassignTeacherId(null);
                        }}
                        className={inputClasses}
                      >
                        {sectionAssignments.map((assignment) => (
                          <option key={assignment.subject_id} value={assignment.subject_id}>{assignment.subject_name}</option>
                        ))}
                      </select>
                    </label>
                  )}

                  {reassignEntry || !reassignSectionOverlap ? (
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                      {canManage ? (
                        <label className="block min-w-0 flex-1 space-y-2">
                          <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">Assign teacher</span>
                          <select
                            required
                            value={reassignTeacherValue}
                            onChange={(event) => setReassignTeacherId(event.target.value)}
                            disabled={!availableReassignTeachers.length || (!reassignEntry && !sectionAssignments.length)}
                            className={inputClasses}
                          >
                            {!reassignTeacherValue && <option value="">Select an available teacher</option>}
                            {availableReassignTeachers.map((teacher) => (
                              <option key={teacher.id} value={teacher.id}>{teacher.name}{teacher.designation ? ` · ${teacher.designation}` : ''}</option>
                            ))}
                          </select>
                          {!availableReassignTeachers.length && <span className="block text-xs text-amber-700">No teachers are available; teachers on approved leave today and teachers with overlapping lessons are excluded.</span>}
                        </label>
                      ) : (
                        <p className="text-sm text-slate-500">Teacher changes are available to the Principal.</p>
                      )}
                      {canManage && (
                        <button
                          type="button"
                          onClick={saveReassignedPeriod}
                          disabled={isReassigning || !selectedYearId || !activeTimetableSectionId || !activeReassignSubjectId || !reassignTeacherValue || !availableReassignTeachers.length || (!reassignEntry && !sectionAssignments.length)}
                          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          {isReassigning ? 'Saving…' : reassignEntry ? 'Save reassignment' : 'Assign period'}
                        </button>
                      )}
                    </div>
                  ) : null}

                  {!sectionAssignments.length && !reassignEntry && !reassignSectionOverlap && (
                    <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Assign at least one subject to this section in Subjects &amp; Teachers before scheduling a period.</p>
                  )}
                </div>
              </section>
            )}
          </div>
        )}

        {activeTab === 'exams' && (
          <div className="p-4 sm:p-5">
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-slate-900">Examination schedule</h2>
                <p className="mt-1 text-sm text-slate-500">Plan examinations for the selected academic year</p>
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={() => openModal('exam', { name: '', start_date: todayKey(), end_date: '' })}
                  disabled={!selectedYearId}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                >
                  <Plus className="h-4 w-4" /> Schedule Exam
                </button>
              )}
            </div>
            <div className="mb-5 grid gap-3 rounded-2xl bg-slate-50 p-3 sm:grid-cols-2 sm:p-4">
              <label className="block min-w-0 space-y-1.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Examination schedule</span>
                <select
                  value={activeExamScheduleId}
                  onChange={(event) => setExamScheduleId(event.target.value)}
                  disabled={!data?.exams?.length}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 outline-none focus:border-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <option value="">Select an examination schedule</option>
                  {(data?.exams ?? []).map((exam) => <option key={exam.id} value={exam.id}>{exam.name}</option>)}
                </select>
              </label>
              <label className="block min-w-0 space-y-1.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Grade</span>
                <select
                  value={activeExamGradeId}
                  onChange={(event) => setExamGradeId(event.target.value)}
                  disabled={!groupedClasses.length}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 outline-none focus:border-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <option value="">Select a grade</option>
                  {groupedClasses.map((classItem) => <option key={classItem.id} value={classItem.id}>{classItem.name}</option>)}
                </select>
              </label>
            </div>
            {canManage && (
              <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-indigo-900">
                  {hasExamFilters ? `Add an exam subject for ${selectedExamSchedule?.name} and the selected grade.` : 'Select an examination schedule and grade before adding an exam subject.'}
                </p>
                <button
                  type="button"
                  onClick={() => openModal('exam_subject', {
                    exam_id: selectedExamSchedule?.id,
                    exam_name: selectedExamSchedule?.name,
                    class_id: activeExamGradeId,
                    subject_id: '',
                    exam_date: selectedExamSchedule?.start_date || todayKey(),
                    max_marks: '100',
                    passing_marks: '',
                  })}
                  disabled={!hasExamFilters || !data?.subjects?.length}
                  className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                >
                  <Plus className="h-4 w-4" /> Add Subject
                </button>
              </div>
            )}
            {isLoading ? <LoadingState /> : filteredExams.length ? (
              <div className="grid gap-4 md:grid-cols-2">
                {filteredExams.map((exam) => (
                  <article key={exam.id} className="exam-card flex items-start gap-4 rounded-2xl border border-slate-200 p-5">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600"><CalendarIcon className="h-5 w-5" /></span>
                    <div className="exam-card-content min-w-0 flex-1">
                      <h3 className="font-bold text-slate-900">{exam.name}</h3>
                      <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500"><Clock className="h-4 w-4" />{displayDate(exam.start_date)}{exam.end_date && exam.end_date !== exam.start_date ? ` – ${displayDate(exam.end_date)}` : ''}</p>
                      <p className="mt-3 text-xs text-slate-400">{filteredExamPapers.filter((paper) => paper.exam_id === exam.id).length} exam subject{filteredExamPapers.filter((paper) => paper.exam_id === exam.id).length === 1 ? '' : 's'} scheduled</p>
                      {filteredExamPapers.filter((paper) => paper.exam_id === exam.id).length > 0 && (
                        <div className="exam-paper-list mt-3 space-y-1.5">
                          {filteredExamPapers.filter((paper) => paper.exam_id === exam.id).map((paper) => (
                            <p key={paper.id} className="text-xs text-slate-600">{paper.subject_name} · {paper.class_name}-{paper.section_name} · {displayDate(paper.exam_date)} · {paper.max_marks} marks</p>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="exam-card-actions flex shrink-0 flex-col items-end gap-2">
                      <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">Scheduled</span>
                      {canManage && <button type="button" onClick={() => openModal('exam_subject', { exam_id: exam.id, exam_name: exam.name, exam_date: exam.start_date || todayKey(), max_marks: '100', passing_marks: '' })} disabled={!data?.subjects?.length} className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">Add subject</button>}
                    </div>
                  </article>
                ))}
              </div>
            ) : <EmptyState title={hasExamFilters ? 'No exam papers found' : 'Select a schedule and grade'} description={hasExamFilters ? (searchTerm ? 'Try another search term.' : 'No exam subjects are scheduled for this examination and grade yet.') : 'Choose an examination schedule and grade to view the relevant exam subjects.'} />}
          </div>
        )}
      </section>

      {!canManage && (
        <p className="flex items-center gap-2 text-xs text-slate-400"><UserCheck className="h-4 w-4" /> You have read-only access to academic records.</p>
      )}

      {modal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <form onSubmit={submitForm} className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
            <div className="mb-6 flex items-start justify-between gap-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">{modalTitles[modal]}</h2>
                <p className="mt-1 text-sm text-slate-500">Changes are saved to the school database.</p>
              </div>
              <button type="button" onClick={closeModal} aria-label="Close" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-5 w-5" /></button>
            </div>

            {formError && <div role="alert" className="mb-5 flex gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{formError}</div>}

            <div className="space-y-4">
              {modal === 'year' && <>
                <ModalField label="Academic year name"><input required value={form.name ?? ''} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="2027-2028" className={inputClasses} /></ModalField>
                <div className="grid gap-4 sm:grid-cols-2">
                  <ModalField label="Start date"><input required type="date" value={form.start_date ?? ''} onChange={(event) => setForm({ ...form, start_date: event.target.value })} className={inputClasses} /></ModalField>
                  <ModalField label="End date"><input required type="date" value={form.end_date ?? ''} onChange={(event) => setForm({ ...form, end_date: event.target.value })} className={inputClasses} /></ModalField>
                </div>
                <label className="flex items-center gap-3 rounded-xl bg-slate-50 p-4 text-sm font-medium text-slate-700"><input type="checkbox" checked={Boolean(form.is_current)} onChange={(event) => setForm({ ...form, is_current: event.target.checked })} className="h-4 w-4 accent-indigo-600" /> Set as the current academic year</label>
              </>}

              {modal === 'class' && <>
                <ModalField label="Class name"><input required value={form.name ?? ''} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Grade 7" className={inputClasses} /></ModalField>
                <ModalField label="First section"><input required value={form.section_name ?? ''} onChange={(event) => setForm({ ...form, section_name: event.target.value })} placeholder="A" className={inputClasses} /></ModalField>
              </>}

              {modal === 'section' && <>
                <p className="rounded-xl bg-indigo-50 px-4 py-3 text-sm font-medium text-indigo-800">Adding a new section under {form.className}.</p>
                <ModalField label="Section name"><input required value={form.name ?? ''} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="B" className={inputClasses} /></ModalField>
              </>}

              {modal === 'subject' && <>
                <ModalField label="Subject name"><input required value={form.name ?? ''} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Mathematics" className={inputClasses} /></ModalField>
                <ModalField label="Subject code (optional)"><input value={form.code ?? ''} onChange={(event) => setForm({ ...form, code: event.target.value })} placeholder="MATH-01" className={inputClasses} /></ModalField>
                <ModalField label="Description (optional)"><textarea rows="3" value={form.description ?? ''} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Brief subject description" className={inputClasses} /></ModalField>
              </>}

              {modal === 'assignment' && <>
                <p className="rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-800">The selected teacher will be applied to every class section and subject combination below.</p>
                <fieldset className="space-y-2">
                  <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-600">Class sections</legend>
                  <div className="max-h-52 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-2">
                    {(data?.class_sections ?? []).filter((item) => item.section_id).map((section) => (
                      <label key={section.section_id} className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 hover:bg-slate-50">
                        <input type="checkbox" checked={(form.section_ids ?? []).includes(section.section_id)} onChange={(event) => setMultiSelectValue('section_ids', section.section_id, event.target.checked)} className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
                        <span className="text-sm font-medium text-slate-800">{section.class_name} · Section {section.section_name}</span>
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-slate-500">{(form.section_ids ?? []).length} section{(form.section_ids ?? []).length === 1 ? '' : 's'} selected</p>
                </fieldset>
                <fieldset className="space-y-2">
                  <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-600">Subjects</legend>
                  <div className="max-h-52 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-2">
                    {(data?.subjects ?? []).map((subject) => (
                      <label key={subject.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 hover:bg-slate-50">
                        <input type="checkbox" checked={(form.subject_ids ?? []).includes(subject.id)} onChange={(event) => setMultiSelectValue('subject_ids', subject.id, event.target.checked)} className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
                        <span className="text-sm font-medium text-slate-800">{subject.name}{subject.code ? ` (${subject.code})` : ''}</span>
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-slate-500">{(form.subject_ids ?? []).length} subject{(form.subject_ids ?? []).length === 1 ? '' : 's'} selected</p>
                </fieldset>
                <ModalField label="Teacher (optional)"><select value={form.teacher_id ?? ''} onChange={(event) => setForm({ ...form, teacher_id: event.target.value })} className={inputClasses}><option value="">Leave unassigned</option>{(data?.teachers ?? []).map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}{teacher.designation ? ` · ${teacher.designation}` : ''}</option>)}</select></ModalField>
                {Boolean((form.section_ids ?? []).length && (form.subject_ids ?? []).length) && <p className="text-sm text-slate-600">This will save <span className="font-semibold text-slate-800">{(form.section_ids ?? []).length * (form.subject_ids ?? []).length}</span> subject assignment{(form.section_ids ?? []).length * (form.subject_ids ?? []).length === 1 ? '' : 's'}.</p>}
                {(!data?.summary?.sections || !data?.subjects?.length) && <p className="text-sm text-amber-700">Create at least one class section and one subject before adding an assignment.</p>}
              </>}

              {modal === 'class_subjects' && <>
                <p className="rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-800">Selected subjects are added to every configured section of this class. Existing subject assignments and teacher assignments are kept.</p>
                <ModalField label="Class">
                  <select
                    required
                    value={form.class_id ?? ''}
                    onChange={(event) => setForm({ ...form, class_id: event.target.value, subject_ids: [] })}
                    className={inputClasses}
                  >
                    <option value="">Select a class</option>
                    {groupedClasses.filter((item) => item.sections.length).map((classItem) => (
                      <option key={classItem.id} value={classItem.id}>{classItem.name} ({classItem.sections.length} section{classItem.sections.length === 1 ? '' : 's'})</option>
                    ))}
                  </select>
                </ModalField>
                {configuredClass && <>
                  <p className="text-sm text-slate-600">This will apply to: <span className="font-semibold text-slate-800">{configuredClass.sections.map((section) => `Section ${section.name}`).join(', ')}</span>.</p>
                  <fieldset className="space-y-2">
                    <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-600">Subjects to add</legend>
                    {(data?.subjects ?? []).map((subject) => {
                      const assignedSectionCount = classSubjectCoverage.get(subject.id) ?? 0;
                      const configuredForEverySection = assignedSectionCount === configuredClass.sections.length;
                      const checked = configuredForEverySection || (form.subject_ids ?? []).includes(subject.id);
                      return (
                        <label key={subject.id} className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${configuredForEverySection ? 'border-emerald-100 bg-emerald-50/60' : 'border-slate-200 bg-white'}`}>
                          <span className="flex items-center gap-3">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={configuredForEverySection}
                              onChange={(event) => setForm({
                                ...form,
                                subject_ids: event.target.checked
                                  ? [...(form.subject_ids ?? []), subject.id]
                                  : (form.subject_ids ?? []).filter((id) => id !== subject.id),
                              })}
                              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-70"
                            />
                            <span className="font-medium text-slate-800">{subject.name}{subject.code ? ` (${subject.code})` : ''}</span>
                          </span>
                          <span className={`text-xs font-semibold ${configuredForEverySection ? 'text-emerald-700' : assignedSectionCount ? 'text-amber-700' : 'text-slate-400'}`}>
                            {configuredForEverySection ? 'Configured for every section' : assignedSectionCount ? `${assignedSectionCount}/${configuredClass.sections.length} sections` : 'Not configured'}
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>
                </>}
              </>}

              {(modal === 'timetable_entry' || modal === 'edit_timetable_entry') && <>
                <ModalField label="Class section">
                  <select
                    required
                    value={form.section_id ?? ''}
                    onChange={(event) => setForm({ ...form, section_id: event.target.value, subject_id: '', teacher_id: '' })}
                    className={inputClasses}
                  >
                    <option value="">Select a section</option>
                    {timetableSections.map((section) => <option key={section.section_id} value={section.section_id}>{section.class_name} · Section {section.section_name}</option>)}
                  </select>
                </ModalField>
                <ModalField label="Subject">
                  <select
                    required
                    disabled={!form.section_id || !modalTimetableSubjectOptions.length}
                    value={form.subject_id ?? ''}
                    onChange={(event) => {
                      const assignment = modalSectionAssignments.find((item) => item.subject_id === event.target.value);
                      setForm({ ...form, subject_id: event.target.value, teacher_id: assignment?.teacher_id ?? '' });
                    }}
                    className={inputClasses}
                  >
                    <option value="">{!form.section_id ? 'Select a class section first' : modalTimetableSubjectOptions.length ? 'Select a subject assigned to this section' : 'No subjects assigned to this section'}</option>
                    {modalTimetableSubjectOptions.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}{subject.code ? ` (${subject.code})` : ''}</option>)}
                  </select>
                </ModalField>
                <div className="grid gap-4 sm:grid-cols-2">
                  <ModalField label="Day">
                    <select required value={form.day_of_week ?? 1} onChange={(event) => setForm({ ...form, day_of_week: Number(event.target.value) })} className={inputClasses}>
                      {weekdays.map((day) => <option key={day.id} value={day.id}>{day.label}</option>)}
                    </select>
                  </ModalField>
                  <ModalField label="45-minute period">
                    <select
                      required
                      value={form.start_time ?? ''}
                      onChange={(event) => {
                        const period = timetablePeriods.find((item) => item.start_time === event.target.value);
                        setForm({ ...form, start_time: period?.start_time ?? '', end_time: period?.end_time ?? '' });
                      }}
                      className={inputClasses}
                    >
                      <option value="">Select a period</option>
                      {timetablePeriods.map((period) => <option key={period.start_time} value={period.start_time}>{period.label}</option>)}
                    </select>
                  </ModalField>
                </div>
                <ModalField label="Available teacher (optional)">
                  <select value={modalTeacherValue} onChange={(event) => setForm({ ...form, teacher_id: event.target.value })} className={inputClasses}>
                    <option value="">Leave unassigned</option>
                    {availableModalTeachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
                  </select>
                </ModalField>
                {modalTeacherIsUnavailable ? (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">The current teacher is booked during this period or on approved leave today. Choose an available teacher or leave this period unassigned.</p>
                ) : !availableModalTeachers.length ? (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">No teachers are available; teachers on approved leave today and teachers with overlapping lessons are excluded.</p>
                ) : null}
                <ModalField label="Room (optional)"><input maxLength="50" value={form.room_number ?? ''} onChange={(event) => setForm({ ...form, room_number: event.target.value })} placeholder="Room 204" className={inputClasses} /></ModalField>
                {form.section_id && !modalTimetableSubjectOptions.length && <p className="text-sm text-amber-700">Assign at least one subject to this class section in Subjects &amp; Teachers before scheduling lessons.</p>}
              </>}

              {modal === 'exam' && <>
                <ModalField label="Examination name"><input required value={form.name ?? ''} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Mid-term examinations" className={inputClasses} /></ModalField>
                <div className="grid gap-4 sm:grid-cols-2">
                  <ModalField label="Start date"><input required type="date" value={form.start_date ?? ''} onChange={(event) => setForm({ ...form, start_date: event.target.value })} className={inputClasses} /></ModalField>
                  <ModalField label="End date (optional)"><input type="date" min={form.start_date || undefined} value={form.end_date ?? ''} onChange={(event) => setForm({ ...form, end_date: event.target.value })} className={inputClasses} /></ModalField>
                </div>
              </>}

              {modal === 'exam_subject' && <>
                <p className="rounded-xl bg-indigo-50 px-4 py-3 text-sm font-medium text-indigo-800">Scheduling a paper for {form.exam_name}.</p>
                <ModalField label="Class"><select required value={form.class_id ?? ''} onChange={(event) => setForm({ ...form, class_id: event.target.value, subject_id: '' })} className={inputClasses}><option value="">Select a class</option>{groupedClasses.filter((classItem) => classItem.sections.length).map((classItem) => <option key={classItem.id} value={classItem.id}>{classItem.name} ({classItem.sections.length} section{classItem.sections.length === 1 ? '' : 's'})</option>)}</select></ModalField>
                {selectedExamClass && <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">This paper will be scheduled for all <span className="font-semibold">{selectedExamClass.sections.length}</span> section{selectedExamClass.sections.length === 1 ? '' : 's'} in <span className="font-semibold">{selectedExamClass.name}</span>.</p>}
                <ModalField label="Subject"><select required disabled={!form.class_id || !availableExamSubjectOptions.length} value={form.subject_id ?? ''} onChange={(event) => setForm({ ...form, subject_id: event.target.value })} className={inputClasses}><option value="">{form.class_id ? (!selectedExamClass?.sections.length ? 'Add sections before selecting a subject' : (availableExamSubjectOptions.length ? 'Select a configured subject' : 'All configured subjects are scheduled')) : 'Select a class first'}</option>{availableExamSubjectOptions.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}{subject.code ? ` (${subject.code})` : ''}</option>)}</select></ModalField>
                {form.class_id && !selectedExamClass?.sections.length && <p className="text-sm text-amber-700">Add at least one section for {selectedExamClass?.name} in this academic year before scheduling an examination paper.</p>}
                {form.class_id && Boolean(selectedExamClass?.sections.length) && !scheduledSubjectOptions.length && <p className="text-sm text-amber-700">Configure subjects for every section of this class before scheduling an examination paper.</p>}
                {form.class_id && scheduledSubjectOptions.length > 0 && !availableExamSubjectOptions.length && <p className="text-sm text-amber-700">All configured subjects for this class are already scheduled for this examination.</p>}
                <ModalField label="Exam date"><input required type="date" min={data?.exams?.find((exam) => exam.id === form.exam_id)?.start_date || undefined} max={data?.exams?.find((exam) => exam.id === form.exam_id)?.end_date || undefined} value={form.exam_date ?? ''} onChange={(event) => setForm({ ...form, exam_date: event.target.value })} className={inputClasses} /></ModalField>
                <div className="grid gap-4 sm:grid-cols-2">
                  <ModalField label="Maximum marks"><input required type="number" min="1" step="0.01" value={form.max_marks ?? ''} onChange={(event) => setForm({ ...form, max_marks: event.target.value })} className={inputClasses} /></ModalField>
                  <ModalField label="Passing marks (optional)"><input type="number" min="0" step="0.01" value={form.passing_marks ?? ''} onChange={(event) => setForm({ ...form, passing_marks: event.target.value })} className={inputClasses} /></ModalField>
                </div>
              </>}
            </div>

            <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button type="button" onClick={closeModal} disabled={isSaving} className="rounded-xl bg-slate-100 px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={isSaving || (modal === 'assignment' && (!data?.summary?.sections || !data?.subjects?.length || !(form.section_ids ?? []).length || !(form.subject_ids ?? []).length)) || (modal === 'class_subjects' && (!isCurrentAcademicYear || !form.class_id || !(form.subject_ids ?? []).length)) || (modal === 'exam_subject' && (!form.class_id || !form.subject_id || !availableExamSubjectOptions.length)) || ((modal === 'timetable_entry' || modal === 'edit_timetable_entry') && (!form.section_id || !form.subject_id || !modalTimetableSubjectOptions.length))} className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60">
                {isSaving ? 'Saving…' : <><CheckCircle2 className="h-4 w-4" /> Save</>}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function LoadingState() {
  return <div className="space-y-3 py-3" aria-label="Loading academic records">{[0, 1].map((item) => <div key={item} className="h-20 animate-pulse rounded-2xl bg-slate-100" />)}</div>;
}

function EmptyState({ title, description, compact = false }) {
  return (
    <div className={`rounded-2xl border border-dashed border-slate-200 bg-slate-50 text-center ${compact ? 'px-5 py-9' : 'px-5 py-14'}`}>
      <BookOpen className="mx-auto h-8 w-8 text-slate-300" />
      <h3 className="mt-3 font-semibold text-slate-700">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{description}</p>
    </div>
  );
}
