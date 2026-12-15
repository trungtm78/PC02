export interface TemplateSegment {
  type: 'LITERAL' | 'FORMULA' | 'COUNTER';
  value?: string;       // LITERAL
  fn?: string;          // FORMULA — always "FORMAT"
  source?: string;      // FORMULA
  pattern?: string;     // FORMULA
}

/** A day of the year (month 1-12, day of that month). */
export interface YearStart {
  month: number;
  day: number;
}

export interface CounterConfig {
  resetPeriod: 'YEARLY' | 'MONTHLY' | 'WEEKLY' | 'NEVER' | 'MAX_NUMBER';
  minValue: number;
  maxValue: number;
  padding: number;
  /** YEARLY only: the day the numbering year begins (absent = 1 January). The unit's begins on 15/12. */
  yearStartsOn?: YearStart;
}

export interface DocumentNumberTemplate {
  id: string;
  name: string;
  documentType: string;
  isActive: boolean;
  separator: string;
  inputMode: 'AUTO' | 'MANUAL' | 'AUTO_WITH_OVERRIDE';
  segments: TemplateSegment[];
  counterConfig: CounterConfig;
  createdAt: string;
  updatedAt: string;
  createdById: string;
}

export interface DocumentNumberLog {
  id: string;
  templateId: string;
  generatedNumber: string;
  documentType: string;
  documentId?: string;
  userId: string;
  isDraft: boolean;
  createdAt: string;
}

export interface DraftResult {
  previewNumber: string;
  isDraft: true;
  templateId: string;
}

export interface CommitResult {
  number: string;
  logId: string;
  changed: boolean;
}

export interface TemplateStats {
  current: number;
  next: number;
  min: number;
  max: number;
  periodKey: string;
}

export interface PaginatedLogs {
  items: DocumentNumberLog[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CreateTemplateInput {
  name: string;
  documentType: string;
  isActive?: boolean;
  separator?: string;
  inputMode?: string;
  segments: TemplateSegment[];
  counterConfig: CounterConfig;
}

export type UpdateTemplateInput = Partial<CreateTemplateInput>;
