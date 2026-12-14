/**
 * Vietnamese texts that belong to the "Sổ Đình chỉ" register alone (S-03, S-04). What both registers say the same is in
 * `stayRegister.vi.ts`; a word that only this register has (no alert levels, the words of the limitation) is here.
 */
import type { StayDiscontinuationCardKey, StayLimitationState } from '@/features/stay-register/types';

export const stayDiscontinuation = {
  description: 'Sổ theo dõi các Vụ án đã đình chỉ',
  list: {
    /** The cards above the list (S-03): the words of the limitation instead of the alert levels (BR-29). */
    cards: {
      active: 'Đang hiệu lực',
      running: 'Còn thời hiệu',
      expired: 'Đã hết thời hiệu',
      unlinked: 'Chưa gắn hồ sơ gốc',
      restored: 'Đã phục hồi',
      archived: 'Đã lưu trữ',
    } satisfies Record<StayDiscontinuationCardKey, string>,
    /** The decision of this register, in the place of "QĐ TĐC". */
    decision: 'QĐ đình chỉ',
    /** The "Thời hiệu" cell (AC-97): no colour of a level, only the words. */
    limitation: {
      running: (day: string) => `Còn thời hiệu tới ${day}`,
      expired: 'Đã hết thời hiệu',
    },
  },
  filters: {
    limitationState: 'Thời hiệu',
    limitationStates: {
      RUNNING: 'Còn thời hiệu',
      EXPIRED: 'Đã hết thời hiệu',
    } satisfies Record<StayLimitationState, string>,
  },
} as const;
