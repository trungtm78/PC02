/**
 * NotificationDropdown — Dropdown thông báo gắn vào bell icon trong MainLayout
 *
 * Features:
 * - Fetch notifications từ GET /notifications
 * - Hiển thị badge số chưa đọc trên bell icon
 * - Dropdown danh sách thông báo với icon theo loại
 * - Click vào thông báo → đánh dấu đã đọc + navigate đến link
 * - "Đánh dấu tất cả đã đọc" button
 * - "Xóa đã đọc" button
 * - Poll unread count mỗi 60 giây
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  X,
  CheckCheck,
  Trash2,
  AlertTriangle,
  FileText,
  FileCheck,
  Scale,
  Clock,
  Upload,
  Info,
  Loader2,
  Mail,
  ExternalLink,
  FileSpreadsheet,
  Unlock,
  Lock,
  BellRing,
  ListChecks,
} from 'lucide-react';
import { api } from '@/lib/api';
import { authStore } from '@/stores/auth.store';
import { formatVNDate } from '../lib/dates';
import { useCanOpenRegister } from '@/features/stay-register/useRegisterLink';
import { stayRegister as stayText } from '@/locales/stayRegister.vi';
import { StayRegisterKind } from '@/shared/enums/generated';

// ── Types ────────────────────────────────────────────────────────────────────

type NotificationType =
  | 'CASE_STATUS_CHANGED'
  | 'CASE_DEADLINE_NEAR'
  | 'CASE_ASSIGNED'
  | 'PETITION_RECEIVED'
  | 'PETITION_ASSIGNED'
  | 'PETITION_RESULT_REPORTED'
  | 'PETITION_DEADLINE_NEAR'
  | 'INCIDENT_ASSIGNED'
  | 'INCIDENT_CREATED'
  | 'UTDT_ASSIGNED'
  | 'DOCUMENT_UPLOADED'
  | 'SYSTEM'
  // Dynamic Report Builder (Báo cáo động, PR9 slice 3)
  | 'DYN_REPORT_RETURNED'
  | 'DYN_REPORT_APPROVED'
  | 'DYN_REPORT_UNLOCK_GRANTED'
  | 'DYN_REPORT_UNLOCK_REQUESTED'
  | 'DYN_REPORT_PERIOD_FINALIZED'
  | 'DYN_REPORT_DEADLINE_REMINDER'
  // Ward assignment requests (Hồ sơ phân công phường/xã) — web bell only
  | 'WARD_ASSIGNMENT_SUBMITTED'
  | 'WARD_ASSIGNMENT_RESUBMITTED'
  | 'WARD_ASSIGNMENT_RETURNED'
  | 'WARD_ASSIGNMENT_APPROVED'
  | 'WARD_ASSIGNMENT_DEADLINE_NEAR'
  | 'WARD_ASSIGNMENT_OVERDUE'
  // Suspension register (Sổ Tạm đình chỉ): one entry's bell, and the summary of many at once
  | 'STAY_ALERT_LEVEL'
  | 'STAY_ALERT_DIGEST';

/** The bells that point into the suspension register: opened only by who may still read it. */
const STAY_ALERT_TYPES: readonly NotificationType[] = ['STAY_ALERT_LEVEL', 'STAY_ALERT_DIGEST'];

interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  isRead: boolean;
  link?: string;
  createdAt: string;
  readAt?: string;
}

interface NotificationListResponse {
  success: boolean;
  data: Notification[];
  total: number;
  unreadCount: number;
}

// ── Icon & color per type ─────────────────────────────────────────────────────

const TYPE_CONFIG: Record<
  NotificationType,
  { icon: React.ReactNode; bg: string; text: string }
> = {
  CASE_STATUS_CHANGED: {
    icon: <Scale className="w-4 h-4" />,
    bg: 'bg-blue-100',
    text: 'text-blue-600',
  },
  CASE_DEADLINE_NEAR: {
    icon: <Clock className="w-4 h-4" />,
    bg: 'bg-amber-100',
    text: 'text-amber-600',
  },
  CASE_ASSIGNED: {
    icon: <FileText className="w-4 h-4" />,
    bg: 'bg-purple-100',
    text: 'text-purple-600',
  },
  PETITION_RECEIVED: {
    icon: <FileText className="w-4 h-4" />,
    bg: 'bg-green-100',
    text: 'text-green-600',
  },
  PETITION_ASSIGNED: {
    icon: <Mail className="w-4 h-4" />,
    bg: 'bg-violet-100',
    text: 'text-violet-600',
  },
  PETITION_RESULT_REPORTED: {
    icon: <FileCheck className="w-4 h-4" />,
    bg: 'bg-green-100',
    text: 'text-green-600',
  },
  INCIDENT_ASSIGNED: {
    icon: <AlertTriangle className="w-4 h-4" />,
    bg: 'bg-orange-100',
    text: 'text-orange-600',
  },
  INCIDENT_CREATED: {
    icon: <AlertTriangle className="w-4 h-4" />,
    bg: 'bg-orange-100',
    text: 'text-orange-600',
  },
  UTDT_ASSIGNED: {
    icon: <ExternalLink className="w-4 h-4" />,
    bg: 'bg-indigo-100',
    text: 'text-indigo-600',
  },
  PETITION_DEADLINE_NEAR: {
    icon: <AlertTriangle className="w-4 h-4" />,
    bg: 'bg-red-100',
    text: 'text-red-600',
  },
  DOCUMENT_UPLOADED: {
    icon: <Upload className="w-4 h-4" />,
    bg: 'bg-slate-100',
    text: 'text-slate-600',
  },
  SYSTEM: {
    icon: <Info className="w-4 h-4" />,
    bg: 'bg-slate-100',
    text: 'text-slate-600',
  },
  DYN_REPORT_RETURNED: {
    icon: <FileSpreadsheet className="w-4 h-4" />,
    bg: 'bg-amber-100',
    text: 'text-amber-600',
  },
  DYN_REPORT_APPROVED: {
    icon: <FileSpreadsheet className="w-4 h-4" />,
    bg: 'bg-green-100',
    text: 'text-green-600',
  },
  DYN_REPORT_UNLOCK_GRANTED: {
    icon: <Unlock className="w-4 h-4" />,
    bg: 'bg-blue-100',
    text: 'text-blue-600',
  },
  DYN_REPORT_UNLOCK_REQUESTED: {
    icon: <Unlock className="w-4 h-4" />,
    bg: 'bg-violet-100',
    text: 'text-violet-600',
  },
  DYN_REPORT_PERIOD_FINALIZED: {
    icon: <Lock className="w-4 h-4" />,
    bg: 'bg-slate-100',
    text: 'text-slate-600',
  },
  DYN_REPORT_DEADLINE_REMINDER: {
    icon: <Clock className="w-4 h-4" />,
    bg: 'bg-red-100',
    text: 'text-red-600',
  },
  WARD_ASSIGNMENT_SUBMITTED: {
    icon: <FileText className="w-4 h-4" />,
    bg: 'bg-blue-100',
    text: 'text-blue-600',
  },
  WARD_ASSIGNMENT_RESUBMITTED: {
    icon: <FileText className="w-4 h-4" />,
    bg: 'bg-violet-100',
    text: 'text-violet-600',
  },
  WARD_ASSIGNMENT_RETURNED: {
    icon: <FileText className="w-4 h-4" />,
    bg: 'bg-amber-100',
    text: 'text-amber-600',
  },
  WARD_ASSIGNMENT_APPROVED: {
    icon: <FileText className="w-4 h-4" />,
    bg: 'bg-green-100',
    text: 'text-green-600',
  },
  WARD_ASSIGNMENT_DEADLINE_NEAR: {
    icon: <Clock className="w-4 h-4" />,
    bg: 'bg-amber-100',
    text: 'text-amber-600',
  },
  WARD_ASSIGNMENT_OVERDUE: {
    icon: <AlertTriangle className="w-4 h-4" />,
    bg: 'bg-red-100',
    text: 'text-red-600',
  },
  STAY_ALERT_LEVEL: {
    icon: <BellRing className="w-4 h-4" data-icon="stay-alert-level" />,
    bg: 'bg-red-100',
    text: 'text-red-600',
  },
  STAY_ALERT_DIGEST: {
    icon: <ListChecks className="w-4 h-4" data-icon="stay-alert-digest" />,
    bg: 'bg-amber-100',
    text: 'text-amber-600',
  },
};

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Vừa xong';
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ngày trước`;
  return formatVNDate(dateStr);
}

// ── Component ─────────────────────────────────────────────────────────────────

export function NotificationDropdown() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const [isDeletingRead, setIsDeletingRead] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const canOpenRegister = useCanOpenRegister(StayRegisterKind.SUSPENSION);
  // The bell whose register the person can no longer open: said in the dropdown, never an error page.
  const [refusedId, setRefusedId] = useState<string | null>(null);

  // ── Fetch notifications ─────────────────────────────────────────────────────
  const fetchNotifications = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.get<NotificationListResponse>('/notifications', {
        params: { limit: 20 },
      });
      setNotifications(res.data.data ?? []);
      setUnreadCount(res.data.unreadCount ?? 0);
    } catch {
      // fail silently — don't break the layout
    } finally {
      setIsLoading(false);
    }
  }, []);

  // ── Fetch unread count ──────────────────────────────────────────────────────
  const fetchUnreadCount = useCallback(async () => {
    try {
      const res = await api.get<{ unreadCount: number }>('/notifications/unread-count');
      setUnreadCount(res.data.unreadCount ?? 0);
    } catch {
      // fail silently
    }
  }, []);

  // ── SSE subscription — real-time badge updates ──────────────────────────────
  useEffect(() => {
    const token = authStore.getAccessToken();
    if (!token) return;
    let fallback: ReturnType<typeof setInterval> | null = null;

    void fetchUnreadCount(); // initial fetch

    const es = new EventSource(
      `/api/v1/notifications/stream?token=${encodeURIComponent(token)}`,
    );

    es.onmessage = (e: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(e.data ?? '{}') as { type?: string };
        if (parsed.type === 'unread-count-update') void fetchUnreadCount();
        // heartbeat: ignore
      } catch {
        // malformed message — ignore
      }
    };

    es.onerror = () => {
      es.close();
      // Fallback to 60s polling if SSE fails
      fallback = setInterval(() => void fetchUnreadCount(), 60_000);
    };

    return () => {
      es.close();
      if (fallback) clearInterval(fallback);
    };
  }, [fetchUnreadCount]);

  // ── Open / close dropdown ────────────────────────────────────────────────────
  const handleBellClick = () => {
    if (!open) {
      setRefusedId(null);
      void fetchNotifications();
    }
    setOpen((v) => !v);
  };

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  // ── Click notification ────────────────────────────────────────────────────────
  const handleNotificationClick = async (n: Notification) => {
    try {
      await api.patch(`/notifications/${n.id}/read`);
      setNotifications((prev) =>
        prev.map((item) => (item.id === n.id ? { ...item, isRead: true } : item))
      );
      if (!n.isRead) setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // fail silently
    }
    if (STAY_ALERT_TYPES.includes(n.type) && !canOpenRegister) {
      setRefusedId(n.id);
      return;
    }
    setOpen(false);
    if (n.link) navigate(n.link);
  };

  // ── Mark all read ──────────────────────────────────────────────────────────
  const handleMarkAllRead = async () => {
    setIsMarkingAll(true);
    try {
      await api.patch('/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // fail silently
    } finally {
      setIsMarkingAll(false);
    }
  };

  // ── Delete read notifications ─────────────────────────────────────────────
  const handleDeleteRead = async () => {
    setIsDeletingRead(true);
    try {
      await api.delete('/notifications/read');
      setNotifications((prev) => prev.filter((n) => !n.isRead));
    } catch {
      // fail silently
    } finally {
      setIsDeletingRead(false);
    }
  };

  // ── Delete one notification ───────────────────────────────────────────────
  const handleDeleteOne = async (e: React.MouseEvent, id: string, wasRead: boolean) => {
    e.stopPropagation();
    try {
      await api.delete(`/notifications/${id}`);
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      if (!wasRead) setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // fail silently
    }
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="relative" ref={dropdownRef}>
      {/* Bell button */}
      <button
        onClick={handleBellClick}
        className="relative p-2 hover:bg-slate-100 rounded transition-colors"
        aria-label="Thông báo"
        data-testid="notification-bell"
      >
        <Bell className="w-5 h-5 text-slate-600" />
        {unreadCount > 0 && (
          <span
            className="absolute top-1 right-1 min-w-4 h-4 px-0.5 bg-secondary text-white text-xs rounded-full flex items-center justify-center font-bold leading-none"
            data-testid="notification-badge"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {/* Dropdown panel */}
      {open && (
        <div
          className="absolute right-0 top-full mt-2 w-96 bg-white border border-slate-200 rounded-lg shadow-xl z-50 overflow-hidden"
          data-testid="notification-dropdown"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-primary" />
              <h3 className="font-semibold text-slate-800 text-sm">Thông báo</h3>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 bg-secondary text-white text-xs rounded-full font-medium">
                  {unreadCount} chưa đọc
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              {unreadCount > 0 && (
                <button
                  onClick={() => void handleMarkAllRead()}
                  disabled={isMarkingAll}
                  className="flex items-center gap-1 px-2 py-1 text-xs text-primary hover:bg-blue-50 rounded transition-colors disabled:opacity-50"
                  title="Đánh dấu tất cả đã đọc"
                  data-testid="btn-mark-all-read"
                >
                  {isMarkingAll ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <CheckCheck className="w-3 h-3" />
                  )}
                  Đọc tất cả
                </button>
              )}
              <button
                onClick={() => void handleDeleteRead()}
                disabled={isDeletingRead || notifications.filter((n) => n.isRead).length === 0}
                className="flex items-center gap-1 px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 rounded transition-colors disabled:opacity-30"
                title="Xóa thông báo đã đọc"
                data-testid="btn-delete-read"
              >
                {isDeletingRead ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Trash2 className="w-3 h-3" />
                )}
                Xóa đã đọc
              </button>
              <button
                onClick={() => setOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Notification list */}
          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
            {isLoading ? (
              <div className="flex items-center justify-center py-10">
                <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
                <span className="ml-2 text-sm text-slate-500">Đang tải...</span>
              </div>
            ) : notifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-slate-400">
                <Bell className="w-10 h-10 mb-2 opacity-30" />
                <p className="text-sm font-medium">Không có thông báo</p>
                <p className="text-xs mt-1">Mọi hoạt động sẽ hiển thị ở đây</p>
              </div>
            ) : (
              notifications.map((n) => {
                const cfg = TYPE_CONFIG[n.type] ?? TYPE_CONFIG.SYSTEM;
                return (
                  <div
                    key={n.id}
                    onClick={() => void handleNotificationClick(n)}
                    className={`flex items-start gap-3 px-4 py-3 cursor-pointer hover:bg-slate-50 transition-colors group ${
                      !n.isRead ? 'bg-blue-50/40' : ''
                    }`}
                    data-testid="notification-item"
                  >
                    {/* Type icon */}
                    <div
                      className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center mt-0.5 ${cfg.bg} ${cfg.text}`}
                    >
                      {cfg.icon}
                    </div>

                    {/* Content */}
                    <div className="flex-1 min-w-0">
                      {STAY_ALERT_TYPES.includes(n.type) && (
                        <p className="text-xs font-medium text-slate-500 mb-0.5">
                          {stayText.alerts.typeLabels[n.type as 'STAY_ALERT_LEVEL' | 'STAY_ALERT_DIGEST']}
                        </p>
                      )}
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`text-sm leading-snug ${
                            !n.isRead ? 'font-semibold text-slate-900' : 'font-medium text-slate-700'
                          }`}
                        >
                          {n.title}
                        </p>
                        {/* Unread dot */}
                        {!n.isRead && (
                          <span className="flex-shrink-0 w-2 h-2 bg-primary rounded-full mt-1.5" />
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{n.message}</p>
                      {refusedId === n.id && (
                        <p role="status" className="text-xs text-red-700 mt-1">
                          {stayText.alerts.noAccess}
                        </p>
                      )}
                      <p className="text-xs text-slate-400 mt-1">{timeAgo(n.createdAt)}</p>
                    </div>

                    {/* Delete button (visible on hover) */}
                    <button
                      onClick={(e) => void handleDeleteOne(e, n.id, n.isRead)}
                      className="flex-shrink-0 p-1 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded opacity-0 group-hover:opacity-100 transition-all mt-0.5"
                      title="Xóa thông báo này"
                      data-testid="btn-delete-notification"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer */}
          {notifications.length > 0 && (
            <div className="border-t border-slate-200 px-4 py-2.5 bg-slate-50">
              <p className="text-xs text-slate-500 text-center">
                Hiển thị {notifications.length} thông báo gần nhất
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
