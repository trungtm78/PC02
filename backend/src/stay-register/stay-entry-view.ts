import { StayRecordKind } from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import type { StayEntryDetail } from './stay-entry-query.service';
import { describeStayRows, type StayRowReader } from './stay-list-rows';

/** The record an entry is about, as its screen names and links it. */
export interface StaySourceRecord {
  kind: StayRecordKind;
  id: string;
  /** The incident's code, or the case's record code (a case may have none). */
  code: string | null;
  name: string;
  /** Soft-deleted: still named, but there is no page to link to. */
  deleted: boolean;
}

function sourceRecordOf({
  incident,
  case: caseRecord,
}: StayEntryDetail): StaySourceRecord | null {
  const record = incident
    ? { kind: StayRecordKind.INCIDENT, code: incident.code, row: incident }
    : caseRecord
      ? {
          kind: StayRecordKind.CASE,
          code: caseRecord.caseCode,
          row: caseRecord,
        }
      : null;
  if (!record) return null;
  const { kind, code, row } = record;
  return {
    kind,
    id: row.id,
    code,
    name: row.name,
    deleted: row.deletedAt !== null,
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
    sourceRecord: sourceRecordOf(entry),
  };
}
