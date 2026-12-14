import { Injectable } from '@nestjs/common';
import type { StayImportKind, StayRegisterKind } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { computeSha256 } from '../../xlsx-imports/hostile-xlsx-guard';
import { stayReadWhere } from '../stay-entry-query.service';
import { buildErrorFile } from './error-file';
import { STAY_IMPORT_ERROR } from './stay-import.codes';
import { refuse } from './stay-import.file';
import type { StoredImportPreview } from './stay-import.preview';

/**
 * What an import leaves for the person to read: the error file of a preview (AC-65) and the history of the imports
 * (AC-65, AC-99).
 *
 * The error file is built from the file the person sends AGAIN together with the stored preview: the server keeps no copy
 * of an uploaded workbook (it holds names, birth years and decisions of people), and a preview lives 30 minutes. The
 * file must be the one the preview was made from (its hash), so the findings land on the rows they were found on.
 */

/** The batches the history lists at most: the newest ones. */
export const STAY_IMPORT_HISTORY_MAX = 200;

export interface ImportBatchItem {
  id: string;
  kind: StayImportKind;
  register: StayRegisterKind | null;
  fileName: string | null;
  sheetName: string | null;
  added: number;
  updated: number;
  skipped: number;
  createdAt: string;
  createdBy: { id: string; name: string };
  undone: boolean;
}

@Injectable()
export class StayImportReportService {
  constructor(private readonly prisma: PrismaService) {}

  /** The error file: the original workbook plus the column of findings, and the name to give it. */
  async errorFile(
    previewId: string,
    actorId: string,
    file: { buffer: Buffer; fileName: string },
  ): Promise<{ buffer: Buffer; fileName: string }> {
    const row = await this.prisma.stayImportPreview.findUnique({
      where: { id: previewId },
      select: { createdById: true, payload: true },
    });
    if (row === null) return refuse(STAY_IMPORT_ERROR.PREVIEW_NOT_FOUND);
    if (row.createdById !== actorId)
      return refuse(STAY_IMPORT_ERROR.PREVIEW_OTHER_USER);
    const stored = row.payload as unknown as StoredImportPreview;
    if (stored?.version !== 1)
      return refuse(STAY_IMPORT_ERROR.PREVIEW_NOT_FOUND);
    if (computeSha256(file.buffer) !== stored.fileHash)
      return refuse(STAY_IMPORT_ERROR.PREVIEW_FILE_DIFFERS);
    return {
      buffer: await buildErrorFile(file.buffer, file.fileName, stored),
      fileName: `loi-${stored.fileName}`,
    };
  }

  /**
   * The history (AC-65): the newest imports of the registers the person may import into, with who, when, which file and
   * the three numbers. Only the imports in the person's scope: those that wrote or touched at least one entry the person
   * may read (by the read policy of the registers), and their own. An import of the old data (`LEGACY`) is listed with the
   * others, marked by its kind.
   */
  async history(
    actorId: string,
    importable: readonly StayRegisterKind[],
  ): Promise<ImportBatchItem[]> {
    if (importable.length === 0) return [];
    const readable = {
      OR: await Promise.all(
        importable.map((register) =>
          stayReadWhere(this.prisma, { id: actorId }, register),
        ),
      ),
    };
    const batches = await this.prisma.stayImportBatch.findMany({
      where: {
        OR: [
          { createdById: actorId },
          { createdEntries: { some: readable } },
          { rows: { some: { entry: readable } } },
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: STAY_IMPORT_HISTORY_MAX,
      include: {
        createdBy: {
          select: { id: true, username: true, firstName: true, lastName: true },
        },
      },
    });
    return batches.map((batch) => ({
      id: batch.id,
      kind: batch.kind,
      register: batch.register,
      fileName: batch.fileName,
      sheetName: batch.sheetName,
      added: batch.addedCount,
      updated: batch.updatedCount,
      skipped: batch.skippedCount,
      createdAt: batch.createdAt.toISOString(),
      createdBy: {
        id: batch.createdBy.id,
        name:
          [batch.createdBy.lastName, batch.createdBy.firstName]
            .filter((part): part is string => !!part)
            .join(' ') || batch.createdBy.username,
      },
      undone: batch.undoneAt !== null,
    }));
  }
}
