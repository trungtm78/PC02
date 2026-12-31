import { randomUUID } from 'node:crypto';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import type { CaseFieldSchemaService } from '../cases/governance/case-field-schema.service';
import type { CaseGovernanceService } from '../cases/governance/case-governance.service';
import type { PrismaService } from '../prisma/prisma.service';
import { CaseAuditPolicyService } from './case-audit-policy.service';

/**
 * Which Cases an audit row hangs on decides who may read the row, so a link that is missed shows a Case to someone who
 * may not see it. The query leaves rows out before looking inside them; this holds what it must still find.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

run('Case links of the audit log, on PostgreSQL', () => {
  jest.setTimeout(60_000);
  let scratch: ScratchDatabase;
  let policy: CaseAuditPolicyService;
  const tag = randomUUID().slice(0, 8);
  const id = (name: string) => `links-${tag}-${name}`;

  /** Row name, what is stored, and the Cases it must hang on. */
  const rows: [
    string,
    string | null,
    string | null,
    object | null,
    string[],
  ][] = [
    ['case', 'Case', 'c0', null, ['c0']],
    ['flat', 'Setting', null, { caseId: 'c1' }, ['c1']],
    [
      'nested',
      'Setting',
      null,
      { after: { deep: [{ caseId: 'c2' }] } },
      ['c2'],
    ],
    [
      'source',
      null,
      null,
      { sourceCaseId: 'c3', targetCaseId: 'c4' },
      ['c3', 'c4'],
    ],
    [
      'linked',
      null,
      null,
      { linkedCaseId: 'c5', before: { relatedCaseId: 'c6' } },
      ['c5', 'c6'],
    ],
    ['list', null, null, { caseIds: ['c7', 'c8'] }, ['c7', 'c8']],
    ['named-null', null, null, { caseId: 'null-looking' }, ['null-looking']],
    [
      'null-and-value',
      null,
      null,
      { relatedCaseId: null, after: { caseId: 'c9' } },
      ['c9'],
    ],
    ['both', 'Case', 'c10', { sourceCaseId: 'c11' }, ['c10', 'c11']],
    ['null', 'Petition', 'p1', { relatedCaseId: null, caseIds: [] }, []],
    ['none', 'Petition', 'p2', { note: 'caseId' }, []],
    ['bare', 'User', 'u1', null, []],
  ];

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    policy = new CaseAuditPolicyService(
      scratch.db as unknown as PrismaService,
      null as unknown as CaseGovernanceService,
      null as unknown as CaseFieldSchemaService,
    );
    await scratch.db.auditLog.createMany({
      data: rows.map(([name, subject, subjectId, metadata]) => ({
        id: id(name),
        action: 'LINKS_TEST',
        subject,
        subjectId,
        ...(metadata && { metadata }),
      })),
    });
  });
  afterAll(async () => {
    await scratch.db.auditLog.deleteMany({
      where: { id: { startsWith: `links-${tag}-` } },
    });
    await scratch.close();
  });

  const found = (links: { auditId: string; caseId: string }[], name: string) =>
    links
      .filter((link) => link.auditId === id(name))
      .map((link) => link.caseId)
      .sort();

  it.each(rows)(
    'finds the Cases of the row "%s"',
    async (name, _s, _i, _m, cases) => {
      expect(found(await policy.links(), name)).toEqual([...cases].sort());
    },
  );

  it('asked for some rows, it answers for those rows only, and the same', async () => {
    const some = await policy.links([id('nested'), id('both'), id('none')]);
    expect(new Set(some.map((link) => link.auditId))).toEqual(
      new Set([id('nested'), id('both')]),
    );
    expect(found(some, 'both')).toEqual(['c10', 'c11']);
    expect(await policy.links([])).toEqual([]);
  });
});
