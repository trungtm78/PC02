// AC-103: the refusal of deleting a suspended or discontinued record leads to its entry in the register, so the list must
// let the person ask. The server still deletes only a record in "Tiếp nhận".
import { describe, it, expect, vi } from 'vitest';
import { casesRowActions } from '@/features/cases/row-actions';
import { incidentsRowActions } from '@/features/incidents/row-actions';
import type { ActionContext } from '../registry';

const context = { perms: { canEdit: true, canDelete: true }, navigate: vi.fn() } as unknown as ActionContext;

const lists = [
  ['cases', casesRowActions],
  ['incidents', incidentsRowActions],
] as const;

describe.each(lists)('"Xoá" in the list of %s', (_name, registry) => {
  const reason = (status: string) => {
    const action = registry.all().find((a) => a.key === 'delete')!;
    return action.disabled!({ id: 'R', status } as never, context);
  };

  it.each(['TAM_DINH_CHI', 'DINH_CHI'])('can be asked for a record in %s, so the server can lead to its entry', (status) => {
    expect(reason(status)).toBeNull();
  });

  it('stays closed for a record being verified', () => {
    expect(reason('DANG_XAC_MINH')).toBe('Chỉ xóa được khi trạng thái = Tiếp nhận');
  });
});
