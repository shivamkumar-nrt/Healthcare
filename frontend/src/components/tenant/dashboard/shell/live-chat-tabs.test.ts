import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  liveChatGroupErrorField,
  liveChatGroupSchema,
} from "./live-chat-group.validation";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

// 19-11-2026: Live Chat like WhatsApp - Chats, Groups, Contacts; staff groups;
// patients pick a doctor or staff member to chat with directly.

test("group form needs a name and at least one other member", () => {
  assert.equal(
    liveChatGroupSchema.safeParse({ name: "  ", memberUserIds: ["u1"] })
      .success,
    false,
  );
  assert.equal(
    liveChatGroupSchema.safeParse({ name: "OPD", memberUserIds: [] }).success,
    false,
  );
  const ok = liveChatGroupSchema.safeParse({
    name: "  OPD Doctors ",
    memberUserIds: ["u1"],
  });
  assert.equal(ok.success, true);
  assert.equal(ok.success && ok.data.name, "OPD Doctors");
});

test("server refusals land on the matching group form field", () => {
  assert.equal(liveChatGroupErrorField("Group name is required"), "name");
  assert.equal(
    liveChatGroupErrorField("Some selected staff members were not found"),
    "memberUserIds",
  );
  assert.equal(
    liveChatGroupErrorField("Add at least one other staff member"),
    "memberUserIds",
  );
  assert.equal(liveChatGroupErrorField("Internal server error"), null);
});

test("clinic chat panel has Chats, Groups and Contacts tabs", () => {
  const chat = read("./TenantLiveChat.tsx");
  assert.match(chat, /type ChatTab = "chats" \| "groups" \| "contacts"/);
  assert.match(chat, /\{ id: "chats", label: "Chats"/);
  assert.match(chat, /\{ id: "groups", label: "Groups"/);
  assert.match(chat, /\{ id: "contacts", label: "Contacts"/);
  // Contacts lists every colleague; tapping one opens the 1:1 chat.
  assert.match(chat, /listTenantLiveChatStaff\(\)/);
  assert.match(chat, /startTargetChat\(\{ \.\.\.person, kind: "staff" \}\)/);
  // Custom groups are groups, and can be created, edited and left.
  assert.match(chat, /conversation\.type === "tenant_group"/);
  assert.match(chat, /setGroupEditor\(\{ mode: "create" \}\)/);
  assert.match(chat, /leaveTenantLiveChatGroup\(contact\.id\)/);
  // The support admin inbox keeps its single list.
  assert.match(chat, /mode === "tenant" \? \(/);
});

test("group editor uses React Hook Form with the zod schema", () => {
  const editor = read("./LiveChatGroupEditor.tsx");
  assert.match(editor, /useForm<LiveChatGroupFormValues>/);
  assert.match(editor, /zodResolver\(liveChatGroupSchema\)/);
  assert.match(editor, /setError\(field, \{ type: "server", message \}\)/);
});

test("patient portal can pick a doctor or staff member to chat with", () => {
  const patientChat = read(
    "../../features/patient-portal/PatientChatPage.tsx",
  );
  const service = read("../../../../services/live-chat.service.ts");
  assert.match(service, /"\/patient-portal\/live-chat\/contacts"/);
  assert.match(service, /"\/patient-portal\/live-chat\/staff\/conversations"/);
  assert.match(patientChat, /\{ id: "contacts", label: "Contacts"/);
  assert.match(patientChat, /startPatientStaffLiveChat\(person\.id\)/);
});
