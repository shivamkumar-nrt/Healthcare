'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Bell, CheckCheck, ChevronRight, Loader2 } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { inventoryApi, stockAlertCount } from '@/lib/pharmacyApi';
import { notificationsApi } from '@/lib/api/communicationsApi';
import {
  COMM_SLUGS,
  NOTIFICATIONS_CHANGED_EVENT,
  announceNotificationsChanged,
  markNotificationRead,
  type NotificationRow,
} from '@/lib/communications';
import { resolveNotificationTarget, timeAgo } from '@/lib/notificationLinks';
import { resolveEmrUrl } from '@/lib/emrHome';
import { formatDateTime } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';

/** How many of the latest notifications the tray lists. */
const TRAY_SIZE = 20;
/** How often the unread badge is refreshed while the app is open. */
const BADGE_REFRESH_MS = 60_000;

/**
 * The bell: the operator's notifications in a tray, newest first, each one a
 * link to where it can be acted on.
 *
 * Stock alerts (low, out, near expiry, expired) were what the bell used to
 * open; they stay, pinned at the top of the tray, because they are counted
 * live from stock rather than sent as notifications.
 */
export default function NotificationTray() {
  const router = useRouter();
  const { hasAccess, hasSlug } = useRBAC();
  const canSeeStock = hasAccess('CAN_MANAGE_INVENTORY');
  const canRead = hasSlug(COMM_SLUGS.notificationRead);
  const canUpdate = hasSlug(COMM_SLUGS.notificationUpdate);

  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<NotificationRow[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [stockAlerts, setStockAlerts] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const loadBadge = useCallback(async () => {
    if (canRead) {
      try {
        const page = await notificationsApi.list('unread', 1, 1);
        setUnread(page.meta.totalItems);
      } catch {
        // The badge is a hint; a failed refresh keeps the last count.
      }
    }
    if (canSeeStock) {
      try {
        setStockAlerts(stockAlertCount(await inventoryApi.summary()) ?? 0);
      } catch {
        setStockAlerts(null);
      }
    }
  }, [canRead, canSeeStock]);

  useLoadEffect(loadBadge, [loadBadge]);
  useEffect(() => {
    const timer = window.setInterval(() => void loadBadge(), BADGE_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [loadBadge]);
  // Read or deleted on the Communications page: the count follows at once.
  useEffect(() => {
    const onChanged = () => void loadBadge();
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged);
  }, [loadBadge]);

  const loadTray = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    setFailed(false);
    try {
      const page = await notificationsApi.list('all', 1, TRAY_SIZE);
      setRows(page.data);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [canRead]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      void loadTray();
      void loadBadge();
    }
  };

  // Closes on a click outside or Escape, like the profile menu beside it.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const markReadLocally = (id: string) => {
    // Decided from the rows in hand: a flag set inside a state updater is
    // still false here, which left the badge unchanged after a read.
    const next = markNotificationRead(rows, id);
    if (!next.wasUnread) return;
    setRows(next.rows);
    setUnread((prev) => Math.max(0, prev - 1));
  };

  const openNotification = (row: NotificationRow) => {
    if (!row.isRead && canUpdate) {
      markReadLocally(row.id);
      // The server's count is re-read once the read is saved, so the badge
      // cannot drift from it; the list on the Communications page hears too.
      void notificationsApi
        .markRead(row.id)
        .then(() => announceNotificationsChanged())
        .catch(() => void loadBadge());
    }
    const target = resolveNotificationTarget(row.actionUrl);
    if (!target) return;
    setOpen(false);
    if (target.kind === 'app') {
      router.push(target.href);
      return;
    }
    const url = resolveEmrUrl(window.location, target.path);
    if (url) window.location.assign(url);
  };

  const markAll = async () => {
    try {
      await notificationsApi.markAllRead();
      setRows((prev) => (prev ?? []).map((row) => ({ ...row, isRead: true })));
      setUnread(0);
      announceNotificationsChanged();
    } catch {
      // Left as it was; the next open shows the true state.
    }
  };

  if (!canRead && !canSeeStock) return null;

  const hasStockAlerts = (stockAlerts ?? 0) > 0;

  return (
    <div className="relative" ref={wrapperRef}>
      <button
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={unread > 0 ? `${unread} unread notification(s)` : 'Notifications'}
        className={`p-2 rounded-xl bg-card border text-foreground relative block transition-colors ${
          open ? 'border-primary' : 'border-border hover:border-primary'
        }`}
      >
        <Bell className="w-4 h-4" />
        {unread > 0 ? (
          <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-danger text-danger-foreground font-bold text-[11px] flex items-center justify-center">
            {unread > 99 ? '99+' : unread}
          </span>
        ) : (
          hasStockAlerts && (
            <span
              className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-warning ring-2 ring-card"
              aria-label="Stock alerts pending"
            />
          )
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="pharmacy-popup absolute right-0 top-12 z-50 flex max-h-[70vh] w-96 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="text-sm font-semibold text-foreground">
              Notifications
              {unread > 0 && (
                <span className="ml-2 rounded-md bg-danger/10 px-1.5 py-0.5 text-[11px] font-semibold text-danger-emphasis">
                  {unread} unread
                </span>
              )}
            </div>
            {canUpdate && unread > 0 && (
              <button
                onClick={() => void markAll()}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-primary-emphasis hover:bg-muted"
              >
                <CheckCheck className="h-3.5 w-3.5" /> Mark all read
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto">
            {canSeeStock && hasStockAlerts && (
              <Link
                href="/inventory?view=items&filter=alerts"
                onClick={() => setOpen(false)}
                className="flex items-center gap-3 border-b border-border bg-warning/10 px-4 py-3 hover:bg-warning/15"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-warning-emphasis" />
                <span className="flex-1 text-[13px] text-foreground">
                  <b>{stockAlerts}</b> item{stockAlerts === 1 ? '' : 's'} low on stock, expiring or expired
                </span>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </Link>
            )}

            {!canRead ? null : loading && rows === null ? (
              <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading…
              </div>
            ) : failed ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                Notifications could not be loaded.{' '}
                <button onClick={() => void loadTray()} className="font-medium text-primary-emphasis underline">
                  Try again
                </button>
              </div>
            ) : (rows ?? []).length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">You&rsquo;re all caught up.</div>
            ) : (
              <ul className="divide-y divide-border">
                {(rows ?? []).map((row) => {
                  const target = resolveNotificationTarget(row.actionUrl);
                  return (
                    <li key={row.id}>
                      <button
                        onClick={() => openNotification(row)}
                        title={formatDateTime(row.createdAt)}
                        className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted ${
                          row.isRead ? '' : 'bg-primary/5'
                        }`}
                      >
                        <span
                          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${row.isRead ? 'bg-transparent' : 'bg-primary'}`}
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block truncate text-[13px] ${
                              row.isRead ? 'text-foreground' : 'font-semibold text-foreground'
                            }`}
                          >
                            {row.title}
                          </span>
                          <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">
                            {row.message}
                          </span>
                          <span className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                            {timeAgo(row.createdAt)}
                            {target && (
                              <span className="font-medium text-primary-emphasis">
                                {row.actionLabel || 'Open'} &rarr;
                              </span>
                            )}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {canRead && (
            <Link
              href="/communications?channel=notifications"
              onClick={() => setOpen(false)}
              className="border-t border-border px-4 py-2.5 text-center text-xs font-medium text-primary-emphasis hover:bg-muted"
            >
              View all notifications
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
