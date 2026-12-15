import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { stayDiscontinuation as D } from '@/locales/stayDiscontinuation.vi';
import { StayRegisterKind } from '@/shared/enums/generated';
import { StayEntryLinkBanner } from '../components/StayEntryLinkBanner';
import { STAY_PATHS } from '../menu';
import type { StayEntryLinks } from '../types';

const { SUSPENSION, DISCONTINUATION } = StayRegisterKind;

/** Which registers this person may open (reads, and the switch is on): the one rule of the screen, set per test. */
const open = vi.hoisted(() => ({ registers: new Set<string>() }));
vi.mock('../useRegisterLink', () => ({ useCanOpenRegister: (register: string) => open.registers.has(register) }));

const FROM_SUSPENSION: StayEntryLinks = {
  previous: { id: 'tdc-1', code: 'TDC-2026-00007', register: SUSPENSION },
  continuedBy: null,
};
const TO_DISCONTINUATION: StayEntryLinks = {
  previous: null,
  continuedBy: { id: 'dc 1', code: 'DC-2026-00003', register: DISCONTINUATION },
};

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname}</output>;
}

function draw(register: StayRegisterKind, links: StayEntryLinks | undefined) {
  return render(
    <MemoryRouter initialEntries={['/form']}>
      <Routes>
        <Route path="/form" element={<StayEntryLinkBanner register={register} links={links} />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  open.registers = new Set([SUSPENSION, DISCONTINUATION]);
});

describe('StayEntryLinkBanner (S-04, AC-43)', () => {
  it('on a discontinuation entry: "Sinh từ bản ghi TDC-…", a link to that suspension entry', () => {
    draw(DISCONTINUATION, FROM_SUSPENSION);
    const band = screen.getByTestId('stay-link-previous');
    expect(band).toHaveTextContent(D.link.from('TDC-2026-00007'));
    expect(band).toHaveAttribute('href', STAY_PATHS[SUSPENSION].view('tdc-1'));
  });

  it('on a suspension entry that was moved on: "Đã chuyển sang bản ghi DC-…", a link to that discontinuation entry', () => {
    draw(SUSPENSION, TO_DISCONTINUATION);
    const band = screen.getByTestId('stay-link-continued');
    expect(band).toHaveTextContent(D.link.continued('DC-2026-00003'));
    expect(band).toHaveAttribute('href', STAY_PATHS[DISCONTINUATION].view('dc 1'));
    expect(band.getAttribute('href')).toBe('/so-dinh-chi/dc%201');
  });

  it('a click goes to the entry of the other register', () => {
    draw(DISCONTINUATION, FROM_SUSPENSION);
    fireEvent.click(screen.getByTestId('stay-link-previous'));
    expect(screen.getByTestId('where')).toHaveTextContent('/so-tam-dinh-chi/tdc-1');
  });

  it('draws nothing for a person who may not open the other register', () => {
    open.registers = new Set([DISCONTINUATION]);
    draw(DISCONTINUATION, FROM_SUSPENSION);
    expect(screen.queryByTestId('stay-link-previous')).toBeNull();
    open.registers = new Set([SUSPENSION]);
    draw(SUSPENSION, TO_DISCONTINUATION);
    expect(screen.queryByTestId('stay-link-continued')).toBeNull();
  });

  it('draws nothing without a link, and nothing for the end that belongs to the other register', () => {
    draw(DISCONTINUATION, { previous: null, continuedBy: null });
    draw(DISCONTINUATION, undefined);
    // A suspension entry never says "born of", a discontinuation entry never says "moved on".
    draw(SUSPENSION, FROM_SUSPENSION);
    draw(DISCONTINUATION, TO_DISCONTINUATION);
    expect(screen.queryByTestId('stay-link-previous')).toBeNull();
    expect(screen.queryByTestId('stay-link-continued')).toBeNull();
  });
});
