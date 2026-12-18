import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  isLiveChatPanelNotice,
  nextReconnectDelay,
  requestedChatStep,
  withLatestContact,
} from "./live-chat-open.ts";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

test("a chat notice with no URL opens the live chat panel", () => {
  assert.equal(
    isLiveChatPanelNotice({
      entityType: "live_chat_conversation",
      entityId: "conv-1",
      actionUrl: null,
    }),
    true,
  );
  // The admin support notice links to its page; other notices are untouched.
  assert.equal(
    isLiveChatPanelNotice({
      entityType: "live_chat_conversation",
      entityId: "conv-1",
      actionUrl: "/support/live-chat",
    }),
    false,
  );
  assert.equal(
    isLiveChatPanelNotice({
      entityType: "referral_received",
      entityId: "ref-1",
      actionUrl: null,
    }),
    false,
  );
});

test("the bell, the shell and the chat panel are wired to open a conversation", () => {
  // The bell panel and the notifications page share one opener.
  const sidebar = read(
    "../components/tenant/dashboard/shell/useOpenNotification.ts",
  );
  const layout = read(
    "../components/tenant/dashboard/shell/TenantDashboardLayout.tsx",
  );
  const chat = read("../components/tenant/dashboard/shell/TenantLiveChat.tsx");
  assert.match(sidebar, /requestOpenLiveChat\(notification\.entityId\)/);
  assert.match(layout, /window\.addEventListener\(OPEN_LIVE_CHAT_EVENT/);
  assert.match(layout, /openConversationId=\{liveChatConversationId\}/);
  assert.match(chat, /onConversationOpened\?\.\(\)/);
});

test("a requested chat waits for the list, then opens or is looked up", () => {
  const contacts = [{ id: "listed" }];
  assert.equal(requestedChatStep("listed", contacts, false), "open");
  assert.equal(requestedChatStep("listed", contacts, true), "open");
  assert.equal(requestedChatStep("other", [], false), "wait");
  // The list has answered without it: never wait on it for ever.
  assert.equal(requestedChatStep("other", contacts, true), "fetch");
  assert.equal(requestedChatStep(null, contacts, true), "none");
});

test("the open chat follows the list, so its status never goes stale", () => {
  const open = { id: "a", status: "offline" };
  assert.deepEqual(
    withLatestContact(open, [{ id: "a", status: "online" }]),
    { id: "a", status: "online" },
  );
  // Not in the list (a chat just started): keep what is on screen.
  assert.equal(withLatestContact(open, [{ id: "b", status: "online" }]), open);
  assert.equal(withLatestContact(null, [{ id: "a", status: "online" }]), null);
});

test("a dropped chat socket retries, backing off, but not an ended session", () => {
  assert.equal(nextReconnectDelay(0, 1006), 2000);
  assert.equal(nextReconnectDelay(1, 1006), 4000);
  assert.equal(nextReconnectDelay(10, 1006), 30000);
  assert.equal(nextReconnectDelay(0, 4401), null);
});
