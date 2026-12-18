import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Users,
  Award,
  CheckCircle2,
  AlertCircle,
  Search,
  Filter,
  Plus,
  Mail,
  Phone,
  X,
  Download,
  FileText,
} from '../components/Icons';
import APIClient from '../api/client';
import PhoneNumberInput from '../components/PhoneNumberInput';
import { isFrontOfficeRole, normalizeRole } from '../utils/roles';
import useDirectoryPermissions from '../hooks/useDirectoryPermissions';

const blankTeacher = {
  name: '',
  surname: '',
  teacher_category: '',
  specialty: '',
  years_of_experience: '',
  email: '',
  phone: '',
  date_of_birth: '',
  gender: '',
  address: '',
  nationality: '',
  state: '',
  mother_tongue: '',
  blood_group: '',
  aadhaar_id: '',
};

const teacherCategories = [
  'Principal',
  'PGT Teacher',
  'TGT Teacher',
  'PRT Teacher',
  'Office and Admin',
  'Non Teaching Staff',
];

const isNonTeachingStaff = (category) => ['Office and Admin', 'Non Teaching Staff', 'Support Staff'].includes(category);
const shouldShowStaffEmail = (category) => !['Non Teaching Staff', 'Support Staff'].includes(category);
const isStaffEmailRequired = (category) => !isNonTeachingStaff(category);
const displayStaffCategory = (category) => ({
  'PGT Teacher': 'PGT',
  'TGT Teacher': 'TGT',
  'PRT Teacher': 'PRT',
  'Support Staff': 'Non Teaching Staff',
}[category] || category);

const suggestedSpecialties = [
  'Biology', 'Chemistry', 'Computer Science', 'English', 'History', 'Literature',
  'Mathematics', 'Physics', 'Social Studies', 'Sports',
];

const inputClasses = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 outline-none transition focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10';
const personNameInputProps = {
  pattern: "[\\p{L}](?:[\\p{L}\\p{M}]|[\\s.,'’\\-])*",
  title: 'Use letters, spaces, apostrophes, hyphens, periods, and commas only.',
  maxLength: 200,
};

const getApiError = (error, fallback) => {
  if (error.response?.status === 404 && error.response?.data?.detail === 'Not Found') {
    return 'The API currently running on port 8000 is outdated and does not include teacher editing. Restart it from the project root with .\\start-local.ps1, then try again.';
  }
  return error.response?.data?.detail || fallback;
};

const initials = (name) => name
  .split(' ')
  .filter(Boolean)
  .map((part) => part[0])
  .join('')
  .slice(0, 2)
  .toUpperCase() || 'TC';

const formatStatus = (status) => status
  .toLowerCase()
  .split('_')
  .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
  .join(' ');

const formatDate = (date) => (date ? new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric',
}).format(new Date(`${date}T00:00:00`)) : 'Not recorded');

const aadhaarDigits = (value) => value.replace(/\D/g, '').slice(0, 12);
const formatExperience = (value) => {
  if (value === null || value === undefined || value === '') return 'Not recorded';
  const years = Number(value);
  return `${years} year${years === 1 ? '' : 's'}`;
};

export default function Teachers() {
  const role = normalizeRole(localStorage.getItem('role'));
  const isFrontOfficeDirectory = isFrontOfficeRole(role);
  const { permissions } = useDirectoryPermissions(role);
  const { add: canAddTeachers, edit: canEditTeachers } = permissions.teachers;
  const [searchParams, setSearchParams] = useSearchParams();
  const searchTerm = searchParams.get('search') ?? '';
  const [specialtyFilter, setSpecialtyFilter] = useState(() => (isFrontOfficeDirectory ? '' : 'All'));
  const [teachers, setTeachers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [importSuccess, setImportSuccess] = useState('');
  const importFileRef = useRef(null);
  const [newTeacher, setNewTeacher] = useState(blankTeacher);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [editError, setEditError] = useState('');
  const [editingTeacher, setEditingTeacher] = useState(null);
  const [editTeacher, setEditTeacher] = useState(null);
  const [selectedTeacher, setSelectedTeacher] = useState(null);

  const loadTeachers = async () => {
    setIsLoading(true);
    try {
      const { data } = await APIClient.get('/teachers');
      setTeachers(data);
      setLoadError('');
    } catch (error) {
      setLoadError(getApiError(error, 'Staff records could not be loaded. Check that the API is running and try again.'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const requestId = window.setTimeout(() => {
      loadTeachers();
    }, 0);
    return () => window.clearTimeout(requestId);
  }, []);

  useEffect(() => {
    if (!canAddTeachers || isLoading || searchParams.get('action') !== 'add') return;
    const requestId = window.setTimeout(() => {
      setNewTeacher(blankTeacher);
      setFormError('');
      setIsAddModalOpen(true);
      const nextSearchParams = new URLSearchParams(searchParams);
      nextSearchParams.delete('action');
      setSearchParams(nextSearchParams, { replace: true });
    }, 0);
    return () => window.clearTimeout(requestId);
  }, [canAddTeachers, isLoading, searchParams, setSearchParams]);

  const updateSearchTerm = (value) => {
    const nextSearchParams = new URLSearchParams(searchParams);
    if (value) {
      nextSearchParams.set('search', value);
    } else {
      nextSearchParams.delete('search');
    }
    setSearchParams(nextSearchParams, { replace: true });
  };

  const openAddTeacherModal = () => {
    setNewTeacher(blankTeacher);
    setFormError('');
    setIsAddModalOpen(true);
  };

  const handleAddTeacher = async (event) => {
    event.preventDefault();
    setIsSubmitting(true);
    setFormError('');

    try {
      const { data } = await APIClient.post('/teachers', {
        ...newTeacher,
        teacher_category: newTeacher.teacher_category || null,
        specialty: isNonTeachingStaff(newTeacher.teacher_category) ? null : newTeacher.specialty,
        email: shouldShowStaffEmail(newTeacher.teacher_category) ? (newTeacher.email.trim() || null) : null,
        years_of_experience: newTeacher.years_of_experience === '' ? null : Number(newTeacher.years_of_experience),
        date_of_birth: newTeacher.date_of_birth || null,
        gender: newTeacher.gender || null,
      });
      setTeachers((current) => [data, ...current]);
      setNewTeacher(blankTeacher);
      setIsAddModalOpen(false);
    } catch (error) {
      setFormError(getApiError(error, 'The staff member could not be saved. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleImportTeachers = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setIsImporting(true);
    setImportError('');
    setImportSuccess('');
    const formData = new FormData();
    formData.append('file', file);
    try {
      const { data } = await APIClient.post('/teachers/import', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setImportSuccess(`${data.imported} staff member${data.imported === 1 ? '' : 's'} imported successfully.`);
      await loadTeachers();
    } catch (error) {
      const detail = error.response?.data?.detail;
      if (detail && typeof detail === 'object' && Array.isArray(detail.rows)) {
        setImportError([
          detail.message || 'Correct the CSV rows and upload the file again.',
          ...detail.rows.map((row) => `Row ${row.row}: ${row.errors.join(' ')}`),
        ].join('\n'));
      } else {
        setImportError(typeof detail === 'string' ? detail : 'The CSV could not be imported. Check the file and try again.');
      }
    } finally {
      setIsImporting(false);
    }
  };

  const openEditTeacherModal = (teacher) => {
    setSelectedTeacher(null);
    setEditingTeacher(teacher);
    setEditTeacher({
      full_name: teacher.name,
      teacher_category: displayStaffCategory(teacher.teacher_category ?? ''),
      specialty: teacher.specialty === 'Not assigned' ? '' : teacher.specialty,
      years_of_experience: teacher.years_of_experience ?? '',
      email: teacher.email ?? '',
      phone: teacher.phone ?? '',
      date_of_birth: teacher.date_of_birth ?? '',
      gender: teacher.gender ?? '',
      address: teacher.address ?? '',
      nationality: teacher.nationality ?? '',
      state: teacher.state ?? '',
      mother_tongue: teacher.mother_tongue ?? '',
      blood_group: teacher.blood_group ?? '',
      aadhaar_id: teacher.aadhaar_id ?? '',
      status: teacher.status,
    });
    setEditError('');
    setIsEditModalOpen(true);
  };

  const handleUpdateTeacher = async (event) => {
    event.preventDefault();
    if (!editingTeacher || !editTeacher) return;
    setIsUpdating(true);
    setEditError('');
    try {
      const { data } = await APIClient.put(`/teachers/${editingTeacher.id}`, {
        ...editTeacher,
        teacher_category: editTeacher.teacher_category || null,
        specialty: editTeacher.specialty.trim() || null,
        years_of_experience: editTeacher.years_of_experience === '' ? null : Number(editTeacher.years_of_experience),
        email: editTeacher.email.trim() || null,
        phone: editTeacher.phone.trim() || null,
        date_of_birth: editTeacher.date_of_birth || null,
        gender: editTeacher.gender || null,
        address: editTeacher.address.trim() || null,
        nationality: editTeacher.nationality.trim() || null,
        state: editTeacher.state.trim() || null,
        mother_tongue: editTeacher.mother_tongue.trim() || null,
        blood_group: editTeacher.blood_group || null,
        aadhaar_id: aadhaarDigits(editTeacher.aadhaar_id) || null,
      });
      setTeachers((current) => current.map((teacher) => (teacher.id === data.id ? data : teacher)));
      setIsEditModalOpen(false);
      setEditingTeacher(null);
      setEditTeacher(null);
    } catch (error) {
      setEditError(getApiError(error, 'The staff member could not be updated. Please try again.'));
    } finally {
      setIsUpdating(false);
    }
  };

  const specialties = useMemo(() => {
    const specialtyValues = [...new Set([
      ...suggestedSpecialties,
      ...teachers.map((teacher) => teacher.specialty),
    ].filter(Boolean).sort((first, second) => first.localeCompare(second)))];
    return isFrontOfficeDirectory ? specialtyValues : ['All', ...specialtyValues];
  }, [isFrontOfficeDirectory, teachers]);

  const filteredTeachers = useMemo(() => teachers.filter((teacher) => {
    const normalizedSearchTerm = searchTerm.toLowerCase();
    const matchesSearch = [
      teacher.name,
      teacher.teacher_category ?? '',
      teacher.specialty,
      teacher.email ?? '',
      teacher.phone ?? '',
      teacher.employee_number,
      teacher.status,
    ].some((value) => value.toLowerCase().includes(normalizedSearchTerm));
    const matchesSpecialty = isFrontOfficeDirectory
      ? teacher.specialty === specialtyFilter
      : specialtyFilter === 'All' || teacher.specialty === specialtyFilter;
    return matchesSearch && matchesSpecialty;
  }), [isFrontOfficeDirectory, searchTerm, specialtyFilter, teachers]);
  const shouldShowTeacherRecords = !isFrontOfficeDirectory || Boolean(specialtyFilter);
  const isNewNonTeachingStaff = isNonTeachingStaff(newTeacher.teacher_category);
  const isEditingNonTeachingStaff = isNonTeachingStaff(editTeacher?.teacher_category);

  return (
    <div className="space-y-8">
      <div className="flex flex-col items-start justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-xs sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Staff Directory</h1>
          <p className="text-sm text-slate-500">{canAddTeachers ? 'Review staff records and add new staff.' : 'Manage staff profiles, school roles, and contact details.'}</p>
        </div>
        {canAddTeachers && <div className="flex flex-wrap items-center gap-2">
          <input ref={importFileRef} type="file" accept=".csv,text/csv" onChange={handleImportTeachers} className="hidden" aria-label="Choose staff CSV file" />
          <button type="button" onClick={() => importFileRef.current?.click()} disabled={isImporting} className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:cursor-wait disabled:opacity-60">
            <FileText className="h-4 w-4" />{isImporting ? 'Importing...' : 'Import CSV'}
          </button>
          <a href="/teacher-import-template.csv" download className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50">
            <Download className="h-4 w-4" />Template
          </a>
          <button
            type="button"
            onClick={openAddTeacherModal}
            className="flex items-center space-x-2 rounded-xl bg-indigo-600 px-5 py-3 font-semibold text-white shadow-lg shadow-indigo-600/30 transition-all hover:bg-indigo-700"
          >
            <Plus className="h-5 w-5" />
            <span>Add New Staff</span>
          </button>
        </div>}
      </div>

      {canAddTeachers && <p className="-mt-5 text-xs text-slate-500">Import a UTF-8 CSV from the template. Name, surname, staff category, and phone are required. Teaching roles also need specialty and email. Dates accept YYYY-MM-DD or DD-MM-YYYY.</p>}
      {importSuccess && <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm font-medium text-emerald-800">{importSuccess}</div>}
      {importError && <div role="alert" className="whitespace-pre-line rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-medium text-rose-700">{importError}</div>}

      <div className="flex flex-col items-center justify-between gap-4 md:flex-row">
        <div className="relative w-full md:w-96">
          <Search className="absolute left-4 top-3.5 h-5 w-5 text-slate-400" />
          <input
            type="search"
            placeholder="Search by staff name..."
            value={searchTerm}
            onChange={(event) => updateSearchTerm(event.target.value)}
            className="w-full rounded-2xl border border-slate-200 bg-white py-3 pl-12 pr-4 text-sm font-medium text-slate-800 shadow-xs transition-all placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-4 focus:ring-indigo-600/10"
          />
        </div>

        <div className="flex w-full min-w-0 items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 shadow-xs md:w-auto md:max-w-sm">
          <Filter className="h-4 w-4 shrink-0 text-slate-400" />
          <span className="shrink-0 whitespace-nowrap text-xs font-semibold uppercase tracking-wider text-slate-500">Specialty:</span>
          <select value={specialtyFilter} onChange={(event) => setSpecialtyFilter(event.target.value)} title={specialtyFilter || 'Select Specialty'} className="min-w-0 flex-1 max-w-[11rem] cursor-pointer truncate border-none bg-transparent text-sm font-bold text-slate-800 outline-none md:max-w-52">
            {isFrontOfficeDirectory && <option value="">Select Specialty</option>}
            {specialties.map((specialty) => <option key={specialty} value={specialty}>{specialty === 'All' ? 'All Specialties' : specialty}</option>)}
          </select>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-medium text-rose-700">
          <span>{loadError}</span>
          <button type="button" onClick={loadTeachers} className="font-semibold underline underline-offset-4">Retry</button>
        </div>
      )}

      {shouldShowTeacherRecords && isLoading ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3" aria-label="Loading staff records">
          {[1, 2, 3].map((card) => <div key={card} className="h-72 animate-pulse rounded-3xl border border-slate-200 bg-white" />)}
        </div>
      ) : shouldShowTeacherRecords ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {filteredTeachers.map((teacher) => {
            const teacherStatus = formatStatus(teacher.status);
            return (
              <article key={teacher.id} className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-6 shadow-xs transition-all hover:shadow-md">
                <div>
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center space-x-3">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-base font-bold text-white shadow-md shadow-emerald-600/20">{initials(teacher.name)}</div>
                      <div className="min-w-0">
                        <h2 className="truncate text-base font-bold text-slate-900">{teacher.name}</h2>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          <span className="inline-block max-w-full truncate rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">{displayStaffCategory(teacher.teacher_category) || 'Category not assigned'}</span>
                          <span className="inline-block max-w-full truncate rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-600">{teacher.specialty}</span>
                        </div>
                      </div>
                    </div>
                    <span className={`inline-flex shrink-0 items-center space-x-1 rounded-full px-2.5 py-1 text-xs font-semibold ${teacher.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
                      {teacher.status === 'ACTIVE' ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
                      <span>{teacherStatus}</span>
                    </span>
                  </div>

                  <div className="my-4 space-y-2.5 text-xs text-slate-600">
                    <div className="flex items-center space-x-2"><Award className="h-4 w-4 text-slate-400" /><span>Joined: <strong className="text-slate-800">{formatDate(teacher.joining_date)}</strong></span></div>
                    <div className="flex items-center space-x-2"><Mail className="h-4 w-4 text-slate-400" /><span className="truncate">{teacher.email ?? 'No email recorded'}</span></div>
                    <div className="flex items-center space-x-2"><Phone className="h-4 w-4 text-slate-400" /><span>{teacher.phone ?? 'No phone recorded'}</span></div>
                    <div className="flex items-center space-x-2"><Users className="h-4 w-4 text-slate-400" /><span>Staff ID: <strong className="text-slate-800">{teacher.employee_number}</strong></span></div>
                  </div>
                </div>

                <div className="flex gap-3 border-t border-slate-100 pt-4">
                  <button type="button" onClick={() => setSelectedTeacher(teacher)} className="w-1/2 rounded-xl bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-emerald-50 hover:text-emerald-600">View Profile</button>
                  {canEditTeachers && <button type="button" onClick={() => openEditTeacherModal(teacher)} className="w-1/2 rounded-xl bg-indigo-50 px-4 py-2.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100">Edit</button>}
                </div>
              </article>
            );
          })}
        </div>
      ) : null}

      {shouldShowTeacherRecords && !isLoading && filteredTeachers.length === 0 && !loadError && (
        <div className="rounded-3xl border border-slate-200 bg-white py-16 text-center">
          <Users className="mx-auto mb-3 h-12 w-12 text-slate-300" />
          <h2 className="text-lg font-bold text-slate-800">No staff found</h2>
          <p className="text-sm text-slate-500">{teachers.length ? 'Try adjusting your search query or specialty filter.' : canAddTeachers ? 'Add the first staff member to begin building the staff directory.' : 'No staff records are available for this school yet.'}</p>
          {!teachers.length && canAddTeachers && <button type="button" onClick={openAddTeacherModal} className="mt-5 text-sm font-semibold text-indigo-600 hover:text-indigo-700">Add New Staff</button>}
        </div>
      )}

      {canAddTeachers && isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="add-teacher-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-slate-100 bg-white p-8 shadow-2xl">
            <div className="mb-6 flex items-center justify-between">
              <div>
                <h2 id="add-teacher-title" className="text-xl font-bold text-slate-900">Add New Staff</h2>
        <p className="mt-1 text-xs text-slate-500">A staff ID and joining date are generated automatically. If a Staff Email ID is provided, it is saved with the staff login. The registered mobile number is the temporary password.</p>
              </div>
              <button type="button" onClick={() => setIsAddModalOpen(false)} aria-label="Close add teacher form" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </div>

            <form onSubmit={handleAddTeacher} className="space-y-4">
              {formError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{formError}</div>}
              <div className="border-b border-slate-100 pb-2">
                <h3 className="text-sm font-bold text-slate-900">Staff details</h3>
                <p className="mt-1 text-xs text-slate-500">Name, surname, staff category, and Staff Contact Number are required. Subject Specialty and Staff Email ID are required for teaching roles.</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Surname"><input required {...personNameInputProps} value={newTeacher.surname} onChange={(event) => setNewTeacher((current) => ({ ...current, surname: event.target.value }))} placeholder="e.g. O'Connor" className={inputClasses} /></FormField>
                <FormField label="Name"><input required {...personNameInputProps} value={newTeacher.name} onChange={(event) => setNewTeacher((current) => ({ ...current, name: event.target.value }))} placeholder="e.g. Anne-Marie" className={inputClasses} /></FormField>
              </div>
              <FormField label="Staff Category (Role)">
                <select required value={newTeacher.teacher_category} onChange={(event) => setNewTeacher((current) => ({
                  ...current,
                  teacher_category: event.target.value,
                  ...(isNonTeachingStaff(event.target.value) ? { specialty: '', email: '' } : {}),
                }))} className={inputClasses}>
                  <option value="">Select staff category</option>
                  {teacherCategories.map((category) => <option key={category} value={category}>{displayStaffCategory(category)}</option>)}
                </select>
              </FormField>
              {!isNewNonTeachingStaff && <FormField label="Subject Specialty"><input required list="teacher-specialties" value={newTeacher.specialty} onChange={(event) => setNewTeacher((current) => ({ ...current, specialty: event.target.value }))} placeholder="e.g. Mathematics" className={inputClasses} /><datalist id="teacher-specialties">{suggestedSpecialties.map((specialty) => <option key={specialty} value={specialty} />)}</datalist></FormField>}
              <FormField label="Years of Experience"><input type="number" inputMode="decimal" min="0" max="60" step="0.5" value={newTeacher.years_of_experience} onChange={(event) => setNewTeacher((current) => ({ ...current, years_of_experience: event.target.value }))} placeholder="e.g. 5" className={inputClasses} /></FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Date of Birth"><input type="date" max={new Date().toISOString().slice(0, 10)} value={newTeacher.date_of_birth} onChange={(event) => setNewTeacher((current) => ({ ...current, date_of_birth: event.target.value }))} className={inputClasses} /></FormField>
                <FormField label="Gender"><select value={newTeacher.gender} onChange={(event) => setNewTeacher((current) => ({ ...current, gender: event.target.value }))} className={inputClasses}><option value="">Select gender</option><option value="MALE">Male</option><option value="FEMALE">Female</option><option value="OTHER">Other</option><option value="PREFER_NOT_TO_SAY">Prefer not to say</option></select></FormField>
                <FormField label="Nationality"><input value={newTeacher.nationality} onChange={(event) => setNewTeacher((current) => ({ ...current, nationality: event.target.value }))} placeholder="e.g. Indian" className={inputClasses} /></FormField>
                <FormField label="State"><input list="teacher-states" value={newTeacher.state} onChange={(event) => setNewTeacher((current) => ({ ...current, state: event.target.value }))} placeholder="e.g. Tamil Nadu" className={inputClasses} /></FormField>
                <FormField label="Mother Tongue"><input value={newTeacher.mother_tongue} onChange={(event) => setNewTeacher((current) => ({ ...current, mother_tongue: event.target.value }))} placeholder="e.g. Tamil" className={inputClasses} /></FormField>
                <FormField label="Blood Group"><select value={newTeacher.blood_group} onChange={(event) => setNewTeacher((current) => ({ ...current, blood_group: event.target.value }))} className={inputClasses}><option value="">Select blood group</option>{['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((group) => <option key={group} value={group}>{group}</option>)}</select></FormField>
              </div>
              <FormField label="Address"><textarea rows="3" value={newTeacher.address} onChange={(event) => setNewTeacher((current) => ({ ...current, address: event.target.value }))} placeholder="Residential address" className={inputClasses} /></FormField>
              <FormField label="Aadhaar ID"><input inputMode="numeric" maxLength="12" value={newTeacher.aadhaar_id} onChange={(event) => setNewTeacher((current) => ({ ...current, aadhaar_id: aadhaarDigits(event.target.value) }))} placeholder="12-digit Aadhaar number" className={inputClasses} /></FormField>
              {shouldShowStaffEmail(newTeacher.teacher_category) && <FormField label="Staff Email ID"><input required={isStaffEmailRequired(newTeacher.teacher_category)} type="email" value={newTeacher.email} onChange={(event) => setNewTeacher((current) => ({ ...current, email: event.target.value }))} placeholder="staff@school.edu" className={inputClasses} /></FormField>}
              <FormField label="Staff Contact Number"><PhoneNumberInput required value={newTeacher.phone} onChange={(phone) => setNewTeacher((current) => ({ ...current, phone }))} placeholder="98765 43210" aria-label="Staff contact number" /></FormField>
              <datalist id="teacher-states"><option value="Andhra Pradesh" /><option value="Karnataka" /><option value="Kerala" /><option value="Tamil Nadu" /><option value="Telangana" /></datalist>
              <div className="flex space-x-3 pt-4">
                <button type="button" disabled={isSubmitting} onClick={() => setIsAddModalOpen(false)} className="w-1/2 rounded-xl bg-slate-100 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60">Cancel</button>
                <button type="submit" disabled={isSubmitting} className="w-1/2 rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/30 transition-all hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-70">{isSubmitting ? 'Saving...' : 'Save Staff'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {canEditTeachers && isEditModalOpen && editTeacher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="edit-teacher-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-slate-100 bg-white p-8 shadow-2xl">
            <div className="mb-6 flex items-center justify-between">
              <div>
                <h2 id="edit-teacher-title" className="text-xl font-bold text-slate-900">Edit Staff</h2>
                <p className="mt-1 text-xs text-slate-500">Staff ID {editingTeacher?.employee_number} and joining date stay unchanged.</p>
              </div>
              <button type="button" onClick={() => setIsEditModalOpen(false)} aria-label="Close edit teacher form" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </div>

            <form onSubmit={handleUpdateTeacher} className="space-y-4">
              {editError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{editError}</div>}
              <div className="border-b border-slate-100 pb-2">
                <h3 className="text-sm font-bold text-slate-900">Staff details</h3>
                <p className="mt-1 text-xs text-slate-500">Complete or correct any available profile information.</p>
              </div>
              <FormField label="Full Name"><input required {...personNameInputProps} value={editTeacher.full_name} onChange={(event) => setEditTeacher((current) => ({ ...current, full_name: event.target.value }))} className={inputClasses} /></FormField>
              <FormField label="Staff Category (Role)">
                <select value={editTeacher.teacher_category} onChange={(event) => setEditTeacher((current) => ({ ...current, teacher_category: event.target.value }))} className={inputClasses}>
                  <option value="">Select staff category</option>
                  {teacherCategories.map((category) => <option key={category} value={category}>{displayStaffCategory(category)}</option>)}
                </select>
              </FormField>
              {!isEditingNonTeachingStaff && <FormField label="Subject Specialty"><input required list="edit-teacher-specialties" value={editTeacher.specialty} onChange={(event) => setEditTeacher((current) => ({ ...current, specialty: event.target.value }))} className={inputClasses} /><datalist id="edit-teacher-specialties">{suggestedSpecialties.map((specialty) => <option key={specialty} value={specialty} />)}</datalist></FormField>}
              <FormField label="Years of Experience"><input type="number" inputMode="decimal" min="0" max="60" step="0.5" value={editTeacher.years_of_experience} onChange={(event) => setEditTeacher((current) => ({ ...current, years_of_experience: event.target.value }))} placeholder="e.g. 5" className={inputClasses} /></FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Date of Birth"><input type="date" max={new Date().toISOString().slice(0, 10)} value={editTeacher.date_of_birth} onChange={(event) => setEditTeacher((current) => ({ ...current, date_of_birth: event.target.value }))} className={inputClasses} /></FormField>
                <FormField label="Gender"><select value={editTeacher.gender} onChange={(event) => setEditTeacher((current) => ({ ...current, gender: event.target.value }))} className={inputClasses}><option value="">Select gender</option><option value="MALE">Male</option><option value="FEMALE">Female</option><option value="OTHER">Other</option><option value="PREFER_NOT_TO_SAY">Prefer not to say</option></select></FormField>
                <FormField label="Nationality"><input value={editTeacher.nationality} onChange={(event) => setEditTeacher((current) => ({ ...current, nationality: event.target.value }))} placeholder="e.g. Indian" className={inputClasses} /></FormField>
                <FormField label="State"><input list="edit-teacher-states" value={editTeacher.state} onChange={(event) => setEditTeacher((current) => ({ ...current, state: event.target.value }))} placeholder="e.g. Tamil Nadu" className={inputClasses} /></FormField>
                <FormField label="Mother Tongue"><input value={editTeacher.mother_tongue} onChange={(event) => setEditTeacher((current) => ({ ...current, mother_tongue: event.target.value }))} placeholder="e.g. Tamil" className={inputClasses} /></FormField>
                <FormField label="Blood Group"><select value={editTeacher.blood_group} onChange={(event) => setEditTeacher((current) => ({ ...current, blood_group: event.target.value }))} className={inputClasses}><option value="">Select blood group</option>{['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((group) => <option key={group} value={group}>{group}</option>)}</select></FormField>
              </div>
              <FormField label="Address"><textarea rows="3" value={editTeacher.address} onChange={(event) => setEditTeacher((current) => ({ ...current, address: event.target.value }))} placeholder="Residential address" className={inputClasses} /></FormField>
              <FormField label="Aadhaar ID"><input inputMode="numeric" maxLength="12" value={editTeacher.aadhaar_id} onChange={(event) => setEditTeacher((current) => ({ ...current, aadhaar_id: aadhaarDigits(event.target.value) }))} placeholder="12-digit Aadhaar number" className={inputClasses} /></FormField>
              {shouldShowStaffEmail(editTeacher.teacher_category) && <FormField label="Staff Email ID"><input type="email" value={editTeacher.email} onChange={(event) => setEditTeacher((current) => ({ ...current, email: event.target.value }))} placeholder="staff@school.edu" className={inputClasses} /></FormField>}
              <FormField label="Staff Contact Number"><PhoneNumberInput value={editTeacher.phone} onChange={(phone) => setEditTeacher((current) => ({ ...current, phone }))} placeholder="98765 43210" aria-label="Staff contact number" /></FormField>
              <datalist id="edit-teacher-states"><option value="Andhra Pradesh" /><option value="Karnataka" /><option value="Kerala" /><option value="Tamil Nadu" /><option value="Telangana" /></datalist>
              <FormField label="Staff Status"><select value={editTeacher.status} onChange={(event) => setEditTeacher((current) => ({ ...current, status: event.target.value }))} className={inputClasses}>
                {['ACTIVE', 'INACTIVE', 'ON_LEAVE', 'LEFT'].map((value) => <option key={value} value={value}>{formatStatus(value)}</option>)}
              </select></FormField>
              <div className="flex space-x-3 pt-4">
                <button type="button" disabled={isUpdating} onClick={() => setIsEditModalOpen(false)} className="w-1/2 rounded-xl bg-slate-100 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60">Cancel</button>
                <button type="submit" disabled={isUpdating} className="w-1/2 rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/30 transition-all hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-70">{isUpdating ? 'Saving...' : 'Save Changes'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedTeacher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="teacher-profile-title" className="w-full max-w-md rounded-3xl border border-slate-100 bg-white p-8 shadow-2xl">
            <div className="mb-6 flex items-center justify-between">
              <div className="flex items-center space-x-3"><div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-lg font-bold text-white">{initials(selectedTeacher.name)}</div><div><h2 id="teacher-profile-title" className="text-xl font-bold text-slate-900">{selectedTeacher.name}</h2><p className="text-xs font-semibold text-emerald-600">{selectedTeacher.specialty}</p></div></div>
              <button type="button" onClick={() => setSelectedTeacher(null)} aria-label="Close teacher profile" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-4 rounded-2xl border border-slate-100 bg-slate-50 p-4 text-sm text-slate-600">
              <ProfileRow label="Staff ID" value={selectedTeacher.employee_number} />
              <ProfileRow label="Staff Category (Role)" value={displayStaffCategory(selectedTeacher.teacher_category) || 'Not assigned'} />
              <ProfileRow label="Email" value={selectedTeacher.email ?? 'No email recorded'} />
              <ProfileRow label="Phone" value={selectedTeacher.phone ?? 'No phone recorded'} />
              <ProfileRow label="Experience" value={formatExperience(selectedTeacher.years_of_experience)} />
              <ProfileRow label="Joined" value={formatDate(selectedTeacher.joining_date)} />
              <ProfileRow label="Status" value={formatStatus(selectedTeacher.status)} accent />
            </div>
            <button type="button" onClick={() => setSelectedTeacher(null)} className="mt-6 w-full rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white transition-all hover:bg-emerald-700">Close Profile</button>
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
