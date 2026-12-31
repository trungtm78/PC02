/**
 * "Cập nhật liên hệ" of an approved request. Only the fields typed in are sent, with the stamp the dialog read. A
 * conflict keeps what was typed; "Tải lại" reads the request again: a field not typed in takes the newer value, a field
 * typed in keeps the typing and says the newer value under it. Closing with something typed asks first; so does clearing a
 * stored value, which nothing else keeps (BR-23: neither the audit log nor the "updated by" line holds it).
 */
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/shared/Modal';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD_ERROR_TEXT, INPUT_BASE, LABEL_BASE } from '@/constants/styles';
import { useDauHieuDangSua } from '@/lib/cap-nhat/formDoDang';
import { useLeaveGuard } from '@/lib/useLeaveGuard';
import { wardAssignments as L } from '@/locales/wardAssignments.vi';
import { wardAssignmentsApi, WARD_QUERY_KEYS } from '../api';
import { badPhones, CONTACT_FIELDS, CONTACT_PEOPLE, contactValues, plainSpaces, type ContactField, type ContactValues } from '../contacts';
import { explainWardError } from '../errors';
import type { WardAssignmentDetail, WardContactsInput } from '../types';

const C = L.contacts;

interface ContactsDialogProps {
  detail: WardAssignmentDetail;
  onClose: () => void;
  onSaved: () => void;
}

export function ContactsDialog({ detail, onClose, onSaved }: ContactsDialogProps) {
  const qc = useQueryClient();
  // What the typing started from, and the stamp it was read with: replaced only by "Tải lại".
  const [base, setBase] = useState(() => ({ values: contactValues(detail), stamp: detail.updatedAt }));
  const [values, setValues] = useState<ContactValues>(base.values);
  const [newer, setNewer] = useState<Partial<ContactValues>>({});
  const [bad, setBad] = useState<readonly string[]>([]);
  const [error, setError] = useState<{ text: string; conflict: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const typed = CONTACT_FIELDS.filter((f) => values[f].trim() !== base.values[f].trim());

  useDauHieuDangSua(typed.length > 0);
  useLeaveGuard(typed.length > 0, C.discard);

  const close = () => {
    if (typed.length > 0 && !window.confirm(C.discard)) return;
    onClose();
  };

  const save = async () => {
    const wrong = badPhones(values);
    setBad(wrong);
    setError(null);
    if (wrong.length > 0) return;
    if (typed.length === 0) {
      onClose();
      return;
    }
    const cleared = typed.filter((f) => plainSpaces(values[f]) === '' && base.values[f].trim() !== '');
    if (cleared.length > 0 && !window.confirm(C.clearConfirm(cleared.map((f) => C.fields[f]).join(', ')))) return;
    const body: WardContactsInput = Object.fromEntries(typed.map((f) => [f, plainSpaces(values[f]) || null]));
    setBusy(true);
    try {
      await wardAssignmentsApi.updateContacts(detail.id, body, base.stamp);
      await qc.invalidateQueries({ queryKey: WARD_QUERY_KEYS.all });
      onSaved();
    } catch (err) {
      const e = explainWardError(err);
      setBad(e.fields);
      if (e.fields.length === 0) setError({ text: e.conflict ? L.form.changed.text : e.message, conflict: e.conflict });
    } finally {
      setBusy(false);
    }
  };

  const reload = async () => {
    setBusy(true);
    try {
      const now = await qc.fetchQuery({ queryKey: WARD_QUERY_KEYS.detail(detail.id), queryFn: () => wardAssignmentsApi.get(detail.id), staleTime: 0 });
      const stored = contactValues(now);
      const kept = new Set<ContactField>(typed);
      setValues(Object.fromEntries(CONTACT_FIELDS.map((f) => [f, kept.has(f) ? values[f] : stored[f]])) as ContactValues);
      setNewer(Object.fromEntries(CONTACT_FIELDS.filter((f) => kept.has(f) && stored[f] !== base.values[f]).map((f) => [f, stored[f]])));
      setBase({ values: stored, stamp: now.updatedAt });
      setError(null);
    } catch (err) {
      setError({ text: explainWardError(err).message, conflict: true });
    } finally {
      setBusy(false);
    }
  };

  const cell = (field: ContactField, label: string, isPhone: boolean) => {
    const id = `ward-contacts-${field}`;
    const wrong = bad.includes(field);
    const stored = newer[field];
    return (
      <label className="block">
        <span className={LABEL_BASE}>{label}</span>
        <input
          data-testid={id}
          className={INPUT_BASE}
          type={isPhone ? 'tel' : 'text'}
          maxLength={isPhone ? 50 : 200}
          aria-label={C.fields[field]}
          aria-invalid={wrong || undefined}
          value={values[field]}
          onChange={(e) => {
            setValues((v) => ({ ...v, [field]: e.target.value }));
            setBad((b) => b.filter((f) => f !== field));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!busy) void save();
            }
          }}
        />
        {wrong && (
          <span role="alert" data-testid={`${id}-error`} className={`block ${FIELD_ERROR_TEXT}`}>
            {L.errors.WARD_PHONE_INVALID}
          </span>
        )}
        {stored !== undefined && <span className="mt-1 block text-xs text-amber-800">{C.current(stored)}</span>}
      </label>
    );
  };

  return (
    <Modal
      open
      onClose={close}
      title={C.update}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" data-testid="ward-contacts-cancel" className={BTN_SECONDARY} onClick={close}>
            {L.form.confirm.cancel}
          </button>
          <button type="button" data-testid="ward-contacts-save" className={`${BTN_PRIMARY} disabled:opacity-50`} disabled={busy} onClick={() => void save()}>
            {busy ? L.form.actions.saving : C.save}
          </button>
        </div>
      }
    >
      <div data-testid="ward-contacts-dialog" className="space-y-4">
        {CONTACT_PEOPLE.map((p) => (
          <fieldset key={p.who}>
            <legend className="mb-1 text-sm font-medium text-slate-700">{C[p.who]}</legend>
            {p.who === 'officer' && <p className="mb-1 text-xs text-slate-500">{C.officerHint}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {cell(p.name, C.name, false)}
              {cell(p.phone, C.phone, true)}
            </div>
          </fieldset>
        ))}
        {error && (
          <div role="alert" className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="flex-1">{error.text}</p>
            {error.conflict && (
              <button type="button" data-testid="ward-contacts-reload" className={BTN_SECONDARY} disabled={busy} onClick={() => void reload()}>
                {L.form.changed.reload}
              </button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
