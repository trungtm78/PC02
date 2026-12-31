import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { CalendarController } from '../calendar/calendar.controller';
import { CalendarService } from '../calendar/calendar.service';
import { CaseChildAccessService } from '../case-child-access/case-child-access.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import {
  ensurePermissions,
  type EnsuredPermissions,
} from '../common/testing/scratch-database';
import { DelegationsController } from '../delegations/delegations.controller';
import { DelegationsService } from '../delegations/delegations.service';
import {
  PetitionUnitsFixture,
  type Who,
} from '../petitions/testing/petition-units.fixture';
import { ProposalsController } from '../proposals/proposals.controller';
import { ProposalsService } from '../proposals/proposals.service';
import { CaseGraphAccessInterceptor } from '../reports/graph-access/case-graph-access.interceptor';
import {
  CaseGraphAccessService,
  GRAPH_PRISMA,
} from '../reports/graph-access/case-graph-access.service';
import { ReportsExportService } from '../reports/reports-export.service';
import { ReportsController } from '../reports/reports.controller';
import { ReportsService } from '../reports/reports.service';
import { SettingsService } from '../settings/settings.service';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

/**
 * One number for one thing, over HTTP on a REAL PostgreSQL with permissions by team enforced: the badge of the menu and
 * the total of its list (BH-20), the overdue figure of the dashboard and the rows of the overdue screen (BH-41), the
 * day of a deadline on that screen and on the calendar (BH-18); and the two screens that answered 403 to everybody
 * (BH-44).
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const DAY = 86_400_000;
/** Somebody of the unit t7. */
const REPORTER: Who = 't7';
/** 00:00 UTC of the civil day in Vietnam `offset` days from today: how a deadline is stored. */
const vietnamDay = (offset: number) =>
  new Date((Math.floor((Date.now() + 7 * 3_600_000) / DAY) + offset) * DAY);

run('the same number and the same day on every screen, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  const f = new PetitionUnitsFixture();
  let app: INestApplication<App>;
  let extra: EnsuredPermissions;
  const mine = { late: '', today: '', vietnamMidnight: '' };

  beforeAll(async () => {
    await f.open(url!);
    extra = await ensurePermissions(f.scratch, ['read:Calendar']);
    await f.db.rolePermission.createMany({
      data: [f.role.admin].map((roleId) => ({
        roleId,
        permissionId: extra.ids['read:Calendar'],
      })),
      skipDuplicates: true,
    });
    // The permissions were read when the fixture opened, before this one was given.
    await f.refresh();
    const db = f.db as never;
    const childAccess = new CaseChildAccessService(
      db,
      new CaseGovernanceService(db),
    );
    app = await f.http(
      [
        DashboardController,
        ReportsController,
        CalendarController,
        DelegationsController,
        ProposalsController,
      ],
      [
        DashboardService,
        ReportsService,
        CaseGraphAccessService,
        CaseGraphAccessInterceptor,
        {
          provide: GRAPH_PRISMA,
          useFactory: (access: CaseGraphAccessService) => access.wrap(),
          inject: [CaseGraphAccessService],
        },
        { provide: ReportsExportService, useValue: {} },
        {
          provide: SettingsService,
          useValue: new SettingsService(db, f.audit),
        },
        {
          provide: CalendarService,
          useFactory: (graph: never) =>
            new CalendarService(graph, {
              expandOccurrences: () => [],
            } as never),
          inject: [GRAPH_PRISMA],
        },
        {
          provide: DelegationsService,
          useValue: new DelegationsService(
            db,
            f.audit,
            childAccess,
            {} as never,
            {} as never,
          ),
        },
        {
          provide: ProposalsService,
          useValue: new ProposalsService(db, f.audit, childAccess, {} as never),
        },
      ],
    );
    // Dated now, so that the default period of the lists (this month, by the clock of the machine) holds them. Not
    // `vietnamDay(0)`: on a CI machine in UTC that is next month from 00:00 to 07:00 on the 1st in Vietnam.
    const petition = (data: Record<string, unknown>) =>
      f.petition({ ngayDeXuat: new Date(), ...data });
    mine.late = await petition({ deadline: vietnamDay(-1) });
    mine.today = await petition({ deadline: vietnamDay(0) });
    mine.vietnamMidnight = await petition({
      deadline: new Date(vietnamDay(-3).getTime() - 7 * 3_600_000),
    });
    // Finished and suspended petitions: in the list and in the badge, never overdue.
    for (const status of [
      'DA_GIAI_QUYET',
      'DA_LUU_DON',
      'DA_CHUYEN_DON_VI',
      'TAM_DINH_CHI',
    ])
      await petition({ status, deadline: vietnamDay(-10) });
  });
  afterAll(async () => {
    const users = { in: Object.values(f.user) };
    await f.db.delegation.deleteMany({ where: { createdById: users } });
    await f.db.proposal.deleteMany({ where: { createdById: users } });
    await f.close();
  });

  const get = async (path: string, who: Who) => {
    const answer = await request(app.getHttpServer())
      .get(path)
      .set('x-user', who);
    expect([
      path,
      who,
      answer.status,
      answer.status === 200 ? '' : answer.body,
    ]).toEqual([path, who, 200, '']);
    return answer.body as {
      data: never;
      total: number;
    };
  };
  interface Overdue {
    id: string;
    daysOverdue: number;
    dueDate: string;
  }

  it.each<Who>(['desk', 'admin'])(
    'BH-20: the badge of petitions is the total of the list of %s',
    async (who) => {
      const badge = (await get('/dashboard/badge-counts', who)).data as {
        petitions: number;
      };
      const list = await f.petitions.getList({}, await f.scopeOf(who));
      expect(badge.petitions).toBe(list.total);
      if (who === 'desk') expect(list.total).toBe(7);
    },
  );

  it.each<Who>(['desk', 'admin'])(
    'BH-41: the overdue figure of the dashboard and of the menu is the rows of the screen, for %s',
    async (who) => {
      const screen = await get('/reports/overdue', who);
      const stats = (await get('/dashboard/stats', who)).data as {
        overdueRecords: number;
      };
      const badge = (await get('/dashboard/badge-counts', who)).data as {
        overdueRecords: number;
      };
      expect([stats.overdueRecords, badge.overdueRecords]).toEqual([
        screen.total,
        screen.total,
      ]);
      if (who === 'desk') expect(screen.total).toBe(2);
    },
  );

  it('BH-25: what waits for a report of my unit: given to it, not finished, nothing reported; the same rows in the list', async () => {
    const at = { processingTeamId: f.team.t7, ngayDeXuat: vietnamDay(-400) };
    const waiting = [
      await f.petition(at),
      await f.petition({ ...at, ketQuaXuLyKhac: '' }),
    ];
    await f.petition({ ...at, ketQuaXuLyKhac: 'done' });
    await f.petition({ ...at, status: 'DA_GIAI_QUYET' });
    // Entered for the unit but given to another: that one owes the report.
    await f.petition({
      ...at,
      processingTeamId: f.team.t8,
      createdTeamId: f.team.t7,
    });
    const figure = async (who: Who) =>
      (
        (await get('/dashboard/stats', who)).data as {
          awaitingReport: number | null;
        }
      ).awaitingReport;
    const list = await f.petitions.getList(
      { reported: 'WAITING' },
      await f.scopeOf(REPORTER),
    );
    expect(list.data.map((p) => p.id).sort()).toEqual([...waiting].sort());
    expect(await figure(REPORTER)).toBe(2);
    // An administrator belongs to no unit in this sense: no figure, not a zero.
    expect(await figure('admin')).toBeNull();
  });

  it('BH-61: a petition moved from one unit to another waits for the new one, whatever the earlier one reported', async () => {
    const before = await f.petitions.getList(
      { reported: 'WAITING' },
      await f.scopeOf(REPORTER),
    );
    const at = {
      processingTeamId: f.team.t7,
      ngayDeXuat: vietnamDay(-400),
      ketQuaXuLyKhac: 'text',
    };
    const entry = (
      petitionId: string,
      seq: number,
      enteredTeamId: string | null,
    ) =>
      f.db.petitionResultEntry.create({
        data: {
          petitionId,
          seq,
          content: 'text',
          source: enteredTeamId ? 'POPUP' : 'LEGACY',
          enteredTeamId,
        },
      });
    const moved = await f.petition(at);
    await entry(moved, 1, f.team.t8);
    const answered = await f.petition(at);
    await entry(answered, 1, f.team.t8);
    await entry(answered, 2, f.team.t7);
    // From before the history: nobody knows who reported, so nobody is asked again.
    const old = await f.petition(at);
    await entry(old, 1, null);
    const finished = await f.petition({ ...at, status: 'DA_GIAI_QUYET' });
    await entry(finished, 1, f.team.t8);

    const list = await f.petitions.getList(
      { reported: 'WAITING' },
      await f.scopeOf(REPORTER),
    );
    const added = list.data
      .map((p) => p.id)
      .filter((id) => !before.data.some((p) => p.id === id));
    expect(added).toEqual([moved]);
    const stats = (await get('/dashboard/stats', REPORTER)).data as {
      awaitingReport: number;
    };
    expect(stats.awaitingReport).toBe(list.total);
  });

  it('BH-149: what a merged-away unit reported is not asked of the unit that took it over; an undone merge does not count', async () => {
    const at = {
      processingTeamId: f.team.t7,
      ngayDeXuat: vietnamDay(-400),
      ketQuaXuLyKhac: 'text',
    };
    const id = await f.petition(at);
    await f.db.petitionResultEntry.create({
      data: {
        petitionId: id,
        seq: 1,
        content: 'text',
        source: 'POPUP',
        enteredTeamId: f.team.d1,
      },
    });
    const waits = async () =>
      (
        await f.petitions.getList(
          { reported: 'WAITING' },
          await f.scopeOf(REPORTER),
        )
      ).data.some((p) => p.id === id);
    expect(await waits()).toBe(true);
    // d1 went into t8, and t8 into t7.
    const merge = (sourceTeamId: string, targetTeamId: string) =>
      f.db.teamMergeOperation.create({
        data: {
          sourceTeamId,
          sourceName: f.tag,
          targetTeamId,
          targetName: f.tag,
          sourcePreviousStatus: 'ACTIVE',
          mergedById: f.user.admin,
          summary: {},
        },
      });
    const made = [
      await merge(f.team.d1, f.team.t8),
      await merge(f.team.t8, f.team.t7),
    ];
    try {
      expect(await waits()).toBe(false);
      await f.db.teamMergeOperation.update({
        where: { id: made[1].id },
        data: { status: 'UNDONE' },
      });
      expect(await waits()).toBe(true);
    } finally {
      await f.db.teamMergeOperation.deleteMany({
        where: { id: { in: made.map((m) => m.id) } },
      });
    }
  });

  it('somebody of no unit owes nothing, in the list as in the figure', async () => {
    const scope = await f.scopeOf(REPORTER);
    const nobody = {
      ...scope!,
      precise: { ...scope!.precise!, userId: `${f.tag}-nobody` },
    };
    const list = await f.petitions.getList({ reported: 'WAITING' }, nobody);
    expect(list.total).toBe(0);
  });

  it('BH-18: late from the day after, by whole days, and on the same day in the calendar and in the filter of the list', async () => {
    const rows = (await get('/reports/overdue', 'desk')).data as Overdue[];
    expect(
      Object.fromEntries(rows.map((row) => [row.id, row.daysOverdue])),
    ).toEqual({ [mine.late]: 1, [mine.vietnamMidnight]: 3 });

    const filtered = await f.petitions.getList(
      { overdue: true },
      await f.scopeOf('desk'),
    );
    const ids = filtered.data.map((row: { id: string }) => row.id);
    expect(ids).toEqual(
      expect.arrayContaining([mine.late, mine.vietnamMidnight]),
    );
    expect(ids).not.toContain(mine.today);

    const day = vietnamDay(-3).toISOString().slice(0, 10);
    const [year, month] = day.split('-').map(Number);
    const events = (
      await get(`/calendar/events?year=${year}&month=${month}`, 'admin')
    ).data as { petitionId?: string; date: string }[];
    expect(
      events.find((event) => event.petitionId === mine.vietnamMidnight)?.date,
    ).toBe(day);
  });

  it('BH-44: the lists and the cards of delegations and proposals answer, each within the reach of the reader', async () => {
    for (const who of ['desk', 't7'] as const) {
      await f.db.delegation.create({
        data: {
          delegationNumber: `${f.tag}-${who}`,
          delegationDate: vietnamDay(0),
          receivingUnit: 'Unit',
          content: 'Content',
          createdById: f.user[who],
        },
      });
      await f.db.proposal.create({
        data: {
          proposalNumber: `${f.tag}-${who}`,
          content: 'Content',
          unit: 'Unit',
          createdById: f.user[who],
        } as never,
      });
    }
    for (const path of ['/delegations', '/proposals']) {
      for (const who of ['admin', 'desk'] as const) {
        const list = await get(path, who);
        const stats = await get(`${path}/stats`, who);
        expect(stats.total).toBe(list.total);
        expect(stats.total).toBeGreaterThanOrEqual(1);
      }
      expect((await get(`${path}/stats`, 'desk')).total).toBeLessThan(
        (await get(`${path}/stats`, 'admin')).total,
      );
    }
  });
});
