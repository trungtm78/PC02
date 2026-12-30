// The modules load in the order the application loads them: the register and the case services refer to each other.
import '../app.module';
import {
  type INestApplication,
  RequestMethod,
  ValidationPipe,
} from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ConfigModule } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaClient, type StayEntry } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import type { App } from 'supertest/types';
import * as ExcelJS from 'exceljs';
import {
  starterTemplates,
  STARTER_TEMPLATES,
} from '../authz/admin/starter-templates';
import { AuthzModule } from '../authz/authz.module';
import { AuthzService } from '../authz/authz.service';
import { setEnforcement } from '../authz/enforcement';
import {
  ANY_PERMISSIONS_KEY,
  PERMISSIONS_KEY,
} from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { DataScopeInterceptor } from '../auth/interceptors/data-scope.interceptor';
import { UnitScopeService } from '../auth/services/unit-scope.service';
import { CasesModule } from '../cases/cases.module';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import { dangKyBoLocLoi } from '../common/filters/dang-ky-bo-loc-loi';
import { installTriggerSection } from '../common/testing/install-trigger-section';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { IncidentsModule } from '../incidents/incidents.module';
import { MetricsModule } from '../metrics/metrics.module';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { TeamsService } from '../teams/teams.service';
import { STAY_DIRECTORY_TYPE } from './stay-directory-types';
import { StayRegisterModule } from './stay-register.module';
import {
  removeJwtKeyFiles,
  writeJwtKeyFiles,
} from '../test-support/jwt-key-files';

// AuthService reads the JWT key files when the real container builds, and a CI runner has none.
beforeAll(writeJwtKeyFiles);
afterAll(removeJwtKeyFiles);

/**
 * The whole permission matrix of SPEC section 2, through HTTP, the real guards, the real routes and the real services,
 * on PostgreSQL with permissions by team ENFORCED (Task 94; AC-74, AC-75, AC-76, AC-96, AC-106).
 *
 * THE ORACLE IS THE SPEC, NOT THE CODE. `MATRIX` below is typed by hand from the table of section 2 of
 * `docs/spec/SPEC.md` (one object per row of that table, in its order, columns Cán bộ / Tổ trưởng / Lãnh đạo / Quản trị /
 * Không có quyền); a test reads the table of the SPEC itself and compares it cell by cell with `MATRIX`, so a slip of the
 * hand is red. Nothing in `MATRIX` is read from a decorator, a template or a service. The people are given their rights
 * the way production gives them: the starter templates "Sổ: cán bộ", "Sổ: tổ trưởng" and the leadership template given
 * to teams, and the role ADMIN; the rights to the records (Vụ việc, Vụ án) that the rows "+ sửa được hồ sơ gốc" and
 * "+ quyền tạo hồ sơ" name are given as personal grants.
 *
 *   Có    → the call succeeds (a 2xx the route says) and, for a command, the row of the database is changed;
 *   Không → the call is refused with 403 and the entry is as it was. A person who holds nothing about the registers is
 *           refused at the door of EVERY route (403, before anything is read, so the answer tells nothing of what exists).
 *
 * Completeness: every route of every controller of the module is mapped to a row of the matrix; a route that is not (a
 * new one) turns the suite red, and so does a mapping to a route that no longer exists.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

type Column = 'officer' | 'chief' | 'leadership' | 'admin' | 'nobody';
/** The five columns, and the officer who may not change records (the "+ sửa được hồ sơ gốc" half of a row). */
type Who = Column | 'officerNoRecord';
type Cell = 'Có' | 'Không';
type Register = 'SUSPENSION' | 'DISCONTINUATION';

const COLUMNS: readonly Column[] = [
  'officer',
  'chief',
  'leadership',
  'admin',
  'nobody',
];

/** One row of the table of SPEC section 2: its number in the table, a name for it, its five cells in COLUMNS order. */
const row = (
  number: number,
  name: string,
  cells: readonly [Cell, Cell, Cell, Cell, Cell],
) => ({
  number,
  name,
  cells: Object.fromEntries(
    COLUMNS.map((column, at) => [column, cells[at]]),
  ) as Record<Column, Cell>,
});
const Y = 'Có';
const N = 'Không';

/**
 * SPEC section 2, row by row, in the order of the table. The comment on each row is the SPEC's own wording of its first
 * cells ("Có, mức Chỉ của mình" is a reach, tested apart below).
 */
const MATRIX = {
  // Xem danh sách, chi tiết, lịch sử | read | Có Có Có Có | Không: menu ẩn, route từ chối
  read: row(1, 'Xem danh sách, chi tiết, lịch sử', [Y, Y, Y, Y, N]),
  // Thêm bản ghi nhập tay | write | Có Có Không Có | Không
  write: row(2, 'Thêm bản ghi nhập tay', [Y, Y, N, Y, N]),
  // Sửa bản ghi | edit | Có Có Không Có | Không
  edit: row(3, 'Sửa bản ghi', [Y, Y, N, Y, N]),
  // Xoá bản ghi chưa gắn hồ sơ | delete | Có (Chỉ của mình) Có Không Có | Không
  delete: row(4, 'Xoá bản ghi chưa gắn hồ sơ', [Y, Y, N, Y, N]),
  // Lưu trữ ⇄ Khôi phục lưu trữ | edit | Có Có Không Có | Không
  archive: row(5, 'Lưu trữ, Khôi phục lưu trữ', [Y, Y, N, Y, N]),
  // Nhập Excel | import | Không Có Không Có | Không
  import: row(6, 'Nhập Excel', [N, Y, N, Y, N]),
  // Phục hồi; Ghi nhận hết thời hiệu; Huỷ phục hồi, Huỷ ghi nhận | restore + sửa được hồ sơ gốc | Có Có Không Có | Không
  restore: row(7, 'Phục hồi, ghi nhận hết thời hiệu, huỷ', [Y, Y, N, Y, N]),
  // Phục hồi bằng "Tạo hồ sơ mới" | restore + quyền tạo hồ sơ | Có nếu có quyền tạo, Có nếu có quyền tạo, Không, Có | Không
  restoreNewRecord: row(8, 'Phục hồi bằng "Tạo hồ sơ mới"', [Y, Y, N, Y, N]),
  // Ghi nhận rà soát | recordReview | Có Có Có Có | Không
  recordReview: row(9, 'Ghi nhận rà soát', [Y, Y, Y, Y, N]),
  // Sửa tay thời hiệu, đánh dấu không áp dụng | adjustLimitation | Không Có Không Có | Không
  adjustLimitation: row(10, 'Sửa tay thời hiệu', [N, Y, N, Y, N]),
  // Gắn hồ sơ gốc, gộp; Bỏ gộp | edit + sửa được hồ sơ gốc | Có Có Không Có | Không
  attachMerge: row(11, 'Gắn hồ sơ gốc, gộp, bỏ gộp', [Y, Y, N, Y, N]),
  // Đổi đơn vị lưu giữ hoặc cán bộ quản lý | edit; đơn vị mới trong phạm vi ghi | Có Có Không Có | Không
  changeUnit: row(12, 'Đổi đơn vị lưu giữ hoặc cán bộ', [Y, Y, N, Y, N]),
  // Xem Lịch sử nhập, tải tệp lỗi | import | Không Có Không Có | Không
  importHistory: row(13, 'Xem Lịch sử nhập, tải tệp lỗi', [N, Y, N, Y, N]),
  // "Đóng do đối soát" | chỉ ADMIN | Không Không Không Có | Không
  reconcile: row(14, 'Đóng do đối soát', [N, N, N, Y, N]),
  // Xuất Excel danh sách, xuất "Theo mẫu sổ" | read | Có Có Có Có | Không
  exportList: row(15, 'Xuất Excel danh sách, theo mẫu sổ', [Y, Y, Y, Y, N]),
  // Xuất Excel đầy đủ | exportFull | Không Có Có Có | Không
  exportFull: row(16, 'Xuất Excel đầy đủ', [N, Y, Y, Y, N]),
  // Xoá kèm dữ liệu (gõ lại mã) | chỉ ADMIN | Không Không Không Có | Không
  deleteWithData: row(17, 'Xoá kèm dữ liệu', [N, N, N, Y, N]),
  // Cài đặt thời hiệu, ngưỡng, kỳ rà soát; hai danh mục | write:Setting | Không Không Không Có | Không
  settings: row(18, 'Cài đặt thời hiệu, ngưỡng, kỳ rà soát', [N, N, N, Y, N]),
} as const;
type RowKey = keyof typeof MATRIX;

/** What the entry of a call has to be like. */
type Setup =
  | 'live'
  | 'ended'
  | 'archived'
  | 'reviewed'
  /** In force, of a case in the status the register says (Tạm đình chỉ / Đình chỉ). */
  | 'caseLinked'
  /** In force, of a case that has moved on since (dữ liệu lệch). */
  | 'caseMovedOn'
  /** A restored entry of an incident (its restoration done through the route), still inside the window. */
  | 'restoredIncident'
  /** An entry whose expiry was recorded through the route (an incident). */
  | 'expiredIncident'
  /** Not linked, and a case that the register could attach it to (no entry in force). */
  | 'loneWithFreeCase'
  /** Not linked, and a case that has an entry in force (the merge). */
  | 'loneWithHeldCase'
  /** An entry merged into another through the route, the target not changed since. */
  | 'merged'
  /** Not linked, and what a new record is made from. */
  | 'lone';

/** The context of one call: who asks, about which entry, in which register. */
interface Ctx {
  who: Who;
  register: Register;
  /** The entry of the call (fresh, in the state the operation needs). */
  entry: StayEntry;
  /** `expectedUpdatedAt` of the entry. */
  stamp: string;
  /** The id of the review the entry was seeded with (state `reviewed`), else empty. */
  reviewId: string;
  /** The record to attach to or merge into (states `loneWith…Case`), else empty. */
  recordId: string;
  /** The stamp of the entry in force of that record, or of the target of a merge. */
  targetStamp: string;
}

/** What a success is for one register: the statuses, and the domain codes that count when it is a refusal after the door. */
interface Outcome {
  statuses: readonly number[];
  /** Set only where the answer of a person who passes the door is the domain's own refusal (the entry cannot be moved). */
  doorOnly?: readonly string[];
}

interface Operation {
  /** `METHOD /path` as the controllers declare it. The completeness check compares these. */
  route: string;
  /** The row of SPEC section 2 this route belongs to. */
  of: RowKey;
  /** What the entry has to be like for the call to be able to succeed. */
  setup?: Setup;
  /** The register the operation exists in: an incident has no entry in the discontinuation register (L5), so its undo is the suspension register's. */
  onlyIn?: Register;
  /** What the answer of a person who may is. */
  outcome: (register: Register) => Outcome;
  /** The request. */
  send: (
    c: Ctx,
    at: (who: Who) => Agent,
  ) => request.Test | Promise<request.Response>;
  /** What else a success must have done. */
  after?: (c: Ctx, res: request.Response) => Promise<void>;
  /** The record the right "+ sửa được hồ sơ gốc" / "+ quyền tạo hồ sơ" is asked of (the officer without it is refused). */
  needsRecordRight?: boolean;
}

interface Agent {
  get: (path: string) => request.Test;
  post: (path: string) => request.Test;
  patch: (path: string) => request.Test;
  put: (path: string) => request.Test;
  delete: (path: string) => request.Test;
}

const everywhere =
  (...statuses: number[]) =>
  (): Outcome => ({ statuses });

/** One row of the table of the SPEC, as the SPEC typed it: its name and the five answers (Có / Không). */
function specTable(): { name: string; cells: Cell[] }[] {
  const text = readFileSync(
    join(
      __dirname,
      '..',
      '..',
      '..',
      // The approved SPEC of the registers: `docs/spec` holds the one of the work in progress.
      'docs/archive/so-tdc/spec/SPEC.md',
    ),
    'utf8',
  );
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) =>
    line.startsWith('## 2. Vai trò và ma trận phân quyền'),
  );
  const rows: { name: string; cells: Cell[] }[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('#')) break;
    if (!line.startsWith('|')) continue;
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    if (cells[0] === 'Thao tác' || /^-+$/.test(cells[0])) continue;
    rows.push({
      name: cells[0],
      cells: cells
        .slice(2, 7)
        .map((cell): Cell => (cell.startsWith('Có') ? 'Có' : 'Không')),
    });
  }
  return rows;
}

run('permission matrix of SPEC section 2, through HTTP on PostgreSQL', () => {
  jest.setTimeout(60_000);
  let db: PrismaClient;
  let pg: Client;
  let app: INestApplication;
  const tag = `pmx-${randomUUID().slice(0, 8)}`;
  /** The year of the decisions typed by this suite: its own counter row, taken back at the end. */
  const YEAR = 1972;
  const id: Record<string, string> = {};
  const adminGrants: string[] = [];
  let adminRoleMade: string | null = null;
  let settingsNow: Record<string, number> = {};
  let n = 0;

  const agent = (who: Who): Agent => {
    const server = app.getHttpServer() as App;
    const as = (test: request.Test) => test.set('x-user', id[who]);
    return {
      get: (path) => as(request(server).get(path)),
      post: (path) => as(request(server).post(path)),
      patch: (path) => as(request(server).patch(path)),
      put: (path) => as(request(server).put(path)),
      delete: (path) => as(request(server).delete(path)),
    };
  };

  const stampOf = (entry: StayEntry) => entry.updatedAt.toISOString();
  const reload = (entryId: string) =>
    db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });
  const describeAnswer = (res: request.Response) =>
    `${res.status} ${JSON.stringify(res.body).slice(0, 240)}`;
  const codeOf = (res: request.Response) =>
    (res.body as { code?: string }).code ?? '';

  /** An entry written straight to the table, in team A, kept by `keeper`. */
  const seed = async (
    register: Register,
    kind: 'live' | 'ended' | 'archived' | 'reviewed',
    keeper: string,
  ): Promise<StayEntry> => {
    n += 1;
    const ended = kind === 'ended' || kind === 'archived';
    return db.stayEntry.create({
      data: {
        code: `${tag}-e${n}`,
        register,
        recordKind: 'CASE',
        source: 'MANUAL',
        content: `${tag} content ${n}`,
        decisionNumber: `${n}/${tag}`,
        decisionDate: new Date('2026-03-10T00:00:00.000Z'),
        crimeId: id.crime,
        assignedTeamId: id.A,
        custodyOfficerId: keeper,
        ...(ended ? { status: 'RESTORED' as const, endedAt: new Date() } : {}),
        ...(kind === 'archived' ? { archivedAt: new Date() } : {}),
        ...(kind === 'reviewed'
          ? {
              reviews: {
                create: {
                  reviewedOn: new Date('2026-04-01T00:00:00.000Z'),
                  period: 'MONTH' as const,
                  content: `${tag} review`,
                  createdById: id.officer,
                },
              },
            }
          : {}),
      },
    });
  };

  const mkCase = (status: string) => {
    n += 1;
    return db.case.create({
      data: {
        name: `${tag} case ${n}`,
        assignedTeamId: id.A,
        createdById: id.officer,
        investigatorId: id.officer,
        caseProvenance: 'DIRECT_DISCOVERY',
        status: status as never,
      },
    });
  };
  /** The status of a case the entry of `register` is in force for. */
  const caseStatusOf = (register: Register) =>
    register === 'SUSPENSION' ? 'TAM_DINH_CHI' : 'DINH_CHI';
  const linkToCase = (entry: StayEntry, caseId: string) =>
    db.stayEntry.update({
      where: { id: entry.id },
      data: { caseId, everLinked: true, source: 'FROM_CASE' },
    });
  const mkIncidentEntry = async (keeper: string) => {
    n += 1;
    const incident = await db.incident.create({
      data: {
        code: `${tag}-inc-${n}`,
        name: `${tag} incident ${n}`,
        status: 'TAM_DINH_CHI' as never,
        createdById: id.officer,
        investigatorId: id.officer,
        assignedTeamId: id.A,
        ngayDeXuat: new Date(),
        ngayTiepNhanNguonTin: new Date('2026-02-01T00:00:00Z'),
      } as never,
    });
    const entry = await seed('SUSPENSION', 'live', keeper);
    return db.stayEntry.update({
      where: { id: entry.id },
      data: {
        recordKind: 'INCIDENT',
        incidentId: incident.id,
        everLinked: true,
        source: 'FROM_INCIDENT',
        previousStatus: 'DANG_XAC_MINH' as never,
      },
    });
  };

  const RESTORE_BODY = {
    restoreDecisionNumber: '1/PH',
    restoreDecisionDate: '2026-04-01',
    restoreBasis: 'basis',
  };
  const RESTORE_CASE = {
    ...RESTORE_BODY,
    restoreResult: 'DANG_DIEU_TRA_XAC_MINH',
  };

  /** The entry of a call, in the state `setup` says, kept by `keeper`. */
  const prepare = async (
    setup: Setup,
    register: Register,
    keeper: string,
  ): Promise<Partial<Ctx> & { entry: StayEntry }> => {
    switch (setup) {
      case 'live':
      case 'ended':
      case 'archived':
        return { entry: await seed(register, setup, keeper) };
      case 'reviewed': {
        const entry = await seed(register, 'reviewed', keeper);
        const review = await db.stayEntryReview.findFirstOrThrow({
          where: { entryId: entry.id },
        });
        return { entry, reviewId: review.id };
      }
      case 'lone':
        return { entry: await seed(register, 'live', keeper) };
      case 'caseLinked': {
        const record = await mkCase(caseStatusOf(register));
        return {
          entry: await linkToCase(
            await seed(register, 'live', keeper),
            record.id,
          ),
        };
      }
      case 'caseMovedOn': {
        const record = await mkCase('DANG_DIEU_TRA');
        return {
          entry: await linkToCase(
            await seed(register, 'live', keeper),
            record.id,
          ),
        };
      }
      case 'loneWithFreeCase': {
        const record = await mkCase(caseStatusOf(register));
        return {
          entry: await seed(register, 'live', keeper),
          recordId: record.id,
        };
      }
      case 'loneWithHeldCase': {
        const record = await mkCase(caseStatusOf(register));
        const holder = await linkToCase(
          await seed(register, 'live', keeper),
          record.id,
        );
        return {
          entry: await seed(register, 'live', keeper),
          recordId: record.id,
          targetStamp: stampOf(holder),
        };
      }
      case 'merged': {
        const record = await mkCase(caseStatusOf(register));
        const holder = await linkToCase(
          await seed(register, 'live', keeper),
          record.id,
        );
        const lone = await seed(register, 'live', keeper);
        const done = await agent('admin')
          .post(`/stay-register/entries/${lone.id}/merge`)
          .send({
            recordId: record.id,
            expectedUpdatedAt: stampOf(lone),
            targetExpectedUpdatedAt: stampOf(holder),
          });
        if (done.status !== 200)
          throw new Error(`setup merge: ${describeAnswer(done)}`);
        return { entry: await reload(lone.id) };
      }
      case 'restoredIncident': {
        const entry = await mkIncidentEntry(keeper);
        const done = await agent('admin')
          .post(`/stay-register/entries/${entry.id}/restore`)
          .send({
            expectedUpdatedAt: stampOf(entry),
            ...RESTORE_BODY,
            restoreResult: 'DANG_XAC_MINH',
          });
        if (done.status !== 200)
          throw new Error(`setup restore: ${describeAnswer(done)}`);
        return { entry: await reload(entry.id) };
      }
      case 'expiredIncident': {
        const entry = await mkIncidentEntry(keeper);
        const done = await agent('admin')
          .post(`/stay-register/entries/${entry.id}/recognise-expiry`)
          .send({
            expectedUpdatedAt: stampOf(entry),
            decisionNumber: '2/HTH',
            decisionDate: '2026-04-02',
            result: 'TDC_HET_THOI_HIEU',
            reason: 'basis',
          });
        if (done.status !== 200)
          throw new Error(`setup expiry: ${describeAnswer(done)}`);
        return { entry: await reload(entry.id) };
      }
    }
  };

  const form = (register: Register, over: object = {}) => {
    n += 1;
    return {
      register,
      recordKind: 'CASE',
      crimeId: id.crime,
      content: `${tag} typed ${n}`,
      decisionNumber: `${n}/${tag}/typed`,
      decisionDate: `${YEAR}-03-10`,
      assignedTeamId: id.A,
      ...over,
    };
  };

  beforeAll(async () => {
    const u = new URL(url!);
    // Any of the local scratch databases, the one of the CI gate among them.
    const scratch = [
      '/pc02_dynamic_reports_test',
      '/pc02_goiy_scope_test',
      '/pc02_lane_r_test',
    ];
    if (u.hostname !== '127.0.0.1' || !scratch.includes(u.pathname)) {
      throw new Error(
        'Refused: DYN_REPORTS_DATABASE_URL must point at the scratch database of this suite',
      );
    }
    db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url! }),
    });
    pg = new Client({ connectionString: url! });
    await pg.connect();
    await installTriggerSection(
      pg,
      '20261114100000_authz_foundation',
      'authz_bump',
    );

    // The templates exactly as the starter button makes them, stored as rows.
    const docs = starterTemplates([]);
    const codes = [
      'STARTER_STAY_OFFICER',
      'STARTER_STAY_LEADER',
      'STARTER_LEADERSHIP',
    ] as const;
    const permissionId = async (key: string) => {
      const at = key.indexOf(':');
      const where = {
        action_subject: {
          action: key.slice(0, at),
          subject: key.slice(at + 1),
        },
      };
      return (
        await db.permission.upsert({
          where,
          update: {},
          create: where.action_subject,
        })
      ).id;
    };
    const perm: Record<string, string> = {};
    for (const key of new Set(
      codes.flatMap((code) => Object.keys(docs[code].entries)),
    ))
      perm[key] = await permissionId(key);
    const template = async (code: (typeof codes)[number]) =>
      (
        await db.permissionTemplate.create({
          data: {
            code: `${tag}-${code}`,
            name: STARTER_TEMPLATES.find((t) => t.code === code)!.name,
            entries: {
              create: Object.entries(docs[code].entries).map(
                ([key, reach]) => ({ permissionId: perm[key], reach }),
              ),
            },
          },
        })
      ).id;
    id.officerTpl = await template('STARTER_STAY_OFFICER');
    id.leaderTpl = await template('STARTER_STAY_LEADER');
    id.leadershipTpl = await template('STARTER_LEADERSHIP');

    // The role of everybody but the administrator holds nothing: only a template given to a team (and the personal
    // grants below) give anything.
    id.role = (await db.role.create({ data: { name: `${tag}-plain` } })).id;
    for (const name of [
      'officer',
      'officerNoRecord',
      'colleague',
      'chief',
      'leadership',
      'nobody',
    ]) {
      id[name] = (
        await db.user.create({
          data: {
            username: `${tag}-${name}`,
            passwordHash: 'x',
            roleId: id.role,
            isActive: true,
          },
        })
      ).id;
    }
    // The administrator: the role ADMIN, with what the matrix needs it to hold.
    const existingAdmin = await db.role.findFirst({ where: { name: 'ADMIN' } });
    const admin =
      existingAdmin ?? (await db.role.create({ data: { name: 'ADMIN' } }));
    if (!existingAdmin) adminRoleMade = admin.id;
    const adminKeys = [
      ...['SuspensionEntry', 'DiscontinuationEntry'].flatMap((subject) =>
        [
          'read',
          'write',
          'edit',
          'delete',
          'import',
          'restore',
          'recordReview',
          'adjustLimitation',
          'exportFull',
        ].map((action) => `${action}:${subject}`),
      ),
      ...['Case', 'Incident'].flatMap((subject) =>
        ['read', 'write', 'edit'].map((action) => `${action}:${subject}`),
      ),
      'read:Setting',
      'write:Setting',
    ];
    for (const key of adminKeys) {
      const permissionRow = await permissionId(key);
      const held = await db.rolePermission.findFirst({
        where: { roleId: admin.id, permissionId: permissionRow },
      });
      if (!held) {
        await db.rolePermission.create({
          data: { roleId: admin.id, permissionId: permissionRow },
        });
        adminGrants.push(permissionRow);
      }
    }
    id.admin = (
      await db.user.create({
        data: {
          username: `${tag}-admin`,
          passwordHash: 'x',
          roleId: admin.id,
          isActive: true,
        },
      })
    ).id;

    // Team A (with a team under it), team L (leadership), team B (given nothing).
    id.A = (
      await db.team.create({ data: { code: `${tag}-A`, name: `${tag} A` } })
    ).id;
    id.A1 = (
      await db.team.create({
        data: { code: `${tag}-A1`, name: `${tag} A1`, parentId: id.A },
      })
    ).id;
    id.B = (
      await db.team.create({ data: { code: `${tag}-B`, name: `${tag} B` } })
    ).id;
    id.L = (
      await db.team.create({ data: { code: `${tag}-L`, name: `${tag} L` } })
    ).id;
    await db.userTeam.createMany({
      data: [
        { userId: id.officer, teamId: id.A },
        { userId: id.officerNoRecord, teamId: id.A },
        { userId: id.colleague, teamId: id.A },
        { userId: id.chief, teamId: id.A, isLeader: true },
        { userId: id.leadership, teamId: id.L },
        { userId: id.nobody, teamId: id.B },
      ],
    });
    await db.teamPermissionConfig.createMany({
      data: [
        {
          teamId: id.A,
          mode: 'EXPLICIT',
          memberTemplateId: id.officerTpl,
          leaderTemplateId: id.leaderTpl,
        },
        {
          teamId: id.L,
          mode: 'EXPLICIT',
          memberTemplateId: id.leadershipTpl,
          leaderTemplateId: id.leadershipTpl,
        },
      ],
    });
    // "+ sửa được hồ sơ gốc" and "+ quyền tạo hồ sơ": the officer and the leader read, create and change the records the
    // registers are about; the officer of the second kind may only READ them.
    const grant = async (who: string, keys: string[]) => {
      for (const key of keys)
        await db.userPermissionOverride.create({
          data: {
            userId: id[who],
            permissionId: await permissionId(key),
            effect: 'GRANT',
            reach: 'TEAM_TREE',
            reason: `${tag} spec`,
          },
        });
    };
    for (const who of ['officer', 'chief'])
      await grant(who, [
        'read:Case',
        'write:Case',
        'edit:Case',
        'read:Incident',
        'write:Incident',
        'edit:Incident',
      ]);
    await grant('officerNoRecord', ['read:Case', 'read:Incident']);

    // The crime of article 173, as the importer resolves a crime by its article: the catalogue's own when it has one.
    id.crime = (
      (await db.crime.findFirst({ where: { articleNo: 173 } })) ??
      (await db.crime.create({
        data: {
          code: `${tag}-C`,
          name: `${tag} crime`,
          articleNo: 173,
          chapter: 'XVI',
        },
      }))
    ).id;
    id.conclusion = (
      await db.directory.create({
        data: {
          type: STAY_DIRECTORY_TYPE.REVIEW_CONCLUSION,
          code: `${tag}-KL`,
          name: `${tag} KL`,
        },
      })
    ).id;
    // What the restorations and the new records read: the deadline of a restoration, and the numbering of a record.
    await db.deadlineRuleVersion.create({
      data: {
        ruleKey: 'THOI_HAN_PHUC_HOI',
        value: 30,
        label: tag,
        legalBasis: 'spec',
        documentType: 'Khác',
        documentNumber: tag,
        documentIssuer: 'Khác',
        reason: tag,
        status: 'active',
        effectiveFrom: new Date('2999-01-01T00:00:00.000Z'),
        proposedByType: 'SYSTEM',
      },
    });
    for (const documentType of ['CASE', 'INCIDENT'])
      if (
        !(await db.documentNumberTemplate.findFirst({
          where: { documentType, isActive: true },
        }))
      )
        await db.documentNumberTemplate.create({
          data: {
            name: `${tag}-${documentType}`,
            documentType,
            createdById: id.admin,
            segments: [{ type: 'LITERAL', value: tag }, { type: 'COUNTER' }],
            counterConfig: {
              resetPeriod: 'NEVER',
              minValue: 1,
              maxValue: 999999,
              padding: 6,
            },
          },
        });

    // Permissions by team ENFORCED, without writing the mode row of the shared database: the real client, except that
    // the mode row says ENFORCE.
    const enforced = new Proxy(db, {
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
    AuthzService.enforceAvailable = true;

    const prisma = db as unknown as PrismaService;
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        ThrottlerModule.forRoot({ throttlers: [{ ttl: 60000, limit: 2000 }] }),
        ScheduleModule.forRoot(),
        EventEmitterModule.forRoot({ global: true }),
        PrismaModule,
        FeatureFlagsModule,
        MetricsModule,
        AuthzModule,
        CasesModule,
        IncidentsModule,
        StayRegisterModule,
      ],
      providers: [
        {
          // What `AppModule` provides: the scope of the request, resolved from permissions by team.
          provide: UnitScopeService,
          useValue: new UnitScopeService(
            prisma,
            new TeamsService(prisma, undefined as never, undefined as never),
          ),
        },
        { provide: APP_INTERCEPTOR, useClass: DataScopeInterceptor },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(AuthzService)
      .useFactory({
        factory: () => new AuthzService(enforced as never),
      })
      .overrideProvider(FeatureFlagsService)
      .useValue({ isEnabled: () => Promise.resolve(true) })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: async (context: {
          switchToHttp(): {
            getRequest(): { headers: Record<string, string>; user?: unknown };
          };
        }) => {
          const req = context.switchToHttp().getRequest();
          const user = await db.user.findUniqueOrThrow({
            where: { id: req.headers['x-user'] },
            include: { role: true },
          });
          req.user = {
            id: user.id,
            role: user.role.name,
            roleId: user.roleId,
            canDispatch: false,
          };
          return true;
        },
      })
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    dangKyBoLocLoi(app);
    await app.init();
    await moduleRef.get(AuthzService).refresh();
    const read = await agent('admin').get('/stay-register/settings');
    if (read.status !== 200)
      throw new Error(`the settings are not readable: ${describeAnswer(read)}`);
    settingsNow = read.body as Record<string, number>;
  });

  afterAll(async () => {
    await app?.close();
    setEnforcement(null);
    AuthzService.enforceAvailable = false;
    if (!db) return;
    // Everything this suite ever made begins with its prefix, so a run that died before its clean-up is taken back too.
    const prefix = tag.slice(0, tag.indexOf('-') + 1);
    const users = { username: { startsWith: prefix } };
    const userIds = (
      await db.user.findMany({ where: users, select: { id: true } })
    ).map((x) => x.id);
    const teamIds = (
      await db.team.findMany({
        where: { code: { startsWith: prefix } },
        select: { id: true },
      })
    ).map((x) => x.id);
    const mine = {
      OR: [
        { code: { startsWith: prefix } },
        { createdById: { in: userIds } },
        { assignedTeamId: { in: teamIds } },
      ],
    };
    // Entries point at each other (a merge, a continuation): the links go first, or the rows hold each other.
    await db.stayEntry.updateMany({
      where: mine,
      data: { mergedIntoId: null, previousEntryId: null },
    });
    await db.stayImportBatchRow.deleteMany({
      where: { batch: { createdById: { in: userIds } } },
    });
    await db.stayImportBatch.deleteMany({
      where: { createdById: { in: userIds } },
    });
    await db.stayImportPreview.deleteMany({
      where: { createdById: { in: userIds } },
    });
    await db.stayEntry.deleteMany({ where: mine });
    await db.auditLog.deleteMany({ where: { userId: { in: userIds } } });
    await db.$executeRawUnsafe(
      `DELETE FROM stay_code_counters WHERE year = ${YEAR}`,
    );
    const cases = (
      await db.case.findMany({
        where: { name: { startsWith: prefix } },
        select: { id: true },
      })
    ).map((x) => x.id);
    const incidents = (
      await db.incident.findMany({
        where: { code: { startsWith: prefix } },
        select: { id: true },
      })
    ).map((x) => x.id);
    await db.caseStatusHistory
      .deleteMany({ where: { caseId: { in: cases } } })
      .catch(() => undefined);
    await db.incidentStatusHistory
      .deleteMany({ where: { incidentId: { in: incidents } } })
      .catch(() => undefined);
    await db.case
      .deleteMany({ where: { id: { in: cases } } })
      .catch(() => undefined);
    await db.incident
      .deleteMany({ where: { id: { in: incidents } } })
      .catch(() => undefined);
    await db.deadlineRuleVersion.deleteMany({
      where: { reason: { startsWith: prefix } },
    });
    await db.documentNumberTemplate
      .deleteMany({ where: { name: { startsWith: prefix } } })
      .catch(() => undefined);
    await db.userPermissionOverride.deleteMany({
      where: { reason: { startsWith: prefix } },
    });
    await db.teamPermissionConfig.deleteMany({
      where: { team: { code: { startsWith: prefix } } },
    });
    await db.permissionTemplate.deleteMany({
      where: { code: { startsWith: prefix } },
    });
    await db.userTeam.deleteMany({
      where: { team: { code: { startsWith: prefix } } },
    });
    await db.user.deleteMany({ where: users }).catch(() => undefined);
    if (adminGrants.length)
      await db.rolePermission.deleteMany({
        where: { permissionId: { in: adminGrants }, role: { name: 'ADMIN' } },
      });
    if (adminRoleMade)
      await db.role.deleteMany({ where: { id: adminRoleMade } });
    await db.role.deleteMany({ where: { name: { startsWith: prefix } } });
    await db.directory.deleteMany({ where: { code: { startsWith: prefix } } });
    await db.crime.deleteMany({ where: { code: { startsWith: prefix } } });
    await db.team.deleteMany({
      where: { code: { startsWith: prefix }, parentId: { not: null } },
    });
    await db.team.deleteMany({ where: { code: { startsWith: prefix } } });
    await pg.end();
    await db.$disconnect();
  });

  // ------------------------------------------------------------------------------------------------------------------
  // The routes, row by row. `route` is the address as the controllers declare it; `of` is the row of SPEC section 2.
  // ------------------------------------------------------------------------------------------------------------------
  const E = '/stay-register/entries';
  const S = '/stay-register';
  const q = (c: Ctx) => ({ register: c.register, recordKind: 'CASE' });
  const deleted = async (c: Ctx) =>
    expect(
      await db.stayEntry.findUnique({ where: { id: c.entry.id } }),
    ).toBeNull();
  const archivedIs = (archived: boolean) => async (c: Ctx) =>
    expect((await reload(c.entry.id)).archivedAt !== null).toBe(archived);

  /** The Excel file of the register as the import reads it, exported by the administrator. */
  const layoutFile = async (
    register: Register,
    entry: StayEntry,
  ): Promise<Buffer> => {
    // The file holds this one entry: a row that is valid, and a duplicate of an entry the register has.
    const res = await agent('admin')
      .get(`${S}/export/layout`)
      .query({ register, recordKind: 'CASE', tk: `ma~${entry.code}` })
      .buffer(true)
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => done(null, Buffer.concat(chunks)));
      });
    if (res.status !== 200)
      throw new Error(`the layout export: ${describeAnswer(res)}`);
    return res.body as Buffer;
  };
  const previewOf = (who: Who, file: Buffer) =>
    agent(who)
      .post(`${S}/import/preview`)
      .attach('file', file, { filename: 'so.xlsx' });

  const OPERATIONS: Operation[] = [
    // ---- read ----
    {
      route: `GET ${E}`,
      of: 'read',
      outcome: everywhere(200),
      send: (c, at) => at(c.who).get(E).query(q(c)),
    },
    {
      route: `GET ${E}/list-stats`,
      of: 'read',
      outcome: everywhere(200),
      send: (c, at) => at(c.who).get(`${E}/list-stats`).query(q(c)),
    },
    {
      route: `GET ${E}/:id`,
      of: 'read',
      outcome: everywhere(200),
      send: (c, at) => at(c.who).get(`${E}/${c.entry.id}`),
    },
    {
      route: `GET ${E}/:id/history`,
      of: 'read',
      outcome: everywhere(200),
      send: (c, at) => at(c.who).get(`${E}/${c.entry.id}/history`),
    },
    {
      route: `GET ${E}/:id/reviews`,
      of: 'read',
      outcome: everywhere(200),
      send: (c, at) => at(c.who).get(`${E}/${c.entry.id}/reviews`),
    },
    {
      route: `GET ${S}/choices`,
      of: 'read',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who).get(`${S}/choices`).query({ register: c.register }),
    },
    {
      route: `POST ${S}/limitation/preview`,
      of: 'read',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${S}/limitation/preview`)
          .send({ severity: 'NGHIEM_TRONG', occurredOn: '2026-01-15' }),
    },
    {
      route: `GET ${S}/limitation/previous-manual`,
      of: 'read',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .get(`${S}/limitation/previous-manual`)
          .query({ register: c.register, caseId: 'no-such-case' }),
    },
    // ---- write ----
    {
      route: `POST ${E}`,
      of: 'write',
      outcome: everywhere(201),
      send: (c, at) => at(c.who).post(E).send(form(c.register)),
    },
    {
      route: `GET ${S}/eligible-records`,
      of: 'write',
      outcome: everywhere(200),
      needsRecordRight: true,
      send: (c, at) =>
        at(c.who)
          .get(`${S}/eligible-records`)
          .query({ register: c.register, recordKind: 'CASE' }),
    },
    // ---- edit ----
    {
      route: `PATCH ${E}/:id`,
      of: 'edit',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .patch(`${E}/${c.entry.id}`)
          .send({ expectedUpdatedAt: c.stamp, note: 'edited' }),
      after: async (c) =>
        expect((await reload(c.entry.id)).note).toBe('edited'),
    },
    {
      route: `PATCH ${E}/:id`,
      of: 'changeUnit',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who).patch(`${E}/${c.entry.id}`).send({
          expectedUpdatedAt: c.stamp,
          assignedTeamId: id.A1,
          custodyOfficerId: id.colleague,
        }),
      after: async (c) =>
        expect(await reload(c.entry.id)).toMatchObject({
          assignedTeamId: id.A1,
          custodyOfficerId: id.colleague,
        }),
    },
    // ---- delete ----
    {
      route: `GET ${E}/:id/deletion-impact`,
      of: 'delete',
      outcome: everywhere(200),
      send: (c, at) => at(c.who).get(`${E}/${c.entry.id}/deletion-impact`),
    },
    {
      route: `DELETE ${E}/:id`,
      of: 'delete',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .delete(`${E}/${c.entry.id}`)
          .query({ expectedUpdatedAt: c.stamp }),
      after: deleted,
    },
    {
      route: `POST ${S}/bulk/delete`,
      of: 'delete',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${S}/bulk/delete`)
          .send({ items: [{ id: c.entry.id, expectedUpdatedAt: c.stamp }] }),
      after: deleted,
    },
    // ---- archive ----
    {
      route: `POST ${E}/:id/archive`,
      of: 'archive',
      setup: 'ended',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${E}/${c.entry.id}/archive`)
          .send({ expectedUpdatedAt: c.stamp }),
      after: archivedIs(true),
    },
    {
      route: `POST ${E}/:id/unarchive`,
      of: 'archive',
      setup: 'archived',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${E}/${c.entry.id}/unarchive`)
          .send({ expectedUpdatedAt: c.stamp }),
      after: archivedIs(false),
    },
    {
      route: `POST ${S}/bulk/archive`,
      of: 'archive',
      setup: 'ended',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${S}/bulk/archive`)
          .send({ items: [{ id: c.entry.id, expectedUpdatedAt: c.stamp }] }),
      after: archivedIs(true),
    },
    {
      route: `POST ${S}/bulk/unarchive`,
      of: 'archive',
      setup: 'archived',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${S}/bulk/unarchive`)
          .send({ items: [{ id: c.entry.id, expectedUpdatedAt: c.stamp }] }),
      after: archivedIs(false),
    },
    // ---- recordReview ----
    {
      route: `POST ${E}/:id/reviews`,
      of: 'recordReview',
      outcome: everywhere(201),
      send: (c, at) =>
        at(c.who)
          .post(`${E}/${c.entry.id}/reviews`)
          .send({ expectedUpdatedAt: c.stamp, conclusionId: id.conclusion }),
      after: async (c) =>
        expect(
          await db.stayEntryReview.count({ where: { entryId: c.entry.id } }),
        ).toBe(1),
    },
    {
      route: `POST ${E}/:id/reviews/:reviewId/correction`,
      of: 'recordReview',
      setup: 'reviewed',
      outcome: everywhere(201),
      send: (c, at) =>
        at(c.who)
          .post(`${E}/${c.entry.id}/reviews/${c.reviewId}/correction`)
          .send({ expectedUpdatedAt: c.stamp, content: 'right' }),
      after: async (c) =>
        expect(
          await db.stayEntryReview.count({ where: { entryId: c.entry.id } }),
        ).toBe(2),
    },
    {
      route: `POST ${S}/reviews/bulk`,
      of: 'recordReview',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${S}/reviews/bulk`)
          .send({
            items: [{ id: c.entry.id, expectedUpdatedAt: c.stamp }],
            conclusionId: id.conclusion,
          }),
      // A bulk command answers 200 and says, row by row, what it did: a refused row is not a success.
      after: async (c, res) => {
        const done = res.body as { reviewed: unknown[]; refused: unknown[] };
        expect([done.reviewed.length, done.refused.length]).toEqual([1, 0]);
        expect(
          await db.stayEntryReview.count({ where: { entryId: c.entry.id } }),
        ).toBe(1);
      },
    },
    // ---- adjustLimitation ----
    {
      route: `POST ${E}/:id/limitation/manual`,
      of: 'adjustLimitation',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who).post(`${E}/${c.entry.id}/limitation/manual`).send({
          expectedUpdatedAt: c.stamp,
          reason: 'by hand',
          endsOn: '2030-01-01',
        }),
      after: async (c) =>
        expect((await reload(c.entry.id)).limitationMode).toBe('MANUAL'),
    },
    {
      route: `POST ${E}/:id/limitation/not-applicable`,
      of: 'adjustLimitation',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${E}/${c.entry.id}/limitation/not-applicable`)
          .send({ expectedUpdatedAt: c.stamp, reason: 'no limitation' }),
      after: async (c) =>
        expect((await reload(c.entry.id)).limitationMode).toBe(
          'NOT_APPLICABLE',
        ),
    },
    {
      route: `POST ${E}/:id/limitation/recompute`,
      of: 'adjustLimitation',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${E}/${c.entry.id}/limitation/recompute`)
          .send({ expectedUpdatedAt: c.stamp }),
    },
    // ---- restore (and what takes it back) ----
    {
      route: `POST ${E}/:id/restore`,
      of: 'restore',
      setup: 'caseLinked',
      needsRecordRight: true,
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${E}/${c.entry.id}/restore`)
          .send({ expectedUpdatedAt: c.stamp, ...RESTORE_CASE }),
      after: async (c) =>
        expect((await reload(c.entry.id)).status).toBe('RESTORED'),
    },
    {
      route: `POST ${E}/:id/recognise-expiry`,
      of: 'restore',
      setup: 'caseLinked',
      needsRecordRight: true,
      // Ghi nhận hết thời hiệu is the suspension register's (L6); the discontinuation register's answer is the domain's.
      outcome: (register) =>
        register === 'SUSPENSION'
          ? { statuses: [200] }
          : {
              statuses: [409],
              doorOnly: ['STAY_DISCONTINUE_CASE_NOT_SUSPENDED'],
            },
      send: (c, at) =>
        at(c.who).post(`${E}/${c.entry.id}/recognise-expiry`).send({
          expectedUpdatedAt: c.stamp,
          decisionNumber: '2/HTH',
          decisionDate: '2026-04-02',
          reason: 'basis',
        }),
    },
    {
      route: `POST ${E}/:id/undo-restore`,
      of: 'restore',
      setup: 'restoredIncident',
      needsRecordRight: true,
      // The undo is for an incident (L5 6); the discontinuation register has no incident entry.
      onlyIn: 'SUSPENSION',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${E}/${c.entry.id}/undo-restore`)
          .send({ expectedUpdatedAt: c.stamp, reason: 'mistake' }),
    },
    {
      route: `POST ${E}/:id/undo-expiry`,
      of: 'restore',
      setup: 'expiredIncident',
      needsRecordRight: true,
      onlyIn: 'SUSPENSION',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${E}/${c.entry.id}/undo-expiry`)
          .send({ expectedUpdatedAt: c.stamp, reason: 'mistake' }),
    },
    {
      route: `POST ${E}/:id/restore-new-record`,
      of: 'restoreNewRecord',
      setup: 'lone',
      needsRecordRight: true,
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${E}/${c.entry.id}/restore-new-record`)
          .send({ expectedUpdatedAt: c.stamp, ...RESTORE_CASE }),
      after: async (c) =>
        expect((await reload(c.entry.id)).status).toBe('RESTORED'),
    },
    // ---- attach, merge, unmerge ----
    {
      route: `GET ${E}/:id/attachable-records`,
      of: 'attachMerge',
      setup: 'loneWithFreeCase',
      needsRecordRight: true,
      outcome: everywhere(200),
      send: (c, at) => at(c.who).get(`${E}/${c.entry.id}/attachable-records`),
    },
    {
      route: `GET ${E}/:id/merge-comparison`,
      of: 'attachMerge',
      setup: 'loneWithHeldCase',
      needsRecordRight: true,
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .get(`${E}/${c.entry.id}/merge-comparison`)
          .query({ recordId: c.recordId }),
    },
    {
      route: `POST ${E}/:id/attach`,
      of: 'attachMerge',
      setup: 'loneWithFreeCase',
      needsRecordRight: true,
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${E}/${c.entry.id}/attach`)
          .send({ recordId: c.recordId, expectedUpdatedAt: c.stamp }),
      after: async (c) =>
        expect((await reload(c.entry.id)).caseId).toBe(c.recordId),
    },
    {
      route: `POST ${E}/:id/merge`,
      of: 'attachMerge',
      setup: 'loneWithHeldCase',
      needsRecordRight: true,
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who).post(`${E}/${c.entry.id}/merge`).send({
          recordId: c.recordId,
          expectedUpdatedAt: c.stamp,
          targetExpectedUpdatedAt: c.targetStamp,
        }),
      after: async (c) =>
        expect((await reload(c.entry.id)).status).toBe('MERGED'),
    },
    {
      route: `POST ${E}/:id/unmerge`,
      of: 'attachMerge',
      setup: 'merged',
      needsRecordRight: true,
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${E}/${c.entry.id}/unmerge`)
          .send({ expectedUpdatedAt: c.stamp, reason: 'wrong merge' }),
      after: async (c) =>
        expect((await reload(c.entry.id)).status).toBe('ACTIVE'),
    },
    // ---- import ----
    {
      route: `GET ${S}/import/template`,
      of: 'import',
      outcome: everywhere(200),
      send: (c, at) => at(c.who).get(`${S}/import/template`),
    },
    {
      route: `POST ${S}/import/preview`,
      of: 'import',
      outcome: everywhere(200),
      send: async (c) =>
        previewOf(c.who, await layoutFile(c.register, c.entry)),
    },
    {
      route: `POST ${S}/import/confirm`,
      of: 'import',
      outcome: everywhere(200, 201),
      send: async (c, at) => {
        // The preview is the person's own (a token is of the person who made it). A person refused the preview is sent
        // to the confirmation all the same, with a token that is nobody's: the door has to refuse before the token.
        const made = await previewOf(
          c.who,
          await layoutFile(c.register, c.entry),
        );
        const body = made.body as {
          previewId?: string;
          rows?: { rowNumber: number; duplicate: unknown }[];
        };
        const previewId =
          made.status === 200 ? body.previewId : 'no-such-preview';
        // The file is the register's own: every row is a duplicate of an entry it has, and the person chooses to skip it.
        const choices = (body.rows ?? [])
          .filter((r) => r.duplicate !== null)
          .map((r) => ({ rowNumber: r.rowNumber, choice: 'SKIP' }));
        return at(c.who)
          .post(`${S}/import/confirm`)
          .send({ previewId, choices });
      },
    },
    {
      route: `POST ${S}/import/preview/:token/errors`,
      of: 'importHistory',
      outcome: everywhere(200),
      send: async (c, at) => {
        const file = await layoutFile(c.register, c.entry);
        const made = await previewOf(c.who, file);
        const token =
          made.status === 200
            ? (made.body as { previewId: string }).previewId
            : 'no-such-preview';
        return at(c.who)
          .post(`${S}/import/preview/${token}/errors`)
          .attach('file', file, { filename: 'so.xlsx' });
      },
    },
    {
      route: `GET ${S}/import/batches`,
      of: 'importHistory',
      outcome: everywhere(200),
      send: (c, at) => at(c.who).get(`${S}/import/batches`),
    },
    // ---- reconcile ----
    {
      route: `POST ${E}/:id/reconcile`,
      of: 'reconcile',
      setup: 'caseMovedOn',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${E}/${c.entry.id}/reconcile`)
          .send({ expectedUpdatedAt: c.stamp, reason: 'wrong record' }),
      after: async (c) =>
        expect((await reload(c.entry.id)).status).toBe('RECONCILED'),
    },
    // ---- export ----
    ...(['list', 'layout'] as const).map(
      (kind): Operation => ({
        route: `GET ${S}/export/${kind}`,
        of: 'exportList',
        outcome: everywhere(200),
        send: (c, at) =>
          at(c.who)
            .get(`${S}/export/${kind}`)
            .query({ register: c.register, recordKind: 'CASE' }),
      }),
    ),
    {
      route: `GET ${S}/export/full`,
      of: 'exportFull',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .get(`${S}/export/full`)
          .query({ register: c.register, recordKind: 'CASE' }),
    },
    // ---- delete with data ----
    {
      route: `GET ${E}/:id/deletion-with-data-impact`,
      of: 'deleteWithData',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who).get(`${E}/${c.entry.id}/deletion-with-data-impact`),
    },
    {
      route: `DELETE ${E}/:id/with-data`,
      of: 'deleteWithData',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .delete(`${E}/${c.entry.id}/with-data`)
          .send({ confirmCode: c.entry.code, expectedUpdatedAt: c.stamp }),
      after: deleted,
    },
    // ---- settings ----
    {
      route: `GET ${S}/settings`,
      of: 'settings',
      outcome: everywhere(200),
      send: (c, at) => at(c.who).get(`${S}/settings`),
    },
    {
      route: `POST ${S}/settings/impact`,
      of: 'settings',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .post(`${S}/settings/impact`)
          .send({ values: { ...settingsNow } }),
    },
    {
      route: `PUT ${S}/settings`,
      of: 'settings',
      outcome: everywhere(200),
      send: (c, at) =>
        at(c.who)
          .put(`${S}/settings`)
          .send({ values: { ...settingsNow } }),
    },
  ];

  /** Fresh entry for one cell: the keeper is the caller when the caller is an officer or a leader (delete: own). */
  const contextOf = async (
    who: Who,
    register: Register,
    operation: Operation,
  ): Promise<Ctx> => {
    const keeper =
      who === 'officer' || who === 'chief' || who === 'officerNoRecord'
        ? id[who]
        : id.officer;
    const made = await prepare(operation.setup ?? 'live', register, keeper);
    return {
      who,
      register,
      stamp: stampOf(made.entry),
      reviewId: '',
      recordId: '',
      targetStamp: '',
      ...made,
    };
  };

  /** The two kinds of answer of a person who may: the success, or (where it is arranged so) the domain's own refusal. */
  const expectPassed = async (
    operation: Operation,
    c: Ctx,
    res: request.Response,
  ) => {
    const outcome = operation.outcome(c.register);
    if (outcome.doorOnly) {
      if (
        !(
          outcome.statuses.includes(res.status) &&
          outcome.doorOnly.includes(codeOf(res))
        )
      )
        throw new Error(
          `expected the domain's refusal ${outcome.doorOnly.join('/')} (the door was passed), got ${describeAnswer(res)}`,
        );
      return;
    }
    if (!outcome.statuses.includes(res.status))
      throw new Error(`expected a success, got ${describeAnswer(res)}`);
    await operation.after?.(c, res);
  };

  const expectRefused = async (c: Ctx, res: request.Response) => {
    if (res.status !== 403)
      throw new Error(`expected 403, got ${describeAnswer(res)}`);
    const kept = await db.stayEntry.findUnique({ where: { id: c.entry.id } });
    expect(kept?.updatedAt.toISOString()).toBe(c.stamp);
  };

  // ------------------------------------------------------------------------------------------------------------------
  // 1. The matrix, cell by cell, in both registers.
  // ------------------------------------------------------------------------------------------------------------------
  describe.each(['SUSPENSION', 'DISCONTINUATION'] as const)(
    'the matrix in the %s register',
    (register) => {
      describe.each(
        OPERATIONS.filter((o) => !o.onlyIn || o.onlyIn === register),
      )('$route (row $of)', (operation) => {
        it.each(COLUMNS)('%s', async (who) => {
          const expected = MATRIX[operation.of].cells[who];
          const c = await contextOf(who, register, operation);
          const res = await operation.send(c, agent);
          if (expected === 'Có') await expectPassed(operation, c, res);
          else await expectRefused(c, res);
        });
        if (operation.needsRecordRight)
          it('officerNoRecord: the right of the register, not of the record ("+ sửa được hồ sơ gốc" / "+ quyền tạo hồ sơ")', async () => {
            const c = await contextOf('officerNoRecord', register, operation);
            const res = await operation.send(c, agent);
            await expectRefused(c, res);
          });
      });
    },
  );

  // ------------------------------------------------------------------------------------------------------------------
  // 2. The matrix typed here is the table of the SPEC; every row of it has routes; every route has a row.
  // ------------------------------------------------------------------------------------------------------------------
  describe('the matrix and the SPEC', () => {
    it('is the table of SPEC section 2, cell by cell', () => {
      const typed = Object.values(MATRIX);
      const table = specTable();
      expect(table).toHaveLength(typed.length);
      table.forEach((specRow, at) => {
        expect({ row: at + 1, cells: specRow.cells }).toEqual({
          row: typed[at].number,
          cells: COLUMNS.map((column) => typed[at].cells[column]),
        });
      });
    });

    it('has at least one route under every row of the table', () => {
      const covered = new Set(OPERATIONS.map((operation) => operation.of));
      expect(
        Object.entries(MATRIX)
          .filter(([key]) => !covered.has(key as RowKey))
          .map(([, matrixRow]) => matrixRow.name),
      ).toEqual([]);
    });
  });

  describe('every route of the module is in the matrix', () => {
    const controllersOfTheModule = () =>
      Reflect.getMetadata('controllers', StayRegisterModule) as (new (
        ...args: never[]
      ) => object)[];
    const handlersOf = (controller: new (...args: never[]) => object) =>
      Object.getOwnPropertyNames(controller.prototype)
        .filter((name) => name !== 'constructor')
        .map((name) => ({
          name,
          handler: (controller.prototype as Record<string, unknown>)[
            name
          ] as object,
        }))
        .filter(
          ({ handler }) =>
            typeof handler === 'function' &&
            Reflect.getMetadata(METHOD_METADATA, handler) !== undefined,
        );

    const declared = (): string[] =>
      controllersOfTheModule().flatMap((controller) => {
        const base = (
          Reflect.getMetadata(PATH_METADATA, controller) as string
        ).replace(/^\/|\/$/g, '');
        return handlersOf(controller).map(({ handler }) => {
          const method =
            RequestMethod[
              Reflect.getMetadata(METHOD_METADATA, handler) as number
            ];
          const path = (
            Reflect.getMetadata(PATH_METADATA, handler) as string
          ).replace(/^\/|\/$/g, '');
          return `${method} /${[base, path].filter(Boolean).join('/')}`;
        });
      });

    it('maps the routes the controllers declare, the same ones (a new route not in the matrix is red)', () => {
      const routes = [...new Set(declared())].sort();
      const mapped = [...new Set(OPERATIONS.map((o) => o.route))].sort();
      expect({
        routesNotInTheMatrix: routes.filter((r) => !mapped.includes(r)),
        mappedButGone: mapped.filter((r) => !routes.includes(r)),
      }).toEqual({ routesNotInTheMatrix: [], mappedButGone: [] });
    });

    it('has every `@Controller` of the module directory in the module (none forgotten)', () => {
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          if (entry.isDirectory()) walk(join(dir, entry.name));
          else if (
            entry.name.endsWith('.ts') &&
            !entry.name.endsWith('.spec.ts')
          )
            files.push(join(dir, entry.name));
        }
      };
      walk(__dirname);
      const named = files.flatMap((file) =>
        [
          ...readFileSync(file, 'utf8').matchAll(
            /@Controller\([^)]*\)[\s\S]*?export class (\w+)/g,
          ),
        ].map((m) => m[1]),
      );
      const inTheModule = controllersOfTheModule().map((c) => c.name);
      expect(named.length).toBeGreaterThan(0);
      expect(named.filter((name) => !inTheModule.includes(name))).toEqual([]);
    });

    it('every handler asks for a permission at its door (a route that asks for none is red)', () => {
      const open: string[] = [];
      for (const controller of controllersOfTheModule())
        for (const { name, handler } of handlersOf(controller)) {
          const asked = [PERMISSIONS_KEY, ANY_PERMISSIONS_KEY].some(
            (key) =>
              (Reflect.getMetadata(key, handler) as unknown[] | undefined)
                ?.length ||
              (Reflect.getMetadata(key, controller) as unknown[] | undefined)
                ?.length,
          );
          if (!asked) open.push(`${controller.name}.${name}`);
        }
      expect(open).toEqual([]);
    });
  });

  // ------------------------------------------------------------------------------------------------------------------
  // 3. What a reach adds to a row of the table.
  // ------------------------------------------------------------------------------------------------------------------
  describe('reach (SPEC section 2: "Chỉ của mình", "đơn vị mới phải trong phạm vi ghi")', () => {
    it.each(['SUSPENSION', 'DISCONTINUATION'] as const)(
      '%s: the officer deletes the entries they keep, not those a colleague keeps; the leader deletes both',
      async (register) => {
        const mine = await seed(register, 'live', id.officer);
        const theirs = await seed(register, 'live', id.colleague);
        const ask = (who: Who, entry: StayEntry) =>
          agent(who)
            .delete(`${E}/${entry.id}`)
            .query({ expectedUpdatedAt: stampOf(entry) });
        const refused = await ask('officer', theirs);
        expect([403, 404]).toContain(refused.status);
        expect(await reload(theirs.id)).toBeTruthy();
        expect((await ask('officer', mine)).status).toBe(200);
        expect((await ask('chief', theirs)).status).toBe(200);
        expect(
          await db.stayEntry.findUnique({ where: { id: theirs.id } }),
        ).toBeNull();
      },
    );

    it.each(['officer', 'chief'] as const)(
      '%s: a new unit outside the team tree is refused, and the entry is as it was',
      async (who) => {
        const entry = await seed('SUSPENSION', 'live', id[who]);
        const res = await agent(who)
          .patch(`${E}/${entry.id}`)
          .send({ expectedUpdatedAt: stampOf(entry), assignedTeamId: id.B });
        // The SPEC says the unit is refused ("đơn vị mới phải trong phạm vi ghi"), not with which status: the server's
        // answer is its own code on a 4xx, and the entry is as it was.
        expect([[400, 403].includes(res.status), codeOf(res)]).toEqual([
          true,
          'STAY_CUSTODY_OUT_OF_REACH',
        ]);
        expect((await reload(entry.id)).assignedTeamId).toBe(id.A);
      },
    );

    it('the administrator may give an entry to any unit', async () => {
      const entry = await seed('SUSPENSION', 'live', id.officer);
      const res = await agent('admin')
        .patch(`${E}/${entry.id}`)
        .send({ expectedUpdatedAt: stampOf(entry), assignedTeamId: id.B });
      expect(res.status).toBe(200);
    });

    it('create: a unit outside the reach of the writer is refused (403), the register is as it was', async () => {
      const before = await db.stayEntry.count({
        where: { assignedTeamId: id.B },
      });
      const res = await agent('officer')
        .post(E)
        .send(form('SUSPENSION', { assignedTeamId: id.B }));
      expect([[400, 403].includes(res.status), codeOf(res)]).toEqual([
        true,
        'STAY_CUSTODY_OUT_OF_REACH',
      ]);
      expect(
        await db.stayEntry.count({ where: { assignedTeamId: id.B } }),
      ).toBe(before);
    });
  });

  // ------------------------------------------------------------------------------------------------------------------
  // 4. Scope of every read path (AC-75, AC-76, AC-96): an entry of another team is on none of them.
  // ------------------------------------------------------------------------------------------------------------------
  describe('every read path stops at the scope: an entry of a team outside the reach of the reader', () => {
    let inside: StayEntry;
    let outside: StayEntry;
    const marker = () => `${tag}-scope`;

    beforeAll(async () => {
      const make = (name: string, team: string, keeper: string) =>
        db.stayEntry.create({
          data: {
            code: `${marker()}-${name}`,
            register: 'SUSPENSION',
            recordKind: 'CASE',
            source: 'MANUAL',
            content: `${marker()} ${name}`,
            decisionNumber: `${marker()}/${name}`,
            decisionDate: new Date('2026-03-10T00:00:00.000Z'),
            assignedTeamId: id[team],
            custodyOfficerId: id[keeper],
          },
        });
      inside = await make('in', 'A', 'officer');
      outside = await make('out', 'B', 'nobody');
    });

    const codesOf = (res: request.Response) =>
      (res.body as { items: { code: string }[] }).items.map((i) => i.code);
    const sheetText = async (
      who: Who,
      kind: 'list' | 'layout' | 'full',
    ): Promise<string> => {
      const res = await agent(who)
        .get(`${S}/export/${kind}`)
        .query({
          register: 'SUSPENSION',
          recordKind: 'CASE',
          tk: `*~${marker()}`,
        })
        .buffer(true)
        .parse((response, done) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => done(null, Buffer.concat(chunks)));
        });
      expect(res.status).toBe(200);
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(res.body as never);
      const cells: string[] = [];
      book.eachSheet((sheet) =>
        sheet.eachRow((r) =>
          r.eachCell((cell) => cells.push(JSON.stringify(cell.value ?? ''))),
        ),
      );
      return cells.join('\n');
    };

    it("the list shows the entry of the reader's team and not the other", async () => {
      const res = await agent('officer')
        .get(E)
        .query({
          register: 'SUSPENSION',
          recordKind: 'CASE',
          tk: `*~${marker()}`,
        });
      expect(codesOf(res)).toEqual([inside.code]);
    });

    it("search (tags) finds the entry of the reader's team and never the other, whatever the tag", async () => {
      for (const tk of [`*~${marker()}`, `ma~${outside.code}`]) {
        const res = await agent('officer')
          .get(E)
          .query({ register: 'SUSPENSION', recordKind: 'CASE', tk });
        expect(codesOf(res)).not.toContain(outside.code);
      }
      const found = await agent('officer')
        .get(E)
        .query({
          register: 'SUSPENSION',
          recordKind: 'CASE',
          tk: `ma~${inside.code}`,
        });
      expect(codesOf(found)).toEqual([inside.code]);
    });

    it('the cards count what the list shows: the other team is not in the total, the leadership (reach ALL) counts both', async () => {
      const total = async (who: Who) =>
        (
          (
            await agent(who)
              .get(`${E}/list-stats`)
              .query({
                register: 'SUSPENSION',
                recordKind: 'CASE',
                tk: `*~${marker()}`,
              })
          ).body as { recordKinds: { CASE: number } }
        ).recordKinds.CASE;
      expect(await total('officer')).toBe(1);
      expect(await total('leadership')).toBe(2);
    });

    it("the three exports hold the entry of the reader's team and never the other (the leader for the full one)", async () => {
      expect(await sheetText('officer', 'list')).toContain(inside.code);
      expect(await sheetText('officer', 'list')).not.toContain(outside.code);
      expect(await sheetText('officer', 'layout')).not.toContain(outside.code);
      expect(await sheetText('chief', 'full')).toContain(inside.code);
      expect(await sheetText('chief', 'full')).not.toContain(outside.code);
    });

    it('opening the address of the entry of another team is "not found", on every route that names an entry', async () => {
      for (const suffix of ['', '/history', '/reviews', '/deletion-impact']) {
        const res = await agent('officer').get(`${E}/${outside.id}${suffix}`);
        expect([res.status, codeOf(res)]).toEqual([
          404,
          'STAY_ENTRY_NOT_FOUND',
        ]);
      }
      // A write names it too: not found, and nothing changes.
      const edit = await agent('officer')
        .patch(`${E}/${outside.id}`)
        .send({ expectedUpdatedAt: stampOf(outside), note: 'x' });
      expect([edit.status, codeOf(edit)]).toEqual([
        404,
        'STAY_ENTRY_NOT_FOUND',
      ]);
      expect((await reload(outside.id)).note).toBeNull();
      // The same entry is read by the leadership team (reach ALL).
      expect((await agent('leadership').get(`${E}/${outside.id}`)).status).toBe(
        200,
      );
    });

    it('the pickers: the records an entry of another team could be attached to are not offered for it', async () => {
      const res = await agent('officer').get(
        `${E}/${outside.id}/attachable-records`,
      );
      expect([res.status, codeOf(res)]).toEqual([404, 'STAY_ENTRY_NOT_FOUND']);
    });
  });
});
