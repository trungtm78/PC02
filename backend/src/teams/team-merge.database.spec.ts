import { PrismaClient, type StayEntry } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { TeamLifecycleService } from './team-lifecycle.service';
import {
  TeamMergeService,
  UNSUPPORTED_REFERENCE_CODE,
} from './team-merge.service';

/**
 * Merging a team into another, on a REAL PostgreSQL.
 *
 * Merge moves records of every kind (members, handoffs, petitions, grants, report targets) in one transaction and keeps
 * a manifest to undo it. What only a real database shows: the unique keys that a plain "change the team id" would
 * violate (a person in both teams, the same grant twice), the set-based manifest, the undo that must not overwrite what
 * changed since, and that every foreign key to `teams` has a decision.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

run('Team merge on PostgreSQL', () => {
  let db: PrismaClient;
  let pg: Client;
  let lifecycle: TeamLifecycleService;
  let service: TeamMergeService;
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const tag = `tm-${randomUUID().slice(0, 8)}`;
  let n = 0;
  let u1 = '';
  let u2 = '';
  let u3 = '';

  const team = (data: Record<string, unknown> = {}) => {
    n += 1;
    return db.team.create({
      data: { code: `${tag}-${n}`, name: `${tag}-${n}`, ...data },
    });
  };
  const petition = (assignedTeamId: string) => {
    n += 1;
    return db.petition.create({
      data: {
        senderName: `${tag}-p${n}`,
        receivedDate: new Date('2026-01-01'),
        stt: `${tag}-${n}`,
        assignedTeamId,
      },
    });
  };

  beforeAll(async () => {
    const u = new URL(url!);
    if (
      u.hostname !== '127.0.0.1' ||
      ![
        '/pc02_dynamic_reports_test',
        '/pc02_goiy_scope_test',
        '/pc02_unit_chart_test',
      ].includes(u.pathname)
    ) {
      throw new Error(
        'Refused: DYN_REPORTS_DATABASE_URL must point at a local scratch database',
      );
    }
    db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url! }),
    });
    pg = new Client({ connectionString: url! });
    await pg.connect();
    lifecycle = new TeamLifecycleService(db as never, audit as never);
    service = new TeamMergeService(db as never, audit as never, lifecycle);
    const role = await db.role.create({ data: { name: `${tag}-role` } });
    const mk = async (name: string) =>
      (
        await db.user.create({
          data: {
            username: `${tag}-${name}`,
            passwordHash: 'x',
            roleId: role.id,
          },
        })
      ).id;
    u1 = await mk('u1');
    u2 = await mk('u2');
    u3 = await mk('u3');
  });

  afterAll(async () => {
    const teams = await db.team.findMany({
      where: { code: { startsWith: tag } },
      select: { id: true },
    });
    const ids = teams.map((t) => t.id);
    await db.teamMergeOperation.deleteMany({
      where: {
        OR: [{ sourceTeamId: { in: ids } }, { targetTeamId: { in: ids } }],
      },
    });
    await db.dynReportAssignment.deleteMany({ where: { teamId: { in: ids } } });
    await db.dynReportPeriod.deleteMany({
      where: { report: { code: { startsWith: tag } } },
    });
    await db.dynReportTarget.deleteMany({ where: { teamId: { in: ids } } });
    await db.dynReportVersion.deleteMany({
      where: { report: { code: { startsWith: tag } } },
    });
    await db.dynReport.deleteMany({ where: { code: { startsWith: tag } } });
    await db.dataAccessGrant.deleteMany({ where: { teamId: { in: ids } } });
    await db.stayEntry.deleteMany({ where: { code: { startsWith: tag } } });
    await db.petition.deleteMany({
      where: { senderName: { startsWith: tag } },
    });
    await db.incident.deleteMany({ where: { code: { startsWith: tag } } });
    await db.case.deleteMany({ where: { name: { startsWith: tag } } });
    const wards = await db.wardAssignment.findMany({
      where: { summary: { startsWith: tag } },
      select: { id: true },
    });
    const wardIds = wards.map((w) => w.id);
    await db.wardAssignmentDecision.deleteMany({
      where: { round: { assignmentId: { in: wardIds } } },
    });
    await db.wardAssignmentRound.deleteMany({
      where: { assignmentId: { in: wardIds } },
    });
    await db.wardAssignment.deleteMany({ where: { id: { in: wardIds } } });
    await db.wardInvestigator.deleteMany({
      where: { fullName: { startsWith: tag } },
    });
    await db.directory.deleteMany({ where: { code: { startsWith: tag } } });
    await db.userTeam.deleteMany({ where: { teamId: { in: ids } } });
    // children first
    await db.team.deleteMany({
      where: { code: { startsWith: tag }, parentId: { not: null } },
    });
    await db.team.deleteMany({ where: { code: { startsWith: tag } } });
    await db.user.deleteMany({ where: { username: { startsWith: tag } } });
    await db.role.deleteMany({ where: { name: { startsWith: tag } } });
    await pg.end();
    await db.$disconnect();
  });

  async function report(name: string) {
    const r = await db.dynReport.create({
      data: {
        code: `${tag}-${name}-${++n}`,
        name: `${tag} ${name}`,
        status: 'PUBLISHED',
      },
    });
    const v = await db.dynReportVersion.create({
      data: {
        reportId: r.id,
        version: 1,
        status: 'PUBLISHED',
        fileBytes: Buffer.from('x'),
        sha256: 'f'.repeat(64),
        fileName: 'm.xlsx',
        selectedSheets: ['S'],
        layout: {},
        parserVersion: 't',
        engineVersion: 't',
      },
    });
    return { reportId: r.id, versionId: v.id };
  }

  /** A source team S and a target T with one of everything the merge has to deal with. */
  async function scenario() {
    const S = await team({ name: `${tag}-S${++n}` });
    const T = await team({ name: `${tag}-T${++n}` });
    const child = await team({ parentId: S.id });
    // u1 is in both (leader of S, plain member of T), u2 only in S, u3 only in T.
    await db.userTeam.createMany({
      data: [
        { userId: u1, teamId: S.id, isLeader: true },
        { userId: u1, teamId: T.id, isLeader: false },
        { userId: u2, teamId: S.id },
        { userId: u3, teamId: T.id },
      ],
    });
    const p1 = await petition(S.id);
    const p2 = await petition(S.id);
    const keep = await petition(T.id);
    await db.dataAccessGrant.createMany({
      data: [
        { granteeId: u1, teamId: S.id, accessLevel: 'READ', grantedById: u3 },
        { granteeId: u1, teamId: T.id, accessLevel: 'READ', grantedById: u3 },
        { granteeId: u2, teamId: S.id, accessLevel: 'WRITE', grantedById: u3 },
      ],
    });
    // Report targets: R1 is open for S only (moves); R2 is open for both (T keeps its own, S's is left); R3 is closed.
    const r1 = await report('r1');
    const r2 = await report('r2');
    const r3 = await report('r3');
    const t1 = await db.dynReportTarget.create({
      data: { reportId: r1.reportId, teamId: S.id },
    });
    const t2s = await db.dynReportTarget.create({
      data: { reportId: r2.reportId, teamId: S.id },
    });
    await db.dynReportTarget.create({
      data: { reportId: r2.reportId, teamId: T.id },
    });
    const t3 = await db.dynReportTarget.create({
      data: {
        reportId: r3.reportId,
        teamId: S.id,
        validTo: new Date('2026-02-01'),
      },
    });
    // A generated period keeps S's assignment: history is never rewritten.
    const period = await db.dynReportPeriod.create({
      data: {
        reportId: r1.reportId,
        versionId: r1.versionId,
        periodKey: '2026-01',
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-01-31'),
        opensAt: new Date('2026-01-01'),
        dueAt: new Date('2026-02-05'),
        scheduleSnapshot: {},
      },
    });
    const assignment = await db.dynReportAssignment.create({
      data: { periodId: period.id, teamId: S.id, teamSnapshot: {} },
    });
    return { S, T, child, p1, p2, keep, t1, t2s, t3, assignment };
  }

  const memberships = async (teamId: string) =>
    (
      await db.userTeam.findMany({
        where: { teamId },
        orderBy: { userId: 'asc' },
      })
    ).map((m) => ({ userId: m.userId, isLeader: m.isLeader }));

  describe('merge', () => {
    it('moves everything the source holds to the target, resolving what would collide', async () => {
      const s = await scenario();
      const before = await db.petition.findUniqueOrThrow({
        where: { id: s.p1.id },
      });

      const result = await service.merge(s.S.id, s.T.id, 'actor');

      // members: u1 is in both -> one row, and the leader flag is kept; u2 moved; u3 untouched; the source is empty
      expect(await memberships(s.T.id)).toEqual(
        expect.arrayContaining([
          { userId: u1, isLeader: true },
          { userId: u2, isLeader: false },
          { userId: u3, isLeader: false },
        ]),
      );
      expect(await memberships(s.T.id)).toHaveLength(3);
      expect(await memberships(s.S.id)).toEqual([]);
      // petitions and the child team follow; a record of another team does not; nothing is "touched" (updatedAt stays)
      expect(
        (
          await db.petition.findMany({
            where: { id: { in: [s.p1.id, s.p2.id] } },
          })
        ).map((p) => p.assignedTeamId),
      ).toEqual([s.T.id, s.T.id]);
      expect(
        (await db.petition.findUniqueOrThrow({ where: { id: s.keep.id } }))
          .assignedTeamId,
      ).toBe(s.T.id);
      expect(
        (await db.petition.findUniqueOrThrow({ where: { id: s.p1.id } }))
          .updatedAt,
      ).toEqual(before.updatedAt);
      expect(
        (await db.team.findUniqueOrThrow({ where: { id: s.child.id } }))
          .parentId,
      ).toBe(s.T.id);
      // grants: u1's READ on S duplicated the one on T and is dropped; u2's WRITE moves
      const grants = await db.dataAccessGrant.findMany({
        where: { teamId: { in: [s.S.id, s.T.id] } },
      });
      expect(grants.filter((g) => g.teamId === s.S.id)).toEqual([]);
      expect(grants.filter((g) => g.teamId === s.T.id)).toHaveLength(2);
      // report targets: R1 moves, R2 stays (T already has an open one), the closed one stays; the assignment stays
      expect(
        (await db.dynReportTarget.findUniqueOrThrow({ where: { id: s.t1.id } }))
          .teamId,
      ).toBe(s.T.id);
      expect(
        (
          await db.dynReportTarget.findUniqueOrThrow({
            where: { id: s.t2s.id },
          })
        ).teamId,
      ).toBe(s.S.id);
      expect(
        (await db.dynReportTarget.findUniqueOrThrow({ where: { id: s.t3.id } }))
          .teamId,
      ).toBe(s.S.id);
      expect(
        (
          await db.dynReportAssignment.findUniqueOrThrow({
            where: { id: s.assignment.id },
          })
        ).teamId,
      ).toBe(s.S.id);
      // the source is archived, the operation recorded and audited without any figures from the records
      const source = await db.team.findUniqueOrThrow({ where: { id: s.S.id } });
      expect(source).toMatchObject({
        status: 'ARCHIVED',
        archivedById: 'actor',
      });
      expect(
        await db.teamMergeOperation.findUniqueOrThrow({
          where: { id: result.operationId },
        }),
      ).toMatchObject({
        status: 'APPLIED',
        sourceTeamId: s.S.id,
        targetTeamId: s.T.id,
        sourcePreviousStatus: 'ACTIVE',
      });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'TEAM_MERGED', subjectId: s.S.id }),
      );
    });

    it('a ward unit merged into another takes its requests and investigators with it; a PC02 unit merged takes the requests it follows; a decision taken stays as it was; undo puts them back', async () => {
      // Wards are merged by administrative reform, and so are units of PC02.
      const ward = async (key: string) =>
        (
          await db.directory.create({
            data: { type: 'WARD', code: `${tag}-${key}-${++n}`, name: key },
          })
        ).id;
      const S = await team({ wardId: await ward('s') });
      const T = await team({ wardId: await ward('t') });
      const followA = await team({});
      const followB = await team({});
      const investigator = await db.wardInvestigator.create({
        data: { teamId: S.id, fullName: `${tag} ĐTV`, createdById: u1 },
      });
      const request = await db.wardAssignment.create({
        data: {
          assignedTeamId: S.id,
          enteredById: u1,
          caseType: 'CASE',
          summary: `${tag} request`,
          content: 'c',
          entryOfficerName: 'x',
          status: 'APPROVED',
          followUpTeamId: followA.id,
          assignedInvestigatorId: investigator.id,
        },
      });
      const round = await db.wardAssignmentRound.create({
        data: {
          assignmentId: request.id,
          sequence: 1,
          submissionNo: 1,
          status: 'DECIDED',
          priorStatus: 'DRAFT',
          submittedById: u1,
          snapshot: {},
        },
      });
      const decision = await db.wardAssignmentDecision.create({
        data: {
          roundId: round.id,
          kind: 'APPROVE',
          decidedById: u1,
          requirements: [],
          followUpTeamId: followA.id,
          assignedInvestigatorId: investigator.id,
        },
      });
      // A request of the other ward is not touched by either merge.
      const other = await db.wardAssignment.create({
        data: {
          assignedTeamId: T.id,
          enteredById: u1,
          caseType: 'INCIDENT',
          summary: `${tag} other`,
          content: 'c',
          entryOfficerName: 'x',
          followUpTeamId: followB.id,
        },
      });

      const wards = await service.merge(S.id, T.id, 'actor');
      expect(
        await db.wardAssignment.findUniqueOrThrow({
          where: { id: request.id },
        }),
      ).toMatchObject({ assignedTeamId: T.id, followUpTeamId: followA.id });
      expect(
        (
          await db.wardInvestigator.findUniqueOrThrow({
            where: { id: investigator.id },
          })
        ).teamId,
      ).toBe(T.id);

      const units = await service.merge(followA.id, followB.id, 'actor');
      expect(
        (
          await db.wardAssignment.findUniqueOrThrow({
            where: { id: request.id },
          })
        ).followUpTeamId,
      ).toBe(followB.id);
      // The decision records what was decided, as it was decided.
      expect(
        (
          await db.wardAssignmentDecision.findUniqueOrThrow({
            where: { id: decision.id },
          })
        ).followUpTeamId,
      ).toBe(followA.id);
      expect(
        await db.wardAssignment.findUniqueOrThrow({ where: { id: other.id } }),
      ).toMatchObject({ assignedTeamId: T.id, followUpTeamId: followB.id });

      await service.undo(units.operationId, 'actor2');
      await service.undo(wards.operationId, 'actor2');
      expect(
        await db.wardAssignment.findUniqueOrThrow({
          where: { id: request.id },
        }),
      ).toMatchObject({ assignedTeamId: S.id, followUpTeamId: followA.id });
      expect(
        (
          await db.wardInvestigator.findUniqueOrThrow({
            where: { id: investigator.id },
          })
        ).teamId,
      ).toBe(S.id);
      expect(
        await db.wardAssignment.findUniqueOrThrow({ where: { id: other.id } }),
      ).toMatchObject({ assignedTeamId: T.id, followUpTeamId: followB.id });
    });

    it('ward requests and investigators move only into another ward unit; a PC02 unit following requests only into a non-ward one', async () => {
      const ward = async (key: string) =>
        (
          await db.directory.create({
            data: { type: 'WARD', code: `${tag}-${key}-${++n}`, name: key },
          })
        ).id;
      const W = await team({ wardId: await ward('w') });
      const otherWard = await team({ wardId: await ward('w2') });
      const pc02 = await team({});
      const pc02b = await team({});
      await db.wardInvestigator.create({
        data: { teamId: W.id, fullName: `${tag} ĐTV W`, createdById: u1 },
      });
      await db.wardAssignment.create({
        data: {
          assignedTeamId: otherWard.id,
          enteredById: u1,
          caseType: 'CASE',
          summary: `${tag} followed`,
          content: 'c',
          entryOfficerName: 'x',
          followUpTeamId: pc02.id,
        },
      });
      await expect(
        service.merge(W.id, pc02b.id, 'actor'),
      ).rejects.toMatchObject({
        response: {
          code: 'TEAM_MERGE_WARD_TARGET_NOT_WARD',
          details: [{ count: 1 }],
        },
      });
      await expect(service.preview(W.id, pc02b.id)).rejects.toMatchObject({
        response: { code: 'TEAM_MERGE_WARD_TARGET_NOT_WARD' },
      });
      await expect(
        service.merge(pc02.id, otherWard.id, 'actor'),
      ).rejects.toMatchObject({
        response: {
          code: 'TEAM_MERGE_FOLLOW_UP_TARGET_WARD',
          details: [{ count: 1 }],
        },
      });
      // Nothing moved, nothing archived.
      expect(
        (await db.team.findUniqueOrThrow({ where: { id: W.id } })).status,
      ).toBe('ACTIVE');
      expect(await db.wardInvestigator.count({ where: { teamId: W.id } })).toBe(
        1,
      );
      // The same kind of unit is fine.
      const { operationId } = await service.merge(W.id, otherWard.id, 'actor');
      expect(operationId).toEqual(expect.any(String));
    });

    it('an undo that would leave a request naming an investigator of another unit is refused whole', async () => {
      const ward = async (key: string) =>
        (
          await db.directory.create({
            data: { type: 'WARD', code: `${tag}-${key}-${++n}`, name: key },
          })
        ).id;
      const S = await team({ wardId: await ward('s') });
      const T = await team({ wardId: await ward('t') });
      const fromS = await db.wardInvestigator.create({
        data: { teamId: S.id, fullName: `${tag} ĐTV của S`, createdById: u1 },
      });
      const { operationId } = await service.merge(S.id, T.id, 'actor');
      // After the merge, T writes a new request proposing the investigator who came from S.
      const made = await db.wardAssignment.create({
        data: {
          assignedTeamId: T.id,
          enteredById: u1,
          caseType: 'CASE',
          summary: `${tag} after merge`,
          content: 'c',
          entryOfficerName: 'x',
          proposedInvestigatorId: fromS.id,
        },
      });
      await expect(service.undo(operationId, 'actor2')).rejects.toMatchObject({
        response: {
          code: 'TEAM_MERGE_UNDO_WARD_CONFLICT',
          details: [{ kind: 'INVESTIGATOR', count: 1 }],
        },
      });
      // Rolled back: the investigator is still in T, the operation still applied, the source still archived.
      expect(
        (
          await db.wardInvestigator.findUniqueOrThrow({
            where: { id: fromS.id },
          })
        ).teamId,
      ).toBe(T.id);
      expect(
        (
          await db.teamMergeOperation.findUniqueOrThrow({
            where: { id: operationId },
          })
        ).status,
      ).toBe('APPLIED');
      expect(
        (await db.team.findUniqueOrThrow({ where: { id: S.id } })).status,
      ).toBe('ARCHIVED');
      // Once the request names nobody of the other unit, the undo goes through.
      await db.wardAssignment.update({
        where: { id: made.id },
        data: { proposedInvestigatorId: null },
      });
      await service.undo(operationId, 'actor2');
      expect(
        (
          await db.wardInvestigator.findUniqueOrThrow({
            where: { id: fromS.id },
          })
        ).teamId,
      ).toBe(S.id);
    });

    it('an undo that would put ward requests back into a unit that is no longer a ward unit is refused whole', async () => {
      const ward = async (key: string) =>
        (
          await db.directory.create({
            data: { type: 'WARD', code: `${tag}-${key}-${++n}`, name: key },
          })
        ).id;
      const S = await team({ wardId: await ward('s') });
      const T = await team({ wardId: await ward('t') });
      await db.wardAssignment.create({
        data: {
          assignedTeamId: S.id,
          enteredById: u1,
          caseType: 'CASE',
          summary: `${tag} kind`,
          content: 'c',
          entryOfficerName: 'x',
        },
      });
      const { operationId } = await service.merge(S.id, T.id, 'actor');
      // Since the merge, the archived source was made a unit that is not a ward unit.
      await db.team.update({ where: { id: S.id }, data: { wardId: null } });
      await expect(service.undo(operationId, 'actor2')).rejects.toMatchObject({
        response: {
          code: 'TEAM_MERGE_UNDO_WARD_CONFLICT',
          details: [{ kind: 'UNIT_KIND', count: 1 }],
        },
      });
      expect(
        (
          await db.teamMergeOperation.findUniqueOrThrow({
            where: { id: operationId },
          })
        ).status,
      ).toBe('APPLIED');
    });

    it('an undo that would separate a re-assignment from the request it re-assigns is refused whole', async () => {
      const ward = async (key: string) =>
        (
          await db.directory.create({
            data: { type: 'WARD', code: `${tag}-${key}-${++n}`, name: key },
          })
        ).id;
      const S = await team({ wardId: await ward('s') });
      const T = await team({ wardId: await ward('t') });
      const approved = await db.wardAssignment.create({
        data: {
          assignedTeamId: S.id,
          enteredById: u1,
          caseType: 'CASE',
          summary: `${tag} approved`,
          content: 'c',
          entryOfficerName: 'x',
          status: 'APPROVED',
        },
      });
      const { operationId } = await service.merge(S.id, T.id, 'actor');
      // After the merge, T re-assigns the request that came from S.
      await db.wardAssignment.create({
        data: {
          assignedTeamId: T.id,
          enteredById: u1,
          caseType: 'CASE',
          kind: 'REASSIGN',
          previousAssignmentId: approved.id,
          reassignReason: 'x',
          summary: `${tag} again`,
          content: 'c',
          entryOfficerName: 'x',
        },
      });
      await expect(service.undo(operationId, 'actor2')).rejects.toMatchObject({
        response: {
          code: 'TEAM_MERGE_UNDO_WARD_CONFLICT',
          details: [{ kind: 'PREVIOUS', count: 1 }],
        },
      });
      expect(
        (
          await db.wardAssignment.findUniqueOrThrow({
            where: { id: approved.id },
          })
        ).assignedTeamId,
      ).toBe(T.id);
    });

    it('an undo takes the ward rows in the order the ward commands do: a request first, then its investigator', async () => {
      const ward = async (key: string) =>
        (
          await db.directory.create({
            data: { type: 'WARD', code: `${tag}-${key}-${++n}`, name: key },
          })
        ).id;
      const S = await team({ wardId: await ward('s') });
      const T = await team({ wardId: await ward('t') });
      const investigator = await db.wardInvestigator.create({
        data: { teamId: S.id, fullName: `${tag} ĐTV khoá`, createdById: u1 },
      });
      const request = await db.wardAssignment.create({
        data: {
          assignedTeamId: S.id,
          enteredById: u1,
          caseType: 'CASE',
          summary: `${tag} lock`,
          content: 'c',
          entryOfficerName: 'x',
          proposedInvestigatorId: investigator.id,
        },
      });
      const { operationId } = await service.merge(S.id, T.id, 'actor');
      // A command in flight: it holds the request and is about to take its investigator (as a submission does).
      const command = new Client({ connectionString: url! });
      await command.connect();
      try {
        await command.query('BEGIN');
        await command.query(`SET LOCAL lock_timeout = '5s'`);
        await command.query(
          'SELECT id FROM ward_assignments WHERE id = $1 FOR UPDATE',
          [request.id],
        );
        const undoing = service.undo(operationId, 'actor2');
        const deadline = Date.now() + 20_000;
        for (;;) {
          const { rows } = await pg.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE NOT l.granted AND a.query ILIKE '%ward_assignments%'`,
          );
          if (rows[0].n >= 1) break;
          if (Date.now() > deadline)
            throw new Error('the undo never waited for the request');
          await new Promise((resolve) => setImmediate(resolve));
        }
        // The undo waits at the request and holds nothing of the investigator: the command takes it at once.
        await command.query(
          'SELECT id FROM ward_investigators WHERE id = $1 FOR SHARE',
          [investigator.id],
        );
        await command.query('COMMIT');
        await undoing;
      } finally {
        await command.query('ROLLBACK').catch(() => undefined);
        await command.end();
      }
      expect(
        (
          await db.wardInvestigator.findUniqueOrThrow({
            where: { id: investigator.id },
          })
        ).teamId,
      ).toBe(S.id);
      expect(
        (
          await db.wardAssignment.findUniqueOrThrow({
            where: { id: request.id },
          })
        ).assignedTeamId,
      ).toBe(S.id);
    });

    it('the preview reports exactly what the merge then does', async () => {
      const s = await scenario();

      const preview = await service.preview(s.S.id, s.T.id);
      const result = await service.merge(s.S.id, s.T.id, 'actor');

      expect(preview.summary).toEqual(result.summary);
      const count = (table: string, column: string) =>
        result.summary.moved.find(
          (m) => m.table === table && m.column === column,
        )?.count;
      expect(count('petitions', 'assignedTeamId')).toBe(2);
      expect(count('user_teams', 'teamId')).toBe(1);
      expect(count('teams', 'parentId')).toBe(1);
      expect(count('dyn_report_targets', 'teamId')).toBe(1);
      expect(result.summary.duplicatesRemoved).toEqual(
        expect.arrayContaining([
          { table: 'user_teams', count: 1 },
          { table: 'data_access_grants', count: 1 },
        ]),
      );
      expect(result.summary.leadersRaised).toBe(1);
      expect(result.summary.skipped).toEqual(
        expect.arrayContaining([
          {
            table: 'dyn_report_assignments',
            column: 'teamId',
            count: 1,
            reason: 'HISTORY',
          },
          {
            table: 'dyn_report_targets',
            column: 'teamId',
            count: 1,
            reason: 'TARGET_HAS_ONE',
          },
          {
            table: 'dyn_report_targets',
            column: 'teamId',
            count: 1,
            reason: 'CLOSED',
          },
        ]),
      );
    });

    it('refuses to merge a team into itself, into a paused team, or an archived team into anything', async () => {
      const a = await team();
      const paused = await team({ status: 'INACTIVE' });
      const archived = await team({ status: 'ARCHIVED' });
      await expect(service.merge(a.id, a.id, 'actor')).rejects.toMatchObject({
        response: { code: 'TEAM_MERGE_SAME_TEAM' },
      });
      await expect(
        service.merge(a.id, paused.id, 'actor'),
      ).rejects.toMatchObject({
        response: { code: 'TEAM_MERGE_TARGET_NOT_ACTIVE' },
      });
      await expect(
        service.merge(archived.id, a.id, 'actor'),
      ).rejects.toMatchObject({
        response: { code: 'TEAM_INVALID_TRANSITION' },
      });
      await expect(
        service.merge('missing', a.id, 'actor'),
      ).rejects.toMatchObject({ status: 404 });
    });

    it('refuses to merge a team into one of its own descendants (that would orphan the tree)', async () => {
      const parent = await team();
      const kid = await team({ parentId: parent.id });
      const grandkid = await team({ parentId: kid.id });
      await expect(
        service.merge(parent.id, grandkid.id, 'actor'),
      ).rejects.toMatchObject({ response: { code: 'TEAM_MERGE_CYCLE' } });
    });

    it('a failure half way leaves nothing changed (one transaction)', async () => {
      const s = await scenario();
      // Make the last step fail inside the database: archiving the source writes the team row.
      const fn = `${tag.replace(/-/g, '_')}_boom`;
      await pg.query(
        `CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'boom'; END $$`,
      );
      await pg.query(
        `CREATE TRIGGER ${fn}_t BEFORE UPDATE OF "status" ON teams FOR EACH ROW WHEN (OLD.id = '${s.S.id}') EXECUTE FUNCTION ${fn}()`,
      );
      try {
        await expect(service.merge(s.S.id, s.T.id, 'actor')).rejects.toThrow();
      } finally {
        await pg.query(`DROP TRIGGER ${fn}_t ON teams`);
        await pg.query(`DROP FUNCTION ${fn}()`);
      }
      expect(await memberships(s.S.id)).toHaveLength(2);
      expect(
        (await db.petition.findUniqueOrThrow({ where: { id: s.p1.id } }))
          .assignedTeamId,
      ).toBe(s.S.id);
      expect(
        await db.teamMergeOperation.count({ where: { sourceTeamId: s.S.id } }),
      ).toBe(0);
    });
  });

  describe('the three units of a petition (SPEC BR-26, AC-11)', () => {
    it('all follow the merge and all come back; a reported result keeps the unit that reported it', async () => {
      const S = await team();
      const T = await team();
      const held = await db.petition.update({
        where: { id: (await petition(S.id)).id },
        data: { processingTeamId: S.id, createdTeamId: S.id },
      });
      const entered = await db.petition.update({
        where: { id: (await petition(T.id)).id },
        data: { processingTeamId: T.id, createdTeamId: S.id },
      });
      const entry = await db.petitionResultEntry.create({
        data: {
          petitionId: held.id,
          seq: 1,
          content: tag,
          source: 'POPUP',
          enteredTeamId: S.id,
        },
      });
      const unitsOf = async (petitionId: string) => {
        const p = await db.petition.findUniqueOrThrow({
          where: { id: petitionId },
        });
        return [p.assignedTeamId, p.processingTeamId, p.createdTeamId];
      };
      const reportedBy = async () =>
        (
          await db.petitionResultEntry.findUniqueOrThrow({
            where: { id: entry.id },
          })
        ).enteredTeamId;
      try {
        const { operationId } = await service.merge(S.id, T.id, 'actor');
        expect(await unitsOf(held.id)).toEqual([T.id, T.id, T.id]);
        expect(await unitsOf(entered.id)).toEqual([T.id, T.id, T.id]);
        expect(await reportedBy()).toBe(S.id);

        await service.undo(operationId, 'actor');
        expect(await unitsOf(held.id)).toEqual([S.id, S.id, S.id]);
        expect(await unitsOf(entered.id)).toEqual([T.id, T.id, S.id]);
        expect(await reportedBy()).toBe(S.id);
      } finally {
        // An entry is append-only: the database refuses its deletion unless the trigger is set aside for this row.
        await db.$transaction([
          db.$executeRawUnsafe('SET LOCAL session_replication_role = replica'),
          db.petitionResultEntry.deleteMany({ where: { id: entry.id } }),
        ]);
      }
    });
  });

  describe('undo', () => {
    it('puts every record back, the source returns to its previous state, and the operation closes', async () => {
      const s = await scenario();
      const { operationId } = await service.merge(s.S.id, s.T.id, 'actor');

      const undone = await service.undo(operationId, 'actor2');

      expect(await memberships(s.S.id)).toEqual(
        expect.arrayContaining([
          { userId: u1, isLeader: true },
          { userId: u2, isLeader: false },
        ]),
      );
      expect(await memberships(s.S.id)).toHaveLength(2);
      // u1's flag on T goes back to what it was
      expect(await memberships(s.T.id)).toEqual(
        expect.arrayContaining([
          { userId: u1, isLeader: false },
          { userId: u3, isLeader: false },
        ]),
      );
      expect(await memberships(s.T.id)).toHaveLength(2);
      expect(
        (await db.petition.findUniqueOrThrow({ where: { id: s.p1.id } }))
          .assignedTeamId,
      ).toBe(s.S.id);
      expect(
        (await db.petition.findUniqueOrThrow({ where: { id: s.keep.id } }))
          .assignedTeamId,
      ).toBe(s.T.id);
      expect(
        (await db.team.findUniqueOrThrow({ where: { id: s.child.id } }))
          .parentId,
      ).toBe(s.S.id);
      expect(
        await db.dataAccessGrant.count({ where: { teamId: s.S.id } }),
      ).toBe(2);
      expect(
        (await db.dynReportTarget.findUniqueOrThrow({ where: { id: s.t1.id } }))
          .teamId,
      ).toBe(s.S.id);
      expect(
        await db.team.findUniqueOrThrow({ where: { id: s.S.id } }),
      ).toMatchObject({ status: 'ACTIVE', archivedById: null });
      expect(
        await db.teamMergeOperation.findUniqueOrThrow({
          where: { id: operationId },
        }),
      ).toMatchObject({
        status: 'UNDONE',
        undoneById: 'actor2',
      });
      expect(undone.skipped).toBe(0);
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'TEAM_MERGE_UNDONE' }),
      );
    });

    it('does not overwrite what changed since: a record moved on is left where it is and reported', async () => {
      const s = await scenario();
      const other = await team();
      const { operationId } = await service.merge(s.S.id, s.T.id, 'actor');
      await db.petition.update({
        where: { id: s.p1.id },
        data: { assignedTeamId: other.id },
      });

      const undone = await service.undo(operationId, 'actor');

      expect(
        (await db.petition.findUniqueOrThrow({ where: { id: s.p1.id } }))
          .assignedTeamId,
      ).toBe(other.id);
      expect(
        (await db.petition.findUniqueOrThrow({ where: { id: s.p2.id } }))
          .assignedTeamId,
      ).toBe(s.S.id);
      expect(undone.skipped).toBe(1);
      // Not only how many: which kind of record was left where it is.
      expect(undone.skippedItems).toEqual([{ table: 'petitions', count: 1 }]);
    });

    it('a person re-added to the source since the merge is not duplicated or lost', async () => {
      const s = await scenario();
      const { operationId } = await service.merge(s.S.id, s.T.id, 'actor');
      await db.userTeam.create({ data: { userId: u2, teamId: s.S.id } });

      await expect(service.undo(operationId, 'actor')).resolves.toBeDefined();

      expect(
        (await memberships(s.S.id)).filter((m) => m.userId === u2),
      ).toHaveLength(1);
    });

    it('a grant recreated on the source since the merge does not make the undo fail on the unique key', async () => {
      const s = await scenario();
      const { operationId } = await service.merge(s.S.id, s.T.id, 'actor');
      // u2's WRITE grant moved to T; someone has since granted the same thing on S again.
      await db.dataAccessGrant.create({
        data: {
          granteeId: u2,
          teamId: s.S.id,
          accessLevel: 'WRITE',
          grantedById: u3,
        },
      });

      const undone = await service.undo(operationId, 'actor');

      // the moved grant stays on T (the equal one on S is kept), and the undo as a whole still completes
      expect(
        await db.dataAccessGrant.count({
          where: { teamId: s.S.id, granteeId: u2, accessLevel: 'WRITE' },
        }),
      ).toBe(1);
      expect(undone.skipped).toBeGreaterThanOrEqual(1);
      expect(
        await db.teamMergeOperation.findUniqueOrThrow({
          where: { id: operationId },
        }),
      ).toMatchObject({ status: 'UNDONE' });
    });

    it('a membership re-created on the target since the merge is a different membership: undo leaves it there', async () => {
      const s = await scenario();
      const { operationId } = await service.merge(s.S.id, s.T.id, 'actor');
      // u2 came over from S. Someone removes u2 from T and, separately, adds u2 to T again (a new row, a new joinedAt).
      await db.userTeam.delete({
        where: { userId_teamId: { userId: u2, teamId: s.T.id } },
      });
      await db.userTeam.create({
        data: {
          userId: u2,
          teamId: s.T.id,
          joinedAt: new Date('2030-01-01T00:00:00Z'),
        },
      });

      const undone = await service.undo(operationId, 'actor');

      expect((await memberships(s.T.id)).some((m) => m.userId === u2)).toBe(
        true,
      );
      expect((await memberships(s.S.id)).some((m) => m.userId === u2)).toBe(
        false,
      );
      expect(undone.skipped).toBeGreaterThanOrEqual(1);
    });

    it('a leader flag on a membership that was re-created since is not reverted', async () => {
      const s = await scenario();
      const { operationId } = await service.merge(s.S.id, s.T.id, 'actor');
      // u1's membership of T was raised to leader by the merge; it is removed and added again as a leader on purpose.
      await db.userTeam.delete({
        where: { userId_teamId: { userId: u1, teamId: s.T.id } },
      });
      await db.userTeam.create({
        data: {
          userId: u1,
          teamId: s.T.id,
          isLeader: true,
          joinedAt: new Date('2030-01-01T00:00:00Z'),
        },
      });

      await service.undo(operationId, 'actor');

      expect(
        (await memberships(s.T.id)).find((m) => m.userId === u1)?.isLeader,
      ).toBe(true);
    });

    it('undo never recreates a cycle: a child whose old parent has since been placed under it stays put', async () => {
      const s = await scenario();
      const { operationId } = await service.merge(s.S.id, s.T.id, 'actor');
      // The child was moved from S to T. Afterwards S (archived) is hung under that child: still a tree.
      await db.team.update({
        where: { id: s.S.id },
        data: { parentId: s.child.id },
      });

      const undone = await service.undo(operationId, 'actor');

      expect(
        (await db.team.findUniqueOrThrow({ where: { id: s.child.id } }))
          .parentId,
      ).toBe(s.T.id);
      expect(undone.skipped).toBeGreaterThanOrEqual(1);
    });

    it('an operation can be undone once; an unknown one is a 404', async () => {
      const s = await scenario();
      const { operationId } = await service.merge(s.S.id, s.T.id, 'actor');
      await service.undo(operationId, 'actor');

      await expect(service.undo(operationId, 'actor')).rejects.toMatchObject({
        response: { code: 'TEAM_MERGE_NOT_UNDOABLE' },
      });
      await expect(service.undo('missing', 'actor')).rejects.toMatchObject({
        status: 404,
      });
    });
  });

  /**
   * REGRESSION CONTRACT (SPEC AC-R07, as-is H7): what a merge and its undo do TODAY with the Vụ việc (incidents) and
   * Vụ án (cases) of the source team that are in Tạm đình chỉ. Suspension is not a reason to hold a record back: a
   * suspended record moves with the unit like any other, keeps every column except the unit, and undo puts it back.
   * The suspension register changes how these records are listed; it must not change which unit holds them.
   */
  describe('a source team that holds suspended incidents and cases', () => {
    const SUSPENDED_INCIDENT = 'TAM_DINH_CHI' as const;
    const SUSPENDED_CASE = 'TAM_DINH_CHI' as const;

    const incident = (
      assignedTeamId: string,
      status: 'TAM_DINH_CHI' | 'DANG_XAC_MINH',
      label: string,
    ) => {
      n += 1;
      return db.incident.create({
        data: {
          code: `${tag}-i${n}`,
          name: `${tag} ${label}`,
          status,
          deadline: new Date('2026-05-01T00:00:00.000Z'),
          assignedTeamId,
          ...(status === 'TAM_DINH_CHI'
            ? {
                soQuyetDinhTamDinhChiVV: '12/QD-TDC',
                ngayTamDinhChiVV: new Date('2026-03-10T00:00:00.000Z'),
              }
            : {}),
        },
      });
    };
    const lawCase = (
      assignedTeamId: string,
      status: 'TAM_DINH_CHI' | 'DANG_DIEU_TRA',
      label: string,
    ) => {
      n += 1;
      return db.case.create({
        data: {
          name: `${tag} ${label}`,
          caseProvenance: 'DIRECT_DISCOVERY',
          status,
          assignedTeamId,
          deadline: new Date('2026-06-01T00:00:00.000Z'),
        },
      });
    };

    /** S holds 2 suspended + 1 working incident and 2 suspended + 1 working case; T holds one suspended of each kind. */
    async function suspendedScenario() {
      const S = await team({ name: `${tag}-S${++n}` });
      const T = await team({ name: `${tag}-T${++n}` });
      const sIncidents = [
        await incident(S.id, SUSPENDED_INCIDENT, 's-inc-1'),
        await incident(S.id, SUSPENDED_INCIDENT, 's-inc-2'),
        await incident(S.id, 'DANG_XAC_MINH', 's-inc-work'),
      ];
      const sCases = [
        await lawCase(S.id, SUSPENDED_CASE, 's-case-1'),
        await lawCase(S.id, SUSPENDED_CASE, 's-case-2'),
        await lawCase(S.id, 'DANG_DIEU_TRA', 's-case-work'),
      ];
      const tIncident = await incident(T.id, SUSPENDED_INCIDENT, 't-inc');
      const tCase = await lawCase(T.id, SUSPENDED_CASE, 't-case');
      return { S, T, sIncidents, sCases, tIncident, tCase };
    }
    const moved = (
      summary: { moved: { table: string; column: string; count: number }[] },
      table: string,
    ) =>
      summary.moved.find(
        (m) => m.table === table && m.column === 'assignedTeamId',
      )?.count;

    it('moves every incident and case of the source, suspended or not, and the preview reports the same numbers', async () => {
      const s = await suspendedScenario();
      const incidentsBefore = await db.incident.findMany({
        where: { id: { in: s.sIncidents.map((i) => i.id) } },
        orderBy: { code: 'asc' },
      });
      const casesBefore = await db.case.findMany({
        where: { id: { in: s.sCases.map((c) => c.id) } },
        orderBy: { name: 'asc' },
      });
      const targetIncidentBefore = await db.incident.findUniqueOrThrow({
        where: { id: s.tIncident.id },
      });
      const targetCaseBefore = await db.case.findUniqueOrThrow({
        where: { id: s.tCase.id },
      });

      const preview = await service.preview(s.S.id, s.T.id);
      const result = await service.merge(s.S.id, s.T.id, 'actor');

      // the numbers: 3 incidents and 3 cases moved (2 suspended + 1 working of each); the target's own do not count
      expect(moved(result.summary, 'incidents')).toBe(3);
      expect(moved(result.summary, 'cases')).toBe(3);
      expect(preview.summary).toEqual(result.summary);
      // every moved record now sits in the target and is otherwise exactly as it was: status, decision columns, dates
      const incidentsAfter = await db.incident.findMany({
        where: { id: { in: s.sIncidents.map((i) => i.id) } },
        orderBy: { code: 'asc' },
      });
      const casesAfter = await db.case.findMany({
        where: { id: { in: s.sCases.map((c) => c.id) } },
        orderBy: { name: 'asc' },
      });
      expect(incidentsAfter).toEqual(
        incidentsBefore.map((row) => ({ ...row, assignedTeamId: s.T.id })),
      );
      expect(casesAfter).toEqual(
        casesBefore.map((row) => ({ ...row, assignedTeamId: s.T.id })),
      );
      expect(
        incidentsAfter.filter((i) => i.status === 'TAM_DINH_CHI'),
      ).toHaveLength(2);
      expect(
        casesAfter.filter((c) => c.status === 'TAM_DINH_CHI'),
      ).toHaveLength(2);
      // the target's own records are untouched
      expect(
        await db.incident.findUniqueOrThrow({ where: { id: s.tIncident.id } }),
      ).toEqual(targetIncidentBefore);
      expect(
        await db.case.findUniqueOrThrow({ where: { id: s.tCase.id } }),
      ).toEqual(targetCaseBefore);
    });

    it('undo gives back exactly the records that were moved, suspended ones included, with nothing skipped', async () => {
      const s = await suspendedScenario();
      const incidentsBefore = await db.incident.findMany({
        where: { id: { in: s.sIncidents.map((i) => i.id) } },
        orderBy: { code: 'asc' },
      });
      const casesBefore = await db.case.findMany({
        where: { id: { in: s.sCases.map((c) => c.id) } },
        orderBy: { name: 'asc' },
      });
      const { operationId } = await service.merge(s.S.id, s.T.id, 'actor');

      const undone = await service.undo(operationId, 'actor2');

      expect(undone.skipped).toBe(0);
      expect(undone.skippedItems).toEqual([]);
      expect(
        await db.incident.findMany({
          where: { id: { in: s.sIncidents.map((i) => i.id) } },
          orderBy: { code: 'asc' },
        }),
      ).toEqual(incidentsBefore);
      expect(
        await db.case.findMany({
          where: { id: { in: s.sCases.map((c) => c.id) } },
          orderBy: { name: 'asc' },
        }),
      ).toEqual(casesBefore);
      // the target's own suspended records never left the target
      expect(
        (await db.incident.findUniqueOrThrow({ where: { id: s.tIncident.id } }))
          .assignedTeamId,
      ).toBe(s.T.id);
      expect(
        (await db.case.findUniqueOrThrow({ where: { id: s.tCase.id } }))
          .assignedTeamId,
      ).toBe(s.T.id);
    });

    it('undo leaves a suspended record that was handed to a third unit since the merge where it is, and reports it by table', async () => {
      const s = await suspendedScenario();
      const other = await team();
      const { operationId } = await service.merge(s.S.id, s.T.id, 'actor');
      await db.incident.update({
        where: { id: s.sIncidents[0].id },
        data: { assignedTeamId: other.id },
      });
      await db.case.update({
        where: { id: s.sCases[0].id },
        data: { assignedTeamId: other.id },
      });

      const undone = await service.undo(operationId, 'actor2');

      expect(
        (
          await db.incident.findUniqueOrThrow({
            where: { id: s.sIncidents[0].id },
          })
        ).assignedTeamId,
      ).toBe(other.id);
      expect(
        (await db.case.findUniqueOrThrow({ where: { id: s.sCases[0].id } }))
          .assignedTeamId,
      ).toBe(other.id);
      expect(
        (
          await db.incident.findUniqueOrThrow({
            where: { id: s.sIncidents[1].id },
          })
        ).assignedTeamId,
      ).toBe(s.S.id);
      expect(
        (await db.case.findUniqueOrThrow({ where: { id: s.sCases[1].id } }))
          .assignedTeamId,
      ).toBe(s.S.id);
      expect(undone.skipped).toBe(2);
      expect(undone.skippedItems).toEqual(
        expect.arrayContaining([
          { table: 'incidents', count: 1 },
          { table: 'cases', count: 1 },
        ]),
      );
      expect(undone.skippedItems).toHaveLength(2);
    });
  });

  /**
   * The suspension register (Sổ Tạm đình chỉ) and the discontinuation register (Sổ Đình chỉ) hold their entries with
   * `stay_entries.assignedTeamId` ("Đơn vị lưu giữ"). An entry belongs to a register for as long as the register
   * exists, active or ended: merging the unit moves ALL of them (AC-110), and undoing the merge puts exactly those back.
   */
  describe('a source team that holds register entries (AC-110)', () => {
    type EntryKind = {
      register: 'SUSPENSION' | 'DISCONTINUATION';
      recordKind: 'INCIDENT' | 'CASE';
      status: 'ACTIVE' | 'RESTORED' | 'EXPIRED';
      archived?: boolean;
    };
    const entry = (assignedTeamId: string | null, kind: EntryKind) => {
      n += 1;
      return db.stayEntry.create({
        data: {
          code: `${tag}-e${n}`,
          register: kind.register,
          recordKind: kind.recordKind,
          source: 'MANUAL',
          status: kind.status,
          assignedTeamId,
          content: `${tag} content ${n}`,
          ...(kind.status === 'ACTIVE'
            ? {}
            : { endedAt: new Date('2026-04-01T00:00:00.000Z') }),
          ...(kind.archived
            ? { archivedAt: new Date('2026-05-01T00:00:00.000Z') }
            : {}),
        },
      });
    };
    const entriesOf = (ids: string[]) =>
      db.stayEntry.findMany({
        where: { id: { in: ids } },
        orderBy: { code: 'asc' },
      });
    const withoutStamp = (rows: StayEntry[]) =>
      rows.map((row) => ({ ...row, updatedAt: undefined }));
    const movedCount = (summary: {
      moved: { table: string; column: string; count: number }[];
    }) =>
      summary.moved.find(
        (m) => m.table === 'stay_entries' && m.column === 'assignedTeamId',
      )?.count;

    /** S holds 6 entries of every kind and status; T holds one of its own; one entry has no unit at all. */
    async function registerScenario() {
      const S = await team({ name: `${tag}-S${++n}` });
      const T = await team({ name: `${tag}-T${++n}` });
      const mine = [
        await entry(S.id, {
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          status: 'ACTIVE',
        }),
        await entry(S.id, {
          register: 'SUSPENSION',
          recordKind: 'CASE',
          status: 'ACTIVE',
        }),
        await entry(S.id, {
          register: 'SUSPENSION',
          recordKind: 'CASE',
          status: 'RESTORED',
        }),
        await entry(S.id, {
          register: 'DISCONTINUATION',
          recordKind: 'CASE',
          status: 'ACTIVE',
        }),
        await entry(S.id, {
          register: 'DISCONTINUATION',
          recordKind: 'CASE',
          status: 'EXPIRED',
        }),
        await entry(S.id, {
          register: 'SUSPENSION',
          recordKind: 'INCIDENT',
          status: 'RESTORED',
          archived: true,
        }),
      ];
      const theirs = await entry(T.id, {
        register: 'SUSPENSION',
        recordKind: 'CASE',
        status: 'ACTIVE',
      });
      const unassigned = await entry(null, {
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        status: 'ACTIVE',
      });
      return { S, T, mine, ids: mine.map((e) => e.id), theirs, unassigned };
    }

    it('moves every entry of the source to the target, in both registers, active or ended, and the preview reports the same number', async () => {
      const s = await registerScenario();
      const before = await entriesOf(s.ids);
      const theirsBefore = await db.stayEntry.findUniqueOrThrow({
        where: { id: s.theirs.id },
      });
      const unassignedBefore = await db.stayEntry.findUniqueOrThrow({
        where: { id: s.unassigned.id },
      });

      const preview = await service.preview(s.S.id, s.T.id);
      const result = await service.merge(s.S.id, s.T.id, 'actor');

      expect(movedCount(result.summary)).toBe(6);
      expect(preview.summary).toEqual(result.summary);
      const after = await entriesOf(s.ids);
      expect(after.map((e) => e.assignedTeamId)).toEqual(Array(6).fill(s.T.id));
      // only the unit changes: both registers, every status, the archived mark and the content stay as they were
      expect(withoutStamp(after)).toEqual(
        withoutStamp(before).map((row) => ({ ...row, assignedTeamId: s.T.id })),
      );
      expect(
        after.filter((e) => e.register === 'DISCONTINUATION'),
      ).toHaveLength(2);
      expect(after.filter((e) => e.status !== 'ACTIVE')).toHaveLength(3);
      expect(after.filter((e) => e.archivedAt !== null)).toHaveLength(1);
      // the version stamp moves with the unit, so a form opened before the merge is refused instead of writing the old unit back
      for (const row of after) {
        const old = before.find((b) => b.id === row.id)!;
        expect(row.updatedAt.getTime()).toBeGreaterThan(
          old.updatedAt.getTime(),
        );
      }
      // the target's own entry and an entry that never had a unit are untouched
      expect(
        await db.stayEntry.findUniqueOrThrow({ where: { id: s.theirs.id } }),
      ).toEqual(theirsBefore);
      expect(
        await db.stayEntry.findUniqueOrThrow({
          where: { id: s.unassigned.id },
        }),
      ).toEqual(unassignedBefore);
      expect(
        await db.stayEntry.count({ where: { assignedTeamId: s.S.id } }),
      ).toBe(0);
      // the audit trail holds no figure of the entries
      expect(JSON.stringify(audit.log.mock.calls.at(-1))).not.toContain(
        `${tag} content`,
      );
    });

    it('undo gives back exactly the entries that were moved, with nothing skipped', async () => {
      const s = await registerScenario();
      const before = await entriesOf(s.ids);
      const { operationId } = await service.merge(s.S.id, s.T.id, 'actor');

      const undone = await service.undo(operationId, 'actor2');

      expect(undone.skipped).toBe(0);
      expect(undone.skippedItems).toEqual([]);
      expect(undone.restored).toBe(6);
      const after = await entriesOf(s.ids);
      expect(withoutStamp(after)).toEqual(withoutStamp(before));
      expect(after.map((e) => e.assignedTeamId)).toEqual(Array(6).fill(s.S.id));
      expect(
        (await db.stayEntry.findUniqueOrThrow({ where: { id: s.theirs.id } }))
          .assignedTeamId,
      ).toBe(s.T.id);
      expect(
        (
          await db.stayEntry.findUniqueOrThrow({
            where: { id: s.unassigned.id },
          })
        ).assignedTeamId,
      ).toBeNull();
    });

    it('undo leaves an entry whose unit was changed by hand after the merge where it is, and reports it by table', async () => {
      const s = await registerScenario();
      const other = await team();
      const { operationId } = await service.merge(s.S.id, s.T.id, 'actor');
      await db.stayEntry.update({
        where: { id: s.ids[1] },
        data: { assignedTeamId: other.id },
      });

      const undone = await service.undo(operationId, 'actor2');

      expect(
        (await db.stayEntry.findUniqueOrThrow({ where: { id: s.ids[1] } }))
          .assignedTeamId,
      ).toBe(other.id);
      const rest = await entriesOf(s.ids.filter((id) => id !== s.ids[1]));
      expect(rest.map((e) => e.assignedTeamId)).toEqual(Array(5).fill(s.S.id));
      expect(undone.skipped).toBe(1);
      expect(undone.skippedItems).toEqual([
        { table: 'stay_entries', count: 1 },
      ]);
    });
  });

  describe('every foreign key to teams has a decision', () => {
    it('knows what to do with every reference the database has today', async () => {
      expect(await service.unsupportedReferences()).toEqual([]);
    });

    it('a table added later with a foreign key to teams stops the merge instead of being ignored', async () => {
      const a = await team();
      const b = await team();
      const table = `${tag.replace(/-/g, '_')}_future`;
      await pg.query(
        `CREATE TABLE ${table} (id text PRIMARY KEY, "teamId" text REFERENCES teams(id))`,
      );
      try {
        await expect(service.merge(a.id, b.id, 'actor')).rejects.toMatchObject({
          response: {
            code: UNSUPPORTED_REFERENCE_CODE,
            details: [{ table, column: 'teamId' }],
          },
        });
        expect(
          (await db.team.findUniqueOrThrow({ where: { id: a.id } })).status,
        ).toBe('ACTIVE');
      } finally {
        await pg.query(`DROP TABLE ${table}`);
      }
    });
  });
});
