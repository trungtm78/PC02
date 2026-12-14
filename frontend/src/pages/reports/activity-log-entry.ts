/* eslint-disable @typescript-eslint/no-explicit-any */
// What one row of the activity log says, made from the audit record the server sends. Kept apart from
// the page so that the page file exports components only.
import { getRoleLabel } from "@/shared/enums/role-labels";
import { getAuditActionLabel } from "@/shared/enums/audit-action-labels";

export type ActionType = "create" | "update" | "delete" | "export" | "approve" | "transfer" | "view";
export type ObjectType =
  | "complaint"
  | "denunciation"
  | "case"
  | "document"
  | "user"
  | "suspensionEntry"
  | "discontinuationEntry"
  | "stayImport";

export interface LogEntry {
  id: string;
  timestamp: string;
  user: string;
  userId: string;
  userRole: string;
  actionType: ActionType;
  actionLabel: string;
  objectType: ObjectType;
  objectId: string;
  objectLabel: string;
  description: string;
  ipAddress: string;
  details?: {
    before?: Record<string, any>;
    after?: Record<string, any>;
    metadata?: Record<string, any>;
    // v0.29: backend computeFieldDiff result attached to each row
    changedFields?: Array<{
      field: string;
      oldValue: unknown;
      newValue: unknown;
      changeType: 'added' | 'removed' | 'modified';
    }>;
  };
}

// v0.30: Format an audit field value for human display in the inline diff.
// null/undefined → "—", string → as-is, Date string ISO → as-is, object → JSON.
export function formatAuditValue(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

// Map AuditLog from API to local LogEntry shape
export function auditLogToEntry(log: any): LogEntry {
  const actionMap: Record<string, ActionType> = {
    CASE_CREATED: "create",
    CASE_UPDATED: "update",
    CASE_DELETED: "delete",
    PETITION_CREATED: "create",
    PETITION_UPDATED: "update",
    PETITION_DELETED: "delete",
    INCIDENT_CREATED: "create",
    INCIDENT_UPDATED: "update",
    INCIDENT_DELETED: "delete",
    USER_LOGIN: "view",
    USER_LOGOUT: "view",
    DOCUMENT_UPLOADED: "create",
    DOCUMENT_DELETED: "delete",
    STAY_ENTRY_CREATED: "create",
    STAY_RECORD_CREATED_FROM_ENTRY: "create",
    STAY_ENTRY_UPDATED: "update",
    STAY_ENTRY_LIMITATION_ADJUSTED: "update",
    STAY_ENTRY_REVIEW_CORRECTED: "update",
    STAY_ENTRY_DELETED: "delete",
    STAY_ENTRY_DELETED_WITH_DATA: "delete",
    STAY_ENTRIES_EXPORTED: "export",
  };
  const objectTypeMap: Record<string, ObjectType> = {
    Case: "case",
    Petition: "complaint",
    Incident: "denunciation",
    Document: "document",
    User: "user",
    SuspensionEntry: "suspensionEntry",
    DiscontinuationEntry: "discontinuationEntry",
    StayImportBatch: "stayImport",
  };

  const action = log.action ?? "";
  const subject = log.subject ?? "";
  const userName = log.user
    ? `${log.user.firstName ?? ""} ${log.user.lastName ?? ""}`.trim() || log.user.username || log.user.email || ""
    : "Hệ thống";

  return {
    id: log.id,
    timestamp: log.createdAt ?? "",
    user: userName,
    userId: log.userId ?? "",
    userRole: getRoleLabel(log.user?.role?.name),
    actionType: actionMap[action] ?? "view",
    actionLabel: getAuditActionLabel(action),
    objectType: objectTypeMap[subject] ?? "case",
    objectId: log.subjectId ?? "",
    objectLabel: `${subject} ${log.subjectId?.slice(0, 8) ?? ""}`,
    description: getAuditActionLabel(action),
    ipAddress: log.ipAddress ?? "",
    details: (log.metadata || log.changedFields) ? {
      metadata: log.metadata,
      // v0.29: backend now attaches changedFields[] computed from before/after diff
      changedFields: log.changedFields,
    } : undefined,
  };
}
