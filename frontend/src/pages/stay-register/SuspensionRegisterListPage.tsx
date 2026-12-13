/**
 * /so-tam-dinh-chi — the suspension register, built from the parts of the shared list.
 *
 * Two tabs, one per kind of record, each with the number of its rows. The tab, the page and the search tags live in the
 * address (`stdc_loai`, `stdc_page`, `stdc_tk`). What a person may read is decided by the server.
 */
import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle, PauseCircle, Plus } from 'lucide-react';
import {
  DanhSachThe,
  ListPageShell,
  useListPageUrlState,
  useTheTimKiem,
} from '@/components/shared/ListPageShell';
import { TabBar } from '@/components/shared/TabBar';
import { A11Y_FOCUS_RING, BTN_PRIMARY, BTN_SECONDARY } from '@/constants/styles';
import { STAY_QUERY_KEYS, stayRegisterApi } from '@/features/stay-register/api';
import { suspensionColumns } from '@/features/stay-register/columns';
import { explainStayError } from '@/features/stay-register/errors';
import { STAY_SAVED_ROW_CLASS, handoffOf, stayListSearchKey } from '@/features/stay-register/formModel';
import { STAY_PATHS } from '@/features/stay-register/menu';
import type { StayListItem, StayListQuery } from '@/features/stay-register/types';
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

/** The values of the search tags that are chosen rather than typed, worded as the columns word them. */
const TAG_VALUES = {
  phanLoai: CAP_DO_TOI_PHAM_OPTIONS,
  trangThai: Object.values(StayEntryStatus).map((value) => ({ value, label: L.status[value] })),
};

function useRegisterPage(recordKind: StayRecordKind, page: number, tk: string[]) {
  const query: StayListQuery = {
    register: REGISTER,
    recordKind,
    ...(page > 1 ? { page } : {}),
    ...(tk.length ? { tk } : {}),
  };
  return useQuery({
    queryKey: STAY_QUERY_KEYS.list(query),
    queryFn: () => stayRegisterApi.list(query),
    staleTime: 10_000,
    retry: false,
  });
}

export default function SuspensionRegisterListPage() {
  const navigate = useNavigate();
  // Back from the form: the entry just saved is highlighted, the one just deleted named (AC-16, AC-70).
  const location = useLocation();
  const handoff = handoffOf(location.state);
  // Where the list is (tab, page, tags), for the form to come back to it.
  useEffect(() => {
    sessionStorage.setItem(stayListSearchKey(REGISTER), location.search);
  }, [location.search]);
  const url = useListPageUrlState(PREFIX);
  const { setParam, setParams } = url;
  const { permissions } = usePermission();
  // Unknown until the profile is loaded: shown, the server still refuses.
  const canCreate = permissions === null || permissions.includes('write:SuspensionEntry');

  const kind = url.getParam('loai') === StayRecordKind.CASE ? StayRecordKind.CASE : StayRecordKind.INCIDENT;
  const otherKind = kind === StayRecordKind.CASE ? StayRecordKind.INCIDENT : StayRecordKind.CASE;
  const page = Math.max(1, url.getNumberParam('page', 1));
  const search = useTheTimKiem({ prefix: PREFIX, khai: TIM_KIEM_SO_TAM_DINH_CHI, giaTriChon: TAG_VALUES });

  const listQ = useRegisterPage(kind, page, search.tkGui);
  // The number on the other tab: the total of its first page, under the same tags.
  const otherQ = useRegisterPage(otherKind, 1, search.tkGui);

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
  const pastTheEnd = page > 1 && items.length === 0 && total > 0;
  useEffect(() => {
    if (pastTheEnd) setParam('page', null);
  }, [pastTheEnd, setParam]);

  const columns = useMemo(() => suspensionColumns(kind), [kind]);
  const tabs = KINDS.map((id) => {
    const q = id === kind ? listQ : otherQ;
    return { id, label: L.list.kindTab(L.list.kinds[id], soLieuHienThi(q.data?.total, q.isError)) };
  });

  const create = canCreate ? () => navigate(PATHS.create) : undefined;
  const denied = listQ.isError && explainStayError(listQ.error).status === 403;

  return (
    <ListPageShell>
      <ListPageShell.Header
        icon={PauseCircle}
        title={L.titles[REGISTER].list}
        subtitle={L.description}
        actions={
          create && (
            <button
              type="button"
              data-testid="stay-create"
              className={`${BTN_PRIMARY} ${A11Y_FOCUS_RING} flex items-center gap-2`}
              onClick={create}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{L.list.create}</span>
            </button>
          )
        }
      />

      <TabBar
        tabs={tabs}
        activeTab={kind}
        onTabChange={(id) => setParams({ loai: id, page: null }, { history: 'push' })}
      />

      {(handoff.stayEntrySaved || handoff.stayEntryDeleted) && (
        <div role="status" data-testid="stay-list-notice" className="mx-6 mt-2 flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">
          <CheckCircle className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
          {handoff.stayEntrySaved
            ? pinned
              ? search.the.length > 0
                ? L.list.savedPinnedFiltered(handoff.stayEntrySaved.code)
                : L.list.savedPinned(handoff.stayEntrySaved.code)
              : L.list.saved(handoff.stayEntrySaved.code)
            : L.list.deleted(handoff.stayEntryDeleted?.code ?? '')}
        </div>
      )}

      {search.the.length > 0 && (
        <div data-testid="stay-list-tags" className="flex flex-wrap items-center gap-1.5 px-6 py-2 text-sm">
          <DanhSachThe the={search.the} khai={TIM_KIEM_SO_TAM_DINH_CHI} giaTriChon={TAG_VALUES} onBoThe={search.boThe} />
        </div>
      )}

      {listQ.isError ? (
        <div role="alert" className="m-4 flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4">
          <AlertCircle className="h-5 w-5 flex-shrink-0 text-red-600" aria-hidden="true" />
          <p className="flex-1 text-sm text-red-700">{denied ? L.forbidden : L.list.loadFailed}</p>
          {!denied && (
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
          )}
        </div>
      ) : (
        <ListPageShell.Table<StayListItem>
          state={
            listQ.isPending || pastTheEnd
              ? 'loading'
              : items.length > 0
                ? 'ready'
                : search.the.length > 0
                  ? 'empty-filtered'
                  : 'empty'
          }
          fixedLayout
          xuongDong
          columns={columns}
          data={items}
          rowKey={(r) => r.id}
          rowTestId={(r) => `stay-row-${r.id}`}
          getRowClassName={(r) => (r.id === handoff.stayEntrySaved?.id ? STAY_SAVED_ROW_CLASS : '')}
          title={L.titles[REGISTER].list}
          totalCount={total}
          emptyState={{
            title: L.list.empty(L.list.kinds[kind]),
            description: create ? L.list.emptyHint : L.list.emptyReadOnly,
            actionLabel: create ? L.list.create : undefined,
            onAction: create,
          }}
          emptyFilteredState={{ onClearFilters: search.xoaHet }}
        />
      )}

      <ListPageShell.Pagination
        page={page}
        totalPages={Math.ceil(total / (listQ.data?.pageSize ?? 1))}
        totalCount={total}
        onPageChange={(next) => setParam('page', next > 1 ? String(next) : null)}
      />
    </ListPageShell>
  );
}
