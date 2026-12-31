import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatHoSoCode } from '@/components/shared/ListPageShell/hoSoCode';
import { petitionForm } from '@/locales/petitionForm.vi';

const L = petitionForm.remove;

interface DeletionFacts {
  name: string;
  reports: number;
  /** `null`: the person may not read the files of the petition. */
  files: number | null;
  incident: string | null;
  case: string | null;
}

interface PetitionAnswer {
  stt: string;
  senderName: string | null;
  senderIsAnonymous?: boolean;
  linkedIncident?: { code: string; name: string } | null;
  linkedCase?: { name: string } | null;
}

async function readFacts(id: string): Promise<DeletionFacts> {
  const [petition, results, files] = await Promise.all([
    api.get<{ data: PetitionAnswer }>(`/petitions/${id}`).then((r) => r.data.data),
    api.get<{ total: number }>(`/petitions/${id}/results`, { params: { limit: 1 } }).then((r) => r.data.total),
    api.get<{ total: number }>('/documents', { params: { petitionId: id, limit: 1 } }).then(
      (r) => r.data.total,
      () => null,
    ),
  ]);
  const { linkedIncident, linkedCase } = petition;
  return {
    name: L.petition(
      formatHoSoCode(petition.stt),
      petition.senderName?.trim() || (petition.senderIsAnonymous ? L.anonymous : ''),
    ),
    reports: results,
    files,
    incident: linkedIncident ? `${formatHoSoCode(linkedIncident.code)}, ${linkedIncident.name}` : null,
    case: linkedCase ? linkedCase.name : null,
  };
}

/**
 * What the confirmation of a deletion says about a petition (BH-37): which one, and what goes with it. `onReady` tells
 * the dialog when it has been said: nobody confirms the loss of reports they have not been told about.
 */
export function PetitionDeletionFacts({ id, onReady }: { id: string; onReady: (ready: { name: string } | null) => void }) {
  const [facts, setFacts] = useState<DeletionFacts | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const again = useCallback(() => {
    setFailed(false);
    setRound((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    onReady(null);
    readFacts(id).then(
      (read) => {
        if (!active) return;
        setFacts(read);
        onReady({ name: read.name });
      },
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, [id, round, onReady]);

  if (failed)
    return (
      <p role="alert" className="mt-2 text-sm text-red-700" data-testid="xoa-don-loi-tai">
        {L.failed}{' '}
        <button type="button" onClick={again} className="font-medium underline">
          {L.retry}
        </button>
      </p>
    );
  if (!facts) return <p className="mt-2 text-sm text-slate-500">{L.loading}</p>;

  const lost = [
    ...(facts.reports > 0 ? [L.reports(facts.reports)] : []),
    ...(facts.files === null ? [L.unknownFiles] : facts.files > 0 ? [L.files(facts.files)] : []),
  ];
  return (
    <div className="mt-2 space-y-1.5 text-sm text-slate-700" data-testid="xoa-don-he-qua">
      <p className={lost.length > 0 ? 'font-medium text-red-700' : ''}>{lost.length > 0 ? L.goesWithIt(lost) : L.nothing}</p>
      {facts.incident && <p>{L.linkedIncident(facts.incident)}</p>}
      {facts.case && <p>{L.linkedCase(facts.case)}</p>}
    </div>
  );
}
