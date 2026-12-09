import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCircle, Clock, Filter, Search, X } from '../components/Icons';
import { ANNOUNCEMENT_CATEGORIES } from '../data/announcements';
import APIClient from '../api/client';
import { normalizeRole } from '../utils/roles';

const formatDate = (date) => {
  if (!date) return '';
  const parsed = new Date(`${String(date).slice(0, 10)}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? String(date) : new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(parsed);
};

const formatTime = (value) => {
  if (!value) return '';
  const [hours, minutes] = String(value).slice(0, 5).split(':').map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
};

function toAnnouncement(item) {
  const category = ANNOUNCEMENT_CATEGORIES.includes(item.category) ? item.category : 'Events';
  const audienceLabels = {
    ALL: 'All',
    PARENTS: 'Parents',
    TEACHERS: 'Teachers',
    BOTH: 'Parents and teachers',
    PRINCIPAL: 'Principal',
    BACK_OFFICE: 'Back Office',
    CORRESPONDENT: 'Correspondent',
  };
  const audience = audienceLabels[item.audience] ?? item.audience;
  const scheduleDetails = item.entry_type === 'SCHEDULE'
    ? [
      item.end_date && item.end_date !== item.event_date && `Dates: ${formatDate(item.event_date)} – ${formatDate(item.end_date)}`,
      item.event_time && `Starts at ${formatTime(item.event_time)}`,
      item.end_time && `Ends at ${formatTime(item.end_time)}`,
      item.location && `Location: ${item.location}`,
    ].filter(Boolean)
    : [];
  const content = [item.content, ...scheduleDetails].filter(Boolean).join('\n\n');
  const publishedDate = item.published_at ?? item.created_at;
  const publishedTime = publishedDate ? new Date(publishedDate).getTime() : 0;
  const isNew = publishedTime > 0 && Date.now() - publishedTime < 7 * 24 * 60 * 60 * 1000;

  return {
    id: `circular-schedule-${item.id}`,
    title: item.title,
    date: item.event_date ?? String(publishedDate ?? '').slice(0, 10),
    category,
    urgent: false,
    isNew,
    audience,
    summary: content.length > 180 ? `${content.slice(0, 177).trimEnd()}…` : content,
    content,
    noticeType: item.entry_type === 'SCHEDULE' ? 'Schedule' : 'Circular',
  };
}

const categoryStyles = {
  Academics: 'bg-rose-50 text-rose-600',
  Events: 'bg-indigo-50 text-indigo-600',
  Meeting: 'bg-violet-50 text-violet-600',
  Fees: 'bg-amber-50 text-amber-700',
};

export default function Announcements() {
  const navigate = useNavigate();
  const role = normalizeRole(localStorage.getItem('role'));
  const [schoolAnnouncements, setSchoolAnnouncements] = useState([]);
  const [schoolAnnouncementsError, setSchoolAnnouncementsError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    APIClient.get('/announcements')
      .then(({ data }) => {
        if (active) setSchoolAnnouncements((data.items ?? []).map(toAnnouncement));
      })
      .catch(() => {
        if (active) setSchoolAnnouncementsError('Published school notices could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [role]);

  const visibleAnnouncements = schoolAnnouncements;
  const categories = ['All', ...ANNOUNCEMENT_CATEGORIES];
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [readIds, setReadIds] = useState(() => new Set());
  const [selectedAnnouncement, setSelectedAnnouncement] = useState(null);

  const filteredAnnouncements = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase();

    return visibleAnnouncements.filter((announcement) => {
      const matchesCategory = selectedCategory === 'All' || announcement.category === selectedCategory;
      const searchableText = [
        announcement.title,
        announcement.summary,
        announcement.content,
        announcement.audience,
        announcement.category,
      ].join(' ').toLowerCase();
      const matchesSearch = !normalizedSearch || searchableText.includes(normalizedSearch);
      return matchesCategory && matchesSearch;
    });
  }, [searchTerm, selectedCategory, visibleAnnouncements]);

  const openAnnouncement = (announcement) => {
    setSelectedAnnouncement(announcement);
    setReadIds((current) => new Set([...current, announcement.id]));
  };

  const unreadCount = visibleAnnouncements.filter((announcement) => announcement.isNew && !readIds.has(announcement.id)).length;
  const descriptionByRole = {
    parent: 'School notices and schedules shared with your family.',
    teacher: 'School notices and schedules shared with teachers.',
    back_office: 'Notices and updates shared with Back Office.',
    accountant: 'Notices and updates shared with Back Office.',
    super_admin: 'Notices and updates shared with the Correspondent.',
    correspondent: 'Notices and updates shared with the Correspondent.',
    admin: 'All published school announcements across every audience.',
    administrator: 'All published school announcements across every audience.',
    principal: 'All published school announcements across every audience.',
  };

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <Bell className="h-6 w-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold text-slate-900">All Announcements</h1>
              {unreadCount > 0 && (
                <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-600">
                  {unreadCount} new
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-slate-500">{descriptionByRole[role] ?? 'Published school announcements and schedules.'}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
        >
          Back to Dashboard
        </button>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        {schoolAnnouncementsError && <p role="status" className="mb-4 text-sm text-rose-600">{schoolAnnouncementsError}</p>}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <label className="relative block w-full lg:max-w-md">
            <span className="sr-only">Search announcements</span>
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Search announcements"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-11 pr-4 text-sm text-slate-800 outline-none transition focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-600/10"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2" aria-label="Filter announcements by category">
            <Filter className="h-4 w-4 text-slate-400" />
            {categories.map((category) => (
              <button
                key={category}
                type="button"
                onClick={() => setSelectedCategory(category)}
                aria-pressed={selectedCategory === category}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  selectedCategory === category
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {category}
              </button>
            ))}
          </div>
        </div>
      </section>

      {loading && <section role="status" className="rounded-3xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">Loading announcements…</section>}

      {!loading && <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {filteredAnnouncements.map((announcement) => {
          const isUnread = announcement.isNew && !readIds.has(announcement.id);
          return (
            <article key={announcement.id} className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs transition-shadow hover:shadow-md">
              <div className="flex items-start justify-between gap-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-md px-2 py-1 text-[10px] font-bold uppercase tracking-wider ${categoryStyles[announcement.category] ?? 'bg-slate-100 text-slate-600'}`}>
                    {announcement.category}
                  </span>
                  {announcement.noticeType && <span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">{announcement.noticeType}</span>}
                  {announcement.urgent && (
                    <span className="rounded-md bg-rose-600 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-white">Important</span>
                  )}
                  {isUnread && <span className="h-2 w-2 rounded-full bg-indigo-500" aria-label="Unread announcement" />}
                </div>
                <span className="flex shrink-0 items-center gap-1 text-xs text-slate-400">
                  <Clock className="h-3.5 w-3.5" />
                  {formatDate(announcement.date)}
                </span>
              </div>
              <h2 className="mt-4 text-lg font-bold text-slate-900">{announcement.title}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">{announcement.summary}</p>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <span className="text-xs font-medium text-slate-500">For: {announcement.audience}</span>
                <button
                  type="button"
                  onClick={() => openAnnouncement(announcement)}
                  className="text-sm font-semibold text-indigo-600 transition-colors hover:text-indigo-700"
                >
                  View details
                </button>
              </div>
            </article>
          );
        })}
      </section>}

      {!loading && filteredAnnouncements.length === 0 && (
        <section className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <Bell className="mx-auto h-9 w-9 text-slate-300" />
          <h2 className="mt-3 text-lg font-bold text-slate-800">No announcements found</h2>
          <p className="mt-1 text-sm text-slate-500">Try another search term or clear the selected category.</p>
          <button
            type="button"
            onClick={() => {
              setSearchTerm('');
              setSelectedCategory('All');
            }}
            className="mt-5 text-sm font-semibold text-indigo-600 hover:text-indigo-700"
          >
            Clear filters
          </button>
        </section>
      )}

      {selectedAnnouncement && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4" role="presentation">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="announcement-title"
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-md px-2 py-1 text-[10px] font-bold uppercase tracking-wider ${categoryStyles[selectedAnnouncement.category] ?? 'bg-slate-100 text-slate-600'}`}>
                  {selectedAnnouncement.category}
                </span>
                {selectedAnnouncement.noticeType && <span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">{selectedAnnouncement.noticeType}</span>}
                {selectedAnnouncement.urgent && (
                  <span className="rounded-md bg-rose-600 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-white">Important</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedAnnouncement(null)}
                aria-label="Close announcement details"
                className="rounded-xl p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <h2 id="announcement-title" className="mt-5 text-2xl font-bold text-slate-900">{selectedAnnouncement.title}</h2>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-500">
              <span className="flex items-center gap-1.5"><Clock className="h-4 w-4" />{formatDate(selectedAnnouncement.date)}</span>
              <span>For: {selectedAnnouncement.audience}</span>
            </div>
            <p className="mt-6 whitespace-pre-line text-sm leading-7 text-slate-700">{selectedAnnouncement.content}</p>
            <div className="mt-8 flex justify-end border-t border-slate-100 pt-5">
              <button
                type="button"
                onClick={() => setSelectedAnnouncement(null)}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-700"
              >
                <CheckCircle className="h-4 w-4" />
                Done
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
