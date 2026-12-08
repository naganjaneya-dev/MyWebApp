import { useEffect, useMemo, useState } from 'react';
import APIClient from '../api/client';
import { Calendar as CalendarIcon, Clock, Users, BookOpen, CreditCard, FileText, MapPin } from '../components/Icons';
import CircularsMonthCalendar from '../components/CircularsMonthCalendar';
import { normalizeRole } from '../utils/roles';

const monthNames = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const calendarEvents = [
  { id: 1, date: '2026-11-06', title: 'Parent-teacher conferences', time: '09:00 AM', type: 'meeting' },
  { id: 2, date: '2026-11-12', title: 'Mid-term examinations begin', time: '08:30 AM', type: 'academics' },
  { id: 3, date: '2026-11-15', title: 'Science fair registration closes', time: '05:00 PM', type: 'event' },
  { id: 4, date: '2026-11-18', title: 'Grade 10 parent meeting', time: '03:30 PM', type: 'meeting' },
  { id: 5, date: '2026-11-20', title: 'Tuition fee payment deadline', time: '11:59 PM', type: 'fees' },
  { id: 6, date: '2026-11-25', title: 'Faculty development workshop', time: '10:00 AM', type: 'academics' },
  { id: 7, date: '2026-12-05', title: 'Annual cultural festival', time: '04:00 PM', type: 'event' },
];

const eventStyles = {
  academics: {
    label: 'Academics',
    dot: 'bg-indigo-500',
    badge: 'bg-indigo-50 text-indigo-700',
    icon: BookOpen,
  },
  meeting: {
    label: 'Meeting',
    dot: 'bg-violet-500',
    badge: 'bg-violet-50 text-violet-700',
    icon: Users,
  },
  event: {
    label: 'Event',
    dot: 'bg-emerald-500',
    badge: 'bg-emerald-50 text-emerald-700',
    icon: CalendarIcon,
  },
  fees: {
    label: 'Fees',
    dot: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-700',
    icon: CreditCard,
  },
  circular: {
    label: 'Circular',
    dot: 'bg-indigo-500',
    badge: 'bg-indigo-50 text-indigo-700',
    icon: FileText,
  },
  schedule: {
    label: 'Schedule',
    dot: 'bg-violet-500',
    badge: 'bg-violet-50 text-violet-700',
    icon: CalendarIcon,
  },
};

function getDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dateFromKey(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function formatLongDate(dateKey) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(dateFromKey(dateKey));
}

const weekdayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const formatTime = (value) => String(value ?? '').slice(0, 5) || 'Time not set';
const currentWeekdayValue = () => String(((new Date().getDay() + 6) % 7) + 1);

export default function Calendar() {
  const role = normalizeRole(localStorage.getItem('role'));
  return role === 'parent' ? <ParentSchedule /> : <AcademicCalendar showCirculars={role === 'teacher'} />;
}

function ParentSchedule() {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedWeekday, setSelectedWeekday] = useState(currentWeekdayValue);

  useEffect(() => {
    let active = true;
    APIClient.get('/dashboard/me')
      .then(({ data }) => {
        if (active) setDashboard(data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.detail || 'Student schedules could not be loaded. Please try again.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const children = dashboard?.children ?? [];
  const displayedChildren = useMemo(() => children.map((child) => ({
    ...child,
    displayedSchedule: (child.schedule ?? []).filter((lesson) => (
      !selectedWeekday || String(lesson.day_of_week) === selectedWeekday
    )),
  })), [children, selectedWeekday]);

  return (
    <div className="space-y-7">
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><CalendarIcon className="h-6 w-6" /></div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Student Schedules</h1>
            <p className="mt-1 text-sm text-slate-500">Circulars and schedules by date, plus weekly class timetables for linked students.</p>
          </div>
          </div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
            <span className="mb-2 block">Weekday</span>
            <select value={selectedWeekday} onChange={(event) => setSelectedWeekday(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold normal-case tracking-normal text-slate-800 outline-none transition focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10 sm:w-52">
              <option value="">All weekdays</option>
              {weekdayNames.map((day, index) => <option key={day} value={String(index + 1)}>{day}</option>)}
            </select>
          </label>
        </div>
      </section>

      {error && <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">{error}</div>}
      <CircularsMonthCalendar
        title="Circulars & Schedules"
        description="Select a day to view circulars and schedules published for parents."
      />
      {!error && dashboard && !dashboard.profile_linked && (
        <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
          {dashboard.message} Schedules are shown only for linked students.
        </div>
      )}

      {loading && !children.length ? (
        <div className="grid gap-5 lg:grid-cols-2">{[0, 1].map((item) => <div key={item} className="h-64 animate-pulse rounded-3xl border border-slate-200 bg-white" />)}</div>
      ) : !error && children.length ? (
        <section className="grid gap-5 lg:grid-cols-2">
          {displayedChildren.map((child) => (
            <article key={child.id} className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{child.name}</h2>
                  <p className="mt-1 text-sm text-slate-500">{child.grade || 'Class not assigned'} · {child.admission_number}</p>
                </div>
                <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">{child.displayedSchedule.length} lesson{child.displayedSchedule.length === 1 ? '' : 's'}</span>
              </div>
              {child.displayedSchedule.length ? (
                <div className="mt-2 divide-y divide-slate-100">
                  {child.displayedSchedule.map((lesson, index) => (
                    <div key={`${lesson.day_of_week}-${lesson.start_time}-${lesson.subject_name}-${index}`} className="flex items-start gap-3 py-4">
                      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><Clock className="h-4 w-4" /></div>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-slate-800">{lesson.subject_name || 'Class'}</p>
                        <p className="mt-1 text-xs text-slate-500">{weekdayNames[Number(lesson.day_of_week) - 1] || 'Day not set'} · {formatTime(lesson.start_time)}–{formatTime(lesson.end_time)}</p>
                        <p className="mt-1 text-xs text-slate-500">{lesson.teacher_name || 'Teacher not assigned'}{lesson.room_number ? ` · Room ${lesson.room_number}` : ''}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center">
                  <CalendarIcon className="mx-auto h-8 w-8 text-slate-300" />
                  <p className="mt-2 text-sm font-medium text-slate-600">No timetable published</p>
                  <p className="mt-1 text-xs text-slate-500">The school has not added schedule entries for this student’s current class yet.</p>
                </div>
              )}
            </article>
          ))}
        </section>
      ) : !error && !loading ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <Users className="mx-auto h-9 w-9 text-slate-300" />
          <h2 className="mt-3 text-lg font-bold text-slate-800">No linked students</h2>
          <p className="mt-1 text-sm text-slate-500">Ask the school to link your parent account to your child’s student profile.</p>
        </div>
      ) : null}
    </div>
  );
}

function AcademicCalendar({ showCirculars = false }) {
  const today = new Date();
  const todayKey = getDateKey(today);
  const [circularItems, setCircularItems] = useState([]);
  const [circularError, setCircularError] = useState('');

  useEffect(() => {
    if (!showCirculars) return undefined;
    let active = true;
    APIClient.get('/circulars-schedules')
      .then(({ data }) => {
        if (active) setCircularItems((data.items ?? []).filter((item) => item.status === 'PUBLISHED'));
      })
      .catch((requestError) => {
        if (!active) return;
        const detail = requestError.response?.data?.detail;
        setCircularError(typeof detail === 'string' ? detail : 'Published circulars and schedules could not be loaded.');
      });
    return () => { active = false; };
  }, [showCirculars]);

  const displayedEvents = useMemo(() => [
    ...calendarEvents,
    ...circularItems.map((item) => {
      const fallbackDate = item.published_at || item.created_at || '';
      const eventDate = item.event_date || fallbackDate.slice(0, 10);
      const time = item.event_time ? formatTime(item.event_time) : 'All day';
      return {
        id: `circular-${item.id}`,
        date: eventDate,
        title: item.title,
        time,
        type: item.entry_type === 'SCHEDULE' ? 'schedule' : 'circular',
        content: item.content,
        location: item.location,
        audience: item.audience,
      };
    }).filter((event) => event.date),
  ], [circularItems]);
  const [visibleMonth, setVisibleMonth] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1),
  );
  const [selectedDateKey, setSelectedDateKey] = useState(todayKey);

  const eventsByDate = useMemo(
    () => displayedEvents.reduce((events, event) => {
      events[event.date] = [...(events[event.date] ?? []), event];
      return events;
    }, {}),
    [displayedEvents],
  );

  const calendarDays = useMemo(() => {
    const year = visibleMonth.getFullYear();
    const month = visibleMonth.getMonth();
    const firstDayOffset = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalDays = Math.ceil((firstDayOffset + daysInMonth) / 7) * 7;

    return Array.from({ length: totalDays }, (_, index) => {
      const date = new Date(year, month, index - firstDayOffset + 1);
      return {
        date,
        key: getDateKey(date),
        inCurrentMonth: date.getMonth() === month,
      };
    });
  }, [visibleMonth]);

  const selectedEvents = eventsByDate[selectedDateKey] ?? [];
  const upcomingEvents = displayedEvents
    .filter((event) => event.date >= todayKey)
    .slice(0, 4);

  const changeMonth = (offset) => {
    setVisibleMonth((current) => new Date(current.getFullYear(), current.getMonth() + offset, 1));
  };

  const showToday = () => {
    setVisibleMonth(new Date(today.getFullYear(), today.getMonth(), 1));
    setSelectedDateKey(todayKey);
  };

  const selectDate = (day) => {
    setSelectedDateKey(day.key);
    if (!day.inCurrentMonth) {
      setVisibleMonth(new Date(day.date.getFullYear(), day.date.getMonth(), 1));
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <CalendarIcon className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Academic Calendar</h1>
            <p className="text-sm text-slate-500">Keep track of school events, circulars, schedules, meetings, and examinations.</p>
          </div>
        </div>
        <button
          type="button"
          onClick={showToday}
          className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition-colors hover:bg-indigo-700"
        >
          Today
        </button>
      </div>

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6">
          <div className="mb-6 flex items-center justify-between gap-3">
            <h2 className="text-xl font-bold text-slate-900">
              {monthNames[visibleMonth.getMonth()]} {visibleMonth.getFullYear()}
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => changeMonth(-1)}
                aria-label="Previous month"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-lg font-semibold text-slate-600 transition-colors hover:bg-slate-50"
              >
                ‹
              </button>
              <button
                type="button"
                onClick={() => changeMonth(1)}
                aria-label="Next month"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-lg font-semibold text-slate-600 transition-colors hover:bg-slate-50"
              >
                ›
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 border-l border-t border-slate-100">
            {weekDays.map((day) => (
              <div key={day} className="border-b border-r border-slate-100 bg-slate-50 px-2 py-3 text-center text-xs font-semibold uppercase tracking-wide text-slate-400">
                {day}
              </div>
            ))}
            {calendarDays.map((day) => {
              const dayEvents = eventsByDate[day.key] ?? [];
              const isToday = day.key === todayKey;
              const isSelected = day.key === selectedDateKey;

              return (
                <button
                  key={day.key}
                  type="button"
                  onClick={() => selectDate(day)}
                  aria-label={`${formatLongDate(day.key)}${dayEvents.length ? `, ${dayEvents.length} event${dayEvents.length === 1 ? '' : 's'}` : ''}`}
                  aria-pressed={isSelected}
                  className={`min-h-24 border-b border-r border-slate-100 p-2 text-left transition-colors sm:min-h-28 ${
                    day.inCurrentMonth ? 'bg-white hover:bg-slate-50' : 'bg-slate-50/70 text-slate-400'
                  } ${isSelected ? 'ring-2 ring-inset ring-indigo-500 bg-indigo-50/40' : ''}`}
                >
                  <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${
                    isToday ? 'bg-indigo-600 text-white' : day.inCurrentMonth ? 'text-slate-700' : 'text-slate-400'
                  }`}>
                    {day.date.getDate()}
                  </span>
                  <div className="mt-1.5 space-y-1 overflow-hidden">
                    {dayEvents.slice(0, 2).map((event) => (
                      <span key={event.id} className="flex items-center gap-1 truncate text-[10px] font-medium text-slate-600">
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${eventStyles[event.type].dot}`} />
                        <span className="truncate">{event.title}</span>
                      </span>
                    ))}
                    {dayEvents.length > 2 && (
                      <span className="block text-[10px] font-semibold text-indigo-600">+{dayEvents.length - 2} more</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <aside className="space-y-6">
          <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Selected date</p>
            <h2 className="mt-1 text-lg font-bold text-slate-900">{formatLongDate(selectedDateKey)}</h2>
            <div className="mt-5 space-y-3">
              {selectedEvents.length > 0 ? selectedEvents.map((event) => {
                const style = eventStyles[event.type];
                const Icon = style.icon;
                return (
                  <div key={event.id} className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-bold uppercase tracking-wider ${style.badge}`}>
                        <Icon className="h-3 w-3" />
                        {style.label}
                      </span>
                      <span className="flex items-center gap-1 text-xs text-slate-400">
                        <Clock className="h-3 w-3" />
                        {event.time}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-slate-800">{event.title}</p>
                    {event.audience && <p className="mt-1 text-[11px] font-medium text-indigo-600">{{ ALL: 'All', PARENTS: 'Parents', TEACHERS: 'Teachers', BOTH: 'Parents & teachers', PRINCIPAL: 'Principal', BACK_OFFICE: 'Back Office', CORRESPONDENT: 'Correspondent' }[event.audience] ?? event.audience}</p>}
                    {event.content && <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-600">{event.content}</p>}
                    {event.location && <p className="mt-2 flex items-center gap-1 text-xs text-slate-500"><MapPin className="h-3 w-3" />{event.location}</p>}
                  </div>
                );
              }) : (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center">
                  <CalendarIcon className="mx-auto h-7 w-7 text-slate-300" />
                  <p className="mt-2 text-sm font-medium text-slate-500">No events scheduled</p>
                </div>
              )}
            </div>
          </section>

          <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-lg font-bold text-slate-900">Upcoming events</h2>
            <div className="mt-4 space-y-4">
              {upcomingEvents.map((event) => {
                const style = eventStyles[event.type];
                return (
                  <button
                    key={event.id}
                    type="button"
                    onClick={() => {
                      setSelectedDateKey(event.date);
                      const eventDate = dateFromKey(event.date);
                      setVisibleMonth(new Date(eventDate.getFullYear(), eventDate.getMonth(), 1));
                    }}
                    className="flex w-full items-start gap-3 text-left"
                  >
                    <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${style.dot}`} />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-slate-800">{event.title}</span>
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(dateFromKey(event.date))} · {event.time}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </aside>
      </div>
      {circularError && <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">{circularError}</div>}
    </div>
  );
}
