import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

const searchModal = read("./SearchModal.tsx");
const searchService = read("../../../../services/global-search.service.ts");
const liveChat = read("./TenantLiveChat.tsx");
const liveChatService = read("../../../../services/live-chat.service.ts");
const layout = read("./TenantDashboardLayout.tsx");

// 30-11-2026: people with a profile photo showed as an icon in Quick Search and
// as initials in Live Chat and on the account button. The photo now shows,
// with the icon/initials kept as the fallback while it loads or if it fails.

/** Every `<Avatar ...>...</Avatar>` block in a source file. */
function avatarBlocks(source: string): string[] {
  return source.match(/<Avatar\b[\s\S]*?<\/Avatar>/g) ?? [];
}

test("Quick Search patient and staff hits carry the person's photo", () => {
  assert.match(searchService, /imageUrl:\s*patient\.avatarUrl/);
  assert.match(
    searchService,
    /imageUrl:\s*searchHitImageUrl\(user\.profile\?\.avatar\)/,
  );
});

test("Quick Search draws a hit's photo, falling back to its icon", () => {
  assert.match(searchModal, /<AvatarImage[\s\S]*?src=\{hit\.imageUrl\}/);
  const hitAvatar = avatarBlocks(searchModal).find((block) =>
    block.includes("hit.imageUrl"),
  );
  assert.ok(hitAvatar, "a hit with a photo renders through <Avatar>");
  assert.match(hitAvatar, /<AvatarFallback[\s\S]*?<Icon\b/);
});

test("Live Chat reads the photo the server sends for chats, contacts and messages", () => {
  assert.match(
    liveChatService,
    /interface LiveChatConversation \{[\s\S]*?avatarUrl: string \| null;/,
  );
  assert.match(
    liveChatService,
    /interface LiveChatStartTarget \{[\s\S]*?avatarUrl\?: string \| null;/,
  );
  assert.match(liveChat, /avatarUrl:\s*conversation\.avatarUrl/);
  assert.match(liveChat, /agentAvatarUrl:\s*message\.senderAvatarUrl/);
});

test("every Live Chat avatar shows a photo when there is one", () => {
  const blocks = avatarBlocks(liveChat);
  assert.ok(blocks.length >= 6);
  for (const block of blocks) {
    assert.match(
      block,
      /<AvatarImage\b/,
      `avatar without a photo slot:\n${block}`,
    );
    assert.match(block, /<AvatarFallback\b/);
  }
});

test("the account button shows the signed-in user's photo", () => {
  const accountAvatar = avatarBlocks(layout).find((block) =>
    block.includes("userInitials"),
  );
  assert.ok(accountAvatar);
  assert.match(accountAvatar, /<AvatarImage[\s\S]*?src=\{userAvatarUrl\}/);
});
