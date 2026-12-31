import { Inject } from '@nestjs/common';
import { GRAPH_PRISMA } from '../reports/graph-access/case-graph-access.service';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { maHoSoNgan } from '../common/utils/ho-so-code.util';
import { CalendarEventsService } from '../calendar-events/calendar-events.service';
import { CaseType } from '@prisma/client';
import { ngayVN } from '../common/utils/thoi-gian-vn.util';
import {
  civilDayFromParts,
  civilDayOf,
  civilYearOf,
  daysInMonth,
  endOfCivilDay,
  startOfCivilDay,
} from '../processing-flow/engine/civil-day';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  buildPetitionScopeFilter,
  buildScopeFilter,
} from '../common/utils/scope-filter.util';

export interface CalendarEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  type: 'deadline' | 'hearing' | 'meeting' | 'other' | 'holiday' | 'event';
  description?: string;
  caseId?: string;
  incidentId?: string;
  petitionId?: string;
  holidayCategory?:
    | 'NATIONAL'
    | 'POLICE'
    | 'MILITARY'
    | 'INTERNATIONAL'
    | 'OTHER';
  isOfficialDayOff?: boolean;
  // PR 1 dual-read fields (only set when type === 'event')
  categorySlug?: string;
  categoryName?: string;
  categoryColor?: string;
  scope?: 'SYSTEM' | 'TEAM' | 'PERSONAL';
  // v0.21.7.0 — Calendar UI fixes: time + recurrence cho UpcomingEvents
  //            sidebar + RecurringDeleteDialog extended context.
  allDay?: boolean;
  startTime?: string; // "HH:MM"
  endTime?: string;
  isRecurring?: boolean; // derived from recurrenceRule != null
}

@Injectable()
export class CalendarService {
  constructor(
    @Inject(GRAPH_PRISMA) private readonly prisma: PrismaService,
    private readonly calendarEventsService: CalendarEventsService,
  ) {}

  /**
   * GET /api/v1/calendar/events?year=&month=
   * The deadlines of the records the person may read (SPEC G-15), and the events of the calendar. `dataScope` comes
   * first so that no caller can forget it.
   */
  async getEvents(
    dataScope: DataScope | null | undefined,
    year?: number,
    month?: number,
  ): Promise<{ success: boolean; data: CalendarEvent[] }> {
    const targetYear = year ?? civilYearOf(civilDayOf(new Date()));
    const targetMonth = month; // undefined = whole year

    // The first and the last instant of the month (or year) in Vietnam, whatever the time zone of the process.
    const firstMonth = targetMonth ?? 1;
    const lastMonth = targetMonth ?? 12;
    const fromDate = startOfCivilDay(
      civilDayFromParts(targetYear, firstMonth, 1),
    );
    const toDate = endOfCivilDay(
      civilDayFromParts(
        targetYear,
        lastMonth,
        daysInMonth(targetYear, lastMonth),
      ),
    );

    // PR 3: Holiday table removed — 25 holiday rows migrated to CalendarEvent
    // with scope=SYSTEM. Only query 3 deadline sources + the unified calendar_events.
    const caseScope = buildScopeFilter(dataScope, 'read', 'Case');
    const incidentScope = buildScopeFilter(dataScope, 'read', 'Incident');
    const petitionScope = buildPetitionScopeFilter(dataScope);
    const [cases, incidents, petitions, calendarEvents] = await Promise.all([
      this.prisma.case.findMany({
        where: {
          deletedAt: null,
          caseType: CaseType.REGULAR, // v0.44: exclude UTDT (uses thoiHanUyThac, not deadline)
          deadline: { gte: fromDate, lte: toDate },
          ...(caseScope && { AND: [caseScope] }),
        },
        select: { id: true, name: true, deadline: true, status: true },
      }),
      this.prisma.incident.findMany({
        where: {
          deletedAt: null,
          deadline: { gte: fromDate, lte: toDate },
          ...(incidentScope && { AND: [incidentScope] }),
        },
        select: { id: true, name: true, deadline: true, status: true },
      }),
      this.prisma.petition.findMany({
        where: {
          deletedAt: null,
          deadline: { gte: fromDate, lte: toDate },
          ...(petitionScope && { AND: [petitionScope] }),
        },
        select: {
          id: true,
          stt: true,
          summary: true,
          deadline: true,
          status: true,
        },
      }),
      // Fetch events whose startDate <= toDate AND (recurrenceEndDate IS NULL
      // OR >= fromDate) to catch recurring series starting before the window.
      this.prisma.calendarEvent.findMany({
        where: {
          deletedAt: null,
          startDate: { lte: toDate },
          OR: [
            { recurrenceEndDate: null },
            { recurrenceEndDate: { gte: fromDate } },
          ],
        },
        include: { category: true, overrides: true },
      }),
    ]);

    const events: CalendarEvent[] = [];

    for (const c of cases) {
      if (!c.deadline) continue;
      events.push({
        id: `case-${c.id}`,
        title: `[Vụ án] ${c.name}`,
        date: ngayVN(c.deadline),
        type: 'deadline',
        description: `Hạn xử lý vụ án: ${c.name}`,
        caseId: c.id,
      });
    }

    for (const i of incidents) {
      if (!i.deadline) continue;
      events.push({
        id: `incident-${i.id}`,
        title: `[Vụ việc] ${i.name}`,
        date: ngayVN(i.deadline),
        type: 'deadline',
        description: `Hạn xử lý vụ việc: ${i.name}`,
        incidentId: i.id,
      });
    }

    for (const p of petitions) {
      if (!p.deadline) continue;
      events.push({
        id: `petition-${p.id}`,
        title: `[Đơn thư] ${p.summary ?? maHoSoNgan(p.stt)}`,
        date: ngayVN(p.deadline),
        type: 'deadline',
        description: `Hạn xử lý đơn thư: ${p.stt}`,
        petitionId: p.id,
      });
    }

    // PR 3: Holiday table dropped. All 25 holiday entries now live in calendar_events
    // with scope=SYSTEM and surface through expandOccurrences() below with type='event'.

    // Recurring expansion. Expand into per-date occurrences, applying EXDATE
    // overrides. Non-recurring events yield 1 occurrence each.
    const expanded = this.calendarEventsService.expandOccurrences(
      calendarEvents,
      fromDate,
      toDate,
    );
    for (const occ of expanded) {
      const ev = occ.event;
      events.push({
        id: `event-${ev.id}-${occ.occurrenceDate.toISOString().slice(0, 10)}`,
        title: ev.shortTitle ?? ev.title,
        date: occ.occurrenceDate.toISOString().slice(0, 10),
        type: 'event',
        description: ev.description ?? undefined,
        isOfficialDayOff: ev.isOfficialDayOff,
        categorySlug: ev.category?.slug,
        categoryName: ev.category?.name,
        categoryColor: ev.category?.color,
        scope: ev.scope,
        // v0.21.7.0 — pass-through time + recurrence flag
        allDay: ev.allDay ?? true,
        startTime: ev.startTime ?? undefined,
        endTime: ev.endTime ?? undefined,
        isRecurring: ev.recurrenceRule != null,
      });
    }

    // Sort by date ascending
    events.sort((a, b) => a.date.localeCompare(b.date));

    return { success: true, data: events };
  }
}
