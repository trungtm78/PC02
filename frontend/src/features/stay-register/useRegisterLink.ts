/**
 * Whether a link from a record to its entry may be drawn (BR-39): the person reads the register AND its switch is on.
 * Outside the provider of the switches (a screen drawn alone, in a test) the switch is unknown, so no link. A profile
 * not loaded yet has no permissions to show: no link until it is.
 */
import { useContext } from 'react';
import { usePermission } from '@/hooks/usePermission';
import { FeatureFlagsContext } from '@/lib/features/featureFlagsContextObject';
import { StayRegisterKind } from '@/shared/enums/generated';
import { stayRegisterManifest } from './feature.manifest';

const READ_PERMISSION: Record<StayRegisterKind, string> = {
  [StayRegisterKind.SUSPENSION]: 'read:SuspensionEntry',
  [StayRegisterKind.DISCONTINUATION]: 'read:DiscontinuationEntry',
};

export function useCanOpenRegister(register: StayRegisterKind): boolean {
  const switches = useContext(FeatureFlagsContext);
  const { permissions } = usePermission();
  const switchedOn = switches?.flags.get(stayRegisterManifest.key)?.enabled === true;
  return switchedOn && Array.isArray(permissions) && permissions.includes(READ_PERMISSION[register]);
}
