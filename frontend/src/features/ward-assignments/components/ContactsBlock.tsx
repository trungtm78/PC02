/**
 * "Liên hệ của phường/xã" on the request: typed in the form while the ward unit writes it (draft, returned), shown with
 * phones that can be called otherwise. After approval "Cập nhật liên hệ" opens `ContactsDialog`.
 */
import type { ReactNode } from 'react';
import { BTN_SECONDARY, FIELD_ERROR_TEXT, INPUT_BASE, LABEL_BASE } from '@/constants/styles';
import { formatVNDateTime } from '@/lib/dates';
import { hoTen } from '@/lib/hoTen';
import { wardAssignments as L } from '@/locales/wardAssignments.vi';
import { CONTACT_FIELDS, CONTACT_PEOPLE, CONTACT_TEST_ID, telHref, type ContactField, type ContactValues } from '../contacts';
import type { WardAssignmentDetail } from '../types';

const C = L.contacts;

interface ContactsBlockProps {
  detail: WardAssignmentDetail | null;
  editing: boolean;
  values: ContactValues;
  /** The phones refused, each said next to its field. */
  errors: readonly ContactField[];
  onChange: (field: ContactField, value: string) => void;
  onUpdate: () => void;
  /** Something else on the page is typed and not saved: an update would start the form again over it. */
  unsaved: boolean;
  /** What became of the last update, said where the person pressed. */
  notice?: ReactNode;
}

export function ContactsBlock({ detail, editing, values, errors, onChange, onUpdate, unsaved, notice }: ContactsBlockProps) {
  const cell = (field: ContactField, label: string, isPhone: boolean) => {
    const value = values[field];
    const bad = errors.includes(field);
    if (!editing) {
      return (
        <div>
          <span className={LABEL_BASE}>{label}</span>
          <p className="py-1 text-sm text-slate-800">
            {!value ? (
              <span className="text-slate-500">{C.none}</span>
            ) : isPhone ? (
              <a href={telHref(value)} className="text-blue-700 hover:underline">
                {value}
              </a>
            ) : (
              value
            )}
          </p>
        </div>
      );
    }
    return (
      <label className="block">
        <span className={LABEL_BASE}>{label}</span>
        <input
          data-testid={CONTACT_TEST_ID[field]}
          className={INPUT_BASE}
          type={isPhone ? 'tel' : 'text'}
          maxLength={isPhone ? 50 : 200}
          aria-label={C.fields[field]}
          aria-invalid={bad || undefined}
          value={value}
          onChange={(e) => onChange(field, e.target.value)}
        />
        {bad && (
          <span role="alert" data-testid={`${CONTACT_TEST_ID[field]}-error`} className={`block ${FIELD_ERROR_TEXT}`}>
            {L.errors.WARD_PHONE_INVALID}
          </span>
        )}
      </label>
    );
  };

  const changed = (detail?.contactsChangedFields ?? []).filter((f): f is ContactField => (CONTACT_FIELDS as readonly string[]).includes(f));
  return (
    <section data-testid="ward-contacts" aria-labelledby="ward-contacts-title" className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="ward-contacts-title" className="text-base font-semibold text-slate-800">
          {C.title}
        </h2>
        {(detail?.can.editContacts || detail?.can.contactsBlocked) && (
          <button type="button" data-testid="ward-contacts-update" className={`${BTN_SECONDARY} disabled:opacity-50`} disabled={!detail.can.editContacts || unsaved} onClick={onUpdate}>
            {C.update}
          </button>
        )}
      </div>
      {notice}
      {detail?.can.contactsBlocked && <p className="text-sm text-slate-600">{C.blocked}</p>}
      {detail?.can.editContacts && unsaved && <p className="text-sm text-slate-600">{C.saveFirst}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {CONTACT_PEOPLE.map((p) => (
          <fieldset key={p.who} className="min-w-0">
            <legend className="mb-1 text-sm font-medium text-slate-700">{C[p.who]}</legend>
            {p.who === 'officer' && <p className="mb-1 text-xs text-slate-500">{C.officerHint}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {cell(p.name, C.name, false)}
              {cell(p.phone, C.phone, true)}
            </div>
          </fieldset>
        ))}
      </div>
      {detail?.contactsUpdatedAt && changed.length > 0 && (
        <p data-testid="ward-contacts-updated" className="text-sm text-slate-600">
          {C.updatedBy(
            detail.contactsUpdatedBy ? hoTen(detail.contactsUpdatedBy) : C.unknownPerson,
            formatVNDateTime(detail.contactsUpdatedAt),
            changed.map((f) => C.fields[f]).join(', '),
          )}
        </p>
      )}
    </section>
  );
}
