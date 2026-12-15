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
  /** The link between the two entries of one case, on the form of either (BR-33, AC-43). */
  link: {
    from: (code: string) => `Sinh từ bản ghi ${code}`,
    continued: (code: string) => `Đã chuyển sang bản ghi ${code}`,
  },
  /** "Phục hồi" of an entry about a case, from either register (S-06, AC-36, AC-91). */
  restoreCase: {
    sentence:
      'Vụ án trở về Đang điều tra. Vụ án đã nhận quản trị thì việc phục hồi được soạn thành hành động pháp lý chờ duyệt, Vụ án chưa nhận quản trị thì được phục hồi ngay.',
    /** The same for a case known to be under legal actions, and for one known not to be. */
    sentenceGoverned:
      'Vụ án này đã nhận quản trị: xác nhận chỉ soạn hành động pháp lý phục hồi, chờ trình và duyệt. Vụ án và bản ghi sổ chưa đổi; hành động được thực thi thì Vụ án trở về Đang điều tra.',
    sentenceDirect: 'Xác nhận là Vụ án được phục hồi ngay và trở về Đang điều tra.',
    done: 'Đã phục hồi. Vụ án trở về Đang điều tra.',
    drafted: 'Đã soạn hành động pháp lý phục hồi cho Vụ án, chờ trình và duyệt. Bản ghi sổ chưa đổi.',
    openCase: 'Mở Vụ án',
    openAction: 'Mở hành động pháp lý',
  },
} as const;
