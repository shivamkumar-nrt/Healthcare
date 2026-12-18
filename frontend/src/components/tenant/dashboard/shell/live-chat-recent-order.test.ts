import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// 27-10-2026: chats nobody had written in yet sat above one with a new
// message. Whoever wrote last is on top, also as messages arrive live.
test("Recent chats list newest message first, empty chats last", () => {
  const chat = read("./TenantLiveChat.tsx");
  assert.match(chat, /\.filter\(\(c\) => !c\.pinned\)\r?\n\s+\.sort\(byLatestMessage\);/);
  assert.match(chat, /value \? Date\.parse\(value\) \|\| 0 : -1/);
  assert.match(chat, /return time\(b\.lastMessageTime\) - time\(a\.lastMessageTime\);/);

  const api = read("../../../../../../backend/src/modules/live-chat/live-chat.service.ts");
  assert.match(api, /lastMessageAt: \{ direction: 'DESC', nulls: 'LAST' \}/);
  assert.doesNotMatch(api, /order: \{ lastMessageAt: 'DESC'/);
});
