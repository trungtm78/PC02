import type { FeatureMenuEntry } from '@/lib/features/moduleTypes';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayRegisterKind } from '@/shared/enums/generated';

const pathsOf = (list: string) => ({
  list,
  create: `${list}/new`,
  view: (id: string) => `${list}/${encodeURIComponent(id)}`,
  edit: (id: string) => `${list}/${encodeURIComponent(id)}/edit`,
});

export const STAY_PATHS = {
  [StayRegisterKind.SUSPENSION]: pathsOf('/so-tam-dinh-chi'),
  [StayRegisterKind.DISCONTINUATION]: pathsOf('/so-dinh-chi'),
} as const;

/** Directly below the cases group (order 98), above the groups of default order. */
export const STAY_MENU_ORDER = 99;

export const stayRegisterMenu: FeatureMenuEntry[] = [
  {
    section: 'business',
    id: 'stay-register',
    label: L.menu.group,
    icon: 'PauseCircle',
    order: STAY_MENU_ORDER,
    children: [
      {
        section: 'business',
        id: 'stay-register-suspension',
        label: L.menu.suspension,
        path: STAY_PATHS[StayRegisterKind.SUSPENSION].list,
        quyen: ['read:SuspensionEntry'],
      },
      {
        section: 'business',
        id: 'stay-register-discontinuation',
        label: L.menu.discontinuation,
        path: STAY_PATHS[StayRegisterKind.DISCONTINUATION].list,
        quyen: ['read:DiscontinuationEntry'],
      },
    ],
  },
];
