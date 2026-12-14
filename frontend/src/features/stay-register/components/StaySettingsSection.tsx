/**
 * S-12, the block "Sổ tạm đình chỉ / Sổ đình chỉ" of the system settings (AC-55): the years of the limitation period by
 * classification, the three alert thresholds, the review period, the days between two reminders and the days an
 * undone restoration can be taken back. There is no cell for the deadline after a restoration: it is the versioned
 * deadline rule `THOI_HAN_PHUC_HOI` (BR-30).
 *
 * A value that is not a positive whole number, or thresholds that do not fall from green to red, are refused beside
 * their cell before anything is sent (QR-19); the server judges again and its refusal is put beside the cell it names.
 * Before a change of the thresholds or the years is saved, the block says how many entries will change level (and, for
 * the years, how many dates are recomputed), from `POST /stay-register/settings/impact`, which computes the way the
 * save and the list do (QR-21). The save takes effect at once: levels are computed at read time, and a change of the
 * years has recomputed every auto-computed date when the request returns (F16). Then "Đã lưu".
 *
 * A person who may not read the settings (403) gets no block at all (SDC-08-01: a "Không" cell shows nothing).
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { BTN_OUTLINE_SLATE, BTN_PRIMARY, FIELD_ERROR_TEXT, getInputClass } from '@/constants/styles';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { explainStayError } from '../errors';
import {
  STAY_SETTING_KEYS,
  staySettingsApi,
  type StaySettingKey,
  type StaySettingValues,
  type StaySettingsImpact,
} from '../settings';

const T = L.settings;

const YEAR_KEYS: StaySettingKey[] = [
  'NAM_THOI_HIEU_IT_NGHIEM_TRONG',
  'NAM_THOI_HIEU_NGHIEM_TRONG',
  'NAM_THOI_HIEU_RAT_NGHIEM_TRONG',
  'NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG',
];
/** Green, yellow, red: in this order they must fall strictly. */
const THRESHOLD_KEYS: StaySettingKey[] = [
  'CANH_BAO_THOI_HIEU_XANH_THANG',
  'CANH_BAO_THOI_HIEU_VANG_THANG',
  'CANH_BAO_THOI_HIEU_DO_THANG',
];
const PERIOD_KEYS: StaySettingKey[] = ['KY_RA_SOAT_THANG', 'NHAC_LAI_HET_THOI_HIEU_NGAY', 'HAN_HUY_PHUC_HOI_NGAY'];

const GROUPS: { title: string; keys: StaySettingKey[]; hint?: string }[] = [
  { title: T.groups.years, keys: YEAR_KEYS },
  { title: T.groups.thresholds, keys: THRESHOLD_KEYS, hint: T.thresholdsHint },
  { title: T.groups.periods, keys: PERIOD_KEYS },
];

const UNIT_OF: Record<StaySettingKey, string> = {
  NAM_THOI_HIEU_IT_NGHIEM_TRONG: T.units.years,
  NAM_THOI_HIEU_NGHIEM_TRONG: T.units.years,
  NAM_THOI_HIEU_RAT_NGHIEM_TRONG: T.units.years,
  NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG: T.units.years,
  CANH_BAO_THOI_HIEU_XANH_THANG: T.units.months,
  CANH_BAO_THOI_HIEU_VANG_THANG: T.units.months,
  CANH_BAO_THOI_HIEU_DO_THANG: T.units.months,
  KY_RA_SOAT_THANG: T.units.months,
  NHAC_LAI_HET_THOI_HIEU_NGAY: T.units.days,
  HAN_HUY_PHUC_HOI_NGAY: T.units.days,
};

/** The keys whose change moves levels or dates: the block announces their impact before saving. */
const ANNOUNCED = new Set<StaySettingKey>([...YEAR_KEYS, ...THRESHOLD_KEYS]);

type Draft = Record<StaySettingKey, string>;
type CellErrors = Partial<Record<StaySettingKey, string>>;

const isStaySettingKey = (value: unknown): value is StaySettingKey =>
  typeof value === 'string' && (STAY_SETTING_KEYS as readonly string[]).includes(value);

const draftOf = (values: StaySettingValues): Draft =>
  Object.fromEntries(STAY_SETTING_KEYS.map((key) => [key, String(values[key])])) as Draft;

const count = (n: number) => n.toLocaleString('vi-VN');

/** The value of a cell when it is a positive whole number written in digits, else `null` (the server's own rule). */
function positive(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= 1 ? value : null;
}

/** What the block refuses before sending, by cell, with the sentences of the server's codes. */
function checkDraft(draft: Draft): CellErrors {
  const errors: CellErrors = {};
  for (const key of STAY_SETTING_KEYS) {
    if (positive(draft[key]) === null) errors[key] = L.errors.STAY_SETTING_NOT_POSITIVE;
  }
  const [green, yellow, red] = THRESHOLD_KEYS.map((key) => positive(draft[key]));
  if (green !== null && yellow !== null && red !== null && !(green > yellow && yellow > red)) {
    for (const key of THRESHOLD_KEYS) errors[key] ??= L.errors.STAY_SETTING_THRESHOLDS_NOT_DECREASING;
  }
  return errors;
}

function SettingCell({
  settingKey,
  value,
  error,
  disabled,
  onChange,
}: {
  settingKey: StaySettingKey;
  value: string;
  error?: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-700 mb-1">
        {T.fields[settingKey]} <span className="text-red-500">*</span>
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className={`${getInputClass(!!error)} max-w-[7rem]`}
          aria-required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          data-testid={`stay-setting-${settingKey}`}
        />
        <span className="text-sm text-slate-600">{UNIT_OF[settingKey]}</span>
      </div>
      {error && (
        <p id={errorId} className={FIELD_ERROR_TEXT} data-testid={`stay-setting-${settingKey}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

export function StaySettingsSection() {
  const [stored, setStored] = useState<StaySettingValues | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [errors, setErrors] = useState<CellErrors>({});
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useState<{ recomputed: number } | null>(null);
  const [impact, setImpact] = useState<StaySettingsImpact | null>(null);
  const [busy, setBusy] = useState<'checking' | 'saving' | null>(null);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      const values = await staySettingsApi.read();
      setStored(values);
      setDraft(draftOf(values));
    } catch (err) {
      if (explainStayError(err).status === 403) setForbidden(true);
      else setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (forbidden) return null;

  if (loadFailed) {
    return (
      <section className="bg-white rounded-lg border border-red-200 p-4" data-testid="stay-settings-section">
        <p className="text-sm text-red-700" role="alert">
          {T.loadFailed}
        </p>
        <button type="button" onClick={() => void load()} className={`${BTN_OUTLINE_SLATE} mt-3`}>
          {T.retry}
        </button>
      </section>
    );
  }
  if (!stored || !draft) {
    return (
      <section className="bg-white rounded-lg border border-slate-200 p-4" data-testid="stay-settings-section">
        <p className="flex items-center gap-2 text-sm text-slate-600" role="status">
          <Loader2 className="w-4 h-4 animate-spin" /> {T.loading}
        </p>
      </section>
    );
  }

  /** The cells whose value differs from the stored one, as the server takes them (trimmed text). */
  const changes = (): Record<string, string> =>
    Object.fromEntries(
      STAY_SETTING_KEYS.filter((key) => draft[key].trim() !== String(stored[key])).map((key) => [
        key,
        draft[key].trim(),
      ]),
    );

  const edit = (key: StaySettingKey, value: string) => {
    setDraft({ ...draft, [key]: value });
    setErrors((previous) => {
      const next = { ...previous };
      delete next[key];
      // The order of the thresholds is one rule over three cells: editing one of them takes it away from all.
      if (THRESHOLD_KEYS.includes(key)) {
        for (const other of THRESHOLD_KEYS) {
          if (next[other] === L.errors.STAY_SETTING_THRESHOLDS_NOT_DECREASING) delete next[other];
        }
      }
      return next;
    });
    setImpact(null);
    setSaved(null);
    setNotice('');
    setFormError('');
  };

  /** A refusal of the server: beside the cells it names, else in words above the block. */
  const refused = (error: unknown) => {
    const explained = explainStayError(error);
    const fields = explained.details.map((detail) => detail.field).filter(isStaySettingKey);
    if (fields.length > 0) {
      setErrors(Object.fromEntries(fields.map((field) => [field, explained.message])));
      setFormError(T.checkErrors);
    } else {
      setFormError(explained.message);
    }
  };

  const commit = async (values: Record<string, string>) => {
    setBusy('saving');
    try {
      const result = await staySettingsApi.save(values);
      setStored(result.values);
      setDraft(draftOf(result.values));
      setImpact(null);
      setSaved({ recomputed: result.recomputedEntries });
    } catch (error) {
      setImpact(null);
      refused(error);
    } finally {
      setBusy(null);
    }
  };

  const onSave = async () => {
    setSaved(null);
    setNotice('');
    setFormError('');
    const found = checkDraft(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setFormError(T.checkErrors);
      return;
    }
    const values = changes();
    const keys = Object.keys(values) as StaySettingKey[];
    if (keys.length === 0) {
      setNotice(T.noChange);
      return;
    }
    if (!keys.some((key) => ANNOUNCED.has(key))) {
      await commit(values);
      return;
    }
    setBusy('checking');
    try {
      setImpact(await staySettingsApi.impact(values));
    } catch (error) {
      refused(error);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="bg-white rounded-lg border border-slate-200 shadow-sm p-6 space-y-5" data-testid="stay-settings-section">
      <div>
        <h2 className="text-lg font-semibold text-slate-800">{T.title}</h2>
        <p className="text-sm text-slate-600 mt-1">{T.description}</p>
      </div>

      {formError && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3" role="alert">
          <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0" />
          <p className="text-sm text-red-700">{formError}</p>
        </div>
      )}

      {GROUPS.map((group) => (
        <fieldset key={group.title} className="space-y-3">
          <legend className="text-sm font-semibold text-slate-700">{group.title}</legend>
          {group.hint && <p className="text-xs text-slate-500">{group.hint}</p>}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {group.keys.map((key) => (
              <SettingCell
                key={key}
                settingKey={key}
                value={draft[key]}
                error={errors[key]}
                disabled={busy !== null}
                onChange={(value) => edit(key, value)}
              />
            ))}
          </div>
        </fieldset>
      ))}

      {impact && (
        <div
          role="alertdialog"
          aria-labelledby="stay-settings-impact-title"
          className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-2"
        >
          <p id="stay-settings-impact-title" className="text-sm font-semibold text-amber-900">
            {T.impactTitle}
          </p>
          <p className="text-sm text-amber-900">{T.levelChanges(count(impact.levelChanges))}</p>
          {impact.dateChanges > 0 && (
            <p className="text-sm text-amber-900">{T.dateChanges(count(impact.dateChanges))}</p>
          )}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              className={BTN_PRIMARY}
              disabled={busy !== null}
              onClick={() => void commit(changes())}
            >
              {busy === 'saving' ? T.saving : T.confirm}
            </button>
            <button type="button" className={BTN_OUTLINE_SLATE} disabled={busy !== null} onClick={() => setImpact(null)}>
              {T.back}
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {!impact && (
          <button type="button" className={BTN_PRIMARY} disabled={busy !== null} onClick={() => void onSave()}>
            {busy === 'checking' ? T.checking : busy === 'saving' ? T.saving : T.save}
          </button>
        )}
        {notice && (
          <p className="text-sm text-slate-600" role="status">
            {notice}
          </p>
        )}
        {saved && (
          <p className="flex items-center gap-1 text-sm text-green-700" role="status">
            <CheckCircle2 className="w-4 h-4" /> {T.saved}
            {saved.recomputed > 0 && <span className="ml-1">{T.recomputed(count(saved.recomputed))}</span>}
          </p>
        )}
      </div>
    </section>
  );
}
