import type { DataScope } from '../auth/services/unit-scope.service';
import type { PetitionUnits } from '../common/utils/precise-scope';
import { mayReportResult } from '../petitions/petition-rights';

/**
 * The document type of "Tệp nhận từ đơn vị xử lý". WIRE FORMAT: the same value as `LOAI_TEP_KET_QUA` of the frontend
 * (`features/petitions/loai-tep.def.ts`) and the directory `DOCUMENT_TYPE`.
 */
export const RESULT_FILE_TYPE = 'KET_QUA_DON_VI_XU_LY';

/** A file as the rule about result files looks at it. */
export interface PetitionFile {
  documentType: string | null;
  caseId: string | null;
  incidentId: string | null;
  petition: (PetitionUnits & { enteredById: string | null }) | null;
}

/**
 * SPEC BR-13: whoever may report on a petition adds the files that come with a report, whatever document permissions
 * they hold. Only that type, and only on the petition itself: a file that also belongs to a case or an incident is
 * theirs.
 */
export function mayAddResultFile(
  file: PetitionFile,
  holdsReportResult: boolean,
  scope: DataScope | null | undefined,
): boolean {
  return (
    holdsReportResult &&
    file.documentType === RESULT_FILE_TYPE &&
    !file.caseId &&
    !file.incidentId &&
    !!file.petition &&
    mayReportResult(file.petition, scope)
  );
}

/** The same person removes such a file only when they uploaded it. */
export function mayRemoveResultFile(
  file: PetitionFile & { uploadedById: string | null },
  actorId: string,
  holdsReportResult: boolean,
  scope: DataScope | null | undefined,
): boolean {
  return (
    file.uploadedById === actorId &&
    mayAddResultFile(file, holdsReportResult, scope)
  );
}
