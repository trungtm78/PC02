import type { FeatureMenuEntry } from '@/lib/features/moduleTypes';

export const casesMenu: FeatureMenuEntry[] = [
  {
    section: 'business',
    id: 'cases',
    label: 'Quản lý vụ án',
    icon: 'Briefcase',
    // Explicit: the stay registers (order 99) must sit directly below this group, above the groups of default order.
    order: 98,
    children: [
      { section: 'business', id: 'cases-list', label: 'Danh sách vụ án', path: '/cases', quyen: ['read:Case'] },
      { section: 'business', id: 'cases-governance', label: 'Tiếp nhận và công việc vụ án', path: '/cases/governance', quyen: ['read:Case'] },
      // v0.37.1: route now canonical /cases/new (legacy /add-new-record redirects).
      { section: 'business', id: 'cases-new', label: 'Khởi tố vụ án mới', path: '/cases/new', quyen: ['write:Case'] },
      // v0.37.1: filter view moved from "Phân loại & Quản lý" — fix wrong placement.
      { section: 'business', id: 'cases-ward', label: 'Vụ án theo phường/xã', path: '/ward/cases', quyen: ['read:Case'] },
      // v0.37.1: 2 cross-entity items moved to NEW "Tổng hợp" menu — see features/comprehensive/menu.ts
    ],
  },
];
