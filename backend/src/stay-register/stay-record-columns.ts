/**
 * Which cell of an entry goes to which legacy suspension or discontinuation column of its record (SPEC BR-21, AC-30):
 * the ONE declaration, written through by the openings of the door and by an edit at the register.
 *
 * A column is written only for a cell given (`undefined` = not this write's; `null` = emptied). Pure: the writes
 * themselves belong to the door (`stay-register.service.ts`, BR-40). The one-door gate knows these returns
 * (`KNOWN_RETURNS` in `stay-status-writers.gate.spec.ts`).
 */
import type { LyDoTamDinhChiVuAn, LyDoTamDinhChiVuViec } from '@prisma/client';

/** The cells of an entry that are mirrored on its record. */
export interface DecisionCells<Reason = string> {
  decisionNumber?: string | null;
  decisionDate?: Date | null;
  reasonCodes?: Reason[];
  /** The clause and content as the record's single column holds them (`legacyBasisText`). */
  basisText?: string | null;
}

/** The basis as the single legacy column holds it: the clause and its content, the blank ones left out. */
export function legacyBasisText(
  clause: string | null,
  content: string | null,
): string | null {
  const parts = [clause, content].filter(
    (part): part is string => part !== null,
  );
  return parts.length > 0 ? parts.join(': ') : null;
}

/** An incident (Vụ việc) is in the suspension register only (BR-01). */
export function incidentSuspensionColumns(
  cells: DecisionCells<LyDoTamDinhChiVuViec>,
) {
  return {
    ...(cells.decisionNumber !== undefined && {
      soQuyetDinhTamDinhChiVV: cells.decisionNumber,
    }),
    ...(cells.decisionDate !== undefined && {
      ngayTamDinhChiVV: cells.decisionDate,
    }),
    ...(cells.reasonCodes !== undefined && {
      lyDoTamDinhChiVuViec: cells.reasonCodes,
    }),
    ...(cells.basisText !== undefined && { canCuTamDinhChi: cells.basisText }),
  };
}

export function caseSuspensionColumns(
  cells: DecisionCells<LyDoTamDinhChiVuAn>,
) {
  return {
    ...(cells.decisionNumber !== undefined && {
      soQuyetDinhTamDinhChi: cells.decisionNumber,
    }),
    ...(cells.decisionDate !== undefined && {
      ngayTamDinhChi: cells.decisionDate,
    }),
    ...(cells.reasonCodes !== undefined && {
      lyDoTamDinhChiVuAn: cells.reasonCodes,
    }),
    ...(cells.basisText !== undefined && {
      canCuTamDinhChiVuAn: cells.basisText,
    }),
  };
}

/** A case has no column for the reasons or the basis of its discontinuation: the entry alone keeps them. */
export function caseDiscontinuationColumns(cells: DecisionCells<unknown>) {
  return {
    ...(cells.decisionNumber !== undefined && {
      soQDDinhChiVuAn: cells.decisionNumber,
    }),
    ...(cells.decisionDate !== undefined && {
      ngayDinhChiVuAn: cells.decisionDate,
    }),
  };
}
