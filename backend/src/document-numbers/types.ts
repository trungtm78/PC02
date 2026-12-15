export interface ResolutionContext {
  userId: string;
  workId?: string;
  username?: string;
  departmentId?: string;
  caseId?: string;
  incidentId?: string;
  petitionId?: string;
}

export interface Segment {
  type: 'LITERAL' | 'FORMULA' | 'COUNTER';
  value?: string; // LITERAL
  fn?: string; // FORMULA — always "FORMAT"
  source?: string; // FORMULA
  pattern?: string; // FORMULA
}

export interface CounterConfig {
  resetPeriod: 'YEARLY' | 'MONTHLY' | 'WEEKLY' | 'NEVER' | 'MAX_NUMBER';
  minValue: number;
  maxValue: number;
  padding: number;
  /**
   * YEARLY only: the day the numbering year begins (absent = 1 January). The unit's numbering year begins on 15
   * December. Removing it (or setting 1 January) puts the counter back on the calendar year: the quick way back.
   */
  yearStartsOn?: { month: number; day: number };
}

export interface CommitResult {
  number: string;
  logId: string;
  changed: boolean;
}

export interface DraftResult {
  previewNumber: string;
  isDraft: true;
  templateId: string;
}
