/**
 * The staff live chat is a panel in the dashboard shell, not a page, so a bell
 * notice about a chat cannot link to it by URL. The bell asks the shell to open
 * the panel on that conversation through this window event instead.
 */
export const LIVE_CHAT_NOTICE_ENTITY_TYPE = "live_chat_conversation";

export const OPEN_LIVE_CHAT_EVENT = "klinivate:open-live-chat";

export type OpenLiveChatDetail = { conversationId: string };

export function requestOpenLiveChat(conversationId: string): void {
  if (typeof window === "undefined" || !conversationId) return;
  window.dispatchEvent(
    new CustomEvent<OpenLiveChatDetail>(OPEN_LIVE_CHAT_EVENT, {
      detail: { conversationId },
    }),
  );
}

/** A chat notice the bell opens in the panel (it carries no URL). */
export function isLiveChatPanelNotice(notification: {
  entityType: string | null;
  entityId: string | null;
  actionUrl: string | null;
}): boolean {
  return (
    !notification.actionUrl &&
    notification.entityType === LIVE_CHAT_NOTICE_ENTITY_TYPE &&
    Boolean(notification.entityId)
  );
}

export type RequestedChatStep = "none" | "wait" | "open" | "fetch";

/**
 * What to do about a conversation a notice asked for. Once the list has
 * answered without it, it must be looked up directly: left waiting, the panel
 * just sat on the list and the click seemed to have done nothing.
 */
export function requestedChatStep(
  requestedId: string | null,
  contacts: ReadonlyArray<{ id: string }>,
  listLoaded: boolean,
): RequestedChatStep {
  if (!requestedId) return "none";
  if (contacts.some((contact) => contact.id === requestedId)) return "open";
  return listLoaded ? "fetch" : "wait";
}

/**
 * The open chat as the list last saw it. The list keeps refreshing presence; a
 * copy kept from the moment of the click showed an online patient as offline.
 */
export function withLatestContact<T extends { id: string }>(
  open: T | null,
  contacts: ReadonlyArray<T>,
): T | null {
  if (!open) return null;
  return contacts.find((contact) => contact.id === open.id) ?? open;
}

/** Close code the server uses when the session behind a chat socket ended. */
const SESSION_ENDED_CLOSE_CODE = 4401;
const RECONNECT_BASE_MS = 2000;
const RECONNECT_MAX_MS = 30000;

/**
 * How long to wait before reopening a dropped chat socket; null when it must
 * stay closed. The open socket is what shows a person online, so one lost to a
 * restart or a network blip used to leave them offline until a page reload.
 */
export function nextReconnectDelay(
  attempt: number,
  closeCode: number,
): number | null {
  if (closeCode === SESSION_ENDED_CLOSE_CODE) return null;
  return Math.min(RECONNECT_BASE_MS * 2 ** attempt, RECONNECT_MAX_MS);
}
