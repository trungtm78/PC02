import { randomUUID } from 'node:crypto';
import * as ExcelJS from 'exceljs';
import { PrismaClient, type Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { AuditService } from '../audit/audit.service';
import { AuthzService } from '../authz/authz.service';
import { AuthzScopeService } from '../authz/authz-scope.service';
import { setEnforcement } from '../authz/enforcement';
import type { DataScope } from '../auth/services/unit-scope.service';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import { installTriggerSection } from '../common/testing/install-trigger-section';
import { thuMucMigrationTimKiemMoiNhat } from '../common/tim-kiem/sinh/tep-sinh';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { takeTurnOnSharedRow } from '../common/testing/shared-row-turn';
import type { NotificationSseService } from '../notifications/notification-sse.service';
import type { PrismaService } from '../prisma/prisma.service';
import { StayAlertDispatchService } from './stay-alerts/stay-alert.dispatch';
import { StayEntryCommandService } from './stay-entry-command.service';
import {
  StayEntryQueryService,
  type StayListQuery,
} from './stay-entry-query.service';
import { StayImportConfirmService } from './stay-import/stay-import.confirm';
import {
  StayImportPreviewService,
  type StayImportPreviewResult,
} from './stay-import/stay-import.preview';
import {
  FIRST_DATA_ROW,
  columnsOf,
  sheetLayoutNamed,
  type ColumnKey,
} from './stay-import/sheet-layout';
import { STAY_IMPORT_CHOICE } from './stay-import/stay-import.codes';
import { buildImportTemplate } from './stay-import/template';

/**
 * NF-02 / AC-85, AC-86, AC-87 (Task 104): what the registers cost at the size they are meant for, ON REAL POSTGRESQL.
 *
 * The ceilings are the SPEC's, not what the code happens to do:
 *   - 50 calls of the list (page of 20, filtered and searched) and 50 of the cards over 5,000 entries: the third
 *     slowest call (the p95 of 50) is at most 1,000 ms;
 *   - the preview of a file of 2,000 rows takes at most 20 s, its confirmation at most 30 s, with the 5,000 entries
 *     already in the register (the duplicates are looked up against them);
 *   - the bell calculator over 5,000 entries takes at most 60 s, and two runs at the same moment, each on a connection
 *     pool of its own as two processes are, never tell a person twice.
 *
 * The numbers are printed as `[stay-perf] {json}` lines: they are the evidence the plan asks for (docs/evidence-report.md).
 * `STAY_PERF_FAULT_MS` adds that many milliseconds inside every timed call: with 1,100 the suite MUST be red (the proof
 * that the ceilings can fail; the run is in the report of the task).
 *
 * The list is measured at the service, not over HTTP: `tools/uat-so-tdc/do-hieu-nang.cjs` measures the same calls over
 * the real HTTP API. Entries here are not linked to a case or an incident (the case mask has nothing to look up), which
 * the HTTP set (SPEC 7.3 mix) does.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

/** The SPEC's ceilings. */
const CEILING = {
  listP95Ms: 1000,
  previewSeconds: 20,
  confirmSeconds: 30,
  alertSeconds: 60,
} as const;

const SEEDED_ENTRIES = 5000;
const CALLS = 50;
const FAULT_MS = Number(process.env.STAY_PERF_FAULT_MS ?? 0);

/** The third slowest of the calls: the p95 of 50 (the SPEC's "lần chậm thứ ba"). */
function thirdSlowest(durationsMs: readonly number[]): number {
  if (durationsMs.length < 3) throw new Error('need at least 3 calls');
  return [...durationsMs].sort((a, b) => a - b)[durationsMs.length - 3];
}

describe('thirdSlowest', () => {
  it('is the 48th of 50 sorted calls, not the slowest and not the median', () => {
    const calls = Array.from({ length: 50 }, (_, i) => i + 1);
    expect(thirdSlowest(calls)).toBe(48);
    expect(thirdSlowest([...calls].reverse())).toBe(48);
  });

  it('a series with three slow calls is judged by the third of them', () => {
    const calls = [...Array.from({ length: 47 }, () => 100), 5000, 6000, 7000];
    expect(thirdSlowest(calls)).toBe(5000);
  });

  it('two slow calls out of 50 do not fail a ceiling that allows 5 % (the p95 of 50 is the third slowest)', () => {
    const calls = [...Array.from({ length: 48 }, () => 100), 5000, 6000];
    expect(thirdSlowest(calls)).toBe(100);
  });
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const DAY = 86_400_000;

/** The Vietnamese day of an instant, as a date at midnight UTC (the calendar day the columns hold). */
const vnDay = (at: Date) => {
  const shifted = new Date(at.getTime() + 7 * 3_600_000);
  return new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
    ),
  );
};
const TODAY = vnDay(new Date());
const dayOffset = (offset: number) => new Date(TODAY.getTime() + offset * DAY);

/** Phrases of the contents: each one is on one 40th of the entries, with and without accents. */
const PHRASES = [
  'lừa đảo chiếm đoạt tài sản',
  'cố ý gây thương tích',
  'trộm cắp tài sản',
  'tham ô tài sản',
  'đánh bạc',
  'buôn bán hàng cấm',
  'vi phạm quy định về an toàn giao thông',
  'làm giả con dấu tài liệu của cơ quan tổ chức',
  'lạm dụng tín nhiệm chiếm đoạt tài sản',
  'cướp giật tài sản',
  'tàng trữ trái phép chất ma túy',
  'hủy hoại tài sản',
  'giết người',
  'hiếp dâm',
  'cưỡng đoạt tài sản',
  'sử dụng trái phép tài sản',
  'vi phạm quy định về quản lý đất đai',
  'gây rối trật tự công cộng',
  'chống người thi hành công vụ',
  'đưa hối lộ',
  'nhận hối lộ',
  'lợi dụng chức vụ quyền hạn',
  'làm giả giấy tờ',
  'mua bán trái phép hóa đơn',
  'trốn thuế',
  'in lậu tem phiếu',
  'vận chuyển trái phép pháo nổ',
  'xâm phạm chỗ ở của người khác',
  'vu khống',
  'làm nhục người khác',
  'ngược đãi hành hạ người khác',
  'cho vay lãi nặng',
  'rửa tiền',
  'phá thai trái phép',
  'tổ chức đua xe trái phép',
  'xâm phạm bí mật thư tín',
  'đào tẩu',
  'gây ô nhiễm môi trường',
  'khai thác khoáng sản trái phép',
  'thiếu trách nhiệm gây hậu quả nghiêm trọng',
];
const FILLER =
  ' Theo nội dung vụ việc, đối tượng đã thực hiện hành vi tại địa bàn, cơ quan điều tra đã xác minh nhưng chưa đủ căn cứ ' +
  'khởi tố hoặc chưa xác định được đối tượng; tài liệu đã được lưu hồ sơ để tiếp tục theo dõi và rà soát định kỳ.';

const REGISTER_MIX = [
  { register: 'SUSPENSION', recordKind: 'INCIDENT', count: 3200 },
  { register: 'SUSPENSION', recordKind: 'CASE', count: 1400 },
  { register: 'DISCONTINUATION', recordKind: 'CASE', count: 400 },
] as const;
const STATUSES = [
  'ACTIVE',
  'ACTIVE',
  'ACTIVE',
  'ACTIVE',
  'ACTIVE',
  'ACTIVE',
  'ACTIVE',
  'ACTIVE',
  'RESTORED',
  'EXPIRED',
] as const;
const SEVERITIES = [
  'IT_NGHIEM_TRONG',
  'NGHIEM_TRONG',
  'RAT_NGHIEM_TRONG',
  'DAC_BIET_NGHIEM_TRONG',
] as const;
const PERIODS = ['MONTH', 'HALF_YEAR', 'YEAR'] as const;

/** Days from today to the end of the limitation of the n-th entry: a spread over every level, and 5 % with none. */
function limitationOffset(n: number): number | null {
  const slot = n % 20;
  if (slot === 0) return null;
  if (slot <= 3) return -(1 + ((n * 7) % 400)); // expired
  if (slot <= 5) return (n * 3) % 90; // red (within 3 months)
  if (slot <= 7) return 91 + ((n * 5) % 90); // yellow
  if (slot <= 9) return 182 + ((n * 11) % 180); // green
  return 366 + ((n * 13) % 1800); // none
}

type Cells = Partial<Record<ColumnKey, ExcelJS.CellValue>>;

/** The template with `rows` written into `sheet` from the first data row, each cell under the column of its key. */
async function fileWith(sheet: string, rows: Cells[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load((await buildImportTemplate()) as never);
  const worksheet = workbook.getWorksheet(sheet)!;
  const columns = columnsOf(sheetLayoutNamed(sheet)!);
  rows.forEach((row, i) => {
    for (const column of columns) {
      const value = row[column.key];
      if (value !== undefined)
        worksheet.getCell(FIRST_DATA_ROW + i, column.index).value = value;
    }
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

run(
  'the registers at 5,000 entries (NF-02, AC-85, AC-86, AC-87), on PostgreSQL',
  () => {
    jest.setTimeout(900_000);
    let scratch: ScratchDatabase;
    let db: PrismaClient;
    let authz: AuthzService;
    let scopes: AuthzScopeService;
    let queries: StayEntryQueryService;
    const tag = `sperf-${randomUUID().slice(0, 8)}`;
    const id: Record<string, string> = {};
    const createdCrimes: string[] = [];
    const results: Record<string, unknown>[] = [];
    const teamName = (t: string) => `${tag} Tổ công tác Số ${t}`;
    const TEAMS = ['T1', 'T2', 'T3', 'T4'] as const;
    const extraClients: PrismaClient[] = [];

    /** The real client, except that the mode row says ENFORCE (the scratch database is not written for it). */
    const enforced = (client: PrismaClient): PrismaClient =>
      new Proxy(client, {
        get(target, property, receiver) {
          if (property !== 'systemSetting')
            return Reflect.get(target, property, receiver) as unknown;
          return new Proxy(target.systemSetting, {
            get(setting, method, settingReceiver) {
              if (method !== 'findUnique')
                return Reflect.get(setting, method, settingReceiver) as unknown;
              return (args: { where: { key: string } }) =>
                args.where.key === SETTINGS_KEY.QUYEN_THEO_TO_CHE_DO
                  ? Promise.resolve({ key: args.where.key, value: 'ENFORCE' })
                  : setting.findUnique(args as never);
            },
          });
        },
      });

    const report = (label: string, values: Record<string, unknown>) => {
      const line = { label, ...values };
      results.push(line);
      console.info(`[stay-perf] ${JSON.stringify(line)}`);
    };

    /** `CALLS` sequential calls, each timed (the fault, when seeded, is inside the timed part). */
    const measure = async (
      label: string,
      call: (k: number) => Promise<unknown>,
    ) => {
      const durations: number[] = [];
      for (let k = 0; k < CALLS; k += 1) {
        const started = performance.now();
        if (FAULT_MS) await sleep(FAULT_MS);
        await call(k);
        durations.push(performance.now() - started);
      }
      const sorted = [...durations].sort((a, b) => a - b);
      const p95 = thirdSlowest(durations);
      report(label, {
        calls: CALLS,
        p50Ms: Math.round(sorted[Math.floor(CALLS / 2)]),
        p95Ms: Math.round(p95),
        maxMs: Math.round(sorted[CALLS - 1]),
        ceilingMs: CEILING.listP95Ms,
      });
      return p95;
    };

    // ── what the seeded set holds, counted in memory for the expected values ───────────────────────────────────────
    const seeded: {
      n: number;
      register: 'SUSPENSION' | 'DISCONTINUATION';
      recordKind: 'INCIDENT' | 'CASE';
      status: string;
      team: (typeof TEAMS)[number];
      severity: string;
      phrase: number;
      archived: boolean;
    }[] = [];

    beforeAll(async () => {
      scratch = await openScratchDatabase(url!);
      db = scratch.db;
      await takeTurnOnSharedRow(scratch.pg, 'stay-settings');
      await installTriggerSection(
        scratch.pg,
        '20261114100000_authz_foundation',
        'authz_bump',
      );
      // The search over every column reads shadow columns that these triggers fill: a scratch schema built by
      // `prisma db push` (the CI gate's) has none until a spec installs them.
      await installTriggerSection(
        scratch.pg,
        thuMucMigrationTimKiemMoiNhat() as string,
        'pc02_dat_tim_kiem_stay_entries',
        '',
      );

      const perm: Record<string, string> = {};
      for (const [action, subject] of [
        ['read', 'SuspensionEntry'],
        ['read', 'DiscontinuationEntry'],
        ['write', 'SuspensionEntry'],
        ['edit', 'SuspensionEntry'],
        ['import', 'SuspensionEntry'],
        ['write', 'DiscontinuationEntry'],
        ['edit', 'DiscontinuationEntry'],
        ['import', 'DiscontinuationEntry'],
        ['read', 'Case'],
        ['read', 'Incident'],
      ] as const) {
        perm[`${action}:${subject}`] = (
          await db.permission.upsert({
            where: { action_subject: { action, subject } },
            update: {},
            create: { action, subject },
          })
        ).id;
      }
      id.role = (await db.role.create({ data: { name: `${tag}-role` } })).id;
      // The importer holds its permissions through its role, as in the import suites.
      id.importRole = (
        await db.role.create({ data: { name: `${tag}-importer` } })
      ).id;
      for (const key of Object.keys(perm).filter((k) => !k.startsWith('read:')))
        await db.rolePermission.create({
          data: { roleId: id.importRole, permissionId: perm[key] },
        });
      for (const key of [
        'read:SuspensionEntry',
        'read:DiscontinuationEntry',
        'read:Case',
        'read:Incident',
      ])
        await db.rolePermission.create({
          data: { roleId: id.importRole, permissionId: perm[key] },
        });
      const user = async (name: string, roleId = id.role) => {
        id[name] = (
          await db.user.create({
            data: {
              username: `${tag}-${name}`,
              passwordHash: 'x',
              roleId,
              isActive: true,
            },
          })
        ).id;
      };
      for (const team of TEAMS)
        id[team] = (
          await db.team.create({
            data: { code: `${tag}-${team}`, name: teamName(team.slice(1)) },
          })
        ).id;
      await user('admin');
      await user('importer', id.importRole);
      for (const team of TEAMS) {
        await user(`leader${team}`);
        for (const k of [1, 2, 3]) await user(`officer${team}${k}`);
        await db.userTeam.createMany({
          data: [
            { userId: id[`leader${team}`], teamId: id[team], isLeader: true },
            ...[1, 2, 3].map((k) => ({
              userId: id[`officer${team}${k}`],
              teamId: id[team],
            })),
          ],
        });
      }
      for (const team of ['T1', 'T2'])
        await db.userTeam.create({
          data: { userId: id.importer, teamId: id[team] },
        });
      const grant = (who: string, key: string, reach: string) =>
        db.userPermissionOverride.create({
          data: {
            userId: id[who],
            permissionId: perm[key],
            effect: 'GRANT',
            reach: reach as never,
            reason: `${tag} spec`,
          },
        });
      for (const key of ['read:SuspensionEntry', 'read:DiscontinuationEntry'])
        await grant('admin', key, 'ALL');
      for (const team of TEAMS) {
        await grant(`leader${team}`, 'read:SuspensionEntry', 'TEAM');
        await grant(`leader${team}`, 'read:DiscontinuationEntry', 'TEAM');
        for (const k of [1, 2, 3])
          await grant(`officer${team}${k}`, 'read:SuspensionEntry', 'OWN');
      }

      // The 5,000 entries: the mix of SPEC 7.3 scaled (3,200 / 1,400 / 400), every level, statuses, 4 teams.
      let n = 0;
      const rows: Prisma.StayEntryCreateManyInput[] = [];
      const accused: Prisma.StayEntryAccusedCreateManyInput[] = [];
      const reviews: Prisma.StayEntryReviewCreateManyInput[] = [];
      for (const { register, recordKind, count } of REGISTER_MIX) {
        for (let k = 0; k < count; k += 1) {
          n += 1;
          const team = TEAMS[n % 4];
          const status = STATUSES[n % STATUSES.length];
          const phrase = n % PHRASES.length;
          const archived = n % 20 === 7;
          const entryId = `${tag}-e${n}`;
          const offset = limitationOffset(n);
          // 100 entries that an import file will repeat (same kind, number, date and custody team: BR-15).
          const dup =
            n <= 400 &&
            register === 'SUSPENSION' &&
            recordKind === 'INCIDENT' &&
            team === 'T1';
          seeded.push({
            n,
            register,
            recordKind,
            status,
            team,
            severity: SEVERITIES[n % 4],
            phrase,
            archived,
          });
          rows.push({
            id: entryId,
            code: `${tag}-${register === 'SUSPENSION' ? 'TDC' : 'DC'}-${String(n).padStart(5, '0')}`,
            register,
            recordKind,
            source: 'MANUAL',
            status,
            endedAt: status === 'ACTIVE' ? null : dayOffset(-30),
            archivedAt: archived ? dayOffset(-5) : null,
            content: `${tag} ${PHRASES[phrase]}.${FILLER.repeat(1 + (n % 4))}`,
            crimeAbbreviation: `Điều ${100 + (n % 60)}`,
            severity: SEVERITIES[n % 4],
            receivedOn: dayOffset(-(400 + (n % 300))),
            occurredOn: dayOffset(-(500 + (n % 300))),
            decisionNumber: dup ? `${tag}-DUP-${n}/QĐ` : `${tag}-${n}/QĐ`,
            decisionDate: dup
              ? new Date('2026-03-03T00:00:00.000Z')
              : dayOffset(-(10 + (n % 600))),
            legalBasisClause: `điểm a khoản ${1 + (n % 3)} Điều 229`,
            limitationEndsOn: offset === null ? null : dayOffset(offset),
            limitationMode: offset === null ? 'NOT_APPLICABLE' : 'MANUAL',
            assignedTeamId: id[team],
            custodyOfficerId: id[`officer${team}${1 + (n % 3)}`],
            note: n % 5 === 0 ? `${PHRASES[(n + 3) % 40]} (ghi chú)` : null,
          });
          if (n % 2 === 0)
            for (let a = 0; a <= n % 3; a += 1)
              accused.push({
                id: `${tag}-a${n}-${a}`,
                entryId,
                fullName: `Nguyễn Văn ${['An', 'Bình', 'Cường', 'Dũng'][(n + a) % 4]} ${n}`,
                birthYear: 1970 + ((n + a) % 40),
                position: a + 1,
              });
          if (register === 'SUSPENSION' && status === 'ACTIVE' && n % 5 < 2)
            for (let r = 0; r <= n % 3; r += 1)
              reviews.push({
                id: `${tag}-r${n}-${r}`,
                entryId,
                reviewedOn: dayOffset(-(20 + r * 200 + (n % 150))),
                period: PERIODS[(n + r) % 3],
                content: `${tag} rà soát ${r}`,
                createdById: id.admin,
              });
        }
      }
      for (let from = 0; from < rows.length; from += 500)
        await db.stayEntry.createMany({ data: rows.slice(from, from + 500) });
      for (let from = 0; from < accused.length; from += 500)
        await db.stayEntryAccused.createMany({
          data: accused.slice(from, from + 500),
        });
      for (let from = 0; from < reviews.length; from += 500)
        await db.stayEntryReview.createMany({
          data: reviews.slice(from, from + 500),
        });
      // The cost model of the planner is read from fresh statistics, as on a database that has been vacuumed.
      await scratch.pg.query('ANALYZE stay_entries');
      await scratch.pg.query('ANALYZE stay_entry_accused');
      await scratch.pg.query('ANALYZE stay_entry_reviews');

      for (const article of [142, 173]) {
        const code = `D${article}`;
        const found = await db.crime.findUnique({ where: { code } });
        if (found) continue;
        createdCrimes.push(
          (
            await db.crime.create({
              data: {
                code,
                name: `${tag} Điều ${article}`,
                articleNo: article,
                chapter: 'XVI',
              },
            })
          ).id,
        );
      }

      AuthzService.enforceAvailable = true;
      authz = new AuthzService(enforced(db) as never);
      scopes = new AuthzScopeService(authz);
      // Bootstrap, not one refresh: the configuration in memory is trusted for 60 s unless it keeps being refreshed.
      await authz.onApplicationBootstrap();
      scopes.onApplicationBootstrap();
      queries = new StayEntryQueryService(db as unknown as PrismaService);
    });

    afterAll(async () => {
      scopes?.onModuleDestroy();
      setEnforcement(null);
      AuthzService.enforceAvailable = false;
      authz?.onModuleDestroy();
      for (const client of extraClients) await client.$disconnect();
      if (!scratch) return;
      try {
        console.info(`[stay-perf] ${JSON.stringify({ summary: results })}`);
        const userIds = (
          await db.user.findMany({
            where: { username: { startsWith: tag } },
            select: { id: true },
          })
        ).map((u) => u.id);
        const entryIds = (
          await db.stayEntry.findMany({
            where: {
              OR: [
                { code: { startsWith: tag } },
                { content: { contains: tag } },
              ],
            },
            select: { id: true },
          })
        ).map((e) => e.id);
        await db.notification.deleteMany({
          where: { userId: { in: userIds } },
        });
        await db.stayImportBatchRow.deleteMany({
          where: {
            OR: [
              { entryId: { in: entryIds } },
              { batch: { createdById: { in: userIds } } },
            ],
          },
        });
        await db.auditLog.deleteMany({ where: { userId: { in: userIds } } });
        await db.stayEntry.deleteMany({ where: { id: { in: entryIds } } });
        await db.stayImportBatch.deleteMany({
          where: { createdById: { in: userIds } },
        });
        await db.stayImportPreview.deleteMany({
          where: { createdById: { in: userIds } },
        });
        await db.crime.deleteMany({ where: { id: { in: createdCrimes } } });
        await db.userPermissionOverride.deleteMany({
          where: { reason: `${tag} spec` },
        });
        await db.userTeam.deleteMany({ where: { userId: { in: userIds } } });
        await db.team.deleteMany({ where: { code: { startsWith: tag } } });
        await db.user.deleteMany({ where: { id: { in: userIds } } });
        await db.rolePermission.deleteMany({
          where: { role: { name: { startsWith: tag } } },
        });
        await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      } finally {
        await scratch.close();
      }
    });

    it('holds 5,000 entries of the three kinds before anything is measured', async () => {
      expect(seeded).toHaveLength(SEEDED_ENTRIES);
      expect(
        await db.stayEntry.count({ where: { code: { startsWith: tag } } }),
      ).toBe(SEEDED_ENTRIES);
      expect(
        await db.stayEntry.count({
          where: { code: { startsWith: tag }, register: 'DISCONTINUATION' },
        }),
      ).toBe(400);
    });

    /** The shapes of the list and of the cards: the filters and searches of AC-03, AC-04, AC-06, rotated over the calls. */
    const SEARCHED = PHRASES.indexOf('vi phạm quy định về an toàn giao thông');
    const shapes = (register: 'SUSPENSION' | 'DISCONTINUATION') => {
      const base = {
        register,
        recordKind: register === 'SUSPENSION' ? 'INCIDENT' : 'CASE',
      } as const;
      const list: ((k: number) => StayListQuery)[] = [
        (k) => ({ ...base, page: 1 + k * 2 }),
        (k) => ({
          ...base,
          status: ['ACTIVE'] as const,
          ...(register === 'SUSPENSION'
            ? { alertLevel: ['RED', 'EXPIRED'] as const }
            : { limitationState: ['EXPIRED'] as const }),
          page: 1 + (k % 5),
        }),
        (k) => ({
          ...base,
          assignedTeamId: [id[TEAMS[k % 4]]],
          severity: ['NGHIEM_TRONG', 'RAT_NGHIEM_TRONG'] as const,
          sortBy: 'decisionDate',
          sortOrder: 'desc',
        }),
        (k) => ({ ...base, tk: [`*~an toan giao thong`], page: 1 + (k % 3) }),
        (k) => ({
          ...base,
          tk: [`noiDung~lua dao`, `soQuyetDinh~${tag.toLowerCase()}`],
          page: 1 + (k % 4),
        }),
        (k) => ({
          ...base,
          sortBy: 'limitationEndsOn',
          sortOrder: k % 2 ? 'asc' : 'desc',
          page: 3 + k,
        }),
        () => ({
          ...base,
          ...(register === 'SUSPENSION' ? { reviewOverdue: true } : {}),
          linked: false,
        }),
        (k) => ({
          ...base,
          decisionDateFrom: '2025-06-01',
          decisionDateTo: '2026-06-30',
          limitationEndsFrom: '2026-12-01',
          page: 1 + (k % 6),
        }),
        (k) => ({
          ...base,
          tk: [`*~nguyen van binh`],
          archived: k % 3 === 0,
        }),
        (k) => ({
          ...base,
          ...(register === 'SUSPENSION'
            ? { lastReviewPeriod: ['MONTH'] as const }
            : {}),
          missingInfo: false,
          page: 1 + (k % 3),
        }),
      ];
      return list;
    };

    /** The expected counts, from what the seed wrote and the SPEC's meaning of the filter (not from the service). */
    const live = (s: (typeof seeded)[number]) => !s.archived;
    const expectedOf = (
      pick: (s: (typeof seeded)[number]) => boolean,
    ): number => seeded.filter(pick).length;

    describe('the list: 50 calls, page of 20, filtered and searched (AC-85)', () => {
      it('answers what the filters and the search say, so the calls measured are not empty ones', async () => {
        const admin = { id: id.admin };
        const base = {
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
        } as const;
        const incidents = (s: (typeof seeded)[number]) =>
          s.register === 'SUSPENSION' && s.recordKind === 'INCIDENT';

        const everything = await queries.list(admin, base);
        // The default tab: ACTIVE entries that are not archived.
        expect(everything.total).toBe(
          expectedOf((s) => incidents(s) && s.status === 'ACTIVE' && live(s)),
        );
        expect(everything.items).toHaveLength(20);

        const byTeam = await queries.list(admin, {
          ...base,
          assignedTeamId: [id.T2],
        });
        expect(byTeam.total).toBe(
          expectedOf(
            (s) =>
              incidents(s) &&
              s.status === 'ACTIVE' &&
              live(s) &&
              s.team === 'T2',
          ),
        );

        // "an toan giao thong" typed without accents finds the content with them, in any column ("*").
        const searched = await queries.list(admin, {
          ...base,
          tk: ['*~an toan giao thong'],
        });
        expect(searched.total).toBe(
          expectedOf(
            (s) =>
              incidents(s) &&
              s.status === 'ACTIVE' &&
              live(s) &&
              // "Nội dung" holds the phrase; "Ghi chú" holds another one on every fifth entry.
              (s.phrase === SEARCHED ||
                (s.n % 5 === 0 && (s.n + 3) % PHRASES.length === SEARCHED)),
          ),
        );
        expect(searched.total).toBeGreaterThan(0);
      });

      it.each([
        ['a reader of every entry (ALL reach)', 'admin'],
        ['the leader of a team (TEAM reach)', 'leaderT1'],
      ])(
        'p95 of 50 list calls is at most 1,000 ms for %s (AC-85)',
        async (_who, key) => {
          const reader = { id: id[key] };
          const make = shapes('SUSPENSION');
          let rows = 0;
          const p95 = await measure(`list SUSPENSION as ${key}`, async (k) => {
            const page = await queries.list(reader, make[k % make.length](k));
            rows += page.items.length;
          });
          expect(rows).toBeGreaterThan(0);
          expect(p95).toBeLessThanOrEqual(CEILING.listP95Ms);
        },
      );

      it('p95 of 50 list calls of the discontinuation register is at most 1,000 ms (AC-85)', async () => {
        const make = shapes('DISCONTINUATION');
        const p95 = await measure('list DISCONTINUATION as admin', (k) =>
          queries.list({ id: id.admin }, make[k % make.length](k)),
        );
        expect(p95).toBeLessThanOrEqual(CEILING.listP95Ms);
      });
    });

    describe('the cards: 50 calls (AC-85)', () => {
      it('count what the list shows when a card is clicked (AC-04), on the set that is measured', async () => {
        const admin = { id: id.admin };
        const stats = await queries.listStats(admin, {
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
        });
        const cards = Object.fromEntries(
          stats.cards.map((card) => [card.key, card.count]),
        );
        // The cards count the list as it is filtered now: here, the incidents of the suspension register.
        const suspension = (s: (typeof seeded)[number]) =>
          s.register === 'SUSPENSION' && s.recordKind === 'INCIDENT';
        expect(cards.active).toBe(
          expectedOf((s) => suspension(s) && s.status === 'ACTIVE' && live(s)),
        );
        expect(cards.restored).toBe(
          expectedOf(
            (s) => suspension(s) && s.status === 'RESTORED' && live(s),
          ),
        );
        expect(cards.archived).toBe(
          expectedOf((s) => suspension(s) && s.archived),
        );
        expect(stats.recordKinds.INCIDENT).toBe(
          expectedOf((s) => suspension(s) && s.status === 'ACTIVE' && live(s)),
        );
        expect(stats.recordKinds.CASE).toBe(
          expectedOf(
            (s) =>
              s.register === 'SUSPENSION' &&
              s.recordKind === 'CASE' &&
              s.status === 'ACTIVE' &&
              live(s),
          ),
        );
      });

      it.each([
        ['admin', 'SUSPENSION'],
        ['leaderT1', 'SUSPENSION'],
        ['admin', 'DISCONTINUATION'],
      ] as const)(
        'p95 of 50 card calls of %s on the %s register is at most 1,000 ms (AC-85)',
        async (key, register) => {
          const make = shapes(register);
          const p95 = await measure(`cards ${register} as ${key}`, (k) =>
            queries.listStats({ id: id[key] }, make[k % make.length](k)),
          );
          expect(p95).toBeLessThanOrEqual(CEILING.listP95Ms);
        },
      );
    });

    describe('the bell calculator over 5,000 entries (AC-87)', () => {
      const NOW = new Date();
      const sse = {
        notifyUser: () => undefined,
      } as unknown as NotificationSseService;
      const sentNotices = (userIds: string[]) =>
        db.notification.findMany({
          where: {
            userId: { in: userIds },
            type: { in: ['STAY_ALERT_LEVEL', 'STAY_ALERT_DIGEST'] },
          },
          select: { userId: true, type: true, metadata: true },
        });
      const mine = { entry: { code: { startsWith: tag } } } as const;
      const peopleIds = () =>
        Object.entries(id)
          .filter(([key]) => /^(leader|officer)T/.test(key))
          .map(([, value]) => value);
      const forget = async () => {
        await db.stayAlertSent.deleteMany({ where: mine });
        await db.notification.deleteMany({
          where: { userId: { in: peopleIds() } },
        });
        await db.stayEntry.updateMany({
          where: { code: { startsWith: tag } },
          data: { alertGeneration: 0, alertedLevel: 'NONE' },
        });
      };

      it('one run over the 5,000 of the set tells each person what changed, within 60 s (AC-87)', async () => {
        await forget();
        const service = new StayAlertDispatchService(
          db as unknown as PrismaService,
          sse,
        );
        const started = performance.now();
        if (FAULT_MS) await sleep(FAULT_MS * 60);
        const result = await service.run(NOW);
        const seconds = (performance.now() - started) / 1000;
        report('alert run, the set as seeded', {
          entries: SEEDED_ENTRIES,
          seconds: Number(seconds.toFixed(1)),
          ceilingSeconds: CEILING.alertSeconds,
          ...result,
        });
        expect(result.skipped).toBe(false);
        // Every ACTIVE suspension entry with a level is an item: the set has some of every level.
        expect(result.levelChanges).toBeGreaterThan(500);
        expect(result.marks).toBeGreaterThan(500);
        expect(seconds).toBeLessThan(CEILING.alertSeconds);
        // A second run of the day tells nobody again.
        const again = await service.run(NOW);
        expect(again).toMatchObject({ items: 0, marks: 0, notifications: 0 });
      });

      it('the worst case, all 5,000 entries due, is calculated and told within 60 s, and two runs at the same moment tell each person once (AC-87, AC-49)', async () => {
        await forget();
        // Every entry of the set is now an ACTIVE entry of the suspension register that is due: red or expired.
        await db.stayEntry.updateMany({
          where: { code: { startsWith: tag } },
          data: {
            register: 'SUSPENSION',
            status: 'ACTIVE',
            endedAt: null,
            archivedAt: null,
            expiryConfirmed: false,
            limitationMode: 'MANUAL',
            limitationEndsOn: dayOffset(30),
          },
        });
        await db.$executeRaw`UPDATE "stay_entries" SET "limitationEndsOn" = ${dayOffset(-3)}::date WHERE "code" LIKE ${`${tag}%`} AND right("code", 1) IN ('1','3','5','7','9')`;

        // Two runs at the same moment, each with a connection pool of its own, as two server processes are.
        const [one, other] = [1, 2].map(() => {
          const client = new PrismaClient({
            adapter: new PrismaPg({ connectionString: url! }),
          });
          extraClients.push(client);
          return new StayAlertDispatchService(
            client as unknown as PrismaService,
            sse,
          );
        });
        const started = performance.now();
        const both = await Promise.all([one.run(NOW), other.run(NOW)]);
        const seconds = (performance.now() - started) / 1000;
        report('alert run, all 5,000 due, two runs at once', {
          entries: SEEDED_ENTRIES,
          seconds: Number(seconds.toFixed(1)),
          ceilingSeconds: CEILING.alertSeconds,
          runs: both,
        });
        expect(seconds).toBeLessThan(CEILING.alertSeconds);

        const marks = await db.stayAlertSent.findMany({
          where: mine,
          select: {
            entryId: true,
            levelGeneration: true,
            recipientId: true,
            repeatSequence: true,
          },
        });
        // Nobody is told twice: no (entry, generation, person, repeat) twice, and the marks written by the two runs are
        // exactly the marks there are (neither run wrote one the other had).
        const keys = marks.map(
          (m) =>
            `${m.entryId}|${m.levelGeneration}|${m.recipientId}|${m.repeatSequence}`,
        );
        expect(new Set(keys).size).toBe(keys.length);
        expect(both[0].marks + both[1].marks).toBe(marks.length);
        // Every entry of the set was told to its officer and to the leader of its team: 2 marks each.
        expect(marks).toHaveLength(SEEDED_ENTRIES * 2);

        // What each person was told adds up to their marks: no entry is named in two notices.
        const perPerson = new Map<string, number>();
        for (const notice of await sentNotices(peopleIds())) {
          const named =
            notice.type === 'STAY_ALERT_DIGEST'
              ? (notice.metadata as { count: number }).count
              : 1;
          perPerson.set(
            notice.userId,
            (perPerson.get(notice.userId) ?? 0) + named,
          );
        }
        const markedPerPerson = new Map<string, number>();
        for (const mark of marks)
          markedPerPerson.set(
            mark.recipientId,
            (markedPerPerson.get(mark.recipientId) ?? 0) + 1,
          );
        expect(Object.fromEntries(perPerson)).toEqual(
          Object.fromEntries(markedPerPerson),
        );
        // The raised generation is the same whichever run got there first: one level change per entry.
        expect(both[0].levelChanges + both[1].levelChanges).toBe(
          SEEDED_ENTRIES,
        );
      });
    });

    describe('the Excel import against a register that already holds 5,000 entries (AC-86)', () => {
      const NOW = new Date();
      const scope = (): DataScope => ({
        teamIds: [id.T1, id.T2],
        userIds: [],
        writableTeamIds: [id.T1],
        writableUserIds: [],
      });
      let own = 0;
      const row = (over: Cells = {}): Cells => ({
        crimeArticle: 173,
        content: `${tag} import ${(own += 1)}`,
        severity: 'NT',
        decisionNumber: `${tag}-IMP-${own}/QĐ`,
        decisionDate: '04/04/2026',
        custodyTeam: teamName('1'),
        ...over,
      });

      it('previews 2,000 rows within 20 s and confirms them within 30 s, 100 of them repeating decisions already in the register (AC-86, BR-15)', async () => {
        const previews = new StayImportPreviewService(db as never);
        const audit = new AuditService(db as never);
        const confirmation = new StayImportConfirmService(
          db as never,
          new StayEntryCommandService(db as never, audit),
          audit,
        );
        const repeated = (
          await db.stayEntry.findMany({
            where: {
              code: { startsWith: tag },
              decisionNumber: { contains: 'DUP' },
            },
            select: { decisionNumber: true },
            orderBy: { code: 'asc' },
            take: 100,
          })
        ).map((entry) => entry.decisionNumber!);
        expect(repeated).toHaveLength(100);
        const rows = [
          ...repeated.map((number) =>
            row({ decisionNumber: number, decisionDate: '03/03/2026' }),
          ),
          ...Array.from({ length: 2000 - repeated.length }, () => row()),
        ];
        const buffer = await fileWith('Vụ việc TĐC', rows);

        const previewStarted = performance.now();
        if (FAULT_MS) await sleep(FAULT_MS * 20);
        const shown: StayImportPreviewResult = await previews.preview(
          { buffer, fileName: 'so-tam-dinh-chi.xlsx', sheet: 'Vụ việc TĐC' },
          {
            actorId: id.importer,
            scope: scope(),
            importable: ['SUSPENSION', 'DISCONTINUATION'],
            now: NOW,
          },
        );
        const previewSeconds = (performance.now() - previewStarted) / 1000;
        expect(shown.totals.rows).toBe(2000);
        expect(shown.totals.duplicates).toBe(repeated.length);
        expect(shown.totals.blockedRows).toBe(0);

        const choices = shown.rows
          .filter((r) => r.duplicate !== null)
          .map((r) => ({
            rowNumber: r.rowNumber,
            choice: STAY_IMPORT_CHOICE.SKIP,
          }));
        expect(choices).toHaveLength(repeated.length);
        const confirmStarted = performance.now();
        const result = await confirmation.confirm(
          { previewId: shown.previewId, choices },
          { actor: { id: id.importer }, scope: scope(), now: NOW },
        );
        const confirmSeconds = (performance.now() - confirmStarted) / 1000;

        report('import 2,000 rows into 5,000 entries', {
          previewSeconds: Number(previewSeconds.toFixed(1)),
          previewCeiling: CEILING.previewSeconds,
          confirmSeconds: Number(confirmSeconds.toFixed(1)),
          confirmCeiling: CEILING.confirmSeconds,
          duplicates: repeated.length,
          added: result.added,
          skipped: result.skipped,
        });
        expect(result).toMatchObject({
          added: 2000 - repeated.length,
          updated: 0,
          skipped: repeated.length,
        });
        expect(
          await db.stayEntry.count({
            where: { content: { startsWith: `${tag} import` } },
          }),
        ).toBe(2000 - repeated.length);
        expect(previewSeconds).toBeLessThan(CEILING.previewSeconds);
        expect(confirmSeconds).toBeLessThan(CEILING.confirmSeconds);
      });
    });
  },
);
