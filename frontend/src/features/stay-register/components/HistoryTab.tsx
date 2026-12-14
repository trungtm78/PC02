/**
 * The tab "Lịch sử" of an entry (AC-21, AC-78, BR-24): what changed in it, by whom and when, newest first. A row is one
 * change the server recorded: the entry created, a cell edited (the limitation with its old and new date and its reason),
 * a review, a restore, an archive. The server answers with codes and the words are here (`stayRegisterHistory`). The tab
 * never shows an id or a list of codes (it says that the cell changed), never a name of an accused (counts only), and a
 * cell the person may not read is named without its value.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { A11Y_FOCUS_RING, BTN_SECONDARY } from '@/constants/styles';
import { formatVNDate, formatVNDateTime } from '@/lib/dates';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterHistory as T } from '@/locales/stayRegisterHistory.vi';
import type { StayRegisterKind } from '@/shared/enums/generated';
import { CAP_DO_TOI_PHAM_LABEL } from '@/shared/enums/status-labels';
import {
  STAY_HISTORY_MAX,
  STAY_HISTORY_QUERY_KEYS,
  stayHistoryApi,
  type StayHistoryItem,
} from '../history.api';
import { STAY_PATHS } from '../menu';

interface Props {
  entryId: string;
  register: StayRegisterKind;
  /** The stamp of the entry as the screen last read it: a save moves it, and the tab reads the history again. */
  updatedAt: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}(T.*)?$/;

const personOf = (by: StayHistoryItem['by']): string =>
  [by.lastName, by.firstName].filter(Boolean).join(' ') || by.username || T.unknownPerson;

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** The word of a cell of the entry: its own (limitation, expiry), else the form's (the decision cells by register). */
function cellLabel(field: string, register: StayRegisterKind): string | null {
  const own = (T.fields as Record<string, string>)[field];
  if (own) return own;
  const labels = L.form.fields as Record<string, unknown>;
  const label = labels[field] ?? labels[field.replace(/Id$/, '')];
  if (typeof label === 'string') return label;
  if (typeof label === 'object' && label !== null) return (label as Record<string, string>)[register] ?? null;
  return null;
}

/** A cell kept as an id or as a list of codes: its change is told, its value is not (an id says nothing to a person). */
const hasNoShownValue = (field: string, ...values: unknown[]): boolean =>
  /Id$/.test(field) || values.some(Array.isArray);

function valueText(field: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return T.blank;
  if (typeof value === 'boolean') return value ? T.yes : T.no;
  if (typeof value === 'number') return value.toLocaleString('vi-VN');
  if (typeof value !== 'string') return T.changedWithoutValue;
  if (field === 'limitationMode') return (T.limitationModes as Record<string, string>)[value] ?? T.changedWithoutValue;
  if (field === 'status') return (L.status as Record<string, string>)[value] ?? T.changedWithoutValue;
  if (field === 'severity') return (CAP_DO_TOI_PHAM_LABEL as Record<string, string>)[value] ?? T.changedWithoutValue;
  return DAY.test(value) ? formatVNDate(value) : value;
}

/** The sentence of a row, and the line under it when the row has one. */
function describe(row: StayHistoryItem, register: StayRegisterKind): { title: string; detail: string | null } {
  const after = record(row.newValue);
  switch (row.kind) {
    case 'UPDATE': {
      const label = row.field ? cellLabel(row.field, register) : null;
      const title = label ? T.kinds.UPDATE(label) : T.kinds.updateOther;
      if (row.restricted) return { title, detail: T.restricted };
      if (!row.field || hasNoShownValue(row.field, row.oldValue, row.newValue))
        return { title, detail: T.changedWithoutValue };
      return { title, detail: T.change(valueText(row.field, row.oldValue), valueText(row.field, row.newValue)) };
    }
    case 'CREATE': {
      const times = typeof after.sequenceNo === 'number' ? after.sequenceNo : 1;
      return { title: times > 1 ? T.kinds.createAgain(times) : T.kinds.CREATE, detail: null };
    }
    case 'MOVE_TO_DISCONTINUATION':
      return {
        title: typeof after.continuedByCode === 'string' ? T.kinds.movedTo(after.continuedByCode) : T.kinds.MOVE_TO_DISCONTINUATION,
        detail: null,
      };
    case 'ACCUSED_UPDATED': {
      const counts = (key: string) => (typeof after[key] === 'number' ? (after[key] as number) : 0);
      return {
        title: T.kinds.ACCUSED_UPDATED,
        detail: T.kinds.accusedCounts({
          count: counts('count'),
          added: counts('added'),
          edited: counts('edited'),
          removed: counts('removed'),
          moved: counts('moved'),
        }),
      };
    }
    case 'REVIEW':
      return {
        title: typeof after.reviewedOn === 'string' ? T.kinds.reviewOn(formatVNDate(after.reviewedOn)) : T.kinds.REVIEW,
        detail: null,
      };
    case 'RESTORE':
    case 'CONFIRM_EXPIRY':
    case 'CLEAR_EXPIRY':
    case 'RECORD_EXPIRY':
    case 'ARCHIVE':
    case 'UNARCHIVE':
    case 'ATTACH':
    case 'MERGE':
    case 'UNMERGE':
    case 'UNDO_RESTORE':
    case 'UNDO_EXPIRY':
    case 'RECONCILE':
    case 'ACCUSED_ADDED_BY_IMPORT':
    case 'REVIEW_CORRECTION':
      return { title: T.kinds[row.kind], detail: null };
    default:
      return { title: T.kinds.other, detail: null };
  }
}

/**
 * The other entry of a merge or of its undo, opened from the history (AC-68: the merged entry leaves the default list).
 * The server names it only to a person who may read it.
 */
function OtherEntryLink({ row, register }: { row: StayHistoryItem; register: StayRegisterKind }) {
  const { entryId, code } = record(row.newValue);
  if ((row.kind !== 'MERGE' && row.kind !== 'UNMERGE') || typeof entryId !== 'string' || typeof code !== 'string') return null;
  return (
    <Link className={`mt-1 inline-block text-blue-700 underline ${A11Y_FOCUS_RING}`} to={STAY_PATHS[register].view(entryId)}>
      {T.openOtherEntry(code)}
    </Link>
  );
}

export function HistoryTab({ entryId, register, updatedAt }: Props) {
  const history = useQuery({
    queryKey: STAY_HISTORY_QUERY_KEYS.of(entryId, updatedAt),
    queryFn: () => stayHistoryApi.get(entryId),
    staleTime: 0,
    retry: false,
  });

  // An answer without its rows is a failed load too (a body that is not the history), never "nothing yet".
  if (history.isError || (history.data && !Array.isArray(history.data.items)))
    return (
      <div role="alert" data-testid="stay-history-load-error" className="flex flex-wrap items-center gap-3 text-sm text-red-700">
        <p>{T.loadFailed}</p>
        <button type="button" className={BTN_SECONDARY} onClick={() => void history.refetch()}>
          {T.retry}
        </button>
      </div>
    );
  if (!history.data)
    return (
      <p data-testid="stay-history-loading" className="text-sm text-slate-600">
        {T.loading}
      </p>
    );
  if (history.data.items.length === 0)
    return (
      <p data-testid="stay-history-empty" className="text-sm text-slate-600">
        {T.empty}
      </p>
    );

  return (
    <div className="space-y-3">
      <ol data-testid="stay-history-list" className="divide-y divide-slate-100">
        {history.data.items.map((row) => {
          const { title, detail } = describe(row, register);
          return (
            <li key={row.id} data-testid="stay-history-row" data-kind={row.kind} className="py-3 text-sm">
              <p className="font-medium text-slate-800">{title}</p>
              {detail && <p className="mt-1 whitespace-pre-wrap break-words text-slate-700">{detail}</p>}
              {row.reason && !row.restricted && <p className="mt-1 whitespace-pre-wrap break-words text-slate-700">{T.reason(row.reason)}</p>}
              <OtherEntryLink row={row} register={register} />
              <p className="mt-1 text-xs text-slate-500">
                {formatVNDateTime(row.at)} · {personOf(row.by)}
              </p>
            </li>
          );
        })}
      </ol>
      {history.data.truncated && (
        <p data-testid="stay-history-truncated" className="text-sm text-slate-600">
          {T.truncated(STAY_HISTORY_MAX)}
        </p>
      )}
    </div>
  );
}
