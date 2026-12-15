import { describe, expect, it } from 'vitest';
import { LEGACY_FORM_LAYOUT, type LegacyTabId } from '@/features/cases/legacy-form-layout.def';
import { INCIDENT_LEGACY_LAYOUT } from '@/features/incidents/legacy-form-binding';
import {
  CASE_REGISTER_OWNED_FIELDS,
  INCIDENT_REGISTER_OWNED_FIELDS,
  registerOwnedItems,
} from '../registerOwnedFields';

/**
 * The cells the registers write (BR-21, AC-R06) are named by the layout of the old form. A name that no layout item
 * carries would lock nothing, silently: so every name must be an item of the layout it is declared for, and the tabs
 * that hold them are pinned.
 */
const tabsHolding = (layout: Record<LegacyTabId, readonly { field: string }[]>, owned: ReadonlySet<string>) =>
  (Object.keys(layout) as LegacyTabId[]).filter((tab) => layout[tab].some((item) => owned.has(item.field)));

describe('the cells of the forms that the registers write', () => {
  it('names only items of the case form layout', () => {
    const fields = new Set(Object.values(LEGACY_FORM_LAYOUT).flatMap((items) => items.map((item) => item.field)));
    for (const name of CASE_REGISTER_OWNED_FIELDS) expect(fields.has(name as never), name).toBe(true);
  });

  it('names only items of the incident form layout', () => {
    const fields = new Set(Object.values(INCIDENT_LEGACY_LAYOUT).flatMap((items) => items.map((item) => item.field)));
    for (const name of INCIDENT_REGISTER_OWNED_FIELDS) expect(fields.has(name as never), name).toBe(true);
  });

  it('puts the case cells on the "case" and "Vụ án TĐC" tabs only', () => {
    expect(tabsHolding(LEGACY_FORM_LAYOUT, CASE_REGISTER_OWNED_FIELDS)).toEqual(['case', 'case-tdc']);
  });

  it('puts the incident cells on the "Vụ việc TĐC" tab and the two it is repeated on in the statistics tab', () => {
    expect(tabsHolding(INCIDENT_LEGACY_LAYOUT, INCIDENT_REGISTER_OWNED_FIELDS)).toEqual(['incident-tdc', 'statistics']);
  });

  it('leaves the columns of the case itself on its "Vụ việc TĐC" tab editable: the registers never write them', () => {
    for (const item of LEGACY_FORM_LAYOUT['incident-tdc'])
      expect(CASE_REGISTER_OWNED_FIELDS.has(item.field), item.field).toBe(false);
  });

  it('lists a cell shown twice once, in the order of the layout', () => {
    const items = [{ field: 'a' }, { field: 'x' }, { field: 'b' }, { field: 'a' }];
    expect(registerOwnedItems(items, new Set(['a', 'b'])).map((item) => item.field)).toEqual(['a', 'b']);
  });
});
