import { describe, expect, it } from 'vitest';
import { AxiosError, AxiosHeaders } from 'axios';
import { StayRecordKind, StayRegisterKind, StaySource } from '@/shared/enums/generated';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { explainStayError } from '../errors';
import {
  STAY_FORM_REQUIRED,
  changedFields,
  createSignature,
  listSearchFor,
  listSearchOf,
  stayListPrefixOf,
  duplicateOf,
  emptyStayForm,
  fieldErrorsOf,
  formFromEntry,
  handoffOf,
  isShown,
  missingRequired,
  sanityErrors,
  stayResourceOf,
  toCreateInput,
  type StayFormState,
} from '../formModel';
import type { StayEntry } from '../types';

const { INCIDENT, CASE } = StayRecordKind;
const { SUSPENSION, DISCONTINUATION } = StayRegisterKind;

function entry(over: Partial<StayEntry> = {}): StayEntry {
  return {
    id: 'e1',
    code: 'TDC-2026-00007',
    register: SUSPENSION,
    recordKind: INCIDENT,
    incidentId: null,
    caseId: null,
    source: StaySource.MANUAL,
    importBatchId: null,
    sequenceNo: 1,
    status: 'ACTIVE',
    previousStatus: null,
    previousInvestigationPhase: null,
    crimeId: 'c173',
    crimeAbbreviation: 'TCTS',
    content: 'Mất xe máy',
    receivedOn: '2026-01-05T00:00:00.000Z',
    occurredOn: null,
    severity: 'NGHIEM_TRONG',
    assignmentDecisionNumber: 'PC-1',
    assignmentDecisionDate: '2026-01-06T00:00:00.000Z',
    prosecutionDecisionNumber: null,
    prosecutionDecisionDate: null,
    decisionNumber: '22/QĐ',
    decisionDate: '2026-03-03T00:00:00.000Z',
    reasonCodes: [],
    legalBasisClause: null,
    legalBasisContent: null,
    limitationEndsOn: null,
    limitationMode: 'BY_OCCURRENCE',
    limitationAdjustReason: null,
    fileStatusId: null,
    resolutionResultId: null,
    assignedTeamId: 't1',
    custodyOfficerId: null,
    custodyOfficerName: null,
    missingInfo: false,
    missingDecision: false,
    officerUnassigned: false,
    divergesFromRecord: false,
    everLinked: false,
    expiryConfirmed: false,
    note: null,
    restoreDecisionNumber: null,
    restoreDecisionDate: null,
    restoreBasis: null,
    restoreResult: null,
    expiryDecisionNumber: null,
    expiryDecisionDate: null,
    expiryResult: null,
    expiryReason: null,
    endedAt: null,
    previousEntryId: null,
    mergedIntoId: null,
    archivedAt: null,
    archivedById: null,
    createdById: 'u1',
    createdAt: '2026-03-03T01:00:00.000Z',
    updatedAt: '2026-03-03T01:00:00.000Z',
    ...over,
  } as StayEntry;
}

function filled(over: Partial<StayFormState> = {}): StayFormState {
  return {
    ...emptyStayForm(SUSPENSION, {}),
    recordKind: INCIDENT,
    crimeId: 'c173',
    content: 'Trộm cắp xe máy tại hẻm 12',
    decisionNumber: '105/QĐ',
    decisionDate: '2026-06-02',
    assignedTeamId: 't1',
    ...over,
  };
}

function refusal(status: number, code: string, details: unknown[] = []) {
  const headers = new AxiosHeaders();
  return new AxiosError('x', 'ERR', { headers }, null, {
    status,
    statusText: '',
    headers,
    config: { headers },
    data: { error: { code, details } },
  });
}

describe('the blank form', () => {
  it('leaves the kind of record to choose in the suspension register', () => {
    const form = emptyStayForm(SUSPENSION, { assignedTeamId: 't9' });
    expect(form.recordKind).toBe('');
    expect(form.assignedTeamId).toBe('t9');
    expect(form.content).toBe('');
  });

  it('fixes the kind to a case in the discontinuation register (cases only)', () => {
    expect(emptyStayForm(DISCONTINUATION, {}).recordKind).toBe(CASE);
  });
});

describe('the six required cells (BR-27)', () => {
  it('are the kind, the article, the content, the decision number and date, the custody unit', () => {
    expect([...STAY_FORM_REQUIRED]).toEqual([
      'recordKind',
      'crimeId',
      'content',
      'decisionNumber',
      'decisionDate',
      'assignedTeamId',
    ]);
  });

  it.each(STAY_FORM_REQUIRED.map((f) => [f]))('a new entry without %s is refused naming it', (field) => {
    expect(missingRequired(filled({ [field]: '' } as Partial<StayFormState>), null)).toEqual([field]);
  });

  it('white space is blank', () => {
    expect(missingRequired(filled({ content: '   ', decisionNumber: ' ' }), null)).toEqual(['content', 'decisionNumber']);
  });

  it('a complete new entry has nothing missing', () => {
    expect(missingRequired(filled(), null)).toEqual([]);
  });

  it('an edit of a complete hand-typed entry holds every required cell but the kind (not editable)', () => {
    const start = formFromEntry(entry());
    expect(missingRequired({ ...start, note: 'x', content: '' }, { start, source: StaySource.MANUAL, missingInfo: false })).toEqual([
      'content',
    ]);
  });

  it('an edit of an Excel entry does not ask for the decision number', () => {
    const start = formFromEntry(entry({ source: StaySource.EXCEL, decisionNumber: null }));
    expect(missingRequired(start, { start, source: StaySource.EXCEL, missingInfo: false })).toEqual([]);
  });

  it('an entry flagged "Thiếu thông tin" saves when only other cells change (AC-13)', () => {
    const start = formFromEntry(entry({ source: StaySource.FROM_INCIDENT, missingInfo: true, content: null, crimeId: null }));
    const ctx = { start, source: StaySource.FROM_INCIDENT, missingInfo: true };
    expect(missingRequired({ ...start, note: 'đã đối chiếu sổ giấy' }, ctx)).toEqual([]);
    // A required cell the person changed to blank is held; the untouched blank article is not.
    expect(missingRequired({ ...start, content: '' }, ctx)).toEqual([]);
    expect(missingRequired({ ...start, decisionNumber: '' }, ctx)).toEqual(['decisionNumber']);
  });
});

describe('what the server would refuse on the dates and the number, said all at once (BR-27, AC-11)', () => {
  const today = '2026-12-15';
  const filled = (over: Partial<StayFormState> = {}): StayFormState => ({
    ...emptyStayForm(SUSPENSION, {}),
    recordKind: INCIDENT,
    crimeId: 'c1',
    content: 'Mất xe',
    decisionNumber: '12/QĐ',
    decisionDate: '2026-12-01',
    assignedTeamId: 't1',
    ...over,
  });

  it('a form that makes sense has nothing to say', () => {
    expect(sanityErrors(filled({ receivedOn: '2026-11-01', occurredOn: '2026-10-20' }), null, today)).toEqual({});
  });

  it('every wrong cell is said in one pass, not one group per save', () => {
    const wrong = sanityErrors(
      filled({
        decisionNumber: 'x'.repeat(51),
        decisionDate: '2026-12-20',
        occurredOn: '2026-12-02',
        receivedOn: '2026-12-01',
        assignmentDecisionDate: '2027-01-01',
      }),
      null,
      today,
    );
    expect(wrong).toEqual({
      decisionNumber: L.errors.STAY_DECISION_NUMBER_TOO_LONG,
      decisionDate: L.errors.STAY_DECISION_DATE_IN_FUTURE,
      occurredOn: L.errors.STAY_OCCURRED_AFTER_RECEIPT,
      assignmentDecisionDate: L.errors.STAY_DECISION_DATE_IN_FUTURE,
    });
  });

  it('a decision before the receipt is said on the decision date, and the same day is allowed', () => {
    expect(sanityErrors(filled({ receivedOn: '2026-12-02' }), null, today)).toEqual({
      decisionDate: L.errors.STAY_DECISION_DATE_BEFORE_RECEIPT,
    });
    expect(sanityErrors(filled({ receivedOn: '2026-12-01', occurredOn: '2026-12-01' }), null, today)).toEqual({});
  });

  it('the length of the number is counted as a person counts it, and spaces around it do not count', () => {
    expect(sanityErrors(filled({ decisionNumber: `  ${'đ'.repeat(50)}  ` }), null, today)).toEqual({});
    expect(sanityErrors(filled({ decisionNumber: 'đ'.repeat(51) }), null, today)).toEqual({
      decisionNumber: L.errors.STAY_DECISION_NUMBER_TOO_LONG,
    });
  });

  it('an edit is held only to the cells it changed: an old entry is not refused for what the person did not touch', () => {
    const start = filled({ decisionDate: '2026-12-20', occurredOn: '2026-12-25', receivedOn: '2026-12-10' });
    expect(sanityErrors(start, { start }, today)).toEqual({});
    expect(sanityErrors({ ...start, note: 'đã xem' }, { start }, today)).toEqual({});
    expect(sanityErrors({ ...start, decisionDate: '2026-12-30' }, { start }, today)).toEqual({
      decisionDate: L.errors.STAY_DECISION_DATE_IN_FUTURE,
    });
    // The receipt date changed: the days compared with it are judged again.
    expect(sanityErrors({ ...start, receivedOn: '2026-12-22' }, { start }, today)).toEqual({
      decisionDate: L.errors.STAY_DECISION_DATE_BEFORE_RECEIPT,
      occurredOn: L.errors.STAY_OCCURRED_AFTER_RECEIPT,
    });
  });
});

describe('what is sent', () => {
  it('a new entry: its register, kind, request key and the non-empty cells of its kind', () => {
    const form = filled({ note: 'sổ giấy quyển 3', prosecutionDecisionNumber: 'KT-1', assignmentDecisionNumber: 'PC-9' });
    expect(toCreateInput(form, SUSPENSION, { requestKey: 'k1' })).toEqual({
      register: SUSPENSION,
      recordKind: INCIDENT,
      requestKey: 'k1',
      crimeId: 'c173',
      content: 'Trộm cắp xe máy tại hẻm 12',
      decisionNumber: '105/QĐ',
      decisionDate: '2026-06-02',
      assignedTeamId: 't1',
      assignmentDecisionNumber: 'PC-9',
      note: 'sổ giấy quyển 3',
    });
  });

  it('"Vẫn lưu" adds the confirmation', () => {
    expect(toCreateInput(filled(), SUSPENSION, { requestKey: 'k1', confirmDuplicate: true }).confirmDuplicate).toBe(true);
  });

  it('a case keeps the prosecution decision and drops the assignment one', () => {
    const input = toCreateInput(filled({ recordKind: CASE, prosecutionDecisionNumber: 'KT-1', assignmentDecisionNumber: 'PC-9' }), SUSPENSION, {
      requestKey: 'k',
    });
    expect(input.prosecutionDecisionNumber).toBe('KT-1');
    expect(input).not.toHaveProperty('assignmentDecisionNumber');
  });

  it('the accused of a new entry go with it, only when there are some; a different list is a different entry', () => {
    const one = [{ fullName: 'A', birthYear: null, prosecutionDecisionNumber: null, prosecutionDecisionDate: null, stayDecisionNumber: null, stayDecisionDate: null, subjectId: null }];
    const form = filled({ recordKind: CASE });
    expect(toCreateInput(form, SUSPENSION, { requestKey: 'k', accused: one }).accused).toEqual(one);
    expect(toCreateInput(form, SUSPENSION, { requestKey: 'k', accused: [] })).not.toHaveProperty('accused');
    expect(createSignature(form, SUSPENSION, one)).not.toBe(createSignature(form, SUSPENSION));
    expect(createSignature(form, SUSPENSION, [])).toBe(createSignature(form, SUSPENSION));
  });

  it('an edit sends only the cells changed, an emptied one as null', () => {
    const start = formFromEntry(entry({ note: 'cũ' }));
    expect(changedFields(start, { ...start, note: '', content: 'Mới' })).toEqual({ note: null, content: 'Mới' });
    expect(changedFields(start, start)).toEqual({});
  });

  it('an edit never sends the cells of the other kind of record', () => {
    const start = formFromEntry(entry());
    expect(changedFields(start, { ...start, prosecutionDecisionNumber: 'KT-1' })).toEqual({});
  });
});

describe('reading an entry into the form', () => {
  it('turns days into YYYY-MM-DD and nulls into empty cells', () => {
    const form = formFromEntry(entry());
    expect(form.decisionDate).toBe('2026-03-03');
    expect(form.receivedOn).toBe('2026-01-05');
    expect(form.occurredOn).toBe('');
    expect(form.custodyOfficerId).toBe('');
    expect(form.severity).toBe('NGHIEM_TRONG');
  });
});

describe('cells by kind of record', () => {
  it('the assignment decision is an incident cell, the prosecution decision a case cell', () => {
    expect(isShown('assignmentDecisionNumber', INCIDENT)).toBe(true);
    expect(isShown('assignmentDecisionNumber', CASE)).toBe(false);
    expect(isShown('prosecutionDecisionDate', CASE)).toBe(true);
    expect(isShown('prosecutionDecisionDate', INCIDENT)).toBe(false);
    expect(isShown('content', '')).toBe(true);
  });
});

describe('the refusals of the server, next to their cells', () => {
  it('a missing required cell is said on each cell named', () => {
    const e = explainStayError(refusal(400, 'STAY_REQUIRED_FIELD_MISSING', [{ field: 'content' }, { field: 'crimeId' }]));
    expect(fieldErrorsOf(e)).toEqual({ content: L.form.required, crimeId: L.form.required });
  });

  it('a rule broken on a cell is said on that cell in words', () => {
    const e = explainStayError(refusal(400, 'STAY_DECISION_DATE_IN_FUTURE', [{ field: 'decisionDate' }]));
    expect(fieldErrorsOf(e)).toEqual({ decisionDate: L.errors.STAY_DECISION_DATE_IN_FUTURE });
  });

  it('a field the form does not show is not invented', () => {
    const e = explainStayError(refusal(400, 'STAY_BIRTH_YEAR_OUT_OF_RANGE', [{ field: 'birthYear', position: 1 }]));
    expect(fieldErrorsOf(e)).toEqual({});
  });
});

describe('the same decision already in the register (AC-17)', () => {
  it('names the entry the person may open', () => {
    const e = explainStayError(refusal(409, 'STAY_DUPLICATE_DECISION', [{ entryId: 'e9', code: 'TDC-2026-00001' }]));
    expect(duplicateOf(e)).toEqual({ entryId: 'e9', code: 'TDC-2026-00001' });
  });

  it('an entry out of the person\'s sight is not named', () => {
    const e = explainStayError(refusal(409, 'STAY_DUPLICATE_DECISION', [{ visible: false }]));
    expect(duplicateOf(e)).toEqual({ entryId: null, code: null });
  });

  it('another refusal is no duplicate', () => {
    expect(duplicateOf(explainStayError(refusal(409, 'STAY_ENTRY_CHANGED')))).toBeNull();
  });
});

describe('the permission resource of a register', () => {
  it('one resource per register', () => {
    expect(stayResourceOf(SUSPENSION)).toBe('SuspensionEntry');
    expect(stayResourceOf(DISCONTINUATION)).toBe('DiscontinuationEntry');
  });
});

describe('the handoff to the list', () => {
  it('reads what the form left', () => {
    expect(handoffOf({ stayEntrySaved: { id: 'e1', code: 'TDC-2026-00001' } })).toEqual({
      stayEntrySaved: { id: 'e1', code: 'TDC-2026-00001' },
    });
    expect(handoffOf({ stayEntryDeleted: { code: 'TDC-2026-00002' } })).toEqual({ stayEntryDeleted: { code: 'TDC-2026-00002' } });
  });

  it('ignores another screen\'s state, or none', () => {
    expect(handoffOf(null)).toEqual({});
    expect(handoffOf({ banner: 'x', stayEntrySaved: { id: 1 } })).toEqual({});
  });
});

describe('the address of the list to go back to', () => {
  it('keeps the tags and the page of the tab the list was on', () => {
    expect(listSearchFor('?stdc_loai=CASE&stdc_page=3&stdc_tk=x', CASE)).toBe('?stdc_loai=CASE&stdc_page=3&stdc_tk=x');
  });

  it('another tab: its own first page, the tags kept', () => {
    expect(listSearchFor('?stdc_page=3&stdc_tk=x', CASE)).toBe('?stdc_tk=x&stdc_loai=CASE');
  });

  it('after a save: page 1 of the entry\'s tab', () => {
    expect(listSearchFor('?stdc_loai=INCIDENT&stdc_page=4', INCIDENT, { firstPage: true })).toBe('?stdc_loai=INCIDENT');
  });

  it('no kind known: the list as it was, or the bare list', () => {
    expect(listSearchFor('', '')).toBe('');
    expect(listSearchFor('?stdc_page=2', '')).toBe('?stdc_page=2');
  });

  it('each register has its own prefix in the address', () => {
    expect(stayListPrefixOf(SUSPENSION)).toBe('stdc');
    expect(stayListPrefixOf(DISCONTINUATION)).toBe('sdc');
  });

  it('the discontinuation list keeps its own keys, has no tab, and goes to page 1 after a save', () => {
    // The suspension keys in a stored address of the other register are none of its business.
    expect(listSearchOf(DISCONTINUATION, '?sdc_page=3&sdc_tk=x', CASE)).toBe('?sdc_page=3&sdc_tk=x');
    expect(listSearchOf(DISCONTINUATION, '?sdc_page=3&sdc_tk=x', CASE, { firstPage: true })).toBe('?sdc_tk=x');
    expect(listSearchOf(DISCONTINUATION, '', CASE)).toBe('');
    // No tab is ever added: the register holds cases only.
    expect(listSearchOf(DISCONTINUATION, '?sdc_page=2', '')).toBe('?sdc_page=2');
  });

  it('the suspension list is addressed as before', () => {
    expect(listSearchOf(SUSPENSION, '?stdc_page=3&stdc_tk=x', CASE)).toBe('?stdc_tk=x&stdc_loai=CASE');
  });
});

describe('the signature of a new entry', () => {
  it('is the same for the same data, whatever the key or the confirmation', () => {
    expect(createSignature(filled(), SUSPENSION)).toBe(createSignature({ ...filled() }, SUSPENSION));
    expect(createSignature(filled(), SUSPENSION)).not.toContain('requestKey');
  });

  it('differs when a cell differs', () => {
    expect(createSignature(filled(), SUSPENSION)).not.toBe(createSignature(filled({ content: 'khác' }), SUSPENSION));
  });
});

describe('"Lý do": the reasons of a suspension, several allowed (SPEC 7.1)', () => {
  const stored = entry({ reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'] });

  it('is read from the entry, empty on a new form', () => {
    expect(formFromEntry(stored).reasonCodes).toEqual(['CHUA_CO_KET_QUA_GIAM_DINH']);
    expect(emptyStayForm(SUSPENSION, {}).reasonCodes).toEqual([]);
  });

  it('is sent by a new entry only when something is chosen', () => {
    const blankForm = { ...emptyStayForm(SUSPENSION, {}), recordKind: INCIDENT };
    expect(toCreateInput(blankForm, SUSPENSION, { requestKey: 'k' })).not.toHaveProperty('reasonCodes');
    expect(toCreateInput({ ...blankForm, reasonCodes: ['BAT_KHA_KHANG'] }, SUSPENSION, { requestKey: 'k' }).reasonCodes).toEqual([
      'BAT_KHA_KHANG',
    ]);
  });

  it('is sent by an edit only when the choice changed, an emptied one as an empty list', () => {
    const start = formFromEntry(stored);
    expect(changedFields(start, { ...start, reasonCodes: [...start.reasonCodes] })).toEqual({});
    expect(changedFields(start, { ...start, reasonCodes: ['BAT_KHA_KHANG'] })).toEqual({ reasonCodes: ['BAT_KHA_KHANG'] });
    expect(changedFields(start, { ...start, reasonCodes: [] })).toEqual({ reasonCodes: [] });
  });

  it('has no cell in the discontinuation register, which has no catalogue of reasons', () => {
    expect(isShown('reasonCodes', CASE, DISCONTINUATION)).toBe(false);
    expect(isShown('reasonCodes', CASE, SUSPENSION)).toBe(true);
    expect(isShown('reasonCodes', '', SUSPENSION)).toBe(false);
  });
});
