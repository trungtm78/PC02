import { describe, it, expect } from 'vitest';
import { auditLogToEntry } from '../activity-log-entry';

const row = (action: string, subject: string) => ({
  id: 'a1',
  action,
  subject,
  subjectId: 'e1',
  userId: 'u1',
  createdAt: '2026-12-11T02:00:00.000Z',
});

describe('activity log rows of the stay registers', () => {
  it('names the object after its register, never as a case', () => {
    expect(auditLogToEntry(row('STAY_ENTRY_UPDATED', 'SuspensionEntry')).objectType).toBe('suspensionEntry');
    expect(auditLogToEntry(row('STAY_ENTRY_UPDATED', 'DiscontinuationEntry')).objectType).toBe('discontinuationEntry');
    expect(auditLogToEntry(row('STAY_IMPORT_CONFIRMED', 'StayImportBatch')).objectType).toBe('stayImport');
  });

  it('gives each action its kind', () => {
    const kind = (action: string) => auditLogToEntry(row(action, 'SuspensionEntry')).actionType;
    expect(kind('STAY_ENTRY_CREATED')).toBe('create');
    expect(kind('STAY_ENTRY_UPDATED')).toBe('update');
    expect(kind('STAY_ENTRY_DELETED')).toBe('delete');
    expect(kind('STAY_ENTRY_DELETED_WITH_DATA')).toBe('delete');
    expect(kind('STAY_ENTRIES_EXPORTED')).toBe('export');
  });
});
