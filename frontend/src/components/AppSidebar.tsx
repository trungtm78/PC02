import { useEffect, useMemo, useState } from 'react';
import type { ElementType } from 'react';
import { useBadgeCounts } from '../hooks/useBadgeCounts';
import { Link, useLocation } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  Clock,
  Search,
  Star,
  X,
  AlertTriangle,
} from 'lucide-react';
import { khopKhongDau } from '@/lib/bo-dau';
import {
  useMenuSections,
  type ResolvedMenuItem,
  type ResolvedMenuSection,
} from '@/lib/features';

// Aliases so the rest of the file (which pre-dates the refactor) reads unchanged.
type MenuItem = ResolvedMenuItem;
type MenuSection = ResolvedMenuSection;

/* ─── Component ──────────────────────────────────────────────── */

interface AppSidebarProps {
  /** Called when the user clicks the mobile close (X) button or otherwise dismisses the drawer */
  onClose?: () => void;
  /** True when the sidebar is rendered as a mobile drawer overlay (controlled by MainLayout). Forces isCompact=false to prevent the 64px-wide compact mode from rendering inside the drawer. */
  isMobileOpen?: boolean;
}

export function AppSidebar({ onClose, isMobileOpen = false }: AppSidebarProps = {}) {
  const location = useLocation();
  const { counts } = useBadgeCounts();
  const menuSections = useMenuSections();

  // Map item id → live badge count from API
  const liveBadges: Record<string, number> = useMemo(
    () => ({
      'cases-list': counts.cases,
      suspects: counts.suspects,
      petitions: counts.petitions,
      incidents: counts.incidents,
      'incidents-list': counts.incidents,
      'overdue-records': counts.overdueRecords,
    }),
    [counts],
  );

  const [expandedSections, setExpandedSections] = useState<Set<string>>(
    new Set(['main', 'business']),
  );
  const [expandedMenus, setExpandedMenus] = useState<Set<string>>(
    new Set(['cases', 'subjects']),
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [favorites, setFavorites] = useState<Set<string>>(new Set(['dashboard', 'cases-list']));
  const [isCompactPreference, setIsCompactPreference] = useState(false);
  // Auto-decision #13: force isCompact=false when rendered as mobile drawer.
  // Prevents 64px compact mode from rendering inside the 260px drawer overlay.
  const isCompact = isMobileOpen ? false : isCompactPreference;
  const setIsCompact = setIsCompactPreference;
  const [recentItems, setRecentItems] = useState<string[]>(['cases-list', 'petitions', 'export-reports']);
  const [showRemoveFavoriteModal, setShowRemoveFavoriteModal] = useState(false);
  const [itemToRemove, setItemToRemove] = useState<{ id: string; label: string } | null>(null);

  // Every id currently reachable in the live menu (from enabled features).
  // Used to drop stale ids out of hardcoded initial state — otherwise a
  // feature flag toggle or a renamed menu entry leaves dead entries in
  // favorites/expanded/recent that the UI can't clean up.
  const validIds = useMemo(() => {
    const ids = new Set<string>();
    const walk = (items: MenuItem[]) => {
      for (const item of items) {
        ids.add(item.id);
        if (item.children) walk(item.children);
      }
    };
    menuSections.forEach((s) => {
      ids.add(s.id);
      walk(s.items);
    });
    return ids;
  }, [menuSections]);

  // Prune stale ids once the menu is loaded. Fires whenever menuSections
  // changes (flag toggle, hot reload, etc.) so state stays consistent.
  useEffect(() => {
    if (menuSections.length === 0) return;
    setFavorites((prev) => {
      const next = new Set([...prev].filter((id) => validIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
    setExpandedMenus((prev) => {
      const next = new Set([...prev].filter((id) => validIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
    setExpandedSections((prev) => {
      const next = new Set([...prev].filter((id) => validIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
    setRecentItems((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [validIds, menuSections]);

  const toggleSection = (sectionId: string) => {
    setExpandedSections((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) { next.delete(sectionId); } else { next.add(sectionId); }
      return next;
    });
  };

  const toggleMenu = (menuId: string) => {
    setExpandedMenus((prev) => {
      const next = new Set(prev);
      if (next.has(menuId)) { next.delete(menuId); } else { next.add(menuId); }
      return next;
    });
  };

  const toggleFavorite = (itemId: string, e: React.MouseEvent) => {
    // Ngôi sao nằm BÊN TRONG thẻ neo của mục. `stopPropagation` chặn được sự kiện của React,
    // nhưng KHÔNG chặn hành vi mặc định của trình duyệt trên thẻ neo — thiếu dòng dưới thì bấm
    // sao là vừa đổi yêu thích vừa điều hướng.
    e.preventDefault();
    e.stopPropagation();
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) { next.delete(itemId); } else { next.add(itemId); }
      return next;
    });
  };

  const handleRemoveFavoriteClick = (item: MenuItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setItemToRemove({ id: item.id, label: item.label });
    setShowRemoveFavoriteModal(true);
  };

  const confirmRemoveFavorite = () => {
    if (itemToRemove) {
      setFavorites((prev) => {
        const next = new Set(prev);
        next.delete(itemToRemove.id);
        return next;
      });
      setShowRemoveFavoriteModal(false);
      setItemToRemove(null);
    }
  };

  const isActive = (path?: string) => {
    if (!path) return false;
    // Handle paths with query strings (e.g. /vu-viec?phase=tiep-nhan)
    if (path.includes('?')) {
      return (location.pathname + location.search) === path;
    }
    // For plain paths, match pathname only (and no query string active)
    return location.pathname === path && !location.search;
  };

  const collapseAll = () => {
    setExpandedSections(new Set());
    setExpandedMenus(new Set());
  };

  const expandAll = () => {
    setExpandedSections(new Set(menuSections.map((s) => s.id)));
    const allMenuIds: string[] = [];
    menuSections.forEach((section) => {
      section.items.forEach((item) => {
        if (item.children) allMenuIds.push(item.id);
      });
    });
    setExpandedMenus(new Set(allMenuIds));
  };

  /* ── Search ──────────────────────────────────────────── */

  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return null;
    const results: Array<{ item: MenuItem; path: string; section: string }> = [];

    const searchInItems = (items: MenuItem[], sectionLabel: string, parentPath = '') => {
      items.forEach((item) => {
        const fullLabel = parentPath ? `${parentPath} > ${item.label}` : item.label;
        if (khopKhongDau(item.label, searchQuery)) {
          results.push({ item, path: fullLabel, section: sectionLabel });
        }
        if (item.children) {
          searchInItems(item.children, sectionLabel, fullLabel);
        }
      });
    };

    menuSections.forEach((section) => {
      searchInItems(section.items, section.label);
    });
    return results;
  }, [searchQuery, menuSections]);

  /* ── Favorites ───────────────────────────────────────── */

  const favoriteItems = useMemo(() => {
    const items: MenuItem[] = [];
    const findFavorites = (menuItems: MenuItem[]) => {
      menuItems.forEach((item) => {
        if (favorites.has(item.id)) items.push(item);
        if (item.children) findFavorites(item.children);
      });
    };
    menuSections.forEach((section) => findFavorites(section.items));
    return items;
  }, [favorites, menuSections]);

  /* ── Render helpers ──────────────────────────────────── */

  const renderMenuItem = (item: MenuItem, level = 0) => {
    const hasChildren = item.children && item.children.length > 0;
    const isExpanded = expandedMenus.has(item.id);
    const active = isActive(item.path);
    const isFavorite = favorites.has(item.id);
    const isRecent = recentItems.includes(item.id);
    const Icon = item.icon;
    const badgeCount = liveBadges[item.id] ?? item.badge;

    const paddingClass = level === 0 ? '' : level === 1 ? 'pl-6' : 'pl-10';

    // Nhóm (có con) hoặc mục không có đường dẫn thì là NÚT; còn lại là LIÊN KẾT thật.
    const Comp = (hasChildren || !item.path ? 'button' : Link) as ElementType;

    return (
      <div key={item.id}>
        {/*
          Đi tới một địa chỉ thì là LIÊN KẾT; mở/đóng một nhóm thì là NÚT. Hai thứ khác nhau về
          bản chất, không phải về cách vẽ — nên `className` giữ y nguyên cho cả hai.

          Đo trên máy thật 29/08/2026: toàn ứng dụng có 0 thẻ `<a>` và 33 `<button>`, điều hướng
          đi 100% bằng `onClick`. Hệ quả: không Ctrl+bấm mở tab mới, không chuột giữa, không
          chuột phải sao chép địa chỉ, không rê chuột xem đích. Với 238 cán bộ mở song song hai
          hồ sơ để đối chiếu thì đó là thao tác hằng ngày.
        */}
        <Comp
          data-testid={`sidebar-item-${item.id}`}
          {...(hasChildren
            ? { onClick: () => toggleMenu(item.id), 'aria-expanded': isExpanded }
            : { to: item.path! })}
          className={`w-full flex items-center gap-2 px-3 py-2 text-left transition-all group rounded ${
            isCompact ? 'justify-center' : ''
          } ${
            active
              ? 'bg-sidebar-primary text-white font-semibold shadow-sm'
              : 'text-white/90 hover:bg-white/10 hover:text-white'
          } ${paddingClass}`}
        >
          <Icon className={`flex-shrink-0 ${isCompact ? 'w-5 h-5' : 'w-4 h-4'}`} />

          {!isCompact && (
            <>
              <span className="flex-1 text-sm truncate">{item.label}</span>

              {!!badgeCount && (
                <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-secondary text-white">
                  {badgeCount}
                </span>
              )}

              {isRecent && !active && <Clock className="w-3 h-3 text-accent" />}

              {!hasChildren && (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={(e) => toggleFavorite(item.id, e)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleFavorite(item.id, e as unknown as React.MouseEvent);
                    }
                  }}
                  className={`opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer ${
                    isFavorite ? 'opacity-100' : ''
                  }`}
                  aria-label={isFavorite ? 'Bỏ yêu thích' : 'Thêm vào yêu thích'}
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      isFavorite ? 'fill-accent text-accent' : 'text-white/40 hover:text-accent'
                    }`}
                  />
                </div>
              )}

              {hasChildren && (
                isExpanded
                  ? <ChevronDown className="w-4 h-4 opacity-70" />
                  : <ChevronRight className="w-4 h-4 opacity-70" />
              )}
            </>
          )}
        </Comp>

        {hasChildren && isExpanded && !isCompact && (
          <div className="bg-black/10 rounded-lg mt-1 mb-1">
            {item.children!.map((child) => renderMenuItem(child, level + 1))}
          </div>
        )}
      </div>
    );
  };

  const renderSection = (section: MenuSection) => {
    const isExpanded = expandedSections.has(section.id);
    const SectionIcon = section.icon;

    return (
      <div key={section.id} className="mb-2">
        <button
          data-testid={`sidebar-section-${section.id}`}
          onClick={() => toggleSection(section.id)}
          aria-expanded={isExpanded}
          className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-bold uppercase tracking-wider text-accent hover:text-accent/80 transition-colors rounded hover:bg-white/5 ${
            isCompact ? 'justify-center' : ''
          }`}
        >
          <SectionIcon className="w-4 h-4" />
          {!isCompact && (
            <>
              <span className="flex-1 text-left">{section.label}</span>
              {isExpanded
                ? <ChevronUp className="w-3.5 h-3.5" />
                : <ChevronDown className="w-3.5 h-3.5" />}
            </>
          )}
        </button>

        {isExpanded && (
          <div className="mt-1 space-y-0.5">
            {section.items.map((item) => renderMenuItem(item, 0))}
          </div>
        )}
      </div>
    );
  };

  /* ── Main Render ─────────────────────────────────────── */

  return (
    <aside
      data-testid="main-sidebar"
      style={isCompact ? { width: '64px', minWidth: '64px' } : { width: '260px', minWidth: '260px' }}
      className="bg-primary text-white border-r border-white/10 flex flex-col transition-all duration-300 shadow-xl h-full"
    >
      {/* Mobile close button — only visible <lg when drawer is open */}
      {onClose && (
        <button
          data-testid="sidebar-close-mobile"
          onClick={onClose}
          className="lg:hidden absolute top-2 right-2 z-10 p-2 rounded-md hover:bg-white/10 transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
          aria-label="Đóng menu"
        >
          <X className="w-5 h-5 text-white" />
        </button>
      )}

      {/* Header */}
      <div className="p-3 border-b border-white/10">
        {!isCompact && (
          <div className="relative mb-3">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/50" />
            <input
              data-testid="sidebar-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm kiếm menu..."
              className="w-full pl-8 pr-3 py-1.5 text-sm bg-white/10 border border-white/20 text-white placeholder:text-white/50 rounded focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent"
            />
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            data-testid="sidebar-toggle"
            onClick={() => setIsCompact(!isCompact)}
            className="p-1.5 hover:bg-white/10 rounded transition-colors"
            title={isCompact ? 'Mở rộng' : 'Thu gọn'}
          >
            <ChevronLeft
              className={`w-4 h-4 text-white/70 transition-transform ${isCompact ? 'rotate-180' : ''}`}
            />
          </button>

          {!isCompact && (
            <>
              <button
                onClick={collapseAll}
                className="flex-1 px-2 py-1 text-xs text-white/70 hover:bg-white/10 rounded transition-colors"
              >
                Thu gọn
              </button>
              <button
                onClick={expandAll}
                className="flex-1 px-2 py-1 text-xs text-white/70 hover:bg-white/10 rounded transition-colors"
              >
                Mở rộng
              </button>
            </>
          )}
        </div>
      </div>

      {/* Search Results */}
      {searchResults && searchResults.length > 0 && !isCompact && (
        <div className="flex-1 overflow-y-auto p-2">
          <div className="text-xs font-medium text-white/50 mb-2 px-2">
            Kết quả ({searchResults.length})
          </div>
          {searchResults.map((result) => {
            const Icon = result.item.icon;
            const KetQua = (result.item.path ? Link : 'button') as ElementType;
            return (
              // Tìm kiếm khớp cả NHÓM, mà nhóm không có đường dẫn. Dựng nó thành liên kết
              // `#` là bịa ra một liên kết giả: bấm thì đổi mỗi dấu thăng, còn "sao chép địa
              // chỉ" ra một thứ vô nghĩa. Không có đích thì đúng bản chất nó là cái nút.
              <KetQua
                key={result.item.id}
                data-testid={`sidebar-search-${result.item.id}`}
                {...(result.item.path
                  ? { to: result.item.path, onClick: () => setSearchQuery('') }
                  : { onClick: () => { toggleMenu(result.item.id); setSearchQuery(''); } })}
                className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-white/10 rounded transition-colors mb-1 text-white/90"
              >
                <Icon className="w-4 h-4 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <span className="text-sm truncate block">{result.item.label}</span>
                  <span className="text-xs text-white/40 truncate block">{result.section}</span>
                </div>
              </KetQua>
            );
          })}
        </div>
      )}

      {searchResults && searchResults.length === 0 && !isCompact && (
        <p role="status" className="flex-1 px-4 py-3 text-sm text-white/70">
          Không có mục nào tên như "{searchQuery.trim()}"
        </p>
      )}

      {/* Favorites */}
      {!searchQuery && favoriteItems.length > 0 && !isCompact && (
        <div className="border-b border-white/10 p-2">
          <div className="flex items-center gap-1.5 px-2 mb-2">
            <Star className="w-3.5 h-3.5 fill-accent text-accent" />
            <span className="text-xs font-bold uppercase tracking-wider text-accent">
              Yêu thích
            </span>
          </div>
          {favoriteItems.slice(0, 5).map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.id}
                className={`group flex items-center gap-2 px-3 py-1.5 transition-all rounded-lg mb-0.5 ${
                  isActive(item.path)
                    ? 'bg-sidebar-primary text-white'
                    : 'text-white/90 hover:bg-white/10'
                }`}
              >
                <Link
                  data-testid={`sidebar-fav-${item.id}`}
                  to={item.path ?? '#'}
                  className="flex items-center gap-2 flex-1 text-left"
                >
                  <Icon className="w-4 h-4" />
                  <span className="text-sm truncate">{item.label}</span>
                </Link>
                <button
                  onClick={(e) => handleRemoveFavoriteClick(item, e)}
                  className="opacity-0 group-hover:opacity-100 transition-opacity p-0.5 hover:bg-red-500/20 rounded"
                  title="Xóa khỏi yêu thích"
                >
                  <X className="w-3.5 h-3.5 text-red-400" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Main Menu */}
      {!searchQuery && (
        <nav className="flex-1 overflow-y-auto p-2" data-testid="sidebar-nav">
          {menuSections.map((section) => renderSection(section))}
        </nav>
      )}

      {/* Footer */}
      {!isCompact && (
        <div className="p-3 border-t border-white/10 bg-black/20">
          <div className="text-xs text-white text-center">
            <p className="font-bold">PC02 - Quản lý vụ án</p>
            <p className="text-white/60 mt-0.5">Công an nhân dân · v{__APP_VERSION__}</p>
          </div>
        </div>
      )}

      {/* Remove Favorite Modal */}
      {showRemoveFavoriteModal && itemToRemove && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full">
            <div className="p-6">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 bg-red-100 rounded-lg flex items-center justify-center flex-shrink-0">
                  <AlertTriangle className="w-6 h-6 text-red-600" />
                </div>
                <div className="flex-1">
                  <h3 className="text-lg font-bold text-slate-800 mb-2">Xóa khỏi yêu thích</h3>
                  <p className="text-sm text-slate-600">
                    Bạn có chắc chắn muốn xóa{' '}
                    <strong>&quot;{itemToRemove.label}&quot;</strong> khỏi danh sách yêu thích?
                  </p>
                </div>
              </div>
            </div>
            <div className="border-t border-slate-200 p-4 flex gap-3 justify-end">
              <button
                onClick={() => {
                  setShowRemoveFavoriteModal(false);
                  setItemToRemove(null);
                }}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
              >
                Hủy
              </button>
              <button
                onClick={confirmRemoveFavorite}
                className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors"
              >
                Xóa
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
