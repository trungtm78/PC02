import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LegacyTabBody } from '@/components/legacy-form/LegacyTabBody';
import { INCIDENT_LEGACY_SPEC } from '@/features/incidents/legacy-form-binding';
import { INITIAL_INCIDENT_FORM } from '../incident-form.types';
import { O_CUA_SO_TDC } from '../IncidentOffenceFields';

/**
 * AC-26: the two cells of the stay register (class and offence date) have ONE input, pinned on the first tab. The
 * layout of the old system also lists them on other tabs; `oAn` is what keeps those out. Drawn here against the real
 * layout, with and without `oAn`, so the test can fail: without it the duplicate IS there.
 */
function drawTab(tabId: 'case' | 'statistics', hide: boolean) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LegacyTabBody
        spec={INCIDENT_LEGACY_SPEC}
        tabId={tabId}
        formData={INITIAL_INCIDENT_FORM}
        setFormData={vi.fn()}
        oAn={hide ? O_CUA_SO_TDC : undefined}
      />
    </QueryClientProvider>,
  );
}

describe('the cells of the stay register are not drawn a second time by the layout tabs', () => {
  it.each([
    ['case', 'field-capDoToiPham'],
    ['statistics', 'field-capDoToiPham'],
    ['statistics', 'field-ngayXayRa'],
  ] as const)('tab %s: %s is in the layout and is a second input unless hidden', (tab, testId) => {
    drawTab(tab, false);
    expect(screen.getAllByTestId(testId).length).toBeGreaterThan(0);
  });

  it.each([
    ['case', 'field-capDoToiPham'],
    ['statistics', 'field-capDoToiPham'],
    ['statistics', 'field-ngayXayRa'],
  ] as const)('tab %s: with `oAn` %s is not drawn', (tab, testId) => {
    drawTab(tab, true);
    expect(screen.queryByTestId(testId)).toBeNull();
  });
});
