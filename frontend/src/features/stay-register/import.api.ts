/**
 * The client of the Excel import of the stay registers (`backend/src/stay-register/stay-import/stay-import.controller.ts`):
 * the template, the preview of a file (nothing is written), the confirmation (everything or nothing, in one
 * transaction), the error file and the history of imports. The server answers with CODES; the sentences are in
 * `locales/stayRegister.vi.ts` (`importErrors`, `importCellErrors`).
 */
import type { AxiosResponse } from 'axios';
import { api } from '@/lib/api';
import { StayRecordKind, type StayRegisterKind } from '@/shared/enums/generated';

const BASE = '/stay-register/import';

/** WIRE FORMAT: what the person chooses for a row the register has already (`STAY_IMPORT_CHOICE`). */
export const STAY_IMPORT_CHOICE = {
  SKIP: 'SKIP',
  UPDATE: 'UPDATE',
  CREATE: 'CREATE',
} as const;
export type StayImportChoice = (typeof STAY_IMPORT_CHOICE)[keyof typeof STAY_IMPORT_CHOICE];

/** WIRE FORMAT: what the register has already of a row's decision (`STAY_IMPORT_DUPLICATE`). */
export const STAY_IMPORT_DUPLICATE = {
  ACTIVE: 'ACTIVE',
  ENDED: 'ENDED',
  OUT_OF_REACH: 'OUT_OF_REACH',
} as const;

/** WIRE FORMAT: the names of the sheets of the template, which the import reads by name. */
export const STAY_IMPORT_SHEET_NAMES = ['Vụ việc TĐC', 'Vụ án TĐC', 'Vụ án ĐC'] as const;

/**
 * The sheet an import opened from a register has chosen already: the discontinuation register's own. The suspension
 * register chooses none: its two sheets are told apart by the file, as the server reads it.
 */
export function defaultSheetOf(register: StayRegisterKind | undefined): string {
  return register === 'DISCONTINUATION' ? STAY_IMPORT_SHEET_NAMES[2] : '';
}

/**
 * The register an import is held to: the discontinuation register takes its own sheet only (AC-94, it holds cases
 * only). The suspension register holds it to nothing.
 */
export function heldRegisterOf(register: StayRegisterKind | undefined): StayRegisterKind | undefined {
  return register === 'DISCONTINUATION' ? register : undefined;
}

/** The sheets an import opened from a register offers before a file is read. */
export function offeredSheetsOf(register: StayRegisterKind | undefined): readonly string[] {
  return heldRegisterOf(register) ? [defaultSheetOf(register)] : STAY_IMPORT_SHEET_NAMES;
}

/** The largest file the import takes (`STAY_IMPORT_MAX_BYTES` of the server): checked before anything is sent. */
export const STAY_IMPORT_MAX_BYTES = 5 * 1024 * 1024;

export interface ImportIssue {
  code: string;
  column: string | null;
  /** The cell as Excel names it ("J7"). */
  cell: string | null;
  received?: string;
  otherRow?: number;
  maxLength?: number;
  teamName?: string;
  inFile?: string | null;
  computed?: string | null;
  readAs?: string;
  /** The accounts an officer's name matches, when it matches several. */
  accounts?: { id: string; username: string; fullName: string }[];
}

export interface ImportDuplicateEntry {
  id: string;
  code: string;
  status: string;
  decisionNumber: string;
  decisionDate: string;
  content: string | null;
  updatedAt: string;
}

/** One cell "Cập nhật" will change: a day as `YYYY-MM-DD`, a record by its name, the severity as its code. */
export interface ImportCellChange {
  field: string;
  from: string | null;
  to: string | null;
  /** The person may not read the cell: no value is told, and the register refuses to write it. */
  hidden?: boolean;
  /** The new end of the limitation has passed. */
  ranOut?: boolean;
}

/** What "Cập nhật" writes on the entry: the cells that change and the accused it adds. */
export interface ImportUpdate {
  cells: ImportCellChange[];
  accused: string[];
}

export type ImportDuplicate =
  | {
      kind: typeof STAY_IMPORT_DUPLICATE.ACTIVE | typeof STAY_IMPORT_DUPLICATE.ENDED;
      choices: StayImportChoice[];
      entry: ImportDuplicateEntry;
      /** For an entry in force: what updating it with the row would change. */
      update?: ImportUpdate;
    }
  | { kind: typeof STAY_IMPORT_DUPLICATE.OUT_OF_REACH; choices: StayImportChoice[] };

export interface ImportPreviewRow {
  rowNumber: number;
  /** The cells of the entry by field (only the fields the sheet's columns fill). */
  entry: Record<string, string | number | null>;
  accused: Record<string, string | number | null> | null;
  /** The day the register itself computes (BR-08), and the one the file wrote, which is not used (AC-58). */
  limitation?: { endsOn: string | null; mode: string | null; inFile: string | null };
  errors: ImportIssue[];
  warnings: ImportIssue[];
  duplicate: ImportDuplicate | null;
  /** The first row of the record this row joins (several accused of one case). */
  mergedInto: number | null;
  mergedRows: number[];
}

export interface ImportSheet {
  name: string;
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  permitted: boolean;
}

export interface ImportColumn {
  key: string;
  letter: string;
  header: string;
  required: boolean;
  /** The title over the columns of a group (which decision a number or a day belongs to). */
  group?: string;
  /** How the cell is read (`ColumnValue` of the server's declaration). */
  kind: 'TEXT' | 'CODE' | 'DATE' | 'SEVERITY' | 'YEAR' | 'NUMBER_AND_DATE' | 'RECEIVED_AND_OCCURRED';
  /** The cell is matched against a record: its value is an id, named in the preview's `labels`. */
  lookup?: boolean;
  /** Where a row holds what was read from this column. */
  fields: { on: 'ENTRY' | 'ACCUSED'; field: string }[];
}

export interface ImportPreview {
  /** The token of the confirmation. */
  previewId: string;
  expiresAt: string;
  fileName: string;
  sheet: string;
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  sheets: ImportSheet[];
  columns: ImportColumn[];
  rows: ImportPreviewRow[];
  /** The records the ids of the rows stand for, by id. */
  labels: Record<string, string>;
  totals: { rows: number; blockedRows: number; errors: number; warnings: number; duplicates: number };
  canConfirm: boolean;
}

export interface ImportChoiceInput {
  rowNumber: number;
  choice: StayImportChoice;
}

export interface ImportResult {
  batchId: string;
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  added: number;
  updated: number;
  skipped: number;
}

export interface ImportBatchItem {
  id: string;
  /** `LEGACY`: the load of the old system, shown with its own label. */
  kind: 'EXCEL' | 'LEGACY';
  register: StayRegisterKind | null;
  fileName: string | null;
  sheetName: string | null;
  added: number;
  updated: number;
  skipped: number;
  createdAt: string;
  createdBy: { id: string; name: string } | null;
  undone: boolean;
}

const data = <T>(response: { data: T }): T => response.data;
const MULTIPART = { headers: { 'Content-Type': 'multipart/form-data' } };

export const stayImportApi = {
  /** The template workbook (the three sheets of the registers). */
  template: (): Promise<AxiosResponse<Blob>> => api.get<Blob>(`${BASE}/template`, { responseType: 'blob' }),

  preview: (file: File, sheet?: string | null, register?: StayRegisterKind) => {
    const form = new FormData();
    form.append('file', file);
    if (sheet) form.append('sheet', sheet);
    if (register) form.append('register', register);
    return api.post<ImportPreview>(`${BASE}/preview`, form, MULTIPART).then(data);
  },

  confirm: (previewId: string, choices: ImportChoiceInput[]) =>
    api.post<ImportResult>(`${BASE}/confirm`, { previewId, choices }).then(data),

  /**
   * The file sent, with the column "Lỗi". The server keeps no copy of an upload, so the file is sent again and must be
   * the one the preview was made from.
   */
  errorFile: (previewId: string, file: File): Promise<AxiosResponse<Blob>> => {
    const form = new FormData();
    form.append('file', file);
    return api.post<Blob>(`${BASE}/preview/${encodeURIComponent(previewId)}/errors`, form, {
      ...MULTIPART,
      responseType: 'blob',
    });
  },

  batches: () => api.get<{ items: ImportBatchItem[] }>(`${BASE}/batches`).then((response) => response.data.items),
};

/** The rows the register has already: each one needs a choice before the confirmation (the server asks for all). */
export function rowsToChoose(preview: ImportPreview): ImportPreviewRow[] {
  return preview.rows.filter((row) => row.duplicate !== null);
}

/** The blocking findings of a preview (a row that joins another is judged with the first row of its record). */
export function blockedRows(preview: ImportPreview): ImportPreviewRow[] {
  return preview.rows.filter((row) => row.errors.length > 0);
}

/** The kind of record a sheet of the template holds, by its name (`STAY_IMPORT_SHEET_NAMES`); null for any other name. */
export function recordKindOfSheet(sheetName: string | null): StayRecordKind | null {
  if (sheetName === null) return null;
  if (sheetName.startsWith('Vụ án')) return StayRecordKind.CASE;
  if (sheetName.startsWith('Vụ việc')) return StayRecordKind.INCIDENT;
  return null;
}
