import { api } from '@/lib/api';

export interface DataAccessUnit {
  id: string;
  name: string;
  view: boolean;
  update: boolean;
}

export interface DataAccess {
  user: { id: string; name: string; isAdmin: boolean };
  /** The units the person belongs to: seen through membership, never granted here. */
  ownUnits: { id: string; name: string }[];
  /** Every unit that may be granted, with what the person holds on it. */
  units: DataAccessUnit[];
  version: string;
}

const path = (userId: string) => `/admin/users/${encodeURIComponent(userId)}/data-access`;

export const dataAccessApi = {
  read: (userId: string) => api.get<DataAccess>(path(userId)).then((r) => r.data),
  /** Replaces the whole set; `version` is the one read, and another one meanwhile is refused. */
  save: (userId: string, body: { version: string; view: string[]; update: string[] }) =>
    api.put<unknown>(path(userId), body),
};

export type AccessColumn = 'view' | 'update';

/** Which units are ticked in each column. Updating always includes seeing (BR-15). */
export interface AccessChoice {
  view: ReadonlySet<string>;
  update: ReadonlySet<string>;
}

export function choiceOf(units: readonly DataAccessUnit[]): AccessChoice {
  return {
    view: new Set(units.filter((u) => u.view || u.update).map((u) => u.id)),
    update: new Set(units.filter((u) => u.update).map((u) => u.id)),
  };
}

/** Ticks or unticks `ids` in one column, and what that implies in the other one. */
export function withTicks(choice: AccessChoice, column: AccessColumn, ids: readonly string[], on: boolean): AccessChoice {
  const view = new Set(choice.view);
  const update = new Set(choice.update);
  for (const id of ids) {
    if (column === 'update') {
      if (on) {
        update.add(id);
        view.add(id);
      } else update.delete(id);
    } else if (on) view.add(id);
    else {
      view.delete(id);
      update.delete(id);
    }
  }
  return { view, update };
}

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((id) => b.has(id));

export const sameChoice = (a: AccessChoice, b: AccessChoice): boolean =>
  sameSet(a.view, b.view) && sameSet(a.update, b.update);
