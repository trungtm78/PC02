import {
  leaveOutRegisterColumns,
  registerColumnsLeftOutMessage,
} from './cases.service';

/**
 * An edit that moves no status is saved without the columns of the register (BR-21, AC-R06); the columns it carried are
 * said in the log, by NAME only: a value of the register is a decision number, a basis, a date (M-9, BR-24).
 */
describe('leaveOutRegisterColumns (M-9)', () => {
  it('takes the register columns out and answers their names, in the order of the register', () => {
    const data: Record<string, unknown> = {
      name: 'kept',
      soQuyetDinhTamDinhChi: '12/QĐ-TĐC',
      lyDoTamDinhChiText: 'a text that is nobody’s business in a log',
      note: 'kept too',
    };
    const left = leaveOutRegisterColumns(data as never);
    expect(left).toEqual(['soQuyetDinhTamDinhChi', 'lyDoTamDinhChiText']);
    expect(data).toEqual({ name: 'kept', note: 'kept too' });
  });

  it('answers nothing for an edit that carried none', () => {
    expect(leaveOutRegisterColumns({ name: 'x' } as never)).toEqual([]);
  });

  it('says the names and never a value', () => {
    const text = registerColumnsLeftOutMessage('case-1', [
      'soQuyetDinhTamDinhChi',
      'ngayTamDinhChi',
    ]);
    expect(text).toContain('case-1');
    expect(text).toContain('soQuyetDinhTamDinhChi, ngayTamDinhChi');
    expect(text).not.toContain('12/QĐ-TĐC');
  });
});
