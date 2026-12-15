import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { triggerDownload } from '@/features/document-templates/export.api';
import { api } from '@/lib/api';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterIo } from '@/locales/stayRegisterIo.vi';
import { ImportDialog } from '../components/ImportDialog';
import type { ImportColumn, ImportPreview, ImportPreviewRow } from '../import.api';

/**
 * S-05 "Nhập từ Excel" (AC-60, AC-61, AC-62, AC-99, AC-107): the file and the sheet are chosen, the preview marks the rows
 * (red: blocking, yellow: warning, orange: the register has it), each orange row gets a choice or one choice for all, and
 * the confirmation is enabled only when no row is blocked and every orange row has a choice, saying why when it is not.
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
vi.mock('@/features/document-templates/export.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/document-templates/export.api')>()),
  triggerDownload: vi.fn(),
}));

// The type-to-search boxes scroll their highlighted row into view; jsdom has no such method.
Element.prototype.scrollIntoView = vi.fn();

const T = stayRegisterIo.import;

const row = (rowNumber: number, over: Partial<ImportPreviewRow> = {}): ImportPreviewRow => ({
  rowNumber,
  entry: { decisionNumber: `${rowNumber}/QD`, decisionDate: '2026-03-10', content: `Noi dung ${rowNumber}` },
  accused: null,
  errors: [],
  warnings: [],
  duplicate: null,
  mergedInto: null,
  mergedRows: [],
  ...over,
});

const ACTIVE_DUPLICATE = {
  kind: 'ACTIVE' as const,
  choices: ['SKIP', 'UPDATE'] as ('SKIP' | 'UPDATE' | 'CREATE')[],
  entry: {
    id: 'e-1',
    code: 'TDC-2026-0001',
    status: 'ACTIVE',
    decisionNumber: '3/QD',
    decisionDate: '2026-03-10',
    content: 'x',
    updatedAt: '2026-12-10T01:00:00.000Z',
  },
};
const ENDED_DUPLICATE = {
  kind: 'ENDED' as const,
  choices: ['SKIP', 'CREATE'] as ('SKIP' | 'UPDATE' | 'CREATE')[],
  entry: { ...ACTIVE_DUPLICATE.entry, id: 'e-2', code: 'TDC-2025-0009', status: 'ENDED' },
};

const preview = (rows: ImportPreviewRow[], over: Partial<ImportPreview> = {}): ImportPreview => ({
  previewId: 'pv-1',
  expiresAt: '2026-12-14T10:30:00.000Z',
  fileName: 'so.xlsx',
  sheet: 'Vụ việc TĐC',
  register: 'SUSPENSION',
  recordKind: 'INCIDENT',
  sheets: [
    { name: 'Vụ việc TĐC', register: 'SUSPENSION', recordKind: 'INCIDENT', permitted: true },
    { name: 'Vụ án TĐC', register: 'SUSPENSION', recordKind: 'CASE', permitted: true },
    { name: 'Vụ án ĐC', register: 'DISCONTINUATION', recordKind: 'CASE', permitted: false },
  ],
  columns: [],
  labels: {},
  rows,
  totals: {
    rows: rows.length,
    blockedRows: rows.filter((r) => r.errors.length > 0).length,
    errors: rows.reduce((n, r) => n + r.errors.length, 0),
    warnings: rows.reduce((n, r) => n + r.warnings.length, 0),
    duplicates: rows.filter((r) => r.duplicate).length,
  },
  canConfirm: rows.every((r) => r.errors.length === 0),
  ...over,
});

const refusal = (status: number, code: string) =>
  Object.assign(new Error(code), {
    isAxiosError: true,
    response: { status, data: { success: false, error: { code, message: code, details: [] } } },
  });

const xlsx = (name = 'so.xlsx', size = 100) =>
  new File([new Uint8Array(size)], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

function renderDialog(register?: 'SUSPENSION' | 'DISCONTINUATION') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = vi.fn();
  const onImported = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <ImportDialog onClose={onClose} onImported={onImported} register={register} />
    </QueryClientProvider>,
  );
  return { onClose, onImported };
}

async function previewOf(read: ImportPreview, file = xlsx()) {
  vi.mocked(api.post).mockResolvedValueOnce({ data: read });
  fireEvent.change(screen.getByTestId('stay-import-file'), { target: { files: [file] } });
  fireEvent.click(screen.getByTestId('stay-import-preview'));
  await screen.findByTestId('stay-import-step-preview');
}

describe('ImportDialog (S-05)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('step 1: nothing is previewed without a file; a file that is not .xlsx or is over 5 MB is refused before it is sent', () => {
    renderDialog();
    expect(screen.getByTestId('stay-import-preview')).toBeDisabled();

    fireEvent.change(screen.getByTestId('stay-import-file'), { target: { files: [xlsx('so.csv')] } });
    expect(screen.getByTestId('stay-import-error')).toHaveTextContent(T.fileNotXlsx);
    expect(screen.getByTestId('stay-import-preview')).toBeDisabled();

    fireEvent.change(screen.getByTestId('stay-import-file'), { target: { files: [xlsx('so.xlsx', 5 * 1024 * 1024 + 1)] } });
    expect(screen.getByTestId('stay-import-error')).toHaveTextContent(T.fileTooLarge);
    expect(screen.getByTestId('stay-import-preview')).toBeDisabled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('step 1: the template comes by a blob request, not by a bare link', async () => {
    const blob = { data: new Blob(['x']), headers: {} };
    vi.mocked(api.get).mockResolvedValueOnce(blob);
    renderDialog();
    fireEvent.click(screen.getByTestId('stay-import-template'));

    await waitFor(() => expect(triggerDownload).toHaveBeenCalledWith(blob, expect.stringMatching(/\.xlsx$/)));
    expect(api.get).toHaveBeenCalledWith('/stay-register/import/template', { responseType: 'blob' });
  });

  it('sends the file with the sheet chosen, and the preview shows every row', async () => {
    renderDialog();
    await userEvent.click(screen.getByTestId('stay-import-sheet-trigger'));
    await userEvent.click(screen.getByTestId('stay-import-sheet-option-Vụ án TĐC'));
    await previewOf(preview([row(2), row(3)]));

    const [url, body] = vi.mocked(api.post).mock.calls[0] as [string, FormData];
    expect(url).toBe('/stay-register/import/preview');
    expect(body.get('sheet')).toBe('Vụ án TĐC');
    expect((body.get('file') as File).name).toBe('so.xlsx');
    expect(screen.getByTestId('stay-import-summary')).toHaveTextContent(T.summary(2, 0, 0, 0));
    expect(within(screen.getByTestId('stay-import-row-2')).getByText(T.rowOk)).toBeInTheDocument();
    expect(screen.getByTestId('stay-import-confirm')).toHaveTextContent(T.confirm(2));
    expect(screen.getByTestId('stay-import-confirm')).toBeEnabled();
  });

  it('a blocked row is red with the sentence of its code and its cell; the confirmation is disabled and says why', async () => {
    renderDialog();
    await previewOf(
      preview([
        row(2),
        row(3, { errors: [{ code: 'STAY_IMPORT_CRIME_UNKNOWN', column: 'crime', cell: 'J3', received: '999' }] }),
      ]),
    );

    const blocked = screen.getByTestId('stay-import-row-3');
    expect(blocked).toHaveClass('bg-red-50');
    expect(within(blocked).getByTestId('stay-import-issue-error')).toHaveTextContent(
      `${T.cellOf('J3')}: ${L.importErrors.STAY_IMPORT_CRIME_UNKNOWN}`,
    );
    expect(screen.getByTestId('stay-import-confirm')).toBeDisabled();
    expect(screen.getByTestId('stay-import-why')).toHaveTextContent(T.whyDisabled.blocked(1));
    expect(screen.getByTestId('stay-import-confirm')).toHaveAttribute('aria-describedby', 'stay-import-why');
  });

  it('a finding names the column of the sheet and the values it is about (SPEC AC-58, L4)', async () => {
    renderDialog();
    const issue = (code: string, column: string, cell: string, more: Record<string, unknown> = {}) => ({
      code,
      column,
      cell,
      ...more,
    });
    await previewOf(
      preview(
        [
          row(2, {
            limitation: { endsOn: '2028-03-08', mode: 'BY_OCCURRENCE', inFile: '2030-03-08' },
            warnings: [issue('STAY_IMPORT_LIMITATION_DIFFERS', 'limitation', 'M2', { inFile: '2030-03-08', computed: '2028-03-08' })],
          }),
          row(3, {
            errors: [
              issue('STAY_IMPORT_OFFICER_AMBIGUOUS', 'officer', 'P3', {
                accounts: [
                  { id: 'u1', username: 'an.1', fullName: 'Nguyễn Văn An' },
                  { id: 'u2', username: 'an.2', fullName: 'Nguyễn Văn An' },
                ],
              }),
            ],
          }),
        ],
        { columns: [{ key: 'officer', letter: 'P', header: 'Cán bộ thụ lý', required: false, kind: 'TEXT', fields: [] }] },
      ),
    );

    const warned = within(screen.getByTestId('stay-import-row-2'));
    expect(warned.getByTestId('stay-import-issue-warning')).toHaveTextContent('Tệp ghi 08/03/2030, hệ thống tính 08/03/2028.');
    expect(warned.getByText(T.limitationOf('08/03/2028'))).toBeInTheDocument();
    expect(warned.getByText('10/03/2026')).toBeInTheDocument();
    const blocked = within(screen.getByTestId('stay-import-row-3')).getByTestId('stay-import-issue-error');
    expect(blocked).toHaveTextContent(`${T.cellOf('P3')} (Cán bộ thụ lý): ${L.importErrors.STAY_IMPORT_OFFICER_AMBIGUOUS}`);
    expect(blocked).toHaveTextContent('Nguyễn Văn An (an.1), Nguyễn Văn An (an.2)');
  });

  it('a duplicate of an ended entry says its status, and "create" says it makes another one (SPEC L4 step 3)', async () => {
    renderDialog();
    await previewOf(
      preview([row(3, { duplicate: { ...ENDED_DUPLICATE, entry: { ...ENDED_DUPLICATE.entry, status: 'RESTORED' } } })]),
    );

    const ended = screen.getByTestId('stay-import-row-3');
    expect(ended).toHaveTextContent('Đã phục hồi');
    expect(ended).toHaveTextContent(T.createAnother);
  });

  it('a file whose rows are all skipped can still be confirmed, and writes nothing (SPEC L4 steps 3-5)', async () => {
    renderDialog();
    await previewOf(preview([row(3, { duplicate: { kind: 'OUT_OF_REACH', choices: ['SKIP'] } })]));
    expect(screen.getByTestId('stay-import-row-3')).toHaveTextContent('trùng với một bản ghi anh/chị không xem được');
    // Skipping is the only choice there is, so it is made already.
    expect(screen.getByTestId('stay-import-choice-3-SKIP')).toBeChecked();
    expect(screen.getByTestId('stay-import-confirm')).toBeEnabled();
  });

  it('the error file is made from the file sent again with the token of the preview, and downloaded as a blob', async () => {
    renderDialog();
    await previewOf(
      preview([row(2, { errors: [{ code: 'STAY_IMPORT_REQUIRED_CELL_EMPTY', column: 'content', cell: 'F2' }] })]),
      xlsx('loi.xlsx'),
    );
    const blob = { data: new Blob(['x']), headers: {} };
    vi.mocked(api.post).mockResolvedValueOnce(blob);

    fireEvent.click(screen.getByTestId('stay-import-error-file'));

    await waitFor(() => expect(triggerDownload).toHaveBeenCalledWith(blob, T.errorFileName));
    const [url, body, options] = vi.mocked(api.post).mock.calls[1] as [string, FormData, { responseType: string }];
    expect(url).toBe('/stay-register/import/preview/pv-1/errors');
    expect((body.get('file') as File).name).toBe('loi.xlsx');
    expect(options.responseType).toBe('blob');
  });

  it('a warning is yellow and the row can still be imported', async () => {
    renderDialog();
    await previewOf(
      preview([row(2, { warnings: [{ code: 'STAY_IMPORT_DECISION_NUMBER_MISSING', column: 'decisionNumber', cell: 'C2' }] })]),
    );

    expect(screen.getByTestId('stay-import-row-2')).toHaveClass('bg-amber-50');
    expect(screen.getByTestId('stay-import-issue-warning')).toHaveTextContent(L.importErrors.STAY_IMPORT_DECISION_NUMBER_MISSING);
    expect(screen.getByTestId('stay-import-confirm')).toBeEnabled();
  });

  it('a row the register has is orange with the entry it duplicates; the confirmation waits for a choice of every such row', async () => {
    renderDialog();
    await previewOf(preview([row(2, { duplicate: ACTIVE_DUPLICATE }), row(3, { duplicate: ENDED_DUPLICATE }), row(4)]));

    const active = screen.getByTestId('stay-import-row-2');
    expect(active).toHaveClass('bg-orange-50');
    expect(within(active).getByTestId('stay-import-issue-duplicate')).toHaveTextContent(
      T.duplicate.ACTIVE('TDC-2026-0001', '3/QD', '10/03/2026'),
    );
    // Each kind offers its own choices (AC-61): an active entry is skipped or updated, an ended one skipped or created again.
    expect(screen.getByTestId('stay-import-choice-2-UPDATE')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-import-choice-2-CREATE')).toBeNull();
    expect(screen.getByTestId('stay-import-choice-3-CREATE')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-import-choice-3-UPDATE')).toBeNull();

    expect(screen.getByTestId('stay-import-confirm')).toBeDisabled();
    expect(screen.getByTestId('stay-import-why')).toHaveTextContent(T.whyDisabled.unchosen(2));

    fireEvent.click(screen.getByTestId('stay-import-choice-2-UPDATE'));
    expect(screen.getByTestId('stay-import-why')).toHaveTextContent(T.whyDisabled.unchosen(1));
    fireEvent.click(screen.getByTestId('stay-import-choice-3-CREATE'));

    expect(screen.queryByTestId('stay-import-why')).toBeNull();
    expect(screen.getByTestId('stay-import-confirm')).toBeEnabled();
    expect(screen.getByTestId('stay-import-confirm')).toHaveTextContent(T.confirm(3));
  });

  it('"Áp cho mọi dòng trùng" gives one choice to every row that offers it, and the rows that do not keep waiting', async () => {
    renderDialog();
    await previewOf(preview([row(2, { duplicate: ACTIVE_DUPLICATE }), row(3, { duplicate: ENDED_DUPLICATE })]));

    fireEvent.click(screen.getByTestId('stay-import-apply-UPDATE'));
    expect(screen.getByTestId('stay-import-choice-2-UPDATE')).toBeChecked();
    expect(screen.getByTestId('stay-import-why')).toHaveTextContent(T.whyDisabled.unchosen(1));

    fireEvent.click(screen.getByTestId('stay-import-apply-SKIP'));
    expect(screen.getByTestId('stay-import-choice-2-SKIP')).toBeChecked();
    expect(screen.getByTestId('stay-import-choice-3-SKIP')).toBeChecked();
    // Every duplicate has a choice and nothing blocks: the confirmation is enabled and answers "bỏ qua C" (SPEC L4 steps 4-5).
    expect(screen.getByTestId('stay-import-confirm')).toBeEnabled();
    expect(screen.queryByTestId('stay-import-why')).not.toBeInTheDocument();
  });

  it('a duplicate outside the reach says nothing of the entry and is skipped, the only thing it can be', async () => {
    renderDialog();
    await previewOf(preview([row(2, { duplicate: { kind: 'OUT_OF_REACH', choices: ['SKIP'] } }), row(3)]));

    expect(within(screen.getByTestId('stay-import-row-2')).getByTestId('stay-import-issue-duplicate')).toHaveTextContent(
      T.duplicate.OUT_OF_REACH,
    );
    expect(screen.getByTestId('stay-import-choice-2-SKIP')).toBeChecked();
    expect(screen.getByTestId('stay-import-confirm')).toBeEnabled();
    expect(screen.getByTestId('stay-import-confirm')).toHaveTextContent(T.confirm(1));
  });

  it('a row that joins the record of an earlier row is told with it, and is not counted again', async () => {
    renderDialog();
    await previewOf(preview([row(2, { mergedRows: [3] }), row(3, { mergedInto: 2 })]));

    expect(screen.getByTestId('stay-import-row-3')).toHaveTextContent(T.joinsRow(2));
    expect(screen.getByTestId('stay-import-confirm')).toHaveTextContent(T.confirm(1));
  });

  it('confirms with the choices, tells the three numbers and opens the list on the batch', async () => {
    const { onImported } = renderDialog();
    await previewOf(preview([row(2, { duplicate: ACTIVE_DUPLICATE }), row(3)]));
    fireEvent.click(screen.getByTestId('stay-import-choice-2-UPDATE'));
    const result = { batchId: 'b-1', register: 'SUSPENSION', recordKind: 'INCIDENT', added: 1, updated: 1, skipped: 0 };
    vi.mocked(api.post).mockResolvedValueOnce({ data: result });

    fireEvent.click(screen.getByTestId('stay-import-confirm'));

    await screen.findByTestId('stay-import-done');
    expect(api.post).toHaveBeenLastCalledWith('/stay-register/import/confirm', {
      previewId: 'pv-1',
      choices: [{ rowNumber: 2, choice: 'UPDATE' }],
    });
    expect(screen.getByTestId('stay-import-done')).toHaveTextContent(T.done(1, 1, 0));
    fireEvent.click(screen.getByTestId('stay-import-show-batch'));
    expect(onImported).toHaveBeenCalledWith(result);
  });

  it('a preview that has expired sends the person back to the file with the sentence of the code', async () => {
    renderDialog();
    await previewOf(preview([row(2)]));
    vi.mocked(api.post).mockRejectedValueOnce(refusal(409, 'STAY_IMPORT_PREVIEW_EXPIRED'));

    fireEvent.click(screen.getByTestId('stay-import-confirm'));

    await screen.findByTestId('stay-import-step-file');
    expect(screen.getByTestId('stay-import-error')).toHaveTextContent(L.importErrors.STAY_IMPORT_PREVIEW_EXPIRED);
    expect(screen.getByTestId('stay-import-preview')).toBeDisabled();
  });

  it('a row the register refuses when it is written keeps the preview on screen and says the code, so the file can be fixed', async () => {
    renderDialog();
    await previewOf(preview([row(2)]));
    vi.mocked(api.post).mockRejectedValueOnce(refusal(409, 'STAY_IMPORT_ROW_REFUSED'));

    fireEvent.click(screen.getByTestId('stay-import-confirm'));

    await waitFor(() => expect(screen.getByTestId('stay-import-error')).toHaveTextContent(L.importErrors.STAY_IMPORT_ROW_REFUSED));
    expect(screen.getByTestId('stay-import-step-preview')).toBeInTheDocument();
    expect(screen.getByTestId('stay-import-confirm')).toBeEnabled();
  });

  it('a file the server refuses (macro) is told by its code, in the first step', async () => {
    renderDialog();
    vi.mocked(api.post).mockRejectedValueOnce(refusal(400, 'STAY_IMPORT_FILE_HAS_MACRO'));
    fireEvent.change(screen.getByTestId('stay-import-file'), { target: { files: [xlsx()] } });
    fireEvent.click(screen.getByTestId('stay-import-preview'));

    await waitFor(() => expect(screen.getByTestId('stay-import-error')).toHaveTextContent(L.importErrors.STAY_IMPORT_FILE_HAS_MACRO));
    expect(screen.getByTestId('stay-import-step-file')).toBeInTheDocument();
  });

  it('changing the sheet in the preview reads the same file again with the other sheet', async () => {
    renderDialog();
    await previewOf(preview([row(2)]));
    vi.mocked(api.post).mockResolvedValueOnce({ data: preview([row(5)], { sheet: 'Vụ án TĐC' }) });

    await userEvent.click(screen.getByTestId('stay-import-sheet-trigger'));
    await userEvent.click(screen.getByTestId('stay-import-sheet-option-Vụ án TĐC'));

    await screen.findByTestId('stay-import-row-5');
    const body = vi.mocked(api.post).mock.calls[1][1] as FormData;
    expect(body.get('sheet')).toBe('Vụ án TĐC');
  });

  it('a header that is not the template\'s names each wrong cell, what it says and what the template says', async () => {
    renderDialog();
    const cell = (address: string, expected: string, found: string) => ({ address, expected, found });
    const details = [
      cell('D4', 'Nội dung nguồn tin', 'Nội dung khác'),
      cell('E4', 'Ngày xảy ra', ''),
      ...['F4', 'G4', 'H4', 'I4', 'J4'].map((address) => cell(address, 'x', 'y')),
    ];
    const error = refusal(400, 'STAY_IMPORT_HEADER_MISMATCH');
    Object.assign(error.response.data.error, { details });
    vi.mocked(api.post).mockRejectedValueOnce(error);
    fireEvent.change(screen.getByTestId('stay-import-file'), { target: { files: [xlsx()] } });
    fireEvent.click(screen.getByTestId('stay-import-preview'));

    const said = await screen.findByTestId('stay-import-error');
    expect(said).toHaveTextContent(L.importErrors.STAY_IMPORT_HEADER_MISMATCH);
    expect(said).toHaveTextContent('Ô D4: tiêu đề đúng là “Nội dung nguồn tin”, tệp đang ghi “Nội dung khác”');
    expect(said).toHaveTextContent('Ô E4: tiêu đề đúng là “Ngày xảy ra”, tệp đang để trống');
    // A sheet that is not the template at all does not fill the box with every cell.
    expect(said).toHaveTextContent('và còn 2 ô khác');
    expect(said.textContent).not.toContain('J4');
  });

  it('every cell read from a row can be opened: decisions split, records by name, days as written here (AC-57)', async () => {
    renderDialog();
    const column = (
      key: string,
      header: string,
      kind: ImportColumn['kind'],
      fields: ImportColumn['fields'],
      more: Partial<ImportColumn> = {},
    ): ImportColumn => ({ key, letter: 'A', header, required: false, kind, fields, ...more });
    const entry = (field: string) => ({ on: 'ENTRY' as const, field });
    const accused = (field: string) => ({ on: 'ACCUSED' as const, field });
    await previewOf(
      preview(
        [
          row(6, {
            entry: {
              crimeId: 'c-142',
              severity: 'IT_NGHIEM_TRONG',
              assignmentDecisionNumber: '149',
              assignmentDecisionDate: '2018-03-08',
              assignedTeamId: 't-1',
              custodyOfficerId: null,
              custodyOfficerName: 'Trần Thanh Tùng',
              note: '2020-01-01',
              fileStatusId: null,
            },
            accused: { prosecutionDecisionNumber: '47', prosecutionDecisionDate: '2000-01-11', birthYear: 1968 },
          }),
        ],
        {
          labels: { 'c-142': '142 – Tội A', 't-1': 'Tổ công tác Số 1' },
          columns: [
            column('crimeArticle', 'Tội danh', 'CODE', [entry('crimeId')], { lookup: true }),
            column('severity', 'Phân loại tội phạm', 'SEVERITY', [entry('severity')]),
            column('assignmentDecisionNumber', 'Số', 'CODE', [entry('assignmentDecisionNumber')], { group: 'Phân công' }),
            column('assignmentDecisionDate', 'Ngày', 'DATE', [entry('assignmentDecisionDate')], { group: 'Phân công' }),
            column('accusedProsecutionDecision', 'Khởi tố bị can', 'NUMBER_AND_DATE', [
              accused('prosecutionDecisionNumber'),
              accused('prosecutionDecisionDate'),
            ]),
            column('accusedBirthYear', 'Năm sinh', 'YEAR', [accused('birthYear')]),
            column('custodyTeam', 'Đơn vị lưu giữ', 'TEXT', [entry('assignedTeamId')], { lookup: true }),
            column('custodyOfficer', 'Cán bộ', 'TEXT', [entry('custodyOfficerId'), entry('custodyOfficerName')], {
              lookup: true,
            }),
            column('note', 'Ghi chú', 'TEXT', [entry('note')]),
            column('fileStatus', 'Tình trạng hồ sơ', 'TEXT', [entry('fileStatusId')], { lookup: true }),
          ],
        },
      ),
    );

    const more = screen.getByTestId('stay-import-more-6');
    expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('stay-import-cells-6')).toBeNull();
    fireEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');

    const cells = screen.getByTestId('stay-import-cells-6');
    const shown = [...cells.querySelectorAll('dt')].map((dt) => `${dt.textContent}: ${dt.nextElementSibling?.textContent}`);
    expect(shown).toEqual([
      'Tội danh: 142 – Tội A',
      'Phân loại tội phạm: Ít nghiêm trọng',
      'Phân công – Số: 149',
      'Phân công – Ngày: 08/03/2018',
      'Khởi tố bị can: 47 · 11/01/2000',
      'Năm sinh: 1968',
      'Đơn vị lưu giữ: Tổ công tác Số 1',
      'Cán bộ: Trần Thanh Tùng',
      // Free text stays as written; an empty cell is not listed.
      'Ghi chú: 2020-01-01',
    ]);
  });

  it('says which of the two dates of the combined cell is which, also when the cell held only one', async () => {
    renderDialog();
    const header = 'Ngày tiếp nhận nguồn tin/ Ngày xảy ra';
    const combined: ImportColumn = {
      key: 'occurredOn',
      letter: 'E',
      header,
      required: false,
      kind: 'RECEIVED_AND_OCCURRED',
      fields: [
        { on: 'ENTRY', field: 'receivedOn' },
        { on: 'ENTRY', field: 'occurredOn' },
      ],
    };
    await previewOf(
      preview(
        [row(5, { entry: { receivedOn: '2026-03-01', occurredOn: '2026-02-15' } }), row(6, { entry: { occurredOn: '2026-02-15' } })],
        { columns: [combined] },
      ),
    );

    const shown = (line: number) => {
      fireEvent.click(screen.getByTestId(`stay-import-more-${line}`));
      return screen.getByTestId(`stay-import-cells-${line}`).querySelector('dd')?.textContent;
    };
    expect(shown(5)).toBe('Ngày tiếp nhận: 01/03/2026 · Ngày xảy ra: 15/02/2026');
    expect(shown(6)).toBe('Ngày xảy ra: 15/02/2026');
  });

  it('shows, for each row to be updated, the cells that will change, old to new, before the confirmation (BR-15, AC-61)', async () => {
    renderDialog();
    const update = {
      cells: [
        { field: 'occurredOn', from: '2024-02-10', to: '2011-02-02' },
        { field: 'limitationEndsOn', from: '2027-02-10', to: '2021-02-02', ranOut: true },
        { field: 'severity', from: null, to: 'NGHIEM_TRONG' },
        { field: 'custodyOfficerName', from: null, to: 'Trần Thị Hoa' },
        { field: 'content', from: null, to: null, hidden: true },
      ],
      accused: ['Lê Văn C'],
    };
    await previewOf(
      preview([
        row(5, { duplicate: { ...ACTIVE_DUPLICATE, update } }),
        row(6, { duplicate: { ...ACTIVE_DUPLICATE, update: { cells: [], accused: [] } } }),
      ]),
    );
    // Nothing is listed for a row that will not be updated.
    expect(screen.queryByTestId('stay-import-changes-5')).toBeNull();
    fireEvent.click(screen.getByTestId('stay-import-choice-5-SKIP'));
    expect(screen.queryByTestId('stay-import-changes-5')).toBeNull();

    fireEvent.click(screen.getByTestId('stay-import-apply-UPDATE'));

    const changes = screen.getByTestId('stay-import-changes-5');
    expect([...changes.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      `Ngày xảy ra: 10/02/2024 → 02/02/2011`,
      `Ngày hết thời hiệu: 10/02/2027 → 02/02/2021 ${T.update.ranOut}`,
      `Phân loại: ${T.update.blank} → Nghiêm trọng`,
      `Cán bộ quản lý (ghi bằng tên): ${T.update.blank} → Trần Thị Hoa`,
      `Nội dung: ${T.update.hidden}`,
      T.update.accused('Lê Văn C'),
    ]);
    expect(screen.getByTestId('stay-import-changes-6')).toHaveTextContent(T.update.nothing);
    // Said once above the rows too: a list of 300 rows hides row 205.
    expect(screen.getByTestId('stay-import-update-summary')).toHaveTextContent(T.update.summary(1, '5'));
  });

  it('says at the top why blocked rows stop the confirmation, offers the error file there, and the button looks disabled', async () => {
    renderDialog();
    await previewOf(
      preview([row(3, { errors: [{ code: 'STAY_IMPORT_CRIME_UNKNOWN', column: 'crime', cell: 'J3' }] })]),
    );

    const top = screen.getByTestId('stay-import-blocked');
    expect(top).toHaveTextContent(T.blockedHint(1));
    expect(within(top).getByTestId('stay-import-error-file')).toBeEnabled();
    const table = screen.getByTestId('stay-import-table');
    expect(top.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('stay-import-confirm')).toHaveClass('disabled:opacity-50', 'disabled:cursor-not-allowed');
  });

  it('offers "for every duplicate row" only the choices some row has', async () => {
    renderDialog();
    await previewOf(preview([row(5, { duplicate: ACTIVE_DUPLICATE })]));

    expect(screen.getByTestId('stay-import-apply-SKIP')).toBeInTheDocument();
    expect(screen.getByTestId('stay-import-apply-UPDATE')).toBeInTheDocument();
    expect(screen.queryByTestId('stay-import-apply-CREATE')).toBeNull();
  });

  it('asks before closing a preview, and keeps it when the person says no', async () => {
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onClose } = renderDialog();
    await previewOf(preview([row(2)]));

    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    fireEvent.click(screen.getByTestId('stay-import-cancel'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(asked).toHaveBeenCalledTimes(3);
    expect(asked).toHaveBeenCalledWith(T.discardConfirm);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('stay-import-step-preview')).toBeInTheDocument();

    asked.mockReturnValue(true);
    fireEvent.click(screen.getByTestId('stay-import-cancel'));
    expect(onClose).toHaveBeenCalledTimes(1);
    asked.mockRestore();
  });

  it('closes without asking when there is no preview to lose', () => {
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onClose } = renderDialog();
    fireEvent.click(screen.getByTestId('stay-import-cancel'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(asked).not.toHaveBeenCalled();
    asked.mockRestore();
  });

  describe('opened from the discontinuation register (S-03, AC-56)', () => {
    it('has the sheet "Vụ án ĐC" chosen already, and sends it with the file', async () => {
      renderDialog('DISCONTINUATION');
      expect(screen.getByTestId('stay-import-sheet-trigger')).toHaveTextContent('Vụ án ĐC');
      await previewOf(preview([row(2)], { sheet: 'Vụ án ĐC', register: 'DISCONTINUATION', recordKind: 'CASE' }));

      const body = vi.mocked(api.post).mock.calls[0][1] as FormData;
      expect(body.get('sheet')).toBe('Vụ án ĐC');
    });

    it('offers no sheet of the suspension register, and tells the server which register it is for (AC-94)', async () => {
      renderDialog('DISCONTINUATION');
      await userEvent.click(screen.getByTestId('stay-import-sheet-trigger'));
      expect(screen.getByTestId('stay-import-sheet-option-Vụ án ĐC')).toBeInTheDocument();
      expect(screen.queryByTestId('stay-import-sheet-option-Vụ án TĐC')).toBeNull();
      expect(screen.queryByTestId('stay-import-sheet-option-Vụ việc TĐC')).toBeNull();
      await userEvent.keyboard('{Escape}');
      await previewOf(preview([row(2)], { sheet: 'Vụ án ĐC', register: 'DISCONTINUATION', recordKind: 'CASE' }));

      const body = vi.mocked(api.post).mock.calls[0][1] as FormData;
      expect(body.get('register')).toBe('DISCONTINUATION');
    });

    it('the suspension register leaves the sheet to the server, as before', async () => {
      renderDialog('SUSPENSION');
      await previewOf(preview([row(2)]));

      const body = vi.mocked(api.post).mock.calls[0][1] as FormData;
      expect(body.get('sheet')).toBeNull();
      expect(body.get('register')).toBeNull();
    });
  });
});
