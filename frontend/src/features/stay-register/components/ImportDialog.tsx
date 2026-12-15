/**
 * S-05 "Nhập từ Excel" (L4, AC-60 to AC-62, AC-99, AC-107): the person takes the template, chooses a file and a sheet and
 * reads the PREVIEW, which writes nothing. A row with a blocking finding is red, a warning yellow, a row the register has
 * already orange with the entry it duplicates; each orange row gets a choice (skip, update, create), or one choice for all.
 * The confirmation is enabled when no row is blocked and every orange row has a choice, and says why when it is not.
 * A row to be updated lists what will change, old → new. Closing a preview asks first.
 * It writes everything or nothing; the answer is the three numbers and the list opens on the batch just imported.
 *
 * The server keeps no copy of the file (it holds personal data), so the page being reloaded in the preview loses it: the
 * file is chosen again. The error file is built from the file sent again, which must be the one that was previewed.
 */
import { Fragment, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Loader2 } from 'lucide-react';
import { FKSelect } from '@/components/FKSelect';
import { Modal } from '@/components/shared/Modal';
import { A11Y_FOCUS_RING, BTN_PRIMARY, BTN_SECONDARY } from '@/constants/styles';
import { parseBlobError, triggerDownload } from '@/features/document-templates/export.api';
import { formatVNDate } from '@/lib/dates';
import { stayRegister } from '@/locales/stayRegister.vi';
import { stayRegisterIo } from '@/locales/stayRegisterIo.vi';
import type { CapDoToiPham, StayEntryStatus, StayRegisterKind } from '@/shared/enums/generated';
import { CAP_DO_TOI_PHAM_LABEL } from '@/shared/enums/status-labels';
import { STAY_QUERY_KEYS } from '../api';
import { cellLabel } from '../cellLabel';
import { explainStayError, stayCodeMessage } from '../errors';
import {
  STAY_IMPORT_CHOICE,
  STAY_IMPORT_DUPLICATE,
  STAY_IMPORT_MAX_BYTES,
  blockedRows,
  defaultSheetOf,
  heldRegisterOf,
  offeredSheetsOf,
  rowsToChoose,
  stayImportApi,
  type ImportColumn,
  type ImportIssue,
  type ImportPreview,
  type ImportPreviewRow,
  type ImportResult,
  type StayImportChoice,
} from '../import.api';

const T = stayRegisterIo.import;
const CHOICE_ORDER: StayImportChoice[] = [STAY_IMPORT_CHOICE.SKIP, STAY_IMPORT_CHOICE.UPDATE, STAY_IMPORT_CHOICE.CREATE];

/** The preview that can no longer be confirmed: the person starts again from the file. */
const DEAD_PREVIEW_CODES = new Set([
  'STAY_IMPORT_PREVIEW_EXPIRED',
  'STAY_IMPORT_PREVIEW_NOT_FOUND',
  'STAY_IMPORT_PREVIEW_USED',
  'STAY_IMPORT_PREVIEW_OTHER_USER',
]);

type Busy = 'template' | 'preview' | 'confirm' | 'errors' | null;

/** The name of the file whose preview is on screen. It is left behind only when the page is reloaded under it. */
const PREVIEW_KEY = 'stay-import-preview';

/** Said on the list after a reload took a preview away (AC-107): the file has to be chosen again. */
export function LostPreviewNotice({ onChooseAgain }: { onChooseAgain: () => void }) {
  const [lost, setLost] = useState(() => sessionStorage.getItem(PREVIEW_KEY));
  // Said once: the next load of the page has nothing to say.
  useEffect(() => sessionStorage.removeItem(PREVIEW_KEY), []);
  if (lost === null) return null;
  return (
    <div
      role="status"
      data-testid="stay-import-lost"
      className="mx-6 mt-2 flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"
    >
      <AlertTriangle className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
      <p className="flex-1">{T.lostPreview(lost)}</p>
      <button
        type="button"
        className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING}`}
        onClick={() => {
          setLost(null);
          onChooseAgain();
        }}
      >
        {T.chooseAgain}
      </button>
      <button type="button" className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING}`} onClick={() => setLost(null)}>
        {T.close}
      </button>
    </div>
  );
}

export interface ImportDialogProps {
  /** The register the dialog is opened from: its own sheet is chosen already (AC-56). */
  register?: StayRegisterKind;
  onClose: () => void;
  /** The import is done: the screen behind opens its list on this batch. */
  onImported: (result: ImportResult) => void;
}

const text = (value: string | number | null | undefined) => (value === null || value === undefined ? '' : String(value));

const isDay = (value: string | null | undefined): value is string => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value);
/** A day as the person reads it; anything that is not an ISO day is shown as it was written. */
const day = (value: string | number | null | undefined) => {
  const written = text(value);
  return isDay(written) ? formatVNDate(written) : written;
};

/** The values a finding is about: the two limitation days, the accounts of an ambiguous name, the year understood. */
function issueDetail(issue: ImportIssue): string {
  if (issue.code === 'STAY_IMPORT_LIMITATION_DIFFERS' && issue.inFile && issue.computed)
    return ` ${T.limitationBoth(day(issue.inFile), day(issue.computed))}`;
  if (issue.code === 'STAY_IMPORT_LIMITATION_RAN_OUT' && issue.computed) return ` ${T.ranOutOn(day(issue.computed))}`;
  if (issue.accounts?.length) return ` ${T.accounts(issue.accounts.map((a) => `${a.fullName} (${a.username})`).join(', '))}`;
  if (issue.readAs) return ` ${T.readAs(day(issue.readAs))}`;
  return '';
}

/** One finding: the cell, the header of its column when the sheet gave one, what is wrong, and the values concerned. */
function issueLine(issue: ImportIssue, columns: ImportColumn[]): string {
  const sentence = stayCodeMessage(issue.code) ?? issue.code;
  const header = columns.find((column) => column.key === issue.column)?.header;
  const cell = issue.cell ? `${T.cellOf(issue.cell)}${header ? ` (${header})` : ''}: ` : '';
  const other = issue.otherRow ? ` (${T.otherRow(issue.otherRow)})` : '';
  return `${cell}${sentence}${issueDetail(issue)}${other}`;
}

/**
 * Every cell the server read of a row, column by column of the sheet, as the person would write it (AC-57): a "number ↵
 * date" cell split into its two parts, a matched record by its name, a day as dd/mm/yyyy, free text as it is. An empty
 * cell, and one that could not be read (the row says so), is not listed.
 */
function readCells(row: ImportPreviewRow, columns: ImportColumn[], labels: Record<string, string>) {
  return columns.flatMap((column) => {
    const written = (value: string | number) => {
      if (column.lookup) return labels[String(value)] ?? String(value);
      if (column.kind === 'SEVERITY') return CAP_DO_TOI_PHAM_LABEL[value as CapDoToiPham] ?? String(value);
      if (column.kind === 'DATE' || column.kind === 'NUMBER_AND_DATE') return day(value);
      return String(value);
    };
    const values = column.fields.flatMap(({ on, field }) => {
      const value = (on === 'ENTRY' ? row.entry : row.accused)?.[field];
      if (value === null || value === undefined || value === '') return [];
      // Two dates under one header: each says which it is, also when the cell held only one.
      return column.kind === 'RECEIVED_AND_OCCURRED' ? [`${stayRegister.form.fields[field as 'receivedOn' | 'occurredOn']}: ${day(value)}`] : [written(value)];
    });
    if (values.length === 0) return [];
    const label = column.group ? `${column.group} – ${column.header}` : column.header;
    return [{ key: column.key, label, value: values.join(' · ') }];
  });
}

/** What "Cập nhật" would change on the entry the row duplicates, when the register can tell. */
const updateOf = (row: ImportPreviewRow) =>
  row.duplicate && row.duplicate.kind !== STAY_IMPORT_DUPLICATE.OUT_OF_REACH ? row.duplicate.update : undefined;

/** The changes of an update, cell by cell, old → new: said before the confirmation (BR-15). */
function UpdateChanges({ row, register }: { row: ImportPreviewRow; register: StayRegisterKind }) {
  const update = updateOf(row);
  if (!update) return null;
  const shown = (field: string, value: string | null) => {
    if (value === null || value === '') return T.update.blank;
    if (field === 'severity') return CAP_DO_TOI_PHAM_LABEL[value as CapDoToiPham] ?? value;
    return day(value);
  };
  return (
    <div data-testid={`stay-import-changes-${row.rowNumber}`} className="mt-1 text-xs text-slate-800">
      {update.cells.length === 0 && update.accused.length === 0 ? (
        <p>{T.update.nothing}</p>
      ) : (
        <>
          <p className="font-medium">{T.update.title}</p>
          <ul className="list-disc space-y-0.5 pl-4">
            {update.cells.map((cell) => (
              <li key={cell.field} className={cell.ranOut ? 'font-medium text-red-700' : 'break-words'}>
                {`${cellLabel(cell.field, register) ?? cell.field}: ${
                  cell.hidden ? T.update.hidden : `${shown(cell.field, cell.from)} → ${shown(cell.field, cell.to)}`
                }${cell.ranOut ? ` ${T.update.ranOut}` : ''}`}
              </li>
            ))}
            {update.accused.length > 0 && <li>{T.update.accused(update.accused.join(', '))}</li>}
          </ul>
        </>
      )}
    </div>
  );
}

function rowTone(row: ImportPreviewRow): string {
  if (row.errors.length > 0) return 'bg-red-50';
  if (row.duplicate) return 'bg-orange-50';
  if (row.warnings.length > 0) return 'bg-amber-50';
  return '';
}

/** How many wrong header cells are named: a sheet that is not the template at all must not fill the box. */
const HEADER_CELLS_SHOWN = 5;

/** The wrong header cells of a refused sheet, each with the header the template has there. */
function headerLines(code: string | undefined, details: Record<string, unknown>[]): string[] {
  if (code !== 'STAY_IMPORT_HEADER_MISMATCH') return [];
  const oneLine = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').trim();
  const lines = details
    .slice(0, HEADER_CELLS_SHOWN)
    .map((cell) => T.headerCell(oneLine(cell.address), oneLine(cell.expected), oneLine(cell.found)));
  const more = details.length - lines.length;
  return more > 0 ? [...lines, T.headerMore(more)] : lines;
}

export function ImportDialog({ register, onClose, onImported }: ImportDialogProps) {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [sheet, setSheet] = useState(() => defaultSheetOf(register));
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [choices, setChoices] = useState<Record<number, StayImportChoice>>({});
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);

  // A reload runs no cleanup, so what is kept here tells the next page which preview was lost. Closing the box, going
  // back to the file or importing it takes the name away.
  useEffect(() => {
    if (!preview || result) return;
    sessionStorage.setItem(PREVIEW_KEY, preview.fileName);
    return () => sessionStorage.removeItem(PREVIEW_KEY);
  }, [preview, result]);

  const toChoose = useMemo(() => (preview ? rowsToChoose(preview) : []), [preview]);
  const blocked = useMemo(() => (preview ? blockedRows(preview) : []), [preview]);
  const unchosen = toChoose.filter((row) => !choices[row.rowNumber]);
  const skipped = toChoose.filter((row) => choices[row.rowNumber] === STAY_IMPORT_CHOICE.SKIP).length;
  const toWrite = preview ? preview.rows.filter((row) => row.mergedInto === null).length - skipped : 0;
  // Every duplicate skipped is a valid choice: the confirmation writes nothing and answers "bỏ qua C" (SPEC L4).
  const why =
    blocked.length > 0
      ? T.whyDisabled.blocked(blocked.length)
      : unchosen.length > 0
        ? T.whyDisabled.unchosen(unchosen.length)
        : '';

  // A preview holds the file and the choices made on it: closing it asks first. Nothing else is lost by closing.
  const close = () => {
    if (preview && !result && !window.confirm(T.discardConfirm)) return;
    onClose();
  };

  // The rows about to be updated that change something, and those among them that move the end of the limitation.
  const updating = (preview?.rows ?? []).filter((row) => {
    const update = updateOf(row);
    return choices[row.rowNumber] === STAY_IMPORT_CHOICE.UPDATE && !!update && update.cells.length + update.accused.length > 0;
  });
  const limitationRows = updating
    .filter((row) => updateOf(row)?.cells.some((cell) => cell.field === 'limitationEndsOn' && !cell.hidden))
    .map((row) => row.rowNumber)
    .join(', ');

  const held = heldRegisterOf(register);
  const sheetOptions = (preview ? preview.sheets.map((s) => s.name) : [...offeredSheetsOf(register)]).map((name) => ({
    value: name,
    label: preview?.sheets.find((s) => s.name === name)?.permitted === false ? `${name} (${T.sheetNotPermitted})` : name,
  }));

  const pick = (next: File | null) => {
    setError('');
    if (next && !/\.xlsx$/i.test(next.name)) {
      setFile(null);
      setError(T.fileNotXlsx);
      return;
    }
    if (next && next.size > STAY_IMPORT_MAX_BYTES) {
      setFile(null);
      setError(T.fileTooLarge);
      return;
    }
    setFile(next);
  };

  const readPreview = async (forSheet: string) => {
    if (!file) return;
    setBusy('preview');
    setError('');
    try {
      const read = await stayImportApi.preview(file, forSheet || null, held);
      setPreview(read);
      // A row the person may only skip has one choice: it is taken, as the person has nothing to choose.
      setChoices(
        Object.fromEntries(
          rowsToChoose(read)
            .filter((row) => row.duplicate?.choices.length === 1)
            .map((row) => [row.rowNumber, row.duplicate!.choices[0]]),
        ),
      );
    } catch (e) {
      const refused = explainStayError(e);
      setError([refused.message, ...headerLines(refused.code, refused.details)].join('\n'));
    } finally {
      setBusy(null);
    }
  };

  const changeSheet = (next: string) => {
    setSheet(next);
    if (preview) void readPreview(next);
  };

  const back = () => {
    setPreview(null);
    setChoices({});
    setFile(null);
    setError('');
  };

  const downloadTemplate = async () => {
    setBusy('template');
    setError('');
    try {
      triggerDownload(await stayImportApi.template(), 'mau-nhap-so-tam-dinh-chi.xlsx');
    } catch (e) {
      const explained = explainStayError(await parseBlobError(e));
      setError(explained.status ? explained.message : T.templateFailed);
    } finally {
      setBusy(null);
    }
  };

  const downloadErrors = async () => {
    if (!preview || !file) return;
    setBusy('errors');
    setError('');
    try {
      triggerDownload(await stayImportApi.errorFile(preview.previewId, file), T.errorFileName);
    } catch (e) {
      const explained = explainStayError(await parseBlobError(e));
      setError(explained.code ? explained.message : T.errorFileFailed);
    } finally {
      setBusy(null);
    }
  };

  const confirm = async () => {
    if (!preview || why) return;
    setBusy('confirm');
    setError('');
    try {
      const done = await stayImportApi.confirm(
        preview.previewId,
        toChoose.map((row) => ({ rowNumber: row.rowNumber, choice: choices[row.rowNumber] })),
      );
      setResult(done);
      await queryClient.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all });
    } catch (e) {
      const explained = explainStayError(e);
      setError(explained.code ? explained.message : T.failed);
      // A preview that is used, expired or not the person's cannot be confirmed any more: the file is chosen again.
      if (explained.code && DEAD_PREVIEW_CODES.has(explained.code)) {
        setPreview(null);
        setChoices({});
        setFile(null);
      }
    } finally {
      setBusy(null);
    }
  };

  const applyToAll = (choice: StayImportChoice) =>
    setChoices((current) => ({
      ...current,
      ...Object.fromEntries(
        toChoose.filter((row) => row.duplicate?.choices.includes(choice)).map((row) => [row.rowNumber, choice]),
      ),
    }));

  const footer = result ? (
    <>
      <button type="button" className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING}`} onClick={onClose} data-testid="stay-import-close">
        {T.close}
      </button>
      <button
        type="button"
        className={`${BTN_PRIMARY} ${A11Y_FOCUS_RING}`}
        onClick={() => onImported(result)}
        data-testid="stay-import-show-batch"
      >
        {T.showBatch}
      </button>
    </>
  ) : preview ? (
    <>
      <button type="button" className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING}`} onClick={back} data-testid="stay-import-back">
        {T.back}
      </button>
      <button type="button" className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING}`} onClick={close} data-testid="stay-import-cancel">
        {T.cancel}
      </button>
      <button
        type="button"
        className={`${BTN_PRIMARY} ${A11Y_FOCUS_RING} flex items-center gap-1`}
        data-testid="stay-import-confirm"
        disabled={!!why || busy !== null}
        aria-describedby={why ? 'stay-import-why' : undefined}
        onClick={() => void confirm()}
      >
        {busy === 'confirm' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {busy === 'confirm' ? T.confirming : T.confirm(Math.max(toWrite, 0))}
      </button>
    </>
  ) : (
    <>
      <button type="button" className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING}`} onClick={onClose} data-testid="stay-import-cancel">
        {T.cancel}
      </button>
      <button
        type="button"
        className={`${BTN_PRIMARY} ${A11Y_FOCUS_RING} flex items-center gap-1`}
        data-testid="stay-import-preview"
        disabled={!file || busy !== null}
        onClick={() => void readPreview(sheet)}
      >
        {busy === 'preview' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {busy === 'preview' ? T.previewing : T.preview}
      </button>
    </>
  );

  // Why the file cannot be confirmed, and what the server refused: both belong next to the buttons.
  const reason = !result && preview && why;
  const notice = (reason || error) && (
    <div className="space-y-1">
      {reason && (
        <p id="stay-import-why" role="alert" data-testid="stay-import-why" className="text-sm text-red-700">
          {why}
        </p>
      )}
      {error && (
        <p role="alert" data-testid="stay-import-error" className="whitespace-pre-line text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );

  return (
    <Modal open onClose={close} title={T.title} footer={footer} notice={notice || null} maxWidth="max-w-6xl">
      <div data-testid="stay-import-dialog" className="space-y-3">
        {result ? (
          <p role="status" data-testid="stay-import-done" className="flex items-center gap-2 text-sm text-green-800">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            {T.done(result.added, result.updated, result.skipped)}
          </p>
        ) : !preview ? (
          <div data-testid="stay-import-step-file" className="space-y-3">
            <p className="text-sm font-semibold text-slate-700">{T.stepFile}</p>
            <p className="text-xs text-slate-500">{T.fileHint}</p>
            <button
              type="button"
              data-testid="stay-import-template"
              className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING} flex items-center gap-2`}
              disabled={busy !== null}
              onClick={() => void downloadTemplate()}
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              {busy === 'template' ? T.templating : T.template}
            </button>
            <label className="flex items-center gap-2 text-sm">
              <span className="font-medium">{T.chooseFile}</span>
              <input
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                data-testid="stay-import-file"
                onChange={(e) => pick(e.target.files?.[0] ?? null)}
              />
            </label>
            <div className="max-w-sm" data-testid="stay-import-sheet-field">
              <FKSelect
                label={T.sheetLabel}
                value={sheet}
                onChange={setSheet}
                options={sheetOptions}
                placeholder={T.sheetAuto}
                testId="stay-import-sheet"
              />
            </div>
          </div>
        ) : (
          <div data-testid="stay-import-step-preview" className="space-y-3">
            <p className="text-sm font-semibold text-slate-700">{T.stepPreview}</p>
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-64" data-testid="stay-import-sheet-field">
                <FKSelect
                  label={T.sheetLabel}
                  value={sheet || preview.sheet}
                  onChange={changeSheet}
                  options={sheetOptions}
                  placeholder={T.sheetPick}
                  testId="stay-import-sheet"
                />
              </div>
              <p className="text-sm text-slate-600" data-testid="stay-import-summary">
                {T.summary(preview.totals.rows, preview.totals.blockedRows, preview.totals.warnings, preview.totals.duplicates)}
              </p>
            </div>
            <p className="text-xs text-slate-500">{T.legend}</p>

            {blocked.length > 0 && (
              <div
                data-testid="stay-import-blocked"
                className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
              >
                <p className="flex-1">{T.blockedHint(blocked.length)}</p>
                <button
                  type="button"
                  data-testid="stay-import-error-file"
                  className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING} flex items-center gap-2 bg-white`}
                  disabled={busy !== null}
                  onClick={() => void downloadErrors()}
                >
                  {busy === 'errors' ? T.errorFileWorking : T.errorFile}
                </button>
              </div>
            )}

            {toChoose.length > 0 && (
              <div className="flex flex-wrap items-center gap-2" data-testid="stay-import-apply-all">
                <span className="text-sm font-medium text-slate-700">{T.applyAll}:</span>
                {CHOICE_ORDER.filter((choice) => toChoose.some((row) => row.duplicate?.choices.includes(choice))).map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    data-testid={`stay-import-apply-${choice}`}
                    className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING}`}
                    onClick={() => applyToAll(choice)}
                  >
                    {T.applyAllChoice[choice]}
                  </button>
                ))}
              </div>
            )}

            {updating.length > 0 && (
              <p role="status" data-testid="stay-import-update-summary" className="text-sm font-medium text-amber-800">
                {T.update.summary(updating.length, limitationRows)}
              </p>
            )}

            <div className="max-h-[50vh] overflow-auto rounded border border-slate-200">
              <table className="w-full table-fixed border-collapse text-sm" data-testid="stay-import-table">
                <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                  <tr>
                    <th className="w-14 border px-2 py-1">{T.columns.row}</th>
                    <th className="w-44 border px-2 py-1">{T.columns.decision}</th>
                    <th className="w-56 border px-2 py-1">{T.columns.content}</th>
                    <th className="border px-2 py-1">{T.columns.status}</th>
                    <th className="w-60 border px-2 py-1">{T.columns.choice}</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row) => (
                    <PreviewRowView
                      key={`${preview.previewId}-${row.rowNumber}`}
                      row={row}
                      columns={preview.columns}
                      register={preview.register}
                      labels={preview.labels}
                      choice={choices[row.rowNumber]}
                      onChoose={(choice) => setChoices((current) => ({ ...current, [row.rowNumber]: choice }))}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function PreviewRowView({
  row,
  columns,
  register,
  labels,
  choice,
  onChoose,
}: {
  row: ImportPreviewRow;
  register: StayRegisterKind;
  columns: ImportColumn[];
  labels: Record<string, string>;
  choice: StayImportChoice | undefined;
  onChoose: (choice: StayImportChoice) => void;
}) {
  const { duplicate } = row;
  const accused = text(row.accused?.fullName);
  const [open, setOpen] = useState(false);
  const cells = readCells(row, columns, labels);
  return (
    <tr data-testid={`stay-import-row-${row.rowNumber}`} className={rowTone(row)}>
      <td className="border px-2 py-1 align-top">{row.rowNumber}</td>
      <td className="border px-2 py-1 align-top break-words">
        <div>{text(row.entry.decisionNumber)}</div>
        <div className="text-xs text-slate-500">{day(row.entry.decisionDate)}</div>
        {row.limitation?.endsOn && <div className="text-xs text-slate-500">{T.limitationOf(day(row.limitation.endsOn))}</div>}
      </td>
      <td className="border px-2 py-1 align-top break-words">
        <div className="line-clamp-3">{text(row.entry.content)}</div>
        {accused && <div className="text-xs text-slate-500">{T.accusedOf(accused)}</div>}
      </td>
      <td className="border px-2 py-1 align-top">
        {row.errors.length === 0 && row.warnings.length === 0 && !duplicate && row.mergedInto === null && (
          <span className="inline-flex items-center gap-1 text-green-700">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            {T.rowOk}
          </span>
        )}
        <ul className="space-y-0.5">
          {row.errors.map((issue, i) => (
            <li key={`e${i}`} className="text-red-700" data-testid="stay-import-issue-error">
              {issueLine(issue, columns)}
            </li>
          ))}
          {row.warnings.map((issue, i) => (
            <li key={`w${i}`} className="flex items-start gap-1 text-amber-700" data-testid="stay-import-issue-warning">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {issueLine(issue, columns)}
            </li>
          ))}
          {duplicate && (
            <li className="text-orange-700" data-testid="stay-import-issue-duplicate">
              {duplicate.kind === STAY_IMPORT_DUPLICATE.OUT_OF_REACH
                ? T.duplicate.OUT_OF_REACH
                : T.duplicate[duplicate.kind](
                    duplicate.entry.code,
                    duplicate.entry.decisionNumber,
                    day(duplicate.entry.decisionDate),
                    stayRegister.status[duplicate.entry.status as StayEntryStatus] ?? duplicate.entry.status,
                  )}
            </li>
          )}
          {row.mergedInto !== null && <li className="text-slate-600">{T.joinsRow(row.mergedInto)}</li>}
        </ul>
        {choice === STAY_IMPORT_CHOICE.UPDATE && <UpdateChanges row={row} register={register} />}
        {cells.length > 0 && (
          <button
            type="button"
            data-testid={`stay-import-more-${row.rowNumber}`}
            aria-expanded={open}
            className={`mt-1 text-xs text-blue-700 underline-offset-2 hover:underline ${A11Y_FOCUS_RING}`}
            onClick={() => setOpen((shown) => !shown)}
          >
            {open ? T.hideCells : T.allCells}
          </button>
        )}
        {open && (
          <dl
            data-testid={`stay-import-cells-${row.rowNumber}`}
            className="mt-1 grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-2 gap-y-0.5 text-xs"
          >
            {cells.map((cell) => (
              <Fragment key={cell.key}>
                <dt className="break-words text-slate-500">{cell.label}</dt>
                <dd className="whitespace-pre-line break-words text-slate-800">{cell.value}</dd>
              </Fragment>
            ))}
          </dl>
        )}
      </td>
      <td className="border px-2 py-1 align-top">
        {duplicate && row.errors.length === 0 && (
          <div role="radiogroup" aria-label={T.choiceGroup(row.rowNumber)} className="space-y-1">
            {CHOICE_ORDER.filter((c) => duplicate.choices.includes(c)).map((c) => (
              <label key={c} className="flex items-center gap-1 text-xs">
                <input
                  type="radio"
                  name={`stay-import-choice-${row.rowNumber}`}
                  data-testid={`stay-import-choice-${row.rowNumber}-${c}`}
                  checked={choice === c}
                  onChange={() => onChoose(c)}
                />
                {c === STAY_IMPORT_CHOICE.CREATE && duplicate.kind === STAY_IMPORT_DUPLICATE.ENDED ? T.createAnother : T.choices[c]}
              </label>
            ))}
          </div>
        )}
      </td>
    </tr>
  );
}
