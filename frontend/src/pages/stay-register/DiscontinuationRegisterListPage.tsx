/**
 * /so-dinh-chi — the discontinuation register (S-03, AC-10): the list of the suspension register with the columns of
 * cases, no tab of the kind of record (only cases are discontinued, BR-01), the words of the limitation instead of the
 * alert levels (BR-29, AC-97) and its own six cards. The body is `RegisterListView`; this file says only which register
 * it is.
 */
import { Archive, CheckCircle, Clock, PauseCircle, TimerOff, Undo2, Unlink } from 'lucide-react';
import { discontinuationColumns } from '@/features/stay-register/columns';
import { DISCONTINUATION_LIST_FILTERS } from '@/features/stay-register/list-filters';
import type { StayDiscontinuationCardKey } from '@/features/stay-register/types';
import { stayDiscontinuation } from '@/locales/stayDiscontinuation.vi';
import { StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { RegisterListView, type RegisterCard, type RegisterListScreen } from './RegisterListView';

/** The look of each card: the colour says what the card means, the words and the number say it too. */
const CARD_LOOK: Record<StayDiscontinuationCardKey, Omit<RegisterCard, 'key' | 'label'>> = {
  active: { icon: CheckCircle, iconBgClass: 'bg-green-50', iconColorClass: 'text-green-600', valueColorClass: 'text-green-700' },
  running: { icon: Clock, iconBgClass: 'bg-blue-50', iconColorClass: 'text-blue-600', valueColorClass: 'text-blue-700' },
  expired: { icon: TimerOff, iconBgClass: 'bg-slate-100', iconColorClass: 'text-slate-600', valueColorClass: 'text-slate-700' },
  unlinked: { icon: Unlink, iconBgClass: 'bg-blue-50', iconColorClass: 'text-blue-600', valueColorClass: 'text-blue-700' },
  restored: { icon: Undo2, iconBgClass: 'bg-slate-100', iconColorClass: 'text-slate-600', valueColorClass: 'text-slate-700' },
  archived: { icon: Archive, iconBgClass: 'bg-slate-100', iconColorClass: 'text-slate-500', valueColorClass: 'text-slate-600' },
};

const CARDS: readonly RegisterCard[] = (Object.keys(CARD_LOOK) as StayDiscontinuationCardKey[]).map((key) => ({
  key,
  label: stayDiscontinuation.list.cards[key],
  ...CARD_LOOK[key],
}));

// The keys are literals here: the gates of the list screens read them from the source of the screen.
const SCREEN: RegisterListScreen = {
  register: StayRegisterKind.DISCONTINUATION,
  prefix: 'sdc',
  layoutKey: 'stay-discontinuation',
  rowClickKey: 'SO_DINH_CHI',
  subject: 'DiscontinuationEntry',
  kinds: [StayRecordKind.CASE],
  columns: () => discontinuationColumns(),
  filters: DISCONTINUATION_LIST_FILTERS,
  cards: CARDS,
  cardsGrid: 'grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4 px-6 py-4',
  description: stayDiscontinuation.description,
  icon: PauseCircle,
};

export default function DiscontinuationRegisterListPage() {
  return <RegisterListView screen={SCREEN} />;
}
