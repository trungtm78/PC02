/**
 * <ListPageShell.Header> — header subcomponent.
 *
 * Slots: icon (lucide) + title (h1) + subtitle + actions (right-aligned).
 * The title keeps its own room: actions that do not fit beside it take their own lines below, nothing is cut (QR-31).
 * Title id matches Context titleId → section aria-labelledby relationship.
 */
import { type ReactNode } from 'react';
import { type LucideIcon } from 'lucide-react';
import { PAGE_HEADER, PAGE_TITLE, PAGE_SUBTITLE } from '@/constants/styles';
import { useListPageShellContext } from './ListPageShell';

export interface HeaderProps {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  actions?: ReactNode;
}

export function Header({ title, subtitle, icon: Icon, actions }: HeaderProps) {
  const { titleId } = useListPageShellContext();

  return (
    <header
      data-testid="list-page-shell-header"
      className={`${PAGE_HEADER} flex flex-wrap items-start justify-between gap-4`}
    >
      <div className="flex flex-[1_1_24rem] items-start gap-3 min-w-0">
        {Icon && (
          <div
            data-testid="list-page-shell-header-icon"
            className="flex-shrink-0 mt-1 p-2 rounded-lg bg-blue-50 text-blue-600"
          >
            <Icon className="w-5 h-5" />
          </div>
        )}
        <div className="min-w-0">
          <h1 id={titleId} className={`${PAGE_TITLE} break-words`}>
            {title}
          </h1>
          {subtitle && (
            <p
              data-testid="list-page-shell-header-subtitle"
              className={PAGE_SUBTITLE}
            >
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {actions && (
        // Pages hand their buttons in one row of their own: that row wraps too.
        <div
          data-testid="list-page-shell-header-actions"
          className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2 [&>div]:flex-wrap [&>div]:justify-end"
        >
          {actions}
        </div>
      )}
    </header>
  );
}
