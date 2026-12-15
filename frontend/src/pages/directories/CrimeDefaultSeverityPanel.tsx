import { useMemo, useState } from 'react';
import { Loader2, Save, Search, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { extractApiError } from '@/lib/api-errors';
import { FKSelect } from '@/components/FKSelect';
import { LoadErrorBanner } from '@/components/shared/LoadErrorBanner';
import { visibleCrimes, type CrimeOption } from '@/components/crime-select-utils';
import { CRIME_OPTIONS_KEY, useCrimeOptions } from '@/hooks/useCrimeOptions';
import { CAP_DO_TOI_PHAM_LABEL, CAP_DO_TOI_PHAM_OPTIONS } from '@/shared/enums/status-labels';
import { crimeDefaults as t } from '@/locales/crimeDefaults.vi';

interface Props {
  /** May the signed-in person edit the directories (same right as editing any directory item). */
  canEdit: boolean;
}

/**
 * The crime articles with their default gravity, on the Directories screen (BR-22, AC-14). An article can be given a
 * default, changed, and cleared again (an empty `FKSelect`, or the "Bỏ mức" button). The edit changes only the article:
 * records already saved keep their own gravity.
 */
export function CrimeDefaultSeverityPanel({ canEdit }: Props) {
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useCrimeOptions();
  const all = useMemo(() => (Array.isArray(data) ? data : []), [data]);
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const rows = useMemo(() => visibleCrimes(all, { search, showAll: true }), [all, search]);

  async function put(crime: CrimeOption, defaultSeverity: string | null): Promise<boolean> {
    setBusyId(crime.id);
    setError('');
    try {
      await api.patch(`/crimes/${crime.id}/default-severity`, { defaultSeverity });
      await queryClient.invalidateQueries({ queryKey: CRIME_OPTIONS_KEY });
      return true;
    } catch (e) {
      setError(extractApiError(e, t.saveFailed).messages.join(', '));
      return false;
    } finally {
      setBusyId(null);
    }
  }

  function startEdit(crime: CrimeOption) {
    setError('');
    setEditingId(crime.id);
    setDraft(crime.defaultSeverity ?? '');
  }

  async function save(crime: CrimeOption) {
    if (await put(crime, draft === '' ? null : draft)) setEditingId(null);
  }

  return (
    <div className="bg-white rounded-lg border border-slate-200" data-testid="crime-default-panel">
      <div className="p-4 border-b border-slate-200 bg-slate-50">
        <h2 className="font-semibold text-slate-800">{t.heading}</h2>
        <p className="text-sm text-slate-600 mt-1">{t.intro}</p>
        <div className="relative mt-3">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" aria-hidden="true" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={t.searchLabel}
            placeholder={t.searchPlaceholder}
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            data-testid="crime-default-search"
          />
        </div>
      </div>

      {error && (
        <p role="alert" className="px-4 py-2 text-sm text-red-700 bg-red-50 border-b border-red-100" data-testid="crime-default-error">
          {error}
        </p>
      )}
      {isError && <LoadErrorBanner error={t.loadRetry} what={t.loadWhat} data-testid="crime-default-load-error" />}

      {isLoading ? (
        <div className="p-6 flex items-center justify-center text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin mr-2" aria-hidden="true" />
          {t.loading}
        </div>
      ) : rows.length === 0 ? (
        <div className="p-6 text-center text-sm text-slate-500">{t.empty}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-4 py-2 font-medium">{t.columnArticle}</th>
                <th className="px-4 py-2 font-medium">{t.columnAbbreviation}</th>
                <th className="px-4 py-2 font-medium w-64">{t.columnSeverity}</th>
                {canEdit && <th className="px-4 py-2 font-medium w-44">{t.columnActions}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((crime) => {
                const editing = editingId === crime.id;
                const busy = busyId === crime.id;
                return (
                  <tr key={crime.id} data-testid={`crime-default-row-${crime.code}`}>
                    <td className="px-4 py-2 text-slate-800">{t.articleLabel(crime.articleNo, crime.name)}</td>
                    <td className="px-4 py-2 text-slate-600">{crime.abbreviation}</td>
                    <td className="px-4 py-2">
                      {editing ? (
                        <FKSelect
                          label={t.fieldLabel}
                          value={draft}
                          onChange={setDraft}
                          options={CAP_DO_TOI_PHAM_OPTIONS}
                          placeholder={t.fieldPlaceholder}
                          searchPlaceholder={t.fieldSearchPlaceholder}
                          testId={`crime-default-select-${crime.code}`}
                        />
                      ) : crime.defaultSeverity ? (
                        <span data-testid={`crime-default-value-${crime.code}`}>
                          {CAP_DO_TOI_PHAM_LABEL[crime.defaultSeverity]}
                        </span>
                      ) : (
                        <span className="text-slate-400" data-testid={`crime-default-value-${crime.code}`}>
                          {t.notSet}
                        </span>
                      )}
                    </td>
                    {canEdit && (
                      <td className="px-4 py-2">
                        <div className="flex gap-2">
                          {editing ? (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void save(crime)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-[#003973] text-white rounded-md disabled:opacity-60"
                                data-testid={`crime-default-save-${crime.code}`}
                              >
                                {busy ? <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> : <Save className="w-3 h-3" aria-hidden="true" />}
                                {t.save}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setEditingId(null)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-300 rounded-md"
                                data-testid={`crime-default-cancel-${crime.code}`}
                              >
                                <X className="w-3 h-3" aria-hidden="true" />
                                {t.cancel}
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => startEdit(crime)}
                                aria-label={t.editFor(crime.articleNo)}
                                className="px-2.5 py-1 text-xs border border-slate-300 rounded-md hover:bg-slate-50"
                                data-testid={`crime-default-edit-${crime.code}`}
                              >
                                {t.edit}
                              </button>
                              {crime.defaultSeverity && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void put(crime, null)}
                                  aria-label={t.clearFor(crime.articleNo)}
                                  className="px-2.5 py-1 text-xs border border-slate-300 rounded-md hover:bg-slate-50"
                                  data-testid={`crime-default-clear-${crime.code}`}
                                >
                                  {t.clear}
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
