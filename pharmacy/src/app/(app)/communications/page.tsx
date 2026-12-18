'use client';

import React, { Suspense, useCallback, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Bell, Loader2, Mail, MessageCircle, MessagesSquare, RotateCw, Smartphone } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { permissionHelp } from '@/lib/permissionHelp';
import {
  COMM_ANY_OF_SLUGS,
  COMM_CHANNELS,
  COMM_CHANNEL_LABELS,
  COMM_SLUGS,
  canOpenCommTab,
  channelStateFor,
  commAccess,
  isMessagingChannel,
  parseCommChannel,
  type ChannelStatus,
  type CommChannel,
} from '@/lib/communications';
import { communicationsApi } from '@/lib/api/communicationsApi';
import { PermissionNote } from '@/components/PermissionNote';
import { buttonClass } from '@/components/ui/form';
import ChannelPanel from '@/components/communications/ChannelPanel';
import NotificationsPanel from '@/components/communications/NotificationsPanel';

const CHANNEL_ICONS: Record<CommChannel, React.ComponentType<{ className?: string }>> = {
  whatsapp: MessageCircle,
  sms: Smartphone,
  email: Mail,
  notifications: Bell,
};

/**
 * Communications - WhatsApp, SMS, Email and Notifications.
 *
 * The menu links here as `/communications?channel=<key>`. A tab this role
 * cannot read anything on is hidden; one it can partly read shows what it
 * can and says what is withheld. See `@/lib/communications` for the gates.
 */
function CommunicationsScreen() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { currentUser, hasSlug } = useRBAC();
  const access = useMemo(() => commAccess(hasSlug), [hasSlug]);

  const [refreshKey, setRefreshKey] = useState(0);
  const [status, setStatus] = useState<ChannelStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  const allowed = COMM_CHANNELS.filter((channel) => canOpenCommTab(channel, access));
  const requested = parseCommChannel(searchParams.get('channel'));
  const channel: CommChannel = allowed.includes(requested) ? requested : (allowed[0] ?? requested);

  const loadStatus = useCallback(async () => {
    if (!access.canReadChannels) {
      setStatusLoading(false);
      return;
    }
    setStatusLoading(true);
    try {
      setStatus(await communicationsApi.channels());
    } catch {
      setStatus(null);
    } finally {
      setStatusLoading(false);
    }
    // refreshKey is a dependency on purpose: the Refresh button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access.canReadChannels, refreshKey]);

  useLoadEffect(loadStatus, [loadStatus]);

  const go = (next: CommChannel) => {
    router.replace(`${pathname}?channel=${next}`, { scroll: false });
  };

  if (allowed.length === 0) {
    return (
      <PermissionNote>{permissionHelp('open Communications', currentUser?.role, COMM_ANY_OF_SLUGS)}</PermissionNote>
    );
  }

  return (
    <div className="space-y-5 relative">
      <div className="glass-panel p-4 rounded-2xl border border-border bg-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="p-2 bg-primary rounded-xl text-primary-foreground shadow-lg">
              <MessagesSquare className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-lg font-bold text-foreground">Communications</h1>
              <p className="text-xs text-muted-foreground">
                What the pharmacy sent to patients and staff, on which channel, and whether it arrived.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRefreshKey((key) => key + 1)}
            disabled={statusLoading}
            className={buttonClass.secondary}
          >
            {statusLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCw className="w-3.5 h-3.5" />}
            Refresh
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Channels"
          className="flex h-9 items-center gap-1 bg-background p-1 rounded-lg border border-border overflow-x-auto"
        >
          {allowed.map((key) => {
            const TabIcon = CHANNEL_ICONS[key];
            const active = key === channel;
            const state = channelStateFor(status, key);
            const ready = state ? state.enabled && state.configured : null;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => go(key)}
                className={`shrink-0 h-full px-3 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 ${
                  active ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <TabIcon className="w-4 h-4" /> {COMM_CHANNEL_LABELS[key]}
                {ready !== null && (
                  <span
                    aria-label={ready ? 'ready' : 'not ready'}
                    className={`h-2 w-2 rounded-full ${ready ? 'bg-success' : 'bg-warning'}`}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {isMessagingChannel(channel) ? (
        <ChannelPanel
          key={channel}
          channel={channel}
          access={access}
          status={status}
          statusLoading={statusLoading}
          roleName={currentUser?.role}
          refreshKey={refreshKey}
        />
      ) : access.canReadNotifications ? (
        <NotificationsPanel
          canMark={access.canMarkNotifications}
          canDelete={access.canDeleteNotifications}
          refreshKey={refreshKey}
        />
      ) : (
        <PermissionNote>
          {permissionHelp('read in-app notifications', currentUser?.role, [COMM_SLUGS.notificationRead])}
        </PermissionNote>
      )}
    </div>
  );
}

export default function CommunicationsPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading communications…</div>}>
      <CommunicationsScreen />
    </Suspense>
  );
}
