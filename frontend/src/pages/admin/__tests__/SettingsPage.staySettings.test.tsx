import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { api } from '@/lib/api';
import { FeatureFlagsProvider } from '@/lib/features/FeatureFlagsContext';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { SettingsPage } from '../SettingsPage';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
}));

/**
 * S-12 is a block of "Cài đặt hệ thống" (AC-55): with the `stay-register` switch on, the ten settings of the registers
 * are edited in their block (which judges them as a set and announces their impact), never as loose rows of the
 * generic table, where a threshold saved alone could skip both. With the switch off the block is not there.
 */
const ROWS = [
  { key: 'CANH_BAO_SAP_HAN', label: 'Ngưỡng cảnh báo sắp đến hạn', value: '7', unit: 'ngày', legalBasis: null },
  { key: 'CANH_BAO_THOI_HIEU_XANH_THANG', label: 'Sổ TĐC/ĐC — cảnh báo Xanh', value: '12', unit: 'tháng', legalBasis: null },
  { key: 'NAM_THOI_HIEU_IT_NGHIEM_TRONG', label: 'Sổ TĐC/ĐC — số năm', value: '5', unit: 'năm', legalBasis: null },
];
const STAY_VALUES = {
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

const flag = (enabled: boolean) => [
  { key: 'stay-register', label: 'x', description: null, enabled, domain: null, rolloutPct: 100 },
];

function renderPage(enabled: boolean) {
  return render(
    <FeatureFlagsProvider initialFlags={flag(enabled)}>
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    </FeatureFlagsProvider>,
  );
}

beforeEach(() => {
  vi.mocked(api.get).mockReset().mockImplementation((url: string) =>
    Promise.resolve({ data: url === '/stay-register/settings' ? STAY_VALUES : { success: true, data: ROWS } }),
  );
});

describe('SettingsPage: the block of the stay registers (S-12)', () => {
  it('switch on: the block is shown, and its keys are not rows of the generic table', async () => {
    renderPage(true);
    await screen.findByTestId('setting-row-CANH_BAO_SAP_HAN');
    expect(await screen.findByText(L.settings.title)).toBeInTheDocument();
    expect(screen.queryByTestId('setting-row-CANH_BAO_THOI_HIEU_XANH_THANG')).toBeNull();
    expect(screen.queryByTestId('setting-row-NAM_THOI_HIEU_IT_NGHIEM_TRONG')).toBeNull();
    await screen.findByTestId('stay-setting-CANH_BAO_THOI_HIEU_XANH_THANG');
  });

  it('switch off: no block, and still no loose row of its keys', async () => {
    renderPage(false);
    await screen.findByTestId('setting-row-CANH_BAO_SAP_HAN');
    expect(screen.queryByText(L.settings.title)).toBeNull();
    expect(screen.queryByTestId('setting-row-NAM_THOI_HIEU_IT_NGHIEM_TRONG')).toBeNull();
    await waitFor(() => expect(api.get).not.toHaveBeenCalledWith('/stay-register/settings'));
  });
});
