import { StayRecordKind, StayRegisterKind } from '@prisma/client';
import { previewUpdate, type UpdateTarget } from './stay-import.update';
import { readRow, type References } from './stay-import.row';
import { STAY_IMPORT_ISSUE } from './stay-import.codes';
import { columnsOf, sheetLayoutNamed, type ColumnKey } from './sheet-layout';

/**
 * What "Cập nhật" of a duplicate row will change, old → new, said by the preview before anything is written (BR-15,
 * AC-61: only the cells the file fills are written, nothing is cleared, the key cells never change, the accused missing
 * are added), and the warning of a row whose limitation has already run out. Expected values come from BR-08 (10 years
 * for "nghiêm trọng", keeping day and month) and BR-15.
 */
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const TODAY = new Date('2026-12-15T03:00:00.000Z');
const YEARS = {
  IT_NGHIEM_TRONG: 5,
  NGHIEM_TRONG: 10,
  RAT_NGHIEM_TRONG: 15,
  DAC_BIET_NGHIEM_TRONG: 20,
};

const stored = (over: Partial<UpdateTarget> = {}): UpdateTarget => ({
  crimeId: 'crime-173',
  crimeAbbreviation: 'TCTS',
  content: 'Mất xe máy',
  receivedOn: null,
  occurredOn: day('2017-02-10'),
  severity: 'NGHIEM_TRONG',
  assignmentDecisionNumber: null,
  assignmentDecisionDate: null,
  prosecutionDecisionNumber: null,
  prosecutionDecisionDate: null,
  decisionNumber: '47/QĐ',
  decisionDate: day('2026-03-10'),
  reasonCodes: [],
  legalBasisClause: null,
  legalBasisContent: 'chờ giám định',
  fileStatusId: null,
  resolutionResultId: null,
  assignedTeamId: 'team-1',
  custodyOfficerId: null,
  custodyOfficerName: null,
  note: 'ghi chú cũ',
  limitationEndsOn: day('2027-02-10'),
  limitationMode: 'BY_OCCURRENCE',
  accused: [{ fullName: 'Nguyễn Văn A', birthYear: 1990 }],
  ...over,
});

const changes = (
  row: Record<string, string | null>,
  over: {
    stored?: Partial<UpdateTarget>;
    hidden?: string[];
    governed?: boolean;
    accused?: Record<string, string | number | null>[];
  } = {},
) =>
  previewUpdate({
    stored: stored(over.stored),
    row,
    accused: over.accused ?? [],
    governed: over.governed ?? false,
    hides: (cell) => (over.hidden ?? []).includes(cell),
    named: (field, value) => `${field}:${value}`,
    years: YEARS,
    today: TODAY,
  });

describe('previewUpdate: what "Cập nhật" will change on the entry', () => {
  it('lists the cells the row changes, old and new, and the limitation they move', () => {
    const update = changes({
      occurredOn: '2011-02-02',
      content: 'Mất xe máy',
      note: null,
      crimeId: 'crime-174',
      // The cells that make it a duplicate are never written.
      decisionNumber: '47/qđ',
      decisionDate: '2026-03-10',
      assignedTeamId: 'team-1',
    });

    expect(update).toEqual({
      cells: [
        {
          field: 'crimeId',
          from: 'crimeId:crime-173',
          to: 'crimeId:crime-174',
        },
        { field: 'occurredOn', from: '2017-02-10', to: '2011-02-02' },
        {
          field: 'limitationEndsOn',
          from: '2027-02-10',
          to: '2021-02-02',
          ranOut: true,
        },
      ],
      accused: [],
    });
  });

  it('writes nothing for an empty cell of the file, and nothing when nothing differs', () => {
    expect(
      changes({ occurredOn: '2017-02-10', note: null, receivedOn: null }),
    ).toEqual({ cells: [], accused: [] });
  });

  it('keeps a limitation set by hand', () => {
    expect(
      changes(
        { occurredOn: '2011-02-02' },
        { stored: { limitationMode: 'MANUAL' } },
      ).cells.map((c) => c.field),
    ).toEqual(['occurredOn']);
  });

  it('names a typed officer who has no account beside the one stored', () => {
    expect(
      changes({ custodyOfficerName: 'Trần Thị Hoa', custodyOfficerId: null })
        .cells,
    ).toEqual([
      { field: 'custodyOfficerName', from: null, to: 'Trần Thị Hoa' },
    ]);
  });

  it('adds only the accused the entry lacks (name without accents and year of birth)', () => {
    expect(
      changes(
        {},
        {
          accused: [
            { fullName: 'nguyen van a', birthYear: 1990 },
            { fullName: 'Lê Văn C', birthYear: 1985 },
          ],
        },
      ).accused,
    ).toEqual(['Lê Văn C']);
  });

  it('tells no value of a cell the person may not read, nor whether it differs', () => {
    const update = changes(
      { content: 'Mất xe máy', occurredOn: '2011-02-02' },
      { hidden: ['content', 'limitationEndsOn'] },
    );

    expect(update.cells).toEqual([
      { field: 'content', from: null, to: null, hidden: true },
      { field: 'occurredOn', from: '2017-02-10', to: '2011-02-02' },
    ]);
  });

  it('leaves out the cells a case under legal governance keeps (BR-20)', () => {
    expect(
      changes(
        { legalBasisContent: 'căn cứ khác', note: 'ghi chú mới' },
        { governed: true },
      ).cells.map((c) => c.field),
    ).toEqual(['note']);
  });
});

describe('a row whose limitation has already run out is warned, never blocked', () => {
  const layout = sheetLayoutNamed('Vụ việc TĐC')!;
  const refs = {
    limitationYears: YEARS,
    crimeByCode: new Map([['D173', 'crime-173']]),
    crimesByArticle: new Map(),
    teams: { find: () => [{ id: 'team-1', name: 'Tổ 1' }] },
    labels: new Map(),
  } as unknown as References;
  const read = (occurredOn: string) =>
    readRow(
      {
        rowNumber: 5,
        cells: {
          crimeArticle: '173',
          content: 'x',
          severity: 'NT',
          occurredOn,
          decisionNumber: '47',
          decisionDate: '10/03/2026',
          custodyTeam: 'Tổ 1',
        } as Partial<Record<ColumnKey, string>>,
      },
      {
        layout,
        columns: columnsOf(layout),
        refs,
        scope: null,
        today: TODAY,
      },
    );

  it('warns with the day it ran out', () => {
    const row = read('02/02/2011');
    expect(row.errors).toEqual([]);
    expect(row.warnings).toContainEqual(
      expect.objectContaining({
        code: STAY_IMPORT_ISSUE.LIMITATION_RAN_OUT,
        computed: '2021-02-02',
      }),
    );
  });

  it('says nothing of a limitation that still runs, its last day included', () => {
    for (const occurredOn of ['15/12/2016', '02/02/2020'])
      expect(read(occurredOn).warnings.map((w) => w.code)).not.toContain(
        STAY_IMPORT_ISSUE.LIMITATION_RAN_OUT,
      );
  });

  it('keeps to the sheets of both registers', () => {
    expect([layout.register, layout.recordKind]).toEqual([
      StayRegisterKind.SUSPENSION,
      StayRecordKind.INCIDENT,
    ]);
  });
});
