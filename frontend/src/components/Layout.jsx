import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, Outlet, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  UserCheck,
  CreditCard,
  BookOpen,
  Calendar,
  CheckCircle2,
  Bell,
  MessageCircle,
  FileText,
  Receipt,
  ShieldCheck,
  Search,
  LogOut,
  Menu,
  X,
  ChevronDown,
  Lock,
  Eye,
  EyeOff
} from './Icons';
import { currencyOptions, getCurrencyLabel, setCurrencyCode, useCurrency } from '../utils/currency';
import { formatDisplayName, formatPrincipalAccountName } from '../utils/displayName';
import { getPasswordStrength } from '../utils/passwordStrength';
import { canManageAccountPages, isAdministratorRole, isBackOfficeRole, isFrontOfficeRole, isManagementAccount, normalizeRole } from '../utils/roles';
import useDirectoryPermissions from '../hooks/useDirectoryPermissions';
import APIClient from '../api/client';
import PasswordStrengthMeter from './PasswordStrengthMeter';

const formatNotificationTime = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (elapsedMinutes < 1) return 'Just now';
  if (elapsedMinutes < 60) return `${elapsedMinutes} min ago`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `${elapsedHours} hr ago`;
  const elapsedDays = Math.floor(elapsedHours / 24);
  return elapsedDays < 7 ? `${elapsedDays} day${elapsedDays === 1 ? '' : 's'} ago` : date.toLocaleDateString();
};

export default function Layout() {
  const { currency, isAuto } = useCurrency();
  const role = normalizeRole(localStorage.getItem('role'));
  const isAdmin = isAdministratorRole(role);
  const isCorrespondent = role === 'super_admin';
  const isManagement = isManagementAccount(localStorage.getItem('account_role'));
  const canManageAccounts = canManageAccountPages(localStorage.getItem('account_role'));
  const canManageFees = isBackOfficeRole(role);
  const isFrontOffice = isFrontOfficeRole(role);
  const { permissions: directoryPermissions, loading: permissionsLoading } = useDirectoryPermissions(role);
  const roleName = role.split('_').filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join(' ');
  const storedAccountName = isAdmin
    ? formatPrincipalAccountName(localStorage.getItem('user_name'))
    : formatDisplayName(localStorage.getItem('user_name'));
  const accountName = isManagement ? 'Management' : storedAccountName || (isAdmin ? 'Principal' : roleName || 'School User');
  const accountEmail = localStorage.getItem('user_email') || '';
  const accountInitials = accountName.split(/\s+/).filter(Boolean).map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  const roleLabel = isManagement
    ? 'Management'
    : role === 'super_admin'
    ? 'Correspondent'
    : role === 'admin'
    ? 'Administrator'
    : roleName || 'School User';
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [passwordError, setPasswordError] = useState('');
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [activeSearchResult, setActiveSearchResult] = useState(0);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const searchContainerRef = useRef(null);
  const searchInputRef = useRef(null);
  const notificationContainerRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();

  const adminNavigation = [
    { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { name: 'Students', href: '/students', icon: Users },
    { name: 'Staff', href: '/teachers', icon: UserCheck },
    { name: 'Staff Accounts', href: '/staff-accounts', icon: UserCheck },
    { name: 'User Accounts', href: '/user-accounts', icon: Users },
    { name: 'Permissions', href: '/permissions', icon: ShieldCheck },
    { name: 'Attendance', href: '/attendance', icon: CheckCircle2 },
    { name: 'Leave Requests', href: '/leave-requests', icon: FileText },
    { name: 'Parent Concerns', href: '/parent-concerns', icon: FileText },
    { name: 'Circulars & Schedules', href: '/circulars-schedules', icon: Calendar },
    { name: 'Stationary', href: '/stationery', icon: Receipt },
    { name: 'Announcements', href: '/announcements', icon: Bell },
    { name: 'Messages', href: '/messages', icon: MessageCircle },
    { name: 'Marks', href: '/marks', icon: BookOpen },
    { name: 'Academics', href: '/academics', icon: BookOpen },
  ];
  const backOfficeNavigation = [
    { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { name: 'Fee Payment', href: '/fees', icon: CreditCard },
    { name: 'Employee Salaries', href: '/salaries', icon: UserCheck },
    { name: 'Stationary', href: '/stationery', icon: Receipt },
    { name: 'Announcements', href: '/announcements', icon: Bell },
  ];
  const frontOfficeNavigation = [
    { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { name: 'Students', href: '/students', icon: Users },
    { name: 'New Admission', href: '/new-admission', icon: Users },
    { name: 'Staff', href: '/teachers', icon: UserCheck },
    { name: 'Teacher Attendance', href: '/attendance', icon: CheckCircle2 },
    { name: 'Non Teaching Staff', href: '/non-teaching-staff', icon: FileText },
    { name: 'Parent Concerns', href: '/parent-concerns', icon: FileText },
    { name: 'Circulars & Schedules', href: '/circulars-schedules', icon: Calendar },
    { name: 'Stationary', href: '/stationery', icon: Receipt },
    { name: 'Permissions', href: '/permissions', icon: ShieldCheck },
    { name: 'Messages', href: '/messages', icon: MessageCircle },
  ];
  const parentNavigation = [
    { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { name: 'Fee Payment', href: '/fees', icon: CreditCard },
    { name: 'Announcements', href: '/announcements', icon: Bell },
    { name: 'Leave Requests', href: '/leave-requests', icon: FileText },
    { name: 'Parent Concerns', href: '/parent-concerns', icon: FileText },
    { name: 'Marks', href: '/marks', icon: BookOpen },
  ];
  const personalNavigation = [
    { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { name: 'Attendance', href: '/attendance', icon: CheckCircle2 },
    { name: 'Marks', href: '/marks', icon: BookOpen },
    { name: 'Salary Slip', href: '/salary-slip', icon: Receipt },
    { name: 'Leave Requests', href: '/leave-requests', icon: FileText },
    { name: 'Schedule', href: '/calendar', icon: Calendar },
    { name: 'Announcements', href: '/announcements', icon: Bell },
  ];
  const studentNavigation = personalNavigation.filter((item) => item.href !== '/leave-requests' && item.href !== '/salary-slip');
  const teacherNavigation = [
    ...personalNavigation.filter((item) => item.href !== '/calendar'),
    { name: 'Home Work', href: '/homework', icon: BookOpen },
    { name: 'Stationary', href: '/stationery', icon: Receipt },
  ];
  const managementOnlyPaths = ['/staff-accounts', '/user-accounts'];
  const correspondentNavigation = [
    { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { name: 'Staff Payroll Details', href: '/staff-payroll', icon: Receipt },
    { name: 'School Capacity Plan', href: '/school-capacity', icon: BookOpen },
    { name: 'School Operations Cost', href: '/school-operations-cost', icon: Receipt },
    { name: 'User Accounts', href: '/user-accounts', icon: Users },
    { name: 'Circulars & Schedules', href: '/circulars-schedules', icon: Calendar },
    { name: 'Announcements', href: '/announcements', icon: Bell },
  ];
  const adminNavigationItems = isManagement
    ? adminNavigation
    : adminNavigation.filter((item) => !managementOnlyPaths.includes(item.href));
  const navigation = isCorrespondent ? correspondentNavigation : isAdmin ? adminNavigationItems : isFrontOffice ? frontOfficeNavigation : canManageFees ? backOfficeNavigation : role === 'parent' ? parentNavigation : role === 'student' ? studentNavigation : role === 'teacher' ? teacherNavigation : personalNavigation;
  const titleRoleName = isManagement
    ? 'Management'
    : role === 'super_admin'
      ? 'Correspondent'
      : role === 'admin'
        ? 'Principal'
        : roleName || 'School User';
  const pageNameByPath = {
    '/dashboard': 'Dashboard',
    '/staff-payroll': 'Staff Payroll Details',
    '/school-capacity': 'School Capacity Plan',
    '/school-operations-cost': 'School Operations Cost',
    '/calendar': 'Schedule',
    '/circulars-schedules': 'Circulars & Schedules',
    '/stationery': 'Stationary',
    '/new-admission': 'New Admission',
    '/announcements': 'Announcements',
    '/messages': 'Messages',
    '/students': 'Students',
    '/teachers': 'Staff',
    '/staff-accounts': 'Staff Accounts',
    '/user-accounts': 'User Accounts',
    '/permissions': 'Permissions',
    '/fees': 'Fee Payment',
    '/salaries': 'Employee Salaries',
    '/salary-slip': 'Salary Slip',
    '/academics': 'Academics',
    '/attendance': 'Attendance',
    '/leave-requests': 'Leave Requests',
    '/non-teaching-staff': isFrontOffice ? 'Non Teaching Staff' : 'Request History',
    '/parent-concerns': 'Parent Concerns',
    '/marks': 'Marks',
    '/homework': 'Home Work',
  };
  const currentPageName = navigation.find((item) => item.href === location.pathname)?.name
    ?? pageNameByPath[location.pathname]
    ?? 'School Portal';

  useEffect(() => {
    document.title = `${currentPageName} | ${titleRoleName} | Education Academy`;
  }, [currentPageName, titleRoleName]);

  const handleLogout = () => {
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    localStorage.removeItem('role');
    localStorage.removeItem('account_role');
    localStorage.removeItem('user_name');
    localStorage.removeItem('user_email');
    localStorage.removeItem('post_login_path');
    navigate('/login');
  };

  const closePasswordDialog = () => {
    if (passwordSaving) return;
    setChangePasswordOpen(false);
    setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    setPasswordError('');
    setPasswordSaved(false);
    setShowNewPassword(false);
  };

  const openPasswordDialog = () => {
    setProfileMenuOpen(false);
    setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    setPasswordError('');
    setPasswordSaved(false);
    setShowNewPassword(false);
    setChangePasswordOpen(true);
  };

  const handlePasswordChange = async (event) => {
    event.preventDefault();
    setPasswordError('');
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordError('The new passwords do not match.');
      return;
    }
    if (!getPasswordStrength(passwordForm.newPassword).isStrong) {
      setPasswordError('Use at least 8 characters with at least one number and at least one special character.');
      return;
    }

    setPasswordSaving(true);
    try {
      const { data } = await APIClient.post('/auth/change-password', {
        current_password: passwordForm.currentPassword,
        new_password: passwordForm.newPassword,
      });
      localStorage.setItem('access_token', data.access_token);
      localStorage.setItem('refresh_token', data.refresh_token);
      localStorage.setItem('role', normalizeRole(data.role));
      localStorage.setItem('account_role', data.account_role || localStorage.getItem('account_role') || '');
      localStorage.setItem('user_name', formatDisplayName(data.name));
      localStorage.setItem('user_email', data.email || '');
      localStorage.setItem('must_change_password', 'false');
      setPasswordSaved(true);
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (requestError) {
      const detail = requestError.response?.data?.detail;
      setPasswordError(typeof detail === 'string' ? detail : 'Unable to change your password. Please try again.');
    } finally {
      setPasswordSaving(false);
    }
  };

  const unreadNotificationCount = notifications.filter((notification) => notification.unread).length;

  const markNotificationAsRead = (notificationId) => {
    setNotifications((currentNotifications) => currentNotifications.map((notification) => (
      notification.id === notificationId ? { ...notification, unread: false } : notification
    )));
    APIClient.post(`/notifications/${notificationId}/read`).catch(() => {});
  };

  const handleNotificationClick = (notification) => {
    markNotificationAsRead(notification.id);
    setNotificationsOpen(false);
    navigate(notification.href);
  };

  const dismissNotification = (event, notificationId) => {
    event.stopPropagation();
    setNotifications((currentNotifications) => currentNotifications.filter(
      (notification) => notification.id !== notificationId,
    ));
    APIClient.delete(`/notifications/${notificationId}`).catch(() => {});
  };

  const markAllNotificationsAsRead = () => {
    setNotifications((currentNotifications) => currentNotifications.map((notification) => ({
      ...notification,
      unread: false,
    })));
    APIClient.post('/notifications/read-all').catch(() => {});
  };

  const searchTargets = [
    {
      name: 'Students',
      description: 'Search the student directory',
      href: '/students',
      icon: Users,
      keywords: ['student', 'students', 'parent', 'enrollment', 'grade'],
    },
    {
      name: 'Staff',
      description: 'Search staff and specialties',
      href: '/teachers',
      icon: UserCheck,
      keywords: ['teacher', 'teachers', 'faculty', 'staff', 'specialty'],
    },
    {
      name: 'Staff Accounts',
      description: 'Create and deactivate staff sign-in accounts',
      href: '/staff-accounts',
      icon: UserCheck,
      keywords: ['staff', 'accounts', 'account', 'access', 'login', 'employee'],
    },
    {
      name: 'User Accounts',
      description: 'Create Correspondent, Principal, Front Office, and Back Office accounts',
      href: '/user-accounts',
      icon: Users,
      keywords: ['correspondent', 'super administrator', 'principal', 'front office', 'back office', 'user', 'accounts', 'login'],
    },
    {
      name: 'Academics',
      description: 'Manage classes, subjects, and examinations',
      href: '/academics',
      icon: BookOpen,
      keywords: ['academic', 'academics', 'class', 'classes', 'section', 'sections', 'subject', 'subjects', 'exam', 'exams', 'curriculum'],
    },
    {
      name: 'Attendance',
      description: 'Mark class attendance or review your own records',
      href: '/attendance',
      icon: CheckCircle2,
      keywords: ['attendance', 'present', 'absent', 'late', 'roll call'],
    },
    {
      name: 'Leave Requests',
      description: 'Review student requests and approve teacher leave requests',
      href: '/leave-requests',
      icon: FileText,
      keywords: ['leave', 'absence', 'time off', 'permission', 'class teacher'],
    },
    {
      name: 'Marks',
      description: 'Enter marks and review student exam results',
      href: '/marks',
      icon: BookOpen,
      keywords: ['marks', 'mark', 'results', 'exam result', 'scores', 'grades'],
    },
    {
      name: 'Circulars & Schedules',
      description: 'View or manage school circulars, schedules, and desk requests',
      href: '/circulars-schedules',
      icon: Calendar,
      keywords: ['circular', 'circulars', 'schedule', 'schedules', 'desk request', 'notice'],
    },
    {
      name: 'Stationary',
      description: 'Request, approve, and track stationery purchases',
      href: '/stationery',
      icon: Receipt,
      keywords: ['stationary', 'stationery', 'supply', 'supplies', 'purchase', 'bill'],
    },
    {
      name: 'Announcements',
      description: 'View published announcements for your role',
      href: '/announcements',
      icon: Bell,
      keywords: ['announcement', 'announcements', 'notice', 'notices', 'news'],
    },
    {
      name: 'Messages',
      description: 'Send SMS or WhatsApp updates to opted-in family contacts',
      href: '/messages',
      icon: MessageCircle,
      keywords: ['messages', 'sms', 'whatsapp', 'text', 'family', 'guardians'],
    },
  ];

  const normalizedSearchTerm = searchTerm.trim().toLowerCase();
  const availableSearchTargets = isCorrespondent ? [
    { name: 'Dashboard', description: 'Open the school overview', href: '/dashboard', icon: LayoutDashboard, keywords: ['dashboard', 'home', 'school', 'overview'] },
    { name: 'Staff Payroll Details', description: 'Edit staff costs and monthly payroll estimates', href: '/staff-payroll', icon: Receipt, keywords: ['staff', 'payroll', 'salary', 'cost', 'estimate', 'budget'] },
    { name: 'School Capacity Plan', description: 'Plan classrooms, enrollment, sections, and teaching capacity', href: '/school-capacity', icon: BookOpen, keywords: ['capacity', 'classroom', 'rooms', 'seats', 'sections', 'enrollment', 'teachers', 'school plan'] },
    { name: 'School Operations Cost', description: 'Estimate monthly running costs, break-even fees, and annual budget', href: '/school-operations-cost', icon: Receipt, keywords: ['operations', 'cost', 'budget', 'break-even', 'fee', 'payroll', 'expenses'] },
    ...searchTargets.filter((target) => ['/user-accounts', '/circulars-schedules', '/announcements'].includes(target.href)),
  ] : isAdmin ? (isManagement ? searchTargets : searchTargets.filter((target) => !managementOnlyPaths.includes(target.href))) : isFrontOffice ? [
    { name: 'New Admission', description: 'Record enquiries, print meeting handouts, and share required documents', href: '/new-admission', icon: Users, keywords: ['new admission', 'enquiry', 'enrollment', 'documents'] },
    { name: 'Students', description: 'View the student directory and add enrollments', href: '/students', icon: Users, keywords: ['student', 'students', 'enrollment', 'grade', 'admission'] },
    { name: 'Staff', description: 'View the staff directory and add staff', href: '/teachers', icon: UserCheck, keywords: ['teacher', 'teachers', 'faculty', 'staff', 'specialty'] },
    { name: 'Teacher Attendance', description: 'Mark and review daily teacher attendance', href: '/attendance', icon: CheckCircle2, keywords: ['teacher', 'attendance', 'present', 'absent', 'late', 'daily'] },
    { name: 'Circulars & Schedules', description: 'Publish circulars and schedules or process management desk requests', href: '/circulars-schedules', icon: Calendar, keywords: ['circular', 'schedule', 'desk request', 'notice'] },
    { name: 'Messages', description: 'Send SMS or WhatsApp updates to opted-in family contacts', href: '/messages', icon: MessageCircle, keywords: ['messages', 'sms', 'whatsapp', 'text', 'family', 'guardians'] },
    { name: 'Stationary', description: 'Review stationery requests, send them for approval, and record purchases', href: '/stationery', icon: Receipt, keywords: ['stationary', 'stationery', 'supplies', 'purchase', 'approval', 'bill'] },
  ] : canManageFees ? [
    { name: 'Dashboard', description: 'Open the finance workspace', href: '/dashboard', icon: LayoutDashboard, keywords: ['dashboard', 'home', 'finance'] },
    { name: 'Fee Invoices', description: 'Manage fee invoices and payment history', href: '/fees', icon: CreditCard, keywords: ['fee', 'fees', 'payment', 'payments', 'invoice', 'invoices', 'ledger'] },
    { name: 'Employee Salaries', description: 'Manage monthly salary amounts and payroll payments', href: '/salaries', icon: UserCheck, keywords: ['employee', 'employees', 'salary', 'salaries', 'payroll', 'pay'] },
    { name: 'Stationary', description: 'Approve stationery requests and confirm physical bills', href: '/stationery', icon: Receipt, keywords: ['stationary', 'stationery', 'supplies', 'approval', 'bill'] },
    { name: 'Announcements', description: 'Read announcements shared with Back Office', href: '/announcements', icon: Bell, keywords: ['announcement', 'announcements', 'notice', 'notices', 'news'] },
  ] : role === 'parent' ? [
    { name: 'Dashboard', description: 'Open your family dashboard', href: '/dashboard', icon: LayoutDashboard, keywords: ['dashboard', 'home', 'children', 'students'] },
    { name: 'Fee Payments', description: 'Review and pay linked students’ invoices', href: '/fees', icon: CreditCard, keywords: ['fee', 'fees', 'payment', 'payments', 'invoice', 'invoices'] },
    { name: 'Announcements', description: 'Read notices relevant to your family', href: '/announcements', icon: Bell, keywords: ['announcement', 'announcements', 'news', 'school'] },
    { name: 'Leave Requests', description: 'Apply for your child and review request status', href: '/leave-requests', icon: FileText, keywords: ['leave', 'absence', 'time off', 'permission'] },
    { name: 'Marks', description: 'View marks and results for linked students', href: '/marks', icon: BookOpen, keywords: ['marks', 'results', 'exam', 'scores'] },
  ] : role === 'student' ? [
    { name: 'Dashboard', description: 'Open your personal dashboard', href: '/dashboard', icon: LayoutDashboard, keywords: ['dashboard', 'home'] },
    { name: 'Attendance', description: 'View your attendance record', href: '/attendance', icon: CheckCircle2, keywords: ['attendance', 'present', 'absent', 'late', 'roll call'] },
    { name: 'Marks', description: 'View your exam results', href: '/marks', icon: BookOpen, keywords: ['marks', 'results', 'exam', 'scores'] },
    { name: 'Schedule', description: 'View your school schedule', href: '/calendar', icon: Calendar, keywords: ['schedule', 'calendar', 'timetable'] },
    { name: 'Announcements', description: 'Read school announcements', href: '/announcements', icon: Bell, keywords: ['announcement', 'announcements', 'news'] },
  ] : role === 'teacher' ? [
    { name: 'Dashboard', description: 'Open your personal dashboard', href: '/dashboard', icon: LayoutDashboard, keywords: ['dashboard', 'home'] },
    { name: 'Attendance', description: 'Mark or view attendance', href: '/attendance', icon: CheckCircle2, keywords: ['attendance', 'present', 'absent', 'late', 'roll call'] },
    { name: 'Marks', description: 'Enter marks or view exam results', href: '/marks', icon: BookOpen, keywords: ['marks', 'results', 'exam', 'scores'] },
    { name: 'Home Work', description: 'Assign homework to your grades and sections', href: '/homework', icon: BookOpen, keywords: ['homework', 'home work', 'assignment', 'assignments'] },
    { name: 'Salary Slip', description: 'View your monthly salary slip after it is released', href: '/salary-slip', icon: Receipt, keywords: ['salary', 'payslip', 'payroll', 'payment', 'earnings'] },
    { name: 'Leave Requests', description: 'Apply for leave or review class and teacher requests', href: '/leave-requests', icon: FileText, keywords: ['leave', 'absence', 'time off', 'permission', 'admin approval'] },
    { name: 'Announcements', description: 'Read school announcements', href: '/announcements', icon: Bell, keywords: ['announcement', 'announcements', 'news'] },
    { name: 'Stationary', description: 'Request stationery and track approval', href: '/stationery', icon: Receipt, keywords: ['stationary', 'stationery', 'supplies', 'request'] },
  ] : [
    { name: 'Dashboard', description: 'Open your personal dashboard', href: '/dashboard', icon: LayoutDashboard, keywords: ['dashboard', 'home'] },
    { name: 'Attendance', description: 'Mark or view attendance', href: '/attendance', icon: CheckCircle2, keywords: ['attendance', 'present', 'absent', 'late', 'roll call'] },
    { name: 'Marks', description: 'Enter marks or view exam results', href: '/marks', icon: BookOpen, keywords: ['marks', 'results', 'exam', 'scores'] },
    { name: 'Salary Slip', description: 'View your monthly salary slip after it is released', href: '/salary-slip', icon: Receipt, keywords: ['salary', 'payslip', 'payroll', 'payment', 'earnings'] },
    { name: 'Leave Requests', description: 'Apply for leave or review class and teacher requests', href: '/leave-requests', icon: FileText, keywords: ['leave', 'absence', 'time off', 'permission', 'admin approval'] },
    { name: 'Schedule', description: 'View the school schedule', href: '/calendar', icon: Calendar, keywords: ['schedule', 'calendar', 'timetable'] },
    { name: 'Announcements', description: 'Read school announcements', href: '/announcements', icon: Bell, keywords: ['announcement', 'announcements', 'news'] },
  ];
  const searchResults = [...availableSearchTargets].sort((first, second) => {
    const firstMatches = first.keywords.some((keyword) => keyword.includes(normalizedSearchTerm));
    const secondMatches = second.keywords.some((keyword) => keyword.includes(normalizedSearchTerm));
    return Number(secondMatches) - Number(firstMatches);
  });

  const clearSearch = () => {
    setSearchTerm('');
    setActiveSearchResult(0);
    setIsSearchOpen(false);
    searchInputRef.current?.focus();
  };

  const openSearchResult = (result) => {
    const query = searchTerm.trim();
    if (!query) return;

    navigate(`${result.href}?search=${encodeURIComponent(query)}`);
    setSearchTerm('');
    setActiveSearchResult(0);
    setIsSearchOpen(false);
  };

  const handleSearchKeyDown = (event) => {
    if (!normalizedSearchTerm) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveSearchResult((current) => Math.min(current + 1, searchResults.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveSearchResult((current) => Math.max(current - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      openSearchResult(searchResults[activeSearchResult]);
    } else if (event.key === 'Escape') {
      setIsSearchOpen(false);
      searchInputRef.current?.blur();
    }
  };

  useEffect(() => {
    const closePopoversOnOutsideClick = (event) => {
      if (!searchContainerRef.current?.contains(event.target)) {
        setIsSearchOpen(false);
      }
      if (!notificationContainerRef.current?.contains(event.target)) {
        setNotificationsOpen(false);
      }
    };

    const focusSearchWithShortcut = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
      } else if (event.key === 'Escape') {
        setIsSearchOpen(false);
        setNotificationsOpen(false);
      }
    };

    document.addEventListener('mousedown', closePopoversOnOutsideClick);
    document.addEventListener('keydown', focusSearchWithShortcut);

    return () => {
      document.removeEventListener('mousedown', closePopoversOnOutsideClick);
      document.removeEventListener('keydown', focusSearchWithShortcut);
    };
  }, []);

  useEffect(() => {
    if (!localStorage.getItem('access_token')) return undefined;
    let active = true;
    const loadNotifications = async () => {
      try {
        const { data } = await APIClient.get('/notifications');
        if (!active) return;
        setNotifications((Array.isArray(data) ? data : []).map((notification) => ({
          ...notification,
          time: formatNotificationTime(notification.created_at),
          unread: !notification.is_read,
          color: notification.notification_type === 'MARKS_ENTRY_OVERDUE' ? 'bg-amber-500' : 'bg-indigo-500',
        })));
      } catch {
        // Keep the current notification list if the network is temporarily unavailable.
      }
    };
    loadNotifications();
    const refreshInterval = window.setInterval(loadNotifications, 5 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(refreshInterval);
    };
  }, []);

  if (!localStorage.getItem('access_token')) return <Navigate to="/login" replace />;
  if (localStorage.getItem('must_change_password') === 'true') {
    return <Navigate to="/change-password" replace />;
  }
  if (isCorrespondent && !['/dashboard', '/staff-payroll', '/school-capacity', '/school-operations-cost', '/user-accounts', '/circulars-schedules', '/announcements'].includes(location.pathname)) {
    return <Navigate to="/dashboard" replace />;
  }
  if (['/staff-payroll', '/school-capacity', '/school-operations-cost'].includes(location.pathname) && !isCorrespondent) {
    return <Navigate to="/dashboard" replace />;
  }
  if (isFrontOffice && !['/dashboard', '/students', '/new-admission', '/teachers', '/attendance', '/permissions', '/non-teaching-staff', '/parent-concerns', '/circulars-schedules', '/stationery', '/messages'].includes(location.pathname)) {
    return <Navigate to="/dashboard" replace />;
  }
  if (location.pathname === '/new-admission' && !isFrontOffice) {
    return <Navigate to="/dashboard" replace />;
  }
  if (location.pathname === '/calendar' && (isAdmin || role === 'parent' || role === 'teacher')) {
    return <Navigate to="/dashboard" replace />;
  }
  if (location.pathname === '/non-teaching-staff' && !isFrontOffice && !canManageFees) {
    return <Navigate to="/dashboard" replace />;
  }
  if (location.pathname === '/parent-concerns' && !isFrontOffice && !isAdmin && role !== 'parent') {
    return <Navigate to="/dashboard" replace />;
  }
  if (location.pathname === '/circulars-schedules' && !isFrontOffice && !isAdmin && !isCorrespondent) {
    return <Navigate to="/dashboard" replace />;
  }
  if (location.pathname === '/permissions' && !isFrontOffice && !isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }
  if (location.pathname === '/staff-accounts' && !isManagement) {
    return <Navigate to="/dashboard" replace />;
  }
  if (location.pathname === '/user-accounts' && !canManageAccounts) {
    return <Navigate to="/dashboard" replace />;
  }
  if (isFrontOffice && permissionsLoading && ['/students', '/teachers'].includes(location.pathname)) {
    return <div className="flex min-h-64 items-center justify-center text-sm text-slate-500">Checking directory permissions…</div>;
  }
  if (location.pathname === '/students' && !directoryPermissions.students.view) {
    return <Navigate to="/dashboard" replace />;
  }
  if (location.pathname === '/teachers' && !directoryPermissions.teachers.view) {
    return <Navigate to="/dashboard" replace />;
  }
  if (!isAdmin && location.pathname === '/academics') {
    return <Navigate to="/dashboard" replace />;
  }
  if (location.pathname === '/marks' && !isAdmin && !['teacher', 'student', 'parent'].includes(role)) {
    return <Navigate to="/dashboard" replace />;
  }
  if (location.pathname === '/fees' && !canManageFees && role !== 'parent') {
    return <Navigate to="/dashboard" replace />;
  }
  if (location.pathname === '/salaries' && !canManageFees) {
    return <Navigate to="/dashboard" replace />;
  }
  if (role === 'parent' && location.pathname === '/attendance') {
    return <Navigate to="/dashboard" replace />;
  }
  if (role === 'student' && location.pathname === '/leave-requests') {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="app-surface min-h-screen flex">
      {/* Sidebar for Desktop */}
      <aside className={`sidebar-surface fixed inset-y-0 left-0 z-50 w-[min(16rem,calc(100vw-1rem))] text-white transform transition-transform duration-300 ease-in-out md:w-64 md:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'} flex flex-col`}>
        <div className="sidebar-brand-surface h-16 flex items-center justify-between px-6 border-b border-indigo-200/15">
          <div className="flex items-center space-x-3">
            <img
              src="/school-crest-logo.png"
              alt="Ranji School Info seal"
              className="h-10 w-10 shrink-0 object-contain drop-shadow-lg"
            />
            <div>
              <span className="font-bold text-lg tracking-tight">Education</span>
              <span className="block text-xs text-indigo-400 font-medium">School Management</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
            className="md:hidden rounded-lg p-2 text-slate-200 transition-colors hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-white/60"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <nav className="flex-1 px-4 py-6 space-y-1.5 overflow-y-auto">
          <div className="px-3 mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Main Menu
          </div>
          {navigation.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.href;
            return (
              <Link
                key={item.name}
                to={item.href}
                onClick={() => setSidebarOpen(false)}
                className={`w-full flex items-center space-x-3 px-3 py-3 rounded-xl font-medium text-sm transition-all duration-200 ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className={`w-5 h-5 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                <span>{item.name}</span>
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-footer-surface p-4 border-t border-indigo-200/15">
          <div className="sidebar-user-surface flex items-center space-x-3 px-3 py-2 rounded-xl mb-3">
            <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-indigo-500 to-purple-500 flex items-center justify-center font-bold text-sm">
              {accountInitials}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-white truncate">{accountName}</p>
              <p className="text-xs text-indigo-400 truncate">{accountEmail}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center space-x-2 px-3 py-2 rounded-xl text-sm font-medium text-rose-400 hover:bg-rose-500/10 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col md:pl-64">
        {/* Top Navigation Bar */}
        <header className="app-topbar h-16 min-w-0 border-b border-indigo-100/80 sticky top-0 z-40 flex items-center justify-between px-4 shadow-xs sm:px-6">
          <div className="flex items-center space-x-4">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="md:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors"
            >
              {sidebarOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>

            <div ref={searchContainerRef} className="hidden sm:block relative">
              <div className="flex items-center bg-slate-100 rounded-xl px-3 py-2 w-72 border border-slate-200 focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20 transition-all">
                <Search className="w-4 h-4 text-slate-400 mr-2 shrink-0" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchTerm}
                  onChange={(event) => {
                    setSearchTerm(event.target.value);
                    setActiveSearchResult(0);
                    setIsSearchOpen(true);
                  }}
                  onFocus={() => searchTerm.trim() && setIsSearchOpen(true)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={isCorrespondent ? 'Search role accounts...' : canManageFees ? 'Search fee invoices and payments...' : isAdmin || isFrontOffice ? 'Search students, staff...' : 'Search school records...'}
                  aria-label="Global search"
                  aria-controls="global-search-results"
                  aria-expanded={isSearchOpen && Boolean(normalizedSearchTerm)}
                  aria-activedescendant={normalizedSearchTerm ? `global-search-result-${activeSearchResult}` : undefined}
                  className="bg-transparent border-none outline-none text-sm w-full text-slate-700 placeholder-slate-400"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={clearSearch}
                    aria-label="Clear search"
                    className="ml-1 rounded-md p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {isSearchOpen && normalizedSearchTerm && (
                <div
                  id="global-search-results"
                  role="listbox"
                  aria-label="Search destinations"
                  className="absolute left-0 top-full z-50 mt-2 w-96 overflow-hidden rounded-2xl border border-slate-200 bg-white py-2 shadow-xl shadow-slate-900/10"
                >
                  <p className="px-4 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Search for &ldquo;{searchTerm.trim()}&rdquo; in
                  </p>
                  {searchResults.map((result, index) => {
                    const Icon = result.icon;
                    const isActive = index === activeSearchResult;
                    return (
                      <button
                        key={result.href}
                        id={`global-search-result-${index}`}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        onMouseEnter={() => setActiveSearchResult(index)}
                        onClick={() => openSearchResult(result)}
                        className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${
                          isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                          isActive ? 'bg-indigo-100 text-indigo-600' : 'bg-slate-100 text-slate-500'
                        }`}>
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold">{result.name}</span>
                          <span className="block text-xs text-slate-500">{result.description}</span>
                        </span>
                        <span className="text-xs font-medium text-slate-400">Enter</span>
                      </button>
                    );
                  })}
                  <p className="border-t border-slate-100 px-4 pt-2 text-[11px] text-slate-400">
                    Use the arrow keys to choose a section, then press Enter.
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center space-x-4">
            <div ref={notificationContainerRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotificationsOpen((isOpen) => !isOpen);
                  setProfileMenuOpen(false);
                  setIsSearchOpen(false);
                }}
                aria-label={`Notifications${unreadNotificationCount ? `, ${unreadNotificationCount} unread` : ''}`}
                aria-controls="notification-center"
                aria-expanded={notificationsOpen}
                className="relative rounded-xl p-2 text-slate-600 transition-colors hover:bg-slate-100"
              >
                <Bell className="w-5 h-5" />
                {unreadNotificationCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex min-w-4 h-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white ring-2 ring-white">
                    {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <div
                  id="notification-center"
                  className="absolute right-0 top-full z-50 mt-2 w-[calc(100vw-3rem)] max-w-96 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">Notifications</h2>
                      <p className="text-xs text-slate-500">
                        {unreadNotificationCount > 0 ? `${unreadNotificationCount} unread` : 'You’re all caught up'}
                      </p>
                    </div>
                    {unreadNotificationCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllNotificationsAsRead}
                        className="text-xs font-semibold text-indigo-600 transition-colors hover:text-indigo-700"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  <div className="max-h-96 overflow-y-auto py-1">
                    {notifications.length > 0 ? notifications.map((notification) => (
                      <div
                        key={notification.id}
                        className={`group flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 ${
                          notification.unread ? 'bg-indigo-50/40' : 'bg-white'
                        }`}
                      >
                        <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${notification.color}`} />
                        <button
                          type="button"
                          onClick={() => handleNotificationClick(notification)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <span className="flex items-start justify-between gap-3">
                            <span className="text-sm font-semibold text-slate-800">{notification.title}</span>
                            <span className="shrink-0 text-[11px] text-slate-400">{notification.time}</span>
                          </span>
                          <span className="mt-0.5 block pr-3 text-xs leading-relaxed text-slate-500">{notification.message}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(event) => dismissNotification(event, notification.id)}
                          aria-label={`Dismiss ${notification.title}`}
                          className="mt-0.5 rounded-md p-1 text-slate-300 opacity-0 transition-all hover:bg-slate-200 hover:text-slate-600 group-hover:opacity-100 focus:opacity-100"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )) : (
                      <div className="px-4 py-12 text-center">
                        <Bell className="mx-auto h-8 w-8 text-slate-300" />
                        <p className="mt-2 text-sm font-medium text-slate-500">No notifications</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="h-6 w-px bg-slate-200"></div>

            <div className="relative">
              <button
                onClick={() => setProfileMenuOpen(!profileMenuOpen)}
                className="flex items-center space-x-3 p-1.5 rounded-xl hover:bg-slate-100 transition-colors"
              >
                <div className="w-9 h-9 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-sm shadow-sm">
                  {accountInitials}
                </div>
                <div className="hidden lg:block text-left">
                  <span className="block text-sm font-semibold text-slate-800">{accountName}</span>
                  <span className="block text-xs text-slate-500">{roleLabel}</span>
                </div>
                <ChevronDown className="w-4 h-4 text-slate-400" />
              </button>

              {profileMenuOpen && (
                <div className="profile-menu-surface absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl shadow-xl shadow-indigo-900/10 border border-indigo-100 py-2 z-50">
                  <div className="px-4 py-2 border-b border-slate-100">
                    <p className="text-xs text-slate-500">Signed in as</p>
                    <p className="text-sm font-semibold text-slate-800 truncate">{accountEmail}</p>
                  </div>
                  <div className="border-b border-slate-100 px-4 py-3">
                    <label htmlFor="display-currency" className="mb-1.5 block text-xs font-semibold text-slate-600">Display currency</label>
                    <select
                      id="display-currency"
                      value={isAuto ? 'AUTO' : currency}
                      onChange={(event) => setCurrencyCode(event.target.value)}
                      className="w-full rounded-lg border border-indigo-100 bg-indigo-50/75 px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                    >
                      <option value="AUTO">Auto-detect ({currency})</option>
                      {currencyOptions.map((code) => <option key={code} value={code}>{getCurrencyLabel(code)}</option>)}
                    </select>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">Detected from your time zone and browser region. Changing this affects the display symbol only, not stored amounts.</p>
                  </div>
                  <button
                    onClick={() => { setProfileMenuOpen(false); navigate('/dashboard'); }}
                    className="w-full text-left px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    Dashboard Profile
                  </button>
                  <button
                    onClick={openPasswordDialog}
                    className="w-full text-left px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    Change Password
                  </button>
                  {canManageFees && <button
                    onClick={() => { setProfileMenuOpen(false); navigate('/fees'); }}
                    className="w-full text-left px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    Billing & Fees
                  </button>}
                  <div className="h-px bg-slate-100 my-1"></div>
                  <button
                    onClick={handleLogout}
                    className="w-full text-left px-4 py-2 text-sm text-rose-600 hover:bg-rose-50 transition-colors"
                  >
                    Logout
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="min-w-0 flex-1 overflow-y-auto bg-transparent p-4 sm:p-6 md:p-8">
          <Outlet />
        </main>
      </div>
      {changePasswordOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto p-4"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) closePasswordDialog(); }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="change-password-title"
            className="auth-card my-auto w-full max-w-lg rounded-2xl border border-indigo-100 p-6 shadow-2xl shadow-indigo-950/20 sm:p-8"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600">
                  <Lock className="h-5 w-5" />
                </div>
                <h2 id="change-password-title" className="text-xl font-bold text-slate-900">Change Password</h2>
                <p className="mt-1 text-sm text-slate-500">Enter your current password and choose a new one.</p>
              </div>
              <button
                type="button"
                onClick={closePasswordDialog}
                aria-label="Close change password dialog"
                className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {passwordSaved ? (
              <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                <p className="font-semibold">Password changed successfully.</p>
                <p className="mt-1">Your new password will be used the next time you sign in.</p>
                <button type="button" onClick={closePasswordDialog} className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white transition hover:bg-indigo-700">Done</button>
              </div>
            ) : (
              <form onSubmit={handlePasswordChange} className="space-y-4">
                {passwordError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{passwordError}</div>}
                <label className="block text-sm font-medium text-slate-700">
                  Current password
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={passwordForm.currentPassword}
                    onChange={(event) => setPasswordForm((form) => ({ ...form, currentPassword: event.target.value }))}
                    required
                    maxLength={128}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10"
                  />
                </label>
                <div className="block text-sm font-medium text-slate-700">
                  <label htmlFor="profile-new-password">New password</label>
                  <span className="relative mt-1.5 block">
                    <input
                      id="profile-new-password"
                      type={showNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={passwordForm.newPassword}
                      onChange={(event) => setPasswordForm((form) => ({ ...form, newPassword: event.target.value }))}
                      required
                      minLength={8}
                      maxLength={128}
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 pr-12 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((visible) => !visible)}
                      aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                      aria-pressed={showNewPassword}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 transition hover:text-indigo-600 focus:outline-none focus:text-indigo-600"
                    >
                      {showNewPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                    </button>
                  </span>
                  <PasswordStrengthMeter password={passwordForm.newPassword} />
                </div>
                <label className="block text-sm font-medium text-slate-700">
                  Confirm new password
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={passwordForm.confirmPassword}
                    onChange={(event) => setPasswordForm((form) => ({ ...form, confirmPassword: event.target.value }))}
                    required
                    minLength={8}
                    maxLength={128}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10"
                  />
                </label>
                <div className="flex justify-end gap-3 pt-2">
                  <button type="button" onClick={closePasswordDialog} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">Cancel</button>
                  <button type="submit" disabled={passwordSaving} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-70">
                    {passwordSaving ? 'Saving…' : 'Update password'}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
