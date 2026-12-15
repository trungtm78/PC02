import { StayRecordKind, type StayRegisterKind } from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import { publicStayEntry, type StayCaseMask } from './stay-case-mask';
import type { StayEntryDetail, StayListPage } from './stay-entry-query.service';
import { describeStayRows, type StayRowReader } from './stay-list-rows';
import { ENTRY_FIELDS } from './stay-entry-command.service';
import { lockedFields } from './stay-locked-fields';
import type { PendingAction } from './stay-pending-action';
import { unattachedVerdict } from './stay-unattached-verdict';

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

function sourceRecordOf(
  { incident, case: caseRecord }: StayEntryDetail,
  mask: StayCaseMask,
): StaySourceRecord | null {
  if (incident)
    return {
      kind: StayRecordKind.INCIDENT,
      id: incident.id,
      code: incident.code,
      name: incident.name,
      deleted: incident.deletedAt !== null,
    };
  if (!caseRecord) return null;
  const { id, caseCode, name, deletedAt } = caseRecord;
  return {
    kind: StayRecordKind.CASE,
    id,
    code: mask.hides(id, 'sourceCode') ? null : caseCode,
    name: mask.hides(id, 'sourceName') ? null : name,
    deleted: deletedAt !== null,
  };
}

/**
 * The answer of `GET /stay-register/entries`: the page the query admitted, each row judged on its stored values (what
 * the commands judge on) and given as the reader may see it. `pending`: the legal action of each row's case that waits
 * for its decision or execution, by entry id (AC-35: the label "Đang chờ duyệt").
 */
export async function describeStayPage(
  page: StayListPage,
  register: StayRegisterKind,
  scope: DataScope | null,
  reader: StayRowReader,
  mask: StayCaseMask,
  pending: ReadonlyMap<string, PendingAction> = new Map(),
) {
  const rows = await describeStayRows(
    page.items,
    register,
    scope,
    reader,
    new Date(),
    mask,
  );
  return {
    ...page,
    items: rows.map((row) => ({
      ...mask.apply(row),
      pendingAction: pending.get(row.id) ?? null,
      maskedCells: mask.hiddenCells(row.caseId),
    })),
  };
}

/**
 * The answer of `GET /stay-register/entries/:id`: the entry the read policy admitted, with the same "may edit / delete /
 * restore" as its row of the list (`describeStayRows`: one rule, not two), why a restoration is not offered, and its
 * source record, all as the reader may see them (`mask`). The stored entry goes through the public projection: what only
 * the server reads never travels (C1).
 */
export async function describeStayEntry(
  entry: StayEntryDetail,
  scope: DataScope | null,
  reader: StayRowReader,
  mask: StayCaseMask,
  now: Date = new Date(),
  pending: ReadonlyMap<string, PendingAction> = new Map(),
) {
  const [
    {
      can,
      restoreBlock,
      canRecogniseExpiry,
      expiryNeedsReason,
      divergesFromRecord,
      alert,
      limitationState,
    },
  ] = await describeStayRows([entry], entry.register, scope, reader, now, mask);
  const unattached = await unattachedVerdict(entry, scope, reader, now);
  const columns: Partial<StayEntryDetail> = { ...entry };
  delete columns.incident;
  delete columns.case;
  // Judged on the record now, not the stored column; the mask blanks it where the case hides what it is computed from.
  columns.divergesFromRecord = divergesFromRecord;
  // What the form may not write (BR-05, BR-20): the one list the save refuses by.
  // Without a cell the reader may not read: the lock of a hidden cell would say that the case took legal governance (M-3).
  const locked = lockedFields(
    entry,
    entry.case ? { kind: StayRecordKind.CASE } : null,
    entry.case,
    ENTRY_FIELDS,
  ).filter(({ field }) => !mask.hides(entry.caseId, field));
  return {
    ...publicStayEntry(
      mask.apply(columns as Omit<StayEntryDetail, 'incident' | 'case'>),
    ),
    lockedFields: locked,
    canEdit: can.edit,
    canDelete: can.delete,
    canRestore: can.restore,
    // The lifecycle operations (AC-68, AC-69, AC-72, AC-102, AC-103), as the row of the list says them.
    canArchive: can.archive,
    canUnarchive: can.unarchive,
    canUndoRestore: can.undoRestore,
    canUndoExpiry: can.undoExpiry,
    canUnmerge: can.unmerge,
    canReconcile: can.reconcile,
    canPurge: can.purge,
    // "Gắn hồ sơ gốc" (L8) and the restore box of an entry with no record (BR-17).
    canAttach: can.attach,
    ...unattached,
    restoreBlock,
    canRecogniseExpiry,
    expiryNeedsReason,
    // The level and the time left as the row of the list says them (BR-10, BR-29); hidden with the date they come from.
    ...mask.apply({ caseId: entry.caseId, alert, limitationState }),
    pendingAction: pending.get(entry.id) ?? null,
    sourceRecord: sourceRecordOf(entry, mask),
    maskedCells: mask.hiddenCells(entry.caseId),
  };
}
