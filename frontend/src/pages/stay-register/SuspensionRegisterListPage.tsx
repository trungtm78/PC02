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
import { AlertCircle, CheckCircle, PauseCircle, Plus, RefreshCw } from 'lucide-react';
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
import { TabBar } from '@/components/shared/TabBar';
import { A11Y_FOCUS_RING, BTN_PRIMARY, BTN_SECONDARY } from '@/constants/styles';
import { Filters } from '@/features/_shared/list-filters/Filters';
import { useListFilters } from '@/features/_shared/list-filters/useListFilters';
import { RowActions } from '@/features/_shared/row-actions/RowActions';
import type { ActionContext } from '@/features/_shared/row-actions/registry';
import { STAY_QUERY_KEYS, stayRegisterApi } from '@/features/stay-register/api';
import { suspensionColumns } from '@/features/stay-register/columns';
import { DeleteEntryDialog } from '@/features/stay-register/components/DeleteEntryDialog';
import { ListRestoreDialog } from '@/features/stay-register/components/ListRestoreDialog';
import { StayExportButtons } from '@/features/stay-register/components/StayExportButtons';
import { explainStayError } from '@/features/stay-register/errors';
import { STAY_SAVED_ROW_CLASS, handoffOf, stayListSearchKey } from '@/features/stay-register/formModel';
import {
  STAY_LIST_FILTERS,
  reversedRanges,
import { useBulkSelection } from '@/features/_shared/bulk/useBulkSelection';
  stayFilterQuery,
  type StayFilterValue,
} from '@/features/stay-register/list-filters';
import { STAY_PATHS } from '@/features/stay-register/menu';
import { stayRowActions } from '@/features/stay-register/row-actions';
import type { StayListItem, StayListQuery } from '@/features/stay-register/types';
import { BulkBar } from '@/features/stay-register/components/BulkBar';
import { useStayFilterChoices } from '@/features/stay-register/useStayChoices';
import { useBamDong } from '@/hooks/useBamDong';
import { useListShortcuts } from '@/hooks/useListShortcuts';
import { usePermission } from '@/hooks/usePermission';
import { soLieuHienThi } from '@/lib/soLieuHienThi';
import { stayRegister as L } from '@/locales/stayRegister.vi';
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

/** The modals of the record lists (assign, delete with a reason, print documents) are not this screen's. */
const NO_MODAL = { open: () => undefined };

/** The values of the search tags that are chosen rather than typed, worded as the columns word them. */
const TAG_VALUES = {
  phanLoai: CAP_DO_TOI_PHAM_OPTIONS,
  trangThai: Object.values(StayEntryStatus).map((value) => ({ value, label: L.status[value] })),
};
import { stayRegisterIo } from '@/locales/stayRegisterIo.vi';

function useRegisterPage(query: StayListQuery) {
  return useQuery({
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
  const narrowed = { ...filterQuery, ...(search.tkGui.length ? { tk: search.tkGui } : {}) };
  /** The criteria that narrow the list now: what a tag in red or a refused value asks is not one of them. */
  const activeFilterCount = Object.keys(filterQuery).length + search.theHopLe.length;

  // The entry whose restore or delete dialog is open. The dialogs are drawn by the page, not inside the row: a click in
  // them must not reach the row.
  const [restoring, setRestoring] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const closeDelete = useCallback(() => setDeleting(null), []);
  const closeRestore = useCallback(() => setRestoring(null), []);
  const mayEdit = permissions === null || permissions.includes('edit:SuspensionEntry');
  const columns = useMemo(() => {
    const actions = stayRowActions(
      { edit: mayEdit },
      { restore: (r) => setRestoring(r.id), delete: (r) => setDeleting(r.id) },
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
  }, [kind, mayEdit, navigate]);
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

  const listQ = useRegisterPage({
    register: REGISTER,
    recordKind: kind,
    ...narrowed,
    ...order?.params,
    ...(page > 1 ? { page } : {}),
  });
  // The number on the other tab: the total of its first page, under the same tags and filters.
  const otherQ = useRegisterPage({ register: REGISTER, recordKind: otherKind, ...narrowed });
  const denied = listQ.isError && explainStayError(listQ.error).status === 403;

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
  // A page that no longer exists (an old address, rows removed meanwhile) is not an empty register.
  const pastTheEnd = !listQ.isPlaceholderData && page > 1 && items.length === 0 && total > 0;
  useEffect(() => {
    if (pastTheEnd) setParam('page', null);
  }, [pastTheEnd, setParam]);
  // An empty answer being replaced says nothing yet about the rows asked for.
  const waiting = listQ.isPending || pastTheEnd || (listQ.isPlaceholderData && items.length === 0);

  const tabs = KINDS.map((id) => {
    const q = id === kind ? listQ : otherQ;
    return { id, label: L.list.kindTab(L.list.kinds[id], soLieuHienThi(q.data?.total, q.isError)) };
  });

  // Unknown until the profile is loaded: shown, the server still refuses; after a refusal to read, not shown.
  const canCreate = permissions === null ? !denied : permissions.includes('write:SuspensionEntry');
  const create = canCreate ? () => navigate(PATHS.create) : undefined;
  const refresh = () => void qc.invalidateQueries({ queryKey: STAY_QUERY_KEYS.all });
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

  const choices = useStayFilterChoices();
  const reversed = reversedRanges(listFilters.draft);
  // A range of the address is said outside the panel, which is closed when the screen opens; the panel says the rest.
  const reversedInAddress = reversedRanges(applied);
  // No list of import batches to choose from: the box only shows the batches the address already names.
  const batches = applied.importBatchId ?? [];
  const showBatches = batches.length > 0 || !!listFilters.draft.importBatchId?.length;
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
                data-testid="stay-create"
                className={`${BTN_PRIMARY} ${A11Y_FOCUS_RING} flex items-center gap-2`}
                onClick={create}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{L.list.create}</span>
                <ShortcutHint action="newRecord" className="ml-1" />
  // The rows ticked for the bar of bulk commands; a new page, tab, filter or order starts a new selection.
  const selection = useBulkSelection<StayListItem>({
    rowKey: 'id',
    pageRows: items,
    resetKey: JSON.stringify([kind, narrowed, order?.params, page]),
  });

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
            activeFilterCount={activeFilterCount}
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
              registry={STAY_LIST_FILTERS}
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
                importBatchId: batches.map((id) => ({ value: id, label: L.list.filters.batch(id) })),
              }}
              hiddenKeys={showBatches ? undefined : ['importBatchId']}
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

          {listQ.isError ? (
            <div role="alert" className="m-4 flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4">
              <AlertCircle className="h-5 w-5 flex-shrink-0 text-red-600" aria-hidden="true" />
              <p className="flex-1 text-sm text-red-700">{L.list.loadFailed}</p>
              <button
                type="button"
                className={BTN_SECONDARY}
                onClick={() => {
                  void listQ.refetch();
                  void otherQ.refetch();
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
              <ListPageShell.Table<StayListItem>
                state={
                  waiting ? 'loading' : items.length > 0 ? 'ready' : activeFilterCount > 0 ? 'empty-filtered' : 'empty'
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
                }}
                emptyFilteredState={{ onClearFilters: handleResetFilters }}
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

      {restoring && <ListRestoreDialog id={restoring} onClose={closeRestore} />}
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
                bulkSelection={selection}
                bulkRowsLabel={stayRegisterIo.bulk.rowsLabel}
                bulkRowLabel={(r) => stayRegisterIo.bulk.rowLabel(r.code)}
      <BulkBar
        register={REGISTER}
        recordKind={kind}
        selection={selection}
        rows={items}
        columns={layout.visibleColumns.map((c) => c.key).filter((key) => key !== 'actions')}
        canDelete={permissions === null || permissions.includes('delete:SuspensionEntry')}
        onChanged={refresh}
      />
