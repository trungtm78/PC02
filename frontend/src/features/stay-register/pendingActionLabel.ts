import { stayRegister as L } from '@/locales/stayRegister.vi';
import type { StayPendingAction } from './types';

/** "Đang chờ duyệt: <action name>" (AC-35), as the form, the case screens and the list word it. */
export const pendingActionLabel = ({ actionCode }: StayPendingAction): string =>
  L.pending.label(L.pending.actionNames[actionCode] ?? actionCode);
