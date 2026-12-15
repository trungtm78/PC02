import { ROLE_NAMES } from '../common/constants/role.constants';
import { randomUUID } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import { Client } from 'pg';
import { validate } from 'class-validator';
import type { Prisma, StayEntry } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  NOTHING,
  RECORD_SUBJECTS,
  type PreciseScope,
  type PreciseScopes,
} from '../common/utils/precise-scope';
import { STAY_DIRECTORY_TYPE } from './stay-directory-types';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { CreateStayEntryDto } from './dto/create-stay-entry.dto';
import { UpdateStayEntryDto } from './dto/update-stay-entry.dto';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import { installTriggerSection } from '../common/testing/install-trigger-section';
import { AuthzService } from '../authz/authz.service';
import { AuthzScopeService } from '../authz/authz-scope.service';
import { setEnforcement } from '../authz/enforcement';
import {
  duplicateLockName,
  StayEntryCommandService,
  type CreateStayEntryInput,
} from './stay-entry-command.service';
import { duplicateKey } from './stay-entry.rules';
import {
  STAY_AUDIT,
  STAY_CHANGE_KIND,
  STAY_ERROR,
} from './stay-register.codes';

/**
 * The commands of a register entry typed by hand: create, edit, delete (SPEC L3, L11, BR-01, BR-15, BR-19, BR-20,
 * BR-25, BR-27, BR-39; AC-13, AC-16, AC-17, AC-20, AC-70, AC-71, AC-94, AC-106), ON REAL POSTGRESQL.
 *
 * Expected values come from the SPEC, not from running the code:
 *   a create makes one ACTIVE entry of source MANUAL with a code of the decision year; the same request key sent twice
 *   (a double F2, a resend after the network dropped) makes one entry; a key of another command is refused;
 *   the six cells marked * are required; nonsense dates are refused; the discontinuation register takes cases only;
 *   a decision already in the register (same number ignoring spaces and case, same date, same custody unit) is
 *   answered with the entry that has it, and saved when the person confirms;
 *   an edit carries the stamp the person saw: a stale one is refused (409) and the first saver's data stays; every
 *   changed cell is one history row; a custody unit outside the person's reach of changing is refused; a decision date
 *   moved to another year keeps the code;
 *   a delete is for an ACTIVE entry typed by hand or imported, never linked; the confirmation names the code, the number
 *   of accused and of review rows; anything else is refused with the codes that invite archiving.
 *
 * The suite owns the counters of the years 2083 and 2084 of both registers (every decision date here is in those
 * years, the clock is the last day of 2084) and the rows it makes (tagged, or created by its own people).
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const OWN_YEARS = [2083, 2084];
/** The clock of every command: 10:00 on 31 Dec 2084 in Việt Nam. */
const NOW = new Date('2084-12-31T03:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

interface Refusal {
  status: number;
  code: string;
  details: Record<string, unknown>[];
}

/** What a refused command was refused with: the HTTP status, the code and the details. */
async function refusal(promise: Promise<unknown>): Promise<Refusal> {
  const error = await promise.then(
    () => {
      throw new Error('expected the command to be refused');
    },
    (e: unknown) => e,
  );
  const http = error as {
    getStatus?: () => number;
    getResponse?: () => unknown;
  };
  if (!http.getStatus || !http.getResponse) throw error;
  const body = http.getResponse() as {
    code: string;
    details: Record<string, unknown>[];
  };
  return { status: http.getStatus(), code: body.code, details: body.details };
}

run('StayEntryCommandService (manual entries) on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let service: StayEntryCommandService;
  let other: { scratch: ScratchDatabase; service: StayEntryCommandService };
  const tag = `sec-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let n = 0;
  const people = ['officer', 'colleague', 'custodian'] as const;

  const actor = (who: (typeof people)[number] = 'officer') => ({
    id: id[who],
    ipAddress: '10.0.0.9',
    userAgent: 'jest',
  });

  /** Reads teams A and B, changes team A only (the lists of a scope not enforced). */
  const teamA = (): DataScope => ({
    teamIds: [id.A, id.B],
    userIds: [],
    writableTeamIds: [id.A],
    writableUserIds: [],
  });
  /** Reads and changes team B only. */
  const teamB = (): DataScope => ({
    teamIds: [id.B],
    userIds: [],
    writableTeamIds: [id.B],
    writableUserIds: [],
  });

  /** A complete form of the suspension register, a Vụ việc kept by team A; a fresh decision number each call. */
  const form = (
    over: Partial<CreateStayEntryInput> = {},
  ): CreateStayEntryInput => {
    n += 1;
    return {
      register: 'SUSPENSION',
      recordKind: 'INCIDENT',
      crimeId: id.crime,
      content: `${tag} what happened ${n}`,
      decisionNumber: `${n}/${tag}/QĐ-TĐC`,
      decisionDate: day('2084-03-10'),
      receivedOn: day('2084-02-01'),
      reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'],
      legalBasisClause: 'Điểm a khoản 1 Điều 148',
      legalBasisContent: 'Chưa có kết quả giám định',
      assignedTeamId: id.A,
      ...over,
    };
  };

  const create = (
    input: CreateStayEntryInput,
    scope: DataScope | null = teamA(),
    who: (typeof people)[number] = 'officer',
  ) => service.create(actor(who), scope, input, NOW);

  const reload = (entryId: string) =>
    scratch.db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });
  const mine = () =>
    scratch.db.stayEntry.findMany({
      where: { createdById: { in: people.map((p) => id[p]) } },
      orderBy: { createdAt: 'asc' },
    });
  const changesOf = (entryId: string) =>
    scratch.db.stayEntryChange.findMany({
      where: { entryId },
      orderBy: { changedAt: 'asc' },
    });
  const auditsOf = (entryId: string) =>
    scratch.db.auditLog.findMany({
      where: { subjectId: entryId },
      orderBy: { createdAt: 'asc' },
    });
  /** An entry written straight to the table (a source the form cannot make), tagged by its code. */
  const seeded = (over: Partial<Prisma.StayEntryUncheckedCreateInput> = {}) => {
    n += 1;
    return scratch.db.stayEntry.create({
      data: {
        code: `${tag}-seeded-${n}`,
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        source: 'MANUAL',
        crimeId: id.crime,
        content: `${tag} seeded ${n}`,
        decisionNumber: `${n}/${tag}/seeded`,
        decisionDate: day('2084-04-04'),
        assignedTeamId: id.A,
        ...over,
      },
    });
  };

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    const role = await db.role.create({ data: { name: `${tag}-officer` } });
    // The read policy of the registers asks the right to read the register and the records linked to its entries.
    const permissionId = async (action: string, subject: string) =>
      (
        await db.permission.upsert({
          where: { action_subject: { action, subject } },
          update: {},
          create: { action, subject },
        })
      ).id;
    const READS = [
      ['read', 'SuspensionEntry'],
      ['read', 'DiscontinuationEntry'],
      ['read', 'Incident'],
      ['read', 'Case'],
    ] as const;
    for (const [action, subject] of READS)
      await db.rolePermission.create({
        data: {
          roleId: role.id,
          permissionId: await permissionId(action, subject),
        },
      });
    // The same, and the right to read restricted cases.
    id.sensitiveRole = (
      await db.role.create({ data: { name: `${tag}-sensitive` } })
    ).id;
    for (const [action, subject] of [
      ...READS,
      ['read_sensitive', 'CaseGovernance'],
    ] as const)
      await db.rolePermission.create({
        data: {
          roleId: id.sensitiveRole,
          permissionId: await permissionId(action, subject),
        },
      });
    id.sensitive = (
      await db.user.create({
        data: {
          username: `${tag}-sensitive`,
          passwordHash: 'x',
          roleId: id.sensitiveRole,
        },
      })
    ).id;
    for (const who of people) {
      id[who] = (
        await db.user.create({
          data: {
            username: `${tag}-${who}`,
            passwordHash: 'x',
            roleId: role.id,
          },
        })
      ).id;
    }
    for (const team of ['A', 'B', 'C']) {
      id[team] = (
        await db.team.create({
          data: { code: `${tag}-${team}`, name: `${tag} Tổ ${team}` },
        })
      ).id;
    }
    id.stopped = (
      await db.team.create({
        data: {
          code: `${tag}-stopped`,
          name: `${tag} Tổ đã ngừng`,
          status: 'INACTIVE',
        },
      })
    ).id;
    id.crime = (
      await db.crime.create({
        data: {
          code: `${tag}-C`,
          name: `${tag} crime`,
          articleNo: 998,
          chapter: 'XIV',
        },
      })
    ).id;
    const item = async (
      type: string,
      code: string,
      over: Partial<Prisma.DirectoryUncheckedCreateInput> = {},
    ) =>
      (
        await db.directory.create({
          data: {
            type,
            code: `${tag}-${code}`,
            name: `${tag} ${code}`,
            ...over,
          },
        })
      ).id;
    id.fileStatus = await item(STAY_DIRECTORY_TYPE.FILE_STATUS, 'KD');
    id.fileStatusOff = await item(STAY_DIRECTORY_TYPE.FILE_STATUS, 'OFF');
    id.province = await item('PROVINCE', 'P');
    id.caseResult = await item(STAY_DIRECTORY_TYPE.RESOLUTION_RESULT, 'CASE', {
      metadata: { recordKinds: ['CASE'] },
    });
    id.anyResult = await item(STAY_DIRECTORY_TYPE.RESOLUTION_RESULT, 'ANY');
    // The read policy takes the reader's reach from the server (`stayReadWhere`), not from the scope a test hands the
    // command: the people sit in the three teams, so the server lets them READ there, and each test's scope decides
    // what they may change.
    await db.userTeam.createMany({
      data: people.flatMap((who) =>
        ['A', 'B', 'C'].map((team) => ({ userId: id[who], teamId: id[team] })),
      ),
    });
    // Somebody the server lets read team A only.
    id.readerA = (
      await db.user.create({
        data: {
          username: `${tag}-readerA`,
          passwordHash: 'x',
          roleId: role.id,
        },
      })
    ).id;
    await db.userTeam.create({ data: { userId: id.readerA, teamId: id.A } });
    const audit = new AuditService(db as never);
    service = new StayEntryCommandService(db as never, audit);
    // A second application instance on its own connections: two commands that truly run at the same time.
    const otherScratch = await openScratchDatabase(url!);
    other = {
      scratch: otherScratch,
      service: new StayEntryCommandService(
        otherScratch.db as never,
        new AuditService(otherScratch.db as never),
      ),
    };
  });

  afterAll(async () => {
    const { db, pg } = scratch;
    try {
      const userIds = (
        await db.user.findMany({
          where: { username: { startsWith: tag } },
          select: { id: true },
        })
      ).map((u) => u.id);
      const entries = (
        await db.stayEntry.findMany({
          where: {
            OR: [
              { createdById: { in: userIds } },
              { code: { startsWith: tag } },
            ],
          },
          select: { id: true },
        })
      ).map((e) => e.id);
      await db.auditLog.deleteMany({
        where: {
          OR: [{ userId: { in: userIds } }, { subjectId: { in: entries } }],
        },
      });
      // Accused, reviews, changes and batch rows go with their entry (cascade).
      await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
      await db.subject.deleteMany({ where: { fullName: { startsWith: tag } } });
      await db.case.deleteMany({ where: { name: { startsWith: tag } } });
      await db.userTeam.deleteMany({
        where: { user: { username: { startsWith: tag } } },
      });
      await db.stayImportBatch.deleteMany({
        where: { createdById: { in: userIds } },
      });
      await db.directory.deleteMany({
        where: { code: { startsWith: tag } },
      });
      await db.crime.deleteMany({ where: { code: { startsWith: tag } } });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      await pg.query(
        `DELETE FROM stay_code_counters WHERE year = ANY($1::int[])`,
        [OWN_YEARS],
      );
    } finally {
      await other.scratch.close();
      await scratch.close();
    }
  });

  // ── Create (L3, AC-13, AC-16, AC-17, AC-94) ─────────────────────────────────────────────────────────────────────

  describe('create', () => {
    it('makes one ACTIVE entry of source MANUAL with a TDC code of the decision year, its history row and audit line (AC-16)', async () => {
      const input = form({ custodyOfficerId: id.custodian });
      const result = await create(input);
      expect(result.created).toBe(true);
      const entry = await reload(result.entry.id);
      expect(entry).toMatchObject({
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        source: 'MANUAL',
        status: 'ACTIVE',
        sequenceNo: 1,
        incidentId: null,
        caseId: null,
        decisionNumber: input.decisionNumber,
        decisionDate: day('2084-03-10'),
        assignedTeamId: id.A,
        custodyOfficerId: id.custodian,
        missingInfo: false,
        missingDecision: false,
        officerUnassigned: false,
        everLinked: false,
        createdById: id.officer,
      });
      expect(entry.code).toMatch(/^TDC-2084-\d{5}$/);
      const changes = await changesOf(entry.id);
      expect(changes).toHaveLength(1);
      expect(changes[0]).toMatchObject({
        kind: STAY_CHANGE_KIND.CREATE,
        changedById: id.officer,
      });
      const audits = await auditsOf(entry.id);
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: STAY_AUDIT.ENTRY_CREATED,
        subject: 'SuspensionEntry',
        userId: id.officer,
        ipAddress: '10.0.0.9',
      });
      // BR-24: metadata only, never the content of the case.
      expect(JSON.stringify(audits[0].metadata)).not.toContain(tag);
      expect(audits[0].metadata).toMatchObject({ code: entry.code });
    });

    it('trims the cells, flags an entry without a custody officer "Chưa gán cán bộ"', async () => {
      const result = await create(
        form({ decisionNumber: '  77/QĐ-x  ', content: `  ${tag} spaced  ` }),
      );
      const entry = await reload(result.entry.id);
      expect(entry.decisionNumber).toBe('77/QĐ-x');
      expect(entry.content).toBe(`${tag} spaced`);
      expect(entry.officerUnassigned).toBe(true);
    });

    it('refuses a form with the cells marked * left blank, naming every one, and writes nothing (AC-13)', async () => {
      const before = (await mine()).length;
      const r = await refusal(
        create(
          form({
            crimeId: null,
            content: '   ',
            decisionNumber: undefined,
            decisionDate: null,
            assignedTeamId: null,
          }),
        ),
      );
      expect(r.status).toBe(400);
      expect(r.code).toBe(STAY_ERROR.REQUIRED_FIELD_MISSING);
      expect(r.details).toEqual([
        { field: 'crimeId' },
        { field: 'content' },
        { field: 'decisionNumber' },
        { field: 'decisionDate' },
        { field: 'assignedTeamId' },
      ]);
      expect(await mine()).toHaveLength(before);
    });

    it('refuses data that makes no sense: a decision in the future, before the receipt (AC-79)', async () => {
      expect(
        (await refusal(create(form({ decisionDate: day('2085-01-01') })))).code,
      ).toBe(STAY_ERROR.DECISION_DATE_IN_FUTURE);
      expect(
        (
          await refusal(
            create(
              form({
                decisionDate: day('2084-01-10'),
                receivedOn: day('2084-02-01'),
              }),
            ),
          )
        ).code,
      ).toBe(STAY_ERROR.DECISION_DATE_BEFORE_RECEIPT);
      expect(
        (await refusal(create(form({ decisionNumber: `${'9'.repeat(51)}` }))))
          .code,
      ).toBe(STAY_ERROR.DECISION_NUMBER_TOO_LONG);
    });

    it('refuses a directory value that does not exist, a stopped team and a reason outside the catalogue (AC-79, AC-110)', async () => {
      const cases: [Partial<CreateStayEntryInput>, string][] = [
        [{ crimeId: 'no-such-crime' }, 'crimeId'],
        [{ assignedTeamId: id.stopped }, 'assignedTeamId'],
        [{ assignedTeamId: 'no-such-team' }, 'assignedTeamId'],
        [{ custodyOfficerId: 'no-such-user' }, 'custodyOfficerId'],
        [{ fileStatusId: 'no-such-entry' }, 'fileStatusId'],
        [{ resolutionResultId: 'no-such-entry' }, 'resolutionResultId'],
        [{ reasonCodes: ['NOT_A_REASON'] }, 'reasonCodes'],
        // A reason of the cases' catalogue is not one of the incidents'.
        [{ reasonCodes: ['CHUA_XAC_DINH_BI_CAN'] }, 'reasonCodes'],
      ];
      for (const [over, field] of cases) {
        const r = await refusal(create(form(over), null));
        expect([r.code, r.details]).toEqual([
          STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN,
          [{ field }],
        ]);
      }
      const ok = await create(
        form({
          fileStatusId: id.fileStatus,
          recordKind: 'CASE',
          reasonCodes: ['CHUA_XAC_DINH_BI_CAN'],
        }),
      );
      expect((await reload(ok.entry.id)).fileStatusId).toBe(id.fileStatus);
    });

    it("a directory item must be of the register's own type, offered for the kind of record, and switched on when chosen", async () => {
      for (const [over, field] of [
        // An item of another directory (a province) is not a file status.
        [{ fileStatusId: id.province }, 'fileStatusId'],
        // A file status is not a resolution result.
        [{ resolutionResultId: id.fileStatus }, 'resolutionResultId'],
        // A result offered for cases only is not one of an incident.
        [{ resolutionResultId: id.caseResult }, 'resolutionResultId'],
      ] as [Partial<CreateStayEntryInput>, string][]) {
        const r = await refusal(create(form(over), null));
        expect([r.code, r.details]).toEqual([
          STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN,
          [{ field }],
        ]);
      }
      const ok = await create(
        form({
          fileStatusId: id.fileStatusOff,
          resolutionResultId: id.anyResult,
        }),
      );
      const caseOk = await create(
        form({
          recordKind: 'CASE',
          reasonCodes: [],
          resolutionResultId: id.caseResult,
        }),
      );
      expect((await reload(caseOk.entry.id)).resolutionResultId).toBe(
        id.caseResult,
      );
      // The item is switched off afterwards: the entry pointing at it still saves; choosing it again is refused.
      await scratch.db.directory.update({
        where: { id: id.fileStatusOff },
        data: { isActive: false },
      });
      await service.update(
        actor(),
        teamA(),
        ok.entry.id,
        { expectedUpdatedAt: ok.entry.updatedAt, note: 'still saves' },
        NOW,
      );
      expect((await reload(ok.entry.id)).note).toBe('still saves');
      const again = await refusal(
        create(form({ fileStatusId: id.fileStatusOff })),
      );
      expect(again.details).toEqual([{ field: 'fileStatusId' }]);
    });

    it('the discontinuation register takes cases only (AC-94), and gives them a DC code', async () => {
      const r = await refusal(
        create(
          form({
            register: 'DISCONTINUATION',
            recordKind: 'INCIDENT',
            reasonCodes: [],
          }),
        ),
      );
      expect([r.status, r.code]).toEqual([
        400,
        STAY_ERROR.REGISTER_RECORD_KIND_INVALID,
      ]);
      const ok = await create(
        form({
          register: 'DISCONTINUATION',
          recordKind: 'CASE',
          reasonCodes: [],
        }),
      );
      const entry = await reload(ok.entry.id);
      expect(entry.code).toMatch(/^DC-2084-\d{5}$/);
      const audits = await auditsOf(entry.id);
      expect(audits[0].subject).toBe('DiscontinuationEntry');
    });

    it("refuses a custody unit outside the person's reach of changing (AC-106, matrix)", async () => {
      const r = await refusal(create(form({ assignedTeamId: id.B })));
      expect([r.status, r.code, r.details]).toEqual([
        400,
        STAY_ERROR.CUSTODY_OUT_OF_REACH,
        [{ field: 'assignedTeamId' }],
      ]);
      // An administrator (no scope) reaches every team.
      expect((await create(form({ assignedTeamId: id.B }), null)).created).toBe(
        true,
      );
    });

    it('the same request key twice makes one entry: the second answer is the first entry (AC-16, E-16)', async () => {
      const input = form({ requestKey: `${tag}-twice` });
      const first = await create(input);
      const second = await create(input);
      expect(second).toEqual({ entry: first.entry, created: false });
      expect(
        await scratch.db.stayEntry.count({
          where: { requestKey: `${tag}-twice` },
        }),
      ).toBe(1);
      expect(await changesOf(first.entry.id)).toHaveLength(1);
    });

    it('a save that meets, while writing, the same key saved meanwhile by the first send is answered with that entry', async () => {
      const key = `${tag}-race`;
      // The first send, still uncommitted on another connection when the second arrives: the second passes the look-up
      // of the key (it cannot see the first yet), and meets the unique key while writing its own entry.
      const first = new Client({ connectionString: url! });
      await first.connect();
      let second: Awaited<ReturnType<typeof create>>;
      let firstId: string;
      try {
        await first.query('BEGIN');
        const { rows } = await first.query<{ id: string; pid: number }>(
          `INSERT INTO stay_entries (id, code, register, "recordKind", source, "reasonCodes", "requestKey", "createdById", "assignedTeamId", "updatedAt")
           VALUES ($1, $2, 'SUSPENSION', 'INCIDENT', 'MANUAL', '{}', $3, $4, $5, NOW())
           RETURNING id, pg_backend_pid() AS pid`,
          [`${tag}-first-send`, `${tag}-first-send`, key, id.officer, id.A],
        );
        firstId = rows[0].id;
        const saving = create(form({ requestKey: key }));
        for (let waited = 0; ; waited += 20) {
          const blocked = await first.query<{ n: string }>(
            `SELECT count(*) AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))`,
            [rows[0].pid],
          );
          if (Number(blocked.rows[0].n) >= 1) break;
          if (waited > 10_000)
            throw new Error('the second save never met the first');
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        await first.query('COMMIT');
        second = await saving;
      } finally {
        await first.end();
      }
      expect(second.created).toBe(false);
      expect(second.entry.id).toBe(firstId);
      expect(
        await scratch.db.stayEntry.count({ where: { requestKey: key } }),
      ).toBe(1);
    });

    it("a request key used by another command is refused, never answered with somebody else's entry", async () => {
      await create(form({ requestKey: `${tag}-taken` }));
      const byOther = await refusal(
        create(form({ requestKey: `${tag}-taken` }), teamA(), 'colleague'),
      );
      expect([byOther.status, byOther.code]).toEqual([
        409,
        STAY_ERROR.ENTRY_REQUEST_KEY_REUSED,
      ]);
      const otherRegister = await refusal(
        create(
          form({
            requestKey: `${tag}-taken`,
            register: 'DISCONTINUATION',
            recordKind: 'CASE',
            reasonCodes: [],
          }),
        ),
      );
      expect(otherRegister.code).toBe(STAY_ERROR.ENTRY_REQUEST_KEY_REUSED);
    });

    it('a decision already in the register is answered with the entry that has it; confirmed, it is saved (AC-17, BR-15)', async () => {
      const first = await create(form({ decisionNumber: `D1/${tag}/QĐ` }));
      const r = await refusal(
        create(form({ decisionNumber: `  d1/${tag.toUpperCase()}/qđ ` })),
      );
      expect([r.status, r.code, r.details]).toEqual([
        409,
        STAY_ERROR.DUPLICATE_DECISION,
        [{ entryId: first.entry.id, code: first.entry.code }],
      ]);
      // Another date, another custody unit, or another kind of record is another decision.
      for (const over of [
        { decisionDate: day('2084-03-11') },
        { assignedTeamId: id.C },
        { recordKind: 'CASE' as const, reasonCodes: [] },
      ]) {
        expect(
          (
            await create(
              form({ decisionNumber: `D1/${tag}/QĐ`, ...over }),
              null,
            )
          ).created,
        ).toBe(true);
      }
      const confirmed = await create(
        form({ decisionNumber: `D1/${tag}/QĐ`, confirmDuplicate: true }),
      );
      expect(confirmed.created).toBe(true);
      expect(confirmed.entry.id).not.toBe(first.entry.id);
      // Two entries have it now, the first one ended: the save is answered with the ACTIVE one.
      await scratch.db.stayEntry.update({
        where: { id: first.entry.id },
        data: { status: 'RESTORED' },
      });
      const again = await refusal(
        create(form({ decisionNumber: `D1/${tag}/QĐ` })),
      );
      expect(again.details).toEqual([
        { entryId: confirmed.entry.id, code: confirmed.entry.code },
      ]);
    });

    it('a duplicate the person may not read is reported without naming it (BR-15, BR-18)', async () => {
      await create(
        form({ decisionNumber: `D2/${tag}`, assignedTeamId: id.C }),
        null,
      );
      // The second saver reads team A only (the server's reach) and may write in C.
      const r = await refusal(
        service.create(
          { ...actor(), id: id.readerA },
          {
            teamIds: [id.A],
            userIds: [],
            writableTeamIds: [id.A, id.C],
            writableUserIds: [],
          },
          form({ decisionNumber: `D2/${tag}`, assignedTeamId: id.C }),
          NOW,
        ),
      );
      expect([r.code, r.details]).toEqual([
        STAY_ERROR.DUPLICATE_DECISION,
        [{ visible: false }],
      ]);
    });

    it('the body of the form, validated as the route will validate it, is what the service takes', async () => {
      const dto = plainToInstance(CreateStayEntryDto, {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        crimeId: id.crime,
        content: `${tag} from the body`,
        decisionNumber: `B1/${tag}`,
        decisionDate: '2084-05-06',
        receivedOn: '2084-05-01',
        occurredOn: '2084-04-30',
        severity: 'NGHIEM_TRONG',
        reasonCodes: ['BAT_KHA_KHANG'],
        assignedTeamId: id.A,
        requestKey: `${tag}-body`,
      });
      expect(
        await validate(dto, { whitelist: true, forbidNonWhitelisted: true }),
      ).toEqual([]);
      const entry = await reload((await create(dto)).entry.id);
      expect(entry).toMatchObject({
        decisionDate: day('2084-05-06'),
        receivedOn: day('2084-05-01'),
        occurredOn: day('2084-04-30'),
        severity: 'NGHIEM_TRONG',
      });
      const bad = plainToInstance(CreateStayEntryDto, {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        decisionDate: '2084-02-31',
        reasonCodes: 'x',
      });
      const errors = await validate(bad);
      expect(errors.map((e) => e.property).sort()).toEqual([
        'decisionDate',
        'reasonCodes',
      ]);
    });
  });

  // ── Edit (L11, AC-13, AC-20, AC-106) ────────────────────────────────────────────────────────────────────────────

  describe('edit', () => {
    const edit = (
      entry: Pick<StayEntry, 'id' | 'updatedAt'>,
      changes: Record<string, unknown>,
      scope: DataScope | null = teamA(),
      who: (typeof people)[number] = 'officer',
    ) =>
      service.update(
        actor(who),
        scope,
        entry.id,
        { expectedUpdatedAt: entry.updatedAt, ...changes },
        NOW,
      );

    it('writes the changed cells, one history row each with the old and the new value, and one audit line naming the cells', async () => {
      const { entry } = await create(form());
      const updated = await edit(entry, {
        content: `${tag} corrected`,
        occurredOn: '2084-01-15',
        reasonCodes: ['BAT_KHA_KHANG', 'CAN_CU_KHAC'],
        note: entry.note, // unchanged: no row
        decisionNumber: ` ${entry.decisionNumber} `, // the same once trimmed: no row
      });
      expect(updated.updatedAt.getTime()).toBeGreaterThan(
        entry.updatedAt.getTime(),
      );
      const stored = await reload(entry.id);
      expect(stored).toMatchObject({
        content: `${tag} corrected`,
        occurredOn: day('2084-01-15'),
        reasonCodes: ['BAT_KHA_KHANG', 'CAN_CU_KHAC'],
      });
      const rows = (await changesOf(entry.id)).filter(
        (c) => c.kind === STAY_CHANGE_KIND.UPDATE,
      );
      expect(
        rows.map((c) => [c.field, c.oldValue, c.newValue, c.changedById]),
      ).toEqual(
        expect.arrayContaining([
          ['content', entry.content, `${tag} corrected`, id.officer],
          ['occurredOn', null, '2084-01-15', id.officer],
          [
            'reasonCodes',
            ['CHUA_CO_KET_QUA_GIAM_DINH'],
            ['BAT_KHA_KHANG', 'CAN_CU_KHAC'],
            id.officer,
          ],
        ]),
      );
      expect(rows).toHaveLength(3);
      const audits = await auditsOf(entry.id);
      expect(audits.map((a) => a.action)).toEqual([
        STAY_AUDIT.ENTRY_CREATED,
        STAY_AUDIT.ENTRY_UPDATED,
      ]);
      expect(audits[1].metadata).toMatchObject({
        code: entry.code,
        fields: ['content', 'occurredOn', 'reasonCodes'],
      });
      expect(JSON.stringify(audits[1].metadata)).not.toContain(tag);
    });

    it('nothing changed: nothing is written', async () => {
      const { entry } = await create(form());
      const same = await edit(entry, { content: entry.content });
      expect(same.updatedAt).toEqual(entry.updatedAt);
      expect(await changesOf(entry.id)).toHaveLength(1);
      expect(await auditsOf(entry.id)).toHaveLength(1);
    });

    it("two people edit at once: the later save is refused (409) and the first saver's data stays (AC-20)", async () => {
      const { entry } = await create(form());
      const seenByBoth = await reload(entry.id);
      await edit(seenByBoth, { content: `${tag} first saver` });
      const r = await refusal(
        edit(
          seenByBoth,
          { content: `${tag} second saver` },
          teamA(),
          'colleague',
        ),
      );
      const stored = await reload(entry.id);
      expect([r.status, r.code]).toEqual([409, STAY_ERROR.ENTRY_CHANGED]);
      expect(r.details).toEqual([
        { updatedAt: stored.updatedAt.toISOString() },
      ]);
      expect(stored.content).toBe(`${tag} first saver`);
    });

    it('two saves of the same stamp at the same moment: one wins, the other is refused', async () => {
      const { entry } = await create(form());
      const results = await Promise.allSettled([
        edit(entry, { note: 'one' }),
        other.service.update(
          actor('colleague'),
          teamA(),
          entry.id,
          { expectedUpdatedAt: entry.updatedAt, note: 'two' },
          NOW,
        ),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      const rejected = results.find(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      )!;
      expect(
        (rejected.reason as { getResponse(): { code: string } }).getResponse()
          .code,
      ).toBe(STAY_ERROR.ENTRY_CHANGED);
    });

    it('moving the decision date to another year keeps the code (AC-106, BR-39)', async () => {
      const { entry } = await create(form());
      await edit(entry, {
        decisionDate: day('2083-12-20'),
        receivedOn: day('2083-12-01'),
      });
      const stored = await reload(entry.id);
      expect(stored.decisionDate).toEqual(day('2083-12-20'));
      expect(stored.code).toBe(entry.code);
      expect(stored.code).toMatch(/^TDC-2084-/);
    });

    it('a custody unit outside the reach of changing is refused; one within it is written (AC-106)', async () => {
      const { entry } = await create(form());
      const r = await refusal(edit(entry, { assignedTeamId: id.B }));
      expect([r.status, r.code, r.details]).toEqual([
        400,
        STAY_ERROR.CUSTODY_OUT_OF_REACH,
        [{ field: 'assignedTeamId' }],
      ]);
      expect((await reload(entry.id)).assignedTeamId).toBe(id.A);
      // A stopped team is not chosen again (E-05).
      expect(
        (await refusal(edit(entry, { assignedTeamId: id.stopped }, null))).code,
      ).toBe(STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN);
      // The administrator moves it; a custody officer is assigned and the flag goes.
      await edit(
        entry,
        { assignedTeamId: id.B, custodyOfficerId: id.custodian },
        null,
      );
      const moved = await reload(entry.id);
      expect(moved).toMatchObject({
        assignedTeamId: id.B,
        custodyOfficerId: id.custodian,
        officerUnassigned: false,
      });
      // Team B gives the entry another custody officer within its own team; taking the officer away raises the flag.
      await edit(moved, { custodyOfficerId: id.colleague }, teamB());
      await edit(await reload(entry.id), { custodyOfficerId: null }, teamB());
      expect(await reload(entry.id)).toMatchObject({
        custodyOfficerId: null,
        officerUnassigned: true,
      });
    });

    it('an entry the person cannot read, or can read but not change, is not found for them (AC-74)', async () => {
      const { entry } = await create(form({ assignedTeamId: id.B }), null);
      // Team A reads team B but does not change it.
      const r = await refusal(edit(entry, { note: 'x' }));
      expect([r.status, r.code]).toEqual([404, STAY_ERROR.ENTRY_NOT_FOUND]);
      const none = await refusal(
        edit(
          entry,
          { note: 'x' },
          {
            teamIds: [id.C],
            userIds: [],
            writableTeamIds: [id.C],
            writableUserIds: [],
          },
        ),
      );
      expect(none.code).toBe(STAY_ERROR.ENTRY_NOT_FOUND);
      expect(
        (await refusal(edit({ id: 'no-such-entry', updatedAt: NOW }, {}))).code,
      ).toBe(STAY_ERROR.ENTRY_NOT_FOUND);
      // Team B changes its own.
      await edit(entry, { note: 'by B' }, teamB());
      expect((await reload(entry.id)).note).toBe('by B');
    });

    describe('an entry of a stopped team (E-05, AC-110)', () => {
      /**
       * A stopped team is in nobody's reach except the administrator's (the rule of the whole system), so it is an
       * administrator who opens such an entry and moves it to a working team.
       */
      beforeAll(async () => {
        const { db } = scratch;
        const role = await db.role.upsert({
          where: { name: ROLE_NAMES.ADMIN },
          update: {},
          create: { name: ROLE_NAMES.ADMIN },
        });
        for (const permission of await db.permission.findMany({
          where: {
            subject: { in: ['SuspensionEntry', 'Incident', 'Case'] },
            action: 'read',
          },
        }))
          await db.rolePermission.upsert({
            where: {
              roleId_permissionId: {
                roleId: role.id,
                permissionId: permission.id,
              },
            },
            update: {},
            create: { roleId: role.id, permissionId: permission.id },
          });
        id.admin = (
          await db.user.create({
            data: {
              username: `${tag}-admin`,
              passwordHash: 'x',
              roleId: role.id,
            },
          })
        ).id;
      });
      const editAsAdmin = (
        entry: Pick<StayEntry, 'id' | 'updatedAt'>,
        changes: Record<string, unknown>,
      ) =>
        service.update(
          { id: id.admin, ipAddress: '10.0.0.9', userAgent: 'jest' },
          null,
          entry.id,
          { expectedUpdatedAt: entry.updatedAt, ...changes },
          NOW,
        );
      /** Reads and changes team B and `team`: the person who makes the entry while its team works. */
      const reaching = (team: { id: string }): DataScope => ({
        teamIds: [team.id, id.B],
        userIds: [],
        writableTeamIds: [team.id, id.B],
        writableUserIds: [],
      });
      /** An entry kept by a team of its own, which is stopped after the entry was made (the admin's "ngừng tổ"). */
      const ofStoppedTeam = async (status: 'INACTIVE' | 'ARCHIVED') => {
        n += 1;
        const team = await scratch.db.team.create({
          data: { code: `${tag}-st${n}`, name: `${tag} Tổ dừng ${n}` },
        });
        // The server lets the people read where they sit (the read policy), the scope below lets them change.
        await scratch.db.userTeam.createMany({
          data: people.map((who) => ({ userId: id[who], teamId: team.id })),
        });
        const { entry } = await create(
          form({ assignedTeamId: team.id }),
          reaching(team),
        );
        // `isActive` is what the read scope looks at; the trigger `teams_status_sync` keeps it in step with `status` in
        // a migrated database, and a `db push` database (the CI gate) has no trigger, so the spec says both.
        await scratch.db.team.update({
          where: { id: team.id },
          data: { status, isActive: false },
        });
        return { entry: await reload(entry.id), team };
      };

      it('a save that leaves the unit on the stopped team is refused at the unit cell, whatever else it changes; the cells are not written', async () => {
        for (const status of ['INACTIVE', 'ARCHIVED'] as const) {
          const { entry } = await ofStoppedTeam(status);
          const r = await refusal(
            editAsAdmin(entry, { note: 'typed before saving' }),
          );
          expect([r.status, r.code, r.details]).toEqual([
            400,
            STAY_ERROR.UNIT_STOPPED,
            [{ field: 'assignedTeamId' }],
          ]);
          const stored = await reload(entry.id);
          expect(stored.note).toBe(entry.note);
          expect(stored.updatedAt).toEqual(entry.updatedAt);
          expect(
            (await changesOf(entry.id)).filter((c) => c.field === 'note'),
          ).toEqual([]);
        }
      });

      it('choosing a working team in the same save writes it with the other cells; the stopped team is named in the history', async () => {
        const { entry, team } = await ofStoppedTeam('INACTIVE');
        await editAsAdmin(entry, {
          assignedTeamId: id.B,
          note: 'moved to a working team',
        });
        expect(await reload(entry.id)).toMatchObject({
          assignedTeamId: id.B,
          note: 'moved to a working team',
        });
        const unit = (await changesOf(entry.id)).find(
          (c) => c.field === 'assignedTeamId',
        );
        expect([unit?.oldValue, unit?.newValue]).toEqual([team.id, id.B]);
      });

      it('choosing another stopped team is refused as an unknown value, as it was', async () => {
        const { entry } = await ofStoppedTeam('INACTIVE');
        expect(
          (await refusal(editAsAdmin(entry, { assignedTeamId: id.stopped })))
            .code,
        ).toBe(STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN);
      });

      it('the officer of a stopped team no longer finds its entry', async () => {
        const { entry, team } = await ofStoppedTeam('INACTIVE');
        expect(
          (
            await refusal(
              edit(entry, { note: 'by the officer' }, reaching(team)),
            )
          ).code,
        ).toBe(STAY_ERROR.ENTRY_NOT_FOUND);
      });

      it('a restored entry keeps only its note editable, so it stays saveable while its team is stopped', async () => {
        const { entry } = await ofStoppedTeam('INACTIVE');
        await scratch.db.stayEntry.update({
          where: { id: entry.id },
          data: { status: 'RESTORED', endedAt: NOW },
        });
        await editAsAdmin(await reload(entry.id), {
          note: 'note of a restored',
        });
        expect((await reload(entry.id)).note).toBe('note of a restored');
      });
    });

    it('a required cell emptied is refused; a nonsense date changed is refused (AC-13, AC-79)', async () => {
      const { entry } = await create(form());
      const r = await refusal(edit(entry, { content: '  ', crimeId: null }));
      expect([r.code, r.details]).toEqual([
        STAY_ERROR.REQUIRED_FIELD_MISSING,
        [{ field: 'crimeId' }, { field: 'content' }],
      ]);
      expect(
        (await refusal(edit(entry, { decisionDate: day('2085-02-02') }))).code,
      ).toBe(STAY_ERROR.DECISION_DATE_IN_FUTURE);
      expect(
        (await refusal(edit(entry, { occurredOn: day('2084-02-02') }))).code,
      ).toBe(STAY_ERROR.OCCURRED_AFTER_RECEIPT);
      expect((await reload(entry.id)).content).toBe(entry.content);
    });

    it('an entry flagged "Thiếu thông tin" saves when another cell is changed; the flag goes once the six are filled (AC-13)', async () => {
      const legacy = await seeded({
        source: 'LEGACY',
        content: null,
        decisionNumber: null,
        missingInfo: true,
        missingDecision: true,
        decisionDate: day('2079-01-01'),
        receivedOn: day('2079-02-01'), // old data that makes no sense: not checked when untouched
      });
      await edit(legacy, { note: 'only the note' });
      expect((await reload(legacy.id)).missingInfo).toBe(true);
      // A filled cell changed to blank is still refused; an empty one sent empty is no change.
      const blank = await refusal(
        edit(await reload(legacy.id), { crimeId: null, content: ' ' }),
      );
      expect(blank.details).toEqual([{ field: 'crimeId' }]);
      await edit(await reload(legacy.id), {
        content: `${tag} filled`,
        decisionNumber: `L1/${tag}`,
      });
      const filled = await reload(legacy.id);
      expect(filled).toMatchObject({
        missingInfo: false,
        missingDecision: false,
      });
    });

    it('the body of an edit, validated as the route will validate it, is what the service takes', async () => {
      const { entry } = await create(form());
      const dto = plainToInstance(UpdateStayEntryDto, {
        expectedUpdatedAt: entry.updatedAt.toISOString(),
        assignmentDecisionNumber: `PC/${tag}`,
        assignmentDecisionDate: '2084-02-02',
        severity: null,
      });
      expect(
        await validate(dto, { whitelist: true, forbidNonWhitelisted: true }),
      ).toEqual([]);
      await service.update(actor(), teamA(), entry.id, dto, NOW);
      expect(await reload(entry.id)).toMatchObject({
        assignmentDecisionNumber: `PC/${tag}`,
        assignmentDecisionDate: day('2084-02-02'),
      });
      const missingStamp = await validate(
        plainToInstance(UpdateStayEntryDto, { note: 'x' }),
      );
      expect(missingStamp.map((e) => e.property)).toEqual([
        'expectedUpdatedAt',
      ]);
    });
  });

  // ── The accused of an entry (L11, AC-19, E-13) ──────────────────────────────────────────────────────────────────

  describe('accused', () => {
    /** An entry of a case kept by team A, with the case, and the names the suite scans for in audit and history. */
    const caseEntryWithRecord = async (
      over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
      sensitivity: 'NORMAL' | 'RESTRICTED' = 'NORMAL',
      definition?: string,
    ) => {
      n += 1;
      const record = await scratch.db.case.create({
        data: {
          name: `${tag} case ${n}`,
          assignedTeamId: id.A,
          createdById: id.officer,
          investigatorId: id.officer,
          caseProvenance: 'DIRECT_DISCOVERY',
          sensitivity,
          ...(definition && { fieldDefinitionVersionId: definition }),
        },
      });
      const entry = await seeded({
        recordKind: 'CASE',
        caseId: record.id,
        everLinked: true,
        ...over,
      });
      return { entry, record };
    };
    const subjectOf = (caseId: string, fullName: string) =>
      scratch.db.subject.create({ data: { fullName, caseId } });
    const accusedOf = (entryId: string) =>
      scratch.db.stayEntryAccused.findMany({
        where: { entryId },
        orderBy: { position: 'asc' },
      });
    const save = (
      entry: Pick<StayEntry, 'id' | 'updatedAt'>,
      accused: Record<string, unknown>[],
      more: Record<string, unknown> = {},
      who: (typeof people)[number] = 'officer',
    ) =>
      service.update(
        actor(who),
        teamA(),
        entry.id,
        { expectedUpdatedAt: entry.updatedAt, accused, ...more },
        NOW,
      );
    const NAME_A = `${tag} Nguyen Van Alpha`;
    const NAME_B = `${tag} Tran Thi Beta`;

    it('adds rows in the order sent with their decisions as days; one history row of counts, one audit line naming the cell, never a name; the stamp moves (AC-19, BR-20, BR-24)', async () => {
      const { entry } = await caseEntryWithRecord();
      const saved = await save(entry, [
        {
          fullName: `  ${NAME_A}  `,
          birthYear: 1980,
          prosecutionDecisionNumber: '12/QĐ-KT',
          prosecutionDecisionDate: '2084-02-01',
          stayDecisionNumber: '7/QĐ-TĐC',
          stayDecisionDate: '2084-03-01',
        },
        { fullName: NAME_B },
      ]);
      const rows = await accusedOf(entry.id);
      expect(rows.map((r) => [r.position, r.fullName, r.birthYear])).toEqual([
        [1, NAME_A, 1980],
        [2, NAME_B, null],
      ]);
      expect(rows[0]).toMatchObject({
        prosecutionDecisionNumber: '12/QĐ-KT',
        prosecutionDecisionDate: day('2084-02-01'),
        stayDecisionNumber: '7/QĐ-TĐC',
        stayDecisionDate: day('2084-03-01'),
      });
      expect(saved.updatedAt.getTime()).toBe(NOW.getTime());
      expect((await reload(entry.id)).updatedAt.getTime()).toBe(NOW.getTime());
      const changes = await changesOf(entry.id);
      expect(changes).toHaveLength(1);
      expect(changes[0]).toMatchObject({
        kind: STAY_CHANGE_KIND.ACCUSED_UPDATED,
        oldValue: { count: 0 },
        newValue: { count: 2, added: 2, edited: 0, removed: 0, moved: false },
        changedById: id.officer,
      });
      const audits = await auditsOf(entry.id);
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: STAY_AUDIT.ENTRY_UPDATED,
        metadata: { code: entry.code, fields: ['accused'] },
      });
      // Not a name anywhere in what the log and the history keep.
      const kept = JSON.stringify([changes, audits]);
      for (const name of [NAME_A, NAME_B, '12/QĐ-KT'])
        expect(kept).not.toContain(name);
    });

    it('edits a row (its id kept), moves and removes rows, and empties the list: "nobody accused" is valid (E-13)', async () => {
      const { entry } = await caseEntryWithRecord();
      let current = await save(entry, [
        { fullName: NAME_A, birthYear: 1980 },
        { fullName: NAME_B },
      ]);
      const [first, second] = await accusedOf(entry.id);
      // Swap, rename one, give the other a year.
      current = await save(current, [
        { id: second.id, fullName: `${NAME_B} Bis`, birthYear: 1975 },
        { id: first.id, fullName: NAME_A, birthYear: 1980 },
      ]);
      let rows = await accusedOf(entry.id);
      expect(
        rows.map((r) => [r.id, r.position, r.fullName, r.birthYear]),
      ).toEqual([
        [second.id, 1, `${NAME_B} Bis`, 1975],
        [first.id, 2, NAME_A, 1980],
      ]);
      // Remove the first row of the list; the other keeps its id and becomes the first.
      current = await save(current, [
        { id: first.id, fullName: NAME_A, birthYear: 1980 },
      ]);
      rows = await accusedOf(entry.id);
      expect(rows.map((r) => [r.id, r.position])).toEqual([[first.id, 1]]);
      await save(current, []);
      expect(await accusedOf(entry.id)).toEqual([]);
      const counts = (await changesOf(entry.id)).map((c) => c.newValue);
      expect(counts).toEqual([
        { count: 2, added: 2, edited: 0, removed: 0, moved: false },
        { count: 2, added: 0, edited: 1, removed: 0, moved: true },
        { count: 1, added: 0, edited: 0, removed: 1, moved: true },
        { count: 0, added: 0, edited: 0, removed: 1, moved: false },
      ]);
    });

    it('the list as it was read changes nothing: no row, no history, no audit line, the stamp as it was', async () => {
      const { entry } = await caseEntryWithRecord();
      const first = await save(entry, [{ fullName: NAME_A, birthYear: 1990 }]);
      const [row] = await accusedOf(entry.id);
      const again = await save(first, [
        { id: row.id, fullName: NAME_A, birthYear: 1990 },
      ]);
      expect(again.updatedAt.getTime()).toBe(first.updatedAt.getTime());
      expect(await changesOf(entry.id)).toHaveLength(1);
      expect(await auditsOf(entry.id)).toHaveLength(1);
    });

    it('the list and the cells of the entry in one save: both are written, one audit line names both', async () => {
      const { entry } = await caseEntryWithRecord();
      await save(entry, [{ fullName: NAME_A }], { note: `${tag} together` });
      expect((await reload(entry.id)).note).toBe(`${tag} together`);
      expect(await accusedOf(entry.id)).toHaveLength(1);
      const audits = await auditsOf(entry.id);
      expect(audits).toHaveLength(1);
      expect(audits[0].metadata).toMatchObject({ fields: ['note', 'accused'] });
      expect((await changesOf(entry.id)).map((c) => c.kind).sort()).toEqual([
        STAY_CHANGE_KIND.ACCUSED_UPDATED,
        STAY_CHANGE_KIND.UPDATE,
      ]);
    });

    it('refuses a birth year before 1900 or after this year, naming the row, and writes nothing (AC-19)', async () => {
      const { entry } = await caseEntryWithRecord();
      for (const birthYear of [1899, 2085]) {
        const r = await refusal(
          save(entry, [{ fullName: NAME_A }, { fullName: NAME_B, birthYear }]),
        );
        expect([r.status, r.code, r.details]).toEqual([
          400,
          STAY_ERROR.BIRTH_YEAR_OUT_OF_RANGE,
          [{ field: 'birthYear', position: 2 }],
        ]);
      }
      expect(await accusedOf(entry.id)).toEqual([]);
      expect(await changesOf(entry.id)).toEqual([]);
      // The two ends of the range are accepted.
      await save(entry, [
        { fullName: NAME_A, birthYear: 1900 },
        { fullName: NAME_B, birthYear: 2084 },
      ]);
      expect(await accusedOf(entry.id)).toHaveLength(2);
    });

    it('refuses a row without a name, and writes none of the list (AC-19)', async () => {
      const { entry } = await caseEntryWithRecord();
      const r = await refusal(
        save(entry, [{ fullName: NAME_A }, { fullName: '   ' }]),
      );
      expect([r.status, r.code, r.details]).toEqual([
        400,
        STAY_ERROR.REQUIRED_FIELD_MISSING,
        [{ field: 'fullName' }],
      ]);
      expect(await accusedOf(entry.id)).toEqual([]);
    });

    it('an entry of an incident has no accused to write', async () => {
      const entry = await seeded();
      const r = await refusal(save(entry, [{ fullName: NAME_A }]));
      expect([r.status, r.code]).toEqual([
        400,
        STAY_ERROR.ACCUSED_ONLY_FOR_CASE,
      ]);
      expect(await accusedOf(entry.id)).toEqual([]);
    });

    it("a subject named must be a live subject of THIS entry's case; an entry without a case names none", async () => {
      const { entry, record } = await caseEntryWithRecord();
      const { record: elsewhere } = await caseEntryWithRecord();
      const own = await subjectOf(record.id, `${tag} own subject`);
      const foreign = await subjectOf(elsewhere.id, `${tag} foreign subject`);
      const gone = await scratch.db.subject.create({
        data: {
          fullName: `${tag} gone subject`,
          caseId: record.id,
          deletedAt: NOW,
        },
      });
      for (const subjectId of [foreign.id, gone.id, 'nope']) {
        const r = await refusal(save(entry, [{ fullName: NAME_A, subjectId }]));
        expect([r.status, r.code, r.details]).toEqual([
          400,
          STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN,
          [{ field: 'subjectId' }],
        ]);
      }
      await save(entry, [{ fullName: NAME_A, subjectId: own.id }]);
      expect((await accusedOf(entry.id))[0].subjectId).toBe(own.id);
      // No case, no subject.
      const unlinked = await seeded({ recordKind: 'CASE' });
      const r = await refusal(
        save(unlinked, [{ fullName: NAME_A, subjectId: own.id }]),
      );
      expect(r.code).toBe(STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN);
      // The same without a subject is fine: accused of an entry typed by hand.
      await save(unlinked, [{ fullName: NAME_A }]);
      expect(await accusedOf(unlinked.id)).toHaveLength(1);
    });

    it('a subject deleted since does not block the other cells of its row', async () => {
      const { entry, record } = await caseEntryWithRecord();
      const subject = await subjectOf(record.id, `${tag} later gone`);
      const first = await save(entry, [
        { fullName: NAME_A, subjectId: subject.id },
      ]);
      await scratch.db.subject.update({
        where: { id: subject.id },
        data: { deletedAt: NOW },
      });
      const [row] = await accusedOf(entry.id);
      await save(first, [
        {
          id: row.id,
          fullName: NAME_A,
          subjectId: subject.id,
          birthYear: 1999,
        },
      ]);
      expect((await accusedOf(entry.id))[0].birthYear).toBe(1999);
    });

    it('a stale stamp is refused with the stamp stored now, and the list stays as the first saver left it (BR-20)', async () => {
      const { entry } = await caseEntryWithRecord();
      await save(entry, [{ fullName: NAME_A }]);
      const r = await refusal(save(entry, [{ fullName: NAME_B }]));
      expect([r.status, r.code]).toEqual([409, STAY_ERROR.ENTRY_CHANGED]);
      expect((await accusedOf(entry.id)).map((a) => a.fullName)).toEqual([
        NAME_A,
      ]);
    });

    it('a row of a list the person read before another person removed it is the same refusal', async () => {
      const { entry } = await caseEntryWithRecord();
      const first = await save(entry, [{ fullName: NAME_A }]);
      const [row] = await accusedOf(entry.id);
      await scratch.db.stayEntryAccused.delete({ where: { id: row.id } });
      const r = await refusal(save(first, [{ id: row.id, fullName: NAME_A }]));
      expect([r.status, r.code]).toEqual([409, STAY_ERROR.ENTRY_CHANGED]);
    });

    it('a restored entry keeps its accused: only the note is edited (BR-05, AC-40)', async () => {
      const { entry } = await caseEntryWithRecord({ status: 'RESTORED' });
      const r = await refusal(save(entry, [{ fullName: NAME_A }]));
      expect([r.status, r.code, r.details]).toEqual([
        409,
        STAY_ERROR.ENTRY_RESTORED_NOTE_ONLY,
        [{ field: 'accused' }],
      ]);
      expect(await accusedOf(entry.id)).toEqual([]);
    });

    it("an edit out of the person's reach does not find the entry, accused or not (AC-74)", async () => {
      const { entry } = await caseEntryWithRecord();
      const r = await refusal(
        service.update(
          actor(),
          teamB(),
          entry.id,
          {
            expectedUpdatedAt: entry.updatedAt,
            accused: [{ fullName: NAME_A }],
          },
          NOW,
        ),
      );
      expect([r.status, r.code]).toEqual([404, STAY_ERROR.ENTRY_NOT_FOUND]);
      expect(await accusedOf(entry.id)).toEqual([]);
    });

    describe('under the case field policy (BR-18)', () => {
      let restricted: string;
      beforeAll(async () => {
        restricted = (
          await scratch.db.caseFieldDefinitionVersion.create({
            data: {
              code: `${tag}-accused-policy`,
              status: 'PUBLISHED',
              publishedAt: new Date(),
              authorId: id.officer,
              contentHash: `${tag}-accused-policy`,
              definition: {
                fields: [],
                fieldPolicies: [
                  { key: 'soQuyetDinhKhoiTo', sensitivity: 'RESTRICTED' },
                ],
              },
            },
          })
        ).id;
      });
      afterAll(async () => {
        await scratch.db.stayEntry.deleteMany({
          where: { case: { fieldDefinitionVersionId: restricted } },
        });
        await scratch.db.case.deleteMany({
          where: { fieldDefinitionVersionId: restricted },
        });
        await scratch.db.caseFieldDefinitionVersion.deleteMany({
          where: { id: restricted },
        });
      });

      const withHiddenDecision = async () => {
        const { entry } = await caseEntryWithRecord({}, 'NORMAL', restricted);
        await scratch.db.stayEntryAccused.create({
          data: {
            entryId: entry.id,
            fullName: NAME_A,
            position: 1,
            prosecutionDecisionNumber: `${tag}-SECRET`,
            stayDecisionNumber: 'open-1',
          },
        });
        return entry;
      };

      it('a person who may not read the prosecution number keeps it: a blank sent for it is not a deletion', async () => {
        const entry = await withHiddenDecision();
        const [row] = await accusedOf(entry.id);
        await save(entry, [
          {
            id: row.id,
            fullName: `${NAME_A} Renamed`,
            prosecutionDecisionNumber: null,
            stayDecisionNumber: 'open-2',
          },
        ]);
        expect(await accusedOf(entry.id)).toMatchObject([
          {
            fullName: `${NAME_A} Renamed`,
            prosecutionDecisionNumber: `${tag}-SECRET`,
            stayDecisionNumber: 'open-2',
          },
        ]);
      });

      it('a value sent for it is refused, not stored', async () => {
        const entry = await withHiddenDecision();
        const [row] = await accusedOf(entry.id);
        const error = await save(entry, [
          { id: row.id, fullName: NAME_A, prosecutionDecisionNumber: 'guess' },
        ]).then(
          () => null,
          (e: unknown) => e as { getStatus(): number },
        );
        expect(error?.getStatus()).toBe(403);
        expect((await accusedOf(entry.id))[0].prosecutionDecisionNumber).toBe(
          `${tag}-SECRET`,
        );
      });

      it('a person who may read it changes it', async () => {
        const entry = await withHiddenDecision();
        // Team A sees the case: the sensitive reader holds read_sensitive on it.
        await scratch.db.userTeam.createMany({
          data: [{ userId: id.sensitive, teamId: id.A }],
          skipDuplicates: true,
        });
        const [row] = await accusedOf(entry.id);
        await service.update(
          { ...actor(), id: id.sensitive },
          teamA(),
          entry.id,
          {
            expectedUpdatedAt: entry.updatedAt,
            accused: [
              {
                id: row.id,
                fullName: NAME_A,
                prosecutionDecisionNumber: 'new',
              },
            ],
          },
          NOW,
        );
        expect((await accusedOf(entry.id))[0].prosecutionDecisionNumber).toBe(
          'new',
        );
      });
    });

    it('a new entry of a case takes its accused with it, in order; an incident, a name left blank or a year out of range makes no entry at all', async () => {
      const before = await mine();
      const { entry } = await create(
        form({
          recordKind: 'CASE',
          reasonCodes: [],
          accused: [
            { fullName: NAME_A, birthYear: 1980 },
            { fullName: NAME_B },
          ],
        }),
      );
      expect(
        (await accusedOf(entry.id)).map((a) => [a.position, a.fullName]),
      ).toEqual([
        [1, NAME_A],
        [2, NAME_B],
      ]);
      expect((await changesOf(entry.id)).map((c) => c.kind)).toEqual([
        STAY_CHANGE_KIND.CREATE,
        STAY_CHANGE_KIND.ACCUSED_UPDATED,
      ]);
      expect(JSON.stringify(await auditsOf(entry.id))).not.toContain(NAME_A);
      const after = (await mine()).length;
      expect(after).toBe(before.length + 1);
      for (const [over, code] of [
        [
          { recordKind: 'INCIDENT', accused: [{ fullName: NAME_A }] },
          STAY_ERROR.ACCUSED_ONLY_FOR_CASE,
        ],
        [
          { recordKind: 'CASE', accused: [{ fullName: ' ' }] },
          STAY_ERROR.REQUIRED_FIELD_MISSING,
        ],
        [
          { recordKind: 'CASE', accused: [{ fullName: 'x', birthYear: 1800 }] },
          STAY_ERROR.BIRTH_YEAR_OUT_OF_RANGE,
        ],
        [
          {
            recordKind: 'CASE',
            accused: [{ fullName: 'x', subjectId: 'nope' }],
          },
          STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN,
        ],
      ] as const) {
        const r = await refusal(create(form({ reasonCodes: [], ...over })));
        expect(r.code).toBe(code);
      }
      expect((await mine()).length).toBe(after);
    });

    it('the body, validated as the route will validate it: rows of the list shaped, the list bounded', async () => {
      const ok = plainToInstance(UpdateStayEntryDto, {
        expectedUpdatedAt: NOW.toISOString(),
        accused: [
          {
            id: 'x',
            fullName: 'A',
            birthYear: 1980,
            prosecutionDecisionDate: '2084-02-01',
            subjectId: null,
          },
          {},
        ],
      });
      expect(
        await validate(ok, { whitelist: true, forbidNonWhitelisted: true }),
      ).toEqual([]);
      for (const accused of [
        Array.from({ length: 51 }, () => ({ fullName: 'A' })),
        [{ fullName: 'A', birthYear: 'old' }],
        [{ fullName: 'A', stayDecisionDate: '2084-13-40' }],
        [{ fullName: 'A', unknownCell: 1 }],
        'not a list',
      ]) {
        const bad = plainToInstance(UpdateStayEntryDto, {
          expectedUpdatedAt: NOW.toISOString(),
          accused,
        });
        expect(
          (await validate(bad, { whitelist: true, forbidNonWhitelisted: true }))
            .length,
        ).toBeGreaterThan(0);
      }
    });
  });

  // ── Delete (L11, BR-19, AC-70, AC-71) ───────────────────────────────────────────────────────────────────────────

  describe('delete', () => {
    /** An entry with two accused, three review rows (one correcting another), a batch row and an alert mark. */
    const withChildren = async (
      over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
    ) => {
      const entry = await seeded(over);
      await scratch.db.stayEntryAccused.createMany({
        data: [
          { entryId: entry.id, fullName: `${tag} accused 1`, position: 1 },
          { entryId: entry.id, fullName: `${tag} accused 2`, position: 2 },
        ],
      });
      const wrong = await scratch.db.stayEntryReview.create({
        data: {
          entryId: entry.id,
          reviewedOn: day('2084-05-01'),
          period: 'MONTH',
          createdById: id.officer,
        },
      });
      await scratch.db.stayEntryReview.createMany({
        data: [
          {
            entryId: entry.id,
            reviewedOn: day('2084-05-02'),
            period: 'MONTH',
            correctsReviewId: wrong.id,
            createdById: id.officer,
          },
          {
            entryId: entry.id,
            reviewedOn: day('2084-06-01'),
            period: 'MONTH',
            createdById: id.officer,
          },
        ],
      });
      const batch = await scratch.db.stayImportBatch.create({
        data: {
          kind: 'EXCEL',
          register: 'SUSPENSION',
          createdById: id.officer,
        },
      });
      await scratch.db.stayImportBatchRow.create({
        data: { batchId: batch.id, entryId: entry.id, action: 'ADDED' },
      });
      await scratch.db.stayAlertSent.create({
        data: {
          entryId: entry.id,
          levelGeneration: 1,
          level: 'RED',
          recipientId: id.officer,
        },
      });
      return { entry, batch };
    };

    it('the confirmation names the code, the number of accused and of review rows (AC-70)', async () => {
      const { entry } = await withChildren({ source: 'EXCEL' });
      expect(await service.deletionImpact(actor(), teamA(), entry.id)).toEqual({
        id: entry.id,
        code: entry.code,
        updatedAt: entry.updatedAt,
        accusedCount: 2,
        reviewCount: 3,
      });
    });

    it('deletes an ACTIVE entry typed by hand or imported, children first, the batch kept; one audit line of metadata (AC-70)', async () => {
      const { entry, batch } = await withChildren({ source: 'EXCEL' });
      const result = await service.remove(
        actor(),
        teamA(),
        entry.id,
        entry.updatedAt,
      );
      expect(result).toEqual({
        id: entry.id,
        code: entry.code,
        accusedCount: 2,
        reviewCount: 3,
      });
      expect(
        await scratch.db.stayEntry.findUnique({ where: { id: entry.id } }),
      ).toBeNull();
      for (const count of [
        scratch.db.stayEntryAccused.count({ where: { entryId: entry.id } }),
        scratch.db.stayEntryReview.count({ where: { entryId: entry.id } }),
        scratch.db.stayEntryChange.count({ where: { entryId: entry.id } }),
        scratch.db.stayImportBatchRow.count({ where: { entryId: entry.id } }),
        scratch.db.stayAlertSent.count({ where: { entryId: entry.id } }),
      ])
        expect(await count).toBe(0);
      expect(
        await scratch.db.stayImportBatch.findUnique({
          where: { id: batch.id },
        }),
      ).not.toBeNull();
      const audits = await auditsOf(entry.id);
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: STAY_AUDIT.ENTRY_DELETED,
        subject: 'SuspensionEntry',
        userId: id.officer,
        metadata: expect.objectContaining({
          code: entry.code,
          source: 'EXCEL',
          accusedCount: 2,
          reviewCount: 3,
        }) as unknown,
      });
      expect(JSON.stringify(audits[0].metadata)).not.toContain(
        `${tag} accused`,
      );
    });

    it("a deleted entry's code is never given again (BR-25)", async () => {
      const { entry } = await create(form());
      await service.remove(actor(), teamA(), entry.id, entry.updatedAt);
      const next = await create(form());
      const number = (code: string) => Number(code.slice(-5));
      expect(number(next.entry.code)).toBeGreaterThan(number(entry.code));
    });

    it('an entry ever linked, not ACTIVE, or not typed by hand is refused with the codes that invite archiving, and kept whole (AC-71)', async () => {
      for (const [over, code] of [
        [{ everLinked: true }, STAY_ERROR.DELETE_EVER_LINKED],
        [{ status: 'RESTORED' as const }, STAY_ERROR.DELETE_NOT_ACTIVE],
        [
          { source: 'FROM_INCIDENT' as const },
          STAY_ERROR.DELETE_SOURCE_NOT_HAND_ENTERED,
        ],
        [
          { source: 'LEGACY' as const },
          STAY_ERROR.DELETE_SOURCE_NOT_HAND_ENTERED,
        ],
      ] as const) {
        const { entry } = await withChildren(over);
        const preview = await refusal(
          service.deletionImpact(actor(), teamA(), entry.id),
        );
        const r = await refusal(
          service.remove(actor(), teamA(), entry.id, entry.updatedAt),
        );
        expect([preview.code, r.status, r.code]).toEqual([code, 409, code]);
        expect(
          await scratch.db.stayEntryAccused.count({
            where: { entryId: entry.id },
          }),
        ).toBe(2);
        expect(await reload(entry.id)).toEqual(entry);
      }
    });

    it('deleting reaches as far as the delete permission, not as far as editing: "Sổ: cán bộ" deletes only its own (matrix of section 2)', async () => {
      // Enforced permissions of the officer: read and edit the entries of team A (TEAM_TREE), delete his own (OWN).
      const teamTree: PreciseScope = {
        ...NOTHING,
        tree: {
          teamIds: [id.A],
          userIds: [id.officer],
          includeUnassigned: true,
        },
      };
      const subjects = Object.fromEntries(
        RECORD_SUBJECTS.map((s) => [s, { read: NOTHING, write: NOTHING }]),
      ) as PreciseScopes['subjects'];
      subjects.SuspensionEntry = {
        read: teamTree,
        write: teamTree,
        actions: { delete: { ...NOTHING, own: true } },
      };
      const officer: DataScope = {
        teamIds: [id.A],
        userIds: [id.officer],
        writableTeamIds: [id.A],
        writableUserIds: [id.officer],
        precise: { userId: id.officer, subjects },
      };
      const his = await seeded({ custodyOfficerId: id.officer });
      const colleagues = await seeded({ custodyOfficerId: id.colleague });
      // He edits both.
      await service.update(
        actor(),
        officer,
        colleagues.id,
        { expectedUpdatedAt: colleagues.updatedAt, note: 'edited' },
        NOW,
      );
      // He deletes his own and is refused the colleague's, as not found for him (not a 500).
      expect(
        (await service.deletionImpact(actor(), officer, his.id)).code,
      ).toBe(his.code);
      await service.remove(actor(), officer, his.id, his.updatedAt);
      expect(
        await scratch.db.stayEntry.findUnique({ where: { id: his.id } }),
      ).toBeNull();
      const kept = await reload(colleagues.id);
      for (const refused of [
        () => service.deletionImpact(actor(), officer, kept.id),
        () => service.remove(actor(), officer, kept.id, kept.updatedAt),
      ]) {
        const r = await refusal(refused());
        expect([r.status, r.code]).toEqual([404, STAY_ERROR.ENTRY_NOT_FOUND]);
      }
      expect(await reload(colleagues.id)).toEqual(kept);
    });

    it('a stale stamp is refused; an entry out of reach is not found', async () => {
      const { entry } = await create(form());
      const stale = await refusal(
        service.remove(
          actor(),
          teamA(),
          entry.id,
          new Date(entry.updatedAt.getTime() - 1000),
        ),
      );
      expect([stale.status, stale.code]).toEqual([
        409,
        STAY_ERROR.ENTRY_CHANGED,
      ]);
      const away = await refusal(
        service.remove(actor(), teamB(), entry.id, entry.updatedAt),
      );
      expect(away.code).toBe(STAY_ERROR.ENTRY_NOT_FOUND);
      expect(
        (await refusal(service.deletionImpact(actor(), teamB(), entry.id)))
          .code,
      ).toBe(STAY_ERROR.ENTRY_NOT_FOUND);
      expect(await reload(entry.id)).toEqual(entry);
    });
  });

  // ── Fix round 1 of the review ───────────────────────────────────────────────────────────────────────────────────

  describe('dates, links, the duplicate race and a replay after a lost permission', () => {
    it('the other decision dates are checked: a non-day and a future day are refused by cell, never a 500', async () => {
      const notADay = await refusal(
        create(form({ assignmentDecisionDate: '2084-03-10T00:00:00Z' })),
      );
      expect([notADay.status, notADay.code, notADay.details]).toEqual([
        400,
        STAY_ERROR.DATE_INVALID,
        [{ field: 'assignmentDecisionDate' }],
      ]);
      const future = await refusal(
        create(form({ prosecutionDecisionDate: day('2085-01-02') })),
      );
      expect([future.code, future.details]).toEqual([
        STAY_ERROR.DECISION_DATE_IN_FUTURE,
        [{ field: 'prosecutionDecisionDate' }],
      ]);
      const { entry } = await create(form());
      const onEdit = await refusal(
        service.update(
          actor(),
          teamA(),
          entry.id,
          { expectedUpdatedAt: entry.updatedAt, prosecutionDecisionDate: 'x' },
          NOW,
        ),
      );
      expect(onEdit.details).toEqual([{ field: 'prosecutionDecisionDate' }]);
      // The body of a route takes a day only, not a timestamp.
      const errors = await validate(
        plainToInstance(UpdateStayEntryDto, {
          expectedUpdatedAt: entry.updatedAt.toISOString(),
          assignmentDecisionDate: '2084-03-10T00:00:00Z',
        }),
      );
      expect(errors.map((e) => e.property)).toEqual(['assignmentDecisionDate']);
    });

    it('an entry linked to other entries is not deleted: a merge target, a continuation (Restrict self-links)', async () => {
      const target = await seeded({ source: 'MANUAL' });
      await seeded({
        status: 'MERGED',
        mergedIntoId: target.id,
      });
      const suspension = await seeded({ status: 'MOVED_TO_DISCONTINUATION' });
      const continuation = await seeded({
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
        previousEntryId: suspension.id,
      });
      for (const [entry, link] of [
        [target, 'mergedFrom'],
        [continuation, 'previousEntry'],
      ] as const) {
        const preview = await refusal(
          service.deletionImpact(actor(), null, entry.id),
        );
        const r = await refusal(
          service.remove(actor(), null, entry.id, entry.updatedAt),
        );
        expect([preview.code, r.status, r.code, r.details]).toEqual([
          STAY_ERROR.ENTRY_DELETE_HAS_LINKS,
          409,
          STAY_ERROR.ENTRY_DELETE_HAS_LINKS,
          [{ link }],
        ]);
        expect(await reload(entry.id)).toEqual(entry);
      }
    });

    it('two saves of the same decision at the same moment: the second waits for the first and is told the duplicate (BR-15)', async () => {
      const input = form({ decisionNumber: `RACE/${tag}` });
      const key = duplicateKey({
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        decisionNumber: input.decisionNumber,
        decisionDate: day('2084-03-10'),
        assignedTeamId: id.A,
      })!;
      const first = new Client({ connectionString: url! });
      await first.connect();
      let second: Refusal;
      try {
        // The first save, in the middle of its transaction: the lock of the decision held, its entry written.
        await first.query('BEGIN');
        await first.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
          duplicateLockName(key),
        ]);
        const { rows } = await first.query<{ pid: number }>(
          `INSERT INTO stay_entries (id, code, register, "recordKind", source, "reasonCodes", "decisionNumber", "decisionDate", "assignedTeamId", "createdById", "updatedAt")
           VALUES ($1, $1, 'SUSPENSION', 'INCIDENT', 'MANUAL', '{}', $2, '2084-03-10', $3, $4, NOW())
           RETURNING pg_backend_pid() AS pid`,
          [`${tag}-race-first`, input.decisionNumber, id.A, id.officer],
        );
        const saving = refusal(create(input));
        for (let waited = 0; ; waited += 20) {
          const blocked = await first.query<{ n: string }>(
            `SELECT count(*) AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))`,
            [rows[0].pid],
          );
          if (Number(blocked.rows[0].n) >= 1) break;
          if (waited > 10_000)
            throw new Error('the second save never waited for the first');
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        await first.query('COMMIT');
        second = await saving;
      } finally {
        await first.end();
      }
      expect([second.code, second.details]).toEqual([
        STAY_ERROR.DUPLICATE_DECISION,
        [{ entryId: `${tag}-race-first`, code: `${tag}-race-first` }],
      ]);
    });

    it('an entry linked to a restricted case is not there for a person who may not read that case; it is for one who may (BR-18)', async () => {
      // Both people sit in team A, which holds the cases: the case policy reaches them as far as the team.
      await scratch.db.userTeam.createMany({
        data: [id.officer, id.sensitive].map((userId) => ({
          userId,
          teamId: id.A,
        })),
        skipDuplicates: true,
      });
      const normal = await scratch.db.case.create({
        data: {
          name: `${tag} normal case`,
          assignedTeamId: id.A,
          createdById: id.officer,
          investigatorId: id.officer,
          caseProvenance: 'DIRECT_DISCOVERY',
          sensitivity: 'NORMAL',
        },
      });
      const ofNormal = await seeded({
        recordKind: 'CASE',
        caseId: normal.id,
        everLinked: true,
      });
      // The officer reads normal cases of the team: the entry of one is his to edit.
      await service.update(
        actor(),
        teamA(),
        ofNormal.id,
        { expectedUpdatedAt: ofNormal.updatedAt, note: 'normal' },
        NOW,
      );
      const kase = await scratch.db.case.create({
        data: {
          name: `${tag} restricted case`,
          assignedTeamId: id.A,
          createdById: id.officer,
          investigatorId: id.officer,
          caseProvenance: 'DIRECT_DISCOVERY',
          sensitivity: 'RESTRICTED',
        },
      });
      const entry = await seeded({
        recordKind: 'CASE',
        caseId: kase.id,
        everLinked: true,
      });
      // Edit reach over team A, the right to read cases, but not restricted ones.
      for (const refused of [
        () =>
          service.update(
            actor(),
            teamA(),
            entry.id,
            { expectedUpdatedAt: entry.updatedAt, note: 'x' },
            NOW,
          ),
        () => service.remove(actor(), teamA(), entry.id, entry.updatedAt),
        () => service.deletionImpact(actor(), teamA(), entry.id),
      ]) {
        const r = await refusal(refused());
        expect([r.status, r.code]).toEqual([404, STAY_ERROR.ENTRY_NOT_FOUND]);
      }
      expect(await reload(entry.id)).toEqual(entry);
      // The same reach and the right to read restricted cases: the entry is there (and, being linked, not deletable).
      const reader = { ...actor(), id: id.sensitive };
      await service.update(
        reader,
        teamA(),
        entry.id,
        { expectedUpdatedAt: entry.updatedAt, note: 'seen' },
        NOW,
      );
      expect((await reload(entry.id)).note).toBe('seen');
      const linked = await refusal(
        service.deletionImpact(reader, teamA(), entry.id),
      );
      expect(linked.code).toBe(STAY_ERROR.DELETE_EVER_LINKED);
    });

    it('a retry of a save is not answered with the entry once its creator no longer reaches it', async () => {
      const input = form({ requestKey: `${tag}-lost` });
      await create(input);
      const r = await refusal(create(input, teamB()));
      expect(r.code).toBe(STAY_ERROR.ENTRY_REQUEST_KEY_REUSED);
    });
  });

  // ── Under permissions by team ENFORCED (scopes built by the real engine) ───────────────────────────────────────

  describe('under permissions by team enforced', () => {
    let authz: AuthzService;
    let scopes: AuthzScopeService;
    const scopeOf = (who: string) => scopes.scopeOf(id[who]) as DataScope;

    /** The real client, except that the mode row says ENFORCE (the shared scratch database is not written). */
    const enforced = (client: ScratchDatabase['db']) =>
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

    beforeAll(async () => {
      const { db, pg } = scratch;
      await installTriggerSection(
        pg,
        '20261114100000_authz_foundation',
        'authz_bump',
      );
      const perm: Record<string, string> = {};
      for (const subject of ['SuspensionEntry', 'DiscontinuationEntry']) {
        for (const action of ['read', 'edit', 'delete']) {
          perm[`${action}:${subject}`] = (
            await db.permission.upsert({
              where: { action_subject: { action, subject } },
              update: {},
              create: { action, subject },
            })
          ).id;
        }
      }
      const role = await db.role.findFirstOrThrow({
        where: { name: `${tag}-officer` },
      });
      for (const who of [
        'ownOnly',
        'teamOwn',
        'suspensionOnly',
        'discontinuationOnly',
      ]) {
        id[who] = (
          await db.user.create({
            data: {
              username: `${tag}-${who}`,
              passwordHash: 'x',
              roleId: role.id,
              isActive: true,
            },
          })
        ).id;
        await db.userTeam.create({ data: { userId: id[who], teamId: id.A } });
      }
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
      for (const key of ['read:SuspensionEntry', 'edit:SuspensionEntry']) {
        await grant('ownOnly', key, 'OWN');
        await grant('teamOwn', key, 'TEAM_OWN');
      }
      for (const key of [
        'read:SuspensionEntry',
        'edit:SuspensionEntry',
        'delete:SuspensionEntry',
      ])
        await grant('suspensionOnly', key, 'ALL');
      for (const key of [
        'read:DiscontinuationEntry',
        'edit:DiscontinuationEntry',
        'delete:DiscontinuationEntry',
      ])
        await grant('discontinuationOnly', key, 'ALL');

      AuthzService.enforceAvailable = true;
      authz = new AuthzService(enforced(db) as never);
      scopes = new AuthzScopeService(authz);
      await authz.refresh();
      scopes.onApplicationBootstrap();
    });

    afterAll(async () => {
      scopes?.onModuleDestroy();
      setEnforcement(null);
      AuthzService.enforceAvailable = false;
      authz?.onModuleDestroy();
      const { db } = scratch;
      await db.userPermissionOverride.deleteMany({
        where: { reason: `${tag} spec` },
      });
      await db.userTeam.deleteMany({
        where: { user: { username: { startsWith: tag } } },
      });
    });

    const asPerson = (who: string) => ({ ...actor(), id: id[who] });

    it('naming oneself the custody officer does not carry an entry into a team out of reach: OWN and TEAM_OWN, on create (AC-106)', async () => {
      for (const who of ['ownOnly', 'teamOwn']) {
        const r = await refusal(
          service.create(
            asPerson(who),
            scopeOf(who),
            form({ assignedTeamId: id.B, custodyOfficerId: id[who] }),
            NOW,
          ),
        );
        expect([who, r.code, r.details]).toEqual([
          who,
          STAY_ERROR.CUSTODY_OUT_OF_REACH,
          [{ field: 'assignedTeamId' }],
        ]);
      }
      // OWN reaches no unit at all: not even the person's own team can be chosen.
      const own = await refusal(
        service.create(
          asPerson('ownOnly'),
          scopeOf('ownOnly'),
          form({ assignedTeamId: id.A, custodyOfficerId: id.ownOnly }),
          NOW,
        ),
      );
      expect(own.code).toBe(STAY_ERROR.CUSTODY_OUT_OF_REACH);
      // TEAM_OWN chooses its own team.
      const ok = await service.create(
        asPerson('teamOwn'),
        scopeOf('teamOwn'),
        form({ assignedTeamId: id.A, custodyOfficerId: id.teamOwn }),
        NOW,
      );
      expect(ok.created).toBe(true);
    });

    it('nor on an edit that moves the entry: OWN keeps the unit its entry has, TEAM_OWN cannot move it out', async () => {
      for (const who of ['ownOnly', 'teamOwn']) {
        const entry = await seeded({ custodyOfficerId: id[who] });
        // The other cells of an entry the person keeps are theirs to change.
        const noted = await service.update(
          asPerson(who),
          scopeOf(who),
          entry.id,
          { expectedUpdatedAt: entry.updatedAt, note: 'mine' },
          NOW,
        );
        const r = await refusal(
          service.update(
            asPerson(who),
            scopeOf(who),
            entry.id,
            {
              expectedUpdatedAt: noted.updatedAt,
              assignedTeamId: id.B,
              custodyOfficerId: id[who],
            },
            NOW,
          ),
        );
        expect([who, r.code, r.details]).toEqual([
          who,
          STAY_ERROR.CUSTODY_OUT_OF_REACH,
          [{ field: 'assignedTeamId' }],
        ]);
        expect((await reload(entry.id)).assignedTeamId).toBe(id.A);
      }
    });

    it('rights over one register give nothing over the other: an entry of the discontinuation register is not found', async () => {
      const entry = await seeded({
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
      });
      for (const command of [
        () =>
          service.update(
            asPerson('suspensionOnly'),
            scopeOf('suspensionOnly'),
            entry.id,
            { expectedUpdatedAt: entry.updatedAt, note: 'x' },
            NOW,
          ),
        () =>
          service.remove(
            asPerson('suspensionOnly'),
            scopeOf('suspensionOnly'),
            entry.id,
            entry.updatedAt,
          ),
        () =>
          service.deletionImpact(
            asPerson('suspensionOnly'),
            scopeOf('suspensionOnly'),
            entry.id,
          ),
      ]) {
        const r = await refusal(command());
        expect([r.status, r.code]).toEqual([404, STAY_ERROR.ENTRY_NOT_FOUND]);
      }
      expect(await reload(entry.id)).toEqual(entry);
      // The same holder deletes an entry of the suspension register.
      const own = await seeded({ source: 'MANUAL' });
      await service.remove(
        asPerson('suspensionOnly'),
        scopeOf('suspensionOnly'),
        own.id,
        own.updatedAt,
      );
      expect(
        await scratch.db.stayEntry.findUnique({ where: { id: own.id } }),
      ).toBeNull();
    });

    it('and the other way round: the holder of the discontinuation register finds no entry of the suspension register', async () => {
      const entry = await seeded();
      for (const command of [
        () =>
          service.update(
            asPerson('discontinuationOnly'),
            scopeOf('discontinuationOnly'),
            entry.id,
            { expectedUpdatedAt: entry.updatedAt, note: 'x' },
            NOW,
          ),
        () =>
          service.remove(
            asPerson('discontinuationOnly'),
            scopeOf('discontinuationOnly'),
            entry.id,
            entry.updatedAt,
          ),
      ]) {
        const r = await refusal(command());
        expect([r.status, r.code]).toEqual([404, STAY_ERROR.ENTRY_NOT_FOUND]);
      }
      expect(await reload(entry.id)).toEqual(entry);
    });

    it('the discontinuation register is created, edited and deleted under its own resource, with its own audit subject (AC-10)', async () => {
      const who = 'discontinuationOnly';
      const input = form({
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
        reasonCodes: [],
      });
      const { entry } = await service.create(
        asPerson(who),
        scopeOf(who),
        input,
        NOW,
      );
      expect(entry.code).toMatch(/^DC-2084-\d{5}$/);
      const edited = await service.update(
        asPerson(who),
        scopeOf(who),
        entry.id,
        { expectedUpdatedAt: entry.updatedAt, note: 'edited' },
        NOW,
      );
      expect(edited.note).toBe('edited');
      await service.remove(
        asPerson(who),
        scopeOf(who),
        entry.id,
        edited.updatedAt,
      );
      expect(
        await scratch.db.stayEntry.findUnique({ where: { id: entry.id } }),
      ).toBeNull();
      expect((await auditsOf(entry.id)).map((a) => a.subject)).toEqual([
        'DiscontinuationEntry',
        'DiscontinuationEntry',
        'DiscontinuationEntry',
      ]);
    });

    it('a person who changes only the suspension register cannot create an entry of the discontinuation register', async () => {
      const r = await refusal(
        service.create(
          asPerson('suspensionOnly'),
          scopeOf('suspensionOnly'),
          form({
            register: 'DISCONTINUATION',
            recordKind: 'CASE',
            reasonCodes: [],
          }),
          NOW,
        ),
      );
      expect(r.code).toBe(STAY_ERROR.CUSTODY_OUT_OF_REACH);
    });
  });
});
