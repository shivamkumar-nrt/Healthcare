import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("live chat service uses same-origin websocket path", () => {
  const source = readFileSync("src/services/live-chat.service.ts", "utf8");

  assert.match(source, /window\.location\.host/);
  assert.match(source, /\/ws\/live-chat/);
  assert.doesNotMatch(source, /localhost:3010/);
});

test("chat views keep image-only attachments and remove emoji and calling controls", () => {
  const tenantChat = readFileSync(
    "src/components/tenant/dashboard/shell/TenantLiveChat.tsx",
    "utf8",
  );
  const patientChat = readFileSync(
    "src/components/tenant/features/patient-portal/PatientChatPage.tsx",
    "utf8",
  );

  assert.match(tenantChat, /accept="image\/\*"/);
  assert.match(tenantChat, /title="Attach image"/);
  assert.match(tenantChat, /title="Quick replies"/);
  assert.match(tenantChat, /readImageAsDataUrl/);
  assert.match(tenantChat, /dataUrl: pendingImage\.dataUrl/);
  assert.match(tenantChat, /download=\{msg\.attachment\.name\}/);
  assert.match(
    tenantChat,
    /aria-label=\{`Download \$\{msg\.attachment\.name\}`\}/,
  );
  assert.match(patientChat, /accept="image\/\*"/);
  assert.match(patientChat, /title="Attach image"/);
  assert.match(patientChat, /readImageAsDataUrl/);
  assert.match(patientChat, /dataUrl: pendingImage\.dataUrl/);
  assert.match(patientChat, /download=\{msg\.attachment\.name\}/);
  assert.match(
    patientChat,
    /aria-label=\{`Download \$\{msg\.attachment\.name\}`\}/,
  );
  assert.doesNotMatch(
    tenantChat,
    /title="Emoji"|title="Voice call"|title="Video call"/,
  );
  assert.doesNotMatch(patientChat, /<Smile|<Phone|<Video|<Mic|<Paperclip/);
});

test("chat views keep active conversation polling as production websocket fallback", () => {
  const tenantChat = readFileSync(
    "src/components/tenant/dashboard/shell/TenantLiveChat.tsx",
    "utf8",
  );
  const patientChat = readFileSync(
    "src/components/tenant/features/patient-portal/PatientChatPage.tsx",
    "utf8",
  );

  assert.match(tenantChat, /LIVE_CHAT_ACTIVE_POLL_INTERVAL_MS = 3000/);
  assert.match(tenantChat, /window\.setInterval/);
  assert.match(tenantChat, /refreshActiveConversation\(activeContact\.id/);
  assert.match(patientChat, /LIVE_CHAT_ACTIVE_POLL_INTERVAL_MS = 3000/);
  assert.match(patientChat, /window\.setInterval/);
  assert.match(patientChat, /refreshActiveConversation\(activeConvId/);
});

test("chat views send and poll typing state for production fallback", () => {
  const service = readFileSync("src/services/live-chat.service.ts", "utf8");
  const tenantChat = readFileSync(
    "src/components/tenant/dashboard/shell/TenantLiveChat.tsx",
    "utf8",
  );
  const patientChat = readFileSync(
    "src/components/tenant/features/patient-portal/PatientChatPage.tsx",
    "utf8",
  );

  assert.match(service, /setTenantLiveChatTyping/);
  assert.match(service, /getTenantLiveChatTyping/);
  assert.match(service, /setPatientLiveChatTyping/);
  assert.match(service, /getPatientLiveChatTyping/);
  assert.match(tenantChat, /handleInputChange/);
  assert.match(tenantChat, /refreshTypingState\(activeContact\.id\)/);
  assert.match(patientChat, /handleMessageInputChange/);
  assert.match(patientChat, /typing: conversation\.typing/);
  assert.match(patientChat, /refreshTypingState\(activeConvId\)/);
});

test("patient chat keeps incoming sender names visible", () => {
  const service = readFileSync("src/services/live-chat.service.ts", "utf8");
  const patientChat = readFileSync(
    "src/components/tenant/features/patient-portal/PatientChatPage.tsx",
    "utf8",
  );

  assert.match(service, /senderAvatarUrl: string \| null/);
  assert.match(service, /attachment: LiveChatImageAttachment \| null/);
  assert.match(service, /attachment\?: SendLiveChatImageAttachment/);
  assert.match(patientChat, /senderName\?: string/);
  assert.match(patientChat, /senderInitials\?: string/);
  assert.match(patientChat, /senderAvatarUrl\?: string \| null/);
  assert.match(patientChat, /senderName: message\.senderName/);
  assert.match(patientChat, /senderInitials: message\.senderInitials/);
  assert.match(patientChat, /senderAvatarUrl: message\.senderAvatarUrl/);
  assert.match(patientChat, /<AvatarImage[\s\S]*src=\{msg\.senderAvatarUrl\}/);
  assert.match(patientChat, /msg\.senderInitials \|\|/);
  assert.match(patientChat, /msg\.senderName \|\| activeConvo\.doctorName/);
  assert.match(patientChat, /doctorAvatarUrl: string \| null/);
  assert.match(patientChat, /withDoctorIdentity/);
  assert.match(patientChat, /doctorName: latestDoctorMessage\?\.senderName/);
  assert.match(patientChat, /clinicName: conversation\.tenantName/);
  assert.match(patientChat, /src=\{activeConvo\.doctorAvatarUrl\}/);
});

test("chat views map and react to read receipt state", () => {
  const service = readFileSync("src/services/live-chat.service.ts", "utf8");
  const tenantChat = readFileSync(
    "src/components/tenant/dashboard/shell/TenantLiveChat.tsx",
    "utf8",
  );
  const patientChat = readFileSync(
    "src/components/tenant/features/patient-portal/PatientChatPage.tsx",
    "utf8",
  );

  assert.match(service, /deliveryStatus: LiveChatDeliveryStatus/);
  assert.match(service, /readerType: LiveChatSenderType/);
  assert.match(tenantChat, /status: message\.deliveryStatus/);
  assert.match(tenantChat, /payload\.type === "read\.updated"/);
  // Whose read turns the ticks blue depends on the chat, not just "a patient".
  assert.match(
    tenantChat,
    /isCounterpartRead\(contact\?\.type, readState, mode, viewerUserId\)/,
  );
  assert.match(
    tenantChat,
    /if \(type === "patient_clinic"\) return readState\.readerType === "patient";/,
  );

  assert.match(patientChat, /status: message\.deliveryStatus/);
  assert.match(patientChat, /payload\.type === "read\.updated"/);
  assert.match(patientChat, /payload\.readState\?\.readerType === "tenant"/);
});

test("patient chat typing indicator matches tenant chat structure", () => {
  const patientChat = readFileSync(
    "src/components/tenant/features/patient-portal/PatientChatPage.tsx",
    "utf8",
  );

  assert.match(patientChat, /activeConvo\.typing &&/);
  assert.match(patientChat, /className="flex gap-2 mb-3"/);
  assert.match(patientChat, /activeConvo\.doctorAvatar/);
  assert.match(patientChat, /activeConvo\.doctorName/);
  assert.match(patientChat, /w-1\.5 h-1\.5 rounded-full/);
  assert.match(patientChat, /typing\.\.\./);
});

test("the clinic chat shows real state, not placeholders (16-10-2026)", () => {
  const tenantChat = readFileSync(
    "src/components/tenant/dashboard/shell/TenantLiveChat.tsx",
    "utf8",
  );

  // Online is the server's presence, not every contact.
  assert.doesNotMatch(tenantChat, /status: "online",/);
  assert.match(
    tenantChat,
    /status: conversation\.isOnline \? "online" : "offline"/,
  );
  // A chat with no messages has no time, rather than always "now".
  assert.doesNotMatch(
    tenantChat,
    /lastMessageAt \?\? new Date\(\)\.toISOString\(\)/,
  );
  // Member count comes from the server, not a hard-coded 2.
  assert.match(
    tenantChat,
    /groupMembers: conversation\.memberCount \?\? undefined/,
  );
  assert.doesNotMatch(tenantChat, /Avg\. response time/);
  // Own message = sent by me, so a colleague's message is on the left.
  assert.match(tenantChat, /message\.senderUserId === viewerUserId/);
  // My own typing in another tab is not the other side typing.
  assert.match(tenantChat, /payload\.userId !== viewerUserId/);
  // A failed send gives the text back and says so.
  assert.match(tenantChat, /setInputValue\(text\);\s*toast\.error\(/);
});

test("new chat messages put a count on whatever opens the chat", () => {
  const header = readFileSync(
    "src/components/tenant/dashboard/shell/TenantDashboardLayout.tsx",
    "utf8",
  );
  const home = readFileSync(
    "src/components/tenant/features/patient-portal/PatientHomePage.tsx",
    "utf8",
  );
  const portalUi = readFileSync(
    "src/components/tenant/features/patient-portal/desktop/portal-desktop-ui.tsx",
    "utf8",
  );
  const layout = readFileSync(
    "src/components/tenant/features/patient-portal/PatientLayout.tsx",
    "utf8",
  );

  assert.match(header, /useLiveChatUnreadCount\("tenant"\)/);
  assert.doesNotMatch(
    header,
    /rounded-full bg-green-500 border border-gray-100/,
  );
  assert.match(home, /option\.id === "messages" \? unreadMessages : 0/);
  assert.match(
    portalUi,
    /count=\{view\.id === "messages" \? unreadMessages : 0\}/,
  );
  assert.match(layout, /item\.path === patientPortalRoutes\.chat/);
});
