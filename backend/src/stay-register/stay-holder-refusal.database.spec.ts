import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'node:crypto';
import {
  IncidentStatus,
  PrismaClient,
  type Case,
  type LyDoTamDinhChiVuViec,
  type Prisma,
  type StayEntry,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthzScopeService } from '../authz/authz-scope.service';
import { AuthzService } from '../authz/authz.service';
import { setEnforcement } from '../authz/enforcement';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import {
  dropOwnDeadlineRules,
  openScratchDatabase,
  ownActiveDeadlineRules,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { installTriggerSection } from '../common/testing/install-trigger-section';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import type { PrismaService } from '../prisma/prisma.service';
import { RecordDeadlineWriter } from '../processing-flow/records/record-deadline-writer.service';
import { STAY_ERROR } from './stay-register.codes';
import { StayRegisterService } from './stay-register.service';

/**
 * The refusal of BR-02 does not tell a person WHICH entry holds a record's place unless they may read that entry
 * (BR-18, AC-111), on every command of the register's door that can raise it, ON REAL POSTGRESQL.
 *
 * The SPEC says it in one sentence (AC-111): what a person may not read is not named to them anywhere. The refusal
 * "this record already has an entry in force" is a fact the person may be told; the entry's code and id are the entry.
 * Expected values come from that sentence, not from the code:
 *   a person who may NOT read the holder entry gets the same status and code as everybody, and a body in which the
 *   holder's code, its id and its text appear nowhere (`details` is one empty object);
 *   a person who CAN read it still gets `details: [{ entryId, code }]`, so that the dialog leads to the entry.
 *
 * Six ways to reach the refusal, one per case below: suspending an incident (the check before the write, and the check
 * after a race with another writer), opening an entry of a case, taking back an ending, and moving a suspended case to
 * the discontinuation register. The people: `teamOnly` reads the suspension register at reach TEAM (an entry of another
 * team is beyond it), `limited` reads everything at reach ALL but holds no right over restricted cases, `granted` is
 * `limited` plus the grant `read_sensitive` on the restricted cases of the suite.
 *
 * The suite owns the counters of the year 2079 of both registers and the rows it makes (tagged); it removes just those.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const MIGRATION = path.join(
  __dirname,
  '../../prisma/migrations/20261211100000_stay_register/migration.sql',
);
const CONSTRAINT_MARKER = '-- Rules Prisma cannot express';
const S = IncidentStatus;
const TAG_PREFIX = 'stay-holder-';
const OWN_YEAR = 2079;
/** The clock of every command: 10:00 on 31 Dec 2079 in Việt Nam. */
const NOW = new Date('2079-12-31T03:00:00.000Z');
const LATER = new Date(NOW.getTime() + 3 * 86_400_000);
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

interface Refusal {
  status: number;
  code: string;
  details: Record<string, unknown>[];
  /** The whole answer as the client reads it: nothing of it may carry the holder. */
  wire: string;
}

/** What a refused command was refused with: the HTTP status, the code, the details and the whole body as text. */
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
  return {
    status: http.getStatus(),
    code: body.code,
    details: body.details,
    wire: JSON.stringify({
      status: http.getStatus(),
      message: (error as Error).message,
      body,
    }),
  };
}

type Who = 'teamOnly' | 'limited' | 'granted';

/** One way to reach the refusal: makes everything fresh, runs the command as `who`, and says which entry held the place. */
interface Scenario {
  name: string;
  /** The person who cannot read the holder entry in this scenario. */
  blind: Who;
  attempt(who: Who): Promise<{ refused: Refusal; holder: StayEntry }>;
}

run(
  'the refusal of BR-02 names the holder entry only to a person who may read it, on PostgreSQL',
  () => {
    jest.setTimeout(120_000);
    let scratch: ScratchDatabase;
    let door: StayRegisterService;
    let authz: AuthzService;
    let scopes: AuthzScopeService;
    const tag = `${TAG_PREFIX}${randomUUID().slice(0, 8)}`;
    const id: Record<string, string> = {};
    let n = 0;

    /** The real client, except that the mode row says ENFORCE (the scratch database is shared; it is not written). */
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

    const actorOf = (who: Who) => ({
      id: id[who],
      ipAddress: '10.0.0.9',
      userAgent: 'jest',
    });
    const inTx = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
      scratch.db.$transaction((tx: Prisma.TransactionClient) => fn(tx));

    const incident = async (
      over: Partial<Prisma.IncidentUncheckedCreateInput>,
    ) => {
      n += 1;
      return scratch.db.incident.create({
        data: {
          code: `${tag}-I${n}`,
          name: `${tag} incident ${n}`,
          description: `${tag} what happened ${n}`,
          status: S.DA_PHAN_CONG,
          deadline: day('2079-09-15'),
          investigatorId: id.mate,
          assignedTeamId: id.A,
          crimeChinhId: id.crime,
          ngayTiepNhanNguonTin: day('2079-02-01'),
          ...over,
        },
      });
    };
    /** A restricted case of team A that only `granted` may read. */
    const restrictedCase = async (
      over: Partial<Prisma.CaseUncheckedCreateInput> = {},
    ) => {
      n += 1;
      const made = await scratch.db.case.create({
        data: {
          name: `${tag} case ${n}`,
          moTaChiTiet: `${tag} what happened ${n}`,
          assignedTeamId: id.A,
          createdById: id.mate,
          investigatorId: id.mate,
          caseProvenance: 'DIRECT_DISCOVERY',
          status: 'DANG_DIEU_TRA',
          investigationPhase: 'INITIAL',
          crimeChinhId: id.crime,
          soQuyetDinhKhoiTo: '5/QĐ-KTVA',
          ngayKhoiTo: day('2079-01-15'),
          receiveDate: day('2079-01-10'),
          ngayXayRa: day('2079-01-02'),
          capDoToiPham: 'NGHIEM_TRONG',
          sensitivity: 'RESTRICTED',
          ...over,
        },
      });
      await scratch.db.caseGovernanceGrant.create({
        data: {
          caseId: made.id,
          granteeId: id.granted,
          capabilities: ['read_sensitive'],
          startsAt: new Date(Date.now() - 60_000),
          createdById: id.mate,
        },
      });
      return made;
    };
    const holderRow = (
      label: string,
      over: Partial<Prisma.StayEntryUncheckedCreateInput>,
    ) => {
      n += 1;
      return scratch.db.stayEntry.create({
        data: {
          code: `${tag}-H${n}-${label}`,
          register: 'SUSPENSION',
          recordKind: 'CASE',
          source: 'MANUAL',
          content: `${tag} SECRET-CONTENT ${n}`,
          decisionNumber: `${tag}/SECRET-${n}`,
          decisionDate: day('2079-03-10'),
          assignedTeamId: id.A,
          ...over,
        } as never,
      });
    };

    const SUSPENSION_DECISION = {
      number: '21/QĐ-TĐCĐT',
      date: day('2079-03-10'),
      reasonCodes: ['CHUA_XAC_DINH_BI_CAN', 'BAT_KHA_KHANG'],
      legalBasisClause: 'Điểm a khoản 1 Điều 229',
      legalBasisContent: 'Chưa xác định được bị can',
    };
    const INCIDENT_DECISION = {
      decisionNumber: '12/QĐ-TĐC',
      decisionDate: day('2079-03-10'),
      reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'] as LyDoTamDinhChiVuViec[],
      legalBasisClause: 'Điểm a khoản 1 Điều 148',
      legalBasisContent: 'Chưa có kết quả giám định',
    };

    /** The caller's client, with a hook run just before `stayEntry.create`. */
    const beforeCreate =
      (hook: () => Promise<void>) =>
      (tx: Prisma.TransactionClient): Prisma.TransactionClient =>
        new Proxy(tx, {
          get(target, property, receiver) {
            const value = Reflect.get(target, property, receiver) as unknown;
            if (property !== 'stayEntry') return value;
            return new Proxy(value as object, {
              get(delegate, name, delegateReceiver) {
                const method = Reflect.get(
                  delegate,
                  name,
                  delegateReceiver,
                ) as unknown;
                if (name !== 'create') return method;
                return async (args: unknown) => {
                  await hook();
                  return (
                    delegate as { create(a: unknown): Promise<unknown> }
                  ).create(args);
                };
              },
            });
          },
        });
    /** The caller's client, with a hook run right after the first `stayEntry.update` that ends an entry. */
    const afterEnding =
      (hook: (tx: Prisma.TransactionClient) => Promise<void>) =>
      (tx: Prisma.TransactionClient): Prisma.TransactionClient =>
        new Proxy(tx, {
          get(target, property, receiver) {
            const value = Reflect.get(target, property, receiver) as unknown;
            if (property !== 'stayEntry') return value;
            return new Proxy(value as object, {
              get(delegate, name, delegateReceiver) {
                const method = Reflect.get(
                  delegate,
                  name,
                  delegateReceiver,
                ) as unknown;
                if (name !== 'update') return method;
                return async (args: unknown) => {
                  const result = await (
                    delegate as { update(a: unknown): Promise<unknown> }
                  ).update(args);
                  await hook(tx);
                  return result;
                };
              },
            });
          },
        });

    const scenarios: Scenario[] = [
      {
        name: 'suspending an incident (the check before the write)',
        blind: 'teamOnly',
        attempt: async (who) => {
          const record = await incident({});
          const holder = await holderRow('suspend', {
            recordKind: 'INCIDENT',
            incidentId: record.id,
            source: 'FROM_INCIDENT',
            assignedTeamId: id.B,
          });
          const refused = await refusal(
            inTx((tx) =>
              door.suspendIncident(
                tx,
                { incidentId: record.id, ...INCIDENT_DECISION },
                actorOf(who),
                NOW,
              ),
            ),
          );
          return { refused, holder };
        },
      },
      {
        name: 'suspending an incident that another writer opened an entry of after the check (the race)',
        blind: 'teamOnly',
        attempt: async (who) => {
          const record = await incident({});
          n += 1;
          const code = `${tag}-race-${n}`;
          // The other writer does not take the incident's row lock; its insert commits on its own connection.
          const otherWriter = () =>
            scratch.pg
              .query(
                `INSERT INTO stay_entries (id, code, register, "recordKind", "incidentId", source, status, "assignedTeamId", content, "updatedAt")
               VALUES ($1, $1, 'SUSPENSION', 'INCIDENT', $2, 'LEGACY', 'ACTIVE', $3, $4, now())`,
                [code, record.id, id.B, `${tag} SECRET-CONTENT race ${n}`],
              )
              .then(() => undefined);
          const refused = await refusal(
            inTx((tx) =>
              door.suspendIncident(
                beforeCreate(otherWriter)(tx),
                { incidentId: record.id, ...INCIDENT_DECISION },
                actorOf(who),
                NOW,
              ),
            ),
          );
          const holder = await scratch.db.stayEntry.findUniqueOrThrow({
            where: { id: code },
          });
          return { refused, holder };
        },
      },
      {
        name: 'opening the entry of a case',
        blind: 'limited',
        attempt: async (who) => {
          const record = await restrictedCase();
          const holder = await holderRow('open', { caseId: record.id });
          const refused = await refusal(
            inTx((tx) =>
              door.openForCase(
                tx,
                {
                  register: 'DISCONTINUATION',
                  caseRecord: record,
                  decision: { number: '51/QĐ-ĐCĐT', date: day('2079-04-04') },
                },
                actorOf(who),
                NOW,
              ),
            ),
          );
          return { refused, holder };
        },
      },
      {
        name: 'taking back the ending of an incident',
        blind: 'teamOnly',
        attempt: async (who) => {
          const record = await incident({ status: S.DANG_XAC_MINH });
          const { entry } = await inTx((tx) =>
            door.suspendIncident(
              tx,
              { incidentId: record.id, ...INCIDENT_DECISION },
              actorOf('granted'),
              NOW,
            ),
          );
          await inTx((tx) =>
            door.restoreIncident(
              tx,
              {
                incidentId: record.id,
                entryId: entry.id,
                restoreDecisionNumber: '28/QĐ-PH',
                restoreDecisionDate: day('2079-12-10'),
                restoreBasis: 'Đã bắt được đối tượng',
                restoreResult: 'DANG_XAC_MINH',
              },
              actorOf('granted'),
              NOW,
            ),
          );
          // Another entry took the incident's place since: the one the undo must not name to a person who cannot read it.
          const holder = await holderRow('undo', {
            recordKind: 'INCIDENT',
            incidentId: record.id,
            source: 'FROM_INCIDENT',
            assignedTeamId: id.B,
          });
          const ended = await scratch.db.stayEntry.findUniqueOrThrow({
            where: { id: entry.id },
          });
          const refused = await refusal(
            inTx((tx) =>
              door.undoIncidentEnding(
                tx,
                {
                  incidentId: record.id,
                  entryId: entry.id,
                  kind: 'RESTORE',
                  reason: 'Restored by mistake',
                  expectedEntryUpdatedAt: ended.updatedAt,
                },
                actorOf(who),
                LATER,
              ),
            ),
          );
          return { refused, holder };
        },
      },
      {
        name: 'moving a suspended case to the discontinuation register',
        blind: 'limited',
        attempt: async (who) => {
          const record = await restrictedCase();
          const { entry: suspension } = await inTx((tx) =>
            door.openForCase(
              tx,
              {
                register: 'SUSPENSION',
                caseRecord: record,
                decision: SUSPENSION_DECISION,
              },
              actorOf('granted'),
              NOW,
            ),
          );
          let holder: StayEntry | null = null;
          // Another writer's entry of the other register appears in the same transaction, once the suspension has ended.
          const refused = await refusal(
            inTx((tx) =>
              door.moveToDiscontinuation(
                afterEnding(async (raw) => {
                  holder ??= await raw.stayEntry.create({
                    data: {
                      code: `${tag}-moved-${record.id}`,
                      register: 'DISCONTINUATION',
                      recordKind: 'CASE',
                      caseId: record.id,
                      source: 'MANUAL',
                      content: `${tag} SECRET-CONTENT moved`,
                      decisionNumber: `${tag}/SECRET-moved`,
                      assignedTeamId: id.A,
                    },
                  });
                })(tx),
                {
                  caseRecord: record as Pick<
                    Case,
                    'id' | 'status' | 'investigationPhase'
                  >,
                  decision: { number: '51/QĐ-ĐCĐT', date: day('2079-04-04') },
                },
                actorOf(who),
                NOW,
              ),
            ),
          );
          expect(suspension.id).toBeTruthy();
          if (holder === null) throw new Error('the holder entry was not made');
          return { refused, holder };
        },
      },
    ];

    beforeAll(async () => {
      scratch = await openScratchDatabase(url!);
      const { db, pg } = scratch;
      // `prisma db push` cannot create the partial unique indexes and CHECKs: the real migration's section adds them.
      const migrationSql = fs.readFileSync(MIGRATION, 'utf-8');
      expect(migrationSql).toContain(CONSTRAINT_MARKER);
      await pg.query(
        migrationSql.slice(migrationSql.indexOf(CONSTRAINT_MARKER)),
      );
      await installTriggerSection(
        pg,
        '20261114100000_authz_foundation',
        'authz_bump',
      );

      // The role holds nothing: only the personal grants below give anything.
      id.role = (await db.role.create({ data: { name: `${tag}-plain` } })).id;
      for (const who of ['mate', 'teamOnly', 'limited', 'granted'])
        id[who] = (
          await db.user.create({
            data: {
              username: `${tag}-${who}`,
              passwordHash: 'x',
              roleId: id.role,
              isActive: true,
            },
          })
        ).id;
      for (const team of ['A', 'B'])
        id[team] = (
          await db.team.create({
            data: { code: `${tag}-${team}`, name: `${tag} Tổ ${team}` },
          })
        ).id;
      await db.userTeam.createMany({
        data: ['mate', 'teamOnly', 'limited', 'granted'].map((who) => ({
          userId: id[who],
          teamId: id.A,
        })),
      });
      id.crime = (
        await db.crime.create({
          data: {
            code: `${tag}-C`,
            name: `${tag} crime`,
            articleNo: 996,
            chapter: 'XIV',
          },
        })
      ).id;

      const permissionId = async (action: string, subject: string) =>
        (
          await db.permission.upsert({
            where: { action_subject: { action, subject } },
            update: {},
            create: { action, subject },
          })
        ).id;
      const grant = async (
        who: Who,
        action: string,
        subject: string,
        reach: string,
      ) =>
        db.userPermissionOverride.create({
          data: {
            userId: id[who],
            permissionId: await permissionId(action, subject),
            effect: 'GRANT',
            reach: reach as never,
            reason: `${tag} spec`,
          },
        });
      for (const who of ['limited', 'granted'] as const)
        for (const subject of [
          'SuspensionEntry',
          'DiscontinuationEntry',
          'Case',
          'Incident',
        ])
          await grant(who, 'read', subject, 'ALL');
      // Reach TEAM over the register: the entries of team B are beyond it. Records are readable, so only the team hides.
      await grant('teamOnly', 'read', 'SuspensionEntry', 'TEAM');
      await grant('teamOnly', 'read', 'Case', 'ALL');
      await grant('teamOnly', 'read', 'Incident', 'ALL');

      await ownActiveDeadlineRules(scratch, tag, { THOI_HAN_PHUC_HOI: 30 });
      AuthzService.enforceAvailable = true;
      authz = new AuthzService(enforced(db) as never);
      scopes = new AuthzScopeService(authz);
      await authz.refresh();
      scopes.onApplicationBootstrap();

      const audit = new AuditService(db as never);
      door = new StayRegisterService(
        audit,
        new DeadlineRulesService(db as never, audit, {} as never),
        new RecordDeadlineWriter(db as never, {} as never),
        db as unknown as PrismaService,
      );
    });

    afterAll(async () => {
      setEnforcement(null);
      AuthzService.enforceAvailable = false;
      scopes?.onModuleDestroy();
      authz?.onModuleDestroy();
      const { db, pg } = scratch;
      try {
        const cases = (
          await db.case.findMany({
            where: { name: { startsWith: tag } },
            select: { id: true },
          })
        ).map((m) => m.id);
        const incidents = (
          await db.incident.findMany({
            where: { code: { startsWith: tag } },
            select: { id: true },
          })
        ).map((m) => m.id);
        const entries = (
          await db.stayEntry.findMany({
            where: {
              OR: [
                { code: { startsWith: tag } },
                { caseId: { in: cases } },
                { incidentId: { in: incidents } },
              ],
            },
            select: { id: true },
          })
        ).map((e) => e.id);
        const userIds = (
          await db.user.findMany({
            where: { username: { startsWith: tag } },
            select: { id: true },
          })
        ).map((u) => u.id);
        await db.auditLog.deleteMany({
          where: {
            OR: [
              { userId: { in: userIds } },
              { subjectId: { in: [...cases, ...incidents, ...entries] } },
            ],
          },
        });
        await db.stayEntry.deleteMany({
          where: { id: { in: entries }, previousEntryId: { not: null } },
        });
        await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
        await dropOwnDeadlineRules(scratch, tag);
        await db.incidentStatusHistory.deleteMany({
          where: { incidentId: { in: incidents } },
        });
        await db.incident.deleteMany({ where: { id: { in: incidents } } });
        await db.caseGovernanceGrant.deleteMany({
          where: { caseId: { in: cases } },
        });
        await db.case.deleteMany({ where: { id: { in: cases } } });
        await db.userPermissionOverride.deleteMany({
          where: { userId: { in: userIds } },
        });
        await db.userTeam.deleteMany({ where: { userId: { in: userIds } } });
        await db.crime.deleteMany({ where: { code: { startsWith: tag } } });
        await db.team.deleteMany({ where: { code: { startsWith: tag } } });
        await db.user.deleteMany({ where: { username: { startsWith: tag } } });
        await db.role.deleteMany({ where: { name: { startsWith: tag } } });
        await pg.query(`DELETE FROM stay_code_counters WHERE year = $1`, [
          OWN_YEAR,
        ]);
      } finally {
        await scratch.close();
      }
    });

    describe.each(scenarios)('$name', (scenario) => {
      it('a person who may not read the holder entry is told that the record has an entry in force, and nothing of the entry', async () => {
        const { refused, holder } = await scenario.attempt(scenario.blind);
        expect(refused.status).toBe(409);
        expect(refused.code).toBe(STAY_ERROR.RECORD_ALREADY_IN_REGISTER);
        expect(refused.details).toEqual([{}]);
        // Nowhere in the answer: not the code, not the id, not the text of the entry.
        for (const secret of [
          holder.code,
          holder.id,
          holder.decisionNumber,
          holder.content,
          holder.caseId,
          holder.incidentId,
        ])
          if (secret) expect(refused.wire).not.toContain(secret);
      });

      it('a person who may read it still gets the holder entry, to be led to it', async () => {
        const { refused, holder } = await scenario.attempt('granted');
        expect(refused.status).toBe(409);
        expect(refused.code).toBe(STAY_ERROR.RECORD_ALREADY_IN_REGISTER);
        expect(refused.details).toEqual([
          { entryId: holder.id, code: holder.code },
        ]);
      });
    });

    it('a door built without the read policy names no holder, to anybody (the safe answer)', async () => {
      const audit = new AuditService(scratch.db as never);
      const blindDoor = new StayRegisterService(
        audit,
        new DeadlineRulesService(scratch.db as never, audit, {} as never),
        new RecordDeadlineWriter(scratch.db as never, {} as never),
      );
      const record = await incident({});
      const holder = await holderRow('blind-door', {
        recordKind: 'INCIDENT',
        incidentId: record.id,
        source: 'FROM_INCIDENT',
      });
      const refused = await refusal(
        inTx((tx) =>
          blindDoor.suspendIncident(
            tx,
            { incidentId: record.id, ...INCIDENT_DECISION },
            actorOf('granted'),
            NOW,
          ),
        ),
      );
      expect(refused.details).toEqual([{}]);
      expect(refused.wire).not.toContain(holder.code);
    });
  },
);
