import { resolveProcessingTeam } from './processing-unit';

/** Unit names as production stores them; expected values come from SPEC BR-02 and BR-24. */
const UNITS = [
  { id: 'd1', name: 'Đội 1 (TT)' },
  { id: 'd1t2', name: 'Tổ 2 – Đội 1' },
  { id: 'd3', name: 'Đội 3 (TT)' },
  { id: 'd4', name: 'Đội 4 (TT)' },
  { id: 'd8', name: 'Đội 8' },
  { id: 'cs1', name: 'Cơ sở 1' },
  { id: 'cs2', name: 'Cơ sở 2' },
  { id: 't1', name: 'Tổ công tác Số 1' },
  { id: 't5', name: 'Tổ công tác Số 5' },
  { id: 't10', name: 'Tổ công tác Số 10' },
];

describe('resolveProcessingTeam', () => {
  it.each([
    ['Đội 4 (TT)', 'd4'],
    ['Đội 4', 'd4'],
    ['đội 4 (tt)', 'd4'],
    ['BCH Đội 4', 'd4'],
    ['Đội 4'.normalize('NFD'), 'd4'],
    ['  TỔ CÔNG TÁC  số 5 ', 't5'],
    ['Tổ Công tác số 5', 't5'],
    ['BCH Tổ công tác Số 10', 't10'],
    ['Tổ công tác Số 1', 't1'],
    ['Cơ sở 1 - PC02 Công an TP. HCM', 'cs1'],
    ['Cơ sở 1 - PC02 Công an TP.HCM', 'cs1'],
    ['Cơ sở 1 PC02 Công an Tp. Hồ Chí Minh', 'cs1'],
    ['BCH Cơ sở 2 - PC02 Công an TP. HCM', 'cs2'],
    ['PC02 Cơ sở 1 (Bình Dương)', 'cs1'],
    ['PC02 Cơ sở 2 (Vũng Tàu)', 'cs2'],
    ['Tổ 2 – Đội 1', 'd1t2'],
    ['Tổ 2 - Đội 1', 'd1t2'],
  ])('%s names one unit', (text, id) => {
    expect(resolveProcessingTeam(text, UNITS)).toBe(id);
  });

  it.each([
    'Đội 3, Thanh Tra PC02 (Đội 6 trả lại Đội 1, Đội đề xuất ngày 25/9/2026)',
    'Lưu đơn (tổ 2 Đội 1)',
    'Lưu đơn (Đội 1)',
    'Thanh tra PC02 (Đội 1)',
    'Tổ hình sự khu vực 3 (quận 11 cũ)',
    'Đội 6 (Tổ hình sự TP. Thủ Đức chuyển)',
    'PC02 Cơ sở 1 (Đội 4)',
    'Phòng PC01 Công an TP Hồ Chí Minh',
    'Trả đơn',
    'Đội 40',
    '',
    '   ',
    null,
    undefined,
  ])('%s names no unit', (text) => {
    expect(resolveProcessingTeam(text, UNITS)).toBeNull();
  });

  it('names nobody when two units share a name', () => {
    expect(
      resolveProcessingTeam('Đội 4', [
        ...UNITS,
        { id: 'other', name: 'Đội 4' },
      ]),
    ).toBeNull();
  });
});
