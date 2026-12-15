/**
 * What is typed on the entry form and not saved. The form starts again on every new stamp of the entry (a review recorded
 * from it, a reload after a refused command), so this is held above the form and handed to the one started next.
 */
import { accusedRowsFrom, sameAccused, type AccusedRow } from './accusedModel';
import { formFromEntry, type StayFormState } from './formModel';
import type { StayEntryDetail } from './types';

/** The entry as the person read it before typing: the stamp the save is sent with (BR-20), and its status. */
export interface ReadStamp {
  stamp: string;
  status: StayEntryDetail['status'];
}

export interface UnsavedForm {
  read: ReadStamp;
  start: StayFormState;
  form: StayFormState;
  accusedStart: AccusedRow[];
  accused: AccusedRow[];
}

/**
 * The stamp a form started on `detail` saves with. The newer one only when the entry still holds what the typed values
 * were typed over: with another change in it, the old one stays, so the server refuses the save and nothing of the other
 * person is overwritten unsaid (AC-20).
 */
export function readStampOf(detail: StayEntryDetail, unsaved: UnsavedForm | null): ReadStamp {
  const fresh: ReadStamp = { stamp: detail.updatedAt, status: detail.status };
  if (!unsaved) return fresh;
  const untouched =
    detail.canEdit &&
    detail.status === unsaved.read.status &&
    JSON.stringify(formFromEntry(detail)) === JSON.stringify(unsaved.start) &&
    sameAccused(accusedRowsFrom(detail.accused ?? []), unsaved.accusedStart);
  return untouched ? fresh : unsaved.read;
}
