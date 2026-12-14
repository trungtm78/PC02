/**
 * The register group of a legal action's form, apart from the component that draws it: the shape of `payload.register`,
 * which actions carry it and which cells each takes, and what is finally sent (`cleanRegisterGroup`).
 */
import { StayRegisterKind } from '@/shared/enums/generated';

export interface RegisterAccusedValue {
  fullName?: string;
  birthYear?: number | null;
  prosecutionDecisionNumber?: string;
  prosecutionDecisionDate?: string;
  stayDecisionNumber?: string;
  stayDecisionDate?: string;
  subjectId?: string;
}

/** `payload.register` of a legal action (`legal-workflow.validation.ts`, `registerGroup`). */
export interface RegisterGroupValue {
  severity?: string;
  occurredOn?: string;
  assignedTeamId?: string;
  custodyOfficerId?: string;
  fileStatusId?: string;
  reasonCodes?: string[];
  accused?: RegisterAccusedValue[];
}

/** The legal actions that carry the group, and which of its cells each takes. */
export const REGISTER_GROUP_LAYOUTS: Record<string, { register: StayRegisterKind; facts: boolean; reasons: boolean }> = {
  SUSPEND_INITIAL: { register: StayRegisterKind.SUSPENSION, facts: true, reasons: true },
  SUSPEND_RESTORED: { register: StayRegisterKind.SUSPENSION, facts: true, reasons: true },
  SUSPEND_REINVESTIGATION: { register: StayRegisterKind.SUSPENSION, facts: true, reasons: true },
  DISCONTINUE_INITIAL: { register: StayRegisterKind.DISCONTINUATION, facts: true, reasons: false },
  DISCONTINUE_RESTORED: { register: StayRegisterKind.DISCONTINUATION, facts: true, reasons: false },
  DISCONTINUE_REINVESTIGATION: { register: StayRegisterKind.DISCONTINUATION, facts: true, reasons: false },
  // The ground of this one is chosen in its own box of the form; the expiry takes no classification or day (the server
  // refuses them: `EXPIRY_FACTS_NOT_ACCEPTED`).
  DISCONTINUE_SUSPENDED: { register: StayRegisterKind.DISCONTINUATION, facts: true, reasons: false },
  DISCONTINUE_EXPIRED: { register: StayRegisterKind.DISCONTINUATION, facts: false, reasons: false },
};

/** Whether the form of `actionCode` carries the register group. */
export const hasRegisterGroup = (actionCode: string): boolean => actionCode in REGISTER_GROUP_LAYOUTS;

/** What is sent: no blank text, no empty list, no accused without a person chosen; `undefined` when nothing is left. */
export function cleanRegisterGroup(value: unknown): RegisterGroupValue | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const group = value as RegisterGroupValue;
  const text = (v: string | undefined) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  const accused = (group.accused ?? [])
    .filter((row) => text(row.fullName))
    .map((row) => ({
      fullName: text(row.fullName)!,
      birthYear: row.birthYear ?? null,
      prosecutionDecisionNumber: text(row.prosecutionDecisionNumber),
      prosecutionDecisionDate: text(row.prosecutionDecisionDate),
      stayDecisionNumber: text(row.stayDecisionNumber),
      stayDecisionDate: text(row.stayDecisionDate),
      subjectId: text(row.subjectId),
    }))
    .map((row) => Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined)) as RegisterAccusedValue);
  const cleaned: RegisterGroupValue = {
    severity: text(group.severity),
    occurredOn: text(group.occurredOn),
    assignedTeamId: text(group.assignedTeamId),
    custodyOfficerId: text(group.custodyOfficerId),
    fileStatusId: text(group.fileStatusId),
    reasonCodes: group.reasonCodes && group.reasonCodes.length > 0 ? group.reasonCodes : undefined,
    accused: accused.length > 0 ? accused : undefined,
  };
  const kept = Object.fromEntries(Object.entries(cleaned).filter(([, v]) => v !== undefined));
  return Object.keys(kept).length > 0 ? (kept as RegisterGroupValue) : undefined;
}
