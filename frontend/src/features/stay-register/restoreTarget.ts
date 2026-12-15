/** Where an incident goes back to when its entry is restored (BR-05), as the server decides it (`incidentRestoreTarget`). */
import { IncidentStatus } from '@/shared/enums/generated';

export type RestoreTarget = typeof IncidentStatus.DANG_XAC_MINH | typeof IncidentStatus.DA_PHAN_CONG;

/** Where the incident goes back to by the rule of BR-05 (the server's `incidentRestoreTarget`); null = the person chooses. */
export function restoreTargetOf(previousStatus: string | null, hasInvestigator: boolean): RestoreTarget | null {
  if (previousStatus === IncidentStatus.DANG_XAC_MINH || previousStatus === IncidentStatus.DA_PHAN_CONG)
    return previousStatus;
  if (previousStatus === IncidentStatus.QUA_HAN || previousStatus === IncidentStatus.PHUC_HOI_NGUON_TIN)
    return hasInvestigator ? IncidentStatus.DA_PHAN_CONG : IncidentStatus.DANG_XAC_MINH;
  return null;
}
