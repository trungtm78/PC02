import type { FeatureModule } from '@/lib/features/moduleTypes';
import { stayRegisterManifest } from './feature.manifest';
import { renderStayRegisterRoutes } from './routes';
import { stayRegisterMenu } from './menu';

const stayRegisterFeature: FeatureModule = {
  manifest: stayRegisterManifest,
  renderRoutes: renderStayRegisterRoutes,
  menu: stayRegisterMenu,
};

export default stayRegisterFeature;
