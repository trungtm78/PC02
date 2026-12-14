import { StayRecordKind, type Prisma } from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import type { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { caseFieldsFor } from './stay-case-fields';
import type { StayEntryDetail } from './stay-entry-query.service';
import { describeStayRows, type StayRowReader } from './stay-list-rows';

/** The record an entry is about, as its screen names and links it. */
export interface StaySourceRecord {
  kind: StayRecordKind;
  id: string;
  /** The incident's code, or the case's record code: `null` when the case has none, or restricts it. */
  code: string | null;
  /** `null` when the case restricts it from this person. */
  name: string | null;
  /** Soft-deleted: still named, but there is no page to link to. */
  deleted: boolean;
}

type LinkedCase = NonNullable<StayEntryDetail['case']>;

/** What a person may read of the header of the case of an entry. */
export type CaseHeader = (
  record: LinkedCase,
) => Promise<{ name: string | null; caseCode: string | null }>;

/**
 * The header of a case as the case screens give it to `actorId` (BR-18): without the fields its definition restricts,
 * unless the person has sensitive access to that case. That the case itself may be read is the read policy's.
 */
export function readableCaseHeader(
  db: Prisma.TransactionClient,
  governance: Pick<CaseGovernanceService, 'hasSensitiveAccess'>,
  actorId: string,
): CaseHeader {
  return async ({ id, name, caseCode, fieldDefinitionVersionId }) => {
    const shown = await caseFieldsFor(
      db,
      fieldDefinitionVersionId,
      { name, caseCode },
      () => governance.hasSensitiveAccess(db, id, { actorId }),
    );
    return { name: shown.name ?? null, caseCode: shown.caseCode ?? null };
  };
}

async function sourceRecordOf(
  { incident, case: caseRecord }: StayEntryDetail,
  caseHeader: CaseHeader,
): Promise<StaySourceRecord | null> {
  if (incident)
    return {
      kind: StayRecordKind.INCIDENT,
      id: incident.id,
      code: incident.code,
      name: incident.name,
      deleted: incident.deletedAt !== null,
    };
  if (!caseRecord) return null;
  const { name, caseCode } = await caseHeader(caseRecord);
  return {
    kind: StayRecordKind.CASE,
    id: caseRecord.id,
    code: caseCode,
    name,
    deleted: caseRecord.deletedAt !== null,
  };
}

/**
 * The answer of `GET /stay-register/entries/:id`: the entry the read policy admitted, with the same "may delete / may
 * restore" as its row of the list (`describeStayRows`: one rule, not two), why a restoration is not offered, and its
 * source record.
 */
export async function describeStayEntry(
  entry: StayEntryDetail,
  scope: DataScope | null,
  reader: StayRowReader,
  caseHeader: CaseHeader,
  now: Date = new Date(),
) {
  const [{ can, restoreBlock }] = await describeStayRows(
    [entry],
    entry.register,
    scope,
    reader,
    now,
  );
  const columns: Partial<StayEntryDetail> = { ...entry };
  delete columns.incident;
  delete columns.case;
  return {
    ...(columns as Omit<StayEntryDetail, 'incident' | 'case'>),
    canDelete: can.delete,
    canRestore: can.restore,
    restoreBlock,
    sourceRecord: await sourceRecordOf(entry, caseHeader),
  };
}
