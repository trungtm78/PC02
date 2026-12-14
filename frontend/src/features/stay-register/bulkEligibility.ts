/**
 * What a command on the ticked rows will do to each of them (AC-03, BR-19): whether it is taken is what the server says
 * of the row (`row.can`), and why not is read from the same facts the server's rules read. A row whose flags are not
 * known is left to the server, which judges every row on its own.
 */
import { stayRegisterIo } from '@/locales/stayRegisterIo.vi';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayEntryStatus, StaySource } from '@/shared/enums/generated';
import type { StayListItem } from './types';

const T = stayRegisterIo.bulk.eligibility;

const HAND_ENTERED: readonly StaySource[] = [StaySource.MANUAL, StaySource.EXCEL];

/** Why "Xoá" leaves the row, in the order of the server's rules; `null` when the row will be deleted. */
export function deleteRefusal(row: StayListItem): string | null {
  if (row.can?.delete !== false) return null;
  if (row.status !== StayEntryStatus.ACTIVE) return T.notInForce(L.status[row.status]);
  if (row.everLinked) return T.everLinked;
  if (!HAND_ENTERED.includes(row.source)) return T.notHandEntered;
  return T.outOfReachDelete;
}

/** Why "Lưu trữ" leaves the row; `null` when the row will be archived. */
export function archiveRefusal(row: StayListItem): string | null {
  if (row.can?.archive !== false) return null;
  if (row.status === StayEntryStatus.ACTIVE) return T.stillInForce;
  if (row.archivedAt) return T.alreadyArchived;
  return T.outOfReachArchive;
}
