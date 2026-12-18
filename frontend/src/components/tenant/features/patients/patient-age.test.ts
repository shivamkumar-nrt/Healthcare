import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { formatPatientAge, formatPatientAgeLong } from "./patient-age.ts";

describe("formatPatientAge", () => {
  test("suffixes a known age", () => {
    assert.equal(formatPatientAge(36), "36y");
    assert.equal(formatPatientAge(0), "0y");
  });

  test("falls back when the patient has no date of birth", () => {
    assert.equal(formatPatientAge(null), "—");
    assert.equal(formatPatientAge(undefined), "—");
    assert.equal(formatPatientAge(Number.NaN), "—");
  });
});
describe("formatPatientAge with a date of birth", () => {
  const today = new Date(2026, 11, 4); // 4 Dec 2026

  test("shows months for a baby under one year instead of 0y", () => {
    assert.equal(
      formatPatientAge(0, "—", { dateOfBirth: "2026-06-01", today }),
      "6 mo",
    );
    assert.equal(
      formatPatientAge(0, "—", { dateOfBirth: "2026-11-01", today }),
      "1 mo",
    );
  });

  test("shows days for a newborn under one month", () => {
    assert.equal(
      formatPatientAge(0, "—", { dateOfBirth: "2026-11-24", today }),
      "10 d",
    );
  });

  test("keeps whole years from one year up", () => {
    assert.equal(
      formatPatientAge(1, "—", { dateOfBirth: "2025-09-01", today }),
      "1y",
    );
    assert.equal(
      formatPatientAge(36, "—", { dateOfBirth: "1990-01-15", today }),
      "36y",
    );
  });

  test("uses the stored age when the date of birth is missing or bad", () => {
    assert.equal(formatPatientAge(5, "—", { dateOfBirth: "", today }), "5y");
    assert.equal(formatPatientAge(5, "—", { dateOfBirth: "nope", today }), "5y");
  });

  test("accepts a full ISO timestamp", () => {
    assert.equal(
      formatPatientAge(0, "—", {
        dateOfBirth: "2026-06-01T00:00:00.000Z",
        today,
      }),
      "6 mo",
    );
  });
});

describe("formatPatientAgeLong", () => {
  const today = new Date(2026, 11, 4);

  test("spells out months and days for babies", () => {
    assert.equal(formatPatientAgeLong(0, "N/A", { dateOfBirth: "2026-06-01", today }), "6 months");
    assert.equal(formatPatientAgeLong(0, "N/A", { dateOfBirth: "2026-11-01", today }), "1 month");
    assert.equal(formatPatientAgeLong(0, "N/A", { dateOfBirth: "2026-12-03", today }), "1 day");
  });

  test("spells out years and falls back when unknown", () => {
    assert.equal(formatPatientAgeLong(36, "N/A"), "36 years");
    assert.equal(formatPatientAgeLong(1, "N/A"), "1 year");
    assert.equal(formatPatientAgeLong(null, "N/A"), "N/A");
  });
});
