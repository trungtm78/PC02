import { LOAI_TEP_KET_QUA } from '@/features/petitions/loai-tep.def';
import { usePermission } from '@/hooks/usePermission';

export interface DocumentRights {
  /** A file may be added here, of some type. */
  mayUpload: boolean;
  /** Without the permission over documents, whoever reports the result of a petition adds the files of that report only. */
  resultFilesOnly: boolean;
  mayDelete: boolean;
}

/**
 * What the person may do with the files of a record, by the same rule as the routes of `documents.controller.ts`
 * (`write:Document` or, for a petition, `reportResult:Petition` with the type of result files). While the permissions
 * are not known yet everything is offered, as `usePermission` does; the server decides either way.
 *
 * @param types the only types this area works with; absent = every type.
 */
export function useDocumentRights(ofPetition: boolean, types?: readonly string[]): DocumentRights {
  const { permissions } = usePermission();
  const holds = (key: string) => permissions === null || permissions === undefined || permissions.includes(key);
  const writes = holds('write:Document');
  const reports = ofPetition && holds('reportResult:Petition') && (!types?.length || types.includes(LOAI_TEP_KET_QUA));
  return { mayUpload: writes || reports, resultFilesOnly: !writes && reports, mayDelete: holds('delete:Document') };
}
