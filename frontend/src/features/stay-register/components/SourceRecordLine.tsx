/** The incident or case an entry is about: named and linked, or said to be deleted (BR-18, AC-103). */
import { formatHoSoCode } from '@/components/shared/ListPageShell/hoSoCode';
import type { MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayRecordKind } from '@/shared/enums/generated';
import type { StaySourceRecord } from '../types';

const PAGE_OF: Record<StayRecordKind, string> = {
  [StayRecordKind.INCIDENT]: '/vu-viec',
  [StayRecordKind.CASE]: '/cases',
};

interface Props {
  record: StaySourceRecord;
  masked: readonly string[];
  /** A screen that guards its own way out may prevent the event; the form's guard (`useLeaveGuard`) needs none. */
  onFollow?: (event: MouseEvent) => void;
}

export function SourceRecordLine({ record, masked, onFollow }: Props) {
  const kind = L.list.kinds[record.kind];
  // A case may hide either from this person: what remains is shown, and that something is hidden.
  const parts = [formatHoSoCode(record.code), record.name].filter(Boolean);
  const hidden = masked.includes('sourceCode') || masked.includes('sourceName') ? [L.restricted] : [];
  const named = [...parts, ...hidden].join(' · ');
  const linkText = [...(parts.length > 0 ? parts : [L.form.sourceRecord.open(kind)]), ...hidden].join(' · ');
  return (
    <p data-testid="stay-source-record">
      {L.form.sourceRecord.label(kind)}{' '}
      {record.deleted ? (
        <>
          {named && `${named} — `}
          <span className="text-slate-500">{L.form.sourceRecord.deleted}</span>
        </>
      ) : (
        <Link
          to={`${PAGE_OF[record.kind]}/${encodeURIComponent(record.id)}`}
          className="text-blue-700 underline"
          onClick={onFollow}
        >
          {linkText}
        </Link>
      )}
    </p>
  );
}
