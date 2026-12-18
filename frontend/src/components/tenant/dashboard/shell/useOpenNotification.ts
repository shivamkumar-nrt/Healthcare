"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import type { NotificationItem } from "@/services/notifications.service";
import { resolvePharmacyAppLinkFromWindow } from "@/lib/external-apps";
import { isLiveChatPanelNotice, requestOpenLiveChat } from "@/lib/live-chat-open";

/** A notification leads somewhere when it has a link or is a chat notice. */
export function hasNotificationTarget(notification: NotificationItem): boolean {
  return (
    Boolean(notification.actionUrl) ||
    (isLiveChatPanelNotice(notification) && Boolean(notification.entityId))
  );
}

/**
 * Opens what a notification points at: the live chat panel for a chat notice,
 * the pharmacy app for a pharmacy link, otherwise the EMR route. Returns
 * whether it went anywhere, so the caller can close its panel.
 */
export function useOpenNotification() {
  const router = useRouter();

  return useCallback(
    (notification: NotificationItem): boolean => {
      if (isLiveChatPanelNotice(notification) && notification.entityId) {
        requestOpenLiveChat(notification.entityId);
        return true;
      }

      if (!notification.actionUrl) {
        return false;
      }

      // The pharmacy terminal is a separate app, not a route in this one.
      const pharmacyUrl = resolvePharmacyAppLinkFromWindow(notification.actionUrl);
      if (pharmacyUrl) {
        window.location.assign(pharmacyUrl);
        return true;
      }
      router.push(notification.actionUrl);
      return true;
    },
    [router],
  );
}
