/** Turns a refused request of the stay registers into words. The server sends CODES; the sentence is ours. */
import axios from 'axios';
import { stayRegister as L } from '@/locales/stayRegister.vi';

/** Somebody else changed the entry or its record meanwhile: the screen offers to load it again. */
const CONFLICT_CODES = new Set(['STAY_ENTRY_CHANGED', 'STAY_RECORD_CHANGED']);

export interface StayExplainedError {
  status?: number;
  code?: string;
  message: string;
  conflict: boolean;
  /** What the code concerns, as the server sent it (`{ field }`, `{ entryId, code }`, …). */
  details: Record<string, unknown>[];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The sentence of a code of the registers (a rule, an unreadable cell of the import, a refused file or row) or of a
 * legal action of a case that moves them.
 */
export function stayCodeMessage(code: string): string | undefined {
  return L.errors[code] ?? L.importCellErrors[code] ?? L.importErrors[code] ?? L.legalActionErrors[code];
}

/** For a refusal with no code of ours: said by its status, never with the text of the server. */
function messageOfStatus(status: number): string {
  if (status === 403) return L.forbidden;
  if (status === 404) return L.unavailable;
  return L.unknownError;
}

export function explainStayError(error: unknown): StayExplainedError {
  if (!axios.isAxiosError(error)) return { message: L.unknownError, conflict: false, details: [] };
  if (!error.response) return { status: 0, message: L.networkError, conflict: false, details: [] };
  const { status } = error.response;
  const body = error.response.data as { code?: unknown; error?: { code?: unknown; details?: unknown } } | undefined;
  const rawCode = body?.error?.code ?? body?.code;
  const code = typeof rawCode === 'string' ? rawCode : undefined;
  const details = body?.error?.details;
  return {
    status,
    code,
    message: (code && stayCodeMessage(code)) || messageOfStatus(status),
    conflict: !!code && CONFLICT_CODES.has(code),
    details: Array.isArray(details) ? details.filter(isObject) : [],
  };
}
