import { useState, useMemo, useCallback, useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Calendar as CalendarIcon,
  Clock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/shared/Modal';
import { usePermission } from '@/hooks/usePermission';
import { api } from '@/lib/api';
import { extractApiError } from '@/lib/api-errors';
import { LoadErrorBanner } from '@/components/shared/LoadErrorBanner';
import { useNavigate } from 'react-router-dom';
import { formatVNDate, today } from '../../lib/dates';
import { dayKey } from './utils/dayKey';
import { CreateEventModal } from './components/CreateEventModal';
import { RecurringDeleteDialog } from './components/RecurringDeleteDialog';
import { filterEvents } from './utils/filterEvents';

const COLORS = { navy: '#1B2B4E', gold: '#D4AF37', slate: '#64748B' };

export type EventType = 'deadline' | 'hearing' | 'meeting' | 'other' | 'holiday' | 'event';
export type HolidayCategory = 'NATIONAL' | 'POLICE' | 'MILITARY' | 'INTERNATIONAL' | 'OTHER';
export type EventScopeFE = 'SYSTEM' | 'TEAM' | 'PERSONAL';

export interface CalendarEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  type: EventType;
  description?: string;
  caseId?: string;
  incidentId?: string;
  petitionId?: string;
  holidayCategory?: HolidayCategory;
  isOfficialDayOff?: boolean;
  // PR 2c — for type='event' from new calendar_events table:
  scope?: EventScopeFE;
  categorySlug?: string;
  categoryColor?: string;
  // v0.21.7.0 — extended context (category label, time, recurrence)
  categoryName?: string;
  allDay?: boolean;
  startTime?: string; // "HH:MM"
  endTime?: string;
  isRecurring?: boolean;
}

const eventTypeLabels: Record<EventType, string> = {
  deadline: 'Hạn xử lý',
  hearing: 'Phiên tòa',
  meeting: 'Cuộc họp',
  other: 'Khác',
  holiday: 'Ngày lễ',
  event: 'Sự kiện', // PR 2c — new calendar_events table entries
};

const eventTypeColors: Record<EventType, string> = {
  deadline: '#EF4444',
  hearing: '#8B5CF6',
  meeting: '#3B82F6',
  other: '#64748B',
  holiday: '#DA251D', // Đỏ cờ Việt Nam
  event: '#003973', // PR 2c — fallback color cho new events khi categoryColor null
};

const holidayCategoryColors: Record<HolidayCategory, string> = {
  NATIONAL: '#DA251D',      // Đỏ cờ
  POLICE: '#1B4D8E',        // Xanh CAND
  MILITARY: '#2E7D32',      // Xanh QĐND
  INTERNATIONAL: '#F59E0B', // Cam
  OTHER: '#64748B',
};

const holidayCategoryLabels: Record<HolidayCategory, string> = {
  NATIONAL: 'Quốc gia',
  POLICE: 'Công an',
  MILITARY: 'Quân đội',
  INTERNATIONAL: 'Quốc tế',
  OTHER: 'Khác',
};

function getEventColor(event: CalendarEvent): string {
  if (event.type === 'holiday' && event.holidayCategory) {
    return holidayCategoryColors[event.holidayCategory];
  }
  // PR 2c — type='event' uses dynamic category color from API
  if (event.type === 'event' && event.categoryColor) {
    return event.categoryColor;
  }
  return eventTypeColors[event.type];
}

/**
 * PR 2c: scope visual treatment for event-type events.
 * - SYSTEM: solid border (default)
 * - TEAM: dashed border + small users icon
 * - PERSONAL: dotted border + small user icon
 */
function getScopeBorderStyle(scope?: EventScopeFE): string {
  if (!scope) return '';
  if (scope === 'TEAM') return 'border border-dashed border-white/60';
  if (scope === 'PERSONAL') return 'border border-dotted border-white/60';
  return ''; // SYSTEM: no extra border, just solid background
}

// Calendar day cell component
interface DayCellProps {
  date: Date;
  isCurrentMonth: boolean;
  isToday: boolean;
  events: CalendarEvent[];
  onClick: (day: string) => void;
  onEventClick: (event: CalendarEvent) => void;
  onShowAll: (day: string) => void;
}

function DayCell({ date, isCurrentMonth, isToday, events, onClick, onEventClick, onShowAll }: DayCellProps) {
  const dayNumber = date.getDate();
  const day = dayKey(date);
  
  return (
    <div
      onClick={() => onClick(day)}
      className={`
        min-h-[100px] p-2 border border-slate-200 cursor-pointer transition-colors
        hover:bg-slate-50
        ${isCurrentMonth ? 'bg-white' : 'bg-slate-50 text-slate-400'}
        ${isToday ? 'ring-2 ring-inset ring-blue-500' : ''}
      `}
      data-testid={`calendar-day-${day}`}
    >
      <div className="flex justify-between items-start">
        <span 
          className={`
            text-sm font-medium w-7 h-7 flex items-center justify-center rounded-full
            ${isToday ? 'bg-blue-500 text-white' : 'text-slate-700'}
          `}
        >
          {dayNumber}
        </span>
        {events.length > 0 && (
          <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-medium">
            {events.length}
          </span>
        )}
      </div>
      <div className="mt-2 space-y-1">
        {events.slice(0, 3).map((event) => (
          <button
            type="button"
            key={event.id}
            onClick={(e) => { e.stopPropagation(); onEventClick(event); }}
            className={`block w-full text-left text-xs px-2 py-1 rounded truncate text-white ${getScopeBorderStyle(event.scope)}`}
            style={{ backgroundColor: getEventColor(event) }}
            title={`${event.title}${event.scope ? ` (${event.scope})` : ''}`}
          >
            {event.title}
          </button>
        ))}
        {events.length > 3 && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onShowAll(day); }}
            className="text-xs text-[#003973] px-2 underline text-left"
            data-testid={`calendar-more-${day}`}
          >
            +{events.length - 3} sự kiện khác
          </button>
        )}
      </div>
    </div>
  );
}

/** The record a deadline belongs to; `null` for an event that is not about a record. */
function recordPath(event: CalendarEvent): string | null {
  if (event.petitionId) return `/petitions/${event.petitionId}`;
  if (event.incidentId) return `/incidents/${event.incidentId}`;
  if (event.caseId) return `/cases/${event.caseId}`;
  return null;
}

/** Every event of one day, each leading where it leads in the grid. */
function DayEventsModal({ day, events, loadError, onClose, onEventClick }: {
  day: string | null;
  events: CalendarEvent[];
  loadError: string;
  onClose: () => void;
  onEventClick: (event: CalendarEvent) => void;
}) {
  return (
    <Modal
      open={day !== null}
      onClose={onClose}
      title={`Ngày ${formatVNDate(day)}: ${events.length} sự kiện`}
      data-testid="day-events-modal"
    >
      {events.length === 0 ? (
        <p className="text-slate-500 text-center py-4">
          {loadError ? 'Chưa hỏi được máy chủ' : 'Không có sự kiện nào trong ngày này.'}
        </p>
      ) : (
        <ul className="space-y-2 max-h-[60vh] overflow-y-auto">
          {events.map((event) => (
            <li key={event.id}>
              <button
                type="button"
                onClick={() => onEventClick(event)}
                className="w-full text-left p-3 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-start gap-2"
                data-testid={`day-event-${event.id}`}
              >
                <span
                  className="mt-1.5 w-2 h-2 rounded-full flex-shrink-0"
                  style={{ backgroundColor: getEventColor(event) }}
                  aria-hidden="true"
                />
                <span>
                  <span className="block font-medium text-slate-900">{event.title}</span>
                  {event.description && <span className="block text-sm text-slate-500">{event.description}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

// Upcoming Events Component
interface UpcomingEventsProps {
  events: CalendarEvent[];
  onEventClick: (event: CalendarEvent) => void;
  /** Lỗi tải của TRANG — truyền xuống để ô này thôi khẳng định "không có sự kiện" khi chưa hỏi được. */
  loadError?: string;
}

function UpcomingEvents({ events, onEventClick, loadError = "" }: UpcomingEventsProps) {
  const sortedEvents = useMemo(() => {
    return [...events]
      .filter(e => e.date >= today()) // days, not instants: what is due today is still coming
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 10);
  }, [events]);

  return (
    <div className="bg-white rounded-lg border border-slate-200 p-4 shadow-sm">
      <h3 className="text-lg font-semibold text-slate-900 mb-4 flex items-center gap-2">
        <Clock className="w-5 h-5" style={{ color: COLORS.navy }} />
        Sự kiện sắp tới
      </h3>
      
      <div className="space-y-3">
        {sortedEvents.length === 0 ? (
          <p className="text-slate-500 text-center py-4">
            {loadError ? 'Chưa hỏi được máy chủ' : 'Không có sự kiện sắp tới'}
          </p>
        ) : (
          sortedEvents.map((event) => (
            <div
              key={event.id}
              onClick={() => onEventClick(event)}
              className="p-3 rounded-lg border border-slate-200 cursor-pointer hover:shadow-md transition-shadow"
              data-testid={`upcoming-event-${event.id}`}
            >
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <h4 className="font-medium text-slate-900">{event.title}</h4>
                  {event.description && (
                    <p className="text-sm text-slate-500 mt-1 line-clamp-2">{event.description}</p>
                  )}
                  <div className="flex items-center gap-2 mt-2 flex-wrap">
                    <span
                      className="text-xs px-2 py-0.5 rounded-full text-white"
                      style={{ backgroundColor: getEventColor(event) }}
                    >
                      {event.type === 'holiday' && event.holidayCategory
                        ? `${eventTypeLabels.holiday} • ${holidayCategoryLabels[event.holidayCategory]}`
                        : eventTypeLabels[event.type]}
                    </span>
                    {/* v0.21.7.0 — category badge (separate from type) */}
                    {event.categoryName && (
                      <span
                        className="text-xs px-2 py-0.5 rounded-full text-white"
                        style={{ backgroundColor: event.categoryColor || '#64748b' }}
                      >
                        {event.categoryName}
                      </span>
                    )}
                    {/* v0.21.7.0 — scope label */}
                    {event.scope && (
                      <span className="text-xs text-slate-600">
                        {event.scope === 'SYSTEM' && '🏛️ Toàn cơ quan'}
                        {event.scope === 'TEAM' && '👥 Cấp tổ'}
                        {event.scope === 'PERSONAL' && '🧑 Cá nhân'}
                      </span>
                    )}
                    <span className="text-xs text-slate-500 flex items-center gap-1">
                      <CalendarIcon className="w-3 h-3" />
                      {formatVNDate(event.date)}
                      {/* v0.21.7.0 — time if not all-day */}
                      {event.allDay === false && event.startTime && (
                        <> • {event.startTime}{event.endTime ? `–${event.endTime}` : ''}</>
                      )}
                    </span>
                    {/* v0.21.7.0 — recurring badge */}
                    {event.isRecurring && (
                      <span className="text-xs text-slate-500" title="Sự kiện lặp lại hằng năm">🔁</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// Main Calendar Page
export default function CalendarPage() {
  const [currentDate, setCurrentDate] = useState(() => new Date(`${today()}T00:00:00`)); // today in Vietnam, as a local date like the cells
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loadError, setLoadError] = useState("");
  const navigate = useNavigate();
  /** The day whose events are listed in full. */
  const [listedDay, setListedDay] = useState<string | null>(null);

  const { canCreate } = usePermission();
  const [isCreateApiModalOpen, setIsCreateApiModalOpen] = useState(false);
  const [createApiDefaultDate, setCreateApiDefaultDate] = useState<string>('');

  // PR 2c — scope filter chips. Default: show all scopes + legacy holidays/deadlines.
  const [scopeFilter, setScopeFilter] = useState<Set<EventScopeFE | 'LEGACY'>>(
    new Set(['SYSTEM', 'TEAM', 'PERSONAL', 'LEGACY']),
  );

  // v0.21.7.0 — top-level kind filter (Lịch vs Sự kiện) + category filter
  const [kindFilter, setKindFilter] = useState<'all' | 'lich' | 'sukien'>('all');
  const [categoryFilter, setCategoryFilter] = useState<Set<string>>(
    new Set(['national', 'police', 'military', 'international', 'other']),
  );

  // PR 2c — recurring delete dialog state.
  // v0.21.7.0: enriched với category/scope/time để dialog hiển thị đủ context
  const [deleteDialog, setDeleteDialog] = useState<{
    eventId: string;
    occurrenceDate: string;
    title: string;
    isRecurring: boolean;
    description?: string;
    categoryName?: string;
    categoryColor?: string;
    scope?: EventScopeFE;
    allDay?: boolean;
    startTime?: string;
    endTime?: string;
  } | null>(null);

  const fetchEvents = useCallback(async () => {
    setLoadError("");
    try {
      const year = currentDate.getFullYear();
      const month = currentDate.getMonth() + 1;
      const res = await api.get<{ success: boolean; data: CalendarEvent[] }>(
        `/calendar/events?year=${year}&month=${month}`,
      );
      setEvents(res.data.data ?? []);
    } catch (e) {
      setEvents([]);
      setLoadError(extractApiError(e, "Không tải được lịch công tác.").messages.join(", "));
    }
  }, [currentDate]);

  useEffect(() => {
    void fetchEvents();
  }, [fetchEvents]);

  // Calendar data
  const calendarData = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    
    const firstDayOfMonth = new Date(year, month, 1);
    const lastDayOfMonth = new Date(year, month + 1, 0);
    const startDate = new Date(firstDayOfMonth);
    startDate.setDate(startDate.getDate() - firstDayOfMonth.getDay());
    
    const days: { date: Date; isCurrentMonth: boolean }[] = [];
    const current = new Date(startDate);
    
    while (current <= lastDayOfMonth || days.length % 7 !== 0) {
      days.push({
        date: new Date(current),
        isCurrentMonth: current.getMonth() === month,
      });
      current.setDate(current.getDate() + 1);
    }
    
    return days;
  }, [currentDate]);

  const weekDays = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

  const handlePrevMonth = useCallback(() => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
  }, [currentDate]);

  const handleNextMonth = useCallback(() => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
  }, [currentDate]);

  const mayCreate = canCreate('calendar');
  const openCreate = useCallback((day: string) => {
    setCreateApiDefaultDate(day);
    setIsCreateApiModalOpen(true);
  }, []);
  // Somebody who may not add an event is shown the day instead of a form with a dead button.
  const handleDayClick = useCallback(
    (day: string) => (mayCreate ? openCreate(day) : setListedDay(day)),
    [mayCreate, openCreate],
  );

  const handleEventClick = useCallback((event: CalendarEvent) => {
    setListedDay(null);
    const record = recordPath(event);
    if (record) {
      navigate(record);
      return;
    }
    if (event.type === 'event') {
      // Inline what handleEventDelete does (no closure dep on `events` yet at this point).
      if (!event.id.startsWith('event-')) return;
      const dateSuffix = event.id.slice(-10);
      const eventId = event.id.slice('event-'.length, event.id.length - 11);
      const occurrenceDates = new Set(
        events.filter((e) => e.id.startsWith(`event-${eventId}-`)).map((e) => e.id.slice(-10)),
      );
      setDeleteDialog({
        eventId,
        occurrenceDate: dateSuffix,
        title: event.title,
        isRecurring: occurrenceDates.size > 1,
        // v0.21.7.0 — pass full context vào dialog
        description: event.description,
        categoryName: event.categoryName,
        categoryColor: event.categoryColor,
        scope: event.scope,
        allDay: event.allDay,
        startTime: event.startTime,
        endTime: event.endTime,
      });
      return;
    }
    setListedDay(event.date);
  }, [events, navigate]);

  // v0.21.7.0 — apply 3-level filter (kind + scope + category) via extracted
  // pure function (testable in isolation, see utils/filterEvents.spec.ts).
  const filteredEvents = useMemo(
    () => filterEvents(events, kindFilter, scopeFilter, categoryFilter),
    [events, kindFilter, scopeFilter, categoryFilter],
  );

  const eventsOf = useCallback(
    (day: string | null) => filteredEvents.filter((e) => e.date === day),
    [filteredEvents],
  );

  const toggleScope = (s: EventScopeFE | 'LEGACY') => {
    setScopeFilter((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });
  };

  // v0.21.7.0 — toggle category chip
  const toggleCategory = (slug: string) => {
    setCategoryFilter((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };

  // PR 2c: event-type click handling is inlined into handleEventClick below
  // (recurring delete dialog path). Kept dedicated function for clarity if
  // future code needs to open the dialog without going through handleEventClick.

  const monthYearLabel = currentDate.toLocaleDateString('vi-VN', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="h-full bg-slate-50 p-6">
      <LoadErrorBanner error={loadError} what="lịch công tác" data-testid="calendar-load-error" />
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
            <h1 className="text-2xl font-bold text-slate-900">Lịch làm việc</h1>
            <div className="flex items-center gap-2 bg-white rounded-lg border border-slate-200 p-1">
              <button
                onClick={handlePrevMonth}
                className="p-1 hover:bg-slate-100 rounded"
                data-testid="prev-month-btn"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <span className="px-4 font-medium min-w-[180px] text-center">
                {monthYearLabel}
              </span>
              <button
                onClick={handleNextMonth}
                className="p-1 hover:bg-slate-100 rounded"
                data-testid="next-month-btn"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          </div>
          
          {mayCreate && (
            <div className="flex gap-2">
              <Button
                onClick={() => openCreate(today())}
                data-testid="create-event-api-btn"
              >
                <Plus className="w-4 h-4 mr-2" />
                Tạo sự kiện
              </Button>
            </div>
          )}
        </div>

        <CreateEventModal
          isOpen={isCreateApiModalOpen}
          onClose={() => setIsCreateApiModalOpen(false)}
          defaultDate={createApiDefaultDate}
          onCreated={fetchEvents}
        />

        {deleteDialog && (
          <RecurringDeleteDialog
            isOpen={true}
            onClose={() => setDeleteDialog(null)}
            eventId={deleteDialog.eventId}
            occurrenceDate={deleteDialog.occurrenceDate}
            eventTitle={deleteDialog.title}
            isRecurring={deleteDialog.isRecurring}
            description={deleteDialog.description}
            categoryName={deleteDialog.categoryName}
            categoryColor={deleteDialog.categoryColor}
            scope={deleteDialog.scope}
            allDay={deleteDialog.allDay}
            startTime={deleteDialog.startTime}
            endTime={deleteDialog.endTime}
            onDeleted={fetchEvents}
          />
        )}

        {/* v0.21.7.0 — top-level kind segmented control */}
        <div className="flex gap-1 mb-3" data-testid="kind-filter">
          {([
            { value: 'all', label: 'Tất cả' },
            { value: 'lich', label: 'Lịch' },
            { value: 'sukien', label: 'Sự kiện' },
          ] as const).map((k) => (
            <button
              key={k.value}
              onClick={() => setKindFilter(k.value)}
              className={`px-4 py-1.5 text-sm font-medium border first:rounded-l-lg last:rounded-r-lg ${
                kindFilter === k.value
                  ? 'bg-[#003973] text-white border-[#003973]'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
              data-testid={`kind-chip-${k.value}`}
            >
              {k.label}
            </button>
          ))}
        </div>

        {/* PR 2c — scope filter chips */}
        <div className="flex gap-2 mb-3 text-sm flex-wrap items-center" data-testid="scope-filter-chips">
          <span className="text-xs text-slate-500 uppercase tracking-wide mr-1">Phạm vi:</span>
          {([
            { value: 'LEGACY', label: 'Deadline + Lễ', desc: 'Vụ án/Vụ việc/Đơn thư + ngày lễ' },
            { value: 'SYSTEM', label: 'Hệ thống', desc: 'Sự kiện toàn cơ quan' },
            { value: 'TEAM', label: 'Tổ', desc: 'Sự kiện cấp tổ' },
            { value: 'PERSONAL', label: 'Cá nhân', desc: 'Sự kiện riêng của tôi' },
          ] as const).map((s) => (
            <label
              key={s.value}
              title={s.desc}
              className="cursor-pointer px-3 py-1 border border-slate-300 rounded-full has-[:checked]:bg-[#003973] has-[:checked]:text-white has-[:checked]:border-[#003973]"
            >
              <input
                type="checkbox"
                className="sr-only"
                checked={scopeFilter.has(s.value)}
                onChange={() => toggleScope(s.value)}
                data-testid={`scope-chip-${s.value}`}
              />
              {s.label}
            </label>
          ))}
        </div>

        {/* v0.21.7.0 — category filter chips */}
        <div className="flex gap-2 mb-4 text-sm flex-wrap items-center overflow-x-auto" data-testid="category-filter-chips">
          <span className="text-xs text-slate-500 uppercase tracking-wide mr-1">Danh mục:</span>
          {([
            { value: 'national', label: 'Quốc gia', color: '#dc2626' },
            { value: 'police', label: 'Công an', color: '#1e40af' },
            { value: 'military', label: 'Quân đội', color: '#15803d' },
            { value: 'international', label: 'Quốc tế', color: '#ea580c' },
            { value: 'other', label: 'Khác', color: '#64748b' },
          ] as const).map((c) => (
            <label
              key={c.value}
              className="cursor-pointer px-3 py-1 border rounded-full text-xs flex items-center gap-1.5"
              style={categoryFilter.has(c.value) ? { backgroundColor: c.color, color: 'white', borderColor: c.color } : { borderColor: '#cbd5e1', color: '#475569' }}
            >
              <input
                type="checkbox"
                className="sr-only"
                checked={categoryFilter.has(c.value)}
                onChange={() => toggleCategory(c.value)}
                data-testid={`category-chip-${c.value}`}
              />
              {c.label}
            </label>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* Calendar Grid */}
          <div className="lg:col-span-3">
            <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
              {/* Weekday headers */}
              <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200">
                {weekDays.map((day) => (
                  <div 
                    key={day} 
                    className="py-2 text-center text-sm font-medium text-slate-600"
                  >
                    {day}
                  </div>
                ))}
              </div>
              
              {/* Calendar days */}
              <div className="grid grid-cols-7">
                {calendarData.map(({ date, isCurrentMonth }, index) => (
                  <DayCell
                    key={index}
                    date={date}
                    isCurrentMonth={isCurrentMonth}
                    isToday={dayKey(date) === today()}
                    events={eventsOf(dayKey(date))}
                    onClick={handleDayClick}
                    onEventClick={handleEventClick}
                    onShowAll={setListedDay}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Upcoming Events Sidebar */}
          <div className="lg:col-span-1">
            <UpcomingEvents loadError={loadError} 
              events={events} 
              onEventClick={handleEventClick}
            />
          </div>
        </div>
      </div>

      <DayEventsModal
        day={listedDay}
        events={eventsOf(listedDay)}
        loadError={loadError}
        onClose={() => setListedDay(null)}
        onEventClick={handleEventClick}
      />
    </div>
  );
}
