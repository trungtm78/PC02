/** The address of a request on the case's legal-action screen. */
export const legalActionAddress = (caseId: string, requestId?: string) =>
  `/cases/${encodeURIComponent(caseId)}/governance?tab=legal${requestId ? `&action=${encodeURIComponent(requestId)}` : ''}`;
