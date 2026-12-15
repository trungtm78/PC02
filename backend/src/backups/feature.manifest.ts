import type { FeatureManifest } from '../feature-flags/feature-manifest';

/**
 * Backups ("Sao lưu"): the daily backup of the database and the uploaded files, the retention rule, the weekly restore
 * drill, the alerts to administrators, and the admin screen. ON by default: production had no working daily backup
 * (the owner's order, 03/12/2026).
 */
export const BACKUPS_MANIFEST: FeatureManifest = {
  key: 'backups',
  label: 'Sao lưu dữ liệu',
  description:
    'Sao lưu cơ sở dữ liệu và tệp tải lên hằng ngày, tự thử khôi phục hằng tuần, cảnh báo quản trị khi có sự cố',
  domain: 'core',
  permissions: [
    { action: 'read', subject: 'Backup' },
    { action: 'manage', subject: 'Backup' },
  ],
};
