import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  buildAppointmentWhatsAppMessage,
  buildScheduleContactActionHref,
  getScheduleContactActionUnavailableMessage,
} from "./ScheduleCalendarContactActions.helpers.ts";

describe("schedule calendar contact action helpers", () => {
  test("builds native hrefs for call, sms, and email", () => {
    assert.equal(
      buildScheduleContactActionHref("call", "+91 98787 765341"),
      "tel:+9198787765341",
    );
    assert.equal(
      buildScheduleContactActionHref("message", "+91 98787 765341"),
      "sms:+9198787765341",
    );
    assert.equal(
      buildScheduleContactActionHref("email", "patient@example.com"),
      "mailto:patient@example.com",
    );
  });

  test("returns null when required contact info is missing", () => {
    assert.equal(buildScheduleContactActionHref("call", ""), null);
    assert.equal(buildScheduleContactActionHref("message", undefined), null);
    assert.equal(buildScheduleContactActionHref("email", "   "), null);
  });

  test("returns user-facing unavailable messages", () => {
    assert.equal(
      getScheduleContactActionUnavailableMessage("email"),
      "Patient email is not available",
    );
    assert.equal(
      getScheduleContactActionUnavailableMessage("call"),
      "Patient phone number is not available",
    );
  });

  test("the WhatsApp message names the appointment and nothing clinical", () => {
    const message = buildAppointmentWhatsAppMessage({
      patientName: "Aditya Chopra",
      date: "2026-08-10",
      time: "11:30 AM",
      doctorName: "Dr. Haresh Salva",
    });

    assert.equal(
      message,
      "Hello Aditya Chopra, regarding your appointment with " +
        "Dr. Haresh Salva on Mon, 10 Aug, 2026 at 11:30 AM.",
    );
  });

  test("drops the time when the booking has none, and never prints Invalid Date", () => {
    assert.match(
      buildAppointmentWhatsAppMessage({
        patientName: "Aditya Chopra",
        date: "2026-08-10",
        time: "   ",
        doctorName: "Dr. Haresh Salva",
      }),
      /on Mon, 10 Aug, 2026\.$/,
    );

    const broken = buildAppointmentWhatsAppMessage({
      patientName: "Aditya Chopra",
      date: "",
      time: "11:30 AM",
      doctorName: "Dr. Haresh Salva",
    });
    assert.doesNotMatch(broken, /Invalid Date/);
  });
});
