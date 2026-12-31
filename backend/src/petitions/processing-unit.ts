import { khoaDonVi } from '../common/utils/chuan-hoa-ten.util';

/** A unit of PC02 a petition can be given to: active, not a ward's, not the root team (SPEC BR-02). */
export interface ProcessingUnit {
  id: string;
  name: string;
}

/** Which teams are such units; every caller loads its candidates with this condition. */
export const PROCESSING_UNIT_WHERE = {
  isActive: true,
  wardId: null,
  parentId: { not: null },
} as const;

const CITY = '(?: cong an (?:tp|thanh pho) ho chi minh)?';
const DOI = /^doi (\d{1,2})(?: tt)?$/;
const TO_CONG_TAC = /^(?:to cong tac|to ct)(?: so)? (\d{1,2})$/;
const CO_SO = new RegExp(`^co so (\\d)(?: pc02${CITY})?$`);
/** "PC02 Cơ sở 1 (Bình Dương)": the words after the number are a place, never another unit. */
const PC02_CO_SO = /^pc02 co so (\d)((?: [a-z]+)*)$/;
const NAMES_A_UNIT = /\b(?:doi|to|co so|phong|pc)\b/;

/**
 * One key for every way a unit's name is written in the data ("Đội 4", "BCH Đội 4", "đội 4 (TT)", "Tổ Công tác số 5",
 * "Cơ sở 1 - PC02 Công an TP. HCM"). The WHOLE text must be the name: a text that says more ("Đội 3, Thanh tra PC02
 * (…)", "Lưu đơn (tổ 2 Đội 1)") keeps its own key and so matches no unit (SPEC BR-24).
 */
export function normaliseUnitName(name: string): string {
  const key = khoaDonVi(name.replace(/[\u2010-\u2015]/g, '-'));
  const doi = DOI.exec(key);
  if (doi) return `doi ${Number(doi[1])}`;
  const to = TO_CONG_TAC.exec(key);
  if (to) return `to cong tac so ${Number(to[1])}`;
  const coSo = CO_SO.exec(key);
  if (coSo) return `co so ${coSo[1]}`;
  const pc02 = PC02_CO_SO.exec(key);
  if (pc02 && !NAMES_A_UNIT.test(pc02[2])) return `co so ${pc02[1]}`;
  return key;
}

/**
 * The units of a petition once its processing unit changes (SPEC BR-05): the assigned unit follows the new one, or is
 * emptied when the text names no unit of PC02, except when the petition is assigned to the unit it was entered for.
 */
export function unitsAfterProcessingChange(
  petition: { assignedTeamId: string | null; createdTeamId: string | null },
  processingTeamId: string | null,
): { processingTeamId: string | null; assignedTeamId: string | null } {
  const keeps =
    petition.assignedTeamId !== null &&
    petition.assignedTeamId === petition.createdTeamId;
  return {
    processingTeamId,
    assignedTeamId: keeps ? petition.assignedTeamId : processingTeamId,
  };
}

/**
 * Whether assigning a petition to `team` also gives it that team to process (BH-148): the unit that processed it would
 * otherwise keep seeing it and reporting on it, and the new one would never be asked for a report. Not when the petition
 * is assigned to that team already (an officer is being named), nor when the team is the one the petition was entered for (its own officer is being named), nor a ward's or the root (they process none),
 * nor when "Đơn vị xử lý" names somebody outside PC02: that text says where the petition went.
 */
export function assignmentMovesProcessing(
  petition: {
    assignedTeamId: string | null;
    createdTeamId: string | null;
    processingTeamId: string | null;
    donViGiaiQuyet: string | null;
  },
  team: { id: string; wardId: string | null; parentId: string | null },
): boolean {
  if (team.wardId !== null || team.parentId === null) return false;
  if (team.id === petition.assignedTeamId) return false;
  if (team.id === petition.createdTeamId) return false;
  if (team.id === petition.processingTeamId) return false;
  return petition.processingTeamId !== null || !petition.donViGiaiQuyet?.trim();
}

/** The unit a text names, or null. Two units under one key name nobody: a guess would show a petition to the wrong one. */
export function resolveProcessingTeam(
  name: string | null | undefined,
  units: readonly ProcessingUnit[],
): string | null {
  const key = normaliseUnitName(name ?? '');
  if (!key) return null;
  const matches = units.filter((unit) => normaliseUnitName(unit.name) === key);
  return matches.length === 1 ? matches[0].id : null;
}
