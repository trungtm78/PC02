/**
 * The entry form (S-02, S-04) as the screen edits it: every cell a string, '' for empty, days `YYYY-MM-DD`; and the
 * conversions to and from the wire. Pure.
 *
 * The required cells and the leniency of an edit mirror the server's rules (`backend/src/stay-register/stay-entry.rules.ts`,
 * BR-27): the screen says what is missing before anything is sent, the server still decides.
 */
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayRecordKind, StayRegisterKind, StaySource, type CapDoToiPham } from '@/shared/enums/generated';
import type { StayExplainedError } from './errors';
import type { StayAccusedInput, StayCreateInput, StayEntry, StayEntryFields } from './types';

export interface StayFormState {
  recordKind: StayRecordKind | '';
  crimeId: string;
  crimeAbbreviation: string;
  content: string;
  receivedOn: string;
  occurredOn: string;
  severity: CapDoToiPham | '';
  assignmentDecisionNumber: string;
  assignmentDecisionDate: string;
  prosecutionDecisionNumber: string;
  prosecutionDecisionDate: string;
  decisionNumber: string;
  decisionDate: string;
  reasonCodes: string[];
  legalBasisClause: string;
  legalBasisContent: string;
  fileStatusId: string;
  resolutionResultId: string;
  assignedTeamId: string;
  custodyOfficerId: string;
  note: string;
}

export type StayFormField = keyof StayFormState;
/** The cells that hold one value (typed, or chosen from a list): all but the reasons. */
export type StayTextField = Exclude<StayFormField, 'reasonCodes'>;
/** Every cell but the kind of record, which is chosen once, when the entry is created. */
type StayCell = Exclude<StayFormField, 'recordKind'>;

const CELLS: readonly StayCell[] = [
  'crimeId',
  'crimeAbbreviation',
  'content',
  'receivedOn',
  'occurredOn',
  'severity',
  'assignmentDecisionNumber',
  'assignmentDecisionDate',
  'prosecutionDecisionNumber',
  'prosecutionDecisionDate',
  'decisionNumber',
  'decisionDate',
  'reasonCodes',
  'legalBasisClause',
  'legalBasisContent',
  'fileStatusId',
  'resolutionResultId',
  'assignedTeamId',
  'custodyOfficerId',
  'note',
];

/** The cells an entry typed by hand must have (BR-27), in the order of the form. */
export const STAY_FORM_REQUIRED = [
  'recordKind',
  'crimeId',
  'content',
  'decisionNumber',
  'decisionDate',
  'assignedTeamId',
] as const satisfies readonly StayFormField[];

/** Cells of one kind of record only: an incident has an assignment decision, a case a prosecution decision. */
const KIND_OF_CELL: Partial<Record<StayFormField, StayRecordKind>> = {
  assignmentDecisionNumber: StayRecordKind.INCIDENT,
  assignmentDecisionDate: StayRecordKind.INCIDENT,
  prosecutionDecisionNumber: StayRecordKind.CASE,
  prosecutionDecisionDate: StayRecordKind.CASE,
};

/** The catalogue of the reasons of a suspension, per kind of record (the server checks against the same codes). */
export const STAY_REASON_CATALOG: Record<StayRecordKind, string> = {
  [StayRecordKind.INCIDENT]: 'LY_DO_TAM_DINH_CHI_VU_VIEC',
  [StayRecordKind.CASE]: 'LY_DO_TAM_DINH_CHI_VU_AN',
};

/**
 * Whether the form shows a cell for this kind of record ('' = not chosen yet: the cells of both kinds are hidden). The
 * reasons are a cell of the suspension register only: the discontinuation register has no catalogue of them.
 */
export function isShown(field: StayFormField, kind: StayRecordKind | '', register?: StayRegisterKind): boolean {
  if (field === 'reasonCodes') return kind !== '' && register !== StayRegisterKind.DISCONTINUATION;
  const only = KIND_OF_CELL[field];
  return only === undefined || only === kind;
}

const RESOURCE: Record<StayRegisterKind, 'SuspensionEntry' | 'DiscontinuationEntry'> = {
  [StayRegisterKind.SUSPENSION]: 'SuspensionEntry',
  [StayRegisterKind.DISCONTINUATION]: 'DiscontinuationEntry',
};

/** The permission resource of a register (`write:SuspensionEntry`, …). */
export const stayResourceOf = (register: StayRegisterKind) => RESOURCE[register];

const blank = (value: string) => value.trim() === '';

/** A new entry. The discontinuation register holds cases only, so its kind is fixed. */
export function emptyStayForm(
  register: StayRegisterKind,
  defaults: { assignedTeamId?: string; custodyOfficerId?: string },
): StayFormState {
  return {
    recordKind: register === StayRegisterKind.DISCONTINUATION ? StayRecordKind.CASE : '',
    crimeId: '',
    crimeAbbreviation: '',
    content: '',
    receivedOn: '',
    occurredOn: '',
    severity: '',
    assignmentDecisionNumber: '',
    assignmentDecisionDate: '',
    prosecutionDecisionNumber: '',
    prosecutionDecisionDate: '',
    decisionNumber: '',
    decisionDate: '',
    reasonCodes: [],
    legalBasisClause: '',
    legalBasisContent: '',
    fileStatusId: '',
    resolutionResultId: '',
    assignedTeamId: defaults.assignedTeamId ?? '',
    custodyOfficerId: defaults.custodyOfficerId ?? '',
    note: '',
  };
}

const str = (value: string | null | undefined): string => value ?? '';
/** A `@db.Date` arrives as UTC midnight: its first ten characters are the day. */
const day = (value: string | null | undefined): string => (value ? value.slice(0, 10) : '');

export function formFromEntry(e: StayEntry): StayFormState {
  return {
    recordKind: e.recordKind,
    crimeId: str(e.crimeId),
    crimeAbbreviation: str(e.crimeAbbreviation),
    content: str(e.content),
    receivedOn: day(e.receivedOn),
    occurredOn: day(e.occurredOn),
    severity: e.severity ?? '',
    assignmentDecisionNumber: str(e.assignmentDecisionNumber),
    assignmentDecisionDate: day(e.assignmentDecisionDate),
    prosecutionDecisionNumber: str(e.prosecutionDecisionNumber),
    prosecutionDecisionDate: day(e.prosecutionDecisionDate),
    decisionNumber: str(e.decisionNumber),
    decisionDate: day(e.decisionDate),
    reasonCodes: [...(e.reasonCodes ?? [])],
    legalBasisClause: str(e.legalBasisClause),
    legalBasisContent: str(e.legalBasisContent),
    fileStatusId: str(e.fileStatusId),
    resolutionResultId: str(e.resolutionResultId),
    assignedTeamId: str(e.assignedTeamId),
    custodyOfficerId: str(e.custodyOfficerId),
    note: str(e.note),
  };
}

/** The cells this kind of record shows. */
const cellsOf = (kind: StayRecordKind | '') => CELLS.filter((cell) => isShown(cell, kind));

/** The wire value of a cell: blank is "empty"; the reasons are the list as chosen. */
function wire(cell: StayCell, value: string | string[]): string | string[] | null {
  if (Array.isArray(value)) return value;
  if (blank(value)) return null;
  return cell === 'content' || cell === 'note' || cell === 'legalBasisContent' ? value : value.trim();
}

/** A new entry: its register and kind, the request key of the form, and the cells typed for its kind. */
export function toCreateInput(
  form: StayFormState,
  register: StayRegisterKind,
  extra: { requestKey: string; confirmDuplicate?: boolean; accused?: StayAccusedInput[] },
): StayCreateInput {
  const input: StayCreateInput = {
    register,
    recordKind: form.recordKind as StayRecordKind,
    requestKey: extra.requestKey,
    ...(extra.confirmDuplicate ? { confirmDuplicate: true } : {}),
    ...(extra.accused && extra.accused.length > 0 ? { accused: extra.accused } : {}),
  };
  const cells = input as unknown as Record<string, unknown>;
  for (const cell of cellsOf(form.recordKind)) {
    const value = wire(cell, form[cell]);
    if (value !== null && value.length > 0) cells[cell] = value;
  }
  return input;
}

/** Whether a cell holds what it held: the reasons are a set, whatever the order they were chosen in. */
function sameCell(before: string | string[], now: string | string[]): boolean {
  if (!Array.isArray(before) || !Array.isArray(now)) return before === now;
  return before.length === now.length && before.every((code) => now.includes(code));
}

/**
 * An edit: only the cells changed since the form opened (an emptied one as `null`); nothing else is touched. A cell
 * hidden from the person (`masked`) is never written, whatever filled it.
 */
export function changedFields(start: StayFormState, form: StayFormState, masked: readonly string[] = []): StayEntryFields {
  const out: Record<string, string | string[] | null> = {};
  for (const cell of cellsOf(form.recordKind)) {
    if (masked.includes(cell)) continue;
    if (!sameCell(start[cell], form[cell])) out[cell] = wire(cell, form[cell]);
  }
  return out as StayEntryFields;
}

/** Sources the server lets save incomplete (from a record, the old API, legacy data): an edit is held to what changed. */
const LENIENT_SOURCES: ReadonlySet<StaySource> = new Set([StaySource.FROM_INCIDENT, StaySource.FROM_CASE, StaySource.LEGACY]);

export interface StayEditContext {
  start: StayFormState;
  source: StaySource;
  missingInfo: boolean;
  /** Cells hidden from the person: blank on the screen, not missing. */
  masked?: readonly string[];
}

/**
 * The required cells left blank, in the order of the form.
 * - New entry (`edit` null): all six.
 * - Edit: the kind is not editable. An entry flagged "Thiếu thông tin", or of a lenient source, is held only to the
 *   required cells the person changed (AC-13); any other entry to every required cell its source has (an Excel entry
 *   may miss its decision number).
 */
export function missingRequired(form: StayFormState, edit: StayEditContext | null): StayFormField[] {
  if (!edit) return STAY_FORM_REQUIRED.filter((field) => blank(form[field]));
  const lenient = edit.missingInfo || LENIENT_SOURCES.has(edit.source);
  return STAY_FORM_REQUIRED.filter((field) => {
    if (field === 'recordKind' || edit.masked?.includes(field)) return false;
    if (field === 'decisionNumber' && edit.source === StaySource.EXCEL) return false;
    if (lenient && form[field] === edit.start[field]) return false;
    return blank(form[field]);
  });
}

/** The longest decision number the register keeps (BR-27); the server counts characters as a person does. */
const DECISION_NUMBER_MAX_LENGTH = 50;

/**
 * What the server's sanity check (`assertSanity`, BR-27) would refuse on the number and the days, ALL of it by cell: the
 * server reports the first thing wrong, so a person who is told only that would save once per mistake. As the server, an
 * edit (`edit` given, with the form as it was read) is held only to the cells it changed, and the same day passes every
 * comparison. `today` is `YYYY-MM-DD` in Việt Nam. The server still decides.
 */
export function sanityErrors(
  form: StayFormState,
  edit: { start: StayFormState } | null,
  today: string,
): Partial<Record<StayFormField, string>> {
  const changed = (...fields: StayFormField[]) => !edit || fields.some((field) => form[field] !== edit.start[field]);
  const out: Partial<Record<StayFormField, string>> = {};
  const number = form.decisionNumber.trim();
  if (changed('decisionNumber') && Array.from(number.normalize('NFC')).length > DECISION_NUMBER_MAX_LENGTH)
    out.decisionNumber = L.errors.STAY_DECISION_NUMBER_TOO_LONG;
  if (changed('decisionDate') && form.decisionDate !== '' && form.decisionDate > today)
    out.decisionDate = L.errors.STAY_DECISION_DATE_IN_FUTURE;
  else if (
    changed('decisionDate', 'receivedOn') &&
    form.decisionDate !== '' &&
    form.receivedOn !== '' &&
    form.decisionDate < form.receivedOn
  )
    out.decisionDate = L.errors.STAY_DECISION_DATE_BEFORE_RECEIPT;
  if (changed('occurredOn', 'receivedOn') && form.occurredOn !== '' && form.receivedOn !== '' && form.occurredOn > form.receivedOn)
    out.occurredOn = L.errors.STAY_OCCURRED_AFTER_RECEIPT;
  for (const field of ['assignmentDecisionDate', 'prosecutionDecisionDate'] as const)
    if (changed(field) && form[field] !== '' && form[field] > today) out[field] = L.errors.STAY_DECISION_DATE_IN_FUTURE;
  return out;
}

const FORM_FIELDS: ReadonlySet<string> = new Set<string>(['recordKind', ...CELLS]);

/** A refusal of the server said next to the cells it names (`details: [{ field }]`); cells the form has not are left out. */
export function fieldErrorsOf(error: StayExplainedError): Partial<Record<StayFormField, string>> {
  const out: Partial<Record<StayFormField, string>> = {};
  for (const detail of error.details) {
    const field = detail.field;
    if (typeof field !== 'string' || !FORM_FIELDS.has(field)) continue;
    out[field as StayFormField] = error.code === 'STAY_REQUIRED_FIELD_MISSING' ? L.form.required : error.message;
  }
  return out;
}

/** The longest text each typed cell takes, as the server's DTO (`create-stay-entry.dto.ts`) does. */
export const STAY_MAX_LENGTH: Partial<Record<StayFormField, number>> = {
  crimeAbbreviation: 200,
  content: 20000,
  assignmentDecisionNumber: 200,
  prosecutionDecisionNumber: 200,
  decisionNumber: 200,
  legalBasisClause: 500,
  legalBasisContent: 5000,
  note: 5000,
};

/**
 * What a new entry would be stored with, without the request key and the duplicate confirmation: two saves of one form
 * with the same signature ask for the same entry.
 */
export function createSignature(form: StayFormState, register: StayRegisterKind, accused: StayAccusedInput[] = []): string {
  const input: Partial<StayCreateInput> = toCreateInput(form, register, { requestKey: '', accused });
  delete input.requestKey;
  return JSON.stringify(input);
}

/** Where the list keeps its address between visits of a form (per register), so the form goes back to it. */
export const stayListSearchKey = (register: StayRegisterKind) => `stay-register:list-search:${register}`;

/** The prefix of the suspension list's keys in the address (`SuspensionRegisterListPage`). */
export const STAY_LIST_PREFIX = 'stdc';

/** The prefix of the keys of each register's list in the address (`SuspensionRegisterListPage`, `DiscontinuationRegisterListPage`). */
export const stayListPrefixOf = (register: StayRegisterKind): string =>
  register === StayRegisterKind.DISCONTINUATION ? 'sdc' : STAY_LIST_PREFIX;

/**
 * The address search of the list to go back to: the one the list last had (tags, page, tab), on the tab of the entry's
 * kind. Another tab than the one stored: its page is not the stored one, so page 1. `firstPage` (after a save): page 1,
 * where the saved entry is shown.
 */
export function listSearchFor(stored: string, kind: StayRecordKind | '', options: { firstPage?: boolean } = {}): string {
  const params = new URLSearchParams(stored);
  const tab = `${STAY_LIST_PREFIX}_loai`;
  const page = `${STAY_LIST_PREFIX}_page`;
  if (kind) {
    if ((params.get(tab) ?? StayRecordKind.INCIDENT) !== kind) params.delete(page);
    params.set(tab, kind);
  }
  if (options.firstPage) params.delete(page);
  const text = params.toString();
  return text ? `?${text}` : '';
}

/**
 * The address search of the list of `register` to go back to. The suspension list keeps a tab per kind of record (see
 * `listSearchFor`); the discontinuation list holds cases only, so it has no tab: its stored address is kept as it was,
 * and `firstPage` (after a save) drops its page.
 */
export function listSearchOf(
  register: StayRegisterKind,
  stored: string,
  kind: StayRecordKind | '',
  options: { firstPage?: boolean } = {},
): string {
  if (register !== StayRegisterKind.DISCONTINUATION) return listSearchFor(stored, kind, options);
  const params = new URLSearchParams(stored);
  if (options.firstPage) params.delete(`${stayListPrefixOf(register)}_page`);
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** What the form hands the list it goes back to (the location state): the entry saved, or the code deleted. */
export interface StayListHandoff {
  stayEntrySaved?: { id: string; code: string };
  stayEntryDeleted?: { code: string };
}

/** The row of the entry just saved, on the list (AC-16). Carries its own hover, as the shared table asks. */
export const STAY_SAVED_ROW_CLASS = 'bg-amber-50 hover:bg-amber-100';

/** Reads the handoff out of a location state that may be anything (another screen's, or none). */
export function handoffOf(state: unknown): StayListHandoff {
  const s = (state ?? {}) as Record<string, unknown>;
  const saved = s.stayEntrySaved as { id?: unknown; code?: unknown } | undefined;
  const deleted = s.stayEntryDeleted as { code?: unknown } | undefined;
  return {
    ...(saved && typeof saved.id === 'string' && typeof saved.code === 'string'
      ? { stayEntrySaved: { id: saved.id, code: saved.code } }
      : {}),
    ...(deleted && typeof deleted.code === 'string' ? { stayEntryDeleted: { code: deleted.code } } : {}),
  };
}

/** The entry that has the same decision (AC-17); `null` ids when it is out of the person's sight. Not a duplicate: null. */
export function duplicateOf(error: StayExplainedError): { entryId: string | null; code: string | null } | null {
  if (error.code !== 'STAY_DUPLICATE_DECISION') return null;
  const first = error.details[0] ?? {};
  return typeof first.entryId === 'string' && typeof first.code === 'string'
    ? { entryId: first.entryId, code: first.code }
    : { entryId: null, code: null };
}
