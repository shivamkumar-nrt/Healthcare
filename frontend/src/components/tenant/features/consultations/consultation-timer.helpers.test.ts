import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  CONSULTATION_START_MAX_AGE_MS,
  engagedAtFromHistory,
  resolveConsultationStart,
} from "./consultation-timer.helpers.ts";

const NOW = Date.parse("2026-10-15T10:30:00.000Z");
const MIN = 60 * 1000;

describe("the consultation timer keeps running until the consultation is completed", () => {
  test("a start kept in this browser wins, so a reload does not reset it", () => {
    assert.equal(
      resolveConsultationStart({
        stored: NOW - 12 * MIN,
        engagedAt: NOW - 30 * MIN,
        now: NOW,
      }),
      NOW - 12 * MIN,
    );
  });

  test("without one, it continues from when the visit became Engaged", () => {
    assert.equal(
      resolveConsultationStart({ stored: null, engagedAt: NOW - 7 * MIN, now: NOW }),
      NOW - 7 * MIN,
    );
  });

  test("implausible times fall back to now: future, or older than the cap", () => {
    assert.equal(
      resolveConsultationStart({ stored: NOW + MIN, engagedAt: null, now: NOW }),
      NOW,
    );
    assert.equal(
      resolveConsultationStart({
        stored: null,
        engagedAt: NOW - CONSULTATION_START_MAX_AGE_MS - MIN,
        now: NOW,
      }),
      NOW,
    );
  });

  test("the latest move to Engaged is the start; other events are ignored", () => {
    const event = (status: string, at: string) => ({
      at,
      kind: "status" as const,
      status,
      previousStatus: null,
      actorName: null,
      actorNamespace: "tenant",
      cancellationReason: null,
      appointmentDate: null,
      startTime: null,
    });
    assert.equal(
      engagedAtFromHistory([
        event("waiting", "2026-10-15T09:50:00.000Z"),
        event("engaged", "2026-10-15T10:00:00.000Z"),
        event("waiting", "2026-10-15T10:05:00.000Z"),
        event("engaged", "2026-10-15T10:10:00.000Z"),
      ]),
      Date.parse("2026-10-15T10:10:00.000Z"),
    );
    assert.equal(engagedAtFromHistory([]), null);
  });

  test("the page no longer starts the timer from page load, and clears it on completion", () => {
    const page = fs.readFileSync(
      path.join(import.meta.dirname, "StartConsultationPage.tsx"),
      "utf8",
    );
    assert.match(page, /readStoredConsultationStart\(appointmentId\)/);
    assert.match(page, /getAppointmentStatusHistory\(appointmentId\)/);
    assert.match(
      page,
      /setAppointmentStatusOverride\("completed"\);\s*clearConsultationStart\(consultation\.id\);/,
    );
  });
});
