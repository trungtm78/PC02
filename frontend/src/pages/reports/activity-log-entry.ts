/* eslint-disable @typescript-eslint/no-explicit-any */
// What one row of the activity log says, made from the audit record the server sends. Kept apart from
// the page so that the page file exports components only.
import { getRoleLabel } from "@/shared/enums/role-labels";
import { getAuditActionLabel, getAuditSubjectLabel } from "@/shared/enums/audit-action-labels";
import { hoTen } from "@/lib/hoTen";

export type ActionType = "create" | "update" | "delete" | "export" | "approve" | "transfer" | "view";
export interface LogEntry {
  id: string;
  timestamp: string;
  user: string;
  userId: string;
  userRole: string;
  actionType: ActionType;
  actionLabel: string;
  /** The kind of thing, in words. */
  objectType: string;
  objectId: string;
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
  if (Array.isArray(v) && v.every((item) => typeof item === 'string')) return v.join(', ') || '—';
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/** What an action did, read from the words of its code; what is none of these is shown as "looked at". */
const ACTION_KINDS: readonly [RegExp, ActionType][] = [
  [/_(EXPORTED|EXPORT)$/, "export"],
  [/(^|_)(DELETED?|REMOVED|REVOKED|PRUNED)(_WITH_DATA)?$/, "delete"],
  [/_(APPROVED|LEGAL_VERIFY|CONFIRMED)$/, "approve"],
  [/_(ASSIGNED|TRANSFERRED|MOVED|HANDOFF_[A-Z]+|ESCALATED_FROM_WARD|SUBMITTED)$/, "transfer"],
  [/(^|_)(CREATED?|ADDED|ISSUED|REISSUED|UPLOADED)$|_CREATED_FROM_ENTRY$/, "create"],
  [/^(USER_LOG|TOKEN_|USER_2FA_(VERIFIED|FAILED))|_(DOWNLOADED|TESTED|PREVIEWED|STARTED|SUCCEEDED|FAILED|PASSED)$/, "view"],
];
const actionKind = (action: string): ActionType => {
  const kind = ACTION_KINDS.find(([shape]) => shape.test(action))?.[1];
  return kind ?? (action.includes("_") ? "update" : "view");
};

/** The same value with the ids of people and units replaced by their names (`names`, sent by the server). */
export function withNames(value: any, names: Readonly<Record<string, string>>): any {
  if (typeof value === "string") return Object.prototype.hasOwnProperty.call(names, value) ? names[value] : value;
  if (Array.isArray(value)) return value.map((item) => withNames(item, names));
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, withNames(inner, names)]));
  return value;
}

/** What the row is about, for a reader: a name, else the number of the record, else its id. */
function objectName(log: any): string {
  const { code, stt } = log.metadata ?? {};
  const number = [code, stt].find((n) => typeof n === "string" && n);
  return log.subjectName || number || log.subjectId || "";
}

// Map AuditLog from API to local LogEntry shape
export function auditLogToEntry(log: any): LogEntry {
  const action = log.action ?? "";
  const names = log.names ?? {};
  return {
    id: log.id,
    timestamp: log.createdAt ?? "",
    user: log.user ? hoTen(log.user) || log.user.email || "" : "Hệ thống",
    userId: log.userId ?? "",
    userRole: getRoleLabel(log.user?.role?.name),
    actionType: actionKind(action),
    actionLabel: getAuditActionLabel(action),
    objectType: getAuditSubjectLabel(log.subject),
    objectId: objectName(log),
    description: getAuditActionLabel(action),
    ipAddress: log.ipAddress ?? "",
    details: (log.metadata || log.changedFields) ? {
      metadata: withNames(log.metadata, names),
      // v0.29: backend now attaches changedFields[] computed from before/after diff
      changedFields: withNames(log.changedFields, names),
    } : undefined,
  };
}
