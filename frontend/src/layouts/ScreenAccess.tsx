import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { usePermission } from '@/hooks/usePermission';
import { FEATURE_MODULES } from '@/lib/features/featureRegistry';
import type { FeatureMenuEntry } from '@/lib/features/moduleTypes';
import { duocMo } from '@/lib/features/useMenuSections';

/** Where everybody lands after signing in: it says itself what it cannot show. */
const LANDING_PATH = '/dashboard';

const leaves = (entries: readonly FeatureMenuEntry[]): FeatureMenuEntry[] =>
  entries.flatMap((entry) => [entry, ...leaves(entry.children ?? [])]);

let screens: ReadonlyMap<string, FeatureMenuEntry> | undefined;
/** The menu entry of an address. Exactly that address: a page below it (one record) may be open on other grounds. */
const screenAt = (pathname: string): FeatureMenuEntry | undefined => {
  screens ??= new Map(
    FEATURE_MODULES.flatMap((feature) => leaves(feature.menu ?? [])).flatMap((entry) =>
      entry.path && entry.path !== LANDING_PATH ? [[entry.path, entry] as const] : [],
    ),
  );
  return screens.get(pathname.replace(/\/+$/, ''));
};

/**
 * Says plainly that the person may not use the screen at this address, by the same rule that leaves its entry out of
 * the menu, instead of showing a screen the server refuses piece by piece. The server decides; while what the person
 * holds is not known yet, the screen is shown.
 */
export function ScreenAccess({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { permissions, userRole } = usePermission();
  const screen = screenAt(pathname);
  const allowed =
    !screen ||
    permissions === null ||
    duocMo(
      screen,
      (key) => permissions.includes(key),
      (role) => role === userRole?.toUpperCase(),
    );
  if (allowed) return <>{children}</>;
  return (
    <div className="flex h-full items-center justify-center p-8" data-testid="no-access-page">
      <div className="max-w-lg text-center">
        <h1 className="mb-2 text-xl font-semibold text-slate-900">Bạn không có quyền dùng màn này</h1>
        <p className="mb-4 text-slate-600">
          Màn "{screen.label}" chỉ dành cho người được cấp quyền. Nếu công việc của bạn cần đến, hãy liên hệ quản trị viên.
        </p>
        <Link to={LANDING_PATH} className="font-medium text-[#003973] underline">
          Về bảng điều khiển
        </Link>
      </div>
    </div>
  );
}
