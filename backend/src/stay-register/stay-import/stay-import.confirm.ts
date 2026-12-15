import { HttpException, Injectable } from '@nestjs/common';
import {
  StayImportRowAction,
  StaySource,
  type Prisma,
  type StayRecordKind,
  type StayRegisterKind,
} from '@prisma/client';
import { AuditService } from '../../audit/audit.service';
import type { DataScope } from '../../auth/services/unit-scope.service';
import { CaseGovernanceService } from '../../cases/governance/case-governance.service';
import { boDauTiengViet } from '../../common/utils/chuan-hoa-ten.util';
import { PrismaService } from '../../prisma/prisma.service';
import {
  StayEntryCommandService,
  type StayEntryFields,
} from '../stay-entry-command.service';
import { registerSubjectOf } from '../stay-entry-query.service';
import {
  assertRegisterAcceptsRecord,
  isCaseUnderGovernance,
  isGovernedCell,
} from '../stay-entry.rules';
import { STAY_AUDIT, STAY_CHANGE_KIND } from '../stay-register.codes';
import type { StayActor } from '../stay-register.service';
import {
  STAY_IMPORT_CHOICE,
  STAY_IMPORT_DUPLICATE,
  STAY_IMPORT_ERROR,
  type StayImportChoice,
} from './stay-import.codes';
import {
  planBulkCreates,
  writeBulkCreates,
  type CreatingRow,
  type PreparedCreate,
} from './stay-import.bulk';
import {
  accusedCells,
  accusedOf,
  entryCells,
  textOf,
  yearOf,
} from './stay-import.cells';
import { StayImportError, refuse } from './stay-import.file';
import type { StoredImportPreview } from './stay-import.preview';
import type { PreviewRow, PreviewValue } from './stay-import.row';

/**
 * The confirmation of an Excel import (SPEC L4 step 3; BR-14, BR-15, BR-27; AC-60, AC-61, AC-62, AC-63, AC-94).
 *
 * Everything is one database transaction: the claim of the preview, the batch, every entry written or updated, their
 * accused, their history rows and audit lines. The claim is a single conditional UPDATE (the creator, not used, not
 * expired), so two confirmations at once meet on one row and exactly one wins; a refusal anywhere rolls the claim back
 * with the rest, so a preview that failed to write can be confirmed again once the cause is gone. The preview is a row
 * of the database, so a restart of the server between the two steps changes nothing.
 *
 * What is decided here, on what the SPEC leaves open:
 *  - an entry is written by the SAME command as the form (`StayEntryCommandService.create` / `update`), inside this
 *    transaction: every rule of the register (BR-27, the required cells, the references, the duplicate of the decision,
 *    the reach of the custody unit, the mask of the case) applies to a row as it applies to a save of the form, and a
 *    rule the preview could not know (a duplicate that appeared since, an entry changed since) refuses the row, and with
 *    it the whole import (`ROW_REFUSED`, naming the row and the rule);
 *  - "Cập nhật" writes only the cells the file has a value for, never a key cell (decision number, decision date, custody
 *    unit) and, on an entry of a case under legal actions, never the cells of the decision the actions own; it adds the
 *    accused the entry lacks (same name without accents, same year of birth) and removes nobody;
 *  - "Tạo bản ghi mới" is the confirmation of the duplicate for an ENDED entry only: an ACTIVE entry of the decision
 *    that appeared since the preview still refuses;
 *  - the numbers: `added` and `updated` count entries; `skipped` counts rows of the file (a row skipped by choice with
 *    the rows that join it, and an update that changed nothing).
 */

export interface ConfirmStayImportInput {
  previewId: string;
  choices: { rowNumber: number; choice: StayImportChoice }[];
}

export interface ConfirmStayImportContext {
  actor: StayActor;
  /** The person's reach (null: an administrator). */
  scope: DataScope | null;
  /** The clock: the start of the claim, "today" of the date checks. */
  now?: Date;
}

export interface ConfirmStayImportResult {
  batchId: string;
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  added: number;
  updated: number;
  skipped: number;
}

/** One write of a long import is given this long; the real figure is measured in `stay-import.database.spec.ts`. */
const TRANSACTION_TIMEOUT_MS = 10 * 60 * 1000;
const TRANSACTION_MAX_WAIT_MS = 30 * 1000;

/** The cells of a row that identify its decision: an update never changes them (AC-61). */
const KEY_CELLS: ReadonlySet<string> = new Set([
  'decisionNumber',
  'decisionDate',
  'assignedTeamId',
]);

type Tx = Prisma.TransactionClient;

interface Counts {
  added: number;
  updated: number;
  skipped: number;
}

@Injectable()
export class StayImportConfirmService {
  private readonly governance: CaseGovernanceService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly commands: StayEntryCommandService,
    private readonly audit: AuditService,
  ) {
    this.governance = new CaseGovernanceService(prisma);
  }

  async confirm(
    input: ConfirmStayImportInput,
    context: ConfirmStayImportContext,
  ): Promise<ConfirmStayImportResult> {
    const now = context.now ?? new Date();
    return this.prisma.$transaction(
      async (tx) => {
        const preview = await this.claim(tx, input.previewId, context, now);
        const { register, recordKind } = preview;
        await this.assertMayImport(tx, context.actor.id, register);
        assertRegisterAcceptsRecord(register, recordKind);
        const choices = await this.judge(tx, preview, input, context.actor.id);

        const batch = await tx.stayImportBatch.create({
          data: {
            kind: 'EXCEL',
            register,
            fileName: preview.fileName,
            fileHash: preview.fileHash,
            sheetName: preview.sheet,
            createdById: context.actor.id,
          },
          select: { id: true },
        });
        const touched = new Map<string, StayImportRowAction>();
        const counts: Counts = { added: 0, updated: 0, skipped: 0 };
        const byNumber = new Map(preview.rows.map((r) => [r.rowNumber, r]));

        // The rows that create an entry and raise no question are written together (`stay-import.bulk.ts`); every
        // other row, and every row the register would refuse, goes one by one through the command of the form.
        const bulk = await planBulkCreates(tx, {
          register,
          recordKind,
          rows: creatingRows(preview.rows, choices, byNumber),
          scope: context.scope,
          now,
        });
        const present = await this.entriesStillThere(tx, preview.rows, choices);
        const clock = { next: Date.now() };
        let waiting: PreparedCreate[] = [];
        const flush = async () => {
          const written = await writeBulkCreates(tx, waiting, {
            register,
            recordKind,
            actor: context.actor,
            batchId: batch.id,
            now,
            clock,
          });
          for (const { entryId } of written) {
            counts.added += 1;
            touched.set(entryId, StayImportRowAction.ADDED);
          }
          waiting = [];
        };

        for (const row of preview.rows) {
          // A row that joins the record of an earlier row is written with it.
          if (row.mergedInto !== null) continue;
          const prepared = bulk.get(row.rowNumber);
          if (prepared) {
            waiting.push(prepared);
            continue;
          }
          // The codes follow the order of the file: what waits is written before a row that is written on its own.
          await flush();
          const choice = choices.get(row.rowNumber) ?? null;
          try {
            await this.writeRow(
              tx,
              { preview, row, choice, byNumber, batchId: batch.id, present },
              context,
              now,
              touched,
              counts,
            );
          } catch (error) {
            throw refusedRow(row.rowNumber, error);
          }
        }
        await flush();

        if (touched.size > 0)
          await tx.stayImportBatchRow.createMany({
            data: [...touched].map(([entryId, action]) => ({
              batchId: batch.id,
              entryId,
              action,
            })),
          });
        await tx.stayImportBatch.update({
          where: { id: batch.id },
          data: {
            addedCount: counts.added,
            updatedCount: counts.updated,
            skippedCount: counts.skipped,
          },
        });
        await this.audit.log(
          {
            userId: context.actor.id,
            action: STAY_AUDIT.IMPORT_CONFIRMED,
            subject: registerSubjectOf(register),
            subjectId: batch.id,
            metadata: {
              register,
              recordKind,
              sheet: preview.sheet,
              fileName: preview.fileName,
              ...counts,
            },
            ipAddress: context.actor.ipAddress,
            userAgent: context.actor.userAgent,
          },
          tx,
        );
        return { batchId: batch.id, register, recordKind, ...counts };
      },
      { timeout: TRANSACTION_TIMEOUT_MS, maxWait: TRANSACTION_MAX_WAIT_MS },
    );
  }

  /**
   * BR-14: the preview is claimed by one conditional UPDATE. When it claims nothing, the row is read to say why:
   * another person's (nothing else of it is said), used, or older than 30 minutes.
   */
  private async claim(
    tx: Tx,
    previewId: string,
    context: ConfirmStayImportContext,
    now: Date,
  ): Promise<StoredImportPreview> {
    const claimed = await tx.stayImportPreview.updateMany({
      where: {
        id: previewId,
        createdById: context.actor.id,
        usedAt: null,
        expiresAt: { gt: now },
      },
      data: { usedAt: now },
    });
    if (claimed.count === 1) {
      const row = await tx.stayImportPreview.findUniqueOrThrow({
        where: { id: previewId },
        select: { payload: true },
      });
      const payload = row.payload as unknown as StoredImportPreview;
      if (payload?.version !== 1) refuse(STAY_IMPORT_ERROR.PREVIEW_NOT_FOUND);
      return payload;
    }
    const found = await tx.stayImportPreview.findUnique({
      where: { id: previewId },
      select: { createdById: true, usedAt: true },
    });
    if (found === null) return refuse(STAY_IMPORT_ERROR.PREVIEW_NOT_FOUND);
    if (found.createdById !== context.actor.id)
      return refuse(STAY_IMPORT_ERROR.PREVIEW_OTHER_USER);
    if (found.usedAt !== null) return refuse(STAY_IMPORT_ERROR.PREVIEW_USED);
    return refuse(STAY_IMPORT_ERROR.PREVIEW_EXPIRED);
  }

  /** The person may still import into the register of the sheet (a right taken away since the preview). */
  private async assertMayImport(
    tx: Tx,
    actorId: string,
    register: StayRegisterKind,
  ): Promise<void> {
    const held = await this.governance.hasEntityPermission(
      tx,
      actorId,
      registerSubjectOf(register),
      'import',
    );
    if (!held) refuse(STAY_IMPORT_ERROR.SHEET_NOT_PERMITTED, { register });
  }

  /**
   * AC-60 and BR-14: no row with a blocking finding, and a choice for every duplicate row, among the choices the row
   * offers; "Cập nhật" needs the right to edit. The choices by row number.
   */
  private async judge(
    tx: Tx,
    preview: StoredImportPreview,
    input: ConfirmStayImportInput,
    actorId: string,
  ): Promise<Map<number, StayImportChoice>> {
    const blocked = preview.rows
      .filter((row) => row.errors.length > 0)
      .map((row) => row.rowNumber);
    if (blocked.length > 0)
      refuse(STAY_IMPORT_ERROR.CONFIRM_BLOCKED, { rows: blocked });

    const rows = new Map(preview.rows.map((row) => [row.rowNumber, row]));
    const choices = new Map<number, StayImportChoice>();
    for (const { rowNumber, choice } of input.choices) {
      const offered = rows.get(rowNumber)?.duplicate?.choices ?? [];
      if (choices.has(rowNumber) || !offered.includes(choice))
        refuse(STAY_IMPORT_ERROR.CHOICE_NOT_OFFERED, { rowNumber, choice });
      choices.set(rowNumber, choice);
    }
    const unchosen = preview.rows
      .filter((row) => row.duplicate !== null && !choices.has(row.rowNumber))
      .map((row) => row.rowNumber);
    if (unchosen.length > 0)
      refuse(STAY_IMPORT_ERROR.CHOICE_MISSING, { rows: unchosen });

    if (
      [...choices.values()].includes(STAY_IMPORT_CHOICE.UPDATE) &&
      !(await this.governance.hasEntityPermission(
        tx,
        actorId,
        registerSubjectOf(preview.register),
        'edit',
      ))
    )
      refuse(STAY_IMPORT_ERROR.UPDATE_NOT_PERMITTED);
    return choices;
  }

  /** The entries the skipped rows name that are still in the register (read once for the whole file). */
  private async entriesStillThere(
    tx: Tx,
    rows: readonly PreviewRow[],
    choices: ReadonlyMap<number, StayImportChoice>,
  ): Promise<Set<string>> {
    const ids = rows.flatMap((row) =>
      row.mergedInto === null &&
      choices.get(row.rowNumber) === STAY_IMPORT_CHOICE.SKIP &&
      row.duplicate !== null &&
      row.duplicate.kind !== STAY_IMPORT_DUPLICATE.OUT_OF_REACH
        ? [row.duplicate.entry.id]
        : [],
    );
    if (ids.length === 0) return new Set();
    const found = await tx.stayEntry.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true },
    });
    return new Set(found.map((entry) => entry.id));
  }

  private async writeRow(
    tx: Tx,
    at: {
      preview: StoredImportPreview;
      row: PreviewRow;
      choice: StayImportChoice | null;
      byNumber: Map<number, PreviewRow>;
      batchId: string;
      /** The entries of the skipped rows that are still there. */
      present: ReadonlySet<string>;
    },
    context: ConfirmStayImportContext,
    now: Date,
    touched: Map<string, StayImportRowAction>,
    counts: Counts,
  ): Promise<void> {
    const { preview, row, choice, byNumber, batchId, present } = at;
    const joined = row.mergedRows.length;

    if (choice === STAY_IMPORT_CHOICE.SKIP) {
      counts.skipped += 1 + joined;
      const duplicate = row.duplicate;
      if (
        duplicate &&
        duplicate.kind !== STAY_IMPORT_DUPLICATE.OUT_OF_REACH &&
        present.has(duplicate.entry.id) &&
        !touched.has(duplicate.entry.id)
      )
        touched.set(duplicate.entry.id, StayImportRowAction.SKIPPED);
      return;
    }

    const accused = accusedOf(row, byNumber);

    if (choice === STAY_IMPORT_CHOICE.UPDATE) {
      const duplicate = row.duplicate;
      if (
        duplicate === null ||
        duplicate.kind === STAY_IMPORT_DUPLICATE.OUT_OF_REACH
      )
        throw new Error('UPDATE chosen for a row without an entry');
      const id = duplicate.entry.id;
      const changed = await this.updateEntry(tx, {
        id,
        stamp: duplicate.entry.updatedAt,
        row,
        accused,
        batchId,
        context,
        now,
      });
      if (changed) {
        counts.updated += 1;
        touched.set(id, StayImportRowAction.UPDATED);
      } else {
        counts.skipped += 1 + joined;
        if (!touched.has(id)) touched.set(id, StayImportRowAction.SKIPPED);
      }
      return;
    }

    // A new entry: a row with no duplicate, or "Tạo bản ghi mới" over an ended one.
    const { entry } = await this.commands.create(
      context.actor,
      context.scope,
      {
        register: preview.register,
        recordKind: preview.recordKind,
        ...entryCells(row.entry, false),
        confirmDuplicate: choice === STAY_IMPORT_CHOICE.CREATE,
      },
      now,
      tx,
      {
        source: StaySource.EXCEL,
        custodyOfficerName: textOf(row.entry.custodyOfficerName),
        importBatchId: batchId,
        confirmEndedOnly: true,
      },
    );
    if (accused.length > 0)
      await tx.stayEntryAccused.createMany({
        data: accused.map((a, position) => ({
          entryId: entry.id,
          position,
          ...accusedCells(a),
        })),
      });
    counts.added += 1;
    touched.set(entry.id, StayImportRowAction.ADDED);
  }

  /** "Cập nhật": true when the entry or its accused changed. */
  private async updateEntry(
    tx: Tx,
    at: {
      id: string;
      stamp: string;
      row: PreviewRow;
      accused: Record<string, PreviewValue>[];
      batchId: string;
      context: ConfirmStayImportContext;
      now: Date;
    },
  ): Promise<boolean> {
    const { id, stamp, row, accused, batchId, context, now } = at;
    const current = await tx.stayEntry.findUnique({
      where: { id },
      select: { caseId: true, updatedAt: true },
    });
    const linked =
      current?.caseId == null
        ? null
        : await tx.case.findUnique({
            where: { id: current.caseId },
            select: {
              governanceRuleVersionId: true,
              fieldDefinitionVersionId: true,
              governanceRevision: true,
            },
          });
    const governed = linked !== null && isCaseUnderGovernance(linked);
    const cells = entryCells(row.entry, true);
    for (const field of Object.keys(cells)) {
      if (KEY_CELLS.has(field) || (governed && isGovernedCell(field)))
        delete cells[field as keyof StayEntryFields];
    }

    const updated = await this.commands.update(
      context.actor,
      context.scope,
      id,
      { ...cells, expectedUpdatedAt: stamp },
      now,
      tx,
      { custodyOfficerName: textOf(row.entry.custodyOfficerName) },
    );
    let changed = updated.updatedAt.getTime() !== new Date(stamp).getTime();

    // The accused the entry lacks are added after its last one; nobody is removed.
    if (accused.length > 0) {
      const held = await tx.stayEntryAccused.findMany({
        where: { entryId: id },
        select: { fullName: true, birthYear: true, position: true },
      });
      const known = new Set(
        held.map((a) => accusedKey(a.fullName, a.birthYear)),
      );
      let position = held.reduce((max, a) => Math.max(max, a.position), -1);
      const missing = accused.filter((a) => {
        const key = accusedKey(a.fullName as string, yearOf(a.birthYear));
        if (known.has(key)) return false;
        known.add(key);
        return true;
      });
      for (const a of missing) {
        position += 1;
        await tx.stayEntryAccused.create({
          data: { entryId: id, position, ...accusedCells(a) },
        });
        await tx.stayEntryChange.create({
          data: {
            entryId: id,
            kind: STAY_CHANGE_KIND.ACCUSED_ADDED_BY_IMPORT,
            newValue: {
              fullName: a.fullName as string,
              birthYear: yearOf(a.birthYear),
              importBatchId: batchId,
            },
            changedById: context.actor.id,
          },
        });
      }
      if (missing.length > 0) {
        // The list of accused is part of what the stamp guards (BR-20).
        if (!changed)
          await tx.stayEntry.update({
            where: { id },
            data: { updatedAt: now },
          });
        changed = true;
      }
    }
    return changed;
  }
}

/**
 * The rows that will create an entry, in the order of the file: a row with no duplicate (`plain`: nobody chose anything
 * for it) and a row confirmed over an ended entry. A skipped row, an updated one and a row that joins another make none.
 */
function creatingRows(
  rows: readonly PreviewRow[],
  choices: ReadonlyMap<number, StayImportChoice>,
  byNumber: ReadonlyMap<number, PreviewRow>,
): CreatingRow[] {
  return rows.flatMap((row) => {
    if (row.mergedInto !== null) return [];
    const choice = choices.get(row.rowNumber) ?? null;
    if (
      choice === STAY_IMPORT_CHOICE.SKIP ||
      choice === STAY_IMPORT_CHOICE.UPDATE
    )
      return [];
    return [{ row, plain: choice === null, accused: accusedOf(row, byNumber) }];
  });
}

/** An accused is the same person when the name without accents and the year of birth are the same. */
const accusedKey = (name: string, birthYear: number | null): string =>
  `${boDauTiengViet(name)}|${birthYear ?? ''}`;

/**
 * A row the register refused when it was written, as the one refusal of the import: it names the row and the rule, and
 * the whole transaction rolls back. A failure that is not a refusal of a rule is a fault of the server and stays one.
 */
function refusedRow(rowNumber: number, error: unknown): unknown {
  if (!(error instanceof HttpException)) return error;
  const body = error.getResponse() as { code?: unknown; details?: unknown };
  return new StayImportError(STAY_IMPORT_ERROR.ROW_REFUSED, {
    rowNumber,
    status: error.getStatus(),
    code: typeof body.code === 'string' ? body.code : null,
    details: Array.isArray(body.details) ? (body.details as unknown[]) : [],
  });
}
