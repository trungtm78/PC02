import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { extractApiError } from '@/lib/api-errors';
import { formatVNDate } from '@/lib/dates';
import { formatHoSoCode } from '@/components/shared/ListPageShell/hoSoCode';
import { petitionForm } from '@/locales/petitionForm.vi';

const L = petitionForm.source;

/**
 * The petition an incident or a case was made from (BH-36). Read by its id: the pickers list only petitions still free
 * to be linked, so the one this record already took is never among them.
 */
export function SourcePetitionLine({ petitionId }: { petitionId: string }) {
  const { data, error, isPending } = useQuery({
    queryKey: ['petitions', 'source', petitionId],
    queryFn: () =>
      api
        .get<{ data?: { stt: string; senderName?: string | null; receivedDate?: string | null } | null }>(`/petitions/${petitionId}`)
        .then((r) => r.data?.data ?? null),
    retry: false,
  });
  const status = error ? extractApiError(error).status : undefined;
  const sentence = isPending
    ? L.loading
    : status === 403
      ? L.notReadable
      : status === 404
        ? L.missing
        : !data?.stt
          ? L.failed
          : null;
  return (
    <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-slate-800" data-testid="source-petition">
      <span className="font-semibold">{L.label}:</span>{' '}
      {sentence ??
        [formatHoSoCode(data?.stt), data?.senderName, data?.receivedDate && formatVNDate(data.receivedDate)].filter(Boolean).join(', ')}
      {!sentence && (
        <Link to={`/petitions/${petitionId}`} className="ml-3 font-medium text-blue-700 hover:underline">
          {L.open}
        </Link>
      )}
    </div>
  );
}
