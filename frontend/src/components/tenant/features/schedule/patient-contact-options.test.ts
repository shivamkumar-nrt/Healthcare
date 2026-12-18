import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  buildPatientContactOptions,
  hasAnyPatientContact,
} from "./patient-contact-options.helpers";

/*
 * 19-11-2026: the day's list Message icon opened the phone's SMS app. It now
 * opens a popup with three ways to reach the patient: WhatsApp, Email, Call.
 */

const byChannel = (phone: string | null, email: string | null) =>
  Object.fromEntries(
    buildPatientContactOptions({ phone, email }).map((option) => [
      option.channel,
      option,
    ]),
  );

describe("buildPatientContactOptions", () => {
  test("offers WhatsApp, Email and Call, in that order", () => {
    assert.deepEqual(
      buildPatientContactOptions({ phone: "+918569242039", email: "a@b.in" }).map(
        (option) => option.channel,
      ),
      ["whatsapp", "email", "call"],
    );
  });

  test("builds each link from the patient's own number and email", () => {
    const options = byChannel("+91 85692 42039", " umesh@example.com ");
    assert.equal(options.whatsapp.href, "https://wa.me/918569242039");
    assert.equal(options.whatsapp.value, "+91 85692 42039");
    assert.equal(options.email.href, "mailto:umesh@example.com");
    assert.equal(options.email.value, "umesh@example.com");
    assert.equal(options.call.href, "tel:+918569242039");
  });

  test("a missing number or email disables that option and says why", () => {
    const options = byChannel(null, "");
    assert.equal(options.whatsapp.href, null);
    assert.equal(options.whatsapp.unavailable, "No WhatsApp number on file");
    assert.equal(options.email.href, null);
    assert.equal(options.email.unavailable, "No email on file");
    assert.equal(options.call.href, null);
    assert.equal(options.call.unavailable, "No phone number on file");
  });

  test("a number WhatsApp cannot use still allows a call", () => {
    const options = byChannel("12345", null);
    assert.equal(options.whatsapp.href, null);
    assert.equal(options.call.href, "tel:12345");
  });
});

describe("hasAnyPatientContact", () => {
  test("is false only when there is neither phone nor email", () => {
    assert.equal(hasAnyPatientContact({ phone: "", email: null }), false);
    assert.equal(hasAnyPatientContact({ phone: "9876543210", email: null }), true);
    assert.equal(hasAnyPatientContact({ phone: null, email: "a@b.in" }), true);
  });
});

describe("the day's list Message icon", () => {
  const calendar = fs.readFileSync(
    path.join(import.meta.dirname, "ScheduleCalendarPage.tsx"),
    "utf8",
  );
  const dialog = fs.readFileSync(
    path.join(import.meta.dirname, "PatientContactDialog.tsx"),
    "utf8",
  );
  const messageAction = calendar.slice(
    calendar.indexOf('key: "message"'),
    calendar.indexOf('key: "payment"'),
  );

  test("opens the contact popup instead of an sms: link", () => {
    assert.doesNotMatch(messageAction, /href:/);
    assert.match(messageAction, /onClick: \(\) =>\s*setContactAppt\(/);
    assert.match(calendar, /<PatientContactDialog\s/);
  });

  test("WhatsApp is recorded on the register first, where consent is checked", () => {
    assert.match(dialog, /openBlankShareTab\(\)/);
    assert.match(dialog, /await logPatientCommunication\(/);
    assert.match(dialog, /channel: "WHATSAPP"/);
    // The tab is pointed at WhatsApp only after the record is saved.
    assert.ok(
      dialog.indexOf("await logPatientCommunication(") <
        dialog.indexOf("shareTab.location.href = "),
    );
    assert.match(dialog, /can\("call_center", "create"\)/);
  });
});
