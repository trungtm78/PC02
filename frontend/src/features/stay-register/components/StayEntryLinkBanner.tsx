/**
 * The band on the form of an entry that has a counterpart in the other register (BR-33, AC-43, S-04): on a discontinuation
 * entry "Sinh từ bản ghi TDC-…", on the suspension entry that was moved on "Đã chuyển sang bản ghi DC-…", each a link to
 * that very entry. The server gives an end only to a reader of the other register (BR-18); the band asks the same of
 * the screen (the person reads that register and its switch is on, BR-39), so a person who may not open it sees nothing.
 */
import { Link } from 'react-router-dom';
import { ArrowRightLeft } from 'lucide-react';
import { stayDiscontinuation as D } from '@/locales/stayDiscontinuation.vi';
import { StayRegisterKind } from '@/shared/enums/generated';
import { STAY_PATHS } from '../menu';
import type { StayEntryLink, StayEntryLinks } from '../types';
import { useCanOpenRegister } from '../useRegisterLink';

function LinkBand({ link, text, testId }: { link: StayEntryLink; text: string; testId: string }) {
  return (
    <Link
      to={STAY_PATHS[link.register].view(link.id)}
      data-testid={testId}
      className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-900 hover:bg-blue-100"
    >
      <ArrowRightLeft className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
      {text}
    </Link>
  );
}

export function StayEntryLinkBanner({ register, links }: { register: StayRegisterKind; links: StayEntryLinks | undefined }) {
  const canOpenSuspension = useCanOpenRegister(StayRegisterKind.SUSPENSION);
  const canOpenDiscontinuation = useCanOpenRegister(StayRegisterKind.DISCONTINUATION);
  if (!links) return null;
  if (register === StayRegisterKind.DISCONTINUATION && links.previous && canOpenSuspension) {
    return <LinkBand link={links.previous} text={D.link.from(links.previous.code)} testId="stay-link-previous" />;
  }
  if (register === StayRegisterKind.SUSPENSION && links.continuedBy && canOpenDiscontinuation) {
    return <LinkBand link={links.continuedBy} text={D.link.continued(links.continuedBy.code)} testId="stay-link-continued" />;
  }
  return null;
}
