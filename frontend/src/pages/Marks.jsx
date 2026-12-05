import { useEffect, useMemo, useState } from 'react';
import APIClient from '../api/client';
import { AlertCircle, BookOpen, CheckCircle2, FileText } from '../components/Icons';
import { isAdministratorRole, normalizeRole } from '../utils/roles';

const inputClasses = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800 outline-none transition focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10';

const formatDate = (value) => {
  if (!value) return 'Date not set';
  const parsed = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? 'Date not set' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(parsed);
};

const formatMarks = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString(undefined, { maximumFractionDigits: 2 }) : '-';
};

const apiError = (error, fallback) => {
  const detail = error.response?.data?.detail;
  if (Array.isArray(detail)) return detail.map((item) => item.msg).join(' ');
  return typeof detail === 'string' ? detail : fallback;
};

export default function Marks() {
  const role = normalizeRole(localStorage.getItem('role'));
  const isAdmin = isAdministratorRole(role);
  const canManage = isAdmin || role === 'teacher';
  const canView = role === 'student' || role === 'parent';
  const [papers, setPapers] = useState([]);
  const [configuredClassSections, setConfiguredClassSections] = useState([]);
  const [subjectAssignments, setSubjectAssignments] = useState([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [selectedPaperId, setSelectedPaperId] = useState('');
  const [selectedPaper, setSelectedPaper] = useState(null);
  const [entryStudents, setEntryStudents] = useState([]);
  const [markValues, setMarkValues] = useState({});
  const [linkedStudents, setLinkedStudents] = useState([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [academicYears, setAcademicYears] = useState([]);
  const [selectedAcademicYearId, setSelectedAcademicYearId] = useState('');
  const [examSchedules, setExamSchedules] = useState([]);
  const [selectedExamId, setSelectedExamId] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [markInputError, setMarkInputError] = useState('');
  const [success, setSuccess] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!canManage) return undefined;
    let active = true;
    const loadEntry = async () => {
      setLoading(true);
      setError('');
      try {
        const { data } = await APIClient.get('/marks/entry', {
          params: selectedPaperId ? { exam_subject_id: selectedPaperId } : {},
        });
        if (!active) return;
        const nextPaper = data.selected_paper ?? null;
        setPapers(data.papers ?? []);
        setConfiguredClassSections(data.class_sections ?? []);
        setSubjectAssignments(data.subject_assignments ?? []);
        setSelectedPaper(nextPaper);
        setEntryStudents(data.students ?? []);
        setMarkValues(Object.fromEntries((data.students ?? []).map((student) => [String(student.student_id), {
          marks: student.marks == null ? '' : String(student.marks),
          remarks: student.remarks ?? '',
        }])));
        const nextPaperId = String(nextPaper?.id ?? '');
        const fallbackSection = data.class_sections?.[0];
        const nextSectionId = String(nextPaper?.section_id ?? fallbackSection?.section_id ?? '');
        const fallbackSubject = data.subject_assignments?.find((assignment) => String(assignment.section_id) === nextSectionId);
        setSelectedClassId(String(nextPaper?.class_id ?? fallbackSection?.class_id ?? ''));
        setSelectedSectionId(nextSectionId);
        setSelectedSubjectId(String(nextPaper?.subject_id ?? fallbackSubject?.subject_id ?? ''));
        if (nextPaperId !== selectedPaperId) setSelectedPaperId(nextPaperId);
      } catch (requestError) {
        if (active) {
          setPapers([]);
          setSelectedPaper(null);
          setEntryStudents([]);
          setMarkValues({});
          setError(apiError(requestError, 'Marks entry records could not be loaded.'));
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    loadEntry();
    return () => { active = false; };
  }, [canManage, selectedPaperId, reloadKey]);

  useEffect(() => {
    if (!canView) return undefined;
    let active = true;
    const loadResults = async () => {
      setLoading(true);
      setError('');
      try {
        const params = {
          ...(role === 'parent' && selectedStudentId ? { student_id: selectedStudentId } : {}),
          ...(selectedAcademicYearId ? { academic_year_id: selectedAcademicYearId } : {}),
          ...(selectedExamId ? { exam_id: selectedExamId } : {}),
        };
        const { data } = await APIClient.get('/marks/results', { params });
        if (!active) return;
        setLinkedStudents(data.students ?? []);
        setAcademicYears(data.academic_years ?? []);
        setExamSchedules(data.exam_schedules ?? []);
        setResults(data.results ?? []);
        const nextStudentId = String(data.selected_student_id ?? '');
        if (nextStudentId !== selectedStudentId) setSelectedStudentId(nextStudentId);
        const nextAcademicYearId = String(data.selected_academic_year_id ?? '');
        if (nextAcademicYearId !== selectedAcademicYearId) setSelectedAcademicYearId(nextAcademicYearId);
        const nextExamId = String(data.selected_exam_id ?? '');
        if (nextExamId !== selectedExamId) setSelectedExamId(nextExamId);
      } catch (requestError) {
        if (active) {
          setLinkedStudents([]);
          setAcademicYears([]);
          setSelectedAcademicYearId('');
          setExamSchedules([]);
          setSelectedExamId('');
          setResults([]);
          setError(apiError(requestError, 'Marks results could not be loaded.'));
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    loadResults();
    return () => { active = false; };
  }, [canView, role, selectedStudentId, selectedAcademicYearId, selectedExamId, reloadKey]);

  const classOptions = useMemo(() => [...new Map(configuredClassSections.map((section) => [String(section.class_id), {
    id: String(section.class_id),
    name: section.class_name,
  }])).values()].sort((first, second) => first.name.localeCompare(second.name, undefined, { numeric: true })), [configuredClassSections]);
  const sectionOptions = useMemo(() => configuredClassSections
    .filter((section) => !selectedClassId || String(section.class_id) === selectedClassId)
    .map((section) => ({
      id: String(section.section_id),
      name: section.section_name,
      className: section.class_name,
    }))
    .sort((first, second) => first.name.localeCompare(second.name, undefined, { numeric: true })), [configuredClassSections, selectedClassId]);
  const subjectOptions = useMemo(() => [...new Map(subjectAssignments
    .filter((assignment) => String(assignment.section_id) === selectedSectionId)
    .map((assignment) => [String(assignment.subject_id), {
      id: String(assignment.subject_id),
      name: assignment.subject_name,
      code: assignment.subject_code,
    }])).values()].sort((first, second) => first.name.localeCompare(second.name, undefined, { numeric: true })), [subjectAssignments, selectedSectionId]);
  const selectedAssignment = subjectAssignments.find((assignment) => (
    String(assignment.section_id) === selectedSectionId
    && String(assignment.subject_id) === selectedSubjectId
  ));
  const examOptions = useMemo(() => papers.filter((paper) => (
    String(paper.section_id) === selectedSectionId && String(paper.subject_id) === selectedSubjectId
  )), [papers, selectedSectionId, selectedSubjectId]);

  const filledMarks = useMemo(() => entryStudents.filter((student) => String(markValues[String(student.student_id)]?.marks ?? '').trim()).length, [entryStudents, markValues]);
  const resultGroups = useMemo(() => {
    const groups = new Map();
    results.forEach((result) => {
      const key = result.exam_name;
      if (!groups.has(key)) groups.set(key, { name: result.exam_name, results: [] });
      groups.get(key).results.push(result);
    });
    return [...groups.values()];
  }, [results]);

  const formatExamSchedule = (exam) => {
    if (!exam) return '';
    const dates = [exam.start_date, exam.end_date].filter(Boolean);
    const period = dates.length === 2 && dates[0] !== dates[1]
      ? `${formatDate(dates[0])} - ${formatDate(dates[1])}`
      : dates[0] ? formatDate(dates[0]) : '';
    return period ? `${exam.name} (${period})` : exam.name;
  };

  const selectPaper = (paper) => {
    if (!paper) return;
    setSelectedClassId(String(paper.class_id));
    setSelectedSectionId(String(paper.section_id));
    setSelectedSubjectId(String(paper.subject_id));
    setSelectedPaper(null);
    setEntryStudents([]);
    setMarkValues({});
    if (String(paper.id) === selectedPaperId) {
      setReloadKey((value) => value + 1);
    } else {
      setSelectedPaperId(String(paper.id));
    }
    setSuccess('');
    setError('');
    setMarkInputError('');
  };

  const clearSelectedPaper = (classId, sectionId, subjectId = '') => {
    setSelectedClassId(classId);
    setSelectedSectionId(sectionId);
    setSelectedSubjectId(subjectId);
    setSelectedPaper(null);
    setEntryStudents([]);
    setMarkValues({});
    setSuccess('');
    setError('');
    setMarkInputError('');
  };

  const selectConfiguredSubject = (classId, sectionId, subjectId) => {
    const paper = papers.find((item) => (
      String(item.section_id) === sectionId && String(item.subject_id) === subjectId
    ));
    if (paper) {
      selectPaper(paper);
    } else {
      clearSelectedPaper(classId, sectionId, subjectId);
    }
  };

  const selectClass = (classId) => {
    const section = configuredClassSections.find((item) => String(item.class_id) === classId);
    const assignment = section && subjectAssignments.find((item) => String(item.section_id) === String(section.section_id));
    if (section && assignment) {
      selectConfiguredSubject(classId, String(section.section_id), String(assignment.subject_id));
    } else if (section) {
      clearSelectedPaper(classId, String(section.section_id));
    }
  };

  const selectSection = (sectionId) => {
    const section = configuredClassSections.find((item) => String(item.section_id) === sectionId);
    const assignment = subjectAssignments.find((item) => String(item.section_id) === sectionId);
    if (section && assignment) {
      selectConfiguredSubject(String(section.class_id), sectionId, String(assignment.subject_id));
    } else if (section) {
      clearSelectedPaper(String(section.class_id), sectionId);
    }
  };

  const selectSubject = (subjectId) => {
    selectConfiguredSubject(selectedClassId, selectedSectionId, subjectId);
  };

  const setStudentMark = (studentId, field, value) => {
    const maximumMark = Math.min(100, Number(selectedPaper?.max_marks ?? 100));
    const normalizedValue = field === 'marks'
      ? (() => {
        const enteredDigits = value.replace(/\D/g, '');
        if (enteredDigits && Number(enteredDigits) > 100) {
          setMarkInputError('Marks cannot exceed 100. Enter a whole number from 0 to 100.');
          setSuccess('');
          return '';
        }
        const wholeNumber = enteredDigits.slice(0, 3);
        if (wholeNumber && Number(wholeNumber) > maximumMark) {
          setMarkInputError(`Marks cannot exceed the configured maximum of ${formatMarks(maximumMark)}.`);
          setSuccess('');
          return '';
        }
        setMarkInputError('');
        return wholeNumber;
      })()
      : value;
    setMarkValues((current) => ({
      ...current,
      [String(studentId)]: {
        marks: current[String(studentId)]?.marks ?? '',
        remarks: current[String(studentId)]?.remarks ?? '',
        [field]: normalizedValue,
      },
    }));
  };

  const saveMarks = async () => {
    if (!selectedPaper) return;
    const maxMarks = Math.min(100, Number(selectedPaper.max_marks));
    const records = entryStudents
      .filter((student) => String(markValues[String(student.student_id)]?.marks ?? '').trim())
      .map((student) => ({
        student_id: student.student_id,
        marks: Number(markValues[String(student.student_id)].marks),
        remarks: markValues[String(student.student_id)].remarks.trim() || null,
      }));
    if (!records.length) {
      setError('Enter at least one student mark before saving.');
      return;
    }
    if (records.some((record) => !Number.isInteger(record.marks) || record.marks < 0 || record.marks > maxMarks)) {
      setError(`Each mark must be a whole number between 0 and ${formatMarks(maxMarks)}.`);
      return;
    }
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await APIClient.post('/marks/entry', {
        exam_subject_id: selectedPaper.id,
        records,
      });
      setSuccess(data.message || 'Marks saved.');
      setReloadKey((value) => value + 1);
    } catch (requestError) {
      setError(apiError(requestError, 'Marks could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  if (!canManage && !canView) return null;

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:p-8">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><BookOpen className="h-6 w-6" /></span>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{canManage ? 'Student Marks' : 'Marks and Results'}</h1>
            <p className="mt-1 text-sm text-slate-500">{canManage ? (isAdmin ? 'Enter or correct marks for any scheduled exam subject.' : 'Enter and update marks for exam subjects assigned to you.') : 'View published marks for your linked student record.'}</p>
          </div>
        </div>
        <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${canManage ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-600'}`}>{canManage ? 'Edit access' : 'View only'}</span>
      </section>

      {error && <Message type="error" text={error} />}
      {markInputError && <Message type="error" text={markInputError} />}
      {success && <Message type="success" text={success} />}

      {canManage ? (
        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col justify-between gap-4 border-b border-slate-100 p-6 sm:flex-row sm:items-end">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Enter marks</h2>
              <p className="mt-1 text-sm text-slate-500">Choose the class, section, and subject, then enter each student's score up to the configured maximum.</p>
            </div>
            <div className="grid w-full gap-3 sm:grid-cols-2 xl:w-auto xl:grid-cols-3">
              <label className="block min-w-44 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <span className="mb-2 block">Class</span>
                <select value={selectedClassId} onChange={(event) => selectClass(event.target.value)} className={inputClasses} disabled={loading || !classOptions.length}>
                  {classOptions.map((classItem) => <option key={classItem.id} value={classItem.id}>{classItem.name}</option>)}
                </select>
              </label>
              <label className="block min-w-40 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <span className="mb-2 block">Section</span>
                <select value={selectedSectionId} onChange={(event) => selectSection(event.target.value)} className={inputClasses} disabled={loading || !sectionOptions.length}>
                  {sectionOptions.map((section) => <option key={section.id} value={section.id}>{section.name}</option>)}
                </select>
              </label>
              <label className="block min-w-48 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <span className="mb-2 block">Subject</span>
                <select value={selectedSubjectId} onChange={(event) => selectSubject(event.target.value)} className={inputClasses} disabled={loading || !subjectOptions.length}>
                  {subjectOptions.map((subject) => <option key={subject.id} value={subject.id}>{subject.code ? `${subject.name} (${subject.code})` : subject.name}</option>)}
                </select>
              </label>
              {examOptions.length > 1 && (
                <label className="block min-w-48 text-xs font-semibold uppercase tracking-wider text-slate-600 xl:col-span-3">
                  <span className="mb-2 block">Examination</span>
                  <select value={selectedPaperId} onChange={(event) => selectPaper(examOptions.find((paper) => String(paper.id) === event.target.value))} className={inputClasses}>
                    {examOptions.map((paper) => <option key={paper.id} value={paper.id}>{paper.exam_name} - {formatDate(paper.exam_date)}</option>)}
                  </select>
                </label>
              )}
            </div>
          </div>

          {selectedSectionId && selectedSubjectId && (
            <div className="border-b border-slate-100 px-6 py-3 text-sm text-slate-600">
              <strong className="text-slate-800">Assigned teacher:</strong>{' '}
              {selectedAssignment?.teacher_name || selectedPaper?.teacher_name || 'No teacher assigned'}
            </div>
          )}

          {loading ? <LoadingState text="Loading exam subject details..." /> : selectedPaper ? (
            <>
              <div className="grid gap-3 border-b border-slate-100 bg-slate-50 px-6 py-4 text-sm text-slate-600 sm:grid-cols-2 xl:grid-cols-4">
                <p><strong className="text-slate-800">Exam:</strong> {selectedPaper.exam_name}</p>
                <p><strong className="text-slate-800">Subject:</strong> {selectedPaper.subject_name}</p>
                <p><strong className="text-slate-800">Date:</strong> {formatDate(selectedPaper.exam_date)}</p>
                <p><strong className="text-slate-800">Maximum marks:</strong> {formatMarks(selectedPaper.max_marks)}{selectedPaper.passing_marks != null ? ` (Pass ${formatMarks(selectedPaper.passing_marks)})` : ''}</p>
              </div>
              {entryStudents.length ? (
                <>
                  <div className="hidden overflow-x-auto sm:block">
                    <table className="min-w-full divide-y divide-slate-100 text-left">
                      <thead className="bg-white text-xs uppercase tracking-wider text-slate-500">
                        <tr><th className="px-6 py-4 font-semibold">Student</th><th className="px-6 py-4 font-semibold">Admission no.</th><th className="w-44 px-6 py-4 font-semibold">Marks</th><th className="min-w-64 px-6 py-4 font-semibold">Remark</th></tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {entryStudents.map((student) => {
                          const values = markValues[String(student.student_id)] ?? { marks: '', remarks: '' };
                          return <tr key={student.student_id}>
                            <td className="px-6 py-4 font-semibold text-slate-800">{student.student_name}</td>
                            <td className="px-6 py-4 text-sm text-slate-500">{student.admission_number || '-'}</td>
                            <td className="px-6 py-3"><input type="text" inputMode="numeric" pattern="[0-9]*" maxLength={3} value={values.marks} onChange={(event) => setStudentMark(student.student_id, 'marks', event.target.value)} placeholder={`0-${formatMarks(Math.min(100, Number(selectedPaper.max_marks)))}`} className={inputClasses} aria-label={`Marks for ${student.student_name}`} /></td>
                            <td className="px-6 py-3"><input maxLength={1000} value={values.remarks} onChange={(event) => setStudentMark(student.student_id, 'remarks', event.target.value)} placeholder="Optional remark" className={inputClasses} aria-label={`Remark for ${student.student_name}`} /></td>
                          </tr>;
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="space-y-3 p-4 sm:hidden">
                    {entryStudents.map((student) => {
                      const values = markValues[String(student.student_id)] ?? { marks: '', remarks: '' };
                      return (
                        <article key={student.student_id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          <div className="min-w-0">
                            <p className="break-words font-semibold text-slate-900">{student.student_name}</p>
                            <p className="mt-1 text-xs text-slate-500">Admission no. {student.admission_number || '-'}</p>
                          </div>
                          <div className="mt-4 grid gap-3">
                            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                              <span className="mb-1.5 block">Marks</span>
                              <input type="text" inputMode="numeric" pattern="[0-9]*" maxLength={3} value={values.marks} onChange={(event) => setStudentMark(student.student_id, 'marks', event.target.value)} placeholder={`0-${formatMarks(Math.min(100, Number(selectedPaper.max_marks)))}`} className={inputClasses} aria-label={`Marks for ${student.student_name}`} />
                            </label>
                            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                              <span className="mb-1.5 block">Remark</span>
                              <input maxLength={1000} value={values.remarks} onChange={(event) => setStudentMark(student.student_id, 'remarks', event.target.value)} placeholder="Optional remark" className={inputClasses} aria-label={`Remark for ${student.student_name}`} />
                            </label>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-6 py-5">
                    <p className="text-sm text-slate-500">{filledMarks} of {entryStudents.length} student{entryStudents.length === 1 ? '' : 's'} ready to save. Saved marks can be updated here by {isAdmin ? 'Admin' : 'you'}.</p>
                    <button type="button" disabled={saving || !filledMarks} onClick={saveMarks} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"><FileText className="h-4 w-4" />{saving ? 'Saving...' : 'Save marks'}</button>
                  </div>
                </>
              ) : <EmptyState text="No active students are enrolled in this exam section." />}
            </>
          ) : <EmptyState text={selectedSubjectId ? 'No examination is scheduled for the selected class, section, and subject.' : isAdmin ? 'Assign a subject and schedule an examination in Academics before entering marks.' : 'No configured subject assignments are available for your teacher profile yet.'} />}
        </section>
      ) : (
        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 p-6">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Results</h2>
              <p className="mt-1 text-sm text-slate-500">Marks are available for exam subjects that have been entered by the assigned teacher or updated by Admin.</p>
            </div>
            {canView && (
              <div className="mt-5 grid max-w-3xl gap-4 sm:grid-cols-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                  <span className="mb-2 block">Academic year</span>
                  <select value={selectedAcademicYearId} onChange={(event) => { setSelectedAcademicYearId(event.target.value); setSelectedExamId(''); setSuccess(''); }} disabled={!academicYears.length} className={inputClasses}>
                    {academicYears.length ? academicYears.map((year) => <option key={year.id} value={year.id}>{year.name}{year.is_current ? ' (Current)' : ''}</option>) : <option value="">No academic years configured</option>}
                  </select>
                </label>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                  <span className="mb-2 block">Examination schedule</span>
                  <select value={selectedExamId} onChange={(event) => { setSelectedExamId(event.target.value); setSuccess(''); }} disabled={!examSchedules.length} className={inputClasses}>
                    {examSchedules.length ? examSchedules.map((exam) => <option key={exam.id} value={exam.id}>{formatExamSchedule(exam)}</option>) : <option value="">No examinations scheduled for this year</option>}
                  </select>
                </label>
                {role === 'parent' && (
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <span className="mb-2 block">Child</span>
                    <select value={selectedStudentId} onChange={(event) => { setSelectedStudentId(event.target.value); setSelectedExamId(''); setSuccess(''); }} disabled={!linkedStudents.length} className={inputClasses}>
                      {linkedStudents.length ? linkedStudents.map((student) => <option key={student.id} value={student.id}>{student.name} {student.admission_number ? `- ${student.admission_number}` : ''}</option>) : <option value="">No linked children</option>}
                    </select>
                  </label>
                )}
              </div>
            )}
          </div>
          {loading ? <LoadingState text="Loading marks results..." /> : results.length ? (
            <div className="divide-y divide-slate-100">
              {resultGroups.map((group) => (
                <section key={group.name}>
                  <div className="border-b border-slate-100 bg-indigo-50/50 px-6 py-4">
                    <h3 className="text-base font-bold text-slate-900">{group.name}</h3>
                    <p className="mt-1 text-sm text-slate-500">{group.results.length} subject{group.results.length === 1 ? '' : 's'} recorded</p>
                  </div>
                  <div className="hidden overflow-x-auto sm:block">
                    <table className="min-w-full divide-y divide-slate-100 text-left">
                      <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                        <tr><th className="px-6 py-4 font-semibold">Subject</th><th className="px-6 py-4 font-semibold">Class</th><th className="px-6 py-4 font-semibold">Marks</th><th className="px-6 py-4 font-semibold">Status</th><th className="px-6 py-4 font-semibold">Remark</th></tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {group.results.map((result) => {
                          const passed = result.passing_marks == null || Number(result.marks) >= Number(result.passing_marks);
                          return <tr key={result.id}>
                            <td className="px-6 py-4"><p className="font-semibold text-slate-800">{result.subject_name}</p><p className="mt-1 text-xs text-slate-500">{formatDate(result.exam_date)}</p></td>
                            <td className="px-6 py-4 text-sm text-slate-600">{result.class_name} - Section {result.section_name}</td>
                            <td className="px-6 py-4 font-semibold text-slate-800">{formatMarks(result.marks)} / {formatMarks(result.max_marks)}</td>
                            <td className="px-6 py-4"><span className={`rounded-full px-3 py-1 text-xs font-semibold ${passed ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>{passed ? 'Pass' : 'Fail'}</span></td>
                            <td className="max-w-sm px-6 py-4 text-sm text-slate-600">{result.remarks || '-'}</td>
                          </tr>;
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="space-y-3 p-4 sm:hidden">
                    {group.results.map((result) => {
                      const passed = result.passing_marks == null || Number(result.marks) >= Number(result.passing_marks);
                      return (
                        <article key={result.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0"><p className="break-words font-semibold text-slate-900">{result.subject_name}</p><p className="mt-1 text-xs text-slate-500">{formatDate(result.exam_date)}</p></div>
                            <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${passed ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>{passed ? 'Pass' : 'Fail'}</span>
                          </div>
                          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                            <div><dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">Class</dt><dd className="mt-1 break-words font-medium text-slate-800">{result.class_name} - Section {result.section_name}</dd></div>
                            <div><dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">Marks</dt><dd className="mt-1 font-semibold text-slate-900">{formatMarks(result.marks)} / {formatMarks(result.max_marks)}</dd></div>
                            <div className="col-span-2"><dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">Remark</dt><dd className="mt-1 break-words text-slate-700">{result.remarks || '-'}</dd></div>
                          </dl>
                        </article>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          ) : <EmptyState text={role === 'parent' ? 'No marks have been entered for the selected student yet.' : 'No marks have been entered for your student record yet.'} />}
        </section>
      )}
    </div>
  );
}

function Message({ type, text }) {
  const success = type === 'success';
  const Icon = success ? CheckCircle2 : AlertCircle;
  return <div role={success ? 'status' : 'alert'} className={`flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm font-medium ${success ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-rose-200 bg-rose-50 text-rose-700'}`}><Icon className="mt-0.5 h-4 w-4 shrink-0" />{text}</div>;
}

function LoadingState({ text }) {
  return <div className="px-6 py-12 text-center text-sm text-slate-500">{text}</div>;
}

function EmptyState({ text }) {
  return <div className="m-6 rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-5 py-12 text-center text-sm text-slate-500">{text}</div>;
}
