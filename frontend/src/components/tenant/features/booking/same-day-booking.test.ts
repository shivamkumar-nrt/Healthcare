import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  describeSameDayDoctorBookings,
  findSameDayDoctorBookings,
} from "./same-day-booking.helpers.ts";

/**
 * "Warning message should be displayed — same date, same doctor, same patient":
 * Durgesh Nai had four bookings with Mayank Sharma on one morning and nothing at
 * booking time said so.
 */

const target = { patientId: "p1", doctorId: "d1", date: "2026-09-18" };
const booking = (over: Partial<Record<string, string>> = {}) => ({
  id: over.id ?? "a",
  patientId: "p1",
  doctorId: "d1",
  appointmentDate: "2026-09-18",
  startTime: "09:55",
  status: "scheduled",
  ...over,
});

describe("findSameDayDoctorBookings", () => {
  test("finds the patient's bookings with that doctor on that date, earliest first", () => {
    const found = findSameDayDoctorBookings(
      [booking({ id: "late", startTime: "10:40" }), booking({ id: "early", startTime: "09:55" })],
      target,
    );
    assert.deepEqual(found.map((b) => b.id), ["early", "late"]);
  });

  test("another doctor, another day or another patient is not a duplicate", () => {
    const found = findSameDayDoctorBookings(
      [
        booking({ id: "doctor", doctorId: "d2" }),
        booking({ id: "day", appointmentDate: "2026-09-19" }),
        booking({ id: "patient", patientId: "p2" }),
      ],
      target,
    );
    assert.deepEqual(found, []);
  });

  test("a cancelled or no-show booking does not count; a live or finished one does", () => {
    const found = findSameDayDoctorBookings(
      [
        booking({ id: "cancelled", status: "cancelled" }),
        booking({ id: "no-show", status: "no_show" }),
        booking({ id: "confirmed", status: "confirmed", startTime: "09:00" }),
        booking({ id: "completed", status: "completed", startTime: "10:00" }),
      ],
      target,
    );
    assert.deepEqual(found.map((b) => b.id), ["confirmed", "completed"]);
  });

  test("a timestamped date still matches its day", () => {
    assert.equal(findSameDayDoctorBookings([booking({ appointmentDate: "2026-09-18T00:00:00.000Z" })], target).length, 1);
  });
});

describe("describeSameDayDoctorBookings", () => {
  test("names the patient, doctor, day and every time", () => {
    assert.equal(
      describeSameDayDoctorBookings({
        count: 4,
        patientName: "Durgesh Nai",
        doctorName: "Mayank Sharma",
        dateLabel: "18 Sept",
        times: ["9:55 AM", "10:10 AM", "10:20 AM", "10:40 AM"],
      }),
      "Durgesh Nai already has 4 appointments with Mayank Sharma on 18 Sept at 9:55 AM, 10:10 AM, 10:20 AM and 10:40 AM.",
    );
  });

  test("reads naturally for a single booking", () => {
    assert.equal(
      describeSameDayDoctorBookings({ count: 1, patientName: "Nobita", doctorName: "Mayank Sharma", dateLabel: "18 Sept", times: ["9:20 AM"] }),
      "Nobita already has an appointment with Mayank Sharma on 18 Sept at 9:20 AM.",
    );
  });
});

describe("both booking forms warn", () => {
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const wizard = strip(fs.readFileSync(path.join(import.meta.dirname, "ReceptionBookingWizard.tsx"), "utf8"));
  const page = strip(fs.readFileSync(path.join(import.meta.dirname, "../schedule/CreateAppointmentPage.tsx"), "utf8"));
  const lookup = fs.readFileSync(path.join(import.meta.dirname, "same-day-booking.lookup.ts"), "utf8");

  test("the lookup sees every doctor's calendar, not just the signed-in doctor's", () => {
    assert.match(lookup, /includeAllDoctors: true/);
    assert.match(lookup, /return findSameDayDoctorBookings\(response\.data, target\);/);
  });

  test("the booking wizard shows the warning while slots are picked and beside the book button", () => {
    assert.match(wizard, /lookupSameDayDoctorBookings\(\{ patientId, doctorId, date \}\)/);
    assert.match(wizard, /sameDayLookup\?\.key === sameDayKey/, "a warning for an old pick never shows against a new one");
    assert.match(wizard, /<b>Possible duplicate booking\.<\/b> \{sameDayWarning\}/);
    assert.match(wizard, /this patient is already booked with this doctor that day/);
    assert.doesNotMatch(
      wizard.slice(wizard.indexOf("disabled={!validation.canReview"), wizard.indexOf("disabled={!validation.canReview") + 80),
      /sameDay/,
      "a warning, not a block",
    );
  });

  test("the full-page form asks before booking a duplicate, and can still book it", () => {
    assert.match(page, /if \(!isEdit && payload\.patientId && !options\.duplicateAcknowledged\) \{/);
    assert.match(page, /\}\)\.catch\(\(\) => \[\]\);/, "a failed lookup never blocks booking");
    assert.match(page, /<AlertDialogTitle>Possible duplicate booking<\/AlertDialogTitle>/);
    assert.match(page, /duplicateAcknowledged: true,/);
  });
});
