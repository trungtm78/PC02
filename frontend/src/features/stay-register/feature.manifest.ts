import type { FeatureModuleManifest } from '@/lib/features/moduleTypes';
import { stayRegister as L } from '@/locales/stayRegister.vi';

/** Same key as the backend switch (`backend/src/stay-register/feature.manifest.ts`): off → no menu, routes not found. */
export const stayRegisterManifest: FeatureModuleManifest = {
  key: 'stay-register',
  label: L.menu.group,
  description: L.description,
  domain: 'case-domain',
  icon: 'PauseCircle',
};
