/**
 * What a status change of a case asks of the two registers (BR-03, AC-28), as `CasesService.planStayMove` judges it:
 * which register an entry opens in, and whether the stay the case leaves is restored. Suspended to discontinued is not
 * a restoration: the suspension entry goes on into the discontinuation register (BR-33).
 */
import { CaseStatus, StayRegisterKind } from '@/shared/enums/generated';
import type { Capabilities } from '@/features/cases/governance/shared';

const REGISTER_OF_STATUS: Partial<Record<string, StayRegisterKind>> = {
  [CaseStatus.TAM_DINH_CHI]: StayRegisterKind.SUSPENSION,
  [CaseStatus.DINH_CHI]: StayRegisterKind.DISCONTINUATION,
};

export interface CaseStayMove {
  /** The register the case enters, `null` when it enters neither state. */
  opens: StayRegisterKind | null;
  /** The case leaves a stay and that stay needs a restoration decision. */
  restores: boolean;
  /** Suspended to discontinued: the suspension entry is continued, not restored. */
  moves: boolean;
}

/** The move from `from` to `to`; `null` when the change neither enters nor leaves Tạm đình chỉ / Đình chỉ. */
export function caseStayMove(from: string | null | undefined, to: string | null | undefined): CaseStayMove | null {
  if (!from || !to || from === to) return null;
  const leaving = REGISTER_OF_STATUS[from] ?? null;
  const opens = REGISTER_OF_STATUS[to] ?? null;
  if (!leaving && !opens) return null;
  const moves = leaving === StayRegisterKind.SUSPENSION && opens === StayRegisterKind.DISCONTINUATION;
  return { opens, restores: leaving !== null && !moves, moves };
}

/**
 * Whether the case screen opens the register dialog of a case itself: only for a case the governed workflow has not
 * taken over (`governed`, of this case) while the switch leaves the direct edit open. A taken-over case keeps the legal
 * action; an answer not yet known is neither.
 */
export function opensDirectStayDialog(capabilities: Capabilities): boolean {
  return capabilities.governed === false && capabilities.enabled !== true;
}
