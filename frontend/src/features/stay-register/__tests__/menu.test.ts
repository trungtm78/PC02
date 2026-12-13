import { createElement, type ReactNode } from 'react';
import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { FeatureFlagsProvider } from '@/lib/features/FeatureFlagsContext';
import { FEATURE_MODULES } from '@/lib/features/featureRegistry';
import { locMucTheoQuyen, useMenuSections } from '@/lib/features/useMenuSections';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayRegisterKind } from '@/shared/enums/generated';
import { STAY_PATHS, stayRegisterMenu } from '../menu';

const KEY = 'stay-register';

function businessIds(stayEnabled: boolean): string[] {
  const flags = FEATURE_MODULES.map((feature) => ({
    key: feature.manifest.key,
    label: feature.manifest.key,
    description: null,
    enabled: feature.manifest.key === KEY ? stayEnabled : true,
    domain: null,
    rolloutPct: 100,
  }));
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(FeatureFlagsProvider, { initialFlags: flags, children });
  const { result } = renderHook(() => useMenuSections(), { wrapper });
  return result.current.find((section) => section.id === 'business')!.items.map((item) => item.id);
}

function childPaths(held: string[]): (string | undefined)[] {
  const shown = locMucTheoQuyen(stayRegisterMenu, (key) => held.includes(key));
  return shown.flatMap((group) => (group.children ?? []).map((child) => child.path));
}

describe('stay register menu (AC-01)', () => {
  it('is one group with the two registers, each behind the read permission of its own register', () => {
    expect(stayRegisterMenu).toHaveLength(1);
    const [group] = stayRegisterMenu;
    expect(group).toMatchObject({ section: 'business', id: KEY, label: L.menu.group });
    expect(group.children!.map((child) => [child.label, child.path, child.quyen])).toEqual([
      [L.menu.suspension, '/so-tam-dinh-chi', ['read:SuspensionEntry']],
      [L.menu.discontinuation, '/so-dinh-chi', ['read:DiscontinuationEntry']],
    ]);
  });

  it('builds the address of an entry under its own register, with the id encoded', () => {
    const paths = STAY_PATHS[StayRegisterKind.DISCONTINUATION];
    expect([paths.create, paths.view('a/b'), paths.edit('a/b')]).toEqual([
      '/so-dinh-chi/new',
      '/so-dinh-chi/a%2Fb',
      '/so-dinh-chi/a%2Fb/edit',
    ]);
  });

  it('sits directly below the cases group', () => {
    const ids = businessIds(true);
    expect(ids).toContain('cases');
    expect(ids[ids.indexOf('cases') + 1]).toBe(KEY);
  });

  it('is absent while the switch is off (AC-81)', () => {
    const ids = businessIds(false);
    expect(ids).toContain('cases');
    expect(ids).not.toContain(KEY);
  });

  it('shows only the register the person may read, and no group when they may read neither', () => {
    expect(childPaths(['read:SuspensionEntry'])).toEqual(['/so-tam-dinh-chi']);
    expect(childPaths(['read:DiscontinuationEntry'])).toEqual(['/so-dinh-chi']);
    expect(locMucTheoQuyen(stayRegisterMenu, (key) => key === 'read:Case')).toEqual([]);
  });
});
