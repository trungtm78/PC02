/**
 * /so-tam-dinh-chi — the suspension register, built from the parts of the shared list.
 *
 * Two tabs, one per kind of record, each with the number of its rows. The tag search over every column, the filter
 * panel (AC-06) and the order of a column narrow and arrange both tabs. All of it, with the tab and the page, lives in
 * the address (`stdc_*`), so it is still there after a record is opened and left again (AC-07). The columns shown, their
 * widths and order and the row density are kept per person; the actions and the code of a row are pinned at the left,
 * the header stays while the rows scroll, and a click on a row does what the administrator set (AC-03, M-08). Shortcuts: Alt+N a new entry, Alt+R read again, Ctrl+K and "/"
 * the search box. What a person may read and do is decided by the server.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Archive,
  CheckCircle,
  ClipboardCheck,
  Clock,
  FilePlus2,
  FileUp,
  History,
  PauseCircle,
  Plus,
  RefreshCw,
  TimerOff,
  Undo2,
  Unlink,
} from 'lucide-react';
import { ShortcutHint } from '@/components/ShortcutCheatSheet';
import {
  ChonMatDo,
  ColumnPicker,
  ListPageShell,
  OTimKiemThe,
  truongGoiY,
  useBoCucCot,
  useListPageUrlState,
  useListSort,
  useMatDoDong,
  useTheTimKiem,
  type ColumnDef,
} from '@/components/shared/ListPageShell';
import { BE_RONG_COT_THAO_TAC_HEP } from '@/components/shared/ListPageShell/cotThaoTac';
import { LoadErrorBanner } from '@/components/shared/LoadErrorBanner';
import { StatsCardsStrip, type StatCard } from '@/components/shared/StatsCardsStrip';
import { TabBar } from '@/components/shared/TabBar';
import { A11Y_FOCUS_RING, BTN_PRIMARY, BTN_SECONDARY } from '@/constants/styles';
import { useRevealSavedRow } from '@/features/stay-register/useRevealSavedRow';
import { useStaySelection } from '@/features/stay-register/useStaySelection';
import { Filters } from '@/features/_shared/list-filters/Filters';
import { formatVNDateTime } from '@/lib/dates';
import { useListFilters } from '@/features/_shared/list-filters/useListFilters';
import { RowActions } from '@/features/_shared/row-actions/RowActions';
import type { ActionContext } from '@/features/_shared/row-actions/registry';
import { STAY_QUERY_KEYS, stayRegisterApi } from '@/features/stay-register/api';
import { suspensionColumns } from '@/features/stay-register/columns';
import { AddFromRecordDialog } from '@/features/stay-register/components/AddFromRecordDialog';
import { BulkBar } from '@/features/stay-register/components/BulkBar';
import { SelectAllMatchingNotice } from '@/features/stay-register/components/SelectAllMatchingNotice';
import { DeleteEntryDialog } from '@/features/stay-register/components/DeleteEntryDialog';
import { ImportDialog, LostPreviewNotice } from '@/features/stay-register/components/ImportDialog';
import { ImportHistoryDialog } from '@/features/stay-register/components/ImportHistoryDialog';
import { recordKindOfSheet, type ImportResult } from '@/features/stay-register/import.api';
import { ListRestoreDialog } from '@/features/stay-register/components/ListRestoreDialog';
import { ReviewDialog } from '@/features/stay-register/components/ReviewDialog';
import { StayExportButtons } from '@/features/stay-register/components/StayExportButtons';
import { explainStayError } from '@/features/stay-register/errors';
import { STAY_SAVED_ROW_CLASS, handoffOf, stayListPrefixOf, stayListSearchKey } from '@/features/stay-register/formModel';
import {
  STAY_LIST_FILTERS,
  cardBoxesOf,
  panelUnder,
  reversedRanges,
  stayFilterQuery,
  type StayFilterValue,
} from '@/features/stay-register/list-filters';
import { STAY_PATHS } from '@/features/stay-register/menu';
import { stayRowActions } from '@/features/stay-register/row-actions';
import { useRowLifecycle } from '@/features/stay-register/useRowLifecycle';
import {
  STAY_CARD_KEYS,
  type StayCardKey,
  type StayListItem,
  type StayListQuery,
  type StayListStatsQuery,
} from '@/features/stay-register/types';
import { useStayFilterChoices } from '@/features/stay-register/useStayChoices';
import { useBamDong } from '@/hooks/useBamDong';
import { useListShortcuts } from '@/hooks/useListShortcuts';
import { usePermission } from '@/hooks/usePermission';
import { soLieuHienThi } from '@/lib/soLieuHienThi';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterIo } from '@/locales/stayRegisterIo.vi';
import { StayEntryStatus, StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { CAP_DO_TOI_PHAM_OPTIONS } from '@/shared/enums/status-labels';
import { TIM_KIEM_SO_TAM_DINH_CHI } from '@/shared/tim-kiem/generated';

const REGISTER = StayRegisterKind.SUSPENSION;
const PATHS = STAY_PATHS[REGISTER];
/** The prefix of this screen's keys in the address. */
const PREFIX = 'stdc';
const KINDS = [StayRecordKind.INCIDENT, StayRecordKind.CASE] as const;
/** What "Xóa lọc" keeps of this screen's keys: the tab is a place, not a filter. */
const KEPT_ON_CLEAR = ['loai'] as const;

/** The look of each card: the colour says what the card means, the words and the number say it too. */
const CARD_STYLE: Record<StayCardKey, Pick<StatCard, 'icon' | 'iconBgClass' | 'iconColorClass' | 'valueColorClass'>> = {
  active: { icon: CheckCircle, iconBgClass: 'bg-green-50', iconColorClass: 'text-green-600', valueColorClass: 'text-green-700' },
  expiringSoon: { icon: Clock, iconBgClass: 'bg-amber-50', iconColorClass: 'text-amber-600', valueColorClass: 'text-amber-700' },
  expired: { icon: TimerOff, iconBgClass: 'bg-red-50', iconColorClass: 'text-red-600', valueColorClass: 'text-red-700' },
  reviewOverdue: { icon: ClipboardCheck, iconBgClass: 'bg-orange-50', iconColorClass: 'text-orange-600', valueColorClass: 'text-orange-700' },
  unlinked: { icon: Unlink, iconBgClass: 'bg-blue-50', iconColorClass: 'text-blue-600', valueColorClass: 'text-blue-700' },
  restored: { icon: Undo2, iconBgClass: 'bg-slate-100', iconColorClass: 'text-slate-600', valueColorClass: 'text-slate-700' },
  archived: { icon: Archive, iconBgClass: 'bg-slate-100', iconColorClass: 'text-slate-500', valueColorClass: 'text-slate-600' },
};

/**
 * The panel's boxes a card replaces: choosing a card takes them off the address, so what the panel shows is what the list
 * is under, and the number on the card is the number of rows.
 */
const CARD_BOXES = cardBoxesOf(STAY_LIST_FILTERS);

/** The modals of the record lists (assign, delete with a reason, print documents) are not this screen's. */
const NO_MODAL = { open: () => undefined };

/** The values of the search tags that are chosen rather than typed, worded as the columns word them. */
const TAG_VALUES = {
  phanLoai: CAP_DO_TOI_PHAM_OPTIONS,
  trangThai: Object.values(StayEntryStatus).map((value) => ({ value, label: L.status[value] })),
};

function useRegisterPage(query: StayListQuery, enabled = true) {
  return useQuery({
    enabled,
    queryKey: STAY_QUERY_KEYS.list(query),
    queryFn: () => stayRegisterApi.list(query),
    // The rows on screen stay while the next ones are read, but never those of another register or kind of record.
    placeholderData: (previous, previousQuery) => {
      const before = previousQuery?.queryKey[2];
      return before?.register === query.register && before.recordKind === query.recordKind ? previous : undefined;
    },
    staleTime: 10_000,
    retry: false,
  });
}

export default function SuspensionRegisterListPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  // Back from the form: the entry just saved is highlighted, the one just deleted named (AC-16, AC-70).
  const location = useLocation();
  const handoff = handoffOf(location.state);
  // Where the list is (tab, page, tags, filters, order), for the form to come back to it.
  useEffect(() => {
    sessionStorage.setItem(stayListSearchKey(REGISTER), location.search);
  }, [location.search]);
  // 'stdc' is written literally here and below: the gate `xoaLocGhiUrlCuoi` reads both prefixes from the source.
  const url = useListPageUrlState('stdc');
  const { setParam, setParams } = url;
  const { permissions } = usePermission();

  const kind = url.getParam('loai') === StayRecordKind.CASE ? StayRecordKind.CASE : StayRecordKind.INCIDENT;
  const otherKind = kind === StayRecordKind.CASE ? StayRecordKind.INCIDENT : StayRecordKind.CASE;
  const page = Math.max(1, url.getNumberParam('page', 1));
  const search = useTheTimKiem({ prefix: PREFIX, khai: TIM_KIEM_SO_TAM_DINH_CHI, giaTriChon: TAG_VALUES });
  // Literal for the same gate: the two prefixes must be one, or "Xóa lọc" misses the panel's keys.
  const listFilters = useListFilters<StayFilterValue>({ prefix: 'stdc', registry: STAY_LIST_FILTERS });
  const applied = listFilters.applied;
  const filterQuery = stayFilterQuery(applied);
  const searched = { ...filterQuery, ...(search.tkGui.length ? { tk: search.tkGui } : {}) };

  // The card chosen (AC-04). A card is the filter of the list it stands for, as the server says it in its answer about the
  // cards; a box of the panel for the same dimensions wins over the card, and a card this screen does not know is none.
  const cardOnAddress = url.getParam('the');
  const panelHoldsCardDimensions = CARD_BOXES.some((box) => !!applied[box.key as keyof StayFilterValue]?.length);
  const cardAsked = STAY_CARD_KEYS.find((key) => key === cardOnAddress) ?? null;
  const card = cardAsked && !panelHoldsCardDimensions ? cardAsked : null;
  // The numbers of the cards are asked under the panel and the tags, not under the card, the page or the order.
  const statsQuery: StayListStatsQuery = { register: REGISTER, recordKind: kind, ...searched };
  const statsQ = useQuery({
    queryKey: STAY_QUERY_KEYS.stats(statsQuery),
    queryFn: () => stayRegisterApi.listStats(statsQuery),
    staleTime: 10_000,
    retry: false,
  });
  const cardFilter = card ? (statsQ.data?.cards.find((c) => c.key === card)?.filter ?? undefined) : undefined;
  // The server has no filter for this card yet ("Quá kỳ rà soát"): an address that names it lists as if it did not.
  const cardHasNoFilter = !!card && statsQ.isSuccess && !cardFilter;
  const activeCard = card && !cardHasNoFilter ? card : null;
  // The rows under a card are asked only once the card's filter is known: no guess, no rows of another list on show.
  const cardPending = !!activeCard && !cardFilter;
  const narrowed = { ...searched, ...cardFilter };
  /** The criteria that narrow the list now: what a tag in red or a refused value asks is not one of them. */
  const activeFilterCount = Object.keys(filterQuery).length + search.theHopLe.length;
  const criteriaCount = activeFilterCount + (activeCard ? 1 : 0);

  // The entry whose restore or delete dialog is open. The dialogs are drawn by the page, not inside the row: a click in
  // them must not reach the row.
  const [restoring, setRestoring] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const closeDelete = useCallback(() => setDeleting(null), []);
  const closeRestore = useCallback(() => setRestoring(null), []);
  // The lifecycle operations of a row (archive, undo, un-merge, reconcile, delete with data): one hook for both registers.
  const lifecycle = useRowLifecycle();
  const mayEdit = permissions === null || permissions.includes('edit:SuspensionEntry');
  const columns = useMemo(() => {
    const actions = stayRowActions(
      { edit: mayEdit },
      { restore: (r) => setRestoring(r.id), delete: (r) => setDeleting(r.id), lifecycle: lifecycle.open },
    );
    const context: ActionContext = {
      navigate,
      perms: {},
      assignModal: NO_MODAL,
      deleteModal: NO_MODAL,
      printModal: NO_MODAL,
    };
    const actionColumn: ColumnDef<StayListItem> = {
      key: 'actions',
      header: L.list.actions.column,
      width: BE_RONG_COT_THAO_TAC_HEP,
      thuGonTrenDienThoai: true,
      // Not the person's to resize: the buttons are of a fixed size and their number is ours.
      khongDoiBeRong: true,
      sticky: true,
      render: (r) => <RowActions registry={actions} row={r} ctx={context} tieuDe={L.list.actions.sheetTitle(r.code)} />,
    };
    // The code says which record a row is, so it stays with the actions while the other 17 columns scroll; it is one
    // word, never broken over two lines.
    const dataColumns = suspensionColumns(kind).map((c) =>
      c.key === 'code'
        ? {
            ...c,
            width: '12rem',
            sticky: true,
            // Not the person's to resize: a code has one length, and a pinned column dragged wide hides all the others.
            khongDoiBeRong: true,
            cellClassName: `${c.cellClassName} whitespace-nowrap overflow-hidden text-ellipsis`,
            render: (r: StayListItem) => <span title={r.code}>{c.render(r)}</span>,
          }
        : c,
    );
    return [actionColumn, ...dataColumns];
  }, [kind, lifecycle.open, mayEdit, navigate]);
  // The keys are literals: the gate of the server's list of tables reads them from the source.
  const layout = useBoCucCot('stay-suspension', columns);
  const [matDo, setMatDo] = useMatDoDong('stay-suspension');
  const rowClick = useBamDong<StayListItem>('SO_TAM_DINH_CHI', {
    hrefXem: (r) => PATHS.view(r.id),
    hrefSua: (r) => PATHS.edit(r.id),
    coQuyenSua: (r) => r.can.edit,
  });
  const sort = useListSort(PREFIX);
  // An order is asked only for a column of the tab: the server refuses a column it does not know.
  const order = columns.some((c) => c.sortKey === sort.sortBy) ? sort : null;

  const listQ = useRegisterPage(
    {
      register: REGISTER,
      recordKind: kind,
      ...narrowed,
      ...order?.params,
      ...(page > 1 ? { page } : {}),
    },
    !cardPending,
  );
  // The number on the other tab: the total of its first page, under the same tags and filters.
  const otherQ = useRegisterPage({ register: REGISTER, recordKind: otherKind, ...narrowed }, !cardPending);
  const denied = listQ.isError && explainStayError(listQ.error).status === 403;
  // A card on the address whose filter cannot be read: the list under it is not known, and is not said to be empty.
  const listFailed = listQ.isError || (cardPending && statsQ.isError);
  // A card that cannot stand any more (a box of the panel for its dimensions, a card without filter) leaves the address.
  useEffect(() => {
    if (cardOnAddress && cardAsked && (panelHoldsCardDimensions || cardHasNoFilter)) setParam('the', null);
  }, [cardOnAddress, cardAsked, panelHoldsCardDimensions, cardHasNoFilter, setParam]);

  const saved = handoff.stayEntrySaved;
  // The entry just saved, by its code: the order of the register (limitation date, then code) often puts a new entry on
  // another page than the first, so it is pinned on top of page 1, and the notice says it is pinned (AC-16).
  const savedQ = useQuery({
    queryKey: STAY_QUERY_KEYS.list({ register: REGISTER, recordKind: kind, tk: [`ma~${saved?.code ?? ''}`] }),
    queryFn: () => stayRegisterApi.list({ register: REGISTER, recordKind: kind, tk: [`ma~${saved!.code}`] }),
    enabled: !!saved && page === 1,
    staleTime: 10_000,
    retry: false,
  });
  const pageItems = listQ.data?.items ?? [];
  const pinned =
    saved && page === 1 && !pageItems.some((r) => r.id === saved.id)
      ? (savedQ.data?.items.find((r) => r.id === saved.id) ?? null)
      : null;
  const items = pinned ? [pinned, ...pageItems] : pageItems;
  const total = listQ.data?.total ?? 0;
  useRevealSavedRow(handoff.stayEntrySaved?.id, items);
  // A page that no longer exists (an old address, rows removed meanwhile) is not an empty register.
  const pastTheEnd = !listQ.isPlaceholderData && page > 1 && items.length === 0 && total > 0;
  useEffect(() => {
    if (pastTheEnd) setParam('page', null);
  }, [pastTheEnd, setParam]);
  // An empty answer being replaced says nothing yet about the rows asked for.
  const waiting = listQ.isPending || pastTheEnd || (listQ.isPlaceholderData && items.length === 0);

  // The rows ticked for the bar of bulk commands; a new page, tab, filter or order starts a new selection.
  const picked = useStaySelection({
    rows: items,
    resetKey: JSON.stringify([kind, narrowed, order?.params, page]),
    total,
    query: { register: REGISTER, recordKind: kind, ...narrowed, ...order?.params },
  });
  const selection = picked.selection;

  const tabs = KINDS.map((id) => {
    const q = id === kind ? listQ : otherQ;
    return { id, label: L.list.kindTab(L.list.kinds[id], soLieuHienThi(q.data?.total, q.isError)) };
  });

  // Unknown until the profile is loaded: shown, the server still refuses; after a refusal to read, not shown.
  const canCreate = permissions === null ? !denied : permissions.includes('write:SuspensionEntry');
  const create = canCreate ? () => navigate(PATHS.create) : undefined;
  // "Thêm từ Vụ việc" / "Thêm từ Vụ án" (AC-29): the register takes a record that exists already, of the kind of the tab.
  const [adding, setAdding] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all });
  // "Nhập từ Excel" (AC-60): only for who holds `import` of this register; the server asks again for every file.
  const mayImport = permissions === null ? !denied : permissions.includes('import:SuspensionEntry');
  const [importing, setImporting] = useState(false);
  // After an import the list opens on that batch alone: the other panel boxes, the tags and the card are taken off the
  // address, the tab is the one of the sheet.
  const showBatch = (batchId: string, batchKind: StayRecordKind | null) =>
    setParams(
      {
        ...Object.fromEntries(STAY_LIST_FILTERS.all().map((field) => [field.urlKey, null])),
        tk: null,
        the: null,
        page: null,
        ...(batchKind ? { loai: batchKind === StayRecordKind.CASE ? StayRecordKind.CASE : null } : {}),
        luot_nhap: batchId,
      },
      { history: 'push' },
    );
  // The dialog of this screen takes either sheet: a batch of the other register is opened on that register's list.
  const showImportBatch = (done: ImportResult) => {
    if (done.register === REGISTER) showBatch(done.batchId, done.recordKind);
    else {
      const search = new URLSearchParams({ [`${stayListPrefixOf(done.register)}_luot_nhap`]: done.batchId });
      navigate(`${STAY_PATHS[done.register].list}?${search}`);
    }
  };
  const [viewingHistory, setViewingHistory] = useState(false);
  // "Ghi nhận rà soát" of the rows ticked (AC-53): the rows as they were ticked, with the stamps the list read them with.
  const [reviewing, setReviewing] = useState<StayListItem[] | null>(null);
  const searchArea = useRef<HTMLDivElement>(null);
  useListShortcuts({
    onNew: create,
    onRefresh: refresh,
    // The tag box is a combobox, not the plain search box the shortcut looks for by itself.
    onSearch: () => searchArea.current?.querySelector<HTMLInputElement>('input[role="combobox"]')?.focus(),
  });

  // "Xóa lọc" takes back the panel, the tags, the order and the page. The address is written LAST: an earlier write
  // would be overwritten.
  const handleResetFilters = useCallback(() => {
    listFilters.reset();
    url.clearAll([], KEPT_ON_CLEAR);
  }, [listFilters, url]);

  // A card chosen is a step of the history (Back returns to the list before it) and starts at the first page; it takes
  // off the address the panel's boxes it replaces.
  const selectCard = (value: string | null) =>
    setParams(
      { the: value, page: null, ...(value ? Object.fromEntries(CARD_BOXES.map((box) => [box.urlKey, null])) : {}) },
      { history: 'push' },
    );
  // A card with no filter yet is shown with its number but is not a button: nothing to list under it.
  const cards: StatCard[] = STAY_CARD_KEYS.map((key) => {
    const entry = statsQ.data?.cards.find((c) => c.key === key);
    const shown = { label: L.list.cards[key], value: entry ? entry.count : null, testId: `stay-card-${key}`, ...CARD_STYLE[key] };
    return entry && entry.filter === null ? shown : { ...shown, filterValue: key };
  });

  const choices = useStayFilterChoices();
  const reversed = reversedRanges(listFilters.draft);
  // A range of the address is said outside the panel, which is closed when the screen opens; the panel says the rest.
  const reversedInAddress = reversedRanges(applied);
  // The batches the server names; one the address names and the server does not (yet) keeps its place in the box.
  const known = choices.options.importBatchId;
  const batchOptions = [
    ...known,
    ...(applied.importBatchId ?? [])
      .filter((id) => !known.some((batch) => batch.value === id))
      .map((id) => ({ value: id, label: L.list.filters.batch(id) })),
  ];
  const showBatches = batchOptions.length > 0 || !!listFilters.draft.importBatchId?.length;
  // The run a summary notice opened: named by its moment, and drawn only when the address holds one.
  const alertRunOptions = (applied.alertRun ?? []).map((run) => ({
    value: run,
    label: L.list.filters.alertRunAt(formatVNDateTime(run)),
  }));
  const showAlertRun = alertRunOptions.length > 0 || !!listFilters.draft.alertRun?.length;
  const hiddenFilters: string[] = [
    ...(showBatches ? [] : ['importBatchId']),
    ...(showAlertRun ? [] : ['alertRun']),
  ];
  // The suggestions of the tag box are the columns shown, in their order: a hidden column leaves the suggestions.
  const searchFields = useMemo(
    () => truongGoiY(layout.visibleColumns, TIM_KIEM_SO_TAM_DINH_CHI),
    [layout.visibleColumns],
  );
  // A tag of a hidden column shows the column, so that what is searched is seen.
  const showColumnOfTag = (key: string) => {
    const hidden = columns.find((c) => (Array.isArray(c.timKiem) ? c.timKiem.includes(key) : c.timKiem === key));
    if (hidden && !layout.isVisible(hidden.key)) layout.batTat(hidden.key);
  };

  return (
    <ListPageShell>
      <ListPageShell.Header
        icon={PauseCircle}
        title={L.titles[REGISTER].list}
        subtitle={L.description}
        actions={
          <div className="flex items-center gap-2">
            {!denied && (
              <button
                type="button"
                data-testid="stay-refresh"
                className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING} flex items-center gap-2`}
                onClick={refresh}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>{L.list.refresh}</span>
                <ShortcutHint action="refreshList" className="ml-1" />
              </button>
            )}
            {create && (
              <button
                type="button"
                data-testid="stay-add-from-record"
                className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING} flex items-center gap-2`}
                onClick={() => setAdding(true)}
              >
                <FilePlus2 className="h-4 w-4" aria-hidden="true" />
                <span>{L.addFromRecord.action[kind]}</span>
              </button>
            )}
            {mayImport && (
              <button
                type="button"
                data-testid="stay-import-history-open"
                className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING} flex items-center gap-2`}
                onClick={() => setViewingHistory(true)}
              >
                <History className="h-4 w-4" aria-hidden="true" />
                <span>{stayRegisterIo.history.open}</span>
              </button>
            )}
            {mayImport && (
              <button
                type="button"
                data-testid="stay-import"
                className={`${BTN_SECONDARY} ${A11Y_FOCUS_RING} flex items-center gap-2`}
                onClick={() => setImporting(true)}
              >
                <FileUp className="h-4 w-4" aria-hidden="true" />
                <span>{stayRegisterIo.import.open}</span>
              </button>
            )}
            {create && (
              <button
                type="button"
                data-testid="stay-create"
                className={`${BTN_PRIMARY} ${A11Y_FOCUS_RING} flex items-center gap-2`}
                onClick={create}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{L.list.create}</span>
                <ShortcutHint action="newRecord" className="ml-1" />
              </button>
            )}
          </div>
        }
      />

      {(handoff.stayEntrySaved || handoff.stayEntryDeleted) && (
        <div
          role="status"
          data-testid="stay-list-notice"
          className="mx-6 mt-2 flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800"
        >
          <CheckCircle className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
          {handoff.stayEntrySaved
            ? pinned
              ? L.list.savedPinned(handoff.stayEntrySaved.code)
              : L.list.saved(handoff.stayEntrySaved.code)
            : L.list.deleted(handoff.stayEntryDeleted?.code ?? '')}
        </div>
      )}

      {lifecycle.notice}
      <LostPreviewNotice onChooseAgain={() => setImporting(true)} />

      {denied ? (
        <div
          role="alert"
          className="m-4 flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4"
        >
          <AlertCircle className="h-5 w-5 flex-shrink-0 text-red-600" aria-hidden="true" />
          <p className="flex-1 text-sm text-red-700">{L.list.forbidden}</p>
          <Link to="/dashboard" className={`text-sm font-medium text-blue-700 hover:underline ${A11Y_FOCUS_RING}`}>
            {L.notFound.home}
          </Link>
        </div>
      ) : (
        <>
          <TabBar
            tabs={tabs}
            activeTab={kind}
            onTabChange={(id) => setParams({ loai: id, page: null }, { history: 'push' })}
          />

          {statsQ.isError && (
            <div className="mx-6 mt-3">
              <LoadErrorBanner
                data-testid="stay-cards-error"
                error={L.list.cardsFailed}
                what={L.list.cardsWhat}
                loading={statsQ.isFetching}
                onRetry={() => void statsQ.refetch()}
              />
            </div>
          )}
          <StatsCardsStrip
            cards={cards}
            loading={statsQ.isLoading}
            failed={statsQ.isError}
            gridClassName="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-4 px-6 py-4"
            activeValue={activeCard}
            onCardSelect={selectCard}
            allowDeselect
          />

          <ListPageShell.Toolbar
            searchSlot={
              <div ref={searchArea} data-testid="stay-search" className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <OTimKiemThe
                    the={search.the}
                    truong={searchFields}
                    khai={TIM_KIEM_SO_TAM_DINH_CHI}
                    giaTriChon={TAG_VALUES}
                    showDatePicker
                    onThem={search.them}
                    onBoThe={search.boThe}
                    onBoGiaTri={search.boGiaTri}
                    placeholder={L.list.searchPlaceholder}
                    onChonTruongAn={showColumnOfTag}
                  />
                </div>
                <ShortcutHint action="search" />
              </div>
            }
            activeFilterCount={criteriaCount}
            onResetFilters={handleResetFilters}
            cardStyle
            columnPicker={
              <div className="flex items-center gap-2">
                <ChonMatDo giaTri={matDo} onDoi={setMatDo} />
                <ColumnPicker
                  columns={layout.toggleableColumns}
                  isVisible={layout.isVisible}
                  onToggle={layout.batTat}
                  onReset={layout.datLai}
                  onDoiCho={layout.doiCho}
                />
              </div>
            }
          >
            <Filters<StayFilterValue>
              registry={panelUnder(STAY_LIST_FILTERS, listFilters.draft)}
              value={listFilters.draft}
              onChange={listFilters.setField}
              onApply={listFilters.apply}
              onReset={listFilters.reset}
              hasUnappliedChanges={listFilters.hasUnappliedChanges && reversed.length === 0}
              hanhDongPhu={
                <StayExportButtons
                  register={REGISTER}
                  recordKind={kind}
                  params={{ ...narrowed, ...order?.params }}
                  columns={layout.visibleColumns.map((c) => c.key).filter((key) => key !== 'actions')}
                  total={waiting ? null : total}
                  hasUnappliedChanges={listFilters.hasUnappliedChanges}
                  onApply={listFilters.apply}
                  canExportFull={permissions === null || permissions.includes('exportFull:SuspensionEntry')}
                />
              }
              dynamicOptions={{
                ...choices.options,
                importBatchId: batchOptions,
                alertRun: alertRunOptions,
              }}
              hiddenKeys={hiddenFilters}
            >
              {reversed
                .filter((range) => !reversedInAddress.includes(range))
                .map((range) => (
                  <p key={range} role="alert" className="mt-3 text-sm text-red-700">
                    {L.list.filters.reversed[range]}
                  </p>
                ))}
              {choices.failed && (
                <div
                  data-testid="stay-filter-options-failed"
                  role="alert"
                  className="mt-3 flex items-center gap-3 text-sm text-red-700"
                >
                  <span>{L.form.optionsFailed}</span>
                  <button type="button" className={BTN_SECONDARY} onClick={choices.retry}>
                    {L.form.retry}
                  </button>
                </div>
              )}
            </Filters>
          </ListPageShell.Toolbar>

          {reversedInAddress.length > 0 && (
            <div role="alert" className="mx-6 mt-2 flex flex-wrap items-center gap-3 text-sm text-red-700">
              {reversedInAddress.map((range) => (
                <p key={range}>{L.list.filters.reversed[range]}</p>
              ))}
              <button type="button" className={BTN_SECONDARY} onClick={handleResetFilters}>
                {L.list.clearFilters}
              </button>
            </div>
          )}

          {listFailed ? (
            <div role="alert" className="m-4 flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4">
              <AlertCircle className="h-5 w-5 flex-shrink-0 text-red-600" aria-hidden="true" />
              <p className="flex-1 text-sm text-red-700">{L.list.loadFailed}</p>
              <button
                type="button"
                className={BTN_SECONDARY}
                onClick={() => {
                  void listQ.refetch();
                  void otherQ.refetch();
                  void statsQ.refetch();
                }}
              >
                {L.list.retry}
              </button>
            </div>
          ) : (
            <div
              data-testid="stay-list-table"
              aria-busy={listQ.isPlaceholderData || undefined}
              className={listQ.isPlaceholderData ? 'opacity-60' : undefined}
            >
              <SelectAllMatchingNotice
                state={picked}
                pageTicked={selection.pageState === 'all'}
                rowsOnPage={items.length}
                total={total}
              />
              <ListPageShell.Table<StayListItem>
                state={
                  waiting ? 'loading' : items.length > 0 ? 'ready' : criteriaCount > 0 ? 'empty-filtered' : 'empty'
                }
                fixedLayout
                xuongDong
                stickyHeader
                scrollResetKey={JSON.stringify([kind, narrowed, order?.params, page])}
                compactOneLine
                matDo={matDo}
                onKeoGian={layout.datBeRong}
                onVeMacDinhCot={layout.xoaBeRong}
                datTongBeRong={layout.coGhiDeBeRong}
                columns={layout.visibleColumns}
                data={items}
                rowKey={(r) => r.id}
                rowTestId={(r) => `stay-row-${r.id}`}
                getRowClassName={(r) => (r.id === handoff.stayEntrySaved?.id ? STAY_SAVED_ROW_CLASS : '')}
                title={L.titles[REGISTER].list}
                totalCount={total}
                sortBy={order?.sortBy}
                sortOrder={order?.sortOrder}
                onSort={sort.onSort}
                onRowClick={rowClick.onRowClick}
                onRowDoubleClick={rowClick.onRowDoubleClick}
                rowHref={rowClick.rowHref}
                emptyState={{
                  title: L.list.empty(L.list.kinds[kind]),
                  description: create ? L.list.emptyHint : L.list.emptyReadOnly,
                  actionLabel: create ? L.list.create : undefined,
                  onAction: create,
                  // "Nhập từ Excel" is the other way to fill an empty register (AC-09).
                  secondary: mayImport ? { label: stayRegisterIo.import.open, onAction: () => setImporting(true) } : undefined,
                }}
                emptyFilteredState={{ onClearFilters: handleResetFilters }}
                bulkSelection={selection}
                bulkRowsLabel={stayRegisterIo.bulk.rowsLabel}
                bulkRowLabel={(r) => stayRegisterIo.bulk.rowLabel(r.code)}
              />
            </div>
          )}

          <ListPageShell.Pagination
            page={page}
            totalPages={Math.ceil(total / (listQ.data?.pageSize ?? 1))}
            totalCount={total}
            onPageChange={(next) => setParam('page', next > 1 ? String(next) : null)}
          />
        </>
      )}

      <BulkBar
        register={REGISTER}
        recordKind={kind}
        selection={selection}
        rows={picked.chosen}
        columns={layout.visibleColumns.map((c) => c.key).filter((key) => key !== 'actions')}
        canDelete={permissions === null || permissions.includes('delete:SuspensionEntry')}
        canArchive={mayEdit}
        onReview={
          permissions === null || permissions.includes('recordReview:SuspensionEntry')
            ? () => setReviewing(picked.chosen)
            : undefined
        }
        onChanged={refresh}
      />
      {reviewing && (
        <ReviewDialog
          target={{ kind: 'many', rows: reviewing.map(({ id, code, updatedAt, status }) => ({ id, code, updatedAt, status })) }}
          onClose={() => setReviewing(null)}
          onDone={() => {
            // At least one row has its review: the list and its counters read again at once.
            selection.clear();
            refresh();
          }}
        />
      )}
      {restoring && <ListRestoreDialog id={restoring} onClose={closeRestore} />}
      {lifecycle.dialog}
      {viewingHistory && (
        <ImportHistoryDialog
          register={REGISTER}
          onClose={() => setViewingHistory(false)}
          onOpenBatch={(batch) => {
            setViewingHistory(false);
            showBatch(batch.id, recordKindOfSheet(batch.sheetName));
          }}
        />
      )}
      {importing && (
        <ImportDialog
          onClose={() => setImporting(false)}
          onImported={(done) => {
            setImporting(false);
            showImportBatch(done);
          }}
        />
      )}
      {adding && (
        <AddFromRecordDialog
          register={REGISTER}
          recordKind={kind}
          onClose={() => setAdding(false)}
          onChanged={refresh}
        />
      )}
      {deleting && (
        <DeleteEntryDialog
          id={deleting}
          onClose={closeDelete}
          onReload={() => {
            closeDelete();
            refresh();
          }}
          onDone={(code) => {
            closeDelete();
            // The same place of the list, with the notice the form leaves after a delete (AC-70).
            navigate({ search: location.search }, { replace: true, state: { stayEntryDeleted: { code } } });
            qc.removeQueries({ queryKey: STAY_QUERY_KEYS.detail(deleting) });
            refresh();
          }}
        />
      )}
    </ListPageShell>
  );
}
