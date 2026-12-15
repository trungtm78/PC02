import type {
  FeatureManifest,
  PermissionDeclaration,
} from '../feature-flags/feature-manifest';

const REGISTER_SUBJECTS = ['SuspensionEntry', 'DiscontinuationEntry'] as const;

/** The nine actions of each register: the four basic ones and the five extra ones. */
const REGISTER_ACTIONS = [
  'read',
  'write',
  'edit',
  'delete',
  'import',
  'restore',
  'recordReview',
  'adjustLimitation',
  'exportFull',
] as const;

const PERMISSIONS: PermissionDeclaration[] = REGISTER_SUBJECTS.flatMap(
  (subject) => REGISTER_ACTIONS.map((action) => ({ action, subject })),
);

/**
 * The "Sổ Tạm đình chỉ" and "Sổ Đình chỉ" registers: the list of suspensions and discontinuations of incidents and
 * cases, with limitation periods, reviews and alerts.
 *
 * OFF until an administrator turns it on: its row is inserted disabled by the migration `stay_register` (a flag with no
 * row would read as ON). The label and description below are the ones that migration inserts, because the seed
 * refreshes both from this manifest (a spec compares them).
 */
export const STAY_REGISTER_MANIFEST: FeatureManifest = {
  key: 'stay-register',
  label: 'Sổ Tạm đình chỉ / Sổ Đình chỉ',
  description:
    'Sổ theo dõi các lần tạm đình chỉ, đình chỉ Vụ việc và Vụ án: nhập tay, nhập Excel, chuyển từ hồ sơ, phục hồi, thời hiệu và cảnh báo',
  domain: 'case-domain',
  defaultEnabled: false,
  permissions: PERMISSIONS,
};
