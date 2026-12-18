import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const layout = readFileSync(
  new URL("./TenantDashboardLayout.tsx", import.meta.url),
  "utf8",
);
const chat = readFileSync(
  new URL("./TenantLiveChat.tsx", import.meta.url),
  "utf8",
);

test("#130 an open chat panel survives a page reload", () => {
  assert.match(layout, /sessionStorage\.getItem\(LIVE_CHAT_OPEN_KEY\)/);
  assert.match(layout, /sessionStorage\.setItem\(\s*LIVE_CHAT_OPEN_KEY/);
});

test("#130 nothing is stored until the saved state has been read", () => {
  const read = layout.indexOf("liveChatStateRead.current = true");
  assert.ok(read > -1 && read < layout.indexOf("sessionStorage.setItem("));
  assert.match(layout, /if \(!liveChatStateRead\.current\) return;/);
});

test("#130 the conversation on screen survives it too", () => {
  assert.match(chat, /sessionStorage\.setItem\(LIVE_CHAT_ACTIVE_KEY, activeContactId\)/);
  assert.match(chat, /sessionStorage\.getItem\(LIVE_CHAT_ACTIVE_KEY\)/);
});
