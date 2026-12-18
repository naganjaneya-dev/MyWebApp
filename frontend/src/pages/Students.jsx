import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Users,
  Search,
  Filter,
  Plus,
  Mail,
  Phone,
  X,
  CheckCircle2,
  AlertCircle,
  Download,
  FileText,
} from '../components/Icons';
import APIClient from '../api/client';
import PhoneNumberInput from '../components/PhoneNumberInput';
import { isAdministratorRole, isFrontOfficeRole, normalizeRole } from '../utils/roles';
import { getStatesForCountry, getStudentProfileLocation } from '../utils/studentProfileLocation';
import useDirectoryPermissions from '../hooks/useDirectoryPermissions';

const blankStudent = {
  name: '',
  surname: '',
  grade: '',
  email: '',
  phone: '',
  parent_name: '',
  parent_email: '',
  board_of_study: '',
  state_board: '',
  medium_of_study: '',
  date_of_birth: '',
  gender: '',
  religion: '',
  caste: '',
  sub_caste: '',
  address: '',
  nationality: '',
  country: '',
  state: '',
  pin_code: '',
  mother_tongue: '',
  blood_group: '',
  student_id: '',
  pen_id: '',
  appar_id: '',
  student_aadhaar: '',
  father_aadhaar: '',
  mother_aadhaar: '',
  father_contact: '',
  mother_contact: '',
  previous_school_name: '',
  transfer_certificate: null,
};

const studyLanguages = [
  'English',
  'Assamese',
  'Bengali',
  'Bodo',
  'Dogri',
  'Gujarati',
  'Hindi',
  'Kannada',
  'Kashmiri',
  'Konkani',
  'Maithili',
  'Malayalam',
  'Manipuri (Meitei)',
  'Marathi',
  'Nepali',
  'Odia',
  'Punjabi',
  'Sanskrit',
  'Santali',
  'Sindhi',
  'Tamil',
  'Telugu',
  'Urdu',
];

const inputClasses = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 outline-none transition focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10';
const personNameInputProps = {
  pattern: "[\\p{L}](?:[\\p{L}\\p{M}]|[\\s.,'’\\-])*",
  title: 'Use letters, spaces, apostrophes, hyphens, periods, and commas only.',
  maxLength: 200,
};

const toTitleCase = (value) => value
  .toLowerCase()
  .split('_')
  .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
  .join(' ');

const initials = (name) => name
  .split(' ')
  .filter(Boolean)
  .map((part) => part[0])
  .join('')
  .slice(0, 2)
  .toUpperCase() || 'ST';

const aadhaarDigits = (value) => value.replace(/\D/g, '').slice(0, 12);
const isLkgGrade = (grade) => /^LKG(?:\s*[-–]\s*|$)/i.test(String(grade ?? '').trim());
const generateStudentIdentifier = (grade, board, students, boards) => {
  const normalizedGrade = String(grade ?? '').trim();
  const gradeCode = normalizedGrade
    .replace(/^Grade\s+/i, 'G')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  const boardCode = String(board ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!gradeCode || !boardCode || !boards.includes(board)) return '';

  const prefix = `${gradeCode}${boardCode}`;
  const identifierPattern = new RegExp(`^${prefix}(\\d+)$`);
  const largestSequence = students.reduce((largest, student) => {
    const match = String(student.student_id ?? '').match(identifierPattern);
    return match ? Math.max(largest, Number(match[1])) : largest;
  }, 0);
  return `${prefix}${String(largestSequence + 1).padStart(4, '0')}`;
};
const includeCurrentOption = (options, currentValue) => (
  currentValue && !options.includes(currentValue) ? [currentValue, ...options] : options
);
const includeCurrentCountry = (countries, currentValue) => (
  currentValue && !countries.some((country) => country.code === currentValue)
    ? [{ code: currentValue, name: currentValue }, ...countries]
    : countries
);

const getApiError = (error, fallback) => {
  if (error.response?.status === 404 && error.response?.data?.detail === 'Not Found') {
    return 'The API currently running on port 8000 is outdated and does not include student editing. Restart it from the project root with .\\start-local.ps1, then try again.';
  }
  return error.response?.data?.detail || fallback;
};

export default function Students() {
  const role = normalizeRole(localStorage.getItem('role'));
  const isPrincipalDirectory = isAdministratorRole(role);
  const isFrontOfficeDirectory = isFrontOfficeRole(role);
  const requiresGradeSelection = isPrincipalDirectory || isFrontOfficeDirectory;
  const { permissions } = useDirectoryPermissions(role);
  const { add: canAddStudents, edit: canEditStudents } = permissions.students;
  const studentLocation = useMemo(() => getStudentProfileLocation(), []);
  const [searchParams, setSearchParams] = useSearchParams();
  const searchTerm = searchParams.get('search') ?? '';
  const [gradeFilter, setGradeFilter] = useState(() => (requiresGradeSelection ? '' : 'All'));
  const [students, setStudents] = useState([]);
  const [configuredGrades, setConfiguredGrades] = useState([]);
  const [classSectionsError, setClassSectionsError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [importSuccess, setImportSuccess] = useState('');
  const importFileRef = useRef(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [editError, setEditError] = useState('');
  const [editingStudent, setEditingStudent] = useState(null);
  const [editStudent, setEditStudent] = useState(null);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [newStudent, setNewStudent] = useState(blankStudent);
  const newStudentStates = useMemo(() => getStatesForCountry(newStudent.country), [newStudent.country]);
  const editStudentStates = useMemo(() => getStatesForCountry(editStudent?.country), [editStudent?.country]);

  const loadStudents = async () => {
    setIsLoading(true);
    try {
      const [studentsResult, academicsResult] = await Promise.allSettled([
        APIClient.get('/students'),
        APIClient.get('/academics/class-sections'),
      ]);
      if (studentsResult.status === 'rejected') throw studentsResult.reason;
      const { data } = studentsResult.value;
      setStudents(data);
      if (academicsResult.status === 'fulfilled') {
        const academicSections = academicsResult.value.data?.class_sections ?? [];
        setConfiguredGrades([...new Set(academicSections
          .filter((section) => section.section_id && section.class_name && section.section_name)
          .map((section) => `${section.class_name}-${section.section_name}`))]
          .sort((first, second) => first.localeCompare(second, undefined, { numeric: true })));
        setClassSectionsError('');
      } else {
        setConfiguredGrades([]);
        setClassSectionsError(academicsResult.reason.response?.data?.detail || 'Class and section options could not be loaded. Check API access and retry.');
      }
      setLoadError('');
    } catch (error) {
      setLoadError(getApiError(error, 'Student records could not be loaded. Check that the API is running and try again.'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const requestId = window.setTimeout(() => {
      loadStudents();
    }, 0);
    return () => window.clearTimeout(requestId);
  }, []);

  useEffect(() => {
    if (!canAddStudents || isLoading || searchParams.get('action') !== 'add') return;
    const requestId = window.setTimeout(() => {
      setNewStudent({ ...blankStudent, grade: configuredGrades[0] ?? '', country: studentLocation.countryCode ?? '' });
      setFormError('');
      setIsAddModalOpen(true);
      const nextSearchParams = new URLSearchParams(searchParams);
      nextSearchParams.delete('action');
      setSearchParams(nextSearchParams, { replace: true });
    }, 0);
    return () => window.clearTimeout(requestId);
  }, [canAddStudents, configuredGrades, isLoading, searchParams, setSearchParams, studentLocation]);

  const updateSearchTerm = (value) => {
    const nextSearchParams = new URLSearchParams(searchParams);
    if (value) {
      nextSearchParams.set('search', value);
    } else {
      nextSearchParams.delete('search');
    }
    setSearchParams(nextSearchParams, { replace: true });
  };

  const openAddStudentModal = () => {
    setNewStudent({ ...blankStudent, grade: configuredGrades[0] ?? '', country: studentLocation.countryCode ?? '' });
    setFormError('');
    setIsAddModalOpen(true);
  };

  const handleAddStudent = async (event) => {
    event.preventDefault();
    setIsSubmitting(true);
    setFormError('');

    try {
      await APIClient.post('/students', {
        ...newStudent,
        date_of_birth: newStudent.date_of_birth || null,
        gender: newStudent.gender || null,
        parent_email: newStudent.parent_email.trim(),
      });
      setIsAddModalOpen(false);
      setNewStudent(blankStudent);
      await loadStudents();
    } catch (error) {
      setFormError(getApiError(error, 'The student could not be saved. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleImportStudents = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setIsImporting(true);
    setImportError('');
    setImportSuccess('');
    const formData = new FormData();
    formData.append('file', file);
    try {
      // Let the browser set the multipart boundary for this FormData request.
      const { data } = await APIClient.post('/students/import', formData);
      setImportSuccess(`${data.imported} student${data.imported === 1 ? '' : 's'} imported successfully.`);
      await loadStudents();
    } catch (error) {
      const responseData = error.response?.data;
      const detail = responseData?.detail;
      if (detail && typeof detail === 'object' && Array.isArray(detail.rows)) {
        setImportError([
          detail.message || 'Correct the CSV rows and upload the file again.',
          ...detail.rows.map((row) => `Row ${row.row}: ${row.errors.join(' ')}`),
        ].join('\n'));
      } else if (Array.isArray(detail)) {
        const messages = detail
          .map((issue) => {
            const field = Array.isArray(issue.loc)
              ? issue.loc.filter((part) => part !== 'body').join('.')
              : '';
            return [field, issue.msg].filter(Boolean).join(': ');
          })
          .filter(Boolean);
        setImportError(messages.length
          ? `The server rejected the CSV upload:\n${messages.join('\n')}`
          : 'The server rejected the CSV upload. Check that the file is a valid CSV and try again.');
      } else if (detail && typeof detail === 'object') {
        setImportError(
          detail.message
          || responseData?.message
          || `The server could not import the CSV (HTTP ${error.response?.status || 'unknown'}).`
        );
      } else {
        setImportError(
          typeof detail === 'string'
            ? detail
            : error.response
              ? `The server could not import the CSV (HTTP ${error.response.status}). Please try again.`
              : `Could not reach the import service (${error.message || 'network error'}). Check the connection and try again.`
        );
      }
    } finally {
      setIsImporting(false);
    }
  };

  const openEditStudentModal = (student) => {
    setSelectedStudent(null);
    setEditingStudent(student);
    setEditStudent({
      full_name: student.name,
      grade: student.grade,
      email: student.email ?? '',
      phone: student.phone ?? '',
      parent_name: student.parent_name === 'Not assigned' ? '' : student.parent_name,
      parent_email: student.parent_email ?? '',
      board_of_study: student.board_of_study ?? '',
      state_board: student.state_board ?? '',
      medium_of_study: student.medium_of_study ?? '',
      date_of_birth: student.date_of_birth ?? '',
      gender: student.gender ?? '',
      religion: student.religion ?? '',
      caste: student.caste ?? '',
      sub_caste: student.sub_caste ?? '',
      address: student.address ?? '',
      nationality: student.nationality ?? '',
      country: student.country ?? studentLocation.countryCode ?? '',
      state: student.state ?? '',
      pin_code: student.pin_code ?? '',
      mother_tongue: student.mother_tongue ?? '',
      blood_group: student.blood_group ?? '',
      student_id: student.student_id ?? '',
      pen_id: student.pen_id ?? '',
      appar_id: student.appar_id ?? '',
      student_aadhaar: student.student_aadhaar ?? '',
      father_aadhaar: student.father_aadhaar ?? '',
      mother_aadhaar: student.mother_aadhaar ?? '',
      father_contact: student.father_contact ?? '',
      mother_contact: student.mother_contact ?? '',
      previous_school_name: student.previous_school_name ?? '',
      transfer_certificate: student.transfer_certificate ?? null,
      status: student.status,
    });
    setEditError('');
    setIsEditModalOpen(true);
  };

  const handleUpdateStudent = async (event) => {
    event.preventDefault();
    if (!editingStudent || !editStudent) return;
    setIsUpdating(true);
    setEditError('');
    try {
      await APIClient.put(`/students/${editingStudent.id}`, {
        ...editStudent,
        email: editStudent.email.trim() || null,
        phone: editStudent.phone.trim() || null,
        parent_name: editStudent.parent_name.trim() || null,
        parent_email: editStudent.parent_email.trim() || null,
        board_of_study: editStudent.board_of_study.trim() || null,
        state_board: editStudent.board_of_study === 'State Board' ? editStudent.state_board.trim() || null : null,
        medium_of_study: editStudent.medium_of_study || null,
        date_of_birth: editStudent.date_of_birth || null,
        gender: editStudent.gender || null,
        religion: editStudent.religion.trim() || null,
        caste: editStudent.caste.trim() || null,
        sub_caste: editStudent.sub_caste.trim() || null,
        address: editStudent.address.trim() || null,
        nationality: editStudent.nationality.trim() || null,
        country: editStudent.country || null,
        state: editStudent.state.trim() || null,
        pin_code: editStudent.pin_code.trim() || null,
        mother_tongue: editStudent.mother_tongue.trim() || null,
        blood_group: editStudent.blood_group || null,
        student_id: editStudent.student_id.trim() || null,
        pen_id: editStudent.pen_id.trim() || null,
        appar_id: editStudent.appar_id.trim() || null,
        student_aadhaar: aadhaarDigits(editStudent.student_aadhaar) || null,
        father_aadhaar: aadhaarDigits(editStudent.father_aadhaar) || null,
        mother_aadhaar: aadhaarDigits(editStudent.mother_aadhaar) || null,
        father_contact: editStudent.father_contact.trim() || null,
        mother_contact: editStudent.mother_contact.trim() || null,
      });
      setIsEditModalOpen(false);
      setEditingStudent(null);
      setEditStudent(null);
      await loadStudents();
    } catch (error) {
      setEditError(getApiError(error, 'The student could not be updated. Please try again.'));
    } finally {
      setIsUpdating(false);
    }
  };

  const filteredStudents = useMemo(() => students.filter((student) => {
    const normalizedSearchTerm = searchTerm.toLowerCase();
    const matchesSearch = [
      student.name,
      student.email ?? '',
      student.grade,
      student.parent_name,
      student.status,
      student.admission_number,
      student.student_id ?? '',
    ].some((value) => value.toLowerCase().includes(normalizedSearchTerm));
    const matchesGrade = requiresGradeSelection
      ? student.grade === gradeFilter
      : gradeFilter === 'All' || student.grade === gradeFilter;
    return matchesSearch && matchesGrade;
  }), [gradeFilter, requiresGradeSelection, searchTerm, students]);
  const gradeFilterOptions = useMemo(() => {
    const gradeValues = configuredGrades.length
      ? configuredGrades
      : students.map((student) => student.grade).filter((grade) => grade && grade !== 'Not assigned');
    return [...new Set(gradeValues)].sort((first, second) => first.localeCompare(second, undefined, { numeric: true }));
  }, [configuredGrades, students]);
  const shouldShowStudentRecords = !requiresGradeSelection || Boolean(gradeFilter);

  return (
    <div className="space-y-8">
      <div className="flex flex-col items-start justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-xs sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Student Directory</h1>
          <p className="text-sm text-slate-500">{canAddStudents ? 'Review student records and add new enrollments.' : 'Manage student records, enrollment status, and parent contacts.'}</p>
        </div>
        {canAddStudents && <div className="flex flex-wrap items-center gap-2">
          <input ref={importFileRef} type="file" accept=".csv,text/csv" onChange={handleImportStudents} className="hidden" aria-label="Choose student CSV file" />
          <button type="button" onClick={() => importFileRef.current?.click()} disabled={isImporting} className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:cursor-wait disabled:opacity-60">
            <FileText className="h-4 w-4" />{isImporting ? 'Importing...' : 'Import CSV'}
          </button>
          <a href="/student-import-template.csv" download className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50">
            <Download className="h-4 w-4" />Template
          </a>
          <button
            type="button"
            onClick={openAddStudentModal}
            className="flex items-center space-x-2 rounded-xl bg-indigo-600 px-5 py-3 font-semibold text-white shadow-lg shadow-indigo-600/30 transition-all hover:bg-indigo-700"
          >
            <Plus className="h-5 w-5" />
            <span>Add New Student</span>
          </button>
        </div>}
      </div>

      {canAddStudents && <p className="-mt-5 text-xs text-slate-500">Import a UTF-8 CSV from the template. Include student name, surname, grade (for example, Grade 10-A), email and phone, parent name and email, plus a father or mother contact. Student IDs are assigned automatically when blank. Use YYYY-MM-DD for dates and a two-letter country code such as IN (or India).</p>}
      {importSuccess && <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm font-medium text-emerald-800">{importSuccess}</div>}
      {importError && <div role="alert" className="whitespace-pre-line rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-medium text-rose-700">{importError}</div>}

      <div className="flex flex-col items-center justify-between gap-4 md:flex-row">
        <div className="relative w-full md:w-96">
          <Search className="absolute left-4 top-3.5 h-5 w-5 text-slate-400" />
          <input
            type="search"
            placeholder="Search by name, Student ID, or email..."
            value={searchTerm}
            onChange={(event) => updateSearchTerm(event.target.value)}
            className="w-full rounded-2xl border border-slate-200 bg-white py-3 pl-12 pr-4 text-sm font-medium text-slate-800 shadow-xs transition-all placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-4 focus:ring-indigo-600/10"
          />
        </div>

        <div className="flex w-full items-center space-x-3 md:w-auto">
          <div className="flex items-center space-x-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 shadow-xs">
            <Filter className="h-4 w-4 text-slate-400" />
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Grade:</span>
            <select
              value={gradeFilter}
              onChange={(event) => setGradeFilter(event.target.value)}
              className="cursor-pointer border-none bg-transparent text-sm font-bold text-slate-800 outline-none"
            >
              {requiresGradeSelection
                ? <option value="">Select Grade</option>
                : <option value="All">All Grades</option>}
              {gradeFilterOptions.map((grade) => <option key={grade} value={grade}>{grade}</option>)}
            </select>
          </div>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-medium text-rose-700">
          <span>{loadError}</span>
          <button type="button" onClick={loadStudents} className="font-semibold underline underline-offset-4">Retry</button>
        </div>
      )}

      {shouldShowStudentRecords && isLoading ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3" aria-label="Loading student records">
          {[1, 2, 3].map((card) => <div key={card} className="h-72 animate-pulse rounded-3xl border border-slate-200 bg-white" />)}
        </div>
      ) : shouldShowStudentRecords ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {filteredStudents.map((student) => {
            const studentStatus = toTitleCase(student.status);
            return (
              <article key={student.id} className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-6 shadow-xs transition-all hover:shadow-md">
                <div>
                  <div className="mb-4 flex items-start justify-between">
                    <div className="flex items-center space-x-3">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-base font-bold text-white shadow-md shadow-indigo-600/20">{initials(student.name)}</div>
                      <div>
                        <h2 className="text-base font-bold text-slate-900">{student.name}</h2>
                        <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-600">{student.grade}</span>
                      </div>
                    </div>
                    <span className={`inline-flex items-center space-x-1 rounded-full px-2.5 py-1 text-xs font-semibold ${student.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
                      {student.status === 'ACTIVE' ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
                      <span>{studentStatus}</span>
                    </span>
                  </div>

                  <div className="my-4 space-y-2.5 text-xs text-slate-600">
                    <div className="flex items-center space-x-2"><FileText className="h-4 w-4 text-slate-400" /><span>Roll Number: <strong className="text-slate-800">{student.roll_number || 'Not assigned'}</strong></span></div>
                    <div className="flex items-center space-x-2"><FileText className="h-4 w-4 text-slate-400" /><span>Student ID: <strong className="text-slate-800">{student.student_id || 'Not assigned'}</strong></span></div>
                    <div className="flex items-center space-x-2"><Mail className="h-4 w-4 text-slate-400" /><span>{student.email ?? 'No email recorded'}</span></div>
                    <div className="flex items-center space-x-2"><Phone className="h-4 w-4 text-slate-400" /><span>{student.phone ?? 'No phone recorded'}</span></div>
                    <div className="flex items-center space-x-2"><Users className="h-4 w-4 text-slate-400" /><span>Parent: <strong className="text-slate-800">{student.parent_name}</strong></span></div>
                  </div>
                </div>

                <div className="flex gap-3 border-t border-slate-100 pt-4">
                  <button type="button" onClick={() => setSelectedStudent(student)} className="w-1/2 rounded-xl bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-indigo-50 hover:text-indigo-600">View Profile</button>
                  {canEditStudents && <button type="button" onClick={() => openEditStudentModal(student)} className="w-1/2 rounded-xl bg-indigo-50 px-4 py-2.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100">Edit</button>}
                </div>
              </article>
            );
          })}
        </div>
      ) : null}

      {shouldShowStudentRecords && !isLoading && filteredStudents.length === 0 && !loadError && (
        <div className="rounded-3xl border border-slate-200 bg-white py-16 text-center">
          <Users className="mx-auto mb-3 h-12 w-12 text-slate-300" />
          <h2 className="text-lg font-bold text-slate-800">No students found</h2>
          <p className="text-sm text-slate-500">{students.length ? 'Try adjusting your search query or grade filter.' : canAddStudents ? 'Add the first student to begin building the directory.' : 'No student records are available for this school yet.'}</p>
          {!students.length && canAddStudents && <button type="button" onClick={openAddStudentModal} className="mt-5 text-sm font-semibold text-indigo-600 hover:text-indigo-700">Add New Student</button>}
        </div>
      )}

      {canAddStudents && isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="add-student-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-slate-100 bg-white p-8 shadow-2xl">
            <div className="mb-6 flex items-center justify-between">
              <div>
                <h2 id="add-student-title" className="text-xl font-bold text-slate-900">Add New Student</h2>
                <p className="mt-1 text-xs text-slate-500">Student and parent accounts are created automatically. The father contact is used for the parent account when supplied; otherwise, the mother contact is used. Initial passwords are the registered mobile numbers and must be changed at sign-in.</p>
              </div>
              <button type="button" onClick={() => setIsAddModalOpen(false)} aria-label="Close add student form" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </div>

            <form onSubmit={handleAddStudent} className="space-y-4">
              {formError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{formError}</div>}
              <div className="border-b border-slate-100 pb-2">
                <h3 className="text-sm font-bold text-slate-900">Student details</h3>
                <p className="mt-1 text-xs text-slate-500">Name, surname, grade, student email and contact, parent email, and one parent contact are required. Country defaults to {studentLocation.countryName} from this browser&apos;s region.</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Surname"><input required {...personNameInputProps} value={newStudent.surname} onChange={(event) => setNewStudent((current) => ({ ...current, surname: event.target.value }))} placeholder="e.g. O'Connor" className={inputClasses} /></FormField>
                <FormField label="Name"><input required {...personNameInputProps} value={newStudent.name} onChange={(event) => setNewStudent((current) => ({ ...current, name: event.target.value }))} placeholder="e.g. Anne-Marie" className={inputClasses} /></FormField>
              </div>
              <FormField label="Grade & Section"><select required value={newStudent.grade} onChange={(event) => {
                const grade = event.target.value;
                setNewStudent((current) => {
                  const updatedStudent = {
                    ...current,
                    grade,
                    student_id: generateStudentIdentifier(grade, current.board_of_study, students, studentLocation.boards),
                    ...(isLkgGrade(grade) ? { previous_school_name: '', transfer_certificate: null } : {}),
                  };
                  return updatedStudent;
                });
              }} className={inputClasses} disabled={!configuredGrades.length}><option value="" disabled>{configuredGrades.length ? 'Select a configured class and section' : 'No class sections are configured'}</option>{configuredGrades.map((grade) => <option key={grade} value={grade}>{grade}</option>)}</select></FormField>
              <p className="-mt-2 text-xs text-slate-500">Roll Number is assigned automatically within the selected grade and section, in alphabetical order by student name.</p>
              {classSectionsError ? <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"><span>{classSectionsError}</span><button type="button" onClick={loadStudents} className="shrink-0 font-semibold underline underline-offset-2">Retry</button></div> : !configuredGrades.length && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Ask an administrator to configure class sections before enrolling students.</p>}
              {newStudent.grade && !isLkgGrade(newStudent.grade) && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField label="Transfer Certificate Received"><select value={newStudent.transfer_certificate == null ? '' : newStudent.transfer_certificate ? 'YES' : 'NO'} onChange={(event) => setNewStudent((current) => {
                    const transfer_certificate = event.target.value === '' ? null : event.target.value === 'YES';
                    return { ...current, transfer_certificate, ...(transfer_certificate ? {} : { previous_school_name: '' }) };
                  })} className={inputClasses}><option value="">Select status</option><option value="YES">Yes</option><option value="NO">No</option></select></FormField>
                  {newStudent.transfer_certificate && <FormField label="Previous School Name"><input value={newStudent.previous_school_name} onChange={(event) => setNewStudent((current) => ({ ...current, previous_school_name: event.target.value }))} placeholder="Previous school name" className={inputClasses} /></FormField>}
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Board of Study"><select required value={newStudent.board_of_study} onChange={(event) => setNewStudent((current) => {
                  const board_of_study = event.target.value;
                  return {
                    ...current,
                    board_of_study,
                    student_id: generateStudentIdentifier(current.grade, board_of_study, students, studentLocation.boards),
                    state_board: board_of_study === 'State Board' ? current.state_board : '',
                  };
                })} className={inputClasses}><option value="">Select board of study</option>{studentLocation.boards.map((board) => <option key={board} value={board}>{board}</option>)}</select></FormField>
                {newStudent.board_of_study === 'State Board' && <FormField label="State Board"><select required value={newStudent.state_board} onChange={(event) => setNewStudent((current) => ({ ...current, state_board: event.target.value }))} className={inputClasses}><option value="">Select state board</option>{studentLocation.stateBoards.map((board) => <option key={board} value={board}>{board}</option>)}</select></FormField>}
                <FormField label="Medium of Study"><select value={newStudent.medium_of_study} onChange={(event) => setNewStudent((current) => ({ ...current, medium_of_study: event.target.value }))} className={inputClasses}><option value="">Select medium of study</option>{studyLanguages.map((language) => <option key={language} value={language}>{language}</option>)}</select></FormField>
                <FormField label="Date of Birth"><input type="date" max={new Date().toISOString().slice(0, 10)} value={newStudent.date_of_birth} onChange={(event) => setNewStudent((current) => ({ ...current, date_of_birth: event.target.value }))} className={inputClasses} /></FormField>
                <FormField label="Gender"><select value={newStudent.gender} onChange={(event) => setNewStudent((current) => ({ ...current, gender: event.target.value }))} className={inputClasses}><option value="">Select gender</option><option value="MALE">Male</option><option value="FEMALE">Female</option><option value="OTHER">Other</option><option value="PREFER_NOT_TO_SAY">Prefer not to say</option></select></FormField>
                <FormField label="Mother Tongue"><input value={newStudent.mother_tongue} onChange={(event) => setNewStudent((current) => ({ ...current, mother_tongue: event.target.value }))} placeholder="e.g. Tamil" className={inputClasses} /></FormField>
                <FormField label="Nationality"><input value={newStudent.nationality} onChange={(event) => setNewStudent((current) => ({ ...current, nationality: event.target.value }))} placeholder="e.g. Indian" className={inputClasses} /></FormField>
                <FormField label="Religion"><input value={newStudent.religion} onChange={(event) => setNewStudent((current) => ({ ...current, religion: event.target.value }))} className={inputClasses} /></FormField>
                <FormField label="Caste"><input value={newStudent.caste} onChange={(event) => setNewStudent((current) => ({ ...current, caste: event.target.value }))} className={inputClasses} /></FormField>
                <FormField label="Sub Caste"><input value={newStudent.sub_caste} onChange={(event) => setNewStudent((current) => ({ ...current, sub_caste: event.target.value }))} className={inputClasses} /></FormField>
                <FormField label="Blood Group"><select value={newStudent.blood_group} onChange={(event) => setNewStudent((current) => ({ ...current, blood_group: event.target.value }))} className={inputClasses}><option value="">Select blood group</option>{['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((group) => <option key={group} value={group}>{group}</option>)}</select></FormField>
              </div>
              <FormField label="Address"><textarea rows="3" value={newStudent.address} onChange={(event) => setNewStudent((current) => ({ ...current, address: event.target.value }))} placeholder="Residential address" className={inputClasses} /></FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Country"><select value={newStudent.country} onChange={(event) => setNewStudent((current) => ({ ...current, country: event.target.value, state: '' }))} className={inputClasses}><option value="">Select country</option>{studentLocation.countries.map((country) => <option key={country.code} value={country.code}>{country.name}</option>)}</select></FormField>
                <FormField label="State"><select value={newStudent.state} onChange={(event) => setNewStudent((current) => ({ ...current, state: event.target.value }))} className={inputClasses} disabled={!newStudentStates.length}><option value="">{newStudent.country ? (newStudentStates.length ? 'Select state' : 'No state list available') : 'Select country first'}</option>{newStudentStates.map((state) => <option key={state} value={state}>{state}</option>)}</select></FormField>
                <FormField label="Pin Code"><input value={newStudent.pin_code} onChange={(event) => setNewStudent((current) => ({ ...current, pin_code: event.target.value }))} placeholder="e.g. 600001" maxLength="20" className={inputClasses} /></FormField>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Student ID"><input inputMode="text" pattern="[A-Za-z0-9]*" readOnly required value={newStudent.student_id} placeholder="Select grade and board" aria-describedby="student-id-help" className={`${inputClasses} read-only:bg-slate-100 read-only:text-slate-600`} /><span id="student-id-help" className="mt-1 block text-[8px] text-red-600"><strong>Note:</strong> Generated from the selected grade and board using letters and numbers only.</span></FormField>
                <FormField label="PEN ID"><input value={newStudent.pen_id} onChange={(event) => setNewStudent((current) => ({ ...current, pen_id: event.target.value }))} className={inputClasses} /></FormField>
                <FormField label="Student APPAR ID"><input value={newStudent.appar_id} onChange={(event) => setNewStudent((current) => ({ ...current, appar_id: event.target.value }))} className={inputClasses} /></FormField>
                <FormField label="Student Aadhaar ID"><input inputMode="numeric" maxLength="12" value={newStudent.student_aadhaar} onChange={(event) => setNewStudent((current) => ({ ...current, student_aadhaar: aadhaarDigits(event.target.value) }))} placeholder="12-digit Aadhaar number" className={inputClasses} /></FormField>
              </div>
              <FormField label="Student Email ID"><input required type="email" value={newStudent.email} onChange={(event) => setNewStudent((current) => ({ ...current, email: event.target.value }))} placeholder="student@school.edu" className={inputClasses} /></FormField>
              <FormField label="Student Contact Number"><PhoneNumberInput required value={newStudent.phone} onChange={(phone) => setNewStudent((current) => ({ ...current, phone }))} placeholder="98765 43210" aria-label="Student contact number" /></FormField>
              <div className="border-b border-slate-100 pb-2 pt-2">
                <h3 className="text-sm font-bold text-slate-900">Parent and guardian details</h3>
              </div>
              <FormField label="Parent / Guardian Name"><input required {...personNameInputProps} value={newStudent.parent_name} onChange={(event) => setNewStudent((current) => ({ ...current, parent_name: event.target.value }))} placeholder="Parent or guardian name" className={inputClasses} /></FormField>
              <FormField label="Parent Email ID"><input required type="email" value={newStudent.parent_email} onChange={(event) => setNewStudent((current) => ({ ...current, parent_email: event.target.value }))} placeholder="parent@school.edu" className={inputClasses} /></FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Father Aadhaar"><input inputMode="numeric" maxLength="12" value={newStudent.father_aadhaar} onChange={(event) => setNewStudent((current) => ({ ...current, father_aadhaar: aadhaarDigits(event.target.value) }))} placeholder="12-digit Aadhaar number" className={inputClasses} /></FormField>
                <FormField label="Mother Aadhaar"><input inputMode="numeric" maxLength="12" value={newStudent.mother_aadhaar} onChange={(event) => setNewStudent((current) => ({ ...current, mother_aadhaar: aadhaarDigits(event.target.value) }))} placeholder="12-digit Aadhaar number" className={inputClasses} /></FormField>
              </div>
              <div className="space-y-4">
                <FormField label="Father Contact"><PhoneNumberInput value={newStudent.father_contact} onChange={(father_contact) => setNewStudent((current) => ({ ...current, father_contact }))} placeholder="98765 43210" aria-label="Father contact number" /></FormField>
                <FormField label="Mother Contact"><PhoneNumberInput value={newStudent.mother_contact} onChange={(mother_contact) => setNewStudent((current) => ({ ...current, mother_contact }))} placeholder="98765 43210" aria-label="Mother contact number" /></FormField>
              </div>
              <div className="flex space-x-3 pt-4">
                <button type="button" disabled={isSubmitting} onClick={() => setIsAddModalOpen(false)} className="w-1/2 rounded-xl bg-slate-100 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60">Cancel</button>
                <button type="submit" disabled={isSubmitting || !configuredGrades.length} className="w-1/2 rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/30 transition-all hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-70">{isSubmitting ? 'Saving...' : 'Save Student'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {canEditStudents && isEditModalOpen && editStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="edit-student-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-slate-100 bg-white p-8 shadow-2xl">
            <div className="mb-6 flex items-center justify-between">
              <div>
                <h2 id="edit-student-title" className="text-xl font-bold text-slate-900">Edit Student</h2>
                <p className="mt-1 text-xs text-slate-500">Admission number {editingStudent?.admission_number} stays unchanged.</p>
              </div>
              <button type="button" onClick={() => setIsEditModalOpen(false)} aria-label="Close edit student form" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </div>

            <form onSubmit={handleUpdateStudent} className="space-y-4">
              {editError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{editError}</div>}
              <div className="border-b border-slate-100 pb-2">
                <h3 className="text-sm font-bold text-slate-900">Student details</h3>
                <p className="mt-1 text-xs text-slate-500">Complete or correct any available profile information. Country defaults to {studentLocation.countryName} when it has not been recorded yet.</p>
              </div>
              <FormField label="Full Name"><input required {...personNameInputProps} value={editStudent.full_name} onChange={(event) => setEditStudent((current) => ({ ...current, full_name: event.target.value }))} className={inputClasses} /></FormField>
              <FormField label="Grade & Section"><select value={editStudent.grade} onChange={(event) => {
                const grade = event.target.value;
                setEditStudent((current) => ({
                  ...current,
                  grade,
                  ...(isLkgGrade(grade) ? { previous_school_name: '', transfer_certificate: null } : {}),
                }));
              }} className={inputClasses}>{[...new Set([...configuredGrades, editStudent.grade].filter(Boolean))].map((grade) => <option key={grade} value={grade}>{grade}</option>)}</select></FormField>
              {editStudent.grade && !isLkgGrade(editStudent.grade) && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField label="Transfer Certificate Received"><select value={editStudent.transfer_certificate == null ? '' : editStudent.transfer_certificate ? 'YES' : 'NO'} onChange={(event) => setEditStudent((current) => {
                    const transfer_certificate = event.target.value === '' ? null : event.target.value === 'YES';
                    return { ...current, transfer_certificate, ...(transfer_certificate ? {} : { previous_school_name: '' }) };
                  })} className={inputClasses}><option value="">Select status</option><option value="YES">Yes</option><option value="NO">No</option></select></FormField>
                  {editStudent.transfer_certificate && <FormField label="Previous School Name"><input value={editStudent.previous_school_name} onChange={(event) => setEditStudent((current) => ({ ...current, previous_school_name: event.target.value }))} placeholder="Previous school name" className={inputClasses} /></FormField>}
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Board of Study"><select value={editStudent.board_of_study} onChange={(event) => setEditStudent((current) => ({ ...current, board_of_study: event.target.value, state_board: event.target.value === 'State Board' ? current.state_board : '' }))} className={inputClasses}><option value="">Select board of study</option>{includeCurrentOption(studentLocation.boards, editStudent.board_of_study).map((board) => <option key={board} value={board}>{board}</option>)}</select></FormField>
                {editStudent.board_of_study === 'State Board' && <FormField label="State Board"><select required value={editStudent.state_board} onChange={(event) => setEditStudent((current) => ({ ...current, state_board: event.target.value }))} className={inputClasses}><option value="">Select state board</option>{includeCurrentOption(studentLocation.stateBoards, editStudent.state_board).map((board) => <option key={board} value={board}>{board}</option>)}</select></FormField>}
                <FormField label="Medium of Study"><select value={editStudent.medium_of_study} onChange={(event) => setEditStudent((current) => ({ ...current, medium_of_study: event.target.value }))} className={inputClasses}><option value="">Select medium of study</option>{includeCurrentOption(studyLanguages, editStudent.medium_of_study).map((language) => <option key={language} value={language}>{language}</option>)}</select></FormField>
                <FormField label="Date of Birth"><input type="date" max={new Date().toISOString().slice(0, 10)} value={editStudent.date_of_birth} onChange={(event) => setEditStudent((current) => ({ ...current, date_of_birth: event.target.value }))} className={inputClasses} /></FormField>
                <FormField label="Gender"><select value={editStudent.gender} onChange={(event) => setEditStudent((current) => ({ ...current, gender: event.target.value }))} className={inputClasses}><option value="">Select gender</option><option value="MALE">Male</option><option value="FEMALE">Female</option><option value="OTHER">Other</option><option value="PREFER_NOT_TO_SAY">Prefer not to say</option></select></FormField>
                <FormField label="Mother Tongue"><input value={editStudent.mother_tongue} onChange={(event) => setEditStudent((current) => ({ ...current, mother_tongue: event.target.value }))} placeholder="e.g. Tamil" className={inputClasses} /></FormField>
                <FormField label="Nationality"><input value={editStudent.nationality} onChange={(event) => setEditStudent((current) => ({ ...current, nationality: event.target.value }))} placeholder="e.g. Indian" className={inputClasses} /></FormField>
                <FormField label="Religion"><input value={editStudent.religion} onChange={(event) => setEditStudent((current) => ({ ...current, religion: event.target.value }))} className={inputClasses} /></FormField>
                <FormField label="Caste"><input value={editStudent.caste} onChange={(event) => setEditStudent((current) => ({ ...current, caste: event.target.value }))} className={inputClasses} /></FormField>
                <FormField label="Sub Caste"><input value={editStudent.sub_caste} onChange={(event) => setEditStudent((current) => ({ ...current, sub_caste: event.target.value }))} className={inputClasses} /></FormField>
                <FormField label="Blood Group"><select value={editStudent.blood_group} onChange={(event) => setEditStudent((current) => ({ ...current, blood_group: event.target.value }))} className={inputClasses}><option value="">Select blood group</option>{['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((group) => <option key={group} value={group}>{group}</option>)}</select></FormField>
              </div>
              <FormField label="Address"><textarea rows="3" value={editStudent.address} onChange={(event) => setEditStudent((current) => ({ ...current, address: event.target.value }))} placeholder="Residential address" className={inputClasses} /></FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Country"><select value={editStudent.country} onChange={(event) => setEditStudent((current) => ({ ...current, country: event.target.value, state: '' }))} className={inputClasses}><option value="">Select country</option>{includeCurrentCountry(studentLocation.countries, editStudent.country).map((country) => <option key={country.code} value={country.code}>{country.name}</option>)}</select></FormField>
                <FormField label="State"><select value={editStudent.state} onChange={(event) => setEditStudent((current) => ({ ...current, state: event.target.value }))} className={inputClasses} disabled={!editStudentStates.length}><option value="">{editStudent.country ? (editStudentStates.length ? 'Select state' : 'No state list available') : 'Select country first'}</option>{includeCurrentOption(editStudentStates, editStudent.state).map((state) => <option key={state} value={state}>{state}</option>)}</select></FormField>
                <FormField label="Pin Code"><input value={editStudent.pin_code} onChange={(event) => setEditStudent((current) => ({ ...current, pin_code: event.target.value }))} placeholder="e.g. 600001" maxLength="20" className={inputClasses} /></FormField>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Student ID"><input value={editStudent.student_id} onChange={(event) => setEditStudent((current) => ({ ...current, student_id: event.target.value }))} className={inputClasses} /></FormField>
                <FormField label="PEN ID"><input value={editStudent.pen_id} onChange={(event) => setEditStudent((current) => ({ ...current, pen_id: event.target.value }))} className={inputClasses} /></FormField>
                <FormField label="Student APPAR ID"><input value={editStudent.appar_id} onChange={(event) => setEditStudent((current) => ({ ...current, appar_id: event.target.value }))} className={inputClasses} /></FormField>
                <FormField label="Student Aadhaar ID"><input inputMode="numeric" maxLength="12" value={editStudent.student_aadhaar} onChange={(event) => setEditStudent((current) => ({ ...current, student_aadhaar: aadhaarDigits(event.target.value) }))} placeholder="12-digit Aadhaar number" className={inputClasses} /></FormField>
              </div>
              <FormField label="Student Email ID"><input type="email" value={editStudent.email} onChange={(event) => setEditStudent((current) => ({ ...current, email: event.target.value }))} placeholder="student@school.edu" className={inputClasses} /></FormField>
              <FormField label="Student Contact Number"><PhoneNumberInput value={editStudent.phone} onChange={(phone) => setEditStudent((current) => ({ ...current, phone }))} placeholder="98765 43210" aria-label="Student contact number" /></FormField>
              <div className="border-b border-slate-100 pb-2 pt-2">
                <h3 className="text-sm font-bold text-slate-900">Parent and guardian details</h3>
              </div>
              <FormField label="Parent / Guardian Name"><input {...personNameInputProps} value={editStudent.parent_name} onChange={(event) => setEditStudent((current) => ({ ...current, parent_name: event.target.value }))} placeholder="Leave blank to remove the primary guardian" className={inputClasses} /></FormField>
              <FormField label="Parent / Guardian Email"><input type="email" value={editStudent.parent_email} onChange={(event) => setEditStudent((current) => ({ ...current, parent_email: event.target.value }))} placeholder="parent@school.edu" className={inputClasses} /></FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Father Aadhaar"><input inputMode="numeric" maxLength="12" value={editStudent.father_aadhaar} onChange={(event) => setEditStudent((current) => ({ ...current, father_aadhaar: aadhaarDigits(event.target.value) }))} placeholder="12-digit Aadhaar number" className={inputClasses} /></FormField>
                <FormField label="Mother Aadhaar"><input inputMode="numeric" maxLength="12" value={editStudent.mother_aadhaar} onChange={(event) => setEditStudent((current) => ({ ...current, mother_aadhaar: aadhaarDigits(event.target.value) }))} placeholder="12-digit Aadhaar number" className={inputClasses} /></FormField>
              </div>
              <div className="space-y-4">
                <FormField label="Father Contact"><PhoneNumberInput value={editStudent.father_contact} onChange={(father_contact) => setEditStudent((current) => ({ ...current, father_contact }))} placeholder="98765 43210" aria-label="Father contact number" /></FormField>
                <FormField label="Mother Contact"><PhoneNumberInput value={editStudent.mother_contact} onChange={(mother_contact) => setEditStudent((current) => ({ ...current, mother_contact }))} placeholder="98765 43210" aria-label="Mother contact number" /></FormField>
              </div>
              <FormField label="Enrollment Status"><select value={editStudent.status} onChange={(event) => setEditStudent((current) => ({ ...current, status: event.target.value }))} className={inputClasses}>
                {['ACTIVE', 'INACTIVE', 'TRANSFERRED', 'GRADUATED', 'WITHDRAWN'].map((value) => <option key={value} value={value}>{toTitleCase(value)}</option>)}
              </select></FormField>
              <div className="flex space-x-3 pt-4">
                <button type="button" disabled={isUpdating} onClick={() => setIsEditModalOpen(false)} className="w-1/2 rounded-xl bg-slate-100 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60">Cancel</button>
                <button type="submit" disabled={isUpdating} className="w-1/2 rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/30 transition-all hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-70">{isUpdating ? 'Saving...' : 'Save Changes'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="student-profile-title" className="w-full max-w-md rounded-3xl border border-slate-100 bg-white p-8 shadow-2xl">
            <div className="mb-6 flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-lg font-bold text-white">{initials(selectedStudent.name)}</div>
                <div><h2 id="student-profile-title" className="text-xl font-bold text-slate-900">{selectedStudent.name}</h2><p className="text-xs font-semibold text-indigo-600">{selectedStudent.grade}</p></div>
              </div>
              <button type="button" onClick={() => setSelectedStudent(null)} aria-label="Close student profile" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-4 rounded-2xl border border-slate-100 bg-slate-50 p-4 text-sm text-slate-600">
              <ProfileRow label="Roll Number" value={selectedStudent.roll_number || 'Not assigned'} />
              <ProfileRow label="Student ID" value={selectedStudent.student_id || 'Not assigned'} />
              <ProfileRow label="Admission No." value={selectedStudent.admission_number} />
              <ProfileRow label="Email" value={selectedStudent.email ?? 'No email recorded'} />
              <ProfileRow label="Phone" value={selectedStudent.phone ?? 'No phone recorded'} />
              <ProfileRow label="Medium of Study" value={selectedStudent.medium_of_study ?? 'Not specified'} />
              <ProfileRow label="Parent" value={selectedStudent.parent_name} />
              <ProfileRow label="Status" value={toTitleCase(selectedStudent.status)} accent />
            </div>
            <button type="button" onClick={() => setSelectedStudent(null)} className="mt-6 w-full rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white transition-all hover:bg-indigo-700">Close Profile</button>
          </div>
        </div>
      )}
    </div>
  );
}

function FormField({ label, children }) {
  return <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600"><span className="mb-1 block">{label}</span>{children}</label>;
}

function ProfileRow({ label, value, accent = false }) {
  return <div className="flex justify-between gap-4"><span className="font-medium text-slate-400">{label}:</span><span className={`text-right font-semibold ${accent ? 'text-emerald-600' : 'text-slate-800'}`}>{value}</span></div>;
}
