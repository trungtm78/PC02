import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { StayAlertLevel, StayLimitationMode } from '@/shared/enums/generated';
import { LimitationCell } from '../components/LimitationCell';
import type { StayListItem } from '../types';

type Row = Pick<StayListItem, 'limitationEndsOn' | 'limitationMode' | 'alert'>;

const row = (over: Partial<Row> = {}): Row => ({
  limitationEndsOn: '2027-02-14T00:00:00.000Z',
  limitationMode: StayLimitationMode.BY_OCCURRENCE,
  alert: { level: StayAlertLevel.RED, timeLeft: { kind: 'REMAINING', months: 2, days: 3 } },
  ...over,
});

const remaining = (level: StayAlertLevel, months: number, days: number): Row['alert'] => ({
  level,
  timeLeft: { kind: 'REMAINING', months, days },
});

const draw = (over: Partial<Row> = {}) => render(<LimitationCell row={row(over)} />).container;

describe('LimitationCell (AC-05): the date, the colour of the level and the words', () => {
  it('an entry near its end: date, red, "Đỏ · còn 2 tháng 3 ngày"', () => {
    const cell = draw();
    expect(cell).toHaveTextContent('14/02/2027');
    const badge = cell.querySelector('[data-level="RED"]')!;
    expect(badge).toHaveTextContent('Đỏ · còn 2 tháng 3 ngày');
    expect(badge.className).toContain('text-red-700');
  });

  it.each([
    [StayAlertLevel.YELLOW, 'Vàng', 'text-amber-800'],
    [StayAlertLevel.GREEN, 'Xanh', 'text-green-800'],
  ])('level %s is worded and coloured', (level, word, colour) => {
    const badge = draw({ alert: remaining(level, 5, 0) }).querySelector(`[data-level="${level}"]`)!;
    expect(badge).toHaveTextContent(`${word} · còn 5 tháng`);
    expect(badge.textContent).not.toContain('ngày');
    expect(badge.className).toContain(colour);
  });

  it('less than a month left is said in days only', () => {
    expect(draw({ alert: remaining(StayAlertLevel.RED, 0, 4) })).toHaveTextContent('Đỏ · còn 4 ngày');
  });

  it('the last day of the limitation says so', () => {
    expect(draw({ alert: remaining(StayAlertLevel.RED, 0, 0) })).toHaveTextContent('Đỏ · hôm nay là ngày cuối');
  });

  it('a limitation that has run out: "Đã hết 12 ngày"', () => {
    const cell = draw({
      limitationEndsOn: '2026-11-29T00:00:00.000Z',
      alert: { level: StayAlertLevel.EXPIRED, timeLeft: { kind: 'OVERDUE', days: 12 } },
    });
    expect(cell).toHaveTextContent('29/11/2026');
    expect(cell.querySelector('[data-level="EXPIRED"]')).toHaveTextContent('Đã hết 12 ngày');
  });

  it('a date not yet near its end has no colour', () => {
    const cell = draw({ alert: remaining(StayAlertLevel.NONE, 15, 0) });
    expect(cell).toHaveTextContent('14/02/2027');
    expect(cell.querySelector('[data-level]')).toBeNull();
  });

  it('an ended entry has its date only', () => {
    const cell = draw({ alert: null });
    expect(cell.textContent).toBe('14/02/2027');
  });

  it('a date counted from the day of receipt is marked "Tạm tính"', () => {
    const cell = draw({ limitationMode: StayLimitationMode.PROVISIONAL, alert: remaining(StayAlertLevel.NONE, 29, 9) });
    expect(cell).toHaveTextContent('14/02/2027');
    expect(cell).toHaveTextContent('Tạm tính');
  });

  it('a limitation that does not apply says so, without date or colour', () => {
    const cell = draw({ limitationMode: StayLimitationMode.NOT_APPLICABLE, alert: null });
    expect(cell.textContent).toBe('Không áp dụng');
    expect(cell.querySelector('[data-level]')).toBeNull();
  });

  it('no date: "Chưa đủ dữ liệu"', () => {
    const cell = draw({ limitationEndsOn: null, alert: null });
    expect(cell.textContent).toBe('Chưa đủ dữ liệu');
  });
});
