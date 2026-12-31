import { CaseType, type Prisma } from '@prisma/client';
import {
  civilDayOf,
  startOfCivilDay,
} from '../../processing-flow/engine/civil-day';
import {
  TRANG_THAI_KET_THUC,
  TRANG_THAI_TAM_DINH_CHI,
  type ThucThe,
} from '../trang-thai/trang-thai-ket-thuc';

/**
 * "Overdue", declared once for the overdue screen, the lists, the dashboard and the menu badge.
 *
 * A `deadline` is a CALENDAR DAY stored at some instant of it (00:00 UTC for almost every record, Vietnam midnight or
 * the time of day of a calculation for a few). The day itself is still in time: a record is overdue from 00:00 Vietnam
 * of the next day, and one day late then. Comparing the stored instant with "now" made it overdue at 07:00 of its
 * last day, and one day less late than the lists said until 07:00 of every later day.
 */
export function overdueBefore(now: Date): Date {
  return startOfCivilDay(civilDayOf(now));
}

/** Civil days (Vietnam) since the deadline: 0 on the day itself, 1 from the next midnight. */
export function daysLate(deadline: Date, now: Date): number {
  return civilDayOf(now) - civilDayOf(deadline);
}

interface OverdueWhere {
  case: Prisma.CaseWhereInput;
  incident: Prisma.IncidentWhereInput;
  petition: Prisma.PetitionWhereInput;
}

/**
 * The overdue records of a kind. A finished or suspended record has no running deadline (the alert column of the lists
 * leaves the same ones out), and a delegated investigation counts down to `thoiHanUyThac`, never to `deadline`.
 */
export function overdueWhere<K extends ThucThe>(
  kind: K,
  now: Date,
): OverdueWhere[K] {
  return {
    deletedAt: null,
    ...(kind === 'case' && { caseType: CaseType.REGULAR }),
    deadline: { lt: overdueBefore(now) },
    status: {
      notIn: [...TRANG_THAI_KET_THUC[kind], ...TRANG_THAI_TAM_DINH_CHI[kind]],
    },
  } as OverdueWhere[K];
}
