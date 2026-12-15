import { Injectable } from '@nestjs/common';
import type { Prisma, StayRecordKind, StayRegisterKind } from '@prisma/client';
import type { DataScope } from '../../auth/services/unit-scope.service';
import { PrismaService } from '../../prisma/prisma.service';
import { computeSha256 } from '../../xlsx-imports/hostile-xlsx-guard';
import { cutText } from './cell-parsers';
import {
  fieldRefsOf,
  columnsOf,
  plainText,
  type ColumnKey,
  type ColumnValue,
  type FieldRef,
  type HeaderText,
  type PlacedColumn,
  type SheetLayout,
} from './sheet-layout';
import {
  STAY_IMPORT_ERROR,
  STAY_IMPORT_MAX_PREVIEW_CHARACTERS,
  STAY_IMPORT_PREVIEW_TTL_MS,
} from './stay-import.codes';
import { markDuplicates } from './stay-import.duplicates';
import {
  chooseSheet,
  dataRowsOf,
  openImportWorkbook,
  refuse,
  safeText,
  type ImportableSheet,
} from './stay-import.file';
import { loadReferences, readRow, type PreviewRow } from './stay-import.row';

export {
  StayImportError,
  chooseSheet,
  openImportWorkbook,
  safeText,
  shownText,
  zipMemberNames,
  type ImportableSheet,
} from './stay-import.file';
export {
  CELL_PARSER_OF_KIND,
  articleOf,
  limitationInFile,
  severityOf,
  type PreviewRow,
  type PreviewValue,
  type RowIssue,
} from './stay-import.row';
export type { DuplicateEntry, ImportDuplicate } from './stay-import.duplicates';

/**
 * The preview of an Excel import of the stay registers (SPEC L4 steps 1–2, AC-57 to AC-59, AC-61, AC-64, AC-66,
 * BR-14, BR-15).
 *
 * The file is checked as a whole (`stay-import.file.ts`), every row of the chosen sheet is read and matched
 * (`stay-import.row.ts`), the duplicates are marked (`stay-import.duplicates.ts`), and the result is stored as a row
 * of `StayImportPreview` (BR-14): its id is the token the confirmation sends, so it outlives a restart of the server
 * (F14); it expires after 30 minutes and is claimed once. The rows a preview keeps are capped in size as a whole, so
 * that no file can make it larger than the database and the server's strings carry.
 */

export interface PreviewColumn {
  key: ColumnKey;
  letter: string;
  header: string;
  required: boolean;
  /** The title over the columns of a group: which decision a number or a day belongs to. */
  group?: string;
  kind: ColumnValue['kind'];
  /** The cell is matched against a record: its value is an id, named in `labels`. */
  lookup?: true;
  /** Where the rows hold what was read from this column, so that the screen can show every cell (AC-57). */
  fields: FieldRef[];
}

export interface StayImportPreviewResult {
  /** The token of the confirmation: the id of the stored preview. */
  previewId: string;
  expiresAt: string;
  fileName: string;
  sheet: string;
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  /** The sheets of the template the file has, in its order: what the choice of sheet offers. */
  sheets: ImportableSheet[];
  columns: PreviewColumn[];
  rows: PreviewRow[];
  /** The records the ids of the rows stand for, by id. Sent only: the stored preview keeps the ids. */
  labels: Record<string, string>;
  totals: {
    rows: number;
    blockedRows: number;
    errors: number;
    warnings: number;
    /** Rows the register has already: each waits for the person's choice before the confirmation. */
    duplicates: number;
  };
  /** No row has a blocking finding. */
  canConfirm: boolean;
}

/** What is stored in `StayImportPreview.payload` for the confirmation. */
export interface StoredImportPreview {
  version: 1;
  fileName: string;
  fileHash: string;
  sheet: string;
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  rows: PreviewRow[];
}

export interface StayImportPreviewInput {
  buffer: Buffer;
  /** The name the person gave the file. */
  fileName: string;
  /** The sheet chosen; none: the first sheet of the template the person may import that holds a row. */
  sheet?: string | null;
  /** The register the import was opened for, when it takes its own sheets only (AC-94). */
  register?: StayRegisterKind;
}

export interface StayImportPreviewContext {
  actorId: string;
  /** The person's reach (null: an administrator): the custody unit of each row must be one they write (BR-37). */
  scope: DataScope | null;
  /** The registers the person holds the `import` permission of. */
  importable: readonly StayRegisterKind[];
  /** The clock: "today" of the dates, and the start of the 30 minutes. */
  now?: Date;
}

/** The longest file name kept (the name is shown in the history of imports). */
const FILE_NAME_MAX = 255;

const oneLine = (header: HeaderText): string =>
  plainText(header).replace(/\s+/g, ' ').trim();

/** The columns of the sheet that hold something to read, as the screen names them and finds their values. */
function previewColumnsOf(
  layout: SheetLayout,
  columns: PlacedColumn[],
): PreviewColumn[] {
  const groups = new Map<ColumnKey, string>(
    layout.blocks.flatMap((block) =>
      block.kind === 'GROUP'
        ? block.columns.map(
            (column) =>
              [
                column.key,
                oneLine(
                  typeof block.header === 'string'
                    ? block.header
                    : block.header.lead,
                ),
              ] as const,
          )
        : [],
    ),
  );
  return columns
    .filter((column) => column.value.kind !== 'ROW_NUMBER')
    .map((column) => {
      const value = column.value;
      const lookup = 'lookup' in value ? value.lookup : undefined;
      const fields = fieldRefsOf(value);
      // An officer of no account is kept as text beside the empty id.
      if (lookup === 'OFFICER')
        fields.push({ on: 'ENTRY', field: 'custodyOfficerName' });
      return {
        key: column.key,
        letter: column.letter,
        header: oneLine(column.header),
        required: column.required === true,
        group: groups.get(column.key),
        kind: value.kind,
        lookup: lookup === undefined ? undefined : true,
        fields,
      };
    });
}

/** The names of the records the rows point at, and of no other. */
function labelsOfRows(
  rows: PreviewRow[],
  names: ReadonlyMap<string, string>,
): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const row of rows)
    for (const value of Object.values(row.entry)) {
      const name = typeof value === 'string' ? names.get(value) : undefined;
      if (name !== undefined) labels[value as string] = name;
    }
  return labels;
}

@Injectable()
export class StayImportPreviewService {
  constructor(private readonly prisma: PrismaService) {}

  async preview(
    input: StayImportPreviewInput,
    context: StayImportPreviewContext,
  ): Promise<StayImportPreviewResult> {
    const now = context.now ?? new Date();
    // The whole name is checked (its extension is at the end); only what is kept is cut.
    const fullName = safeText(input.fileName).trim();
    const workbook = await openImportWorkbook(input.buffer, fullName);
    const fileName = cutText(fullName, FILE_NAME_MAX);
    const chosen = chooseSheet(
      workbook,
      input.sheet,
      context.importable,
      input.register,
    );
    const dataRows = dataRowsOf(chosen);
    const { layout } = chosen;
    const columns = columnsOf(layout);
    const rowContext = {
      layout,
      columns,
      refs: await loadReferences(this.prisma, layout.recordKind),
      scope: context.scope,
      today: now,
    };

    let characters = 0;
    const rows = dataRows.map((dataRow) => {
      const row = readRow(dataRow, rowContext);
      characters += JSON.stringify(row).length;
      if (characters > STAY_IMPORT_MAX_PREVIEW_CHARACTERS)
        refuse(STAY_IMPORT_ERROR.FILE_CONTENT_TOO_LARGE, {
          maxCharacters: STAY_IMPORT_MAX_PREVIEW_CHARACTERS,
        });
      return row;
    });
    await markDuplicates(this.prisma, rows, {
      layout,
      columns,
      actorId: context.actorId,
      refs: rowContext.refs,
      today: now,
    });

    const payload: StoredImportPreview = {
      version: 1,
      fileName,
      fileHash: computeSha256(input.buffer),
      sheet: layout.name,
      register: layout.register,
      recordKind: layout.recordKind,
      rows,
    };
    const expiresAt = new Date(now.getTime() + STAY_IMPORT_PREVIEW_TTL_MS);
    const stored = await this.prisma.stayImportPreview.create({
      data: {
        createdById: context.actorId,
        payload: payload as unknown as Prisma.InputJsonValue,
        expiresAt,
      },
      select: { id: true },
    });

    const blockedRows = rows.filter((row) => row.errors.length > 0).length;
    return {
      previewId: stored.id,
      expiresAt: expiresAt.toISOString(),
      fileName,
      sheet: layout.name,
      register: layout.register,
      recordKind: layout.recordKind,
      sheets: chosen.sheets,
      columns: previewColumnsOf(layout, columns),
      rows,
      labels: labelsOfRows(rows, rowContext.refs.labels),
      totals: {
        rows: rows.length,
        blockedRows,
        errors: rows.reduce((n, row) => n + row.errors.length, 0),
        warnings: rows.reduce((n, row) => n + row.warnings.length, 0),
        duplicates: rows.filter((row) => row.duplicate !== null).length,
      },
      canConfirm: blockedRows === 0,
    };
  }
}
