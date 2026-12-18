"use client";

import { useEffect, useState } from "react";
import { nextReconnectDelay } from "@/lib/live-chat-open";
import {
  createLiveChatSocket,
  listPatientLiveChatConversations,
  listTenantLiveChatConversations,
  type LiveChatConversation,
} from "@/services/live-chat.service";

const POLL_INTERVAL_MS = 15000;

/**
 * How many chat messages the signed-in person has not read yet, for the badge
 * on whatever opens the chat (the portal's Messages tab, the clinic header's
 * chat icon).
 *
 * The count is the server's. It is re-read every 15 seconds, when the tab
 * comes back into view, and straight away when the live chat socket reports a
 * new message or a read in any of the person's chats — so a new message shows
 * within a moment, and reading it in the chat clears the badge.
 */
export function useLiveChatUnreadCount(audience: "patient" | "tenant"): number {
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let isMounted = true;
    let socket: WebSocket | null = null;
    let subscribedIds = "";
    const list =
      audience === "patient"
        ? listPatientLiveChatConversations
        : listTenantLiveChatConversations;

    const subscribe = (conversations: LiveChatConversation[]) => {
      const ids = conversations.map((conversation) => conversation.id);
      const key = ids.join("|");
      if (
        !socket ||
        socket.readyState !== WebSocket.OPEN ||
        key === subscribedIds
      ) {
        return;
      }
      subscribedIds = key;
      ids.forEach((conversationId) =>
        socket?.send(JSON.stringify({ type: "subscribe", conversationId })),
      );
    };

    let latest: LiveChatConversation[] = [];
    const refresh = () => {
      list()
        .then((conversations) => {
          if (!isMounted) return;
          latest = conversations;
          setUnread(
            conversations.reduce((sum, item) => sum + (item.unread || 0), 0),
          );
          subscribe(conversations);
        })
        .catch(() => undefined);
    };

    let reconnectTimer: number | undefined;
    let reconnectAttempt = 0;
    const connect = () => {
      try {
        const opened = createLiveChatSocket({
          asPatient: audience === "patient",
        });
        socket = opened;
        opened.addEventListener("open", () => {
          reconnectAttempt = 0;
          // A new socket has joined no room yet.
          subscribedIds = "";
          subscribe(latest);
        });
        opened.addEventListener("message", (event) => {
          try {
            const payload = JSON.parse(String(event.data)) as { type?: string };
            if (
              payload.type === "message.created" ||
              payload.type === "read.updated"
            ) {
              refresh();
            }
          } catch {
            // Not a chat event.
          }
        });
        opened.addEventListener("close", (event) => {
          if (!isMounted) return;
          const delay = nextReconnectDelay(reconnectAttempt, event.code);
          if (delay === null) return;
          reconnectAttempt += 1;
          reconnectTimer = window.setTimeout(connect, delay);
        });
      } catch {
        socket = null;
      }
    };

    connect();
    refresh();
    const intervalId = window.setInterval(refresh, POLL_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      isMounted = false;
      window.clearInterval(intervalId);
      window.clearTimeout(reconnectTimer);
      document.removeEventListener("visibilitychange", onVisible);
      socket?.close();
    };
  }, [audience]);

  return unread;
}

/** "9+" past nine, so a badge never grows wider than its icon. */
export function formatUnreadBadge(count: number): string {
  return count > 9 ? "9+" : String(count);
}
