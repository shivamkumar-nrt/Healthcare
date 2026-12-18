import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { liveChatMessageSide } from "./live-chat-message-side";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

const staffChat = read("./TenantLiveChat.tsx");
const patientChat = read(
  "../../features/patient-portal/PatientChatPage.tsx",
);

// ── A205: the staff side is laid out like the patient side ─────────────────

test("A205 in a patient chat the clinic's messages sit on the right, the patient's on the left", () => {
  const side = (senderType: "tenant" | "patient", isOwn = false) =>
    liveChatMessageSide({
      isOwn,
      senderType,
      conversationType: "patient_clinic",
      mode: "tenant",
    });
  assert.equal(side("tenant", true), "right");
  // A colleague answering the same patient is still the clinic's side.
  assert.equal(side("tenant"), "right");
  assert.equal(side("patient"), "left");
  assert.equal(
    liveChatMessageSide({
      isOwn: false,
      senderType: "tenant",
      conversationType: "patient_staff",
      mode: "tenant",
    }),
    "right",
  );
});

test("A205 a team chat keeps a colleague's message on the left", () => {
  for (const conversationType of [
    "tenant_internal",
    "tenant_staff",
    "tenant_group",
    "platform_support",
  ] as const) {
    assert.equal(
      liveChatMessageSide({
        isOwn: false,
        senderType: "tenant",
        conversationType,
        mode: "tenant",
      }),
      "left",
      conversationType,
    );
    assert.equal(
      liveChatMessageSide({
        isOwn: true,
        senderType: "tenant",
        conversationType,
        mode: "tenant",
      }),
      "right",
      conversationType,
    );
  }
});

test("A205 the staff chat renders bubbles by side and names a colleague on the right", () => {
  assert.match(staffChat, /senderType: message\.senderType,/);
  assert.match(
    staffChat,
    /const isRight =\s*liveChatMessageSide\(\{\s*isOwn: isUser,\s*senderType: msg\.senderType,\s*conversationType: activeContact\.type,\s*mode,\s*\}\) === "right";/,
  );
  assert.match(staffChat, /\$\{isRight \? "justify-end" : "justify-start"\}/);
  // Sender identification: anyone but the viewer is named over the bubble.
  assert.match(staffChat, /\{!isUser && \(\s*<span/);
  // Ticks stay the viewer's own: the API reports reads only for those.
  assert.match(staffChat, /\{isUser && <StatusIcon2 status=\{msg\.status\} \/>\}/);
});

test("A205 the staff chat's date divider is the patient side's centred pill", () => {
  const pill =
    "bg-white dark:bg-zinc-800 text-[0.625rem] text-gray-400 dark:text-zinc-500 px-3 py-1 rounded-full border border-gray-100 dark:border-zinc-700 shadow-sm";
  assert.ok(patientChat.includes(pill));
  assert.ok(staffChat.includes(pill));
  assert.doesNotMatch(staffChat, /<div className="flex-1 h-px bg-gray-200 dark:bg-zinc-800" \/>/);
});

test("A205 the staff chat's attach button sits beside the message box, as on the patient side", () => {
  const row = staffChat.indexOf('<div className="flex items-end gap-1.5 px-3 pb-3 pt-2">');
  assert.ok(row > -1);
  const attach = staffChat.indexOf('title="Attach image"', row);
  const textarea = staffChat.indexOf("<textarea", row);
  const send = staffChat.indexOf("onClick={handleSend}", row);
  assert.ok(row < attach && attach < textarea && textarea < send);
});

// ── A204: an image message must not push text out of view ──────────────────

test("A204 a message bubble never grows wider than its column on either side", () => {
  for (const source of [staffChat, patientChat]) {
    assert.match(source, /max-w-\[80%\] min-w-0 flex flex-col/);
    assert.match(source, /className=\{`max-w-full px-3 py-2 rounded-2xl \$\{/);
    assert.match(source, /className="h-16 w-20 shrink-0 rounded-md object-cover"/);
  }
});

test("A204 the patient chat's info panel scrolls instead of cutting off its text", () => {
  assert.match(patientChat, /className="flex-1 min-w-0 overflow-y-auto px-4 py-3/);
  assert.match(
    patientChat,
    /className="hidden lg:block shrink-0 border-l border-gray-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-y-auto overflow-x-hidden"/,
  );
  // Shared file names and Your Info values wrap rather than run off the edge.
  const info = patientChat.slice(patientChat.indexOf("Shared Files"));
  assert.doesNotMatch(info.slice(0, 2500), /\btruncate\b/);
  assert.match(info, /className="flex justify-between gap-3"/);
});
