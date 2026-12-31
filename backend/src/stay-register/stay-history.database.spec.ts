import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { StayEntryCommandService } from './stay-entry-command.service';
import { StayEntryQueryService } from './stay-entry-query.service';
import { STAY_CHANGE_KIND, STAY_ERROR } from './stay-register.codes';

/**
 * The history of an entry (AC-21, AC-78, BR-24) ON REAL POSTGRESQL.
 *
 * Expected values come from the SPEC, not from running the code:
 *   the tab lists every change of an entry, newest first, with the person and the time; whoever may not read the entry
 *   is told it does not exist, as for its detail; a cell the case policy hides from the person is blank in it, and the
 *   row says that it is restricted; no row carries the name of an accused;
 *   and what the commands write into the audit trail is the person, the time, the code of the record and the kind of
 *   operation: never a text of the case nor the name of an accused (AC-78).
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const OWN_YEAR = 2085;
const NOW = new Date('2085-06-15T03:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

run('The history of a register entry on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let queries: StayEntryQueryService;
  let commands: StayEntryCommandService;
  const tag = `hist-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let n = 0;

  const teamA = (): DataScope => ({
    teamIds: [id.A],
    userIds: [],
    writableTeamIds: [id.A],
    writableUserIds: [],
  });

  /** An entry of the suspension register written straight to the table. */
  const seeded = (over: Partial<Prisma.StayEntryUncheckedCreateInput> = {}) => {
    n += 1;
    return scratch.db.stayEntry.create({
      data: {
        code: `${tag}-E${n}`,
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        source: 'MANUAL',
        crimeId: id.crime,
        content: `${tag} seeded ${n}`,
        decisionNumber: `${n}/${tag}`,
        decisionDate: day('2085-04-04'),
        assignedTeamId: id.A,
        createdById: id.writer,
        ...over,
      },
    });
  };
  const change = (
    entryId: string,
    at: string,
    over: Partial<Prisma.StayEntryChangeUncheckedCreateInput> = {},
  ) =>
    scratch.db.stayEntryChange.create({
      data: {
        entryId,
        kind: STAY_CHANGE_KIND.UPDATE,
        changedById: id.writer,
        changedAt: new Date(at),
        ...over,
      },
    });

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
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
    const roleWith = async (name: string, extra: [string, string][] = []) => {
      const role = await db.role.create({ data: { name: `${tag}-${name}` } });
      for (const [action, subject] of [...READS, ...extra])
        await db.rolePermission.create({
          data: {
            roleId: role.id,
            permissionId: await permissionId(action, subject),
          },
        });
      return role.id;
    };
    const plainRole = await roleWith('plain');
    const sensitiveRole = await roleWith('sensitive', [
      ['read_sensitive', 'CaseGovernance'],
    ]);
    const user = async (name: string, roleId: string, teams: string[]) => {
      id[name] = (
        await db.user.create({
          data: {
            username: `${tag}-${name}`,
            firstName: 'Hist',
            lastName: name,
            passwordHash: 'x',
            roleId,
          },
        })
      ).id;
      await db.userTeam.createMany({
        data: teams.map((teamId) => ({ userId: id[name], teamId })),
      });
    };
    for (const team of ['A', 'B'])
      id[team] = (
        await db.team.create({
          data: { code: `${tag}-${team}`, name: `${tag} Tổ ${team}` },
        })
      ).id;
    await user('writer', plainRole, [id.A, id.B]);
    await user('readerA', plainRole, [id.A]);
    await user('readerB', plainRole, [id.B]);
    await user('sensitive', sensitiveRole, [id.A]);
    // Reads the suspension register and the records, and has no right at all on the discontinuation register.
    const noDiscontinuation = await db.role.create({
      data: { name: `${tag}-no-dc` },
    });
    for (const [action, subject] of READS.filter(
      ([, subject]) => subject !== 'DiscontinuationEntry',
    ))
      await db.rolePermission.create({
        data: {
          roleId: noDiscontinuation.id,
          permissionId: await permissionId(action, subject),
        },
      });
    await user('noDc', noDiscontinuation.id, [id.A]);
    id.crime = (
      await db.crime.create({
        data: {
          code: `${tag}-C`,
          name: `${tag} crime`,
          articleNo: 997,
          chapter: 'XIV',
        },
      })
    ).id;
    queries = new StayEntryQueryService(db as never);
    commands = new StayEntryCommandService(
      db as never,
      new AuditService(db as never),
    );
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
      await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
      await db.subject.deleteMany({ where: { fullName: { startsWith: tag } } });
      await db.case.deleteMany({ where: { name: { startsWith: tag } } });
      await db.caseFieldDefinitionVersion.deleteMany({
        where: { code: { startsWith: tag } },
      });
      await db.userTeam.deleteMany({
        where: { user: { username: { startsWith: tag } } },
      });
      await db.crime.deleteMany({ where: { code: { startsWith: tag } } });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      await pg.query(`DELETE FROM stay_code_counters WHERE year = $1::int`, [
        OWN_YEAR,
      ]);
    } finally {
      await scratch.close();
    }
  });

  const refused = (promise: Promise<unknown>) =>
    promise.then(
      () => {
        throw new Error('expected a refusal');
      },
      (e: { getStatus(): number; getResponse(): { code: string } }) => ({
        status: e.getStatus(),
        code: e.getResponse().code,
      }),
    );

  describe('the rows', () => {
    it('lists the changes newest first, each with the person and the time', async () => {
      const entry = await seeded();
      await change(entry.id, '2085-01-01T01:00:00Z', {
        kind: STAY_CHANGE_KIND.CREATE,
        newValue: { source: 'MANUAL', sequenceNo: 1 },
      });
      await change(entry.id, '2085-02-01T01:00:00Z', {
        field: 'decisionNumber',
        oldValue: '1/A',
        newValue: '2/A',
      });
      await change(entry.id, '2085-03-01T01:00:00Z', {
        kind: STAY_CHANGE_KIND.ARCHIVE,
        newValue: { status: 'ACTIVE' },
      });
      const { items, truncated } = await queries.entryHistory(
        { id: id.readerA },
        entry.id,
      );
      expect(truncated).toBe(false);
      expect(items.map((i) => [i.kind, i.field])).toEqual([
        ['ARCHIVE', null],
        ['UPDATE', 'decisionNumber'],
        ['CREATE', null],
      ]);
      expect(items[1]).toMatchObject({
        oldValue: '1/A',
        newValue: '2/A',
        restricted: false,
        by: { id: id.writer, username: `${tag}-writer`, lastName: 'writer' },
        at: new Date('2085-02-01T01:00:00Z'),
      });
    });

    it('lists what the commands wrote: a create, then an edit that names the cell, old and new', async () => {
      const created = await commands.create(
        { id: id.writer, ipAddress: '10.0.0.9', userAgent: 'jest' },
        teamA(),
        {
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          crimeId: id.crime,
          content: `${tag} what happened`,
          decisionNumber: `H1/${tag}`,
          decisionDate: day('2085-03-10'),
          receivedOn: day('2085-02-01'),
          reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'],
          legalBasisClause: 'Điểm a khoản 1 Điều 148',
          legalBasisContent: 'Chưa có kết quả giám định',
          assignedTeamId: id.A,
        },
        NOW,
      );
      const updated = await commands.update(
        { id: id.writer, ipAddress: '10.0.0.9', userAgent: 'jest' },
        teamA(),
        created.entry.id,
        {
          expectedUpdatedAt: created.entry.updatedAt,
          decisionNumber: `H2/${tag}`,
        },
        NOW,
      );
      expect(updated.decisionNumber).toBe(`H2/${tag}`);
      const { items } = await queries.entryHistory(
        { id: id.readerA },
        created.entry.id,
      );
      expect(items.map((i) => i.kind)).toEqual(['UPDATE', 'CREATE']);
      expect(items[0]).toMatchObject({
        field: 'decisionNumber',
        oldValue: `H1/${tag}`,
        newValue: `H2/${tag}`,
        by: { id: id.writer },
      });
    });

    it('an entry the person may not read, and an id that is none, are the same answer (AC-74)', async () => {
      const entry = await seeded();
      await change(entry.id, '2085-01-01T01:00:00Z');
      const out = await refused(
        queries.entryHistory({ id: id.readerB }, entry.id),
      );
      const none = await refused(
        queries.entryHistory({ id: id.readerB }, 'no-such-entry'),
      );
      expect(out).toEqual({ status: 404, code: STAY_ERROR.ENTRY_NOT_FOUND });
      expect(none).toEqual(out);
    });
  });

  describe('under the case field policy (BR-18)', () => {
    let restricted: string;
    beforeAll(async () => {
      restricted = (
        await scratch.db.caseFieldDefinitionVersion.create({
          data: {
            code: `${tag}-policy`,
            status: 'PUBLISHED',
            publishedAt: new Date(),
            authorId: id.writer,
            contentHash: `${tag}-policy`,
            definition: {
              fields: [],
              fieldPolicies: [
                { key: 'ngayHetThoiHieu', sensitivity: 'RESTRICTED' },
              ],
            },
          },
        })
      ).id;
    });

    const hiddenLimitationEntry = async () => {
      const record = await scratch.db.case.create({
        data: {
          name: `${tag} case ${++n}`,
          assignedTeamId: id.A,
          createdById: id.writer,
          investigatorId: id.writer,
          caseProvenance: 'DIRECT_DISCOVERY',
          fieldDefinitionVersionId: restricted,
        },
      });
      const entry = await seeded({
        recordKind: 'CASE',
        caseId: record.id,
        everLinked: true,
      });
      await change(entry.id, '2085-02-01T01:00:00Z', {
        field: 'limitationEndsOn',
        oldValue: '2090-01-01',
        newValue: '2091-02-02',
        reason: `${tag} reason of the expert`,
      });
      await change(entry.id, '2085-02-02T01:00:00Z', {
        field: 'decisionNumber',
        oldValue: 'A',
        newValue: 'B',
      });
      await change(entry.id, '2085-02-03T01:00:00Z', {
        kind: STAY_CHANGE_KIND.CONFIRM_EXPIRY,
        oldValue: { expiryConfirmed: false, expiryDecisionNumber: null },
        newValue: {
          expiryConfirmed: true,
          expiryDecisionNumber: `${tag}-99/QD-HTH`,
        },
      });
      return entry;
    };

    it('a person who may not read the limitation date reads that it changed, not what it was or why', async () => {
      const entry = await hiddenLimitationEntry();
      const { items } = await queries.entryHistory(
        { id: id.readerA },
        entry.id,
      );
      const limitation = items.find((i) => i.field === 'limitationEndsOn');
      expect(limitation).toMatchObject({
        oldValue: null,
        newValue: null,
        reason: null,
        restricted: true,
      });
      // The other cells stay readable.
      expect(items.find((i) => i.field === 'decisionNumber')).toMatchObject({
        oldValue: 'A',
        newValue: 'B',
        restricted: false,
      });
      // The expiry record does not hide the cell of the limitation date: it is the decision cells it names.
      expect(JSON.stringify(items)).not.toContain(`${tag} reason`);
      expect(JSON.stringify(items)).not.toContain('2091-02-02');
    });

    it('a person who may read it reads everything', async () => {
      const entry = await hiddenLimitationEntry();
      const { items } = await queries.entryHistory(
        { id: id.sensitive },
        entry.id,
      );
      expect(items.find((i) => i.field === 'limitationEndsOn')).toMatchObject({
        oldValue: '2090-01-01',
        newValue: '2091-02-02',
        reason: `${tag} reason of the expert`,
        restricted: false,
      });
    });
  });

  // BR-18, I-2: the command keeps the ids of the entries with the same decision that the creator could not be told of
  // (`duplicateOf`); the tab gives such an id only to who reads that entry AND the decision cells of both entries.
  describe('the entries a save could not tell of (duplicateOf)', () => {
    let hiding: string;
    beforeAll(async () => {
      hiding = (
        await scratch.db.caseFieldDefinitionVersion.create({
          data: {
            code: `${tag}-decision-policy`,
            status: 'PUBLISHED',
            publishedAt: new Date(),
            authorId: id.writer,
            contentHash: `${tag}-decision-policy`,
            definition: {
              fields: [],
              fieldPolicies: [
                { key: 'soQuyetDinhTamDinhChi', sensitivity: 'RESTRICTED' },
              ],
            },
          },
        })
      ).id;
    });

    const duplicateIdsOf = async (reader: string, entryId: string) => {
      const { items } = await queries.entryHistory({ id: reader }, entryId);
      const create = items.find((i) => i.kind === STAY_CHANGE_KIND.CREATE)!;
      return (create.newValue as { duplicateOf?: string[] }).duplicateOf;
    };

    it('gives the id of an entry the person reads, and not one hidden from them by its case, by its team, or by their own', async () => {
      const caseEntry = async (definition: string | null) => {
        const record = await scratch.db.case.create({
          data: {
            name: `${tag} dup case ${++n}`,
            assignedTeamId: id.A,
            createdById: id.writer,
            investigatorId: id.writer,
            caseProvenance: 'DIRECT_DISCOVERY',
            fieldDefinitionVersionId: definition,
          },
        });
        return seeded({
          recordKind: 'CASE',
          caseId: record.id,
          everLinked: true,
        });
      };
      const readable = await seeded();
      const hiddenDecision = await caseEntry(hiding);
      const otherTeam = await seeded({ assignedTeamId: id.B });
      const fresh = await seeded();
      await change(fresh.id, '2085-01-01T01:00:00Z', {
        kind: STAY_CHANGE_KIND.CREATE,
        newValue: {
          source: 'MANUAL',
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          duplicateOf: [readable.id, hiddenDecision.id, otherTeam.id],
        },
      });
      // A person of team A reads the first, not the second (its decision number is restricted), not the third (team B).
      expect(await duplicateIdsOf(id.readerA, fresh.id)).toEqual([readable.id]);
      // Who may read the restricted cells gets the second too; the third is still out of their reach.
      expect(await duplicateIdsOf(id.sensitive, fresh.id)).toEqual([
        readable.id,
        hiddenDecision.id,
      ]);
    });

    it('omits the key when nothing is left to give', async () => {
      const otherTeam = await seeded({ assignedTeamId: id.B });
      const fresh = await seeded();
      await change(fresh.id, '2085-01-01T01:00:00Z', {
        kind: STAY_CHANGE_KIND.CREATE,
        newValue: {
          source: 'MANUAL',
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          duplicateOf: [otherTeam.id],
        },
      });
      const { items } = await queries.entryHistory(
        { id: id.readerA },
        fresh.id,
      );
      expect(items[0].newValue).toEqual({
        source: 'MANUAL',
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
      });
      expect(JSON.stringify(items)).not.toContain(otherTeam.id);
    });
    it('gives none when the new entry itself hides its decision from the person', async () => {
      const record = await scratch.db.case.create({
        data: {
          name: `${tag} dup own case ${++n}`,
          assignedTeamId: id.A,
          createdById: id.writer,
          investigatorId: id.writer,
          caseProvenance: 'DIRECT_DISCOVERY',
          fieldDefinitionVersionId: hiding,
        },
      });
      const readable = await seeded();
      const fresh = await seeded({
        recordKind: 'CASE',
        caseId: record.id,
        everLinked: true,
      });
      await change(fresh.id, '2085-01-01T01:00:00Z', {
        kind: STAY_CHANGE_KIND.CREATE,
        newValue: {
          source: 'MANUAL',
          register: 'SUSPENSION',
          recordKind: 'CASE',
          duplicateOf: [readable.id],
        },
      });
      expect(await duplicateIdsOf(id.readerA, fresh.id)).toBeUndefined();
      expect(await duplicateIdsOf(id.sensitive, fresh.id)).toEqual([
        readable.id,
      ]);
    });
  });

  describe('the rows that name another entry (I1, BR-18, AC-111)', () => {
    /** A suspension entry of a case and the discontinuation entry that continues it, with the rows each writer leaves. */
    const moved = async () => {
      const from = await seeded({
        recordKind: 'CASE',
        status: 'MOVED_TO_DISCONTINUATION',
      });
      const to = await seeded({
        code: `${tag}-DC${from.code.split('-E')[1]}`,
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
        previousEntryId: from.id,
      });
      await change(from.id, '2085-01-01T01:00:00Z', {
        kind: STAY_CHANGE_KIND.MOVE_TO_DISCONTINUATION,
        newValue: {
          status: 'MOVED_TO_DISCONTINUATION',
          continuedById: to.id,
          continuedByCode: to.code,
        },
      });
      await change(from.id, '2085-01-02T01:00:00Z', {
        kind: STAY_CHANGE_KIND.RECORD_EXPIRY,
        newValue: {
          status: 'MOVED_TO_DISCONTINUATION',
          continuedById: to.id,
          continuedByCode: to.code,
        },
      });
      await change(from.id, '2085-01-03T01:00:00Z', {
        kind: STAY_CHANGE_KIND.UNDO_EXPIRY,
        reason: 'mistake',
        newValue: {
          status: 'ACTIVE',
          removedContinuationCode: `${to.code}-GONE`,
        },
      });
      await change(to.id, '2085-01-01T01:00:00Z', {
        kind: STAY_CHANGE_KIND.CREATE,
        newValue: {
          source: 'FROM_CASE',
          sequenceNo: 1,
          previousEntryId: from.id,
        },
      });
      return { from, to };
    };
    const history = async (reader: string, entryId: string) =>
      JSON.stringify(
        (await queries.entryHistory({ id: reader }, entryId)).items,
      );

    it('names the discontinuation entry to a reader of that register only', async () => {
      const { from, to } = await moved();

      const without = await history(id.noDc, from.id);
      expect(without).not.toContain(to.id);
      expect(without).not.toContain(to.code);

      const reading = await history(id.readerA, from.id);
      expect(reading).toContain(to.id);
      expect(reading).toContain(to.code);
      expect(reading).toContain(`${to.code}-GONE`);
    });

    it('names the suspension entry continued to a reader of that entry only', async () => {
      const { from, to } = await moved();
      // Out of the reader's reach: the entry the continuation continues belongs to another team.
      await scratch.db.stayEntry.update({
        where: { id: from.id },
        data: { assignedTeamId: id.B },
      });

      expect(await history(id.readerA, to.id)).not.toContain(from.id);
      expect(await history(id.writer, to.id)).toContain(from.id);
    });

    it('names the other side of an un-merge to a reader of that entry only', async () => {
      const mine = await seeded();
      const theirs = await seeded({ assignedTeamId: id.B });
      await change(mine.id, '2085-01-01T01:00:00Z', {
        kind: STAY_CHANGE_KIND.UNMERGE,
        reason: 'wrong merge',
        newValue: {
          role: 'SOURCE',
          status: 'ACTIVE',
          entryId: theirs.id,
          code: theirs.code,
        },
      });

      const out = await history(id.readerA, mine.id);
      expect(out).not.toContain(theirs.id);
      expect(out).not.toContain(theirs.code);
      expect(out).toContain('SOURCE');
      expect(await history(id.writer, mine.id)).toContain(theirs.code);
    });
  });

  describe('the names of the accused (AC-78)', () => {
    it('a row an import wrote for an accused gives the batch, not the name nor the year', async () => {
      const entry = await seeded();
      await change(entry.id, '2085-01-01T01:00:00Z', {
        kind: STAY_CHANGE_KIND.ACCUSED_ADDED_BY_IMPORT,
        newValue: {
          fullName: `${tag} Tran Van Secret`,
          birthYear: 1979,
          importBatchId: 'batch-1',
        },
      });
      const { items } = await queries.entryHistory(
        { id: id.readerA },
        entry.id,
      );
      expect(items[0].newValue).toEqual({ importBatchId: 'batch-1' });
      expect(JSON.stringify(items)).not.toContain('Secret');
      expect(JSON.stringify(items)).not.toContain('1979');
    });
  });

  describe('what the commands write into the audit trail (AC-78, BR-24)', () => {
    it('is the person, the time, the code and the kind of operation: no text of the case, no decision, no name of an accused', async () => {
      const text = `${tag} the text of the case`;
      const secretName = `${tag} Nguyen Van Hidden`;
      const record = await scratch.db.case.create({
        data: {
          name: `${tag} case ${++n}`,
          assignedTeamId: id.A,
          createdById: id.writer,
          investigatorId: id.writer,
          caseProvenance: 'DIRECT_DISCOVERY',
        },
      });
      const subject = await scratch.db.subject.create({
        data: { fullName: secretName, caseId: record.id },
      });
      const actor = { id: id.writer, ipAddress: '10.0.0.9', userAgent: 'jest' };
      const decisionNumber = `${tag}-SECRET-DECISION`;
      const created = await commands.create(
        actor,
        teamA(),
        {
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          crimeId: id.crime,
          content: text,
          decisionNumber,
          decisionDate: day('2085-03-10'),
          receivedOn: day('2085-02-01'),
          reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'],
          legalBasisClause: 'Điểm a khoản 1 Điều 148',
          legalBasisContent: text,
          assignedTeamId: id.A,
        },
        NOW,
      );
      const edited = await commands.update(
        actor,
        teamA(),
        created.entry.id,
        {
          expectedUpdatedAt: created.entry.updatedAt,
          content: `${text} edited`,
          decisionNumber: `${decisionNumber}-2`,
        },
        NOW,
      );
      const withAccused = await seeded({
        recordKind: 'CASE',
        caseId: record.id,
        everLinked: true,
      });
      await commands.update(
        actor,
        teamA(),
        withAccused.id,
        {
          expectedUpdatedAt: withAccused.updatedAt,
          accused: [
            { fullName: secretName, birthYear: 1981, subjectId: subject.id },
          ],
        },
        NOW,
      );
      await commands.remove(actor, teamA(), created.entry.id, edited.updatedAt);

      const rows = await scratch.db.auditLog.findMany({
        where: { userId: id.writer },
      });
      expect(rows.length).toBeGreaterThanOrEqual(4);
      const everything = JSON.stringify(rows);
      for (const secret of [text, secretName, 'SECRET-DECISION'])
        expect(everything).not.toContain(secret);
      // As a value of its own: the same four digits turn up by chance inside a random id.
      expect(everything).not.toMatch(/(?<![0-9a-z-])1981(?![0-9a-z-])/i);
      // What it does hold: who, what kind of operation, and the code of the record.
      expect(rows.every((r) => r.userId === id.writer && r.action)).toBe(true);
      expect(everything).toContain(created.entry.code);
    });
  });
});
