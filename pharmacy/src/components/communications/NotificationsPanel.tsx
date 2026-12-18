'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { Bell, CheckCheck, Loader2, RotateCw, Trash2 } from 'lucide-react';
import { useToast } from '@/lib/toast';
import { count, formatDateTime } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import {
  announceNotificationsChanged,
  isPharmacyNotification,
  type NotificationReadFilter,
  type NotificationRow,
  type NotificationScope,
} from '@/lib/communications';
import { notificationsApi } from '@/lib/api/communicationsApi';
import Pagination from '@/components/Pagination';
import { Notice, smallButtonClass } from '@/components/ui/form';

/** The most recent notifications read at once; the pharmacy filter works on these. */
const WINDOW = 100;

/**
 * The signed-in user's own in-app notifications.
 *
 * `GET notifications` can filter on read state but not on what a
 * notification is about, so the newest {WINDOW} are read and "Pharmacy only"
 * is decided here from each row's entity type and link. Every row is the
 * user's own - the API scopes the list to the caller.
 */
export default function NotificationsPanel({
  canMark,
  canDelete,
  refreshKey,
}: {
  canMark: boolean;
  canDelete: boolean;
  refreshKey: number;
}) {
  const toast = useToast();
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [scope, setScope] = useState<NotificationScope>('pharmacy');
  const [read, setRead] = useState<NotificationReadFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const page = await notificationsApi.list(read, 1, WINDOW);
      setRows(page.data);
      setTotalItems(page.meta.totalItems);
    } catch (error) {
      setRows([]);
      setLoadError(error instanceof Error ? error.message : 'Could not load your notifications.');
    } finally {
      setIsLoading(false);
    }
    // refreshKey is a dependency on purpose: the page's Refresh button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read, refreshKey]);

  useLoadEffect(load, [load]);

  const shown = useMemo(
    () => (scope === 'pharmacy' ? rows.filter(isPharmacyNotification) : rows),
    [rows, scope],
  );
  const paged = usePagedRows(shown, `${scope}|${read}`);
  const unread = rows.filter((row) => !row.isRead).length;

  const markRead = async (row: NotificationRow) => {
    setBusyId(row.id);
    const updated = await toast.run(() => notificationsApi.markRead(row.id), {
      success: 'Marked as read.',
      failure: 'Could not mark it as read.',
    });
    setBusyId(null);
    if (updated) {
      announceNotificationsChanged();
      setRows((current) =>
        read === 'unread'
          ? current.filter((item) => item.id !== row.id)
          : current.map((item) => (item.id === row.id ? { ...item, isRead: true, readAt: updated.readAt } : item)),
      );
    }
  };

  const markAll = async () => {
    setBusyId('all');
    const result = await toast.run(() => notificationsApi.markAllRead(), {
      success: (data) => `${count(data?.updatedCount ?? 0)} marked as read.`,
      failure: 'Could not mark them as read.',
    });
    setBusyId(null);
    if (result) {
      announceNotificationsChanged();
      await load();
    }
  };

  const remove = async (row: NotificationRow) => {
    if (!window.confirm('Delete this notification?')) return;
    setBusyId(row.id);
    const result = await toast.run(() => notificationsApi.remove(row.id), {
      success: 'Notification deleted.',
      failure: 'Could not delete it.',
    });
    setBusyId(null);
    if (result) {
      announceNotificationsChanged();
      setRows((current) => current.filter((item) => item.id !== row.id));
    }
  };

  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-sm text-foreground flex items-center gap-2">
            <Bell className="w-4 h-4 text-info" /> Your notifications
          </h3>
          <p className="text-[11px] text-muted-foreground">
            In-app alerts sent to you - stock alerts, digests and the like.
            {unread > 0 && <span className="text-danger-emphasis"> {count(unread)} unread.</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Chips
            label="Which notifications"
            value={scope}
            onChange={setScope}
            options={[
              { value: 'pharmacy', label: 'Pharmacy only' },
              { value: 'all', label: 'Everything' },
            ]}
          />
          <Chips
            label="Read state"
            value={read}
            onChange={setRead}
            options={[
              { value: 'all', label: 'All' },
              { value: 'unread', label: 'Unread' },
            ]}
          />
          {canMark && (
            <button
              type="button"
              onClick={() => void markAll()}
              disabled={busyId !== null || unread === 0}
              className={smallButtonClass.secondary}
            >
              {busyId === 'all' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCheck className="w-3.5 h-3.5" />}
              Mark all read
            </button>
          )}
          <button type="button" onClick={() => void load()} aria-label="Refresh notifications" className={smallButtonClass.secondary}>
            {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCw className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {totalItems > WINDOW && (
        <div className="px-4 pt-3">
          <Notice tone="muted">
            Showing your {count(WINDOW)} most recent notifications of {count(totalItems)}. &ldquo;Mark all read&rdquo;
            covers every one of them.
          </Notice>
        </div>
      )}
      {loadError && (
        <div className="p-4">
          <Notice tone="danger">{loadError}</Notice>
        </div>
      )}

      {isLoading && rows.length === 0 ? (
        <p className="p-6 text-sm text-muted-foreground flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading…
        </p>
      ) : shown.length === 0 && !loadError ? (
        <p className="p-6 text-sm text-muted-foreground">
          {rows.length === 0
            ? read === 'unread'
              ? 'Nothing unread.'
              : 'You have no notifications.'
            : 'No pharmacy notifications here - switch to "Everything" to see the rest.'}
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {paged.pageRows.map((row) => (
            <li key={row.id} className={`px-4 py-3 flex items-start gap-3 ${row.isRead ? '' : 'bg-info/5'}`}>
              <span
                aria-hidden="true"
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${row.isRead ? 'bg-transparent' : 'bg-info'}`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className={`text-sm ${row.isRead ? 'text-foreground' : 'font-bold text-foreground'}`}>{row.title}</span>
                  <span className="text-[11px] text-muted-foreground tabular-nums">{formatDateTime(row.createdAt)}</span>
                </div>
                <p className="text-xs text-muted-foreground whitespace-pre-wrap mt-0.5">{row.message}</p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {canMark && !row.isRead && (
                  <button
                    type="button"
                    onClick={() => void markRead(row)}
                    disabled={busyId !== null}
                    className={smallButtonClass.secondary}
                    aria-label={`Mark "${row.title}" as read`}
                  >
                    {busyId === row.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCheck className="w-3.5 h-3.5" />}
                  </button>
                )}
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => void remove(row)}
                    disabled={busyId !== null}
                    className={smallButtonClass.secondary}
                    aria-label={`Delete "${row.title}"`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Pagination
        page={paged.page}
        pageSize={paged.pageSize}
        total={paged.total}
        onPageChange={paged.setPage}
        onPageSizeChange={paged.setPageSize}
        noun="notifications"
        isLoading={isLoading}
      />
    </div>
  );
}

function Chips<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<{ value: T; label: string }>;
}) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`inline-flex h-8 items-center px-3 rounded-full border text-xs font-bold transition-colors ${
              active ? 'bg-info/15 text-info border-info/40' : 'bg-card text-muted-foreground border-border hover:text-foreground'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
