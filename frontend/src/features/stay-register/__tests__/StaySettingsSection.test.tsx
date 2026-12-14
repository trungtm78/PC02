import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { api } from '@/lib/api';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StaySettingsSection } from '../components/StaySettingsSection';

/**
 * S-12, the block "Sổ tạm đình chỉ / Sổ đình chỉ" of the system settings (AC-55, SDC-05-22, SDC-05-23):
 * the four year counts, the three thresholds, the review period, the days between reminders and the days to undo a
 * restoration (no cell for the deadline after a restoration); a threshold set that does not fall and a value that is
 * not positive refused beside the field, the other cells kept; before a change of the thresholds or the years is
 * saved, the number of entries that will change level; "Đã lưu" once saved; nothing changed, nothing announced.
 */
vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
}));

const T = L.settings;
const STORED = {
  NAM_THOI_HIEU_IT_NGHIEM_TRONG: 5,
  NAM_THOI_HIEU_NGHIEM_TRONG: 10,
  NAM_THOI_HIEU_RAT_NGHIEM_TRONG: 15,
  NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG: 20,
  CANH_BAO_THOI_HIEU_XANH_THANG: 12,
  CANH_BAO_THOI_HIEU_VANG_THANG: 6,
  CANH_BAO_THOI_HIEU_DO_THANG: 3,
  KY_RA_SOAT_THANG: 1,
  NHAC_LAI_HET_THOI_HIEU_NGAY: 7,
  HAN_HUY_PHUC_HOI_NGAY: 7,
};

const refusal = (status: number, code: string, details: Record<string, unknown>[] = []) =>
  Object.assign(new Error(code), {
    isAxiosError: true,
    response: { status, data: { success: false, error: { code, message: code, details } } },
  });

const cell = (key: string) => screen.getByTestId(`stay-setting-${key}`) as HTMLInputElement;
const errorOf = (key: string) => screen.queryByTestId(`stay-setting-${key}-error`);
const type = (key: string, value: string) => fireEvent.change(cell(key), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: T.save }));

async function renderLoaded() {
  render(<StaySettingsSection />);
  await screen.findByTestId('stay-setting-KY_RA_SOAT_THANG');
}

beforeEach(() => {
  vi.mocked(api.get).mockReset().mockResolvedValue({ data: STORED });
  vi.mocked(api.post).mockReset();
  vi.mocked(api.put).mockReset();
});

describe('StaySettingsSection: the cells (AC-55)', () => {
  it('has the ten cells of the SPEC with their stored values, and none for the deadline after a restoration', async () => {
    await renderLoaded();
    expect(api.get).toHaveBeenCalledWith('/stay-register/settings');
    const block = screen.getByTestId('stay-settings-section');
    expect(within(block).getAllByRole('textbox')).toHaveLength(10);
    for (const [key, value] of Object.entries(STORED)) {
      expect(cell(key).value).toBe(String(value));
      expect(screen.getByLabelText(new RegExp(T.fields[key]))).toBe(cell(key));
    }
    expect(within(block).queryByText(/THOI_HAN_PHUC_HOI/)).toBeNull();
    expect(within(block).queryByLabelText(/sau (khi )?phục hồi/i)).toBeNull();
  });

  it('says a failed read as such, with a retry, and shows no cell', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error('down'));
    render(<StaySettingsSection />);
    expect(await screen.findByText(T.loadFailed)).toBeInTheDocument();
    expect(screen.queryByTestId('stay-setting-KY_RA_SOAT_THANG')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: T.retry }));
    await screen.findByTestId('stay-setting-KY_RA_SOAT_THANG');
  });

  it('draws no block at all for a person who may not read the settings: no retry that can never work', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(refusal(403, 'FORBIDDEN'));
    render(<StaySettingsSection />);
    await waitFor(() => expect(screen.queryByTestId('stay-settings-section')).toBeNull());
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(T.loadFailed)).toBeNull();
  });
});

describe('StaySettingsSection: values refused beside their cell (SDC-05-22)', () => {
  it.each([
    ['thresholds 6/12/3', { CANH_BAO_THOI_HIEU_XANH_THANG: '6', CANH_BAO_THOI_HIEU_VANG_THANG: '12' }],
    ['thresholds 12/6/6', { CANH_BAO_THOI_HIEU_DO_THANG: '6' }],
  ])('%s: the three thresholds say they must fall, nothing is sent', async (_name, typed) => {
    await renderLoaded();
    for (const [key, value] of Object.entries(typed)) type(key, value);
    save();
    for (const key of ['CANH_BAO_THOI_HIEU_XANH_THANG', 'CANH_BAO_THOI_HIEU_VANG_THANG', 'CANH_BAO_THOI_HIEU_DO_THANG']) {
      expect(errorOf(key)).toHaveTextContent(L.errors.STAY_SETTING_THRESHOLDS_NOT_DECREASING);
      expect(cell(key)).toHaveAttribute('aria-invalid', 'true');
    }
    expect(api.post).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
  });

  it.each([
    ['CANH_BAO_THOI_HIEU_DO_THANG', '0'],
    ['NAM_THOI_HIEU_NGHIEM_TRONG', '0'],
    ['NAM_THOI_HIEU_IT_NGHIEM_TRONG', '-1'],
    ['KY_RA_SOAT_THANG', '0'],
    ['NHAC_LAI_HET_THOI_HIEU_NGAY', ''],
    ['HAN_HUY_PHUC_HOI_NGAY', '2.5'],
  ])('%s = %p is not a positive number: said beside it, the other cells keep what was typed', async (key, value) => {
    await renderLoaded();
    type('KY_RA_SOAT_THANG', key === 'KY_RA_SOAT_THANG' ? value : '2');
    type(key, value);
    save();
    expect(errorOf(key)).toHaveTextContent(L.errors.STAY_SETTING_NOT_POSITIVE);
    expect(cell(key).value).toBe(value);
    if (key !== 'KY_RA_SOAT_THANG') expect(cell('KY_RA_SOAT_THANG').value).toBe('2');
    expect(screen.getByRole('alert')).toHaveTextContent(T.checkErrors);
    expect(api.post).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('a refusal of the server is put beside the cell it names', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(
      refusal(422, 'STAY_SETTING_TOO_LARGE', [{ field: 'NAM_THOI_HIEU_IT_NGHIEM_TRONG', max: 100 }]),
    );
    await renderLoaded();
    type('NAM_THOI_HIEU_IT_NGHIEM_TRONG', '101');
    save();
    await waitFor(() =>
      expect(errorOf('NAM_THOI_HIEU_IT_NGHIEM_TRONG')).toHaveTextContent(L.errors.STAY_SETTING_TOO_LARGE),
    );
    expect(cell('NAM_THOI_HIEU_IT_NGHIEM_TRONG').value).toBe('101');
    expect(api.put).not.toHaveBeenCalled();
  });

  it('a refusal that names no cell is said above the block, in words', async () => {
    vi.mocked(api.put).mockRejectedValueOnce(refusal(403, 'FORBIDDEN'));
    await renderLoaded();
    type('KY_RA_SOAT_THANG', '2');
    save();
    expect(await screen.findByText(L.forbidden)).toBeInTheDocument();
    expect(screen.queryByText(T.saved)).toBeNull();
  });

  it('fixing a cell takes its error away', async () => {
    await renderLoaded();
    type('KY_RA_SOAT_THANG', '0');
    save();
    expect(errorOf('KY_RA_SOAT_THANG')).not.toBeNull();
    type('KY_RA_SOAT_THANG', '2');
    expect(errorOf('KY_RA_SOAT_THANG')).toBeNull();
  });
});

describe('StaySettingsSection: the number of entries that will change level (SDC-05-23)', () => {
  it('thresholds 18/9/3: the impact of the changed cells only, announced before anything is saved; confirmed, "Đã lưu"', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: { levelChanges: 4, dateChanges: 0 } });
    vi.mocked(api.put).mockResolvedValueOnce({
      data: {
        values: { ...STORED, CANH_BAO_THOI_HIEU_XANH_THANG: 18, CANH_BAO_THOI_HIEU_VANG_THANG: 9 },
        changedKeys: ['CANH_BAO_THOI_HIEU_XANH_THANG', 'CANH_BAO_THOI_HIEU_VANG_THANG'],
        recomputedEntries: 0,
      },
    });
    await renderLoaded();
    type('CANH_BAO_THOI_HIEU_XANH_THANG', '18');
    type('CANH_BAO_THOI_HIEU_VANG_THANG', '9');
    save();
    const changed = { CANH_BAO_THOI_HIEU_XANH_THANG: '18', CANH_BAO_THOI_HIEU_VANG_THANG: '9' };
    const dialog = await screen.findByRole('alertdialog');
    expect(api.post).toHaveBeenCalledWith('/stay-register/settings/impact', { values: changed });
    expect(dialog).toHaveTextContent(T.levelChanges('4'));
    expect(dialog).not.toHaveTextContent(T.dateChanges('0'));
    expect(api.put).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: T.confirm }));
    expect(await screen.findByText(T.saved)).toBeInTheDocument();
    expect(api.put).toHaveBeenCalledWith('/stay-register/settings', { values: changed });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(cell('CANH_BAO_THOI_HIEU_XANH_THANG').value).toBe('18');
  });

  it('a change of the years also says how many dates are recomputed, and after the save how many were', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: { levelChanges: 2, dateChanges: 1234 } });
    vi.mocked(api.put).mockResolvedValueOnce({
      data: {
        values: { ...STORED, NAM_THOI_HIEU_IT_NGHIEM_TRONG: 6 },
        changedKeys: ['NAM_THOI_HIEU_IT_NGHIEM_TRONG'],
        recomputedEntries: 1234,
      },
    });
    await renderLoaded();
    type('NAM_THOI_HIEU_IT_NGHIEM_TRONG', '6');
    save();
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(T.levelChanges('2'));
    expect(dialog).toHaveTextContent(T.dateChanges((1234).toLocaleString('vi-VN')));
    fireEvent.click(within(dialog).getByRole('button', { name: T.confirm }));
    expect(await screen.findByText(T.saved)).toBeInTheDocument();
    expect(screen.getByText(T.recomputed((1234).toLocaleString('vi-VN')))).toBeInTheDocument();
  });

  it('"Quay lại sửa" saves nothing; editing a cell drops an announcement made for other values', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { levelChanges: 4, dateChanges: 0 } });
    await renderLoaded();
    type('CANH_BAO_THOI_HIEU_XANH_THANG', '18');
    save();
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T.back }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    save();
    await screen.findByRole('alertdialog');
    type('CANH_BAO_THOI_HIEU_XANH_THANG', '24');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('a change of the periods only is saved without an announcement (no level moves)', async () => {
    vi.mocked(api.put).mockResolvedValueOnce({
      data: { values: { ...STORED, KY_RA_SOAT_THANG: 2 }, changedKeys: ['KY_RA_SOAT_THANG'], recomputedEntries: 0 },
    });
    await renderLoaded();
    type('KY_RA_SOAT_THANG', ' 2 ');
    save();
    expect(await screen.findByText(T.saved)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.put).toHaveBeenCalledWith('/stay-register/settings', { values: { KY_RA_SOAT_THANG: '2' } });
    expect(screen.queryByText(T.recomputed('0'))).toBeNull();
  });

  it('nothing changed: nothing is announced nor sent', async () => {
    await renderLoaded();
    type('KY_RA_SOAT_THANG', '1');
    save();
    expect(screen.getByText(T.noChange)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
