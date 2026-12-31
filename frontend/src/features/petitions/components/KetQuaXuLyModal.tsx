import { useRef, useState } from 'react';
import { Save } from 'lucide-react';
import { EntityDocumentsTab, type EntityDocumentsHandle } from '@/components/documents/EntityDocumentsTab';
import { formatHoSoCode } from '@/components/shared/ListPageShell/hoSoCode';
import { Modal } from '@/components/shared/Modal';
import { BTN_PRIMARY, BTN_SECONDARY } from '@/constants/styles';
import { LOAI_TEP_KET_QUA } from '@/features/petitions/loai-tep.def';
import { formatVNTime } from '@/lib/dates';
import { useLeaveGuard } from '@/lib/useLeaveGuard';
import { randomUUID } from '@/lib/uuid';
import { petitionResults } from '@/locales/petitionResults.vi';
import {
  RESULT_MAX_LENGTH,
  isRefused,
  isUnanswered,
  petitionResultsApi,
  resultErrorText,
  type PetitionAfterResult,
} from '../api/petitionResults';
import { clearResultDraft, readResultDraft, writeResultDraft, type ResultAttempt } from '../resultDraft';
import { ResultHistory } from './ResultHistory';
import { useResultHistory } from './useResultHistory';

const L = petitionResults.popup;

export interface KetQuaXuLyModalProps {
  petitionId: string;
  /** The petition's own number, as stored. */
  stt: string;
  senderName: string;
  /** Whether the person may report a result on THIS petition; without it the popup is the history alone. */
  canReport: boolean;
  /** Said in place of the input when there is none. */
  readOnlyNote?: string;
  onClose: () => void;
  /** A result was saved: what the petition carries now, for the row or the form behind. */
  onSaved: (petition: PetitionAfterResult) => void;
  /** The server refused the report: what the screen behind offers on this petition is out of date. */
  onRefused?: () => void;
}

/** What the last save did, for the line above the buttons. `files`: uploaded with it; `left`: still to upload. */
interface Saved {
  at: string;
  files: number;
  left: number;
}

/**
 * The processing results of a petition: report one, read the ones before (SPEC L2, S-02).
 *
 * The input always starts EMPTY: a report is added, never edited, so showing the current one there would invite the
 * person to "correct" it and add a near copy. What is typed is mirrored to the tab's storage at every key, because an
 * expired session leaves the page at once, without a chance to save anything.
 */
export function KetQuaXuLyModal({
  petitionId,
  stt,
  senderName,
  canReport,
  readOnlyNote = petitionResults.form.viewOnly,
  onClose,
  onSaved,
  onRefused,
}: KetQuaXuLyModalProps) {
  const [draft] = useState(() => (canReport ? readResultDraft(petitionId) : null));
  const [text, setText] = useState(draft?.text ?? '');
  const [restored, setRestored] = useState(draft !== null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<Saved | null>(null);
  const files = useRef<EntityDocumentsHandle>(null);
  const [filesChosen, setFilesChosen] = useState(0);
  const [uploading, setUploading] = useState(false);
  const attempt = useRef<ResultAttempt | null>(draft?.attempt ?? null);
  /** Synchronous: two clicks in one tick both see the button enabled. */
  const busy = useRef(false);
  const history = useResultHistory(petitionId);

  const content = text.trim();
  const tooLong = content.length > RESULT_MAX_LENGTH;
  const dirty = canReport && content !== '';
  useLeaveGuard(dirty || filesChosen > 0, L.confirmLeave);

  const type = (value: string) => {
    setText(value);
    setError('');
    setSaved(null);
    setRestored(false);
    writeResultDraft(petitionId, { text: value, attempt: attempt.current });
  };

  const save = async () => {
    if (busy.current || !dirty || tooLong) return;
    busy.current = true;
    setSaving(true);
    setError('');
    setSaved(null);
    // The same text again is the same intended save (its first answer may have been lost on the way back); a text that
    // was changed is a new one, and under the old key the server would answer the old entry and drop the change.
    if (attempt.current?.content !== content) attempt.current = { content, requestKey: randomUUID() };
    writeResultDraft(petitionId, { text, attempt: attempt.current });
    try {
      const answer = await petitionResultsApi.add(petitionId, attempt.current);
      attempt.current = null;
      clearResultDraft(petitionId);
      setText('');
      setRestored(false);
      const at = answer.data.reportedAt ?? answer.petition.ketQuaBaoCaoLuc ?? '';
      setSaved({ at, files: 0, left: 0 });
      history.add(answer.data);
      onSaved(answer.petition);
      // The files chosen for this report go after it: the report is kept whatever becomes of them, and what is left is
      // sent again on its own, never with a second report.
      if (filesChosen > 0 && files.current) {
        setUploading(true);
        const { uploaded, failed } = await files.current.uploadPending();
        setSaved({ at, files: uploaded, left: failed.length });
      }
    } catch (err: unknown) {
      setError(filesChosen > 0 ? `${resultErrorText(err)} ${L.filesStillChosen}` : resultErrorText(err));
      if (isRefused(err)) onRefused?.();
      // It may have been saved with the answer lost on the way: the history tells, before the person tries again.
      if (isUnanswered(err)) history.reload();
    } finally {
      busy.current = false;
      setSaving(false);
      setUploading(false);
    }
  };

  const close = () => {
    const question = saving
      ? L.confirmCloseWhileSaving
      : dirty && filesChosen > 0
        ? L.confirmDiscardBoth(filesChosen)
        : dirty
          ? L.confirmDiscard
          : filesChosen > 0
            ? L.confirmDiscardFiles(filesChosen)
            : null;
    if (question && !window.confirm(question)) return;
    if (dirty) clearResultDraft(petitionId);
    onClose();
  };

  const notice = error ? (
    <p role="alert" className="text-sm text-red-700" data-testid="loi-ket-qua-xu-ly">
      {error}
    </p>
  ) : saved && saved.left > 0 && filesChosen > 0 ? (
    <p role="alert" className="text-sm text-amber-800" data-testid="con-tep-chua-tai">
      {L.filesLeft(formatVNTime(saved.at), Math.min(saved.left, filesChosen))}
    </p>
  ) : saved ? (
    <p role="status" className="text-sm font-medium text-green-700" data-testid="da-luu-ket-qua">
      {saved.files > 0 ? L.savedWithFiles(formatVNTime(saved.at), saved.files) : L.saved(formatVNTime(saved.at))}
    </p>
  ) : null;

  return (
    <Modal
      open
      onClose={close}
      title={L.title(formatHoSoCode(stt), senderName)}
      maxWidth="max-w-3xl"
      notice={notice}
      footer={
        <>
          {canReport && <p className="mr-auto self-center text-sm text-slate-600">{L.finalNote}</p>}
          <button type="button" onClick={close} className={BTN_SECONDARY} data-testid="btn-dong-ket-qua">
            {L.close}
          </button>
          {canReport && (
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving || !dirty || tooLong}
              className={`${BTN_PRIMARY} flex flex-shrink-0 items-center gap-2 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-60`}
              data-testid="btn-luu-ket-qua"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {uploading ? L.uploading : saving ? L.saving : L.save}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-5" data-testid="modal-ket-qua-xu-ly">
        {canReport ? (
          <div>
            <label htmlFor="petition-result-input" className="mb-1.5 block text-sm font-medium text-slate-700">
              {L.label} <span className="text-red-500">*</span>
            </label>
            {restored && (
              <p role="status" className="mb-1.5 text-sm text-amber-800" data-testid="khoi-phuc-ket-qua">
                {L.restored}
              </p>
            )}
            <textarea
              id="petition-result-input"
              rows={5}
              required
              value={text}
              readOnly={saving}
              onChange={(e) => type(e.target.value)}
              aria-invalid={tooLong}
              aria-describedby="petition-result-counter"
              className="w-full rounded-lg border border-slate-300 px-4 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-blue-500 sm:text-sm"
              placeholder={L.placeholder}
              data-testid="o-ket-qua-xu-ly"
            />
            <p
              id="petition-result-counter"
              className={`mt-1 text-xs ${tooLong ? 'text-red-700' : 'text-slate-500'}`}
              data-testid="dem-ky-tu-ket-qua"
            >
              {L.counter(content.length, RESULT_MAX_LENGTH)}
              {tooLong && `. ${L.tooLong(RESULT_MAX_LENGTH)}`}
            </p>
          </div>
        ) : (
          <p className="text-sm text-slate-600" data-testid="chi-xem-ket-qua">
            {readOnlyNote}
          </p>
        )}

        <ResultHistory history={history} />

        {canReport && filesChosen > 0 && !saving && !(saved && saved.left > 0) && (
          <p role="status" className="text-sm text-amber-800" data-testid="tep-cho-tai-len">
            {L.filesGoWithSave(filesChosen)}
          </p>
        )}
        <EntityDocumentsTab
          handle={files}
          onPendingChange={setFilesChosen}
          entityKind="petition"
          entityId={petitionId}
          chiXem={!canReport}
          chiLoai={[LOAI_TEP_KET_QUA]}
          loaiMacDinh={LOAI_TEP_KET_QUA}
          tieuDe={L.files}
        />
      </div>
    </Modal>
  );
}
