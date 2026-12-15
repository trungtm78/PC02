/** What a change takes away. Pure: no React, no network. */
import type { PermissionDelta, PersonImpact, Reach } from './types';

/** The same rule as the server's "losing" count: a permission gone, or one kept that reaches less somewhere. */
export const loses = (impact: PersonImpact): boolean => impact.lost.length > 0 || impact.changed.some((d) => d.narrower === true);

/** The people who lose something, each with only what they lose: gains must not dilute a warning. */
export function lossesOf<T extends PersonImpact>(impacts: readonly T[]): T[] {
  return impacts.filter(loses).map((impact) => ({ ...impact, gained: [], changed: impact.changed.filter((d) => d.narrower === true) }));
}

export interface LostPermission {
  permission: string;
  /** How many people lose it, or keep it reaching less. */
  holders: number;
  /** Nobody loses it outright: it only reaches less. */
  narrowedOnly: boolean;
  /** How far one of its holders reached before, for the label of an all-or-nothing permission. */
  before: Reach | null;
}

/** One line per permission taken from somebody, in the order first met. Give it the result of `lossesOf`. */
export function lostPermissions(losses: readonly PersonImpact[]): LostPermission[] {
  const found = new Map<string, LostPermission>();
  const add = (delta: PermissionDelta, outright: boolean) => {
    const row = found.get(delta.permission) ?? { permission: delta.permission, holders: 0, narrowedOnly: true, before: delta.before };
    found.set(delta.permission, { ...row, holders: row.holders + 1, narrowedOnly: row.narrowedOnly && !outright });
  };
  for (const impact of losses) {
    impact.lost.forEach((delta) => add(delta, true));
    impact.changed.forEach((delta) => add(delta, false));
  }
  return [...found.values()];
}
