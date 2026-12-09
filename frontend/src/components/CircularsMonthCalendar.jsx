import { useEffect, useMemo, useState } from 'react';
import APIClient from '../api/client';
import { Calendar, Clock, FileText, MapPin, Users, X } from './Icons';

const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function calendarDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function circularDateKey(item) {
  return item.event_date || item.published_at?.slice(0, 10) || item.created_at?.slice(0, 10) || '';
}

export function formatCalendarDate(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(year, month - 1, day));
}

function formatTime(value) {
  if (!value) return '';
  const [hours, minutes] = value.split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return value;
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
}

function formatShortDate(dateKey) {
  if (!dateKey) return '';
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(year, month - 1, day));
}

function itemStatusStyle(status) {
  if (status === 'PUBLISHED') return 'bg-emerald-50 text-emerald-700';
  if (status === 'REJECTED') return 'bg-rose-50 text-rose-700';
  return 'bg-amber-50 text-amber-700';
}

function audienceLabel(audience) {
  return {
    PARENTS: 'Parents',
    TEACHERS: 'Teachers',
    BOTH: 'Parents & teachers',
    BACK_OFFICE: 'Back Office',
    CORRESPONDENT: 'Correspondent',
  }[audience] ?? audience;
}

function CalendarItem({ item, showStatus }) {
  const schedule = item.entry_type === 'SCHEDULE';
  const Icon = schedule ? Calendar : FileText;
  const time = item.event_time ? formatTime(item.event_time) : '';
  const endTime = item.end_time ? formatTime(item.end_time) : '';
  const startDate = circularDateKey(item);
  const endDate = item.end_date || startDate;

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="break-words text-sm font-bold text-slate-900">{item.title}</h3>
          {startDate && <p className="mt-1 text-xs font-medium text-slate-500">{formatShortDate(startDate)}{endDate && endDate !== startDate ? ` – ${formatShortDate(endDate)}` : ''}</p>}
          <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-semibold">
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${schedule ? 'bg-violet-50 text-violet-700' : 'bg-indigo-50 text-indigo-700'}`}><Icon className="h-3.5 w-3.5" />{schedule ? 'Schedule' : 'Circular'}</span>
            {item.category && <span className="rounded-full bg-fuchsia-50 px-2.5 py-1 text-fuchsia-700">{item.category}</span>}
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-slate-600"><Users className="h-3.5 w-3.5" />{audienceLabel(item.audience)}</span>
            {showStatus && item.status && <span className={`rounded-full px-2.5 py-1 ${itemStatusStyle(item.status)}`}>{item.status.toLowerCase()}</span>}
          </div>
        </div>
        {(time || endTime) && <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-slate-500"><Clock className="h-3.5 w-3.5" />{time}{endTime ? ` – ${endTime}` : ''}</span>}
      </div>
      <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">{item.content}</p>
      {item.location && <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500"><MapPin className="h-3.5 w-3.5" />{item.location}</p>}
      {showStatus && item.review_note && <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">Front Office note: {item.review_note}</p>}
    </article>
  );
}

export default function CircularsMonthCalendar({
  items,
  loading: externalLoading = false,
  error: externalError = '',
  title = 'Circulars & Schedules',
  description = 'Select a date to view the published details.',
  showStatus = false,
  renderSelectedDate,
  emptyText = 'No circulars or schedules are listed for this day.',
}) {
  const [fetchedItems, setFetchedItems] = useState([]);
  const [fetchLoading, setFetchLoading] = useState(items === undefined);
  const [fetchError, setFetchError] = useState('');
  const todayKey = calendarDateKey(new Date());
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [selectedDateKey, setSelectedDateKey] = useState('');

  useEffect(() => {
    if (items !== undefined) return undefined;
    let active = true;
    setFetchLoading(true);
    APIClient.get('/circulars-schedules')
      .then(({ data }) => { if (active) setFetchedItems(data.items ?? []); })
      .catch((requestError) => {
        const detail = requestError.response?.data?.detail;
        if (active) setFetchError(typeof detail === 'string' ? detail : 'Circulars and schedules could not be loaded. Please try again.');
      })
      .finally(() => { if (active) setFetchLoading(false); });
    return () => { active = false; };
  }, [items]);

  const calendarItems = items ?? fetchedItems;
  const isLoading = externalLoading || fetchLoading;
  const loadError = externalError || fetchError;

  useEffect(() => {
    if (!selectedDateKey) return undefined;
    const closeOnEscape = (event) => { if (event.key === 'Escape') setSelectedDateKey(''); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [selectedDateKey]);

  const days = useMemo(() => {
    const year = visibleMonth.getFullYear();
    const month = visibleMonth.getMonth();
    const startOffset = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const count = Math.ceil((startOffset + daysInMonth) / 7) * 7;
    return Array.from({ length: count }, (_, index) => {
      const date = new Date(year, month, index - startOffset + 1);
      return { date, key: calendarDateKey(date), inCurrentMonth: date.getMonth() === month };
    });
  }, [visibleMonth]);

  const itemsByDate = useMemo(() => Object.fromEntries(days.map(({ key }) => [key, calendarItems.filter((item) => {
    const startDate = circularDateKey(item);
    const endDate = item.end_date || startDate;
    return startDate && endDate && startDate <= key && key <= endDate;
  })])), [calendarItems, days]);
  const selectedItems = selectedDateKey ? itemsByDate[selectedDateKey] ?? [] : [];

  const openDate = (day) => {
    setSelectedDateKey(day.key);
    if (!day.inCurrentMonth) setVisibleMonth(new Date(day.date.getFullYear(), day.date.getMonth(), 1));
  };
  const changeMonth = (offset) => setVisibleMonth((current) => new Date(current.getFullYear(), current.getMonth() + offset, 1));
  const showToday = () => setVisibleMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const closeDialog = () => setSelectedDateKey('');

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold text-slate-900">{title}</h2>
          <p className="mt-1 text-sm text-slate-500">{description}</p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button type="button" onClick={showToday} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50">Today</button>
          <button type="button" onClick={() => changeMonth(-1)} aria-label="Previous month" className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-lg text-slate-600 transition hover:bg-slate-50">‹</button>
          <h3 className="min-w-32 text-center text-sm font-bold text-slate-800">{monthNames[visibleMonth.getMonth()]} {visibleMonth.getFullYear()}</h3>
          <button type="button" onClick={() => changeMonth(1)} aria-label="Next month" className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-lg text-slate-600 transition hover:bg-slate-50">›</button>
        </div>
      </div>

      {loadError && <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{loadError}</div>}
      {isLoading && <div role="status" className="mb-4 text-xs text-slate-500">Loading calendar details…</div>}

      <div className="grid grid-cols-7 border-l border-t border-slate-100">
        {weekDays.map((day) => <div key={day} className="border-b border-r border-slate-100 bg-slate-50 px-1 py-2 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400 sm:px-2 sm:py-3 sm:text-xs">{day}</div>)}
        {days.map((day) => {
          const dayItems = itemsByDate[day.key] ?? [];
          const isToday = day.key === todayKey;
          return (
            <button
              key={day.key}
              type="button"
              onClick={() => openDate(day)}
              aria-label={`${formatCalendarDate(day.key)}${dayItems.length ? `, ${dayItems.length} item${dayItems.length === 1 ? '' : 's'}` : ''}`}
              className={`min-h-20 overflow-hidden border-b border-r border-slate-100 p-1.5 text-left transition hover:bg-indigo-50/60 sm:min-h-28 sm:p-2 ${day.inCurrentMonth ? 'bg-white' : 'bg-slate-50/70'}`}
            >
              <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold sm:h-7 sm:w-7 sm:text-xs ${isToday ? 'bg-indigo-600 text-white' : day.inCurrentMonth ? 'text-slate-700' : 'text-slate-400'}`}>{day.date.getDate()}</span>
              <div className="mt-1.5 space-y-1">
                {dayItems.slice(0, 2).map((item) => <span key={item.id} className="flex items-center gap-1 truncate text-[9px] font-medium text-slate-600 sm:text-[10px]"><span className={`h-1.5 w-1.5 shrink-0 rounded-full ${item.status === 'PENDING' ? 'bg-amber-500' : item.status === 'REJECTED' ? 'bg-rose-500' : item.entry_type === 'SCHEDULE' ? 'bg-violet-500' : 'bg-indigo-500'}`} /><span className="truncate">{item.title}</span></span>)}
                {dayItems.length > 2 && <span className="block truncate text-[9px] font-semibold text-indigo-600 sm:text-[10px]">+{dayItems.length - 2} more</span>}
              </div>
            </button>
          );
        })}
      </div>

      {selectedDateKey && (
        <div role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDialog(); }} className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm sm:p-6">
          <section role="dialog" aria-modal="true" aria-labelledby="calendar-date-title" className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
            <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">Selected day</p>
                <h2 id="calendar-date-title" className="mt-1 text-lg font-bold text-slate-900">{formatCalendarDate(selectedDateKey)}</h2>
              </div>
              <button type="button" onClick={closeDialog} aria-label="Close date details" className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><X className="h-5 w-5" /></button>
            </header>
            <div className="calendar-day-dialog-scroll mb-2 mr-2 min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-2xl">
              <div className="space-y-4 p-4 sm:p-6">
                {selectedItems.length ? selectedItems.map((item) => <CalendarItem key={item.id} item={item} showStatus={showStatus} />) : <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">{emptyText}</div>}
                {renderSelectedDate?.(selectedDateKey, closeDialog, selectedItems)}
              </div>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
