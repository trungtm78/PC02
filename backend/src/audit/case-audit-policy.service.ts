import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma, type Case } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { CaseFieldSchemaService } from '../cases/governance/case-field-schema.service';
type Link = { auditId: string; caseId: string };
@Injectable()
export class CaseAuditPolicyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CaseGovernanceService,
    private readonly fields: CaseFieldSchemaService,
  ) {}
  /**
   * The Case every audit row hangs on, for the whole log or for the given rows only. Each source is read by itself:
   * one lateral over the whole log made the planner expect millions of rows and took a second per call. `[^n]` leaves
   * out the rows whose only Case key is null, which is most of them.
   */
  async links(auditIds?: readonly string[]): Promise<Link[]> {
    if (!this.prisma.$queryRaw || auditIds?.length === 0) return [];
    const only = auditIds
      ? Prisma.sql`AND audit.id = ANY(${[...auditIds]}::text[])`
      : Prisma.empty;
    return (
      (await this.prisma.$queryRaw<Link[]>(Prisma.sql`
    /* case_audit_links: every current or recorded Case parent is a visibility prerequisite. */
    SELECT audit.id AS "auditId", audit."subjectId" AS "caseId"
    FROM audit_logs audit
    WHERE audit.subject='Case' AND audit."subjectId" IS NOT NULL ${only}
    UNION
    SELECT audit.id, child."caseId"
    FROM audit_logs audit
    JOIN (
      SELECT 'Document' AS subject, id, "caseId" FROM documents
      UNION ALL SELECT 'Evidence', id, "caseId" FROM evidences
      UNION ALL SELECT 'Subject', id, "caseId" FROM subjects
      UNION ALL SELECT 'Lawyer', id, "caseId" FROM lawyers
      UNION ALL SELECT 'Conclusion', id, "caseId" FROM conclusions
      UNION ALL SELECT 'Delegation', id, "relatedCaseId" FROM delegations
      UNION ALL SELECT 'CaseStatistic', id, "caseId" FROM case_statistics
    ) child ON child.subject=audit.subject AND child.id=audit."subjectId"
    WHERE child."caseId" IS NOT NULL ${only}
    UNION
    SELECT audit.id, found.value #>> '{}'
    FROM audit_logs audit
    CROSS JOIN LATERAL (
      SELECT jsonb_path_query(audit.metadata,'$.**.caseId') AS value
      UNION ALL SELECT jsonb_path_query(audit.metadata,'$.**.sourceCaseId')
      UNION ALL SELECT jsonb_path_query(audit.metadata,'$.**.targetCaseId')
      UNION ALL SELECT jsonb_path_query(audit.metadata,'$.**.linkedCaseId')
      UNION ALL SELECT jsonb_path_query(audit.metadata,'$.**.relatedCaseId')
      UNION ALL SELECT jsonb_path_query(audit.metadata,'$.**.caseIds[*]')
    ) found
    WHERE audit.metadata::text ~ 'aseIds?": [^n]' AND found.value #>> '{}' IS NOT NULL ${only}
  `)) ?? []
    );
  }
  /** What is being worked out right now, by actor; an entry goes as soon as its answer is there. */
  private readonly pending = new Map<
    string,
    Promise<Prisma.AuditLogWhereInput>
  >();

  /**
   * The rows `actorId` may read. The log screen asks four questions at once, each needing this same answer; those
   * share one reading. Nothing is kept once it is answered, so a right taken away counts from the next request.
   */
  predicate(actorId?: string): Promise<Prisma.AuditLogWhereInput> {
    const key = actorId ?? '';
    let answer = this.pending.get(key);
    if (!answer) {
      answer = this.readPredicate(actorId).finally(() =>
        this.pending.delete(key),
      );
      this.pending.set(key, answer);
    }
    return answer;
  }

  private async readPredicate(
    actorId?: string,
  ): Promise<Prisma.AuditLogWhereInput> {
    let allowed: string[] = [];
    if (actorId) {
      try {
        const where = await this.core.readableCaseWhere(
          this.prisma,
          { actorId },
          { includeDeleted: true, representationCapability: 'view' },
        );
        allowed = (
          await this.prisma.case.findMany({ where, select: { id: true } })
        ).map((c) => c.id);
      } catch (error) {
        if (!(error instanceof ForbiddenException)) throw error;
      }
    }
    const links = await this.links(),
      visible = new Set(allowed),
      denied = new Set(
        links.filter((x) => !visible.has(x.caseId)).map((x) => x.auditId),
      );
    const related = [
      ...new Set(
        links.filter((x) => !denied.has(x.auditId)).map((x) => x.auditId),
      ),
    ];
    return {
      AND: [
        { id: { notIn: [...denied] } },
        {
          OR: [
            { subject: 'Case', subjectId: { in: allowed } },
            {
              AND: [
                { OR: [{ subject: { not: 'Case' } }, { subject: null }] },
                {
                  OR: [
                    { action: { not: { startsWith: 'CASE_' } } },
                    { id: { in: related } },
                    {
                      subject: {
                        in: [
                          'User',
                          'Role',
                          'Permission',
                          'CaseRuleVersion',
                          'CaseFieldDefinitionVersion',
                        ],
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
  }
  async sanitize<
    T extends {
      id: string;
      subject: string | null;
      subjectId: string | null;
      metadata: unknown;
    },
  >(row: T, actorId?: string, purpose: 'read' | 'export' = 'read'): Promise<T> {
    return (await this.sanitizeAll([row], actorId, purpose))[0];
  }

  /**
   * Sanitises a page of rows reading the Case links of that page once, not once per row: an export of 10,000
   * rows ran 10,000 scans of the whole audit table before this.
   */
  async sanitizeAll<
    T extends {
      id: string;
      subject: string | null;
      subjectId: string | null;
      metadata: unknown;
    },
  >(
    rows: readonly T[],
    actorId?: string,
    purpose: 'read' | 'export' = 'read',
  ): Promise<T[]> {
    const linked = new Map<string, string[]>();
    for (const link of await this.links(rows.map((row) => row.id))) {
      const known = linked.get(link.auditId);
      if (known) known.push(link.caseId);
      else linked.set(link.auditId, [link.caseId]);
    }
    // A Case record is read once however many rows point at it.
    const records = new Map<string, Promise<Case | null>>();
    const result: T[] = [];
    for (const row of rows)
      result.push(
        await this.sanitizeRow(
          row,
          [...(linked.get(row.id) ?? [])],
          records,
          actorId,
          purpose,
        ),
      );
    return result;
  }

  private async sanitizeRow<
    T extends {
      id: string;
      subject: string | null;
      subjectId: string | null;
      metadata: unknown;
    },
  >(
    row: T,
    links: string[],
    records: Map<string, Promise<Case | null>>,
    actorId: string | undefined,
    purpose: 'read' | 'export',
  ): Promise<T> {
    if (row.subject === 'Case' && row.subjectId) links.push(row.subjectId);
    if (!links.length) {
      if (row.subject === 'Case')
        throw new ForbiddenException(
          'Case audit must have an authorized parent',
        );
      return row;
    }
    if (!actorId)
      throw new ForbiddenException('Authenticated Case audit actor required');
    let result = row;
    for (const caseId of [...new Set(links)]) {
      let pending = records.get(caseId);
      if (!pending) {
        pending = (async () => {
          const where = await this.core.readableCaseWhere(
            this.prisma,
            { actorId },
            { includeDeleted: true, representationCapability: 'view' },
          );
          return await this.prisma.case.findFirst({
            where: { AND: [where, { id: caseId }] },
          });
        })();
        records.set(caseId, pending);
      }
      const record = await pending;
      if (!record)
        throw new ForbiddenException('Case audit parent is not accessible');
      const sanitized = await this.fields.filterCustomFields(
        { ...record, metadata: result.metadata },
        { actorId },
        this.prisma,
        purpose,
      );
      result = { ...result, metadata: sanitized.metadata };
    }
    return result;
  }
}
