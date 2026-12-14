import { describe, expect, it } from 'vitest';
import { CASE_DECISION_COLUMNS, decisionBaseline, omitUnchangedDecisionCells } from '../decisionCells';

/** As `GET /cases/:id` answers a case suspended once and restored. */
const RECORD = {
  soQuyetDinhTamDinhChi: '1/QĐ-TĐC',
  ngayTamDinhChi: '2026-03-09T17:00:00.000Z',
  lyDoTamDinhChiVuAn: ['CHUA_CO_KET_QUA_GIAM_DINH', 'BAT_KHA_KHANG'],
  canCuTamDinhChiVuAn: 'Điều 229',
  soQDDinhChiVuAn: null,
  ngayDinhChiVuAn: null,
  soQuyetDinhPhucHoi: '5/QĐ-PH',
  ngayPhucHoi: '2026-04-19T17:00:00.000Z',
  canCuPhucHoiVuAn: 'Điều 235',
  ketQuaPhucHoiVuAn: 'DANG_DIEU_TRA_XAC_MINH',
  name: 'Vụ án',
};

/** What the form sends back for that case when nothing was touched (days in Việt Nam, empty cells as null). */
const UNTOUCHED = {
  name: 'Vụ án',
  soQuyetDinhTamDinhChi: '1/QĐ-TĐC',
  ngayTamDinhChi: '2026-03-10',
  lyDoTamDinhChiVuAn: ['BAT_KHA_KHANG', 'CHUA_CO_KET_QUA_GIAM_DINH'],
  canCuTamDinhChiVuAn: 'Điều 229 ',
  soQDDinhChiVuAn: null,
  ngayDinhChiVuAn: null,
  soQuyetDinhPhucHoi: '5/QĐ-PH',
  ngayPhucHoi: '2026-04-20',
  canCuPhucHoiVuAn: 'Điều 235',
  ketQuaPhucHoiVuAn: 'DANG_DIEU_TRA_XAC_MINH',
};

describe('omitUnchangedDecisionCells', () => {
  it('leaves out every decision cell the person did not change, and keeps every other column', () => {
    const sent = omitUnchangedDecisionCells(UNTOUCHED, decisionBaseline(RECORD));
    for (const column of CASE_DECISION_COLUMNS) expect(sent).not.toHaveProperty(column);
    expect(sent).toEqual({ name: 'Vụ án' });
  });

  it('sends a cell the person changed, a cell emptied as null, and a reason list changed', () => {
    const sent = omitUnchangedDecisionCells(
      {
        ...UNTOUCHED,
        ngayTamDinhChi: '2026-05-05',
        canCuTamDinhChiVuAn: null,
        lyDoTamDinhChiVuAn: ['BAT_KHA_KHANG'],
        soQDDinhChiVuAn: '8/QĐ-ĐC',
      },
      decisionBaseline(RECORD),
    );
    expect(sent).toEqual({
      name: 'Vụ án',
      ngayTamDinhChi: '2026-05-05',
      canCuTamDinhChiVuAn: null,
      lyDoTamDinhChiVuAn: ['BAT_KHA_KHANG'],
      soQDDinhChiVuAn: '8/QĐ-ĐC',
    });
  });

  it('treats a cell the case does not hold and the form sends empty as unchanged', () => {
    const sent = omitUnchangedDecisionCells(
      { soQDDinhChiVuAn: '', lyDoTamDinhChiVuAn: [] },
      decisionBaseline({}),
    );
    expect(sent).toEqual({});
  });
});

describe('omitUnchangedDecisionCells when the status changes', () => {
  it('sends every decision cell: the move judges the cells it is sent', () => {
    const baseline = decisionBaseline({ ...RECORD, status: 'DANG_DIEU_TRA' });
    const sent = omitUnchangedDecisionCells({ ...UNTOUCHED, status: 'TAM_DINH_CHI' }, baseline);
    for (const column of CASE_DECISION_COLUMNS) expect(sent).toHaveProperty(column);
  });

  it('still leaves out the unchanged cells while the status is sent as loaded', () => {
    const baseline = decisionBaseline({ ...RECORD, status: 'DANG_DIEU_TRA' });
    const sent = omitUnchangedDecisionCells({ ...UNTOUCHED, status: 'DANG_DIEU_TRA' }, baseline);
    for (const column of CASE_DECISION_COLUMNS) expect(sent).not.toHaveProperty(column);
  });
});
